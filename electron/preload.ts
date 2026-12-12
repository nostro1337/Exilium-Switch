import { contextBridge, ipcRenderer } from 'electron'
import { IPC_CHANNELS } from '../shared/ipc-channels'
import type {
  AppMode,
  AppSettings,
  WindowMaterial,
  ConfigProfile,
  AuditDiagnosisResult,
  AutoFixResult,
  DeviceFixId,
  ServicesHealthResult,
  VpnStatus,
  LogEntry,
  UpdateInfo,
  UpdateProgress,
  ReleaseNoteItem,
  SpeedtestResult,
  SpeedtestProgress
} from '../shared/types'

export type {
  AppMode,
  AppSettings,
  WindowMaterial,
  ConfigProfile,
  AuditDiagnosisResult,
  AutoFixResult,
  DeviceFixId,
  ServicesHealthResult,
  VpnStatus,
  LogEntry,
  UpdateInfo,
  UpdateProgress,
  ReleaseNoteItem,
  SpeedtestResult,
  SpeedtestProgress
}

export interface IpcApi {
  getStatus: () => Promise<VpnStatus>
  toggleVpn: (enable?: boolean) => Promise<{ success: boolean; isRunning: boolean; error?: string }>
  getSettings: () => Promise<AppSettings>
  saveSettings: (settings: Partial<AppSettings>) => Promise<AppSettings>
  pickZapretScript: () => Promise<{ success: boolean; path?: string; canceled?: boolean; error?: string }>
  detectSystemTimezone: () => Promise<{ success: boolean; timezone?: string; error?: string }>
  setAppMode: (mode: AppMode) => Promise<{ success: boolean; mode: AppMode; error?: string }>
  runSystemAudit: () => Promise<AuditDiagnosisResult>
  runSystemAutoFix: (target: DeviceFixId | 'all') => Promise<AutoFixResult>
  checkServicesHealth: () => Promise<ServicesHealthResult>
  testLatency: () => Promise<{ latencyMs: number | null; error?: string }>
  minimizeWindow: () => void
  toggleMaximizeWindow: () => void
  isWindowMaximized: () => Promise<boolean>
  getWindowMaterial: () => Promise<WindowMaterial>
  onWindowMaximizedChange: (callback: (isMaximized: boolean) => void) => () => void
  closeWindow: () => void
  onLog: (callback: (log: LogEntry) => void) => () => void
  onStatusChange: (callback: (status: VpnStatus) => void) => () => void
  onSettingsChange: (callback: (settings: AppSettings) => void) => () => void
  onProfilesChange: (callback: () => void) => () => void
  onOpenDiagnosisModal: (callback: () => void) => () => void
  getRecentLogs: () => Promise<LogEntry[]>
  clearLogs: () => Promise<{ success: boolean }>

  // Profile Management
  getProfiles: (mode?: AppMode) => Promise<ConfigProfile[]>
  importProfile: (mode?: AppMode) => Promise<{ success: boolean; canceled?: boolean; profile?: ConfigProfile; error?: string }>
  importVlessLink: (vlessUrl: string, mode?: AppMode) => Promise<{ success: boolean; profile?: ConfigProfile; error?: string }>
  selectProfile: (profileId: string) => Promise<{ success: boolean; error?: string }>
  renameProfile: (profileId: string, newName: string) => Promise<{ success: boolean; profile?: ConfigProfile; error?: string }>
  deleteProfile: (profileId: string) => Promise<{ success: boolean; error?: string }>
  clearAllProfiles: (mode?: AppMode) => Promise<{ success: boolean; count: number; error?: string }>

  // Log Export & File Operations
  exportLogs: () => Promise<{ success: boolean; savedPath?: string; error?: string }>
  openLogsFolder: () => Promise<void>

  // System & Environment
  isDevBuild: () => Promise<boolean>

  // Speedtest Engine
  runSpeedtest: () => Promise<SpeedtestResult>
  cancelSpeedtest: () => Promise<{ success: boolean }>
  onSpeedtestProgress: (callback: (progress: SpeedtestProgress) => void) => () => void

