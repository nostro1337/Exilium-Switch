import { describe, it, expect, beforeEach, vi } from 'vitest'

const handlers: Record<string, Function> = {}
const listeners: Record<string, Function> = {}

vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: Function) => {
      handlers[channel] = handler
    }),
    on: vi.fn((channel: string, listener: Function) => {
      listeners[channel] = listener
    })
  },
  dialog: {
    showOpenDialog: vi.fn(async () => ({ canceled: true, filePaths: [] })),
    showSaveDialog: vi.fn(async () => ({ canceled: true, filePath: '' }))
  },
  shell: {
    openPath: vi.fn(async () => ''),
    writeShortcutLink: vi.fn()
  },
  app: {
    getPath: vi.fn(() => 'C:\\MockAppData'),
    getAppPath: vi.fn(() => 'C:\\MockAppPath'),
    getVersion: vi.fn(() => '1.6.5'),
    setLoginItemSettings: vi.fn(),
    isPackaged: false,
    quit: vi.fn()
  },
  BrowserWindow: vi.fn(),
  Notification: {
    isSupported: vi.fn(() => false)
  }
}))

vi.mock('electron-updater', () => ({
  autoUpdater: {
    autoDownload: false,
    autoInstallOnAppQuit: false,
    setFeedURL: vi.fn(),
    on: vi.fn(),
    checkForUpdates: vi.fn(async () => ({ updateInfo: { version: '1.6.5' } })),
    downloadUpdate: vi.fn(async () => {}),
    quitAndInstall: vi.fn()
  }
}))

vi.mock('../../electron/utils/exec', () => ({
  execFileAsync: vi.fn(async () => ({ stdout: '', stderr: '' })),
  execFileSyncSafe: vi.fn(() => ''),
  runPowerShell: vi.fn(async () => '{}'),
  encodePowerShellCommand: vi.fn((s: string) => Buffer.from(s, 'utf16le').toString('base64')),
  setRegistryDword: vi.fn(async () => true),
  isValidWindowsTimezoneId: vi.fn(() => true)
}))

import { registerAllIpcHandlers } from '../../electron/ipc'
import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { SingBoxService } from '../../electron/services/singbox.service'
import { AuditService } from '../../electron/services/audit.service'
import { NetworkService } from '../../electron/services/network.service'
import { LogService } from '../../electron/services/log.service'

