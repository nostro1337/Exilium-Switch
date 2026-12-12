import { NetworkService } from './network.service'
import { LogService } from './log.service'
import type { SpeedtestProgress, SpeedtestResult } from '../../shared/types/speedtest.types'

const DOWNLOAD_ENDPOINT = 'https://speed.cloudflare.com/__down?bytes=10000000'
const UPLOAD_ENDPOINT = 'https://speed.cloudflare.com/__up'

type ProgressListener = (progress: SpeedtestProgress) => void

export class SpeedtestService {
  private static instance: SpeedtestService | null = null
  private abortController: AbortController | null = null
  private isRunning = false
  private lastResult: SpeedtestResult | null = null
  private lastBroadcastTime = 0
  private progressListener: ProgressListener | null = null

  private constructor() {}

  public static getInstance(): SpeedtestService {
    if (!SpeedtestService.instance) {
      SpeedtestService.instance = new SpeedtestService()
    }
    return SpeedtestService.instance
  }

  public setProgressListener(listener: ProgressListener | null): void {
    this.progressListener = listener
  }

  public getLastResult(): SpeedtestResult | null {
    return this.lastResult
  }

  public cancel(): void {
    if (this.isRunning && this.abortController) {
      this.abortController.abort()
      this.isRunning = false
      LogService.getInstance().addLog('Проверка скорости остановлена.', 'info', 'system')
      this.broadcastProgress({
        stage: 'idle',
        progressPct: 0,
        currentSpeedMbps: 0,
        pingMs: null,
        downloadMbps: null,
        uploadMbps: null
      }, true)
    }
  }

  private isAbortError(err: unknown, signal: AbortSignal): boolean {
    if (signal.aborted) return true
    if (err instanceof Error && (err.name === 'AbortError' || err.message === 'Замер отменен')) {
      return true
    }
    return false
  }

  public async runSpeedtest(): Promise<SpeedtestResult> {
    if (this.isRunning) {
      if (this.lastResult) return this.lastResult
      throw new Error('Проверка скорости уже запущена')
    }

    this.isRunning = true
    const controller = new AbortController()
    this.abortController = controller
    const signal = controller.signal
    const logService = LogService.getInstance()

    logService.addLog('Запущена проверка скорости соединения...', 'info', 'system')

    let pingMs: number | null = null
    let downloadMbps: number | null = null
    let uploadMbps: number | null = null

    try {
      // 1. Stage: Ping (0% -> 25%)
      this.broadcastProgress({
        stage: 'ping',
        progressPct: 15,
        currentSpeedMbps: 0,
        pingMs: null,
        downloadMbps: null,
        uploadMbps: null
      }, true)

      const netRes = await NetworkService.getInstance().testLatency()
      pingMs = netRes.latencyMs
      logService.writeTechnicalLog(`Speedtest ping: ${pingMs !== null ? pingMs + ' ms' : 'n/a'}`, 'info', 'traffic')

      if (signal.aborted) {
        const abortErr = new Error('Замер отменен')
        abortErr.name = 'AbortError'
        throw abortErr
      }

      // 2. Stage: Download Speed (25% -> 65%)
      this.broadcastProgress({
        stage: 'download',
        progressPct: 25,
        currentSpeedMbps: 0,
        pingMs,
        downloadMbps: null,
        uploadMbps: null
      }, true)

      downloadMbps = await this.measureDownload(signal, (currentSpeed, pct) => {
        const clampedPct = Math.max(0, Math.min(1, pct))
        this.broadcastProgress({
          stage: 'download',
          progressPct: Math.min(65, 25 + Math.round(clampedPct * 40)),
          currentSpeedMbps: currentSpeed,
          pingMs,
          downloadMbps: currentSpeed,
          uploadMbps: null
        })
      })

      logService.writeTechnicalLog(`Speedtest download: ${downloadMbps} Mbps`, 'info', 'traffic')

      if (signal.aborted) {
        const abortErr = new Error('Замер отменен')
        abortErr.name = 'AbortError'
        throw abortErr
      }

      // 3. Stage: Upload Speed (65% -> 99%)
      this.broadcastProgress({
        stage: 'upload',
        progressPct: 65,
        currentSpeedMbps: 0,
        pingMs,
        downloadMbps,
        uploadMbps: null
      }, true)

      uploadMbps = await this.measureUpload(signal, (currentSpeed, pct) => {
        const clampedPct = Math.max(0, Math.min(1, pct))
        this.broadcastProgress({
          stage: 'upload',
          progressPct: Math.min(99, 65 + Math.round(clampedPct * 35)),
          currentSpeedMbps: currentSpeed,
          pingMs,
          downloadMbps,
          uploadMbps: currentSpeed
        })
      })

      logService.writeTechnicalLog(`Speedtest upload: ${uploadMbps} Mbps`, 'info', 'traffic')

      if (signal.aborted) {
        const abortErr = new Error('Замер отменен')
        abortErr.name = 'AbortError'
        throw abortErr
      }

      // 4. Completed (100%)
      const result: SpeedtestResult = {
        pingMs,
        downloadMbps,
        uploadMbps,
        timestamp: new Date().toISOString()
      }
      this.lastResult = result

      this.broadcastProgress({
        stage: 'completed',
        progressPct: 100,
        currentSpeedMbps: 0,
        pingMs,
        downloadMbps,
        uploadMbps
      }, true)

      logService.addLog(`Скорость: пинг ${pingMs ?? '—'} мс · загрузка ${downloadMbps} Мбит/с · отдача ${uploadMbps} Мбит/с`, 'success', 'system')
      return result
    } catch (err: unknown) {
      if (this.isAbortError(err, signal)) {
        // Do NOT overwrite the 'idle' state emitted by cancel() with an 'error' state
        throw err
      }

      const errorMsg = err instanceof Error ? err.message : 'Ошибка проверки скорости'
      logService.addLog(`Не удалось измерить скорость: ${errorMsg}`, 'warn', 'system')
      this.broadcastProgress({
        stage: 'error',
        progressPct: 0,
        currentSpeedMbps: 0,
        pingMs,
        downloadMbps,
        uploadMbps,
        error: errorMsg
      }, true)
      throw err
    } finally {
      if (this.abortController === controller) {
        this.isRunning = false
        this.abortController = null
      }
    }
  }

