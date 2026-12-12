import { execFileAsync, execFileSyncSafe, encodePowerShellCommand, runPowerShell } from '../utils/exec'
import { LogService } from './log.service'
import { SettingsService } from './settings.service'
import { updateResidentState } from './resident-state'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'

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
   * or the Windows "zapret" service is actively running.
   */
  public async isZapretRunning(): Promise<boolean> {
    try {
      for (const procName of ['winws2.exe', 'winws.exe', 'goodbyedpi.exe']) {
        const { stdout } = await execFileAsync('tasklist.exe', [
          '/FI', `IMAGENAME eq ${procName}`,
          '/FO', 'CSV',
          '/NH'
        ], { timeout: 3000 })
        if (stdout.toLowerCase().includes(procName)) return true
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
   * Inspect running process tree to find the exact validated .bat or .cmd file that launched winws.exe or goodbyedpi.exe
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
        }
        `,
        3500
      )

      if (stdout) {
        let parentCmd: string | null = null
        let exePath: string | null = null

        const lines = stdout.split(/\r?\n/).map(l => l.trim())
        for (const line of lines) {
          if (line.startsWith('PARENT_CMD:')) {
            parentCmd = line.slice('PARENT_CMD:'.length).trim()
          } else if (line.startsWith('EXE_PATH:')) {
            exePath = line.slice('EXE_PATH:'.length).trim()
          }
        }

        if (parentCmd) {
          const resolved = this.extractScriptFromCommandLine(parentCmd, exePath)
          if (resolved) return resolved
        }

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

    for (const procName of ['winws2.exe', 'winws.exe', 'goodbyedpi.exe']) {
      try {
        await execFileAsync('taskkill.exe', ['/F', '/IM', procName, '/T'], { timeout: 2000 })
      } catch {}
    }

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

  private buildLaunchZapretEncodedCommand(scriptPath: string): string {
    const scriptDir = path.dirname(scriptPath)
    const scriptName = path.basename(scriptPath)
    const payloadB64 = Buffer.from(JSON.stringify({ dir: scriptDir, file: scriptName }), 'utf8').toString('base64')
    const psScript = `
      $ProgressPreference = 'SilentlyContinue'
      $cfg = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${payloadB64}')) | ConvertFrom-Json
      $fullPath = Join-Path $cfg.dir $cfg.file
      Start-Process -FilePath $fullPath -WorkingDirectory $cfg.dir -WindowStyle Hidden
    `
    return encodePowerShellCommand(psScript)
  }

  /**
   * Resume zapret safely when VPN is disconnected (uses -EncodedCommand with JSON payload and direct -FilePath
   * so filenames containing spaces and parentheses like "general (ALT11).bat" execute reliably with zero injection risk).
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
        logService.addLog('Служба Zapret возобновлена.', 'success', 'system')
        return true
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err)
        logService.addLog(`Не удалось возобновить службу Zapret: ${msg}`, 'warn', 'system')
        return false
      }
    }

    const scriptPath = this.findZapretScript()
    if (!scriptPath) {
      logService.addLog('Не удалось найти скрипт Zapret для автоматического возобновления.', 'warn', 'system')
      return false
    }

    logService.writeTechnicalLog(`Resuming Zapret (${path.basename(scriptPath)})...`, 'info', 'system')

    try {
      const encoded = this.buildLaunchZapretEncodedCommand(scriptPath)
      const child = spawn('powershell.exe', [
        '-NoProfile',
        '-NonInteractive',
        '-EncodedCommand',
        encoded
      ], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true
      })
      child.unref()

      logService.addLog('Работа Zapret возобновлена.', 'success', 'system')
      return true
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      logService.addLog(`Не удалось перезапустить zapret: ${msg}`, 'warn', 'system')
      return false
    }
  }

  /**
   * Instant emergency resumption on crash or exit (uses -EncodedCommand Start-Process -FilePath so scripts with
   * spaces/parentheses launch detached without hanging cmd.exe or leaking directory handles, and clears wasZapretActive).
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
        const encoded = this.buildLaunchZapretEncodedCommand(scriptPath)
        execFileSyncSafe(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
          3000,
          scriptDir
        )
      }
    } catch {}
  }
}
