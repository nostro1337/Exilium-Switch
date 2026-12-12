import { describe, it, expect, beforeEach, vi } from 'vitest'

const { mockExecFile, mockExecFileSync } = vi.hoisted(() => ({
  mockExecFile: vi.fn(),
  mockExecFileSync: vi.fn()
}))

vi.mock('node:child_process', () => ({
  default: {
    execFile: mockExecFile,
    execFileSync: mockExecFileSync
  },
  execFile: mockExecFile,
  execFileSync: mockExecFileSync
}))

import {
  execFileAsync,
  execFileSyncSafe,
  runPowerShell,
  setRegistryDword,
  encodePowerShellCommand,
  isValidWindowsTimezoneId,
  DEFAULT_EXEC_TIMEOUT_MS
} from '../../electron/utils/exec'

describe('Exec Utilities & PowerShell Runner (Isolated)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('should execute execFileAsync with default windowsHide: true and default timeout', async () => {
    mockExecFile.mockImplementation((_file: string, _args: string[], _opts: unknown, cb: Function) => {
      cb(null, 'OK\r\n', '')
    })

    const res = await execFileAsync('tzutil.exe', ['/g'])
    expect(res.stdout).toBe('OK\r\n')
    expect(mockExecFile).toHaveBeenCalledWith(
      'tzutil.exe',
      ['/g'],
      expect.objectContaining({
        windowsHide: true,
        timeout: DEFAULT_EXEC_TIMEOUT_MS
      }),
      expect.any(Function)
    )
  })

  it('should execute PowerShell using -EncodedCommand with UTF-8 output wrapper and return trimmed output', async () => {
    mockExecFile.mockImplementation((_file: string, _args: string[], _opts: unknown, cb: Function) => {
      cb(null, '  HELLO_EXILIUM \r\n', '')
    })

    const res = await runPowerShell('"HELLO_EXILIUM"')
    expect(res).toBe('HELLO_EXILIUM')
    expect(mockExecFile).toHaveBeenCalledWith(
      'powershell.exe',
      expect.arrayContaining(['-NoProfile', '-NonInteractive', '-EncodedCommand']),
      expect.objectContaining({ windowsHide: true, timeout: DEFAULT_EXEC_TIMEOUT_MS }),
      expect.any(Function)
    )
    const passedArgs = mockExecFile.mock.calls[0][1] as string[]
    const decoded = Buffer.from(passedArgs[3], 'base64').toString('utf16le')
    expect(decoded).toContain('OutputEncoding')
    expect(decoded).toContain('"HELLO_EXILIUM"')
  })

  it('should wrap PowerShell errors with meaningful exception', async () => {
    mockExecFile.mockImplementation((_file: string, _args: string[], _opts: unknown, cb: Function) => {
      cb(new Error('CustomError'), '', 'CustomError')
    })

    await expect(runPowerShell('Throw "CustomError"')).rejects.toThrowError('PowerShell execution error: CustomError')
  })

  it('should execute execFileSyncSafe with cwd and handle failures safely', () => {
    mockExecFileSync.mockReturnValueOnce('  synced output  ')
    const out = execFileSyncSafe('cmd.exe', ['/c', 'echo', 'ok'], 2500, 'C:\\zapret')
    expect(out).toBe('synced output')
    expect(mockExecFileSync).toHaveBeenCalledWith(
      'cmd.exe',
      ['/c', 'echo', 'ok'],
      expect.objectContaining({ timeout: 2500, windowsHide: true, cwd: 'C:\\zapret' })
    )

    mockExecFileSync.mockImplementationOnce(() => {
      throw new Error('ENOENT')
    })
    expect(execFileSyncSafe('nonexistent_bin_xyz.exe', [])).toBe('')
  })

  it('should write registry DWORD via setRegistryDword and return false on failure', async () => {
    mockExecFile.mockImplementationOnce((_f: string, _a: string[], _o: unknown, cb: Function) => cb(null, 'OK', ''))
    expect(await setRegistryDword('HKLM\\Software\\Test', 'Flag', 1)).toBe(true)

    mockExecFile.mockImplementationOnce((_f: string, _a: string[], _o: unknown, cb: Function) => cb(new Error('Access denied'), '', ''))
    expect(await setRegistryDword('HKLM\\Software\\Test', 'Flag', 1)).toBe(false)
  })

  it('should encode PowerShell commands as UTF-16LE base64', () => {
    const b64 = encodePowerShellCommand('Write-Output "test"')
    expect(Buffer.from(b64, 'base64').toString('utf16le')).toBe('Write-Output "test"')
  })

  it('should validate Windows timezone IDs strictly and reject injection payloads', () => {
    expect(isValidWindowsTimezoneId('Tomsk Standard Time')).toBe(true)
    expect(isValidWindowsTimezoneId('W. Europe Standard Time')).toBe(true)
    expect(isValidWindowsTimezoneId('UTC+12')).toBe(true)
    expect(isValidWindowsTimezoneId('UTC-02')).toBe(true)

    // Injection / malformed payloads MUST be rejected
    expect(isValidWindowsTimezoneId("'; Start-Process calc.exe; '")).toBe(false)
    expect(isValidWindowsTimezoneId('Tomsk Standard Time; whoami')).toBe(false)
    expect(isValidWindowsTimezoneId('$(calc.exe)')).toBe(false)
    expect(isValidWindowsTimezoneId('Tomsk`nwhoami')).toBe(false)
    expect(isValidWindowsTimezoneId('')).toBe(false)
    expect(isValidWindowsTimezoneId('a')).toBe(false)
  })
})
