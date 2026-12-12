import { describe, it, expect, beforeEach, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

vi.mock('electron', () => ({
  app: {
    setLoginItemSettings: vi.fn(),
    isPackaged: true,
    getPath: vi.fn(() => 'C:\\MockAppData'),
    getAppPath: vi.fn(() => 'C:\\MockAppPath'),
    getVersion: vi.fn(() => '1.6.5')
  }
}))

vi.mock('../../electron/utils/exec', () => ({
  execFileAsync: vi.fn(async () => ({ stdout: 'SUCCESS', stderr: '' })),
  execFileSyncSafe: vi.fn(() => ''),
  runPowerShell: vi.fn(async () => ''),
  encodePowerShellCommand: vi.fn((s: string) => Buffer.from(s, 'utf16le').toString('base64')),
  setRegistryDword: vi.fn(async () => true),
  isValidWindowsTimezoneId: vi.fn(() => true)
}))

import { SettingsService } from '../../electron/services/settings.service'
import { getAppDataDir } from '../../electron/utils/paths'
import * as execModule from '../../electron/utils/exec'

describe('SettingsService Task Scheduler AutoStart (N2) & Timezone Integrity', () => {
  let settingsService: SettingsService

  beforeEach(() => {
    vi.clearAllMocks()
    settingsService = SettingsService.getInstance()
  })

  it('should create Windows Task Scheduler job with /RL HIGHEST and --hidden when startMinimized is true', async () => {
    const ok = await settingsService.syncAutoStartWithOS(true, true)
    expect(ok).toBe(true)

    expect(execModule.execFileAsync).toHaveBeenCalledWith(
      'schtasks.exe',
      expect.arrayContaining(['/Create', '/TN', expect.any(String), '/SC', 'ONLOGON', '/RL', 'HIGHEST', '/F']),
      expect.objectContaining({ timeout: 10000 })
    )

    const callArgs = vi.mocked(execModule.execFileAsync).mock.calls[0][1] as string[]
    const trIndex = callArgs.indexOf('/TR')
    expect(trIndex).toBeGreaterThan(-1)
    expect(callArgs[trIndex + 1]).toContain('--hidden')
  })

  it('should omit --hidden when startMinimized is false', async () => {
    const ok = await settingsService.syncAutoStartWithOS(true, false)
    expect(ok).toBe(true)

    const callArgs = vi.mocked(execModule.execFileAsync).mock.calls[0][1] as string[]
    const trIndex = callArgs.indexOf('/TR')
    expect(callArgs[trIndex + 1]).not.toContain('--hidden')
  })

  it('should delete Windows Task Scheduler job when autoStart is disabled', async () => {
    const ok = await settingsService.syncAutoStartWithOS(false)
    expect(ok).toBe(true)

    expect(execModule.execFileAsync).toHaveBeenCalledWith(
      'schtasks.exe',
      ['/Delete', '/TN', expect.any(String), '/F'],
      expect.objectContaining({ timeout: 10000 })
    )
  })

  it('should re-sync Task Scheduler when startMinimized changes while autoStart is enabled', async () => {
    const syncSpy = vi.spyOn(settingsService, 'syncAutoStartWithOS').mockResolvedValue(true)

    settingsService.saveSettings({ autoStart: true, startMinimized: false })
    expect(syncSpy).toHaveBeenCalledWith(true, false)

    syncSpy.mockClear()
    settingsService.saveSettings({ startMinimized: true })
    expect(syncSpy).toHaveBeenCalledWith(true, true)

    // Restore clean state
    settingsService.saveSettings({ autoStart: false, startMinimized: false })
    syncSpy.mockRestore()
  })

  it('should respect user manually selecting Russian Standard Time without overwriting to Tomsk', () => {
    const saved = settingsService.saveSettings({ realZone: 'Russian Standard Time' })
    expect(saved.realZone).toBe('Russian Standard Time')

    const reloaded = settingsService.loadSettings(true)
    expect(reloaded.realZone).toBe('Russian Standard Time')

    // Missing/empty realZone falls back to Tomsk Standard Time
    const configPath = path.join(getAppDataDir(), 'settings.json')
    fs.writeFileSync(configPath, JSON.stringify({ realZone: '', appMode: 'gaming', geminiApiKey: 'secret' }), 'utf-8')
    const sanitized = settingsService.loadSettings(true)
    expect(sanitized.realZone).toBe('Tomsk Standard Time')
    expect(sanitized.appMode).toBe('home')
    expect((sanitized as any).geminiApiKey).toBeUndefined()
  })
})
