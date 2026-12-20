import fs from 'node:fs'
import path from 'node:path'
import { getProfilesDir } from '../utils/paths'
import { convertVlessToSingBoxConfig, migrateLegacyConfig } from '../utils/vless-parser'
import { SettingsService } from './settings.service'
import { LogService } from './log.service'
import { detectRegionFromProfileName } from '../../shared/timezones'
import { formatProfileCompactName } from '../../shared/profile-display'
import type { AppMode, ConfigProfile, ProfileProtocol } from '../../shared/types'

const FORBIDDEN_WINDOWS_FILENAME_CHARS = /[<>:"|?*\x00-\x1f]/
const RESERVED_WINDOWS_DEVICE_NAMES = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i

export class ProfileService {
  private static instance: ProfileService
  private cachedProfiles: ConfigProfile[] | null = null

  private constructor() {}

  public static getInstance(): ProfileService {
    if (!ProfileService.instance) {
      ProfileService.instance = new ProfileService()
    }
    return ProfileService.instance
  }

  public invalidateCache(): void {
    this.cachedProfiles = null
  }

  /**
   * Resolve a profile ID to a file path guaranteed to reside strictly inside getProfilesDir().
   * Supports valid Unicode/Cyrillic/space/parenthesis profile filenames while strictly rejecting
   * path traversal sequences ('..', '/', '\', null bytes, drive/ADS colons, reserved Windows device names).
   */
  public resolveSafeProfilePath(profileId: string): string | null {
    if (typeof profileId !== 'string') return null
    const trimmed = profileId.trim()
    if (!trimmed || trimmed === '.' || trimmed === '..' || trimmed.endsWith('.')) return null
    if (trimmed.includes('..') || trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('\0')) {
      return null
    }
    if (FORBIDDEN_WINDOWS_FILENAME_CHARS.test(trimmed) || RESERVED_WINDOWS_DEVICE_NAMES.test(trimmed)) {
      return null
    }

    const profilesDir = path.resolve(getProfilesDir())
    const expectedFilename = `${trimmed}.json`
    const resolved = path.resolve(profilesDir, expectedFilename)
    if (path.dirname(resolved) !== profilesDir) {
      return null
    }
    if (!resolved.startsWith(profilesDir + path.sep)) {
      return null
    }
    if (path.relative(profilesDir, resolved) !== expectedFilename) {
      return null
    }
    return resolved
  }

  private inferProfileMode(id: string, metaMode?: string): AppMode {
    if (metaMode === 'office' || metaMode === 'home') {
      return metaMode
    }
    const lower = id.toLowerCase()
    if (lower.includes('office') || lower.includes('corp') || lower.includes('work')) {
      return 'office'
    }
    return 'home'
  }

  private getMetaPath(): string {
    return path.join(getProfilesDir(), 'profiles_meta.json')
  }

  private loadMeta(): Record<string, { name?: string; mode?: AppMode }> {
    try {
      const metaPath = this.getMetaPath()
      if (fs.existsSync(metaPath)) {
        return JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as Record<string, { name?: string; mode?: AppMode }>
      }
    } catch {}
    return {}
  }

  private saveMeta(id: string, meta: { name?: string; mode?: AppMode }): void {
    try {
      const current = this.loadMeta()
      current[id] = { ...(current[id] || {}), ...meta }
      fs.writeFileSync(this.getMetaPath(), JSON.stringify(current, null, 2), 'utf-8')
    } catch {}
  }

  private deleteMeta(id: string): void {
    try {
      const current = this.loadMeta()
      if (current[id]) {
        delete current[id]
        fs.writeFileSync(this.getMetaPath(), JSON.stringify(current, null, 2), 'utf-8')
      }
    } catch {}
  }

  /**
   * Explicitly migrate a single profile JSON file on disk (called on startup or before starting sing-box, never inside read-only getProfiles).
   */
  public migrateProfileFile(filePath: string): boolean {
    try {
      if (!fs.existsSync(filePath)) return false
      const raw = fs.readFileSync(filePath, 'utf-8')
      const json = JSON.parse(raw) as Record<string, unknown>
      if (migrateLegacyConfig(json)) {
        fs.writeFileSync(filePath, JSON.stringify(json, null, 2), 'utf-8')
        return true
      }
    } catch {}
    return false
  }

  /**
   * Explicitly migrate all stored profile JSON files on disk once at app startup.
   */
  public migrateAllProfiles(): number {
    let migrated = 0
    try {
      const profilesDir = getProfilesDir()
      if (!fs.existsSync(profilesDir)) return 0
      const files = fs.readdirSync(profilesDir).filter(f => f.endsWith('.json') && f !== 'default.json' && f !== 'profiles_meta.json')
      for (const file of files) {
        if (this.migrateProfileFile(path.join(profilesDir, file))) {
          migrated++
        }
      }
    } catch {}
    return migrated
  }

  private inferRegionHint(text: string): string | undefined {
    return detectRegionFromProfileName(text)
  }

  private extractProfileMetadata(filePath: string, name: string): {
    protocol: ProfileProtocol
    serverHost?: string
    regionHint?: string
  } {
    let protocol: ProfileProtocol = 'custom'
    let serverHost: string | undefined
    try {
      const raw = fs.readFileSync(filePath, 'utf-8')
      const json = JSON.parse(raw) as { outbounds?: Array<{ tag?: string; type?: string; server?: string }> }
      if (Array.isArray(json.outbounds)) {
        const proxy =
          json.outbounds.find((o) => o.tag === 'proxy' || o.tag === 'proxy-out') ||
          json.outbounds.find((o) => o.type === 'vless' || o.type === 'hysteria2')
        if (proxy) {
          if (proxy.type === 'vless') protocol = 'vless'
          else if (proxy.type === 'hysteria2') protocol = 'hysteria2'
          if (typeof proxy.server === 'string' && proxy.server.trim()) {
            serverHost = proxy.server.trim()
          }
        }
      }
    } catch {}
    const regionHint = this.inferRegionHint(`${name} ${serverHost || ''}`)
    return { protocol, serverHost, regionHint }
  }

  /**
   * Pure read-only profile listing: never mutates disk files or settings.
   */
  public getProfiles(filterMode?: AppMode, forceRefresh = false): ConfigProfile[] {
    const settings = SettingsService.getInstance().loadSettings()
    const currentMode: AppMode = filterMode || settings.appMode || 'home'
    const activeId = settings.activeProfileIdByMode?.[currentMode] || settings.activeProfileId

    if (!forceRefresh && this.cachedProfiles) {
      const filtered = filterMode ? this.cachedProfiles.filter(p => p.mode === filterMode) : this.cachedProfiles
      const effectiveActiveId = filtered.some(p => p.id === activeId) ? activeId : (filtered[0]?.id || null)
      return filtered.map(p => ({ ...p, isActive: p.id === effectiveActiveId }))
    }

    const profilesDir = getProfilesDir()
    const meta = this.loadMeta()

    const files = fs.existsSync(profilesDir)
      ? fs.readdirSync(profilesDir).filter(f => f.endsWith('.json') && f !== 'default.json' && f !== 'profiles_meta.json')
      : []
    const profiles: ConfigProfile[] = []

    for (const file of files) {
      const fullPath = path.join(profilesDir, file)
      const id = path.basename(file, '.json')
      const name = meta[id]?.name || id.replace(/[-_]/g, ' ')
      const mode: AppMode = this.inferProfileMode(id, meta[id]?.mode)
      const { protocol, serverHost, regionHint } = this.extractProfileMetadata(fullPath, name)

      let createdAt = Date.now()
      try {
        createdAt = fs.statSync(fullPath).birthtimeMs
      } catch {}

      profiles.push({
        id,
        name,
        filename: file,
        path: fullPath,
        createdAt,
        isActive: false,
        mode,
        protocol,
        serverHost,
        regionHint
      })
    }

    this.cachedProfiles = profiles.sort((a, b) => b.createdAt - a.createdAt)
    const filtered = filterMode ? this.cachedProfiles.filter(p => p.mode === filterMode) : this.cachedProfiles
    const effectiveActiveId = filtered.some(p => p.id === activeId) ? activeId : (filtered[0]?.id || null)
    return filtered.map(p => ({ ...p, isActive: p.id === effectiveActiveId }))
  }

  public getActiveProfile(mode?: AppMode): ConfigProfile | null {
    const settings = SettingsService.getInstance().loadSettings()
    const currentMode: AppMode = mode || settings.appMode || 'home'
    const list = this.getProfiles(currentMode)
    if (list.length === 0) {
      return null
    }
    const modeActiveId = settings.activeProfileIdByMode?.[currentMode] || settings.activeProfileId
    return list.find(p => p.id === modeActiveId) || list[0]
  }

  public clearAllProfiles(targetMode?: AppMode): { success: boolean; count: number } {
    try {
      const profilesDir = getProfilesDir()
      if (!fs.existsSync(profilesDir)) return { success: true, count: 0 }
      const meta = this.loadMeta()
      const files = fs.readdirSync(profilesDir).filter(f => f.endsWith('.json') && f !== 'profiles_meta.json')
      let deletedCount = 0

      for (const file of files) {
        const id = path.basename(file, '.json')
        const profileMode = this.inferProfileMode(id, meta[id]?.mode)
        if (!targetMode || profileMode === targetMode) {
          try {
            fs.unlinkSync(path.join(profilesDir, file))
            delete meta[id]
            deletedCount++
          } catch {}
        }
      }

      fs.writeFileSync(this.getMetaPath(), JSON.stringify(meta, null, 2), 'utf-8')

      const settingsService = SettingsService.getInstance()
      const settings = settingsService.loadSettings()
      const updatedMap: Partial<Record<AppMode, string>> = { ...(settings.activeProfileIdByMode || {}) }
      if (targetMode) {
        delete updatedMap[targetMode]
      } else {
        delete updatedMap.home
        delete updatedMap.office
      }

      const currentAppMode = settings.appMode || 'home'
      const shouldClearGlobalActive = !targetMode || targetMode === currentAppMode
      settingsService.saveSettings({
        ...(shouldClearGlobalActive ? { activeProfileId: undefined } : {}),
        activeProfileIdByMode: updatedMap
      })

      this.invalidateCache()
      LogService.getInstance().addLog(
        targetMode
          ? `Все профили для режима [${targetMode === 'office' ? 'Офис' : 'Дом'}] успешно удалены (${deletedCount} шт.).`
          : `Все профили успешно удалены из хранилища (${deletedCount} шт.).`,
        'info'
      )
      return { success: true, count: deletedCount }
    } catch {
      return { success: false, count: 0 }
    }
  }

  public importJsonContent(
    rawContent: string,
    originalName: string,
    targetMode?: AppMode
  ): { success: boolean; profile?: ConfigProfile; error?: string } {
    let json: Record<string, unknown>
    try {
      json = JSON.parse(rawContent) as Record<string, unknown>
      if (!json || typeof json !== 'object' || Array.isArray(json)) {
        return { success: false, error: 'Файл должен содержать JSON-объект конфигурации' }
      }
    } catch {
      return { success: false, error: 'Файл не является валидным JSON' }
    }

    migrateLegacyConfig(json)
    const contentToSave = JSON.stringify(json, null, 2)

    const settingsService = SettingsService.getInstance()
    const settings = settingsService.loadSettings()
    const currentAppMode: AppMode = settings.appMode || 'home'
    const mode: AppMode = targetMode || currentAppMode
    const safeBase = originalName.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase().slice(0, 48) || 'profile'
    const safeId = `${safeBase}-${Date.now().toString(36)}`
    const profilesDir = getProfilesDir()
    const destPath = path.join(profilesDir, `${safeId}.json`)

    fs.writeFileSync(destPath, contentToSave, 'utf-8')

    this.saveMeta(safeId, { name: originalName, mode })
    const updatedMap: Partial<Record<AppMode, string>> = { ...(settings.activeProfileIdByMode || {}), [mode]: safeId }
    if (mode === currentAppMode) {
      settingsService.saveSettings({ activeProfileId: safeId, activeProfileIdByMode: updatedMap })
    } else {
      settingsService.saveSettings({ activeProfileIdByMode: updatedMap })
    }

    const metadata = this.extractProfileMetadata(destPath, originalName)
    const newProfile: ConfigProfile = {
      id: safeId,
      name: originalName,
      filename: `${safeId}.json`,
      path: destPath,
      createdAt: Date.now(),
      isActive: true,
      mode,
      protocol: metadata.protocol,
      serverHost: metadata.serverHost,
      regionHint: metadata.regionHint
    }

    this.invalidateCache()
    LogService.getInstance().addLog(`Профиль «${formatProfileCompactName(originalName)}» добавлен (${mode === 'office' ? 'Офис' : 'Дом'}).`, 'success')
    return { success: true, profile: newProfile }
  }

  public importVlessLink(
    rawLink: string,
    targetMode?: AppMode
  ): { success: boolean; profile?: ConfigProfile; error?: string } {
    const link = (rawLink || '').trim()
    if (!link) {
      return { success: false, error: 'Ссылка пустая' }
    }

    const settingsService = SettingsService.getInstance()
    const settings = settingsService.loadSettings()
    const currentAppMode: AppMode = settings.appMode || 'home'
    const mode: AppMode = targetMode || currentAppMode

    let config: Record<string, unknown>
    let name: string
    try {
      const parsed = convertVlessToSingBoxConfig(link, mode)
      config = parsed.config
      name = parsed.name
      migrateLegacyConfig(config)
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      return { success: false, error: message }
    }

    const rawContent = JSON.stringify(config, null, 2)
    const safeBase = name.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase().slice(0, 32) || 'profile'
    const safeId = `${safeBase}-${Date.now().toString(36)}`
    const profilesDir = getProfilesDir()
    const destPath = path.join(profilesDir, `${safeId}.json`)

    fs.writeFileSync(destPath, rawContent, 'utf-8')

    this.saveMeta(safeId, { name, mode })
    const updatedMap: Partial<Record<AppMode, string>> = { ...(settings.activeProfileIdByMode || {}), [mode]: safeId }
    if (mode === currentAppMode) {
      settingsService.saveSettings({ activeProfileId: safeId, activeProfileIdByMode: updatedMap })
    } else {
      settingsService.saveSettings({ activeProfileIdByMode: updatedMap })
    }

    const metadata = this.extractProfileMetadata(destPath, name)
    const newProfile: ConfigProfile = {
      id: safeId,
      name,
      filename: `${safeId}.json`,
      path: destPath,
      createdAt: Date.now(),
      isActive: true,
      mode,
      protocol: metadata.protocol,
      serverHost: metadata.serverHost,
      regionHint: metadata.regionHint
    }

    this.invalidateCache()
    LogService.getInstance().addLog(`Профиль «${formatProfileCompactName(name)}» добавлен по ссылке (${mode === 'office' ? 'Офис' : 'Дом'}).`, 'success')
    return { success: true, profile: newProfile }
  }

  public getProfileMode(profileId: string): AppMode | null {
    const targetPath = this.resolveSafeProfilePath(profileId)
    if (!targetPath || !fs.existsSync(targetPath)) {
      return null
    }
    const meta = this.loadMeta()
    return this.inferProfileMode(profileId, meta[profileId]?.mode)
  }

  public selectProfile(profileId: string): { success: boolean; error?: string } {
    const targetPath = this.resolveSafeProfilePath(profileId)
    if (!targetPath) {
      return { success: false, error: 'Некорректный идентификатор профиля' }
    }
    if (!fs.existsSync(targetPath)) {
      return { success: false, error: 'Профиль не найден' }
    }

    const settingsService = SettingsService.getInstance()
    const settings = settingsService.loadSettings()
    const meta = this.loadMeta()
    const profileMode: AppMode = this.inferProfileMode(profileId, meta[profileId]?.mode)
    const updatedMap: Partial<Record<AppMode, string>> = { ...(settings.activeProfileIdByMode || {}), [profileMode]: profileId }

    if (profileMode === (settings.appMode || 'home')) {
      settingsService.saveSettings({ activeProfileId: profileId, activeProfileIdByMode: updatedMap })
    } else {
      settingsService.saveSettings({ activeProfileIdByMode: updatedMap })
    }
    this.invalidateCache()
    const active = this.getActiveProfile(profileMode)
    LogService.getInstance().addLog(`Выбран профиль «${formatProfileCompactName(active?.name || profileId)}».`, 'success')
    return { success: true }
  }

  public renameProfile(profileId: string, newName: string): { success: boolean; profile?: ConfigProfile; error?: string } {
    const targetPath = this.resolveSafeProfilePath(profileId)
    if (!targetPath) {
      return { success: false, error: 'Некорректный идентификатор профиля' }
    }
    if (!fs.existsSync(targetPath)) {
      return { success: false, error: 'Профиль не найден' }
    }

    const trimmedName = (newName || '').trim()
    if (!trimmedName) {
      return { success: false, error: 'Имя профиля не может быть пустым' }
    }
    if (trimmedName.length > 80) {
      return { success: false, error: 'Имя профиля слишком длинное (максимум 80 символов)' }
    }

    const meta = this.loadMeta()
    const mode = this.inferProfileMode(profileId, meta[profileId]?.mode)
    this.saveMeta(profileId, { name: trimmedName, mode })
    this.invalidateCache()

    const updated = this.getProfiles(mode).find(p => p.id === profileId)
    LogService.getInstance().addLog(`Профиль переименован в «${trimmedName}».`, 'info')
    return { success: true, profile: updated }
  }

  public deleteProfile(profileId: string): { success: boolean; error?: string } {
    if (!profileId || !profileId.trim()) {
      return { success: false, error: 'ID профиля не указан' }
    }
    const targetPath = this.resolveSafeProfilePath(profileId)
    if (!targetPath) {
      return { success: false, error: 'Некорректный идентификатор профиля' }
    }

    const meta = this.loadMeta()
    const profileMode: AppMode = this.inferProfileMode(profileId, meta[profileId]?.mode)

    if (fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath)
    }
    this.deleteMeta(profileId)
    // Invalidate cache BEFORE querying remaining profiles so we never read stale cache
    this.invalidateCache()

    const settingsService = SettingsService.getInstance()
    const settings = settingsService.loadSettings()
    const updatedMap: Partial<Record<AppMode, string>> = { ...(settings.activeProfileIdByMode || {}) }

    if (updatedMap[profileMode] === profileId) {
      const remainingInMode = this.getProfiles(profileMode, true)
      if (remainingInMode.length > 0) {
        updatedMap[profileMode] = remainingInMode[0].id
      } else {
        delete updatedMap[profileMode]
      }
    }

    if (settings.activeProfileId === profileId) {
      const currentAppMode: AppMode = settings.appMode || 'home'
      const remainingInCurrentMode = this.getProfiles(currentAppMode, true)
      settingsService.saveSettings({
        activeProfileId: remainingInCurrentMode.length > 0 ? remainingInCurrentMode[0].id : undefined,
        activeProfileIdByMode: updatedMap
      })
    } else {
      settingsService.saveSettings({ activeProfileIdByMode: updatedMap })
    }

    this.invalidateCache()
    const deletedName = formatProfileCompactName(meta[profileId]?.name || profileId)
    LogService.getInstance().addLog(`Профиль «${deletedName}» удалён.`, 'info')
    return { success: true }
  }
}