  // Auto Updater
  getAppVersion: () => Promise<string>
  getReleaseNotes: () => Promise<{ success: boolean; releases: ReleaseNoteItem[]; error?: string }>
  checkForUpdates: () => Promise<{ success: boolean; updateAvailable?: boolean; version?: string; error?: string }>
  startUpdateDownload: () => Promise<{ success: boolean; error?: string }>
  quitAndInstallUpdate: () => Promise<void>
  onUpdateChecking: (callback: () => void) => () => void
  onUpdateAvailable: (callback: (info: UpdateInfo) => void) => () => void
  onUpdateNotAvailable: (callback: () => void) => () => void
  onUpdateProgress: (callback: (progress: UpdateProgress) => void) => () => void
  onUpdateDownloaded: (callback: (info: UpdateInfo) => void) => () => void
  onUpdateError: (callback: (err: { message: string }) => void) => () => void
  onOpenUpdateModal: (callback: () => void) => () => void
}

const api: IpcApi = {
  isDevBuild: () => ipcRenderer.invoke(IPC_CHANNELS.IS_DEV_BUILD),
  getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.GET_STATUS),
  toggleVpn: (enable) => ipcRenderer.invoke(IPC_CHANNELS.TOGGLE_VPN, enable),
  getSettings: () => ipcRenderer.invoke(IPC_CHANNELS.GET_SETTINGS),
  saveSettings: (settings) => ipcRenderer.invoke(IPC_CHANNELS.SAVE_SETTINGS, settings),
  pickZapretScript: () => ipcRenderer.invoke(IPC_CHANNELS.PICK_ZAPRET_SCRIPT),
  detectSystemTimezone: () => ipcRenderer.invoke(IPC_CHANNELS.DETECT_SYSTEM_TIMEZONE),
  setAppMode: (mode) => ipcRenderer.invoke(IPC_CHANNELS.SET_APP_MODE, mode),
  runSystemAudit: () => ipcRenderer.invoke(IPC_CHANNELS.RUN_SYSTEM_AUDIT),
  runSystemAutoFix: (target) => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_AUTO_FIX, target),
  checkServicesHealth: () => ipcRenderer.invoke(IPC_CHANNELS.CHECK_SERVICES_HEALTH),
  testLatency: () => ipcRenderer.invoke(IPC_CHANNELS.TEST_LATENCY),
  minimizeWindow: () => ipcRenderer.send(IPC_CHANNELS.WINDOW_MINIMIZE),
  toggleMaximizeWindow: () => ipcRenderer.send(IPC_CHANNELS.WINDOW_TOGGLE_MAXIMIZE),
  isWindowMaximized: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_IS_MAXIMIZED),
  getWindowMaterial: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_GET_MATERIAL),
  onWindowMaximizedChange: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, isMax: boolean) => callback(isMax)
    ipcRenderer.on(IPC_CHANNELS.WINDOW_MAXIMIZED_CHANGED, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.WINDOW_MAXIMIZED_CHANGED, handler)
  },
  closeWindow: () => ipcRenderer.send(IPC_CHANNELS.WINDOW_CLOSE),
  onLog: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, log: LogEntry) => callback(log)
    ipcRenderer.on(IPC_CHANNELS.SING_BOX_LOG, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.SING_BOX_LOG, handler)
  },
  onStatusChange: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, status: VpnStatus) => callback(status)
    ipcRenderer.on(IPC_CHANNELS.STATUS_UPDATED, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.STATUS_UPDATED, handler)
  },
  onSettingsChange: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, settings: AppSettings) => callback(settings)
    ipcRenderer.on(IPC_CHANNELS.SETTINGS_UPDATED, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.SETTINGS_UPDATED, handler)
  },
  onProfilesChange: (callback) => {
    const handler = () => callback()
    ipcRenderer.on(IPC_CHANNELS.PROFILES_UPDATED, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.PROFILES_UPDATED, handler)
  },
  onOpenDiagnosisModal: (callback) => {
    const handler = () => callback()
    ipcRenderer.on(IPC_CHANNELS.OPEN_DIAGNOSIS_MODAL, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.OPEN_DIAGNOSIS_MODAL, handler)
  },
  getRecentLogs: () => ipcRenderer.invoke(IPC_CHANNELS.GET_RECENT_LOGS),
  clearLogs: () => ipcRenderer.invoke(IPC_CHANNELS.LOGS_CLEAR),

  // Profiles
  getProfiles: (mode) => ipcRenderer.invoke(IPC_CHANNELS.GET_PROFILES, mode),
  importProfile: (mode) => ipcRenderer.invoke(IPC_CHANNELS.IMPORT_PROFILE, mode),
  importVlessLink: (vlessUrl, mode) => ipcRenderer.invoke(IPC_CHANNELS.IMPORT_VLESS_LINK, vlessUrl, mode),
  selectProfile: (profileId) => ipcRenderer.invoke(IPC_CHANNELS.SELECT_PROFILE, profileId),
  renameProfile: (profileId, newName) => ipcRenderer.invoke(IPC_CHANNELS.RENAME_PROFILE, profileId, newName),
  deleteProfile: (profileId) => ipcRenderer.invoke(IPC_CHANNELS.DELETE_PROFILE, profileId),
  clearAllProfiles: (mode) => ipcRenderer.invoke(IPC_CHANNELS.PROFILES_CLEAR_ALL, mode),

  // Export Logs
  exportLogs: () => ipcRenderer.invoke(IPC_CHANNELS.EXPORT_LOGS),
  openLogsFolder: () => ipcRenderer.invoke(IPC_CHANNELS.OPEN_LOGS_FOLDER),

  // Speedtest Engine
  runSpeedtest: () => ipcRenderer.invoke(IPC_CHANNELS.RUN_SPEEDTEST),
  cancelSpeedtest: () => ipcRenderer.invoke(IPC_CHANNELS.CANCEL_SPEEDTEST),
  onSpeedtestProgress: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, progress: SpeedtestProgress) => callback(progress)
    ipcRenderer.on(IPC_CHANNELS.SPEEDTEST_PROGRESS, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.SPEEDTEST_PROGRESS, handler)
  },

  // Auto Updater
  getAppVersion: () => ipcRenderer.invoke(IPC_CHANNELS.GET_APP_VERSION),
  getReleaseNotes: () => ipcRenderer.invoke(IPC_CHANNELS.GET_RELEASE_NOTES),
  checkForUpdates: () => ipcRenderer.invoke(IPC_CHANNELS.CHECK_FOR_UPDATES),
  startUpdateDownload: () => ipcRenderer.invoke(IPC_CHANNELS.START_UPDATE_DOWNLOAD),
  quitAndInstallUpdate: () => ipcRenderer.invoke(IPC_CHANNELS.QUIT_AND_INSTALL_UPDATE),
  onUpdateChecking: (callback) => {
    const handler = () => callback()
    ipcRenderer.on(IPC_CHANNELS.UPDATER_CHECKING, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.UPDATER_CHECKING, handler)
  },
  onUpdateAvailable: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, info: UpdateInfo) => callback(info)
    ipcRenderer.on(IPC_CHANNELS.UPDATER_AVAILABLE, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.UPDATER_AVAILABLE, handler)
  },
  onUpdateNotAvailable: (callback) => {
    const handler = () => callback()
    ipcRenderer.on(IPC_CHANNELS.UPDATER_NOT_AVAILABLE, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.UPDATER_NOT_AVAILABLE, handler)
  },
  onUpdateProgress: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, progress: UpdateProgress) => callback(progress)
    ipcRenderer.on(IPC_CHANNELS.UPDATER_PROGRESS, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.UPDATER_PROGRESS, handler)
  },
  onUpdateDownloaded: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, info: UpdateInfo) => callback(info)
    ipcRenderer.on(IPC_CHANNELS.UPDATER_DOWNLOADED, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.UPDATER_DOWNLOADED, handler)
  },
  onUpdateError: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, err: { message: string }) => callback(err)
    ipcRenderer.on(IPC_CHANNELS.UPDATER_ERROR, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.UPDATER_ERROR, handler)
  },
  onOpenUpdateModal: (callback) => {
    const handler = () => callback()
    ipcRenderer.on(IPC_CHANNELS.OPEN_UPDATE_MODAL, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.OPEN_UPDATE_MODAL, handler)
  }
}

contextBridge.exposeInMainWorld('electronAPI', api)

declare global {
  interface Window {
    electronAPI: IpcApi
  }
}