  private async measureDownload(
    signal: AbortSignal,
    onProgress: (currentMbps: number, pct: number) => void
  ): Promise<number> {
    const startTime = Date.now()
    let totalBytes = 0
    const targetBytes = 10000000 // 10MB

    try {
      const response = await fetch(DOWNLOAD_ENDPOINT, { signal })
      if (!response.ok || !response.body) {
        throw new Error(`HTTP ${response.status}`)
      }

      const reader = response.body.getReader()
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (value) {
          totalBytes += value.length
          const elapsedSec = Math.max(0.05, (Date.now() - startTime) / 1000)
          const currentMbps = Math.round(((totalBytes * 8) / (elapsedSec * 1000000)) * 10) / 10
          const pct = Math.min(1, totalBytes / targetBytes)
          onProgress(currentMbps, pct)
        }
      }

      const totalElapsedSec = Math.max(0.05, (Date.now() - startTime) / 1000)
      const finalMbps = Math.round(((totalBytes * 8) / (totalElapsedSec * 1000000)) * 10) / 10
      return Math.max(0.1, finalMbps)
    } catch (err: unknown) {
      if (this.isAbortError(err, signal)) throw err
      if (totalBytes > 100000) {
        const elapsedSec = Math.max(0.1, (Date.now() - startTime) / 1000)
        return Math.round(((totalBytes * 8) / (elapsedSec * 1000000)) * 10) / 10
      }
      throw err
    }
  }

  private async measureUpload(
    signal: AbortSignal,
    onProgress: (currentMbps: number, pct: number) => void
  ): Promise<number> {
    const uploadBytes = 2500000 // 2.5MB payload
    const buffer = Buffer.alloc(uploadBytes, 0x61)
    const startTime = Date.now()

    try {
      onProgress(0, 0.1)
      const response = await fetch(UPLOAD_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream'
        },
        body: buffer,
        signal
      })

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`)
      }

      const totalElapsedSec = Math.max(0.05, (Date.now() - startTime) / 1000)
      const finalMbps = Math.round(((uploadBytes * 8) / (totalElapsedSec * 1000000)) * 10) / 10
      onProgress(finalMbps, 1)
      return Math.max(0.1, finalMbps)
    } catch (err: unknown) {
      throw err
    }
  }

  private broadcastProgress(progress: SpeedtestProgress, force = false): void {
    const now = Date.now()
    if (!force && progress.stage !== 'idle' && progress.stage !== 'completed' && progress.stage !== 'error' && (now - this.lastBroadcastTime < 100)) {
      return
    }
    this.lastBroadcastTime = now
    this.progressListener?.(progress)
  }
}
