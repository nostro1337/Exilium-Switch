import type { IpcRuntimeDeps } from './types'
import { registerVpnIpc } from './vpn.ipc'
import { registerProfilesIpc } from './profiles.ipc'
import { registerSettingsIpc } from './settings.ipc'
import { registerSystemIpc } from './system.ipc'
import { registerLogsIpc } from './logs.ipc'
import { registerUpdaterIpc } from './updater.ipc'
import { registerWindowIpc } from './window.ipc'

export type { IpcRuntimeDeps }

const DEFAULT_DEPS: IpcRuntimeDeps = {
  getMainWindow: () => null,
  broadcast: () => {},
  onTrayRefresh: () => {},
  setQuitting: () => {}
}

export function registerAllIpcHandlers(deps: IpcRuntimeDeps = DEFAULT_DEPS): void {
  registerVpnIpc(deps)
  registerProfilesIpc(deps)
  registerSettingsIpc(deps)
  registerSystemIpc()
  registerLogsIpc(deps)
  registerUpdaterIpc()
  registerWindowIpc(deps)
}
