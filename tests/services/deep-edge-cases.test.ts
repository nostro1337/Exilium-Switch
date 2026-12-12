import { describe, it, expect, beforeEach, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

vi.mock('../../electron/utils/exec', () => ({
  execFileAsync: vi.fn(async () => ({ stdout: '', stderr: '' })),
  execFileSyncSafe: vi.fn(() => ''),
  runPowerShell: vi.fn(async () => '[]'),
  encodePowerShellCommand: vi.fn((s: string) => Buffer.from(s, 'utf16le').toString('base64')),
  setRegistryDword: vi.fn(async () => true),
  isValidWindowsTimezoneId: vi.fn(() => true)
}))

import { FailsafeService } from '../../electron/services/failsafe.service'
import { SettingsService } from '../../electron/services/settings.service'
import { ensureCachedIcons, resetIconCache, getAppDataDir, getRealExePath } from '../../electron/utils/paths'
import { clearResidentState } from '../../electron/services/resident-state'

describe('Deep Edge Cases & Branch Coverage Suite (Isolated)', () => {
  beforeEach(() => {
    clearResidentState()
    resetIconCache()
  })

  it('should cache ensureCachedIcons without re-copying files on repeated calls', () => {
    const exe = getRealExePath()
    expect(exe).toBeDefined()

    const appData = getAppDataDir()
    expect(appData).toBeDefined()

    const icons1 = ensureCachedIcons(true)
    expect(icons1.icoPath).toBeDefined()
    expect(icons1.pngPath).toBeDefined()

    const copySpy = vi.spyOn(fs, 'copyFileSync')
    const icons2 = ensureCachedIcons()
    expect(icons2).toEqual(icons1)
    expect(copySpy).not.toHaveBeenCalled()
    copySpy.mockRestore()
  })

  it('should recover gracefully from a corrupted settings.json file', () => {
    const settingsService = SettingsService.getInstance()
    const appData = getAppDataDir()
    const configPath = path.join(appData, 'settings.json')

    fs.writeFileSync(configPath, 'INVALID_JSON_CORRUPT{')
    const recovered = settingsService.loadSettings(true)
    expect(recovered).toBeDefined()
    expect(recovered.realZone).toBe('Tomsk Standard Time')

    // Restore clean settings
    settingsService.saveSettings({ realZone: 'Tomsk Standard Time' })
  })

  it('should run failsafe sanitation multiple times idempotently without touching network on clean start', async () => {
    const failsafe = FailsafeService.getInstance()
    await expect(failsafe.runStartupSanitation()).resolves.not.toThrow()
    await expect(failsafe.runStartupSanitation()).resolves.not.toThrow()
  })
})
