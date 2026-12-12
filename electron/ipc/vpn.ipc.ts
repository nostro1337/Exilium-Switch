import { ipcMain } from 'electron'
import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { SingBoxService } from '../services/singbox.service'
import { SettingsService } from '../services/settings.service'
import { StateMachine } from '../core/state-machine'
import type { AppMode } from '../../shared/types'
import type { IpcRuntimeDeps } from './types'

export function registerVpnIpc(deps?: Partial<IpcRuntimeDeps>): void {
  const singboxService = SingBoxService.getInstance()
  const settingsService = SettingsService.getInstance()
  const stateMachine = StateMachine.getInstance()

  ipcMain.handle(IPC_CHANNELS.GET_STATUS, async () => {
    return await singboxService.getStatus()
  })

  ipcMain.handle(IPC_CHANNELS.TOGGLE_VPN, async (_event, enable?: boolean) => {
    const res = await singboxService.toggle(enable)
    deps?.onTrayRefresh?.(res.isRunning)
    try {
      const status = await singboxService.getStatus()
      deps?.broadcast?.(IPC_CHANNELS.STATUS_UPDATED, status)
    } catch {}
    return res
  })

  ipcMain.handle(IPC_CHANNELS.SET_APP_MODE, async (_event, mode: AppMode) => {
    if (mode !== 'home' && mode !== 'office') {
      return { success: false, mode: 'home' as AppMode, error: `Некорректный режим: ${String(mode)}` }
    }

    return await stateMachine.withLock(async () => {
      const isRunning = await singboxService.isRunning()
      let updatedSettings = settingsService.loadSettings()

      if (isRunning) {
        await singboxService.toggle(false)
        updatedSettings = settingsService.saveSettings({ appMode: mode })
        deps?.broadcast?.(IPC_CHANNELS.SETTINGS_UPDATED, updatedSettings)
        deps?.broadcast?.(IPC_CHANNELS.PROFILES_UPDATED)

        const restartRes = await singboxService.toggle(true)
        deps?.onTrayRefresh?.(restartRes.isRunning)

        try {
          const status = await singboxService.getStatus()
          deps?.broadcast?.(IPC_CHANNELS.STATUS_UPDATED, status)
        } catch {}

        if (!restartRes.success) {
          return {
            success: false,
            mode,
            error: restartRes.error || 'Не удалось перезапустить туннель в новом режиме'
          }
        }
        return { success: true, mode }
      }

      updatedSettings = settingsService.saveSettings({ appMode: mode })
      deps?.broadcast?.(IPC_CHANNELS.SETTINGS_UPDATED, updatedSettings)
      deps?.broadcast?.(IPC_CHANNELS.PROFILES_UPDATED)
      deps?.onTrayRefresh?.(false)

      try {
        const status = await singboxService.getStatus()
        deps?.broadcast?.(IPC_CHANNELS.STATUS_UPDATED, status)
      } catch {}

      return { success: true, mode }
    })
  })
}
