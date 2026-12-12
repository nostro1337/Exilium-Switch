export type AppMode = 'home' | 'office'

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'disconnecting' | 'error'

export interface VpnStatus {
  isRunning: boolean
  pid?: number
  currentZone: string
  lfsvcStatus: string
  uptimeSeconds: number
  startTime?: number
  activeProfileId?: string
  activeProfileName?: string
  appMode?: AppMode
}

export type ProfileProtocol = 'vless' | 'hysteria2' | 'custom'

export interface ConfigProfile {
  id: string
  name: string
  filename: string
  path: string
  createdAt: number
  isDefault?: boolean
  isActive?: boolean
  mode?: AppMode
  protocol?: ProfileProtocol
  serverHost?: string
  regionHint?: string
}
