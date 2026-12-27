import { app } from 'electron'
import path from 'node:path'
import {
  APP_DISPLAY_NAME,
  APP_AUMID,
  APP_AUMID_DEV,
  DEFAULT_REAL_TIMEZONE,
  STATUS_WATCHDOG_INTERVAL_MS
} from '../shared/constants'
import { WindowManager } from './core/window-manager'
import { TrayManager } from './core/tray-manager'
import { NotificationService } from './services/notification.service'
import { SingBoxService } from './services/singbox.service'
import { FailsafeService } from './services/failsafe.service'
import { UpdaterService } from './services/updater.service'
import { LogService } from './services/log.service'
import { SettingsService } from './services/settings.service'
import { ProfileService } from './services/profile.service'
import { SpeedtestService } from './services/speedtest.service'
import { ResidentShieldService } from './services/resident-shield.service'
import { NetworkService } from './services/network.service'
import { ensureCachedIcons, isDevBuild } from './utils/paths'
import { registerAllIpcHandlers } from './ipc'
import { IPC_CHANNELS } from '../shared/ipc-channels'

// ============================================================
// Hardware Acceleration & High-Performance Rendering Flags
// ============================================================
app.commandLine.appendSwitch('enable-gpu-rasterization')
app.commandLine.appendSwitch('enable-zero-copy')
app.commandLine.appendSwitch('ignore-gpu-blocklist')
app.commandLine.appendSwitch('enable-smooth-scrolling')

// ============================================================
// Environment & App Data Isolation (Dev vs Production)
// ============================================================
const isDev = isDevBuild()
const APP_NAME = isDev ? `${APP_DISPLAY_NAME} (Dev)` : APP_DISPLAY_NAME
const AUMID = isDev ? APP_AUMID_DEV : APP_AUMID

app.setName(APP_NAME)
try {
  app.setAppUserModelId(AUMID)
} catch {}

try {
  if (app && typeof app.getPath === 'function') {
    const baseAppData = app.getPath('appData')
    app.setPath('userData', path.join(baseAppData, isDev ? 'ExiliumSwitch-Dev' : 'ExiliumSwitch'))
  }
} catch {}

// ============================================================
// Crash & Emergency Shutdown Handlers (Idempotent Rollback)
// ============================================================
let cleanupExecuted = false

const performEmergencyCleanup = () => {
  if (cleanupExecuted) return
  cleanupExecuted = true
  try {
    const settings = SettingsService.getInstance().loadSettings()
    const realZone = settings.realZone || DEFAULT_REAL_TIMEZONE
    ResidentShieldService.getInstance().syncEmergencyCleanup(realZone)
  } catch {}
  try {
    LogService.getInstance().closeSessionFile()
  } catch {}
}

process.on('uncaughtException', (err) => {
  try {
    LogService.getInstance().addLog(`Критическое исключение: ${err.message}`, 'error')
  } catch {}
  performEmergencyCleanup()
  process.exit(1)
})

process.on('unhandledRejection', (reason) => {
  try {
    LogService.getInstance().addLog(`Необработанный промис: ${String(reason)}`, 'error')
  } catch {}
})

process.on('SIGINT', () => {
  performEmergencyCleanup()
  app.quit()
})

process.on('SIGTERM', () => {
  performEmergencyCleanup()
  app.quit()
})

