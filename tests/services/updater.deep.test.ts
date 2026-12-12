import { describe, it, expect, beforeEach, vi } from 'vitest'

const mockSend = vi.fn()
let windowDestroyed = false
const mockWin: any = {
  isDestroyed: () => windowDestroyed,
  webContents: { send: mockSend }
}

let mockRemoteVersion = '1.7.0'
let mockIsPackaged = true

vi.mock('electron-updater', () => ({
  autoUpdater: {
    autoDownload: false,
    autoInstallOnAppQuit: false,
    setFeedURL: vi.fn(),
    on: vi.fn(),
    checkForUpdates: vi.fn(async () => ({
      updateInfo: {
        version: mockRemoteVersion,
        releaseDate: '2026-12-12',
        releaseNotes: 'Update notes'
      }
    })),
    downloadUpdate: vi.fn(async () => {}),
    quitAndInstall: vi.fn()
  }
}))

vi.mock('electron', () => ({
  app: {
    getVersion: vi.fn(() => '1.6.5'),
    get isPackaged() {
      return mockIsPackaged
    }
  },
  BrowserWindow: vi.fn(),
  Notification: {
    isSupported: vi.fn(() => false)
  }
}))

import { UpdaterService, compareSemver } from '../../electron/services/updater.service'
import { IPC_CHANNELS } from '../../shared/ipc-channels'

describe('UpdaterService Semver, Destroyed Window Guard & Dev Mode', () => {
  let updaterService: UpdaterService

  beforeEach(() => {
    vi.clearAllMocks()
    windowDestroyed = false
    mockIsPackaged = true
    mockRemoteVersion = '1.7.0'
    delete process.env.EXILIUM_DEV_BUILD
    const prevNodeEnv = process.env.NODE_ENV
    if (prevNodeEnv === 'development') delete process.env.NODE_ENV

    updaterService = UpdaterService.getInstance()
    ;(updaterService as any).isInitialized = false
    updaterService.init(() => mockWin)
  })

  it('should compare semver versions accurately including v-prefix and pre-releases', () => {
    expect(compareSemver('1.7.0', '1.6.5')).toBeGreaterThan(0)
    expect(compareSemver('v2.0.0', '1.9.9')).toBeGreaterThan(0)
    expect(compareSemver('1.6.5', '1.6.5')).toBe(0)
    expect(compareSemver('1.6.4', '1.6.5')).toBeLessThan(0)
    expect(compareSemver('1.6.5', '1.6.5-beta.1')).toBeGreaterThan(0)
    expect(compareSemver('1.6.5-beta.1', '1.6.5')).toBeLessThan(0)
  })

  it('should return updateAvailable: true only when remote semver is strictly newer', async () => {
    mockRemoteVersion = '1.7.0'
    const resNewer = await updaterService.checkForUpdates()
    expect(resNewer.success).toBe(true)
    expect(resNewer.updateAvailable).toBe(true)
    expect(resNewer.version).toBe('1.7.0')

    mockRemoteVersion = '1.6.5'
    const resSame = await updaterService.checkForUpdates()
    expect(resSame.success).toBe(true)
    expect(resSame.updateAvailable).toBe(false)

    mockRemoteVersion = '1.6.2'
    const resOlder = await updaterService.checkForUpdates()
    expect(resOlder.success).toBe(true)
    expect(resOlder.updateAvailable).toBe(false)
  })

  it('should immediately notify UPDATER_NOT_AVAILABLE in Dev mode so spinner never hangs', async () => {
    mockIsPackaged = false
    const res = await updaterService.checkForUpdates()
    expect(res.success).toBe(true)
    expect(res.updateAvailable).toBe(false)
    expect(mockSend).toHaveBeenCalledWith(IPC_CHANNELS.UPDATER_NOT_AVAILABLE)
  })

  it('should skip webContents.send safely when window is destroyed', async () => {
    windowDestroyed = true
    mockIsPackaged = false
    await updaterService.checkForUpdates()
    expect(mockSend).not.toHaveBeenCalled()
  })

  it('should download update successfully', async () => {
    const res = await updaterService.downloadUpdate()
    expect(res.success).toBe(true)
  })
})
