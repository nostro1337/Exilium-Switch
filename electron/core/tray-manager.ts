import { app, Tray, Menu, nativeImage, type MenuItemConstructorOptions } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { ensureCachedIcons, isDevBuild } from '../utils/paths'
import { WindowManager } from './window-manager'
import { StateMachine } from './state-machine'
import { SingBoxService } from '../services/singbox.service'
import { NetworkService } from '../services/network.service'
import { ProfileService } from '../services/profile.service'
import { SettingsService } from '../services/settings.service'
import { UpdaterService } from '../services/updater.service'
import { LogService } from '../services/log.service'
import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { formatProfileCompactName } from '../../shared/profile-display'
import type { AppMode } from '../../shared/types'

export class TrayManager {
  private static instance: TrayManager
  private tray: Tray | null = null

  private constructor() {}

  public static getInstance(): TrayManager {
    if (!TrayManager.instance) {
      TrayManager.instance = new TrayManager()
    }
    return TrayManager.instance
  }

  /**
   * Build a razor-sharp multi-DPI tray icon using dedicated full-bleed vector-rendered PNGs
   * at 1.0x (16px), 1.25x (20px), 1.5x (24px), 2.0x (32px), and 3.0x (48px) so Windows 11
   * tray scaling matches native icons (Discord/Telegram/Steam) with zero blur.
   */
  private buildCrispTrayIcon(pngPath: string, icoPath: string): Electron.NativeImage | null {
    const appPath = (app && typeof app.getAppPath === 'function') ? app.getAppPath() : process.cwd()
    const resPath = process.resourcesPath || ''

    const trayDirs = [resPath, path.join(appPath, 'build'), path.resolve('build')].filter(Boolean)
    const dpiSpecs: Array<{ scaleFactor: number; size: number; file: string }> = [
      { scaleFactor: 1.0, size: 16, file: 'tray-icon-16.png' },
      { scaleFactor: 1.25, size: 20, file: 'tray-icon-20.png' },
      { scaleFactor: 1.5, size: 24, file: 'tray-icon-24.png' },
      { scaleFactor: 2.0, size: 32, file: 'tray-icon-32.png' },
      { scaleFactor: 3.0, size: 48, file: 'tray-icon-48.png' }
    ]

    if (typeof nativeImage.createEmpty === 'function') {
      for (const dir of trayDirs) {
        const base16 = path.join(dir, 'tray-icon-16.png')
        if (!fs.existsSync(base16)) continue
        try {
          const multi = nativeImage.createEmpty()
          if (multi && typeof multi.addRepresentation === 'function') {
            let added = 0
            for (const spec of dpiSpecs) {
              const filePath = path.join(dir, spec.file)
              if (fs.existsSync(filePath) && fs.statSync(filePath).size > 50) {
                multi.addRepresentation({
                  scaleFactor: spec.scaleFactor,
                  width: spec.size,
                  height: spec.size,
                  buffer: fs.readFileSync(filePath)
                })
                added++
              }
            }
            if (added > 0 && (typeof multi.isEmpty !== 'function' || !multi.isEmpty())) {
              return multi
            }
          }
        } catch {}
      }
    }

    const pngCandidates = [
      path.join(resPath, 'tray-icon.png'),
      path.join(appPath, 'build', 'tray-icon.png'),
      path.resolve('build', 'tray-icon.png'),
      pngPath,
      path.join(resPath, 'icon.png'),
      path.join(appPath, 'build', 'icon.png'),
      path.resolve('build', 'icon.png'),
      path.join(appPath, 'public', 'ExiliumIcon.png')
    ]

    for (const candidate of pngCandidates) {
      if (!fs.existsSync(candidate)) continue
      try {
        if (fs.statSync(candidate).size <= 50) continue
        const source = nativeImage.createFromPath(candidate)
        if (!source || (typeof source.isEmpty === 'function' && source.isEmpty())) continue

        // Prefer multi-resolution representation when supported by Electron runtime
        if (
          typeof nativeImage.createEmpty === 'function' &&
          typeof source.resize === 'function'
        ) {
          const img16 = source.resize({ width: 16, height: 16, quality: 'best' })
          const img32 = source.resize({ width: 32, height: 32, quality: 'best' })
          if (typeof img16?.toPNG === 'function' && typeof img32?.toPNG === 'function') {
            const multi = nativeImage.createEmpty()
            if (multi && typeof multi.addRepresentation === 'function') {
              multi.addRepresentation({ scaleFactor: 1.0, width: 16, height: 16, buffer: img16.toPNG() })
              multi.addRepresentation({ scaleFactor: 2.0, width: 32, height: 32, buffer: img32.toPNG() })
              if (typeof multi.isEmpty !== 'function' || !multi.isEmpty()) {
                return multi
              }
            }
          }
          return img16
        }

        return typeof source.resize === 'function' ? source.resize({ width: 16, height: 16 }) : source
      } catch {}
    }

    // Fallback: ICO without resize
    const icoCandidates = [
      icoPath,
      path.join(resPath, 'icon.ico'),
      path.join(appPath, 'build', 'icon.ico'),
      path.resolve('build', 'icon.ico')
    ]

    for (const candidate of icoCandidates) {
      if (!fs.existsSync(candidate)) continue
      try {
        if (fs.statSync(candidate).size <= 50) continue
        const img = nativeImage.createFromPath(candidate)
        if (img && (typeof img.isEmpty !== 'function' || !img.isEmpty())) {
          return img
        }
      } catch {}
    }

    return null
  }

