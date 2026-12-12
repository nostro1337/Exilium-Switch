import { dialog, ipcMain } from 'electron'
import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { SettingsService } from '../services/settings.service'
import { SingBoxService } from '../services/singbox.service'
import { ResidentShieldService } from '../services/resident-shield.service'
import { execFileAsync } from '../utils/exec'
import type { AppSettings } from '../../shared/types'
import type { IpcRuntimeDeps } from './types'

export function registerSettingsIpc(deps?: Partial<IpcRuntimeDeps>): void {
  const settingsService = SettingsService.getInstance()

  ipcMain.handle(IPC_CHANNELS.GET_SETTINGS, () => {
    return settingsService.loadSettings()
  })

  ipcMain.handle(IPC_CHANNELS.SAVE_SETTINGS, (_event, partial: Partial<AppSettings>) => {
    const updated = settingsService.saveSettings(partial)
    deps?.broadcast?.(IPC_CHANNELS.SETTINGS_UPDATED, updated)
    return updated
  })

  ipcMain.handle(IPC_CHANNELS.PICK_ZAPRET_SCRIPT, async () => {
    try {
      const win = deps?.getMainWindow?.() ?? null
      const options: Electron.OpenDialogOptions = {
        title: 'Выберите скрипт запуска Zapret (.bat)',
        filters: [
          { name: 'Скрипты Zapret (*.bat)', extensions: ['bat'] },
          { name: 'Все файлы', extensions: ['*'] }
        ],
        properties: ['openFile']
      }
      const result = win && !win.isDestroyed()
        ? await dialog.showOpenDialog(win, options)
        : await dialog.showOpenDialog(options)

      if (result.canceled || result.filePaths.length === 0) {
        return { success: false, canceled: true }
      }
      const chosenPath = result.filePaths[0]
      const updated = settingsService.saveSettings({ zapretScriptPath: chosenPath })
      deps?.broadcast?.(IPC_CHANNELS.SETTINGS_UPDATED, updated)
      return { success: true, path: chosenPath }
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle(IPC_CHANNELS.DETECT_SYSTEM_TIMEZONE, async () => {
    try {
      // N2 guard: never read spoofed Windows timezone while VPN/protection is active
      const isVpnRunning = await SingBoxService.getInstance().isRunning(false)
      const isProtectionActive = ResidentShieldService.getInstance().isResidentActive()
      if (isVpnRunning || isProtectionActive) {
        const saved = settingsService.loadSettings().realZone
        return {
          success: false,
          timezone: saved,
          error: 'Сначала отключите VPN, чтобы определить реальный часовой пояс.'
        }
      }

      const { stdout } = await execFileAsync('tzutil.exe', ['/g'], { timeout: 5000 })
      const tz = stdout.trim()
      if (!tz) {
        return { success: false, error: 'Не удалось определить часовой пояс' }
      }
      return { success: true, timezone: tz }
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  })
}
