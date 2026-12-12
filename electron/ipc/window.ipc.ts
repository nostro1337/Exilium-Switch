import { app, ipcMain } from 'electron'
import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { SettingsService } from '../services/settings.service'
import { LogService } from '../services/log.service'
import type { IpcRuntimeDeps } from './types'

export function registerWindowIpc(deps?: Partial<IpcRuntimeDeps>): void {
  ipcMain.on(IPC_CHANNELS.WINDOW_MINIMIZE, () => {
    const win = deps?.getMainWindow?.() ?? null
    if (win && !win.isDestroyed()) {
      win.minimize()
    }
    LogService.getInstance().writeTechnicalLog('Window minimized.', 'info', 'system')
  })

  ipcMain.on(IPC_CHANNELS.WINDOW_TOGGLE_MAXIMIZE, () => {
    const win = deps?.getMainWindow?.() ?? null
    if (win && !win.isDestroyed()) {
      if (win.isMaximized()) {
        win.unmaximize()
        LogService.getInstance().writeTechnicalLog('Window unmaximized.', 'info', 'system')
      } else {
        win.maximize()
        LogService.getInstance().writeTechnicalLog('Window maximized.', 'info', 'system')
      }
    }
  })

  ipcMain.handle(IPC_CHANNELS.WINDOW_IS_MAXIMIZED, () => {
    const win = deps?.getMainWindow?.() ?? null
    return win && !win.isDestroyed() ? win.isMaximized() : false
  })

  ipcMain.handle(IPC_CHANNELS.WINDOW_GET_MATERIAL, () => {
    return deps?.getWindowMaterial?.() ?? 'fallback'
  })

  ipcMain.on(IPC_CHANNELS.WINDOW_CLOSE, () => {
    const settings = SettingsService.getInstance().loadSettings()
    const win = deps?.getMainWindow?.() ?? null

    if (settings.minimizeToTray) {
      LogService.getInstance().writeTechnicalLog('Window hidden to system tray.', 'info', 'system')
      if (win && !win.isDestroyed()) {
        win.hide()
      }
    } else {
      LogService.getInstance().writeTechnicalLog('Application quitting...', 'info', 'system')
      deps?.setQuitting?.(true)
      app.quit()
    }
  })
}
