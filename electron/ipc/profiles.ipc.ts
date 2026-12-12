import { ipcMain, dialog } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { ProfileService } from '../services/profile.service'
import { SettingsService } from '../services/settings.service'
import { SingBoxService } from '../services/singbox.service'
import { StateMachine } from '../core/state-machine'
import type { AppMode } from '../../shared/types'
import type { IpcRuntimeDeps } from './types'

export function registerProfilesIpc(deps?: Partial<IpcRuntimeDeps>): void {
  const profileService = ProfileService.getInstance()
  const singboxService = SingBoxService.getInstance()
  const stateMachine = StateMachine.getInstance()

  const broadcastStatusUpdate = async () => {
    try {
      const status = await singboxService.getStatus()
      deps?.broadcast?.(IPC_CHANNELS.PROFILES_UPDATED)
      deps?.broadcast?.(IPC_CHANNELS.STATUS_UPDATED, status)
      deps?.onTrayRefresh?.(status.isRunning)
    } catch {}
  }

  ipcMain.handle(IPC_CHANNELS.GET_PROFILES, (_event, mode?: AppMode) => {
    return profileService.getProfiles(mode)
  })

  ipcMain.handle(IPC_CHANNELS.IMPORT_PROFILE, async (_event, targetMode?: AppMode) => {
    const mainWindow = deps?.getMainWindow?.() ?? null
    if (!mainWindow || mainWindow.isDestroyed()) {
      return { success: false, error: 'Окно недоступно' }
    }

    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Выберите .json конфиг sing-box',
      filters: [{ name: 'sing-box Config (.json)', extensions: ['json'] }],
      properties: ['openFile']
    })

    if (res.canceled || !res.filePaths[0]) {
      return { success: false, canceled: true, error: 'Импорт отменен' }
    }

    const sourcePath = res.filePaths[0]
    let rawContent: string
    try {
      rawContent = fs.readFileSync(sourcePath, 'utf-8')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      return { success: false, error: `Ошибка чтения файла: ${msg}` }
    }

    const originalName = path.basename(sourcePath, '.json')
    const importRes = profileService.importJsonContent(rawContent, originalName, targetMode)

    if (importRes.success) {
      await broadcastStatusUpdate()
    }

    return importRes
  })

  ipcMain.handle(IPC_CHANNELS.IMPORT_VLESS_LINK, async (_event, rawLink: string, targetMode?: AppMode) => {
    const importRes = profileService.importVlessLink(rawLink, targetMode)

    if (importRes.success) {
      await broadcastStatusUpdate()
    }

    return importRes
  })

  ipcMain.handle(IPC_CHANNELS.SELECT_PROFILE, async (_event, profileId: string) => {
    return await stateMachine.withLock(async () => {
      const targetPath = profileService.resolveSafeProfilePath(profileId)
      if (!targetPath || !fs.existsSync(targetPath)) {
        return { success: false, error: 'Профиль не найден' }
      }

      const currentMode: AppMode = SettingsService.getInstance().loadSettings().appMode || 'home'
      const targetMode = profileService.getProfileMode(profileId) || currentMode
      const currentActive = profileService.getActiveProfile(currentMode)
      const isRunning = await singboxService.isRunning()

      // Only restart the live tunnel if switching to a DIFFERENT profile within the currently active mode
      if (isRunning && targetMode === currentMode) {
        if (currentActive && currentActive.id === profileId) {
          return { success: true }
        }

        await singboxService.toggle(false)
        const selectRes = profileService.selectProfile(profileId)
        if (!selectRes.success) {
          await broadcastStatusUpdate()
          return selectRes
        }

        const restartRes = await singboxService.toggle(true)
        await broadcastStatusUpdate()
        if (!restartRes.success) {
          return {
            success: false,
            error: restartRes.error || 'Не удалось переподключиться к выбранному профилю'
          }
        }
        return { success: true }
      }

      const selectRes = profileService.selectProfile(profileId)
      if (selectRes.success) {
        await broadcastStatusUpdate()
      }
      return selectRes
    })
  })

  ipcMain.handle(IPC_CHANNELS.RENAME_PROFILE, async (_event, profileId: string, newName: string) => {
    return await stateMachine.withLock(async () => {
      const renameRes = profileService.renameProfile(profileId, newName)
      if (renameRes.success) {
        await broadcastStatusUpdate()
      }
      return renameRes
    })
  })

  ipcMain.handle(IPC_CHANNELS.DELETE_PROFILE, async (_event, profileId: string) => {
    return await stateMachine.withLock(async () => {
      const isRunning = await singboxService.isRunning()
      if (isRunning) {
        return { success: false, error: 'Нельзя удалять профили при включенном VPN' }
      }

      const deleteRes = profileService.deleteProfile(profileId)
      if (deleteRes.success) {
        await broadcastStatusUpdate()
      }
      return deleteRes
    })
  })

  ipcMain.handle(IPC_CHANNELS.PROFILES_CLEAR_ALL, async (_event, targetMode?: AppMode) => {
    return await stateMachine.withLock(async () => {
      const isRunning = await singboxService.isRunning()
      if (isRunning) {
        return { success: false, error: 'Нельзя удалять профили при включенном VPN' }
      }

      const clearRes = profileService.clearAllProfiles(targetMode)
      if (clearRes.success) {
        await broadcastStatusUpdate()
      }
      return clearRes
    })
  })
}
