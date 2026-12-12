export const IPC_CHANNELS = {
  // VPN & Status
  GET_STATUS: 'get-status',
  TOGGLE_VPN: 'toggle-vpn',
  SET_APP_MODE: 'set-app-mode',
  STATUS_UPDATED: 'status-updated',

  // Settings
  GET_SETTINGS: 'get-settings',
  SAVE_SETTINGS: 'save-settings',
  SETTINGS_UPDATED: 'settings-updated',
  PICK_ZAPRET_SCRIPT: 'settings:pick-zapret-script',
  DETECT_SYSTEM_TIMEZONE: 'settings:detect-system-timezone',

  // Profiles
  GET_PROFILES: 'get-profiles',
  IMPORT_PROFILE: 'import-profile',
  IMPORT_VLESS_LINK: 'import-vless-link',
  SELECT_PROFILE: 'select-profile',
  RENAME_PROFILE: 'rename-profile',
  DELETE_PROFILE: 'delete-profile',
  PROFILES_CLEAR_ALL: 'profiles:clear-all',
  PROFILES_UPDATED: 'profiles-updated',

  // Audit, Diagnostics & Network
  RUN_SYSTEM_AUDIT: 'run-system-audit',
  SYSTEM_AUTO_FIX: 'system:auto-fix',
  CHECK_SERVICES_HEALTH: 'connectivity:check-services',
  OPEN_DIAGNOSIS_MODAL: 'open-diagnosis-modal',
  TEST_LATENCY: 'test-latency',
  IS_DEV_BUILD: 'is-dev-build',

  // Logs
  SING_BOX_LOG: 'sing-box-log',
  GET_RECENT_LOGS: 'get-recent-logs',
  LOGS_CLEAR: 'logs:clear',
  EXPORT_LOGS: 'export-logs',
  OPEN_LOGS_FOLDER: 'open-logs-folder',

  // Auto Updater
  GET_APP_VERSION: 'get-app-version',
  GET_RELEASE_NOTES: 'updater:get-release-notes',
  CHECK_FOR_UPDATES: 'updater:check',
  START_UPDATE_DOWNLOAD: 'updater:start-download',
  QUIT_AND_INSTALL_UPDATE: 'updater:quit-and-install',
  UPDATER_CHECKING: 'updater:checking',
  UPDATER_AVAILABLE: 'updater:available',
  UPDATER_NOT_AVAILABLE: 'updater:not-available',
  UPDATER_PROGRESS: 'updater:progress',
  UPDATER_DOWNLOADED: 'updater:downloaded',
  UPDATER_ERROR: 'updater:error',
  OPEN_UPDATE_MODAL: 'open-update-modal',

  // Speedtest Engine
  RUN_SPEEDTEST: 'speedtest:run',
  CANCEL_SPEEDTEST: 'speedtest:cancel',
  SPEEDTEST_PROGRESS: 'speedtest:progress',

  // Window
  WINDOW_MINIMIZE: 'window-minimize',
  WINDOW_TOGGLE_MAXIMIZE: 'window-toggle-maximize',
  WINDOW_IS_MAXIMIZED: 'window-is-maximized',
  WINDOW_MAXIMIZED_CHANGED: 'window-maximized-changed',
  WINDOW_GET_MATERIAL: 'window-get-material',
  WINDOW_CLOSE: 'window-close'
} as const

export type IpcChannel = typeof IPC_CHANNELS[keyof typeof IPC_CHANNELS]
