import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    getVersion: vi.fn(() => '1.6.2'),
    isPackaged: false
  },
  BrowserWindow: vi.fn(),
  Notification: {
    isSupported: vi.fn(() => false)
  }
}))

vi.mock('electron-updater', () => {
  const listeners: Record<string, Function> = {}
  return {
    autoUpdater: {
      autoDownload: false,
      autoInstallOnAppQuit: false,
      setFeedURL: vi.fn(),
      on: vi.fn((event: string, cb: Function) => {
        listeners[event] = cb
      }),
      checkForUpdates: vi.fn(async () => ({ updateInfo: { version: '1.6.2' } })),
      downloadUpdate: vi.fn(async () => {}),
      quitAndInstall: vi.fn()
    }
  }
})

import { UpdaterService } from '../../electron/services/updater.service'

describe('UpdaterService GitHub Releases Manager', () => {
  let updaterService: UpdaterService

  beforeEach(() => {
    updaterService = UpdaterService.getInstance()
  })

  it('should initialize with window resolver', () => {
    const dummyWindowResolver = vi.fn(() => null)
    expect(() => updaterService.init(dummyWindowResolver)).not.toThrow()
  })

  it('should return dev mode response or status on manual check in dev environment', async () => {
    const res = await updaterService.checkForUpdates()
    expect(res).toBeDefined()
    expect(typeof res.success).toBe('boolean')
  })

  it('should handle downloadUpdate call safely', async () => {
    const res = await updaterService.downloadUpdate()
    expect(res).toBeDefined()
    expect(typeof res.success).toBe('boolean')
  })

  it('should format friendly error message for network and timeout errors', () => {
    const timeoutMsg = updaterService.formatFriendlyError('net::ERR_CONNECTION_TIMED_OUT')
    expect(timeoutMsg).toContain('VPN')
    expect(timeoutMsg).not.toContain('Resident Shield')

    const notFoundMsg = updaterService.formatFriendlyError(
      'HttpError: 404 "method: GET url: https://github.com/nostro1337/Exilium-Switch/releases.atom"\nHeaders: {"set-cookie":["_gh_sess=secret"]}'
    )
    expect(notFoundMsg).toContain('HTTP 404')
    expect(notFoundMsg).not.toContain('set-cookie')

    const httpWithHeadersMsg = updaterService.formatFriendlyError(
      'HttpError: 500 Internal Server Error\nHeaders: {"set-cookie":["_gh_sess=secret"]}'
    )
    expect(httpWithHeadersMsg).toBe('HttpError: 500 Internal Server Error')
    expect(httpWithHeadersMsg).not.toContain('set-cookie')

    const normalMsg = updaterService.formatFriendlyError('Some other error')
    expect(normalMsg).toBe('Some other error')
  })
})
