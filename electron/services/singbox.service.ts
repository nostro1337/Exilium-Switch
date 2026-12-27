import { app } from 'electron'
import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileAsync } from '../utils/exec'
import { LogService } from './log.service'
import { ProfileService } from './profile.service'
import { SettingsService } from './settings.service'
import { ResidentShieldService } from './resident-shield.service'
import { ZapretService } from './zapret.service'
import { NotificationService } from './notification.service'
import { NetworkService } from './network.service'
import { updateResidentState } from './resident-state'
import { StateMachine } from '../core/state-machine'
import { AMSTERDAM_TIMEZONE } from '../../shared/constants'
import { formatTimezoneShort, getExpectedZoneForProfile } from '../../shared/timezones'
import { formatProfileCompactName } from '../../shared/profile-display'
import type { VpnStatus } from '../../shared/types'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

type StateChangeListener = (isRunning: boolean) => void

export class SingBoxService {
  private static instance: SingBoxService
  private childProcess: ChildProcess | null = null
  private startTime: number | null = null
  private isStopping = false
  private stoppingChildren: WeakSet<ChildProcess> = new WeakSet()
  private stateListeners: Set<StateChangeListener> = new Set()

  private constructor() {}

  public static getInstance(): SingBoxService {
    if (!SingBoxService.instance) {
      SingBoxService.instance = new SingBoxService()
    }
    return SingBoxService.instance
  }

  public onStateChange(listener: StateChangeListener): () => void {
    this.stateListeners.add(listener)
    return () => this.stateListeners.delete(listener)
  }

  private emitStateChange(isRunning: boolean): void {
    for (const listener of this.stateListeners) {
      try {
        listener(isRunning)
      } catch (err) {
        console.error('SingBoxService state listener error:', err)
      }
    }
  }

  public getBinaryPath(): { exePath: string; dir: string } | null {
    const appPath = (app && typeof app.getAppPath === 'function') ? app.getAppPath() : process.cwd()
    const resPath = process.resourcesPath || process.cwd()

    const candidates = [
      path.join(resPath, 'sing-box'),
      path.join(appPath, 'sing-box'),
      path.join(__dirname, '..', '..', 'sing-box'),
      path.resolve('sing-box'),
      'C:\\sing-box'
    ]

    for (const candidate of candidates) {
      const exe = path.join(candidate, 'sing-box.exe')
      if (fs.existsSync(exe)) {
        return { exePath: exe, dir: candidate }
      }
    }

    LogService.getInstance().addLog('sing-box.exe НЕ найден в директориях поиска!', 'error')
    return null
  }

  /**
   * Ultra-fast PID-based process check (0.01ms, 0% CPU) with optional external tasklist check
   */
  public async isRunning(checkExternal = false): Promise<boolean> {
    if (this.childProcess && this.childProcess.pid) {
      try {
        process.kill(this.childProcess.pid, 0)
        return true
      } catch {
        this.childProcess = null
      }
    }

    if (checkExternal) {
      try {
        const { stdout } = await execFileAsync('tasklist.exe', [
          '/FI', 'IMAGENAME eq sing-box.exe',
          '/FO', 'CSV',
          '/NH'
        ], { timeout: 5000 })
        return stdout.toLowerCase().includes('sing-box.exe')
      } catch {
        return false
      }
    }

    return false
  }

