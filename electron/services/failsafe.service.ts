import { SingBoxService } from './singbox.service'
import { ResidentShieldService } from './resident-shield.service'
import { ZapretService } from './zapret.service'
import { LogService } from './log.service'
import { SettingsService } from './settings.service'
import { loadResidentState, clearResidentState } from './resident-state'
import { execFileAsync } from '../utils/exec'
import { DEFAULT_REAL_TIMEZONE } from '../../shared/constants'
import { formatTimezoneShort } from '../../shared/timezones'

export class FailsafeService {
  private static instance: FailsafeService

  private constructor() {}

  public static getInstance(): FailsafeService {
    if (!FailsafeService.instance) {
      FailsafeService.instance = new FailsafeService()
    }
    return FailsafeService.instance
  }

  /**
   * Run on application launch to detect unclean shutdowns and repair network stack ONLY when
   * an unclean session actually occurred (never triggers unnecessary PowerShell network resets on clean starts
   * and never modifies Office mode networking).
   */
  public async runStartupSanitation(): Promise<void> {
    const logService = LogService.getInstance()
    const singboxService = SingBoxService.getInstance()
    const residentService = ResidentShieldService.getInstance()
    const zapretService = ZapretService.getInstance()
    const settingsService = SettingsService.getInstance()

    try {
      const persisted = loadResidentState()
      const settings = settingsService.loadSettings()

      // 1. Check for orphaned sing-box process from a previous crashed session
      // Only invoke PID-targeted taskkill when sing-box.exe is actually running AND filter by IMAGENAME
      // to eliminate any risk of terminating an unrelated process whose PID was reused after a reboot.
      const hasOrphanSingbox = await singboxService.isRunning(true)
      if (hasOrphanSingbox) {
        logService.addLog('Проверка при запуске: обнаружен незавершённый процесс VPN. Останавливаем...', 'warn')
        if (persisted?.singboxPid) {
          try {
            await execFileAsync(
              'taskkill.exe',
              ['/F', '/FI', 'IMAGENAME eq sing-box.exe', '/FI', `PID eq ${persisted.singboxPid}`, '/T'],
              { timeout: 5000 }
            )
          } catch {}
        }
        if (await singboxService.isRunning(true)) {
          await singboxService.stop()
        }
      }

      // 2. Roll back protection state ONLY if previous session crashed while protection was active
      if (persisted?.residentActive) {
        const targetRealZone = persisted.savedRealZone || settings.realZone || DEFAULT_REAL_TIMEZONE
        logService.addLog('Проверка при запуске: предыдущая сессия завершилась аварийно. Восстанавливаем настройки сети...', 'warn', 'security')

        await residentService.restoreRegularNetwork(persisted.savedDnsByAdapter)

        const currentTz = await residentService.getSystemTimezone()
        if (currentTz && currentTz !== 'Unknown' && currentTz !== targetRealZone) {
          logService.addLog(`Восстановление часового пояса (${formatTimezoneShort(targetRealZone)})...`, 'info', 'security')
          await residentService.setSystemTimezone(targetRealZone)
        }

        await residentService.startLfsvc()
      }

      // 3. Resume Zapret if it was paused before an unclean shutdown
      if (persisted?.wasZapretActive || settings.wasZapretActive) {
        await zapretService.resumeZapretIfPaused()
      }

      // 4. Clear stale persisted state file after successful sanitation
      if (persisted) {
        clearResidentState()
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      logService.addLog(`Предупреждение при проверке сетевого стека: ${msg}`, 'warn')
    }
  }
}
