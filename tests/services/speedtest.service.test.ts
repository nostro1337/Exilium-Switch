import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SpeedtestService } from '../../electron/services/speedtest.service'
import { NetworkService } from '../../electron/services/network.service'
import type { SpeedtestProgress } from '../../shared/types/speedtest.types'

describe('SpeedtestService (Progress Math N3 & Abort Handling)', () => {
  let service: SpeedtestService
  let progressEvents: SpeedtestProgress[]

  beforeEach(() => {
    vi.restoreAllMocks()
    service = SpeedtestService.getInstance()
    progressEvents = []
    service.setProgressListener((p) => progressEvents.push(p))
  })

  it('should advance progress smoothly from 15% -> 25..65% -> 65..99% -> 100% (Fix N3)', async () => {
    vi.spyOn(NetworkService.getInstance(), 'testLatency').mockResolvedValue({ latencyMs: 95 })

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any) => {
      if (url.toString().includes('__down')) {
        const stream = new ReadableStream({
          async start(controller) {
            // 5MB chunk -> pct = 0.5 -> progressPct = 25 + 20 = 45%
            controller.enqueue(new Uint8Array(5_000_000))
            await new Promise(r => setTimeout(r, 120))
            // Another 5MB chunk -> pct = 1.0 -> progressPct = 25 + 40 = 65%
            controller.enqueue(new Uint8Array(5_000_000))
            controller.close()
          }
        })
        return { ok: true, status: 200, body: stream } as any
      }
      return { ok: true, status: 200 } as any
    })

    const result = await service.runSpeedtest()
    expect(result.pingMs).toBe(95)
    expect(result.downloadMbps).toBeGreaterThan(0)
    expect(result.uploadMbps).toBeGreaterThan(0)

    const downloadPcts = progressEvents.filter(e => e.stage === 'download').map(e => e.progressPct)
    expect(Math.max(...downloadPcts)).toBeGreaterThanOrEqual(45)

    const uploadPcts = progressEvents.filter(e => e.stage === 'upload').map(e => e.progressPct)
    expect(uploadPcts.some(p => p >= 65)).toBe(true)

    const lastEvent = progressEvents[progressEvents.length - 1]
    expect(lastEvent.stage).toBe('completed')
    expect(lastEvent.progressPct).toBe(100)
  })

  it('should cancel cleanly without overwriting idle stage with error (AbortError handling)', async () => {
    vi.spyOn(NetworkService.getInstance(), 'testLatency').mockResolvedValue({ latencyMs: 50 })

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url: any, init?: RequestInit) => {
      return await new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('The operation was aborted.')
          err.name = 'AbortError'
          reject(err)
        })
      })
    })

    const runPromise = service.runSpeedtest()
    await new Promise(r => setTimeout(r, 20))
    service.cancel()

    await expect(runPromise).rejects.toThrow()

    // Last broadcast MUST be 'idle', NEVER 'error'
    const errorEvents = progressEvents.filter(e => e.stage === 'error')
    expect(errorEvents).toHaveLength(0)
    expect(progressEvents[progressEvents.length - 1].stage).toBe('idle')
  })

  it('should broadcast error stage on real network failure', async () => {
    vi.spyOn(NetworkService.getInstance(), 'testLatency').mockResolvedValue({ latencyMs: 100 })
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network error'))

    await expect(service.runSpeedtest()).rejects.toThrow('Network error')
    expect(progressEvents[progressEvents.length - 1].stage).toBe('error')
    expect(progressEvents[progressEvents.length - 1].error).toBe('Network error')
  })

  it('should throttle frequent intermediate progress broadcasts but never throttle terminal stages', () => {
    const listenerSpy = vi.fn()
    service.setProgressListener(listenerSpy)

    const anyService = service as any
    anyService.lastBroadcastTime = Date.now()
    anyService.broadcastProgress({
      stage: 'download',
      progressPct: 50,
      currentSpeedMbps: 20,
      pingMs: 50,
      downloadMbps: 20,
      uploadMbps: null
    })
    expect(listenerSpy).not.toHaveBeenCalled()

    anyService.broadcastProgress({
      stage: 'error',
      progressPct: 0,
      currentSpeedMbps: 0,
      pingMs: null,
      downloadMbps: null,
      uploadMbps: null,
      error: 'Test error'
    })
    expect(listenerSpy).toHaveBeenCalledTimes(1)
  })

  it('should not clobber a newly started run when a cancelled previous run finishes unwinding its finally block', async () => {
    vi.spyOn(NetworkService.getInstance(), 'testLatency').mockResolvedValue({ latencyMs: 30 })

    let callCount = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any, init?: RequestInit) => {
      callCount++
      if (callCount === 1) {
        return await new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            setTimeout(() => {
              const err = new Error('Aborted late')
              err.name = 'AbortError'
              reject(err)
            }, 30)
          })
        })
      }
      if (url.toString().includes('__down')) {
        const stream = new ReadableStream({
          async start(controller) {
            await new Promise(r => setTimeout(r, 60))
            controller.enqueue(new Uint8Array(1_000_000))
            controller.close()
          }
        })
        return { ok: true, status: 200, body: stream } as any
      }
      return { ok: true, status: 200 } as any
    })

    const run1 = service.runSpeedtest()
    await new Promise(r => setTimeout(r, 15))
    service.cancel()

    // Immediately start run2 before run1's delayed rejection hits finally
    const run2 = service.runSpeedtest()
    await expect(run1).rejects.toThrow('Aborted late')

    // run2 must STILL be marked running until it completes
    expect((service as any).isRunning).toBe(true)
    const res2 = await run2
    expect(res2.pingMs).toBe(30)
    expect((service as any).isRunning).toBe(false)
  })
})
