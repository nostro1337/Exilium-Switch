import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const { mockSpawn } = vi.hoisted(() => ({
  mockSpawn: vi.fn(() => ({ unref: vi.fn(), on: vi.fn() }))
}))

vi.mock('node:child_process', () => ({
  default: {
    spawn: mockSpawn
  },
  spawn: mockSpawn
}))

vi.mock('../../electron/utils/exec', () => ({
  execFileAsync: vi.fn(async (_file: string, args: string[] = []) => {
    if (args.some(a => a.includes('winws.exe'))) {
      return { stdout: '"winws.exe","11756","Console"', stderr: '' }
    }
    if (args.some(a => a.includes('goodbyedpi.exe'))) {
      return { stdout: 'INFO: No tasks are running', stderr: '' }
    }
    return { stdout: '', stderr: '' }
  }),
  execFileSyncSafe: vi.fn(() => ''),
  runPowerShell: vi.fn(async () => ''),
  encodePowerShellCommand: vi.fn((s: string) => Buffer.from(s, 'utf16le').toString('base64')),
  setRegistryDword: vi.fn(async () => true)
}))

vi.mock('../../electron/services/log.service', () => ({
  LogService: {
    getInstance: vi.fn(() => ({
      addLog: vi.fn(),
      writeTechnicalLog: vi.fn()
    }))
  }
}))

let mockSettings: Record<string, unknown> = {
  coexistWithZapret: true,
  wasZapretActive: false,
  zapretScriptPath: undefined
}

vi.mock('../../electron/services/settings.service', () => ({
  SettingsService: {
    getInstance: vi.fn(() => ({
      loadSettings: vi.fn(() => mockSettings),
      saveSettings: vi.fn((patch: Record<string, unknown>) => {
        mockSettings = { ...mockSettings, ...patch }
        return mockSettings
      })
    }))
  }
}))

import { ZapretService } from '../../electron/services/zapret.service'
import { SettingsService } from '../../electron/services/settings.service'
import * as execModule from '../../electron/utils/exec'

