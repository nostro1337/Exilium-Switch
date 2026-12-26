import { app, BrowserWindow } from 'electron'
import { autoUpdater } from 'electron-updater'
import { LogService } from './log.service'
import { SingBoxService } from './singbox.service'
import { NotificationService } from './notification.service'
import { isDevBuild } from '../utils/paths'
import { IPC_CHANNELS } from '../../shared/ipc-channels'
import type { ReleaseNoteItem } from '../../shared/types'

/**
 * Compare two semver version strings (e.g. "1.6.5", "v1.7.0", "2.0.0-beta.1").
 * Returns > 0 if a > b, 0 if equal, < 0 if a < b.
 */
export function compareSemver(a: string, b: string): number {
  const parse = (v: string) => {
    const cleaned = (v || '').trim().replace(/^v/i, '')
    const [corePart, prePart = ''] = cleaned.split('-', 2)
    const nums = corePart.split('.').map(n => {
      const parsed = parseInt(n, 10)
      return Number.isFinite(parsed) ? parsed : 0
    })
    while (nums.length < 3) nums.push(0)
    return { major: nums[0], minor: nums[1], patch: nums[2], pre: prePart }
  }

  const va = parse(a)
  const vb = parse(b)

  if (va.major !== vb.major) return va.major - vb.major
  if (va.minor !== vb.minor) return va.minor - vb.minor
  if (va.patch !== vb.patch) return va.patch - vb.patch

  // Release without pre-release tag is newer than pre-release of the same core version
  if (!va.pre && vb.pre) return 1
  if (va.pre && !vb.pre) return -1
  if (va.pre === vb.pre) return 0
  return va.pre.localeCompare(vb.pre, undefined, { numeric: true })
}

export class UpdaterService {
  private static instance: UpdaterService
  private getMainWindow: (() => BrowserWindow | null) | null = null
  private lastNotifiedVersion: string | null = null
  private isInitialized = false

  private constructor() {}

  public static getInstance(): UpdaterService {
    if (!UpdaterService.instance) {
      UpdaterService.instance = new UpdaterService()
    }
    return UpdaterService.instance
  }

