import { execFileAsync, execFileSyncSafe, runPowerShell } from '../utils/exec'
import { LogService } from './log.service'
import { SettingsService } from './settings.service'
import { updateResidentState } from './resident-state'
import fs from 'node:fs'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'

const ALLOWED_ZAPRET_SCRIPT_PATTERNS = [
  /^general(?:\s*\([^\\/:*?"<>|]+\))?\.(?:bat|cmd)$/i,
  /^(?:discord|youtube|zapret|goodbyedpi|service|1_russia_blacklist|2_any_country)[^\\/:*?"<>|]*\.(?:bat|cmd)$/i
]

const FORBIDDEN_SCRIPT_PATTERN = /(?:uninstall|remove|delete|format|wipe)/i

const PRIORITY_SCRIPTS = [
  'general (ALT14).bat',
  'general (ALT13).bat',
  'general (ALT12).bat',
  'general (ALT11).bat',
  'general (ALT10).bat',
  'general (ALT9).bat',
  'general (ALT8).bat',
  'general (ALT7).bat',
  'general (ALT6).bat',
  'general (ALT5).bat',
  'general (ALT4).bat',
  'general (ALT3).bat',
  'general (ALT2).bat',
  'general (ALT).bat',
  'general (EXP).bat',
  'general (FAKE TLS AUTO ALT4).bat',
  'general (FAKE TLS AUTO ALT3).bat',
  'general (FAKE TLS AUTO ALT2).bat',
  'general (FAKE TLS AUTO ALT).bat',
  'general (FAKE TLS AUTO).bat',
  'general (SIMPLE FAKE ALT2).bat',
  'general (SIMPLE FAKE ALT).bat',
  'general (SIMPLE FAKE).bat',
  'general.bat',
  'discord.bat',
  'youtube.bat'
]

export class ZapretService {
  private static instance: ZapretService
  private wasRunningBeforeVpn = false
  private wasServiceBeforeVpn = false
  private detectedScriptPath: string | null = null
  private verifyPollAttempts = 6
  private verifyPollIntervalMs = 250
  private batchExitTimeoutMs = 5000

  private constructor() {}

  public static getInstance(): ZapretService {
    if (!ZapretService.instance) {
      ZapretService.instance = new ZapretService()
    }
    return ZapretService.instance
  }

  /**
   * Verify a script filename matches the strict Zapret/GoodbyeDPI whitelist.
   */
  public isAllowedZapretScriptName(filename: string): boolean {
    if (!filename || filename !== path.basename(filename)) return false
    if (FORBIDDEN_SCRIPT_PATTERN.test(filename)) return false
    return ALLOWED_ZAPRET_SCRIPT_PATTERNS.some(pattern => pattern.test(filename))
  }

  /**
   * Verify a directory actually belongs to a Zapret (1.x / 2.0.0) or GoodbyeDPI installation
   * by checking for winws2.exe, winws.exe, or goodbyedpi.exe in standard binary locations.
   */
  public isValidZapretDirectory(dir: string): boolean {
    try {
      if (!dir || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return false
      const binaryCandidates = [
        path.join(dir, 'winws2.exe'),
        path.join(dir, 'winws.exe'),
        path.join(dir, 'goodbyedpi.exe'),
        path.join(dir, 'bin', 'winws2.exe'),
        path.join(dir, 'bin', 'winws.exe'),
        path.join(dir, 'bin', 'goodbyedpi.exe'),
        path.join(dir, 'x86_64', 'goodbyedpi.exe'),
        path.join(dir, 'x86', 'goodbyedpi.exe')
      ]
      return binaryCandidates.some(candidate => fs.existsSync(candidate))
    } catch {
      return false
    }
  }

  /**
   * Strict security validation before executing any .bat/.cmd with Administrator privileges:
   * - Must exist as a regular file
   * - Filename must match the Zapret script whitelist
   * - Parent directory must contain real winws.exe or goodbyedpi.exe binaries
   */
  public validateZapretScriptPath(scriptPath: string | null | undefined): string | null {
    try {
      if (!scriptPath || typeof scriptPath !== 'string') return null
      const resolved = path.resolve(scriptPath.trim())
      if (/["%\r\n]/.test(resolved)) return null
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) return null

      const filename = path.basename(resolved)
      if (!this.isAllowedZapretScriptName(filename)) return null

      const dir = path.dirname(resolved)
      if (!this.isValidZapretDirectory(dir)) return null

      return resolved
    } catch {
      return null
    }
  }

  /**
   * Check whether the Windows service "zapret" (installed via Zapret 1.x / 2.0.0 service.bat) is running.
   */
  public async isZapretServiceRunning(): Promise<boolean> {
    try {
      const { stdout } = await execFileAsync('sc.exe', ['query', 'zapret'], { timeout: 2500 })
      return /STATE\s*:\s*\d+\s+RUNNING/i.test(stdout)
    } catch {
      return false
    }
  }

  /**
   * Check if winws2.exe (Zapret 2.0.0), winws.exe (Zapret 1.x), goodbyedpi.exe,
   * or the Windows "zapret" service is actively running (single-pass tasklist for low latency).
   */
  public async isZapretRunning(): Promise<boolean> {
    try {
      const { stdout } = await execFileAsync('tasklist.exe', ['/FO', 'CSV', '/NH'], { timeout: 3000 })
      if (/"(?:winws2|winws|goodbyedpi)\.exe"/i.test(stdout)) {
        return true
      }

      return await this.isZapretServiceRunning()
    } catch {
      return false
    }
  }

  /**
   * Extract and validate a Zapret script path from a parent process command line.
   */
  private extractScriptFromCommandLine(cmd: string, exePath: string | null): string | null {
    const candidates: string[] = []

    const quotedAbs = cmd.match(/["']([a-zA-Z]:\\[^"']+\.(?:bat|cmd))["']/i)
    if (quotedAbs) candidates.push(quotedAbs[1])

    const unquotedAbs = cmd.match(/([a-zA-Z]:\\[^"'\s]+\.(?:bat|cmd))/i)
    if (unquotedAbs) candidates.push(unquotedAbs[1])

    const anyQuoted = cmd.match(/["']([^"']+\.(?:bat|cmd))["']/i)
    if (anyQuoted) {
      candidates.push(anyQuoted[1])
      if (exePath) {
        candidates.push(path.join(path.dirname(path.dirname(exePath)), anyQuoted[1]))
        candidates.push(path.join(path.dirname(exePath), anyQuoted[1]))
      }
    }

    const tokenMatch = cmd.match(/([^\s"']+\.(?:bat|cmd))/i)
    if (tokenMatch) {
      candidates.push(tokenMatch[1])
      if (exePath) {
        candidates.push(path.join(path.dirname(path.dirname(exePath)), tokenMatch[1]))
        candidates.push(path.join(path.dirname(exePath), tokenMatch[1]))
      }
    }

    for (const candidate of candidates) {
      const validated = this.validateZapretScriptPath(candidate)
      if (validated) return validated
    }

    return null
  }

  /**
   * Extract and validate a Zapret script path from the running winws/winws2 console window title
   * (Zapret scripts launch via `start "zapret: %~n0" /min "%BIN%winws2.exe" ...`).
   */
  private extractScriptFromWindowTitle(title: string, exePath: string | null): string | null {
    const match = title.trim().match(/^zapret:\s*(.+)$/i)
    if (!match || !exePath) return null

    const rawName = match[1].trim().replace(/^["']|["']$/g, '')
    if (!rawName) return null

    const binDir = path.dirname(exePath)
    const rootDir = path.dirname(binDir)
    const fileCandidates = /\.(?:bat|cmd)$/i.test(rawName)
      ? [rawName]
      : [`${rawName}.bat`, `${rawName}.cmd`]

    for (const dir of [rootDir, binDir]) {
      for (const file of fileCandidates) {
        const validated = this.validateZapretScriptPath(path.join(dir, file))
        if (validated) return validated
      }
    }

    return null
  }

  /**
   * Inspect running process tree to find the exact validated .bat or .cmd file that launched winws2/winws/goodbyedpi.
   * Priority:
   * 1. Parent cmd.exe command line (if still alive)
   * 2. Process MainWindowTitle (`zapret: general (ALT14)` -> exact script name)
   * 3. User-configured script in settings (preserved over directory guessing)
   * 4. Validated script scan in exe directory
   */
  public async detectRunningZapretCommand(): Promise<string | null> {
    try {
      const stdout = await runPowerShell(
        `
        $p = Get-CimInstance Win32_Process -Filter "Name = 'winws2.exe' or Name = 'winws.exe' or Name = 'goodbyedpi.exe'" | Select-Object -First 1
        if ($p) {
          if ($p.ParentProcessId) {
            $parent = Get-CimInstance Win32_Process -Filter "ProcessId = $($p.ParentProcessId)"
            if ($parent -and $parent.CommandLine) {
              Write-Output "PARENT_CMD:$($parent.CommandLine)"
            }
          }
          if ($p.ExecutablePath) {
            Write-Output "EXE_PATH:$($p.ExecutablePath)"
          }
          try {
            $gp = Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue
            if ($gp -and $gp.MainWindowTitle) {
              Write-Output "WIN_TITLE:$($gp.MainWindowTitle)"
            }
          } catch {}
        }
        `,
        3500
      )

      if (stdout) {
        let parentCmd: string | null = null
        let exePath: string | null = null
        let winTitle: string | null = null

        const lines = stdout.split(/\r?\n/).map(l => l.trim())
        for (const line of lines) {
          if (line.startsWith('PARENT_CMD:')) {
            parentCmd = line.slice('PARENT_CMD:'.length).trim()
          } else if (line.startsWith('EXE_PATH:')) {
            exePath = line.slice('EXE_PATH:'.length).trim()
          } else if (line.startsWith('WIN_TITLE:')) {
            winTitle = line.slice('WIN_TITLE:'.length).trim()
          }
        }

        if (parentCmd) {
          const resolved = this.extractScriptFromCommandLine(parentCmd, exePath)
          if (resolved) return resolved
        }

        if (winTitle) {
          const resolvedFromTitle = this.extractScriptFromWindowTitle(winTitle, exePath)
          if (resolvedFromTitle) return resolvedFromTitle
        }

        // Preserve user's explicitly configured script if valid before falling back to directory guessing
        const configured = this.validateZapretScriptPath(SettingsService.getInstance().loadSettings().zapretScriptPath)
        if (configured) return configured

        if (exePath && fs.existsSync(exePath)) {
          const binDir = path.dirname(exePath)
          const rootDir = path.dirname(binDir)
          const foundInRoot = this.scanDirForZapretBat(rootDir) || this.scanDirForZapretBat(binDir)
          if (foundInRoot) return foundInRoot
        }
      }
    } catch {}

    return null
  }

  /**
   * Scan a validated Zapret directory for whitelisted batch files only (never arbitrary .bat files).
   */
  private scanDirForZapretBat(dir: string): string | null {
    try {
      if (!this.isValidZapretDirectory(dir)) return null
      const files = fs.readdirSync(dir)

      for (const p of PRIORITY_SCRIPTS) {
        const full = path.join(dir, p)
        const validated = this.validateZapretScriptPath(full)
        if (validated) return validated
      }

      for (const f of files) {
        if (this.isAllowedZapretScriptName(f)) {
          const validated = this.validateZapretScriptPath(path.join(dir, f))
          if (validated) return validated
        }
      }
    } catch {}

    return null
  }

  /**
   * Locate a validated Zapret batch script strictly from:
   * 1. Explicit setting (zapretScriptPath)
   * 2. Previously detected running process script
   * 3. Known dedicated Zapret folders or explicitly named zapret/goodbyedpi subfolders
   * NEVER scans general Desktop/Downloads/Documents/USERPROFILE roots directly.
   */
  public findZapretScript(): string | null {
    const settings = SettingsService.getInstance().loadSettings()
    const fromSettings = this.validateZapretScriptPath(settings.zapretScriptPath)
    if (fromSettings) return fromSettings

    const fromDetected = this.validateZapretScriptPath(this.detectedScriptPath)
    if (fromDetected) return fromDetected

    const dedicatedRoots = [
      'C:\\zapret',
      'C:\\tools\\zapret',
      'D:\\zapret',
      'E:\\zapret'
    ]

    for (const root of dedicatedRoots) {
      const found = this.scanDirForZapretBat(root)
      if (found) return found
    }

    const userProfile = process.env.USERPROFILE || (process.env.USERNAME ? path.join('C:\\Users', process.env.USERNAME) : '')
    if (!userProfile) return null

    const parentDirs = [
      path.join(userProfile, 'Desktop'),
      path.join(userProfile, 'Downloads'),
      path.join(userProfile, 'Documents'),
      userProfile
    ]

    for (const parent of parentDirs) {
      try {
        if (!fs.existsSync(parent) || !fs.statSync(parent).isDirectory()) continue
        const entries = fs.readdirSync(parent)
        for (const entry of entries) {
          const lower = entry.toLowerCase()
          if (lower.includes('zapret') || lower.includes('goodbyedpi') || lower.includes('byedpi')) {
            const folder = path.join(parent, entry)
            const found = this.scanDirForZapretBat(folder)
            if (found) return found
          }
        }
      } catch {}
    }

    return null
  }

  /**
   * Pause winws.exe if running before VPN connects to eliminate packet corruption
   */
  public async pauseZapretIfRunning(): Promise<boolean> {
    const settingsService = SettingsService.getInstance()
    const settings = settingsService.loadSettings()
    const logService = LogService.getInstance()

    if (settings.coexistWithZapret === false) {
      return false
    }

    const isRunning = await this.isZapretRunning()
    if (!isRunning) {
      this.wasRunningBeforeVpn = false
      this.wasServiceBeforeVpn = false
      return false
    }

    const isService = await this.isZapretServiceRunning()
    this.wasRunningBeforeVpn = true
    this.wasServiceBeforeVpn = isService

    const runningScript = isService ? null : await this.detectRunningZapretCommand()
    const scriptPath = isService ? null : (runningScript || this.findZapretScript())
    if (scriptPath) {
      this.detectedScriptPath = scriptPath
    }

    settingsService.saveSettings({
      wasZapretActive: true,
      wasZapretService: isService,
      ...(scriptPath ? { zapretScriptPath: scriptPath } : {})
    })
    updateResidentState({ wasZapretActive: true, wasZapretService: isService })

    const modeLabel = isService ? ' (Windows service)' : (scriptPath ? ` (${path.basename(scriptPath)})` : '')
    logService.writeTechnicalLog(`Detected active Zapret${modeLabel}; pausing during VPN session.`, 'info', 'system')

    if (isService) {
      try {
        await execFileAsync('sc.exe', ['stop', 'zapret'], { timeout: 4000 })
      } catch {}
    }

    await Promise.allSettled(
      ['winws2.exe', 'winws.exe', 'goodbyedpi.exe'].map(procName =>
        execFileAsync('taskkill.exe', ['/F', '/IM', procName, '/T'], { timeout: 2000 })
      )
    )

    // Unload idle WinDivert kernel driver for clean coexistence after packet filter processes exit
    try {
      await execFileAsync('sc.exe', ['stop', 'WinDivert'], { timeout: 2000 })
    } catch {}

    try {
      await runPowerShell(
        `
        Get-CimInstance Win32_Process -Filter "Name = 'cmd.exe'" | Where-Object {
          $_.CommandLine -match 'zapret|winws2?|goodbyedpi|general.*\\.bat|discord.*\\.bat|youtube.*\\.bat'
        } | ForEach-Object {
          Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
        }
        `,
        3000
      )
    } catch {}

    logService.addLog('Zapret временно приостановлен на время работы VPN.', 'info', 'security')
    return true
  }

  /**
   * Execute a validated Zapret .bat/.cmd script natively via Windows cmd.exe (`/d /s /c ""path""`).
   * Why native cmd.exe instead of PowerShell Start-Process:
   * - Zero .NET/PowerShell startup overhead (~300ms vs 1.5–9s) and zero AMSI/Defender Base64 stalls.
   * - `stdio: 'ignore'` prevents pipe handle inheritance hangs when winws2.exe stays alive.
   * - `windowsVerbatimArguments: true` preserves exact `""path""` quoting per `cmd /s /c` specification,
   *   handling spaces and parentheses like `general (ALT11).bat` cleanly.
   * - `NO_UPDATE_CHECK=1` prevents Zapret 2.0.0's `service.bat check_updates` from delaying launch.
   */
  private launchZapretBatchAsync(scriptPath: string): Promise<{ exitCode: number | null; timedOut: boolean }> {
    const scriptDir = path.dirname(scriptPath)
    return new Promise((resolve, reject) => {
      let settled = false
      const child = spawn('cmd.exe', ['/d', '/s', '/c', `""${scriptPath}""`], {
        cwd: scriptDir,
        env: { ...process.env, NO_UPDATE_CHECK: '1' },
        stdio: 'ignore',
        windowsHide: true,
        windowsVerbatimArguments: true
      })

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true
          // Do NOT kill child tree: winws2.exe may already have started while a slow helper finishes
          child.unref()
          resolve({ exitCode: null, timedOut: true })
        }
      }, this.batchExitTimeoutMs)

      child.once('error', err => {
        if (!settled) {
          settled = true
          clearTimeout(timer)
          reject(err)
        }
      })

      child.once('exit', code => {
        if (!settled) {
          settled = true
          clearTimeout(timer)
          resolve({ exitCode: code, timedOut: false })
        }
      })
    })
  }

  /**
   * Check immediately if winws2.exe / winws.exe / goodbyedpi.exe or the zapret service is alive,
   * then poll briefly only if not yet visible.
   */
  private async waitForZapretStart(checkServiceOnly = false): Promise<boolean> {
    for (let attempt = 0; attempt < this.verifyPollAttempts; attempt++) {
      if (attempt > 0 && this.verifyPollIntervalMs > 0) {
        await new Promise(resolve => setTimeout(resolve, this.verifyPollIntervalMs))
      }
      const running = checkServiceOnly
        ? await this.isZapretServiceRunning()
        : await this.isZapretRunning()
      if (running) return true
    }
    return false
  }

  /**
   * Resume zapret safely when VPN is disconnected using native cmd.exe without PowerShell/AMSI overhead.
   */
  public async resumeZapretIfPaused(): Promise<boolean> {
    const settingsService = SettingsService.getInstance()
    const settings = settingsService.loadSettings()
    const logService = LogService.getInstance()

    if (settings.coexistWithZapret === false) {
      return false
    }

    if (!this.wasRunningBeforeVpn && !settings.wasZapretActive) {
      return false
    }

    const wasService = this.wasServiceBeforeVpn || Boolean(settings.wasZapretService)
    this.wasRunningBeforeVpn = false
    this.wasServiceBeforeVpn = false
    settingsService.saveSettings({ wasZapretActive: false, wasZapretService: false })
    updateResidentState({ wasZapretActive: false, wasZapretService: false })

    if (wasService) {
      try {
        await execFileAsync('sc.exe', ['start', 'zapret'], { timeout: 5000 })
        const started = await this.waitForZapretStart(true)
        if (started) {
          logService.addLog('Служба Zapret возобновлена.', 'success', 'system')
          return true
        }
        logService.addLog('Команда запуска службы Zapret выполнена, но служба не перешла в состояние RUNNING.', 'warn', 'system')
        return false
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err)
        logService.writeTechnicalLog(`Failed to start zapret service: ${msg}`, 'error', 'system')
        logService.addLog('Не удалось возобновить службу Zapret. Подробности в техническом логе.', 'warn', 'system')
        return false
      }
    }

    const scriptPath = this.findZapretScript()
    if (!scriptPath) {
      logService.addLog('Не удалось найти скрипт Zapret для автоматического возобновления.', 'warn', 'system')
      return false
    }

    const scriptName = path.basename(scriptPath)
    logService.writeTechnicalLog(`Resuming Zapret (${scriptName}) from ${scriptPath}...`, 'info', 'system')

    try {
      const { exitCode, timedOut } = await this.launchZapretBatchAsync(scriptPath)
      logService.writeTechnicalLog(
        `Zapret batch launcher finished (exitCode=${exitCode}, timedOut=${timedOut}).`,
        'info',
        'system'
      )

      const verified = await this.waitForZapretStart(false)
      if (verified) {
        logService.addLog(`Работа Zapret возобновлена (${scriptName}).`, 'success', 'system')
        return true
      }

      logService.writeTechnicalLog(
        `Zapret script "${scriptPath}" exited (code=${exitCode}, timedOut=${timedOut}), but no winws2/winws/goodbyedpi process was detected.`,
        'warn',
        'system'
      )
      logService.addLog(
        `Не удалось подтвердить запуск Zapret (${scriptName}). Проверьте скрипт в настройках.`,
        'warn',
        'system'
      )
      return false
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      logService.writeTechnicalLog(`Failed to resume Zapret (${scriptPath}): ${msg}`, 'error', 'system')
      logService.addLog(`Не удалось перезапустить Zapret (${scriptName}). Подробности в техническом логе.`, 'warn', 'system')
      return false
    }
  }

  /**
   * Instant emergency resumption on crash or exit using native cmd.exe with zero pipe inheritance.
   */
  public syncEmergencyResume(): void {
    try {
      const settingsService = SettingsService.getInstance()
      const settings = settingsService.loadSettings()
      if (settings.coexistWithZapret === false || (!this.wasRunningBeforeVpn && !settings.wasZapretActive)) {
        return
      }

      const wasService = this.wasServiceBeforeVpn || Boolean(settings.wasZapretService)
      this.wasRunningBeforeVpn = false
      this.wasServiceBeforeVpn = false
      settingsService.saveSettings({ wasZapretActive: false, wasZapretService: false })
      updateResidentState({ wasZapretActive: false, wasZapretService: false })

      if (wasService) {
        execFileSyncSafe('sc.exe', ['start', 'zapret'], 3000)
        return
      }

      const scriptPath = this.findZapretScript()
      if (scriptPath) {
        const scriptDir = path.dirname(scriptPath)
        spawnSync('cmd.exe', ['/d', '/s', '/c', `""${scriptPath}""`], {
          cwd: scriptDir,
          env: { ...process.env, NO_UPDATE_CHECK: '1' },
          stdio: 'ignore',
          windowsHide: true,
          windowsVerbatimArguments: true,
          timeout: 3000
        })
      }
    } catch {}
  }
}
