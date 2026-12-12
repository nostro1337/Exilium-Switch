import { app, BrowserWindow, nativeTheme } from 'electron'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { ensureCachedIcons } from '../utils/paths'
import { SettingsService } from '../services/settings.service'
import { LogService } from '../services/log.service'
import { IPC_CHANNELS } from '../../shared/ipc-channels'
import type { WindowMaterial } from '../../shared/types'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

export function isWindows11Build(): boolean {
  if (process.platform !== 'win32') return false
  try {
    const parts = os.release().split('.')
    const major = Number(parts[0] || 0)
    const build = Number(parts[2] || 0)
    return major > 10 || (major === 10 && build >= 22000)
  } catch {
    return false
  }
}

export class WindowManager {
  private static instance: WindowManager
  private mainWindow: BrowserWindow | null = null
  private isQuitting = false
  private isReadyToShow = false
  private pendingShow = false
  private windowMaterial: WindowMaterial = 'fallback'

  private constructor() {}

  public static getInstance(): WindowManager {
    if (!WindowManager.instance) {
      WindowManager.instance = new WindowManager()
    }
    return WindowManager.instance
  }

  public getWindow(): BrowserWindow | null {
    return this.mainWindow
  }

  public broadcast(channel: string, ...args: unknown[]): void {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send(channel, ...args)
    }
  }

  public setQuitting(val: boolean): void {
    this.isQuitting = val
  }

  public isAppQuitting(): boolean {
    return this.isQuitting
  }

  public getWindowMaterial(): WindowMaterial {
    return this.windowMaterial
  }

  public shouldStartHidden(): boolean {
    if (process.argv.includes('--hidden') || process.argv.includes('--minimized')) {
      return true
    }
    const settings = SettingsService.getInstance().loadSettings()
    return Boolean(settings.startMinimized)
  }

  public createWindow(): BrowserWindow {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.showAndFocus()
      return this.mainWindow
    }

    const startHidden = this.shouldStartHidden()
    this.isReadyToShow = false
    this.pendingShow = !startHidden

    let preloadPath = path.join(__dirname, 'preload.cjs')
    if (!fs.existsSync(preloadPath)) {
      preloadPath = path.join(app.getAppPath(), 'dist-electron', 'preload.cjs')
    }
    if (!fs.existsSync(preloadPath)) {
      preloadPath = path.join(__dirname, 'preload.js')
    }

    const { pngPath, icoPath } = ensureCachedIcons()
    const iconFile = fs.existsSync(icoPath) ? icoPath : (fs.existsSync(pngPath) ? pngPath : undefined)

    const useMica = isWindows11Build()
    this.windowMaterial = useMica ? 'mica' : 'fallback'

    try {
      if (nativeTheme) {
        nativeTheme.themeSource = 'dark'
      }
    } catch {}

    this.mainWindow = new BrowserWindow({
      width: 460,
      height: 740,
      minWidth: 430,
      minHeight: 700,
      frame: false,
      show: false,
      center: true,
      icon: iconFile,
      backgroundColor: useMica ? '#00000000' : '#0a0a0c',
      ...(useMica ? { backgroundMaterial: 'mica' as const, roundedCorners: true, thickFrame: true } : {}),
      paintWhenInitiallyHidden: true,
      resizable: true,
      maximizable: true,
      webPreferences: {
        preload: preloadPath,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        backgroundThrottling: true
      }
    })

    this.mainWindow.on('maximize', () => {
      if (this.mainWindow && !this.mainWindow.isDestroyed()) {
        this.mainWindow.webContents.send(IPC_CHANNELS.WINDOW_MAXIMIZED_CHANGED, true)
      }
    })

    this.mainWindow.on('unmaximize', () => {
      if (this.mainWindow && !this.mainWindow.isDestroyed()) {
        this.mainWindow.webContents.send(IPC_CHANNELS.WINDOW_MAXIMIZED_CHANGED, false)
      }
    })

    this.mainWindow.once('ready-to-show', () => {
      this.isReadyToShow = true
      if (this.pendingShow && this.mainWindow && !this.mainWindow.isDestroyed()) {
        this.pendingShow = false
        this.mainWindow.show()
        this.mainWindow.focus()
      }
    })

    const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged

    if (isDev && process.env.VITE_DEV_SERVER_URL) {
      this.mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL)
    } else {
      let htmlPath = path.join(__dirname, '../dist/index.html')
      if (!fs.existsSync(htmlPath)) {
        htmlPath = path.join(app.getAppPath(), 'dist', 'index.html')
      }
      this.mainWindow.loadFile(htmlPath)
    }

    this.mainWindow.on('close', (event) => {
      const settings = SettingsService.getInstance().loadSettings()
      if (settings.minimizeToTray && !this.isQuitting) {
        event.preventDefault()
        if (this.mainWindow && !this.mainWindow.isDestroyed()) {
          this.mainWindow.hide()
        }
      }
    })

    this.mainWindow.on('closed', () => {
      this.mainWindow = null
      this.isReadyToShow = false
      this.pendingShow = false
    })

    LogService.getInstance().writeTechnicalLog('BrowserWindow initialized.', 'info', 'system')
    return this.mainWindow
  }

  public showAndFocus(): void {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      if (!this.isReadyToShow) {
        this.pendingShow = true
        return
      }
      if (this.mainWindow.isMinimized()) this.mainWindow.restore()
      if (!this.mainWindow.isVisible()) this.mainWindow.show()
      this.mainWindow.focus()
    } else {
      this.createWindow()
      this.pendingShow = true
    }
  }
}