describe('ZapretService Security & Coexistence Suite', () => {
  let zapretService: ZapretService
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'exilium-zapret-test-'))
  const validZapretDir = path.join(tempRoot, 'zapret-1.10')
  const validScriptPath = path.join(validZapretDir, 'general (ALT11).bat')
  const fakeDesktopDir = path.join(tempRoot, 'Desktop')
  const evilBatPath = path.join(fakeDesktopDir, 'evil_payload.bat')
  const fakeDirNoBinary = path.join(tempRoot, 'zapret-fake')
  const fakeScriptNoBinary = path.join(fakeDirNoBinary, 'general.bat')
  const uninstallScript = path.join(validZapretDir, 'uninstall_service.bat')

  beforeEach(() => {
    vi.clearAllMocks()
    fs.mkdirSync(path.join(validZapretDir, 'bin'), { recursive: true })
    fs.writeFileSync(path.join(validZapretDir, 'bin', 'winws.exe'), 'MZ')
    fs.writeFileSync(validScriptPath, '@echo off\n')
    fs.writeFileSync(uninstallScript, '@echo off\n')

    fs.mkdirSync(fakeDesktopDir, { recursive: true })
    fs.writeFileSync(evilBatPath, '@echo pwned\n')

    fs.mkdirSync(fakeDirNoBinary, { recursive: true })
    fs.writeFileSync(fakeScriptNoBinary, '@echo off\n')

    zapretService = ZapretService.getInstance()
    ;(zapretService as any).wasRunningBeforeVpn = false
    ;(zapretService as any).detectedScriptPath = null
    mockSettings = {
      coexistWithZapret: true,
      wasZapretActive: false,
      zapretScriptPath: validScriptPath
    }
  })

  afterAll(() => {
    try {
      fs.rmSync(tempRoot, { recursive: true, force: true })
    } catch {}
  })

  it('should strictly validate script names and reject arbitrary or uninstall .bat files (Security N1)', () => {
    expect(zapretService.isAllowedZapretScriptName('general (ALT11).bat')).toBe(true)
    expect(zapretService.isAllowedZapretScriptName('1_russia_blacklist.cmd')).toBe(true)
    expect(zapretService.isAllowedZapretScriptName('discord.bat')).toBe(true)

    expect(zapretService.isAllowedZapretScriptName('evil_payload.bat')).toBe(false)
    expect(zapretService.isAllowedZapretScriptName('uninstall.bat')).toBe(false)
    expect(zapretService.isAllowedZapretScriptName('remove_service.bat')).toBe(false)
    expect(zapretService.isAllowedZapretScriptName('..\\general.bat')).toBe(false)
  })

  it('should reject scripts in directories without winws.exe or goodbyedpi.exe (Security N1)', () => {
    expect(zapretService.validateZapretScriptPath(validScriptPath)).toBe(path.resolve(validScriptPath))
    expect(zapretService.validateZapretScriptPath(evilBatPath)).toBeNull()
    expect(zapretService.validateZapretScriptPath(fakeScriptNoBinary)).toBeNull()
    expect(zapretService.validateZapretScriptPath(uninstallScript)).toBeNull()
  })

  it('should never execute arbitrary .bat placed directly on Desktop/Downloads/USERPROFILE', () => {
    const prevProfile = process.env.USERPROFILE
    process.env.USERPROFILE = tempRoot
    mockSettings = { coexistWithZapret: true, wasZapretActive: false, zapretScriptPath: evilBatPath }

    const found = zapretService.findZapretScript()
    // Must not return evil_payload.bat on Desktop
    expect(found).not.toBe(evilBatPath)

    process.env.USERPROFILE = prevProfile
  })

  it('should detect if winws.exe is running via tasklist', async () => {
    const isRunning = await zapretService.isZapretRunning()
    expect(isRunning).toBe(true)
  })

  it('should pause zapret when running and persist state', async () => {
    const paused = await zapretService.pauseZapretIfRunning()
    expect(paused).toBe(true)
    expect(SettingsService.getInstance().loadSettings().wasZapretActive).toBe(true)
  })

  it('should not pause zapret if coexistWithZapret is false', async () => {
    mockSettings.coexistWithZapret = false
    const paused = await zapretService.pauseZapretIfRunning()
    expect(paused).toBe(false)
  })

  it('should resume zapret using -EncodedCommand Start-Process -FilePath $fullPath (handles spaces/parentheses like general (ALT11).bat)', async () => {
    mockSettings.wasZapretActive = true
    const resumed = await zapretService.resumeZapretIfPaused()
    expect(resumed).toBe(true)
    expect(mockSettings.wasZapretActive).toBe(false)

    expect(mockSpawn).toHaveBeenCalledWith(
      'powershell.exe',
      expect.arrayContaining(['-NoProfile', '-NonInteractive', '-EncodedCommand']),
      expect.objectContaining({ detached: true, windowsHide: true })
    )

    // Decode the UTF-16LE -EncodedCommand payload to verify safe -FilePath $fullPath (never unquoted cmd.exe /c $cfg.file)
    const spawnArgs = mockSpawn.mock.calls[0][1] as string[]
    const encodedIdx = spawnArgs.indexOf('-EncodedCommand')
    const decodedScript = Buffer.from(spawnArgs[encodedIdx + 1], 'base64').toString('utf16le')
    expect(decodedScript).toContain('Start-Process -FilePath $fullPath -WorkingDirectory $cfg.dir -WindowStyle Hidden')
    expect(decodedScript).not.toContain('ArgumentList')
  })

  it('should not resume zapret if it was not active or coexistWithZapret is false', async () => {
    mockSettings.wasZapretActive = false
    expect(await zapretService.resumeZapretIfPaused()).toBe(false)

    mockSettings.wasZapretActive = true
    mockSettings.coexistWithZapret = false
    expect(await zapretService.resumeZapretIfPaused()).toBe(false)
  })

  it('should detect and validate .bat/.cmd script from parent process command line', async () => {
    vi.mocked(execModule.runPowerShell).mockResolvedValueOnce(
      `PARENT_CMD:"C:\\Windows\\system32\\cmd.exe" /c ""${validScriptPath}""\nEXE_PATH:${path.join(validZapretDir, 'bin', 'winws.exe')}\n`
    )

    const detected = await zapretService.detectRunningZapretCommand()
    expect(detected).toBe(path.resolve(validScriptPath))
  })

  it('should launch via PowerShell -EncodedCommand with cwd: scriptDir and reset wasZapretActive in syncEmergencyResume', () => {
    mockSettings.wasZapretActive = true
    zapretService.syncEmergencyResume()

    expect(mockSettings.wasZapretActive).toBe(false)
    expect(execModule.execFileSyncSafe).toHaveBeenCalledWith(
      'powershell.exe',
      expect.arrayContaining(['-NoProfile', '-NonInteractive', '-EncodedCommand']),
      3000,
      path.dirname(path.resolve(validScriptPath))
    )

    const syncArgs = vi.mocked(execModule.execFileSyncSafe).mock.calls[0][1] as string[]
    const encodedIdx = syncArgs.indexOf('-EncodedCommand')
    const decodedScript = Buffer.from(syncArgs[encodedIdx + 1], 'base64').toString('utf16le')
    expect(decodedScript).toContain('Start-Process -FilePath $fullPath -WorkingDirectory $cfg.dir -WindowStyle Hidden')
  })

  it('supports Zapret 2.0.0 directories containing bin/winws2.exe and new scripts like general (ALT14).bat', () => {
    const v2Dir = path.join(tempRoot, 'zapret-discord-youtube-2.0.0')
    const v2Script = path.join(v2Dir, 'general (ALT14).bat')
    fs.mkdirSync(path.join(v2Dir, 'bin'), { recursive: true })
    fs.writeFileSync(path.join(v2Dir, 'bin', 'winws2.exe'), 'MZ')
    fs.writeFileSync(v2Script, '@echo off\n')

    expect(zapretService.isValidZapretDirectory(v2Dir)).toBe(true)
    expect(zapretService.validateZapretScriptPath(v2Script)).toBe(path.resolve(v2Script))
  })

  it('pauses and resumes Zapret 2.0.0 installed as Windows service "zapret" via sc.exe', async () => {
    vi.mocked(execModule.execFileAsync).mockImplementation(async (file: string, args: string[] = []) => {
      if (file === 'sc.exe' && args[0] === 'query') {
        return { stdout: 'SERVICE_NAME: zapret\nSTATE : 4 RUNNING\n', stderr: '' }
      }
      return { stdout: '', stderr: '' }
    })

    const paused = await zapretService.pauseZapretIfRunning()
    expect(paused).toBe(true)
    expect(mockSettings.wasZapretService).toBe(true)
    expect(execModule.execFileAsync).toHaveBeenCalledWith('sc.exe', ['stop', 'zapret'], { timeout: 4000 })

    const resumed = await zapretService.resumeZapretIfPaused()
    expect(resumed).toBe(true)
    expect(mockSettings.wasZapretService).toBe(false)
    expect(execModule.execFileAsync).toHaveBeenCalledWith('sc.exe', ['start', 'zapret'], { timeout: 5000 })
  })
})
