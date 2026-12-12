import https from 'node:https'
import { formatCountryName } from '../../shared/profile-display'
import type { ServiceCheckId, ServiceCheckItem, ServicesHealthResult } from '../../shared/types'
import { LogService } from './log.service'

const PROBE_TIMEOUT_MS = 4500

interface TraceResult {
  countryCode: string | null
  countryName: string | null
  ip: string | null
}

export class ConnectivityService {
  private static instance: ConnectivityService

  private constructor() {}

  public static getInstance(): ConnectivityService {
    if (!ConnectivityService.instance) {
      ConnectivityService.instance = new ConnectivityService()
    }
    return ConnectivityService.instance
  }

  private async fetchWithTimeout(url: string, init?: RequestInit): Promise<{ response: Response; latencyMs: number }> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
    const started = Date.now()
    try {
      const response = await fetch(url, {
        method: 'GET',
        redirect: 'manual',
        cache: 'no-store',
        headers: {
          'User-Agent': 'Exilium-Switch/2.0'
        },
        ...init,
        signal: controller.signal
      })
      const latencyMs = Math.max(1, Date.now() - started)
      return { response, latencyMs }
    } finally {
      clearTimeout(timer)
    }
  }

  private async probeExitCountry(): Promise<TraceResult> {
    try {
      const { response } = await this.fetchWithTimeout('https://www.cloudflare.com/cdn-cgi/trace')
      if (!response.ok) {
        return { countryCode: null, countryName: null, ip: null }
      }
      const body = await response.text()
      const locMatch = body.match(/^loc=([A-Z]{2})$/m)
      const ipMatch = body.match(/^ip=([^\r\n]+)$/m)
      const countryCode = locMatch ? locMatch[1].toUpperCase() : null
      return {
        countryCode,
        countryName: formatCountryName(countryCode),
        ip: ipMatch ? ipMatch[1].trim() : null
      }
    } catch {
      return { countryCode: null, countryName: null, ip: null }
    }
  }

  private async probeYouTube(): Promise<ServiceCheckItem> {
    const id: ServiceCheckId = 'youtube'
    try {
      const { response, latencyMs } = await this.fetchWithTimeout('https://www.youtube.com/generate_204')
      if (response.status === 204 || (response.status >= 200 && response.status < 400)) {
        return { id, name: 'YouTube', status: 'ok', latencyMs }
      }
      return { id, name: 'YouTube', status: 'unreachable', latencyMs, detail: `Код ответа ${response.status}` }
    } catch {
      return { id, name: 'YouTube', status: 'unreachable', latencyMs: null, detail: 'Нет ответа' }
    }
  }

  /**
   * Perform an HTTPS HEAD request with a 64 KB header buffer so endpoints with large
   * CSP/Set-Cookie headers (such as gemini.google.com) never trip Node undici's 16 KB
   * UND_ERR_HEADERS_OVERFLOW limit.
   */
  private headHttpsLargeHeaders(url: string): Promise<{ status: number; latencyMs: number }> {
    return new Promise((resolve, reject) => {
      const started = Date.now()
      const req = https.request(
        url,
        {
          method: 'HEAD',
          maxHeaderSize: 65536,
          timeout: PROBE_TIMEOUT_MS,
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
          }
        },
        (res) => {
          const latencyMs = Math.max(1, Date.now() - started)
          const status = res.statusCode ?? 0
          res.resume()
          resolve({ status, latencyMs })
        }
      )
      req.on('timeout', () => {
        req.destroy(new Error('timeout'))
      })
      req.on('error', (err) => reject(err))
      req.end()
    })
  }

  private async probeGemini(exitCountryCode: string | null): Promise<ServiceCheckItem> {
    const id: ServiceCheckId = 'gemini'
    try {
      // Primary: HEAD gemini.google.com/app with 64KB maxHeaderSize (avoids undici 16KB overflow)
      let status = 0
      let latencyMs = 0
      try {
        const res = await this.headHttpsLargeHeaders('https://gemini.google.com/app')
        status = res.status
        latencyMs = res.latencyMs
      } catch {
        // Fallback: Gemini API endpoint (always has tiny headers; 403/401/200 proves connectivity)
        const fallback = await this.fetchWithTimeout('https://generativelanguage.googleapis.com/v1beta/models')
        status = fallback.response.status
        latencyMs = fallback.latencyMs
      }

      const reachable = status >= 200 && status < 500
      if (!reachable) {
        return { id, name: 'Gemini', status: 'unreachable', latencyMs, detail: `Код ответа ${status}` }
      }
      if (exitCountryCode === 'RU') {
        return { id, name: 'Gemini', status: 'blocked', latencyMs, detail: 'Регион не скрыт' }
      }
      return { id, name: 'Gemini', status: 'ok', latencyMs }
    } catch {
      return { id, name: 'Gemini', status: 'unreachable', latencyMs: null, detail: 'Нет ответа' }
    }
  }

  private async probeChatGpt(): Promise<ServiceCheckItem> {
    const id: ServiceCheckId = 'chatgpt'
    try {
      const { response, latencyMs } = await this.fetchWithTimeout('https://api.openai.com/v1/models')
      // HTTP 200 or 401 (missing API key) means OpenAI API is reachable and NOT geo-blocked
      if (response.status === 200 || response.status === 401) {
        return { id, name: 'ChatGPT', status: 'ok', latencyMs }
      }
      if (response.status === 403) {
        let bodyText = ''
        try {
          bodyText = (await response.text()).toLowerCase()
        } catch {}
        const detail = bodyText.includes('unsupported_country') || bodyText.includes('country')
          ? 'Регион недоступен'
          : 'Доступ ограничен'
        return { id, name: 'ChatGPT', status: 'blocked', latencyMs, detail }
      }
      if (response.status >= 200 && response.status < 400) {
        return { id, name: 'ChatGPT', status: 'ok', latencyMs }
      }
      return { id, name: 'ChatGPT', status: 'unreachable', latencyMs, detail: `Код ответа ${response.status}` }
    } catch {
      return { id, name: 'ChatGPT', status: 'unreachable', latencyMs: null, detail: 'Нет ответа' }
    }
  }

  private async probeDiscord(): Promise<ServiceCheckItem> {
    const id: ServiceCheckId = 'discord'
    try {
      const { response, latencyMs } = await this.fetchWithTimeout('https://discord.com/api/v10/gateway')
      if (response.status >= 200 && response.status < 400) {
        return { id, name: 'Discord', status: 'ok', latencyMs }
      }
      return { id, name: 'Discord', status: 'unreachable', latencyMs, detail: `Код ответа ${response.status}` }
    } catch {
      return { id, name: 'Discord', status: 'unreachable', latencyMs: null, detail: 'Нет ответа' }
    }
  }

  public async checkServicesHealth(): Promise<ServicesHealthResult> {
    // Run exit country trace + independent service probes in parallel
    const [trace, youtube, chatgpt, discord, geminiProbe] = await Promise.all([
      this.probeExitCountry(),
      this.probeYouTube(),
      this.probeChatGpt(),
      this.probeDiscord(),
      this.probeGemini(null)
    ])

    // Re-evaluate Gemini with known exit country to prevent false-green from Russian IP
    const gemini: ServiceCheckItem =
      geminiProbe.status === 'ok' && trace.countryCode === 'RU'
        ? { ...geminiProbe, status: 'blocked', detail: 'Регион не скрыт' }
        : geminiProbe

    const services: ServiceCheckItem[] = [youtube, gemini, chatgpt, discord]
    const okCount = services.filter((s) => s.status === 'ok').length
    const allHealthy = okCount === services.length

    const exitSuffix = trace.countryName && trace.countryCode
      ? ` · Выход: ${trace.countryName} (${trace.countryCode})`
      : ''

    const logService = LogService.getInstance()
    if (allHealthy) {
      logService.addLog(`Проверка сервисов: все ${services.length} доступны${exitSuffix}`, 'success', 'system')
    } else {
      const failedNames = services.filter((s) => s.status !== 'ok').map((s) => s.name).join(', ')
      logService.addLog(
        `Проверка сервисов: доступно ${okCount} из ${services.length} (проблемы: ${failedNames})${exitSuffix}`,
        'warn',
        'system'
      )
    }

    return {
      checkedAt: Date.now(),
      exitCountryCode: trace.countryCode,
      exitCountryName: trace.countryName,
      exitIp: trace.ip,
      services,
      allHealthy
    }
  }
}
