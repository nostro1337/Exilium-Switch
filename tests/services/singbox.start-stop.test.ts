import { describe, it, expect, beforeEach, vi } from 'vitest'
import { EventEmitter } from 'node:events'

const { spawnMock } = vi.hoisted(() => ({
  spawnMock: vi.fn()
}))

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>()
  return {
    ...actual,
    default: {
      ...actual,
      spawn: spawnMock
    },
    spawn: spawnMock
  }
})

vi.mock('../../electron/utils/exec', () => ({
  execFileAsync: vi.fn(async () => ({ stdout: '', stderr: '' })),
  execFileSyncSafe: vi.fn(() => ''),
  runPowerShell: vi.fn(async () => '[]'),
  encodePowerShellCommand: vi.fn((s: string) => Buffer.from(s, 'utf16le').toString('base64')),
  setRegistryDword: vi.fn(async () => true),
  isValidWindowsTimezoneId: vi.fn(() => true)
}))

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => 'C:\\MockAppData'),
    getAppPath: vi.fn(() => 'C:\\MockAppPath'),
    getVersion: vi.fn(() => '1.6.5'),
    quit: vi.fn()
  },
  BrowserWindow: vi.fn(),
  Notification: {
    isSupported: vi.fn(() => false)
  }
}))

import fs from 'node:fs'
import { SingBoxService } from '../../electron/services/singbox.service'
import { ProfileService } from '../../electron/services/profile.service'
import { NetworkService } from '../../electron/services/network.service'
import { ResidentShieldService } from '../../electron/services/resident-shield.service'
import { ZapretService } from '../../electron/services/zapret.service'
import { NotificationService } from '../../electron/services/notification.service'
import { LogService } from '../../electron/services/log.service'
import { StateMachine } from '../../electron/core/state-machine'

function createMockChild(pid = 8888) {
  const child = new EventEmitter() as any
  child.stdout = new EventEmitter()
  child.stderr = new EventEmitter()
  child.pid = pid
  child.killed = false
  child.kill = vi.fn(() => {
    child.killed = true
  })
  child.unref = vi.fn()
  return child
}

