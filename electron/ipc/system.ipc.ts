import { ipcMain } from 'electron'
import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { AuditService } from '../services/audit.service'
import { ConnectivityService } from '../services/connectivity.service'
import { NetworkService } from '../services/network.service'
import { SpeedtestService } from '../services/speedtest.service'
import { LogService } from '../services/log.service'
import { isDevBuild } from '../utils/paths'
import type { DeviceFixId } from '../../shared/types'

const VALID_AUTO_FIX_TARGETS = new Set<string>([
  'all',
  'reset-proxy',
  'sync-time',
  'restore-network',
  'kill-orphan-singbox',
  'firewall-rule',
  'migrate-config'
])

export function registerSystemIpc(): void {
  const auditService = AuditService.getInstance()
  const connectivityService = ConnectivityService.getInstance()
  const networkService = NetworkService.getInstance()
  const speedtestService = SpeedtestService.getInstance()
  const logService = LogService.getInstance()

  ipcMain.handle(IPC_CHANNELS.RUN_SYSTEM_AUDIT, async () => {
    logService.addLog('Запущена диагностика устройства...', 'info')
    return await auditService.performAudit()
  })

  ipcMain.handle(IPC_CHANNELS.SYSTEM_AUTO_FIX, async (_event, target: DeviceFixId | 'all') => {
    if (typeof target !== 'string' || !VALID_AUTO_FIX_TARGETS.has(target)) {
      const audit = await auditService.performAudit()
      return {
        success: false,
        results: [],
        audit
      }
    }
    return await auditService.runAutoFix(target)
  })

  ipcMain.handle(IPC_CHANNELS.CHECK_SERVICES_HEALTH, async () => {
    return await connectivityService.checkServicesHealth()
  })

  ipcMain.handle(IPC_CHANNELS.TEST_LATENCY, async () => {
    const res = await networkService.testLatency()
    if (res.latencyMs !== null) {
      logService.addLog(`Задержка до сервера: ${res.latencyMs} мс`, 'success')
    } else {
      logService.addLog('Сервер не ответил на проверку задержки.', 'warn')
    }
    return res
  })

  ipcMain.handle(IPC_CHANNELS.IS_DEV_BUILD, () => {
    return isDevBuild()
  })

  ipcMain.handle(IPC_CHANNELS.RUN_SPEEDTEST, async () => {
    return await speedtestService.runSpeedtest()
  })

  ipcMain.handle(IPC_CHANNELS.CANCEL_SPEEDTEST, () => {
    speedtestService.cancel()
    return { success: true }
  })
}
