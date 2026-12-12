import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import https from 'node:https'
import { ConnectivityService } from '../../electron/services/connectivity.service'
import { LogService } from '../../electron/services/log.service'

function mockHttpsHead(statusCode: number | Error) {
  return vi.spyOn(https, 'request').mockImplementation(((_url: unknown, _opts: unknown, cb?: unknown) => {
    const req = new EventEmitter() as EventEmitter & { end: () => void; destroy: (e?: Error) => void }
    req.destroy = (err?: Error) => {
      if (err) req.emit('error', err)
    }
    req.end = () => {
      queueMicrotask(() => {
        if (statusCode instanceof Error) {
          req.emit('error', statusCode)
        } else if (typeof cb === 'function') {
          const res = new EventEmitter() as EventEmitter & { statusCode: number; resume: () => void }
          res.statusCode = statusCode
          res.resume = () => {}
          cb(res)
        }
      })
    }
    return req as unknown as ReturnType<typeof https.request>
  }) as typeof https.request)
}

describe('ConnectivityService — Services Health & Exit Country Probes', () => {
  let service: ConnectivityService

  beforeEach(() => {
    vi.restoreAllMocks()
    service = ConnectivityService.getInstance()
    LogService.getInstance().clearLogs()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('reports all 4 services healthy with NL exit country (Gemini via 64KB HEAD & ChatGPT 401 = reachable)', async () => {
    const httpsSpy = mockHttpsHead(200)
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('cloudflare.com/cdn-cgi/trace')) {
        return new Response('fl=123\nip=89.124.94.246\nloc=NL\n', { status: 200 })
      }
      if (url.includes('youtube.com')) {
        return new Response(null, { status: 204 })
      }
      if (url.includes('api.openai.com')) {
        return new Response('{"error":"Unauthorized"}', { status: 401 })
      }
      if (url.includes('discord.com')) {
        return new Response('{"url":"wss://gateway.discord.gg"}', { status: 200 })
      }
      return new Response('', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await service.checkServicesHealth()
    expect(httpsSpy).toHaveBeenCalledWith(
      'https://gemini.google.com/app',
      expect.objectContaining({ method: 'HEAD', maxHeaderSize: 65536 }),
      expect.any(Function)
    )
    expect(result.allHealthy).toBe(true)
    expect(result.exitCountryCode).toBe('NL')
    expect(result.exitCountryName).toBe('Нидерланды')
    expect(result.exitIp).toBe('89.124.94.246')
    expect(result.services.every((s) => s.status === 'ok')).toBe(true)
    expect(result.services.map((s) => s.id)).toEqual(['youtube', 'gemini', 'chatgpt', 'discord'])

    const logs = LogService.getInstance().getRecentLogs()
    expect(logs.some((l) => l.text.includes('все 4 доступны') && l.text.includes('Нидерланды'))).toBe(true)
  })

  it('falls back to generativelanguage.googleapis.com if gemini HEAD fails, and flags RU IP as blocked', async () => {
    mockHttpsHead(new Error('socket hang up'))
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('cloudflare.com/cdn-cgi/trace')) {
        return new Response('ip=5.128.0.1\nloc=RU\n', { status: 200 })
      }
      if (url.includes('youtube.com')) {
        return new Response(null, { status: 204 })
      }
      if (url.includes('generativelanguage.googleapis.com')) {
        return new Response('{"error":{"code":403}}', { status: 403 })
      }
      if (url.includes('api.openai.com')) {
        return new Response('{"error":{"code":"unsupported_country_region_territory"}}', { status: 403 })
      }
      if (url.includes('discord.com')) {
        return new Response('', { status: 503 })
      }
      return new Response('', { status: 500 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await service.checkServicesHealth()
    expect(result.allHealthy).toBe(false)
    expect(result.exitCountryCode).toBe('RU')
    expect(result.exitCountryName).toBe('Россия')

    const byId = Object.fromEntries(result.services.map((s) => [s.id, s]))
    expect(byId.youtube.status).toBe('ok')
    expect(byId.gemini.status).toBe('blocked')
    expect(byId.gemini.detail).toContain('Регион')
    expect(byId.chatgpt.status).toBe('blocked')
    expect(byId.chatgpt.detail).toContain('Регион')
    expect(byId.discord.status).toBe('unreachable')
  })

  it('handles network timeouts and rejected fetch/https calls cleanly without throwing', async () => {
    mockHttpsHead(new Error('ETIMEDOUT'))
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ETIMEDOUT')))

    const result = await service.checkServicesHealth()
    expect(result.allHealthy).toBe(false)
    expect(result.exitCountryCode).toBeNull()
    expect(result.exitCountryName).toBeNull()
    expect(result.services.every((s) => s.status === 'unreachable' && s.latencyMs === null)).toBe(true)
  })
})