  private handleUnexpectedExit(code: number | null, signal: NodeJS.Signals | null): void {
    const logService = LogService.getInstance()
    logService.addLog('Соединение VPN неожиданно оборвалось. Восстанавливаем обычные настройки сети...', 'error')
    logService.writeTechnicalLog(`sing-box unexpected exit (code=${code ?? 'null'}, signal=${signal ?? 'none'})`, 'error', 'error')
    NotificationService.getInstance().showNotification(
      'Соединение прервано',
      'Туннель неожиданно остановился. Настройки сети и часовой пояс возвращены в исходное состояние.',
      true
    )

    void (async () => {
      const runRollback = async () => {
        try {
          const settings = SettingsService.getInstance().loadSettings()
          const residentService = ResidentShieldService.getInstance()
          if (settings.appMode !== 'office' || residentService.isResidentActive()) {
            await residentService.disableResidentMode(settings.realZone)
          }
          await ZapretService.getInstance().resumeZapretIfPaused()
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err)
          logService.addLog(`Не удалось полностью откатить сетевые настройки: ${msg}`, 'warn')
        } finally {
          StateMachine.getInstance().setState('error')
          this.emitStateChange(false)
        }
      }

      try {
        await StateMachine.getInstance().withLock(runRollback)
      } catch {
        // Lock held by an active user transition — still ensure state/UI reflect stopped status
        StateMachine.getInstance().setState('error')
        this.emitStateChange(false)
      }
    })()
  }

  public async start(): Promise<boolean> {
    const logService = LogService.getInstance()
    const profileService = ProfileService.getInstance()
    const activeProfile = profileService.getActiveProfile()

    if (!activeProfile || !fs.existsSync(activeProfile.path)) {
      logService.addLog('Ошибка старта: активный профиль отсутствует или файл не найден.', 'error')
      return false
    }

    // Explicitly migrate profile config before launch (never inside read-only getProfiles)
    profileService.migrateProfileFile(activeProfile.path)

    const binary = this.getBinaryPath()
    if (!binary) {
      logService.addLog('sing-box.exe не найден!', 'error')
      return false
    }

    const alreadyRunning = await this.isRunning(true)
    if (alreadyRunning) {
      await this.stop()
      await new Promise(r => setTimeout(r, 150))
    }

    this.isStopping = false

    return new Promise((resolve) => {
      try {
        logService.writeTechnicalLog(`Spawning sing-box core [${activeProfile.name}] (${activeProfile.path})`, 'info', 'system')

        const child = spawn(binary.exePath, ['run', '-c', activeProfile.path], {
          cwd: binary.dir,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe']
        })

        // Line-buffered stdout / stderr parsing so chunks split mid-line are never corrupted
        let stdoutBuf = ''
        let stderrBuf = ''

        const flushLines = (buf: string, isFinal = false): string => {
          const parts = buf.split(/\r?\n/)
          const remainder = isFinal ? '' : (parts.pop() ?? '')
          for (const line of parts) {
            if (line.trim()) logService.parseSingBoxLine(line)
          }
          return remainder
        }

        child.stdout?.on('data', (data: Buffer) => {
          stdoutBuf = flushLines(stdoutBuf + data.toString('utf8'))
        })

        child.stderr?.on('data', (data: Buffer) => {
          stderrBuf = flushLines(stderrBuf + data.toString('utf8'))
        })

        let settled = false
        let exitedEarly = false

        child.on('error', (err) => {
          exitedEarly = true
          logService.addLog(`Не удалось запустить ядро VPN: ${err.message}`, 'error')
          NotificationService.getInstance().showNotification('Ошибка подключения', `Не удалось запустить ядро VPN: ${err.message}`, true)
          if (this.childProcess === child) {
            this.childProcess = null
            this.startTime = null
          }
          updateResidentState({ singboxPid: undefined })
          if (!settled) {
            settled = true
            resolve(false)
          }
        })

        child.on('exit', (code, signal) => {
          flushLines(stdoutBuf, true)
          flushLines(stderrBuf, true)
          stdoutBuf = ''
          stderrBuf = ''

          const wasRunningActive = this.startTime !== null
          exitedEarly = true

          if (this.childProcess === child) {
            this.childProcess = null
            this.startTime = null
          }
          updateResidentState({ singboxPid: undefined })
          NetworkService.getInstance().notifyTunnelStopped()

          const wasIntentionallyStopped = this.isStopping || this.stoppingChildren.has(child)
          if (!wasIntentionallyStopped && wasRunningActive) {
            this.handleUnexpectedExit(code, signal)
          } else if (!wasIntentionallyStopped && code !== null && code !== 0) {
            logService.writeTechnicalLog(`sing-box exited during startup with code ${code}`, 'error', 'error')
          }

          if (!settled) {
            settled = true
            resolve(false)
          }
        })

        // Do NOT call child.unref(): child must stay tied to Electron parent lifecycle to avoid zombie processes
        this.childProcess = child

        // Readiness stability polling: 10 checks * 50ms = 500ms window (exits immediately if child crashes)
        const maxChecks = 10
        const checkIntervalMs = 50

        const pollReadiness = async () => {
          for (let i = 0; i < maxChecks && !settled && !exitedEarly; i++) {
            await new Promise(r => setTimeout(r, checkIntervalMs))
            if (settled || exitedEarly || !this.childProcess || !child.pid) break
            try {
              process.kill(child.pid, 0)
            } catch {
              exitedEarly = true
              break
            }
          }

          if (!settled) {
            settled = true
            const alive = !exitedEarly && await this.isRunning()
            if (alive && child.pid) {
              this.startTime = Date.now()
              updateResidentState({ singboxPid: child.pid })
              NetworkService.getInstance().notifyTunnelStarted()
              logService.writeTechnicalLog(`sing-box active (PID: ${child.pid}, profile: "${activeProfile.name}")`, 'success', 'system')
              await NetworkService.getInstance().flushDns()
              this.emitStateChange(true)
              resolve(true)
            } else {
              logService.addLog('Ядро VPN остановилось сразу после запуска. Проверьте выбранный профиль или запустите «Диагностику устройства».', 'error')
              this.childProcess = null
              this.startTime = null
              updateResidentState({ singboxPid: undefined })
              resolve(false)
            }
          }
        }

        void pollReadiness()
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err)
        logService.addLog(`Исключение при старте sing-box: ${msg}`, 'error')
        resolve(false)
      }
    })
  }

  public async stop(): Promise<boolean> {
    const logService = LogService.getInstance()
    logService.writeTechnicalLog('Stopping sing-box process...', 'info', 'system')
    this.isStopping = true

    try {
      const childToStop = this.childProcess
      const pid = childToStop?.pid

      if (childToStop) {
        this.stoppingChildren.add(childToStop)
        if (!childToStop.killed) {
          try {
            childToStop.kill('SIGTERM')
          } catch {}
        }
      }

      // 1. Target specific PID + IMAGENAME first before resorting to global image kill
      if (pid) {
        try {
          await execFileAsync(
            'taskkill.exe',
            ['/F', '/FI', 'IMAGENAME eq sing-box.exe', '/FI', `PID eq ${pid}`, '/T'],
            { timeout: 5000 }
          )
        } catch {}
      }

      // Reactive termination polling (~20ms interval, early exit)
      let isDead = false
      if (pid) {
        for (let i = 0; i < 15; i++) {
          try {
            process.kill(pid, 0)
            await new Promise(r => setTimeout(r, 20))
          } catch {
            isDead = true
            break
          }
        }
      } else {
        isDead = true
      }

      // 2. Fallback: kill any orphaned sing-box.exe if PID wasn't tracked or survived
      if (!pid || !isDead) {
        try {
          await execFileAsync('taskkill.exe', ['/F', '/IM', 'sing-box.exe', '/T'], { timeout: 5000 })
          isDead = true
        } catch {}
      }

      this.childProcess = null
      this.startTime = null
      updateResidentState({ singboxPid: undefined })
      NetworkService.getInstance().notifyTunnelStopped()

      if (!isDead) {
        try {
          await execFileAsync('powershell.exe', [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            'Stop-Process -Name sing-box -Force -ErrorAction SilentlyContinue'
          ], { timeout: 5000 })
        } catch {}
      }

      await NetworkService.getInstance().flushDns()
      logService.writeTechnicalLog('sing-box process stopped cleanly.', 'info', 'system')
      this.emitStateChange(false)
      return true
    } finally {
      this.isStopping = false
    }
  }

  /**
   * Resolve target Windows TimeZone ID from profile name (supports underscores, hyphens, emoji, RU/EN names).
   * Falls back to user's configured defaultFakeZone for NL/EU/custom profiles.
   */
  public resolveTargetFakeZone(profileName: string, defaultFakeZone: string): string {
    return getExpectedZoneForProfile(profileName, defaultFakeZone || AMSTERDAM_TIMEZONE)
  }

  public async toggle(enable?: boolean): Promise<{ success: boolean; isRunning: boolean; error?: string }> {
    const stateMachine = StateMachine.getInstance()
    const logService = LogService.getInstance()
    const settingsService = SettingsService.getInstance()
    const residentService = ResidentShieldService.getInstance()
    const profileService = ProfileService.getInstance()
    const notifService = NotificationService.getInstance()

    return stateMachine.withLock(async () => {
      const running = await this.isRunning()
      const shouldRun = enable !== undefined ? enable : !running

      if (shouldRun === running) {
        return { success: true, isRunning: running }
      }

      const settings = settingsService.loadSettings()
      const isOffice = settings.appMode === 'office'

      if (shouldRun) {
        stateMachine.setState('connecting')

        const activeProfile = profileService.getActiveProfile()
        if (!activeProfile) {
          stateMachine.setState('error')
          logService.addLog('Профиль не выбран — добавьте профиль во вкладке «Профили» перед подключением.', 'error')
          notifService.showNotification('Нет профиля подключения', 'Добавьте профиль во вкладке «Профили», чтобы включить VPN.')
          return { success: false, isRunning: false, error: 'Сначала добавьте .json конфиг' }
        }

        const profileDisplayName = formatProfileCompactName(activeProfile.name)
        const targetFakeZone = this.resolveTargetFakeZone(activeProfile.name, settings.fakeZone)
        const zoneCity = formatTimezoneShort(targetFakeZone)

        logService.addLog(
          `Подключение: «${profileDisplayName}» · режим «${isOffice ? 'Офис' : 'Дом'}»...`,
          'info',
          'system'
        )

        if (!isOffice) {
          await Promise.all([
            residentService.enableResidentMode(targetFakeZone, settings.realZone),
            ZapretService.getInstance().pauseZapretIfRunning()
          ])
        } else {
          logService.addLog('Режим «Офис»: корпоративная сеть и локальные адреса работают напрямую.', 'info', 'security')
          await ZapretService.getInstance().pauseZapretIfRunning()
        }

        const started = await this.start()
        if (started) {
          stateMachine.setState('connected')
          if (isOffice) {
            logService.addLog(`VPN подключён · «${profileDisplayName}» (режим «Офис»).`, 'success', 'system')
            notifService.showNotification(
              'VPN подключён · Режим «Офис»',
              `Профиль «${profileDisplayName}». Рабочая и локальная сеть доступны напрямую.`
            )
          } else {
            logService.addLog(`VPN подключён · «${profileDisplayName}» · Защита активна (${zoneCity}).`, 'success', 'security')
            notifService.showNotification(
              'VPN подключён · Защита активна',
              `Профиль «${profileDisplayName}». Часовой пояс (${zoneCity}), геолокация и DNS скрыты.`
            )
          }
          return { success: true, isRunning: true }
        } else {
          stateMachine.setState('error')
          logService.addLog('Не удалось установить соединение — выполняем откат настроек.', 'error')
          await Promise.all([
            !isOffice ? residentService.disableResidentMode(settings.realZone) : Promise.resolve(),
            ZapretService.getInstance().resumeZapretIfPaused()
          ])
          notifService.showNotification('Не удалось подключиться', 'Проверьте выбранный профиль или запустите «Диагностику устройства».', true)
          return { success: false, isRunning: false, error: 'sing-box start failed' }
        }
      } else {
        stateMachine.setState('disconnecting')
        logService.addLog('Отключение VPN...', 'info', 'system')
        await this.stop()

        await Promise.all([
          !isOffice || residentService.isResidentActive()
            ? residentService.disableResidentMode(settings.realZone)
            : Promise.resolve(),
          ZapretService.getInstance().resumeZapretIfPaused()
        ])

        stateMachine.setState('disconnected')
        logService.addLog('VPN отключён. Обычное соединение восстановлено.', 'info', 'system')
        notifService.showNotification('VPN отключён', 'Обычное подключение и системные настройки восстановлены.')
        return { success: true, isRunning: false }
      }
    })
  }

  public async getStatus(): Promise<VpnStatus> {
    const running = await this.isRunning()
    const residentService = ResidentShieldService.getInstance()
    const currentZone = await residentService.getSystemTimezone()
    const lfsvcStatus = await residentService.getLfsvcStatus()
    const settings = SettingsService.getInstance().loadSettings()
    const activeProfile = ProfileService.getInstance().getActiveProfile()

    const uptimeSeconds = running && this.startTime ? Math.floor((Date.now() - this.startTime) / 1000) : 0

    return {
      isRunning: running,
      pid: this.childProcess?.pid,
      currentZone,
      lfsvcStatus,
      uptimeSeconds,
      startTime: this.startTime || undefined,
      activeProfileId: activeProfile?.id,
      activeProfileName: activeProfile?.name,
      appMode: settings.appMode
    }
  }
}