// ============================================================
// Single Instance Lock (Scoped to userData directory)
// ============================================================
const gotTheLock = app.requestSingleInstanceLock()
if (!gotTheLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    WindowManager.getInstance().showAndFocus()
  })

  // ============================================================
  // Application Bootstrap (Strictly runs only in primary instance)
  // ============================================================
  app.whenReady().then(async () => {
    const logService = LogService.getInstance()
    const singboxService = SingBoxService.getInstance()
    const trayManager = TrayManager.getInstance()
    const windowManager = WindowManager.getInstance()

    // 0. Initialize Live Continuous Session Log File on Disk
    logService.initSessionFile()
    ensureCachedIcons()

    // 1. Startup Sanitation & Network Stack Failsafe
    await FailsafeService.getInstance().runStartupSanitation()

    // 1.5. Auto-detect real Windows timezone on first launch & lock log display timezone
    await SettingsService.getInstance().initializeRealTimezoneIfFirstRun()

    // 2. Explicit one-time profile migration on startup (never inside read-only getProfiles)
    ProfileService.getInstance().migrateAllProfiles()

    // 2.5. Background warmup of physical network adapter cache so first Home-mode toggle is instant
    void NetworkService.getInstance().getPhysicalAdapters().catch(() => {})

    // 3. Windows Integration & Notification Setup
    const notifService = NotificationService.getInstance()
    notifService.registerWindowsIntegration()
    notifService.setMainWindowResolver(
      () => windowManager.getWindow(),
      () => windowManager.showAndFocus()
    )

    // 4. Wire Service Event Listeners (Zero circular core imports inside services)
    SpeedtestService.getInstance().setProgressListener((progress) => {
      windowManager.broadcast(IPC_CHANNELS.SPEEDTEST_PROGRESS, progress)
    })

    const pushStatusToRenderer = async () => {
      const win = windowManager.getWindow()
      if (!win || win.isDestroyed()) return
      try {
        const status = await singboxService.getStatus()
        // Re-verify window is still alive AFTER async await
        if (win && !win.isDestroyed()) {
          win.webContents.send(IPC_CHANNELS.STATUS_UPDATED, status)
        }
      } catch {}
    }

    singboxService.onStateChange((isRunning) => {
      trayManager.updateTrayMenu(isRunning)
      void pushStatusToRenderer()
    })

    // 5. Register Modular IPC Subsystems with injected runtime callbacks
    registerAllIpcHandlers({
      getMainWindow: () => windowManager.getWindow(),
      broadcast: (channel, ...args) => windowManager.broadcast(channel, ...args),
      onTrayRefresh: (isRunning) => trayManager.updateTrayMenu(isRunning),
      setQuitting: (quitting) => windowManager.setQuitting(quitting),
      getWindowMaterial: () => windowManager.getWindowMaterial()
    })

    // 6. Initialize Core Window and Tray
    trayManager.createTray()
    const mainWindow = windowManager.createWindow()

    mainWindow.on('show', () => {
      void pushStatusToRenderer()
    })
    mainWindow.on('restore', () => {
      void pushStatusToRenderer()
    })

    // 7. Connect Real-time Log Streaming to Renderer
    logService.addListener((entry) => {
      windowManager.broadcast(IPC_CHANNELS.SING_BOX_LOG, entry)
    })

    // 8. Initialize Auto-Updater
    UpdaterService.getInstance().init(() => windowManager.getWindow())

    // 9. Event-driven Lightweight PID Watchdog (0.01ms signal-0 check; no 3.5s tzutil/sc spam when idle)
    let lastKnownRunning = false
    let watchdogBusy = false

    setInterval(async () => {
      if (watchdogBusy) return
      watchdogBusy = true
      try {
        const running = await singboxService.isRunning(false)
        if (running !== lastKnownRunning) {
          lastKnownRunning = running
          trayManager.updateTrayMenu(running)
          await pushStatusToRenderer()
        }
      } finally {
        watchdogBusy = false
      }
    }, STATUS_WATCHDOG_INTERVAL_MS)

    logService.addLog('Exilium Switch успешно запущен и готов к работе.', 'success')
  })

  // ============================================================
  // Application Lifecycle
  // ============================================================
  app.on('before-quit', () => {
    WindowManager.getInstance().setQuitting(true)
    performEmergencyCleanup()
  })

  app.on('window-all-closed', () => {
    const settings = SettingsService.getInstance().loadSettings()
    const windowManager = WindowManager.getInstance()
    if (!settings.minimizeToTray || windowManager.isAppQuitting()) {
      app.quit()
    }
  })
}
