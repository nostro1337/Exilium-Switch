import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { getAppDataDir, getRealExePath, isDevBuild } from '../utils/paths'
import { execFileAsync, isValidWindowsTimezoneId } from '../utils/exec'
import { DEFAULT_REAL_TIMEZONE } from '../../shared/constants'
import { DEFAULT_SETTINGS, type AppMode, type AppSettings } from '../../shared/types'
import { LogService } from './log.service'

const TASK_NAME_PROD = 'ExiliumSwitch'
const TASK_NAME_DEV = 'ExiliumSwitchDev'

export class SettingsService {
  private static instance: SettingsService
  private cachedSettings: AppSettings | null = null
  private lastMtime = 0
  private readonly configPath: string

  private constructor() {
    this.configPath = path.join(getAppDataDir(), 'settings.json')
  }

  public static getInstance(): SettingsService {
    if (!SettingsService.instance) {
      SettingsService.instance = new SettingsService()
    }
    return SettingsService.instance
  }

  private sanitizeSettings(raw: Record<string, unknown>): AppSettings {
    const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS, ...raw }

    // Strip removed legacy AI fields
    delete merged.geminiApiKey
    delete merged.aiEnabled
    delete merged.aiTelemetryInterval

    // Normalize realZone only when missing or empty (respect explicit user choice such as Russian Standard Time)
    if (typeof merged.realZone !== 'string' || !merged.realZone.trim()) {
      merged.realZone = DEFAULT_REAL_TIMEZONE
    }

    // Normalize notificationsEnabled to boolean (default true)
    merged.notificationsEnabled = merged.notificationsEnabled !== false

    // Normalize legacy removed modes (e.g. 'gaming') to 'home'
    const rawMode = merged.appMode
    merged.appMode = (rawMode === 'office' ? 'office' : 'home') as AppMode

    // Sanitize activeProfileIdByMode to only valid modes
    if (merged.activeProfileIdByMode && typeof merged.activeProfileIdByMode === 'object') {
      const map = merged.activeProfileIdByMode as Record<string, unknown>
      const cleanMap: Partial<Record<AppMode, string>> = {}
      if (typeof map.home === 'string' && map.home) cleanMap.home = map.home
      if (typeof map.office === 'string' && map.office) cleanMap.office = map.office
      merged.activeProfileIdByMode = cleanMap
    } else {
      merged.activeProfileIdByMode = {}
    }

    return merged as unknown as AppSettings
  }

  public hasPersistedSettings(): boolean {
    return fs.existsSync(this.configPath)
  }

  /**
   * On first launch (before settings.json exists and while VPN is stopped),
   * auto-detect the user's real Windows timezone instead of assuming Tomsk Standard Time.
   */
  public async initializeRealTimezoneIfFirstRun(): Promise<void> {
    if (this.hasPersistedSettings()) {
      const current = this.loadSettings()
      LogService.getInstance().setDisplayTimezone(current.realZone)
      return
    }

    try {
      const { stdout } = await execFileAsync('tzutil.exe', ['/g'], { timeout: 5000 })
      const detected = stdout.trim()
      if (detected && isValidWindowsTimezoneId(detected)) {
        this.saveSettings({ realZone: detected })
        LogService.getInstance().setDisplayTimezone(detected)
        return
      }
    } catch {}

    LogService.getInstance().setDisplayTimezone(DEFAULT_REAL_TIMEZONE)
  }

  public loadSettings(forceReload = false): AppSettings {
    try {
      if (fs.existsSync(this.configPath)) {
        const stat = fs.statSync(this.configPath)
        if (!forceReload && this.cachedSettings && stat.mtimeMs === this.lastMtime) {
          return this.cachedSettings
        }
        this.lastMtime = stat.mtimeMs
        const raw = fs.readFileSync(this.configPath, 'utf-8')
        const parsed = JSON.parse(raw) as Record<string, unknown>
        this.cachedSettings = this.sanitizeSettings(parsed)
        return this.cachedSettings
      }
    } catch (err) {
      LogService.getInstance().addLog(`Ошибка чтения settings.json, используем дефолтные: ${err}`, 'warn')
    }

    this.cachedSettings = { ...DEFAULT_SETTINGS }
    return this.cachedSettings
  }

  public saveSettings(partial: Partial<AppSettings>): AppSettings {
    const current = this.loadSettings()
    const updated = this.sanitizeSettings({ ...current, ...partial } as Record<string, unknown>)

    try {
      const dir = path.dirname(this.configPath)
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true })
      }
      fs.writeFileSync(this.configPath, JSON.stringify(updated, null, 2), 'utf-8')
      this.cachedSettings = updated
      try {
        this.lastMtime = fs.statSync(this.configPath).mtimeMs
      } catch {}

      if (partial.realZone) {
        LogService.getInstance().setDisplayTimezone(updated.realZone)
      }

      // Sync Windows Task Scheduler autostart when autoStart changes OR startMinimized changes while autoStart is enabled
      const shouldSyncAutoStart =
        partial.autoStart !== undefined ||
        (partial.startMinimized !== undefined && updated.autoStart)

      if (shouldSyncAutoStart) {
        void this.syncAutoStartWithOS(updated.autoStart, updated.startMinimized)
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      LogService.getInstance().addLog(`Ошибка сохранения настроек: ${message}`, 'error')
    }

    return updated
  }

  public getAutoStartTaskName(): string {
    return isDevBuild() ? TASK_NAME_DEV : TASK_NAME_PROD
  }

  /**
   * Synchronize Windows autostart using Task Scheduler (/RL HIGHEST) because
   * Electron's app.setLoginItemSettings (HKCU\...\Run) is silently ignored by Windows
   * for executables with a requireAdministrator UAC manifest.
   */
  public async syncAutoStartWithOS(enable: boolean, startMinimized?: boolean): Promise<boolean> {
    const taskName = this.getAutoStartTaskName()
    const logService = LogService.getInstance()

    // Always clean up legacy Electron Run registry entry to avoid duplicate/broken entries
    try {
      if (app && typeof app.setLoginItemSettings === 'function') {
        app.setLoginItemSettings({ openAtLogin: false })
      }
    } catch {}

    try {
      if (enable) {
        const exePath = getRealExePath()
        const minimized = startMinimized !== undefined ? startMinimized : this.loadSettings().startMinimized
        const taskCommand = minimized ? `"${exePath}" --hidden` : `"${exePath}"`

        await execFileAsync(
          'schtasks.exe',
          [
            '/Create',
            '/TN', taskName,
            '/TR', taskCommand,
            '/SC', 'ONLOGON',
            '/RL', 'HIGHEST',
            '/F'
          ],
          { timeout: 10000 }
        )
        logService.addLog(
          `Автозапуск вместе с Windows включён${minimized ? ' (свёрнуто в трей)' : ''}.`,
          'success'
        )
        return true
      } else {
        try {
          await execFileAsync(
            'schtasks.exe',
            ['/Delete', '/TN', taskName, '/F'],
            { timeout: 10000 }
          )
        } catch {
          // Task may not exist yet — idempotent delete
        }
        logService.addLog('Автозапуск вместе с Windows отключён.', 'info')
        return true
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      logService.addLog(`Не удалось обновить автозапуск Windows: ${msg}`, 'warn')
      return false
    }
  }
}
