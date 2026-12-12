import type { AppMode } from './vpn.types'

export interface DomainControllerInfo {
  name: string
  ip: string
}

export type DeviceCheckStatus = 'ok' | 'warn' | 'fail'

export type DeviceFixId =
  | 'reset-proxy'
  | 'sync-time'
  | 'restore-network'
  | 'kill-orphan-singbox'
  | 'firewall-rule'
  | 'migrate-config'

export interface DeviceCheckItem {
  id: string
  title: string
  status: DeviceCheckStatus
  detail: string
  fixId?: DeviceFixId
  fixLabel?: string
}

export interface AuditDiagnosisResult {
  hostname: string
  currentUser: string
  isAdministrator: boolean
  domainJoined: boolean
  domainName: string
  domainControllers: DomainControllerInfo[]
  dnsServers: string[]
  dnsSuffixes: string[]
  defaultGateway: string
  ipAddress: string
  vpsReachable: boolean
  vpsLatencyMs: number
  recommendedMode: AppMode
  recommendationReason: string
  checks: DeviceCheckItem[]
  readyCount: number
  totalCount: number
  fixableCount: number
}

export type DeviceDiagnosisResult = AuditDiagnosisResult

export interface AutoFixItemResult {
  fixId: DeviceFixId
  success: boolean
  message: string
}

export interface AutoFixResult {
  success: boolean
  results: AutoFixItemResult[]
  audit: AuditDiagnosisResult
}
