export type ServiceHealthStatus = 'ok' | 'blocked' | 'unreachable' | 'checking' | 'idle'

export type ServiceCheckId = 'youtube' | 'gemini' | 'chatgpt' | 'discord'

export interface ServiceCheckItem {
  id: ServiceCheckId
  name: string
  status: ServiceHealthStatus
  latencyMs: number | null
  detail?: string
}

export interface ServicesHealthResult {
  checkedAt: number
  exitCountryCode: string | null
  exitCountryName: string | null
  exitIp?: string | null
  services: ServiceCheckItem[]
  allHealthy: boolean
}