describe('SingBoxService Lifecycle, Line Buffering, isStopping & Crash Rollback', () => {
  let singboxService: SingBoxService

  beforeEach(() => {
    vi.restoreAllMocks()
    spawnMock.mockReset()
    singboxService = SingBoxService.getInstance()
    ;(singboxService as any).childProcess = null
    ;(singboxService as any).startTime = null
    ;(singboxService as any).isStopping = false
  })

  it('should return false on start when binary or active profile is missing', async () => {
    vi.spyOn(singboxService, 'getBinaryPath').mockReturnValueOnce(null)
    expect(await singboxService.start()).toBe(false)

    vi.spyOn(singboxService, 'getBinaryPath').mockReturnValueOnce({ exePath: 'C:\\sb\\sing-box.exe', dir: 'C:\\sb' })
    vi.spyOn(ProfileService.getInstance(), 'getActiveProfile').mockReturnValueOnce(null)
    expect(await singboxService.start()).toBe(false)
  })

  it('should spawn without child.unref(), buffer split stdout lines, and suppress red alert on normal stop()', async () => {
    const child = createMockChild(9191)
    spawnMock.mockReturnValue(child)

    vi.spyOn(singboxService, 'getBinaryPath').mockReturnValue({ exePath: 'C:\\sb\\sing-box.exe', dir: 'C:\\sb' })
    vi.spyOn(ProfileService.getInstance(), 'getActiveProfile').mockReturnValue({
      id: 'active-mock',
      name: 'Active Mock',
      filename: 'active-mock.json',
      path: 'C:\\test.json',
      mode: 'home',
      createdAt: Date.now()
    })
    vi.spyOn(ProfileService.getInstance(), 'migrateProfileFile').mockReturnValue(false)
    const origExists = fs.existsSync
    vi.spyOn(fs, 'existsSync').mockImplementation((p) => String(p) === 'C:\\test.json' || origExists(p))
    vi.spyOn(NetworkService.getInstance(), 'flushDns').mockResolvedValue()
    vi.spyOn(process, 'kill').mockImplementation(() => true as any)

    const parseSpy = vi.spyOn(LogService.getInstance(), 'parseSingBoxLine')
    const notifSpy = vi.spyOn(NotificationService.getInstance(), 'showNotification')
    const stateEvents: boolean[] = []
    const unsub = singboxService.onStateChange((running) => stateEvents.push(running))

    const started = await singboxService.start()
    expect(started).toBe(true)
    // Must NOT detach process via unref()
    expect(child.unref).not.toHaveBeenCalled()
    expect(stateEvents).toContain(true)

    // Verify line buffering across split chunks
    child.stdout.emit('data', Buffer.from('INFO [inbound] partial '))
    expect(parseSpy).not.toHaveBeenCalled()
    child.stdout.emit('data', Buffer.from('complete line\n'))
    expect(parseSpy).toHaveBeenCalledWith('INFO [inbound] partial complete line')

    // Normal stop() emits non-zero exit while isStopping === true -> NO red crash notification!
    vi.spyOn(process, 'kill').mockImplementation(() => {
      throw new Error('ESRCH')
    })
    child.kill.mockImplementation(() => {
      child.emit('exit', 1, 'SIGTERM')
    })

    await singboxService.stop()
    expect(notifSpy).not.toHaveBeenCalled()
    expect(stateEvents[stateEvents.length - 1]).toBe(false)
    unsub()
  })

  it('should automatically rollback ResidentShield, Zapret and StateMachine on unexpected runtime crash', async () => {
    const child = createMockChild(9292)
    spawnMock.mockReturnValue(child)

    vi.spyOn(singboxService, 'getBinaryPath').mockReturnValue({ exePath: 'C:\\sb\\sing-box.exe', dir: 'C:\\sb' })
    vi.spyOn(ProfileService.getInstance(), 'getActiveProfile').mockReturnValue({
      id: 'active-mock',
      name: 'Active Mock',
      filename: 'active-mock.json',
      path: 'C:\\test.json',
      mode: 'home',
      createdAt: Date.now()
    })
    vi.spyOn(ProfileService.getInstance(), 'migrateProfileFile').mockReturnValue(false)
    const origExists = fs.existsSync
    vi.spyOn(fs, 'existsSync').mockImplementation((p) => String(p) === 'C:\\test.json' || origExists(p))
    vi.spyOn(NetworkService.getInstance(), 'flushDns').mockResolvedValue()
    vi.spyOn(process, 'kill').mockImplementation(() => true as any)

    const disableResidentSpy = vi.spyOn(ResidentShieldService.getInstance(), 'disableResidentMode').mockResolvedValue()
    const resumeZapretSpy = vi.spyOn(ZapretService.getInstance(), 'resumeZapretIfPaused').mockResolvedValue(true)
    const notifSpy = vi.spyOn(NotificationService.getInstance(), 'showNotification')

    const started = await singboxService.start()
    expect(started).toBe(true)

    // Simulate unexpected crash while running
    child.emit('exit', 2, null)
    await new Promise(r => setTimeout(r, 30))

    expect(notifSpy).toHaveBeenCalledWith('Соединение прервано', expect.stringContaining('неожиданно остановился'), true)
    expect(disableResidentSpy).toHaveBeenCalled()
    expect(resumeZapretSpy).toHaveBeenCalled()
    expect(StateMachine.getInstance().getState()).toBe('error')
  })

  it('should ignore late exit event firing AFTER normal stop() finishes without false error logs or crash alerts', async () => {
    const child = createMockChild(9393)
    spawnMock.mockReturnValue(child)

    vi.spyOn(singboxService, 'getBinaryPath').mockReturnValue({ exePath: 'C:\\sb\\sing-box.exe', dir: 'C:\\sb' })
    vi.spyOn(ProfileService.getInstance(), 'getActiveProfile').mockReturnValue({
      id: 'active-mock',
      name: 'Active Mock',
      filename: 'active-mock.json',
      path: 'C:\\test.json',
      mode: 'home',
      createdAt: Date.now()
    })
    vi.spyOn(ProfileService.getInstance(), 'migrateProfileFile').mockReturnValue(false)
    const origExists = fs.existsSync
    vi.spyOn(fs, 'existsSync').mockImplementation((p) => String(p) === 'C:\\test.json' || origExists(p))
    vi.spyOn(NetworkService.getInstance(), 'flushDns').mockResolvedValue()
    vi.spyOn(process, 'kill').mockImplementation(() => true as any)

    const logSpy = vi.spyOn(LogService.getInstance(), 'addLog')
    const notifSpy = vi.spyOn(NotificationService.getInstance(), 'showNotification')

    expect(await singboxService.start()).toBe(true)

    vi.spyOn(process, 'kill').mockImplementation(() => {
      throw new Error('ESRCH')
    })

    // stop() completes BEFORE child emits its asynchronous 'exit' event
    await singboxService.stop()
    logSpy.mockClear()
    notifSpy.mockClear()

    // Late 'exit' arrives after stop() has already reset isStopping = false
    child.emit('exit', 1, 'SIGTERM')
    await new Promise(r => setTimeout(r, 20))

    expect(notifSpy).not.toHaveBeenCalled()
    expect(logSpy).not.toHaveBeenCalledWith(expect.stringContaining('завершился при старте'), 'error')
  })
})
