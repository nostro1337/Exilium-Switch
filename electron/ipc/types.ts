import type { BrowserWindow } from 'electron'
import type { WindowMaterial } from '../../shared/types'

export interface IpcRuntimeDeps {
  getMainWindow: () => BrowserWindow | null
  broadcast: (channel: string, ...args: unknown[]) => void
  onTrayRefresh?: (isRunning: boolean) => void
  setQuitting?: (quitting: boolean) => void
  getWindowMaterial?: () => WindowMaterial
}