  private sendToWindow(channel: string, ...args: unknown[]): void {
    const win = this.getMainWindow?.()
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, ...args)
    }
  }

  public init(windowResolver: () => BrowserWindow | null): void {
    if (this.isInitialized) return
    this.isInitialized = true
    this.getMainWindow = windowResolver

    try {
      if (app && typeof app.getVersion === 'function') {
        autoUpdater.autoDownload = false
        autoUpdater.autoInstallOnAppQuit = false

        autoUpdater.setFeedURL({
          provider: 'github',
          owner: 'nostro1337',
          repo: 'Exilium-Switch'
        })
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      console.warn('[Updater] setFeedURL fallback notice:', msg)
    }

    const logService = LogService.getInstance()

    autoUpdater.on('checking-for-update', () => {
      logService.addLog('Проверка наличия обновлений...', 'info')
      this.sendToWindow(IPC_CHANNELS.UPDATER_CHECKING)
    })

    autoUpdater.on('update-available', (info) => {
      logService.addLog(`Доступна новая версия Exilium Switch v${info.version}.`, 'success')
      this.sendToWindow(IPC_CHANNELS.UPDATER_AVAILABLE, {
        version: info.version,
        releaseNotes: info.releaseNotes,
        releaseDate: info.releaseDate
      })

      if (this.lastNotifiedVersion !== info.version) {
        this.lastNotifiedVersion = info.version
        NotificationService.getInstance().showNotification(
          `Доступно обновление v${info.version}`,
          'Нажмите, чтобы посмотреть изменения и установить новую версию.',
          {
            onClick: () => {
              const mainWindow = this.getMainWindow?.()
              if (mainWindow && !mainWindow.isDestroyed()) {
                if (mainWindow.isMinimized()) mainWindow.restore()
                mainWindow.show()
                mainWindow.focus()
                mainWindow.webContents.send(IPC_CHANNELS.OPEN_UPDATE_MODAL)
              }
            }
          }
        )
      }
    })

    autoUpdater.on('update-not-available', () => {
      logService.addLog('Установлена актуальная версия приложения.', 'info')
      this.sendToWindow(IPC_CHANNELS.UPDATER_NOT_AVAILABLE)
    })

    autoUpdater.on('error', (err) => {
      const friendlyMsg = this.formatFriendlyError(err.message)
      logService.addLog(`Ошибка проверки обновлений: ${friendlyMsg}`, 'warn')
      this.sendToWindow(IPC_CHANNELS.UPDATER_ERROR, { message: friendlyMsg })
    })

    autoUpdater.on('download-progress', (progressObj) => {
      this.sendToWindow(IPC_CHANNELS.UPDATER_PROGRESS, {
        percent: Math.round(progressObj.percent),
        bytesPerSecond: progressObj.bytesPerSecond,
        transferred: progressObj.transferred,
        total: progressObj.total
      })
    })

    autoUpdater.on('update-downloaded', (info) => {
      logService.addLog(`Обновление v${info.version} загружено и готово к установке.`, 'success')
      this.sendToWindow(IPC_CHANNELS.UPDATER_DOWNLOADED, {
        version: info.version,
        releaseNotes: info.releaseNotes,
        releaseDate: info.releaseDate
      })
    })

    // Start background check only in packaged Production Stable mode
    if (app.isPackaged && !isDevBuild()) {
      const runCheck = () => {
        autoUpdater.checkForUpdates().catch(() => {
          // Handled in autoUpdater 'error' event without duplicate logging
        })
      }
      setTimeout(runCheck, 8000)
      setInterval(runCheck, 30 * 60 * 1000)
    } else if (isDevBuild()) {
      logService.writeTechnicalLog('Automatic update check disabled in DEV build.', 'info', 'system')
    }
  }

  public formatFriendlyError(rawError: string): string {
    const text = rawError || ''
    const lower = text.toLowerCase()
    if (
      lower.includes('timed') ||
      lower.includes('err_connection_timed_out') ||
      lower.includes('err_network_changed') ||
      lower.includes('err_name_not_resolved') ||
      lower.includes('err_internet_disconnected') ||
      lower.includes('enotfound') ||
      lower.includes('econnrefused') ||
      lower.includes('net::')
    ) {
      return 'Не удалось подключиться к серверу обновлений. Включите VPN и повторите попытку.'
    }
    if (
      lower.includes('404') ||
      lower.includes('releases.atom') ||
      lower.includes('cannot find latest') ||
      lower.includes('no published versions on github')
    ) {
      return 'Релизы обновлений на GitHub не найдены (HTTP 404).'
    }
    const headersIdx = text.search(/\bHeaders:\s*\{/i)
    if (headersIdx !== -1) {
      return text.slice(0, headersIdx).trim() || 'Ошибка HTTP при проверке обновлений.'
    }
    return text
  }

  public async checkForUpdates(): Promise<{ success: boolean; updateAvailable?: boolean; version?: string; error?: string }> {
    const logService = LogService.getInstance()
    try {
      if (app.isPackaged && !isDevBuild()) {
        logService.writeTechnicalLog('Checking for updates via GitHub Releases...', 'info', 'system')
        const result = await autoUpdater.checkForUpdates()
        const remoteVersion = result?.updateInfo?.version
        const currentVersion = (app && typeof app.getVersion === 'function') ? app.getVersion() : '0.0.0'
        const isNewer = Boolean(remoteVersion && compareSemver(remoteVersion, currentVersion) > 0)
        return {
          success: true,
          updateAvailable: isNewer,
          version: remoteVersion
        }
      } else {
        logService.writeTechnicalLog('Update check skipped in DEV mode.', 'info', 'system')
        this.sendToWindow(IPC_CHANNELS.UPDATER_NOT_AVAILABLE)
        return { success: true, updateAvailable: false, error: 'Dev mode' }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      const friendlyMsg = this.formatFriendlyError(msg)
      logService.addLog(`Ошибка проверки обновлений: ${friendlyMsg}`, 'warn')
      this.sendToWindow(IPC_CHANNELS.UPDATER_ERROR, { message: friendlyMsg })
      return { success: false, error: friendlyMsg }
    }
  }

  public async downloadUpdate(): Promise<{ success: boolean; error?: string }> {
    const logService = LogService.getInstance()
    try {
      logService.addLog('Загрузка обновления...', 'info')
      await autoUpdater.downloadUpdate()
      return { success: true }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      logService.addLog(`Ошибка загрузки обновления: ${msg}`, 'error')
      return { success: false, error: msg }
    }
  }

  public async quitAndInstall(): Promise<void> {
    const logService = LogService.getInstance()
    try {
      logService.addLog('Подготовка к установке обновления...', 'info')
      const singboxService = SingBoxService.getInstance()
      const isRunning = await singboxService.isRunning()
      if (isRunning) {
        logService.addLog('Отключение VPN перед установкой обновления...', 'info')
        await singboxService.toggle(false)
      }
      autoUpdater.quitAndInstall(true, true)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      logService.addLog(`Ошибка при установке обновления: ${msg}`, 'error')
    }
  }

  public async fetchReleaseNotes(): Promise<{ success: boolean; releases: ReleaseNoteItem[]; error?: string }> {
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 6000)
      try {
        const res = await fetch('https://api.github.com/repos/nostro1337/Exilium-Switch/releases?per_page=8', {
          headers: {
            Accept: 'application/vnd.github+json',
            'User-Agent': 'Exilium-Switch-Updater'
          },
          signal: controller.signal
        })
        if (!res.ok) {
          return { success: false, releases: [], error: `GitHub API ответил кодом ${res.status}` }
        }
        const data = (await res.json()) as Array<{
          tag_name?: string
          name?: string
          published_at?: string
          body?: string
          html_url?: string
          draft?: boolean
        }>
        const releases: ReleaseNoteItem[] = (Array.isArray(data) ? data : [])
          .filter((item) => !item.draft)
          .map((item) => ({
            version: (item.tag_name || '').replace(/^v/i, ''),
            name: item.name || item.tag_name || 'Release',
            date: item.published_at ? item.published_at.slice(0, 10) : '',
            body: (item.body || '').trim(),
            url: item.html_url || 'https://github.com/nostro1337/Exilium-Switch/releases'
          }))
        return { success: true, releases }
      } finally {
        clearTimeout(timer)
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      return { success: false, releases: [], error: this.formatFriendlyError(msg) }
    }
  }
}
