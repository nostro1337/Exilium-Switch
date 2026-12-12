import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

vi.mock('../../electron/utils/exec', () => ({
  execFileAsync: vi.fn(async () => ({ stdout: '', stderr: '' })),
  execFileSyncSafe: vi.fn(() => ''),
  runPowerShell: vi.fn(async () => '[]'),
  encodePowerShellCommand: vi.fn((s: string) => Buffer.from(s, 'utf16le').toString('base64')),
  setRegistryDword: vi.fn(async () => true),
  isValidWindowsTimezoneId: vi.fn(() => true)
}))

import { FailsafeService } from '../../electron/services/failsafe.service'
import { SingBoxService } from '../../electron/services/singbox.service'
import { ResidentShieldService } from '../../electron/services/resident-shield.service'
import { ZapretService } from '../../electron/services/zapret.service'
import { SettingsService } from '../../electron/services/settings.service'
import { updateResidentState, clearResidentState, loadResidentState } from '../../electron/services/resident-state'
import * as execModule from '../../electron/utils/exec'

describe('FailsafeService Deep Sanitation Logic (Isolated)', () => {
  let failsafeService: FailsafeService

  beforeEach(() => {
    vi.clearAllMocks()
    vi.restoreAllMocks()
    clearResidentState()
    failsafeService = FailsafeService.getInstance()
    SettingsService.getInstance().saveSettings({ wasZapretActive: false, realZone: 'Tomsk Standard Time' })
  })

  afterEach(() => {
    clearResidentState()
  })

  it('should skip network/timezone rollback on clean launch when no active session state exists', async () => {
    vi.spyOn(SingBoxService.getInstance(), 'isRunning').mockResolvedValue(false)
    const restoreSpy = vi.spyOn(ResidentShieldService.getInstance(), 'restoreRegularNetwork').mockResolvedValue()
    const tzSpy = vi.spyOn(ResidentShieldService.getInstance(), 'setSystemTimezone').mockResolvedValue(true)
    const lfsvcSpy = vi.spyOn(ResidentShieldService.getInstance(), 'startLfsvc').mockResolvedValue(true)

    await failsafeService.runStartupSanitation()

    expect(restoreSpy).not.toHaveBeenCalled()
    expect(tzSpy).not.toHaveBeenCalled()
    expect(lfsvcSpy).not.toHaveBeenCalled()
  })

  it('should execute full crash recovery with IMAGENAME+PID filtered taskkill when sing-box is orphaned', async () => {
    const savedDns = [{ interfaceAlias: 'Ethernet', isDhcp: false, serverAddresses: ['192.168.12.223'] }]
    updateResidentState({
      residentActive: true,
      savedRealZone: 'Russian Standard Time',
      savedDnsByAdapter: savedDns,
      singboxPid: 4321,
      wasZapretActive: true
    })

    vi.spyOn(SingBoxService.getInstance(), 'isRunning')
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)
    const execSpy = vi.spyOn(execModule, 'execFileAsync').mockResolvedValue({ stdout: '', stderr: '' })
    const restoreSpy = vi.spyOn(ResidentShieldService.getInstance(), 'restoreRegularNetwork').mockResolvedValue()
    vi.spyOn(ResidentShieldService.getInstance(), 'getSystemTimezone').mockResolvedValue('W. Europe Standard Time')
    const tzSpy = vi.spyOn(ResidentShieldService.getInstance(), 'setSystemTimezone').mockResolvedValue(true)
    const lfsvcSpy = vi.spyOn(ResidentShieldService.getInstance(), 'startLfsvc').mockResolvedValue(true)
    const zapretSpy = vi.spyOn(ZapretService.getInstance(), 'resumeZapretIfPaused').mockResolvedValue(true)

    await failsafeService.runStartupSanitation()

    expect(execSpy).toHaveBeenCalledWith(
      'taskkill.exe',
      ['/F', '/FI', 'IMAGENAME eq sing-box.exe', '/FI', 'PID eq 4321', '/T'],
      expect.any(Object)
    )
    expect(restoreSpy).toHaveBeenCalledWith(savedDns)
    expect(tzSpy).toHaveBeenCalledWith('Russian Standard Time')
    expect(lfsvcSpy).toHaveBeenCalled()
    expect(zapretSpy).toHaveBeenCalled()
    expect(loadResidentState()).toBeNull()
  })

  it('should NOT invoke taskkill on stale singboxPid when no sing-box.exe is running (prevents PID-reuse kills after reboot)', async () => {
    updateResidentState({
      residentActive: true,
      savedRealZone: 'Tomsk Standard Time',
      singboxPid: 9999
    })

    vi.spyOn(SingBoxService.getInstance(), 'isRunning').mockResolvedValue(false)
    const execSpy = vi.spyOn(execModule, 'execFileAsync').mockResolvedValue({ stdout: '', stderr: '' })
    vi.spyOn(ResidentShieldService.getInstance(), 'restoreRegularNetwork').mockResolvedValue()
    vi.spyOn(ResidentShieldService.getInstance(), 'getSystemTimezone').mockResolvedValue('Tomsk Standard Time')
    vi.spyOn(ResidentShieldService.getInstance(), 'startLfsvc').mockResolvedValue(true)

    await failsafeService.runStartupSanitation()

    expect(execSpy).not.toHaveBeenCalledWith('taskkill.exe', expect.anything(), expect.anything())
    expect(loadResidentState()).toBeNull()
  })

  it('should terminate orphaned sing-box process in Office mode without touching OS network or timezone', async () => {
    vi.spyOn(SingBoxService.getInstance(), 'isRunning').mockResolvedValue(true)
    const stopSpy = vi.spyOn(SingBoxService.getInstance(), 'stop').mockResolvedValue(true)
    const restoreSpy = vi.spyOn(ResidentShieldService.getInstance(), 'restoreRegularNetwork').mockResolvedValue()

    await failsafeService.runStartupSanitation()

    expect(stopSpy).toHaveBeenCalled()
    expect(restoreSpy).not.toHaveBeenCalled()
  })
})