describe('IPC Handlers Execution Suite (Isolated)', () => {
  const broadcastMock = vi.fn()
  const trayRefreshMock = vi.fn()
  const setQuittingMock = vi.fn()
  const mockWindow = {
    isDestroyed: vi.fn(() => false),
    isMaximized: vi.fn(() => false),
    minimize: vi.fn(),
    maximize: vi.fn(),
    unmaximize: vi.fn(),
    hide: vi.fn(),
    webContents: { send: vi.fn() }
  }

  beforeEach(() => {
    vi.clearAllMocks()
    registerAllIpcHandlers({
      getMainWindow: () => mockWindow as any,
      broadcast: broadcastMock,
      onTrayRefresh: trayRefreshMock,
      setQuitting: setQuittingMock
    })
  })

  it('should execute VPN handlers (GET_STATUS, TOGGLE_VPN, SET_APP_MODE) with SETTINGS_UPDATED and tray refresh', async () => {
    vi.spyOn(SingBoxService.getInstance(), 'isRunning').mockResolvedValue(false)
    vi.spyOn(SingBoxService.getInstance(), 'toggle').mockResolvedValue({ success: true, isRunning: false })
    vi.spyOn(SingBoxService.getInstance(), 'getStatus').mockResolvedValue({
      isRunning: false,
      currentZone: 'Tomsk Standard Time',
      lfsvcStatus: 'Running',
      uptimeSeconds: 0,
      appMode: 'office'
    })

    const status = await handlers[IPC_CHANNELS.GET_STATUS]()
    expect(status).toBeDefined()

    const toggleRes = await handlers[IPC_CHANNELS.TOGGLE_VPN]({}, false)
    expect(toggleRes).toEqual({ success: true, isRunning: false })
    expect(trayRefreshMock).toHaveBeenCalledWith(false)

    const modeRes = await handlers[IPC_CHANNELS.SET_APP_MODE]({}, 'office')
    expect(modeRes).toEqual({ success: true, mode: 'office' })
    expect(broadcastMock).toHaveBeenCalledWith(IPC_CHANNELS.SETTINGS_UPDATED, expect.objectContaining({ appMode: 'office' }))
    expect(broadcastMock).toHaveBeenCalledWith(IPC_CHANNELS.STATUS_UPDATED, expect.any(Object))

    // Reject removed/invalid mode
    const invalidModeRes = await handlers[IPC_CHANNELS.SET_APP_MODE]({}, 'gaming')
    expect(invalidModeRes.success).toBe(false)

    await handlers[IPC_CHANNELS.SET_APP_MODE]({}, 'home')
  })

  it('should return error from SET_APP_MODE when hot-switch restart fails', async () => {
    vi.spyOn(SingBoxService.getInstance(), 'isRunning').mockResolvedValue(true)
    vi.spyOn(SingBoxService.getInstance(), 'toggle')
      .mockResolvedValueOnce({ success: true, isRunning: false })
      .mockResolvedValueOnce({ success: false, isRunning: false, error: 'Сначала добавьте .json конфиг' })
    vi.spyOn(SingBoxService.getInstance(), 'getStatus').mockResolvedValue({
      isRunning: false,
      currentZone: 'Tomsk Standard Time',
      lfsvcStatus: 'Running',
      uptimeSeconds: 0,
      appMode: 'office'
    })

    const res = await handlers[IPC_CHANNELS.SET_APP_MODE]({}, 'office')
    expect(res.success).toBe(false)
    expect(res.error).toContain('добавьте')
  })

  it('should execute Profile handlers including RENAME_PROFILE and path-traversal protection', async () => {
    vi.spyOn(SingBoxService.getInstance(), 'isRunning').mockResolvedValue(false)

    const profiles = await handlers[IPC_CHANNELS.GET_PROFILES]({}, 'home')
    expect(Array.isArray(profiles)).toBe(true)

    const selectRes = await handlers[IPC_CHANNELS.SELECT_PROFILE]({}, '../escape')
    expect(selectRes.success).toBe(false)

    const renameRes = await handlers[IPC_CHANNELS.RENAME_PROFILE]({}, '../escape', 'NewName')
    expect(renameRes.success).toBe(false)

    const deleteRes = await handlers[IPC_CHANNELS.DELETE_PROFILE]({}, '../escape')
    expect(deleteRes.success).toBe(false)

    const clearRes = await handlers[IPC_CHANNELS.PROFILES_CLEAR_ALL]({}, 'home')
    expect(clearRes.success).toBe(true)
  })

  it('should execute Settings handlers (GET_SETTINGS, SAVE_SETTINGS)', async () => {
    const settings = await handlers[IPC_CHANNELS.GET_SETTINGS]()
    expect(settings).toBeDefined()

    const updated = await handlers[IPC_CHANNELS.SAVE_SETTINGS]({}, { autoStart: false })
    expect(updated.autoStart).toBe(false)
    expect(broadcastMock).toHaveBeenCalledWith(IPC_CHANNELS.SETTINGS_UPDATED, updated)
  })

  it('should execute System handlers (RUN_SYSTEM_AUDIT, TEST_LATENCY, IS_DEV_BUILD)', async () => {
    vi.spyOn(AuditService.getInstance(), 'performAudit').mockResolvedValueOnce({
      hostname: 'MOCK',
      currentUser: 'MOCK\\User',
      isAdministrator: true,
      domainJoined: false,
      domainName: 'WORKGROUP',
      domainControllers: [],
      dnsServers: [],
      dnsSuffixes: [],
      defaultGateway: '',
      ipAddress: '',
      vpsReachable: true,
      vpsLatencyMs: 42,
      recommendedMode: 'home',
      recommendationReason: 'ok',
      checks: [],
      readyCount: 0,
      totalCount: 0,
      fixableCount: 0
    })
    vi.spyOn(NetworkService.getInstance(), 'testLatency').mockResolvedValueOnce({ latencyMs: 42 })

    const audit = await handlers[IPC_CHANNELS.RUN_SYSTEM_AUDIT]()
    expect(audit.hostname).toBe('MOCK')

    const latency = await handlers[IPC_CHANNELS.TEST_LATENCY]()
    expect(latency.latencyMs).toBe(42)

    const isDev = await handlers[IPC_CHANNELS.IS_DEV_BUILD]()
    expect(typeof isDev).toBe('boolean')
  })

  it('should execute Log handlers including LOGS_CLEAR', async () => {
    LogService.getInstance().addLog('Test entry before clear', 'info')
    expect((await handlers[IPC_CHANNELS.GET_RECENT_LOGS]()).length).toBeGreaterThan(0)

    const clearRes = await handlers[IPC_CHANNELS.LOGS_CLEAR]()
    expect(clearRes).toEqual({ success: true })
    expect(await handlers[IPC_CHANNELS.GET_RECENT_LOGS]()).toEqual([])

    await expect(handlers[IPC_CHANNELS.OPEN_LOGS_FOLDER]()).resolves.not.toThrow()
  })

  it('should execute Updater handlers', async () => {
    const version = await handlers[IPC_CHANNELS.GET_APP_VERSION]()
    expect(version).toBe('1.6.5')

    const check = await handlers[IPC_CHANNELS.CHECK_FOR_UPDATES]()
    expect(check.success).toBe(true)

    const download = await handlers[IPC_CHANNELS.START_UPDATE_DOWNLOAD]()
    expect(download.success).toBe(true)
  })

  it('should execute Window listeners cleanly', async () => {
    listeners[IPC_CHANNELS.WINDOW_MINIMIZE]()
    expect(mockWindow.minimize).toHaveBeenCalled()

    listeners[IPC_CHANNELS.WINDOW_TOGGLE_MAXIMIZE]()
    expect(mockWindow.maximize).toHaveBeenCalled()

    const isMax = await handlers[IPC_CHANNELS.WINDOW_IS_MAXIMIZED]()
    expect(isMax).toBe(false)

    listeners[IPC_CHANNELS.WINDOW_CLOSE]()
  })
})