  public createTray(): void {
    try {
      const { icoPath, pngPath } = ensureCachedIcons()
      const resPath = process.resourcesPath || ''
      const icon = this.buildCrispTrayIcon(pngPath, icoPath)

      const isDev = isDevBuild()
      const title = isDev ? 'Exilium Switch [DEV BUILD]' : 'Exilium Switch'

      if (icon && (typeof icon.isEmpty !== 'function' || !icon.isEmpty())) {
        this.tray = new Tray(icon)
      } else if (fs.existsSync(icoPath)) {
        this.tray = new Tray(icoPath)
      } else {
        const fallback = path.join(resPath, 'icon.ico')
        this.tray = new Tray(fallback)
      }

      this.tray.setToolTip(title)

      const showWindow = () => {
        WindowManager.getInstance().showAndFocus()
      }

      this.tray.on('click', showWindow)
      this.tray.on('double-click', showWindow)
      this.updateTrayMenu(false)
    } catch (err) {
      LogService.getInstance().addLog(`Ошибка создания системного трея: ${err}`, 'error')
    }
  }

  private async broadcastFullState(isRunning: boolean): Promise<void> {
    const windowManager = WindowManager.getInstance()
    const singboxService = SingBoxService.getInstance()
    const settings = SettingsService.getInstance().loadSettings()
    windowManager.broadcast(IPC_CHANNELS.SETTINGS_UPDATED, settings)
    windowManager.broadcast(IPC_CHANNELS.PROFILES_UPDATED)
    try {
      const status = await singboxService.getStatus()
      windowManager.broadcast(IPC_CHANNELS.STATUS_UPDATED, status)
      this.updateTrayMenu(status.isRunning)
    } catch {
      this.updateTrayMenu(isRunning)
    }
  }

  private async switchModeFromTray(mode: AppMode): Promise<void> {
    const stateMachine = StateMachine.getInstance()
    const singboxService = SingBoxService.getInstance()
    const settingsService = SettingsService.getInstance()

    try {
      await stateMachine.withLock(async () => {
        const current = settingsService.loadSettings()
        if ((current.appMode || 'home') === mode) return

        const running = await singboxService.isRunning()
        if (running) {
          await singboxService.toggle(false)
          settingsService.saveSettings({ appMode: mode })
          const restartRes = await singboxService.toggle(true)
          await this.broadcastFullState(restartRes.isRunning)
        } else {
          settingsService.saveSettings({ appMode: mode })
          await this.broadcastFullState(false)
        }
      })
    } catch (err) {
      LogService.getInstance().addLog(`Не удалось переключить режим из трея: ${err}`, 'warn')
    }
  }

