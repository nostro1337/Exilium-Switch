import type { AppMode } from './vpn.types'
import { AMSTERDAM_TIMEZONE, DEFAULT_REAL_TIMEZONE } from '../constants'

export type WindowMaterial = 'mica' | 'fallback'

export interface AppSettings {
  realZone: string
  fakeZone: string
  autoStart: boolean
  minimizeToTray: boolean
  startMinimized: boolean
  notificationsEnabled: boolean
  winterTheme?: boolean
  activeProfileId?: string
  appMode?: AppMode
  activeProfileIdByMode?: Partial<Record<AppMode, string>>
  coexistWithZapret?: boolean
  zapretScriptPath?: string
  wasZapretActive?: boolean
  wasZapretService?: boolean
}

export const DEFAULT_SETTINGS: AppSettings = {
  realZone: DEFAULT_REAL_TIMEZONE,
  fakeZone: AMSTERDAM_TIMEZONE,
  autoStart: false,
  minimizeToTray: true,
  startMinimized: false,
  notificationsEnabled: true,
  winterTheme: true,
  activeProfileId: undefined,
  appMode: 'home',
  activeProfileIdByMode: {},
  coexistWithZapret: true,
  zapretScriptPath: undefined,
  wasZapretActive: false,
  wasZapretService: false
}
