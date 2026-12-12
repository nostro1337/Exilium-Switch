import { app, shell, Notification, BrowserWindow } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { APP_AUMID, APP_AUMID_DEV } from '../../shared/constants'
import { getRealExePath, ensureCachedIcons, isDevBuild } from '../utils/paths'
import { SettingsService } from './settings.service'

export interface NotificationOptions {
  isUrgent?: boolean
  force?: boolean
  onClick?: () => void
}

export class NotificationService {
  private static instance: NotificationService
  private getMainWindow: (() => BrowserWindow | null) | null = null
  private onActivateWindow: (() => void) | null = null

  private constructor() {}

  public static getInstance(): NotificationService {
    if (!NotificationService.instance) {
      NotificationService.instance = new NotificationService()
    }
    return NotificationService.instance
  }

  public setMainWindowResolver(resolver: () => BrowserWindow | null, onActivate?: () => void): void {
    this.getMainWindow = resolver
    this.onActivateWindow = onActivate || null
  }

  public registerWindowsIntegration(): void {
    try {
      const exePath = getRealExePath()
      const { icoPath, pngPath } = ensureCachedIcons()
      const appData = (app && typeof app.getPath === 'function') ? app.getPath('appData') : (process.env.APPDATA || '.')
      const shortcutDir = path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs')
      if (!fs.existsSync(shortcutDir)) {
        fs.mkdirSync(shortcutDir, { recursive: true })
      }

      const isDev = isDevBuild()
      const shortcutName = isDev ? 'Exilium Switch (Dev).lnk' : 'Exilium Switch.lnk'
      const shortcutPath = path.join(shortcutDir, shortcutName)
      const iconTarget = (fs.existsSync(icoPath) && fs.statSync(icoPath).size > 0)
        ? icoPath
        : ((fs.existsSync(pngPath) && fs.statSync(pngPath).size > 0) ? pngPath : exePath)
      const aumid = isDev ? APP_AUMID_DEV : APP_AUMID

      const exists = fs.existsSync(shortcutPath)
      if (shell && typeof shell.writeShortcutLink === 'function') {
        shell.writeShortcutLink(shortcutPath, exists ? 'replace' : 'create', {
          target: exePath,
          cwd: path.dirname(exePath),
          description: `Exilium Switch${isDev ? ' [DEV]' : ''}`,
          icon: iconTarget,
          iconIndex: 0,
          appUserModelId: aumid
        })
      }
    } catch (err) {
      console.error('registerWindowsIntegration error:', err)
    }
  }

  public showNotification(
    title: string,
    body: string,
    isUrgentOrOptions: boolean | NotificationOptions = false
  ): void {
    try {
      const opts: NotificationOptions =
        typeof isUrgentOrOptions === 'boolean'
          ? { isUrgent: isUrgentOrOptions }
          : isUrgentOrOptions

      // Respect user toggle in Settings unless explicitly forced
      if (!opts.force) {
        try {
          const settings = SettingsService.getInstance().loadSettings()
          if (settings.notificationsEnabled === false) {
            return
          }
        } catch {}
      }

      const { pngPath, icoPath } = ensureCachedIcons()
      const iconFile = fs.existsSync(pngPath) ? pngPath : (fs.existsSync(icoPath) ? icoPath : undefined)

      if (Notification && typeof Notification.isSupported === 'function' && Notification.isSupported()) {
        const notif = new Notification({
          title,
          body,
          icon: iconFile,
          urgency: opts.isUrgent ? 'critical' : 'normal',
          silent: false
        })

        notif.on('click', () => {
          try {
            if (opts.onClick) {
              opts.onClick()
              return
            }
            if (this.onActivateWindow) {
              this.onActivateWindow()
              return
            }
            const mainWindow = this.getMainWindow ? this.getMainWindow() : null
            if (mainWindow) {
              if (typeof mainWindow.isDestroyed === 'function' && mainWindow.isDestroyed()) {
                return
              }
              if (mainWindow.isMinimized()) mainWindow.restore()
              if (!mainWindow.isVisible()) mainWindow.show()
              mainWindow.focus()
            }
          } catch (e) {
            console.error('[Notification Click Error]', e)
          }
        })

        notif.show()
      }
    } catch (err) {
      console.error('Notification error:', err)
    }
  }
}
