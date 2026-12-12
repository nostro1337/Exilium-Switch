import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const handlers = new Map<string, (...args: unknown[]) => unknown>()

vi.mock('electron', () => ({
  app: {
    getVersion: () => '1.6.5',
    getPath: () => os.tmpdir(),
    isPackaged: false,
    quit: vi.fn()
  },
  dialog: {
    showOpenDialog: vi.fn()
  },
  ipcMain: {
    handle: (ch: string, fn: (...args: unknown[]) => unknown) => handlers.set(ch, fn),
    on: (ch: string, fn: (...args: unknown[]) => unknown) => handlers.set(ch, fn)
  },
  BrowserWindow: vi.fn(),
  nativeTheme: { themeSource: 'dark' },
  Notification: vi.fn()
}))

vi.mock('../../electron/utils/exec', () => ({
  execFileAsync: vi.fn()
}))

import { dialog } from 'electron'
import { execFileAsync } from '../../electron/utils/exec'
import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { registerSettingsIpc } from '../../electron/ipc/settings.ipc'
import { registerWindowIpc } from '../../electron/ipc/window.ipc'
import { registerUpdaterIpc } from '../../electron/ipc/updater.ipc'
import { UpdaterService } from '../../electron/services/updater.service'
import { isWindows11Build } from '../../electron/core/window-manager'
import { ProfileService } from '../../electron/services/profile.service'
import { getProfilesDir } from '../../electron/utils/paths'

describe('Phase 2 Micro-IPC & Metadata Additions', () => {
  beforeEach(() => {
    handlers.clear()
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('registers WINDOW_GET_MATERIAL and returns injected material', async () => {
    registerWindowIpc({
      getMainWindow: () => null,
      broadcast: vi.fn(),
      getWindowMaterial: () => 'mica'
    })
    const handler = handlers.get(IPC_CHANNELS.WINDOW_GET_MATERIAL)
    expect(handler).toBeDefined()
    expect(await handler!()).toBe('mica')
  })

  it('detects Windows 11 build number accurately via isWindows11Build', () => {
    const spy = vi.spyOn(os, 'release').mockReturnValue('10.0.22631')
    expect(isWindows11Build()).toBe(process.platform === 'win32')
    spy.mockReturnValue('10.0.19045')
    expect(isWindows11Build()).toBe(false)
  })

  it('handles PICK_ZAPRET_SCRIPT for both file selection and cancel', async () => {
    const broadcast = vi.fn()
    registerSettingsIpc({ getMainWindow: () => null, broadcast })
    const handler = handlers.get(IPC_CHANNELS.PICK_ZAPRET_SCRIPT)!

    vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({
      canceled: true,
      filePaths: []
    })
    const canceledRes = await handler()
    expect(canceledRes).toEqual({ success: false, canceled: true })

    vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({
      canceled: false,
      filePaths: ['C:\\zapret\\general (ALT11).bat']
    })
    const okRes = await handler()
    expect(okRes).toEqual({ success: true, path: 'C:\\zapret\\general (ALT11).bat' })
    expect(broadcast).toHaveBeenCalledWith(
      IPC_CHANNELS.SETTINGS_UPDATED,
      expect.objectContaining({ zapretScriptPath: 'C:\\zapret\\general (ALT11).bat' })
    )
  })

  it('handles DETECT_SYSTEM_TIMEZONE success and failure', async () => {
    registerSettingsIpc({ getMainWindow: () => null, broadcast: vi.fn() })
    const handler = handlers.get(IPC_CHANNELS.DETECT_SYSTEM_TIMEZONE)!

    vi.mocked(execFileAsync).mockResolvedValueOnce({ stdout: 'Tomsk Standard Time\r\n', stderr: '' })
    expect(await handler()).toEqual({ success: true, timezone: 'Tomsk Standard Time' })

    vi.mocked(execFileAsync).mockRejectedValueOnce(new Error('tzutil failed'))
    const errRes = (await handler()) as { success: boolean; error?: string }
    expect(errRes.success).toBe(false)
    expect(errRes.error).toContain('tzutil failed')
  })

  it('fetches and parses GitHub release notes via UpdaterService and IPC', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          {
            tag_name: 'v1.6.5',
            name: 'Release 1.6.5',
            published_at: '2026-12-01T10:00:00Z',
            body: '- Fix A\n- Fix B',
            html_url: 'https://github.com/nostro1337/Exilium-Switch/releases/tag/v1.6.5',
            draft: false
          },
          { tag_name: 'v1.7.0-draft', draft: true }
        ]),
        { status: 200 }
      )
    )

    registerUpdaterIpc()
    const handler = handlers.get(IPC_CHANNELS.GET_RELEASE_NOTES)!
    const res = (await handler()) as { success: boolean; releases: Array<{ version: string; date: string }> }
    expect(res.success).toBe(true)
    expect(res.releases).toHaveLength(1)
    expect(res.releases[0].version).toBe('1.6.5')
    expect(res.releases[0].date).toBe('2026-12-01')

    fetchSpy.mockResolvedValueOnce(new Response('rate limited', { status: 403 }))
    const errRes = await UpdaterService.getInstance().fetchReleaseNotes()
    expect(errRes.success).toBe(false)
    expect(errRes.error).toContain('403')
  })

  it('extracts read-only protocol, host, and regionHint metadata in ProfileService.getProfiles', () => {
    const dir = getProfilesDir()
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, 'US_NY_VLESS_MetaTest.json')
    fs.writeFileSync(
      file,
      JSON.stringify({
        outbounds: [{ tag: 'proxy', type: 'vless', server: 'nyc.example.net', server_port: 443 }]
      }),
      'utf-8'
    )
    try {
      const profiles = ProfileService.getInstance().getProfiles('home', true)
      const found = profiles.find((p) => p.id === 'US_NY_VLESS_MetaTest')
      expect(found).toBeDefined()
      expect(found?.protocol).toBe('vless')
      expect(found?.serverHost).toBe('nyc.example.net')
      expect(found?.regionHint).toBe('US')
    } finally {
      if (fs.existsSync(file)) fs.unlinkSync(file)
    }
  })
})
