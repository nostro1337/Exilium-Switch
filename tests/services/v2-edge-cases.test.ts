import { describe, it, expect, beforeEach, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const handlers: Record<string, Function> = {}
const mockNotifShow = vi.fn()

vi.mock('electron', () => {
  class MockNotification {
    public on = vi.fn()
    public show = mockNotifShow
    public static isSupported = vi.fn(() => true)
    constructor(_opts: unknown) {}
  }

  return {
    ipcMain: {
      handle: vi.fn((channel: string, handler: Function) => {
        handlers[channel] = handler
      }),
      on: vi.fn()
    },
    dialog: {
      showOpenDialog: vi.fn(async () => ({ canceled: true, filePaths: [] }))
    },
    Notification: MockNotification,
    app: {
      getPath: vi.fn(() => 'C:\\MockAppData'),
      getAppPath: vi.fn(() => process.cwd()),
      getVersion: vi.fn(() => '2.0.0'),
      setLoginItemSettings: vi.fn(),
      quit: vi.fn()
    },
    shell: {
      openPath: vi.fn(async () => ''),
      writeShortcutLink: vi.fn()
    }
  }
})

import { LogService } from '../../electron/services/log.service'
import { NotificationService } from '../../electron/services/notification.service'
import { SettingsService } from '../../electron/services/settings.service'
import { SingBoxService } from '../../electron/services/singbox.service'
import { ResidentShieldService } from '../../electron/services/resident-shield.service'
import { ProfileService } from '../../electron/services/profile.service'
import { registerSettingsIpc } from '../../electron/ipc/settings.ipc'
import { registerProfilesIpc } from '../../electron/ipc/profiles.ipc'
import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { ensureCachedIcons, resetIconCache } from '../../electron/utils/paths'

describe('v2.0.0 Behavioral Edge Cases (Log B2, Notifications Toggle, TZ Guard N2, Active Profile Switch, Icon Cache B3)', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    mockNotifShow.mockClear()
    LogService.getInstance().clearLogs()
  })

  it('locks LogService timestamps to real timezone offset and filters noisy sing-box lines from UI buffer', () => {
    const logService = LogService.getInstance()
    logService.setDisplayTimezone('Tomsk Standard Time') // UTC+7
    // 2026-01-01T00:00:00Z -> 07:00:00 in Tomsk
    const fixedUtcMs = Date.UTC(2026, 0, 1, 0, 0, 0)
    expect(logService.formatTimestamp(fixedUtcMs)).toBe('07:00:00')

    // Routine sing-box traffic line stays on disk only — does NOT pollute UI buffer
    logService.parseSingBoxLine('INFO [inbound/tun] connection to 142.250.74.14:443')
    expect(logService.getRecentLogs()).toHaveLength(0)

    // Critical translated error surfaces cleanly in UI buffer (and deduplicates rapid repeats)
    logService.parseSingBoxLine('FATAL [outbound] tls handshake failed: reality verify')
    logService.parseSingBoxLine('FATAL [outbound] tls handshake failed: reality verify')
    const uiLogs = logService.getRecentLogs()
    expect(uiLogs).toHaveLength(1)
    expect(uiLogs[0].text).toContain('рукопожатие')
  })

  it('respects settings.notificationsEnabled toggle in NotificationService', () => {
    const notifService = NotificationService.getInstance()
    vi.spyOn(SettingsService.getInstance(), 'loadSettings').mockReturnValue({
      notificationsEnabled: false
    } as any)

    notifService.showNotification('Muted Title', 'Muted Body')
    expect(mockNotifShow).not.toHaveBeenCalled()

    // Forced notification still displays
    notifService.showNotification('Forced Title', 'Forced Body', { force: true })
    expect(mockNotifShow).toHaveBeenCalledTimes(1)

    vi.spyOn(SettingsService.getInstance(), 'loadSettings').mockReturnValue({
      notificationsEnabled: true
    } as any)
    notifService.showNotification('Enabled Title', 'Enabled Body')
    expect(mockNotifShow).toHaveBeenCalledTimes(2)
  })

  it('blocks DETECT_SYSTEM_TIMEZONE while VPN or protection is active (N2 guard)', async () => {
    registerSettingsIpc()
    vi.spyOn(SingBoxService.getInstance(), 'isRunning').mockResolvedValueOnce(true)
    vi.spyOn(ResidentShieldService.getInstance(), 'isResidentActive').mockReturnValueOnce(false)
    vi.spyOn(SettingsService.getInstance(), 'loadSettings').mockReturnValue({
      realZone: 'Russian Standard Time'
    } as any)

    const res = await handlers[IPC_CHANNELS.DETECT_SYSTEM_TIMEZONE]()
    expect(res.success).toBe(false)
    expect(res.timezone).toBe('Russian Standard Time')
    expect(res.error).toContain('отключите VPN')
  })

  it('restarts active VPN when switching to a different profile in active mode, skips no-op same profile, and never drops VPN when selecting an inactive-mode profile', async () => {
    const broadcast = vi.fn()
    registerProfilesIpc({ broadcast, onTrayRefresh: vi.fn() })
    SettingsService.getInstance().saveSettings({ appMode: 'home' })

    const homeA = ProfileService.getInstance().importJsonContent(
      JSON.stringify({ outbounds: [{ type: 'vless', tag: 'proxy-out', server: '1.2.3.4' }] }),
      'SwitchTargetA',
      'home'
    )
    const homeB = ProfileService.getInstance().importJsonContent(
      JSON.stringify({ outbounds: [{ type: 'vless', tag: 'proxy-out', server: '5.6.7.8' }] }),
      'SwitchTargetB',
      'home'
    )
    const officeC = ProfileService.getInstance().importJsonContent(
      JSON.stringify({ outbounds: [{ type: 'vless', tag: 'proxy-out', server: '9.9.9.9' }] }),
      'OfficeTargetC',
      'office'
    )
    expect(homeA.success && homeB.success && officeC.success).toBe(true)

    // homeB is currently active in 'home' mode
    vi.spyOn(SingBoxService.getInstance(), 'isRunning').mockResolvedValue(true)
    const toggleSpy = vi.spyOn(SingBoxService.getInstance(), 'toggle')
      .mockResolvedValue({ success: true, isRunning: true })
    vi.spyOn(SingBoxService.getInstance(), 'getStatus').mockResolvedValue({
      isRunning: true,
      currentZone: 'W. Europe Standard Time',
      lfsvcStatus: 'Stopped',
      uptimeSeconds: 1,
      activeProfileId: homeA.profile!.id,
      activeProfileName: homeA.profile!.name,
      appMode: 'home'
    })

    // 1. Selecting already-active profile (homeB) must be a no-op (no tunnel drop!)
    const noopRes = await handlers[IPC_CHANNELS.SELECT_PROFILE]({}, homeB.profile!.id)
    expect(noopRes.success).toBe(true)
    expect(toggleSpy).not.toHaveBeenCalled()

    // 2. Selecting an Office profile while active mode is Home must NOT drop Home VPN!
    const crossModeRes = await handlers[IPC_CHANNELS.SELECT_PROFILE]({}, officeC.profile!.id)
    expect(crossModeRes.success).toBe(true)
    expect(toggleSpy).not.toHaveBeenCalled()
    expect(broadcast).toHaveBeenCalledWith(IPC_CHANNELS.PROFILES_UPDATED)

    // 3. Selecting a DIFFERENT Home profile (homeA) while connected in Home mode cleanly restarts VPN
    const switchRes = await handlers[IPC_CHANNELS.SELECT_PROFILE]({}, homeA.profile!.id)
    expect(switchRes.success).toBe(true)
    expect(toggleSpy).toHaveBeenNthCalledWith(1, false)
    expect(toggleSpy).toHaveBeenNthCalledWith(2, true)
    expect(broadcast).toHaveBeenCalledWith(IPC_CHANNELS.PROFILES_UPDATED)

    ProfileService.getInstance().deleteProfile(homeA.profile!.id)
    ProfileService.getInstance().deleteProfile(homeB.profile!.id)
    ProfileService.getInstance().deleteProfile(officeC.profile!.id)
  })

  it('invalidates cached icons in %APPDATA% when cached size/mtime is stale (B3)', () => {
    resetIconCache()
    const first = ensureCachedIcons(true)
    expect(fs.existsSync(first.pngPath)).toBe(true)

    // Corrupt cached icon with different size (still > 100 bytes so legacy check would have skipped it!)
    fs.writeFileSync(first.pngPath, Buffer.alloc(250, 0x41))
    resetIconCache()

    const refreshed = ensureCachedIcons(false)
    const realBuildPng = path.resolve('build', 'icon.png')
    if (fs.existsSync(realBuildPng)) {
      expect(fs.statSync(refreshed.pngPath).size).toBe(fs.statSync(realBuildPng).size)
    }
  })
})
