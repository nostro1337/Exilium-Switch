import { execFile, execFileSync, type ExecFileOptions } from 'node:child_process'

export const DEFAULT_EXEC_TIMEOUT_MS = 15000

const WINDOWS_TZID_PATTERN = /^[A-Za-z0-9 .+\-_]{2,64}$/

/**
 * Validate a Windows TimeZone ID (e.g. "W. Europe Standard Time", "UTC+12", "Tomsk Standard Time")
 * Rejects quotes, semicolons, dollar signs, pipes, backticks, newlines, and other shell metacharacters.
 */
export function isValidWindowsTimezoneId(zoneId: string): boolean {
  if (typeof zoneId !== 'string') return false
  const trimmed = zoneId.trim()
  return WINDOWS_TZID_PATTERN.test(trimmed)
}

/**
 * Encode a PowerShell script as UTF-16LE Base64 for safe execution with -EncodedCommand
 */
export function encodePowerShellCommand(script: string): string {
  return Buffer.from(script, 'utf16le').toString('base64')
}

/**
 * Promisified execFile with guaranteed windowsHide: true and default timeout
 * to prevent console flashes and infinite mutex hangs.
 */
export function execFileAsync(
  file: string,
  args: readonly string[] = [],
  options: ExecFileOptions = {}
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      {
        windowsHide: true,
        timeout: DEFAULT_EXEC_TIMEOUT_MS,
        encoding: 'utf8',
        ...options
      },
      (error, stdout, stderr) => {
        if (error) {
          reject(error)
          return
        }
        resolve({
          stdout: typeof stdout === 'string' ? stdout : String(stdout ?? ''),
          stderr: typeof stderr === 'string' ? stderr : String(stderr ?? '')
        })
      }
    )
  })
}

/**
 * Synchronous fail-safe execution for emergency exit and crash cleanup
 */
export function execFileSyncSafe(
  file: string,
  args: string[],
  timeoutMs = 3000,
  cwd?: string
): string {
  try {
    const res = execFileSync(file, args, {
      timeout: timeoutMs,
      windowsHide: true,
      encoding: 'utf8',
      ...(cwd ? { cwd } : {})
    })
    return typeof res === 'string' ? res.trim() : String(res ?? '').trim()
  } catch {
    return ''
  }
}

/**
 * Execute a PowerShell script safely using UTF-16LE -EncodedCommand and UTF-8 output encoding
 */
export async function runPowerShell(script: string, timeoutMs = DEFAULT_EXEC_TIMEOUT_MS): Promise<string> {
  try {
    const utf8Wrapped = `$ProgressPreference = 'SilentlyContinue'; [Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $OutputEncoding = [System.Text.Encoding]::UTF8;\n${script}`
    const encoded = encodePowerShellCommand(utf8Wrapped)
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      { timeout: timeoutMs, windowsHide: true }
    )
    return stdout.trim()
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err)
    throw new Error(`PowerShell execution error: ${message}`)
  }
}

/**
 * Fast registry write via reg.exe (10x faster than PowerShell Set-ItemProperty)
 */
export async function setRegistryDword(keyPath: string, valueName: string, value: number): Promise<boolean> {
  try {
    await execFileAsync('reg.exe', [
      'add',
      keyPath,
      '/v',
      valueName,
      '/t',
      'REG_DWORD',
      '/d',
      value.toString(),
      '/f'
    ], { timeout: 5000 })
    return true
  } catch {
    return false
  }
}