  private async switchProfileFromTray(profileId: string): Promise<void> {
    const stateMachine = StateMachine.getInstance()
    const singboxService = SingBoxService.getInstance()
    const profileService = ProfileService.getInstance()

    try {
      await stateMachine.withLock(async () => {
        const currentActive = profileService.getActiveProfile()
        if (currentActive && currentActive.id === profileId) {
          return
        }

        const running = await singboxService.isRunning()
        if (running) {
          await singboxService.toggle(false)
          const selectRes = profileService.selectProfile(profileId)
          if (selectRes.success) {
            const restartRes = await singboxService.toggle(true)
            await this.broadcastFullState(restartRes.isRunning)
          } else {
            await this.broadcastFullState(false)
          }
        } else {
          profileService.selectProfile(profileId)
          await this.broadcastFullState(false)
        }
      })
    } catch (err) {
      LogService.getInstance().addLog(`Не удалось переключить профиль из трея: ${err}`, 'warn')
    }
  }

  public updateTrayMenu(isRunning: boolean): void {
    if (!this.tray) return

    const isDev = isDevBuild()
    const version = (app && typeof app.getVersion === 'function') ? app.getVersion() : '2.0.3'
    const devLabel = isDev ? ' [DEV BUILD]' : ''
    const settings = SettingsService.getInstance().loadSettings()
    const currentMode: AppMode = settings.appMode === 'office' ? 'office' : 'home'
    const profileService = ProfileService.getInstance()
    const activeProfile = profileService.getActiveProfile(currentMode)
    const profiles = profileService.getProfiles(currentMode)
    const profileName = activeProfile ? formatProfileCompactName(activeProfile.name) : 'Профиль не выбран'

    const modeSubmenu: MenuItemConstructorOptions[] = [
      {
        label: 'Дом (полная защита)',
        type: 'radio',
        checked: currentMode === 'home',
        click: () => {
          void this.switchModeFromTray('home')
        }
      },
      {
        label: 'Офис (корпоративная сеть)',
        type: 'radio',
        checked: currentMode === 'office',
        click: () => {
          void this.switchModeFromTray('office')
        }
      }
    ]

    const profileSubmenu: MenuItemConstructorOptions[] =
      profiles.length > 0
        ? profiles.map((p) => ({
            label: formatProfileCompactName(p.name),
            type: 'radio' as const,
            checked: Boolean(activeProfile && p.id === activeProfile.id),
            click: () => {
              void this.switchProfileFromTray(p.id)
            }
          }))
        : [{ label: 'Нет профилей для текущего режима', enabled: false }]

    const contextMenu = Menu.buildFromTemplate([
      { label: `Exilium Switch v${version}${devLabel}`, enabled: false },
      {
        label: isRunning ? `● Подключено · ${profileName}` : `○ Отключено · ${profileName}`,
        enabled: false
      },
      { type: 'separator' },
      {
        label: isRunning ? 'Отключить VPN' : 'Подключить VPN',
        click: async () => {
          await SingBoxService.getInstance().toggle()
        }
      },
      {
        label: `Режим работы: ${currentMode === 'office' ? 'Офис' : 'Дом'}`,
        submenu: modeSubmenu
      },
      {
        label: 'Профиль',
        submenu: profileSubmenu
      },
      { type: 'separator' },
      {
        label: 'Диагностика устройства',
        click: () => {
          const wm = WindowManager.getInstance()
          wm.showAndFocus()
          wm.broadcast(IPC_CHANNELS.OPEN_DIAGNOSIS_MODAL)
        }
      },
      {
        label: 'Сбросить кэш DNS',
        click: async () => {
          await NetworkService.getInstance().flushDns()
          LogService.getInstance().addLog('Кэш DNS очищен.', 'success', 'security')
        }
      },
      {
        label: 'Проверить обновления',
        click: () => {
          const wm = WindowManager.getInstance()
          wm.showAndFocus()
          wm.broadcast(IPC_CHANNELS.OPEN_UPDATE_MODAL)
          void UpdaterService.getInstance().checkForUpdates()
        }
      },
      { type: 'separator' },
      {
        label: 'Открыть Exilium Switch',
        click: () => {
          WindowManager.getInstance().showAndFocus()
        }
      },
      {
        label: 'Выход',
        click: () => {
          WindowManager.getInstance().setQuitting(true)
          app.quit()
        }
      }
    ])

    this.tray.setContextMenu(contextMenu)
    this.tray.setToolTip(
      `Exilium Switch${devLabel} — ${isRunning ? `Подключено (${profileName})` : 'Отключено'}`
    )
  }
}
