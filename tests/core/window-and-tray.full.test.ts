import { describe, it, expect, beforeEach, vi } from 'vitest'

const eventListeners: Record<string, Function> = {}
let mockWindowInstance: any
let lastWindowOptions: any
let mockTrayInstance: any

vi.mock('electron', () => {
  class MockBrowserWindow {
    public isDestroyed = vi.fn(() => false)
    public isMinimized = vi.fn(() => true)
    public isMaximized = vi.fn(() => false)
    public isVisible = vi.fn(() => false)
    public show = vi.fn()
    public focus = vi.fn()
    public restore = vi.fn()
    public minimize = vi.fn()
    public maximize = vi.fn()
    public unmaximize = vi.fn()
    public hide = vi.fn()
    public close = vi.fn()
    public destroy = vi.fn()
    public loadURL = vi.fn(async () => {})
    public loadFile = vi.fn(async () => {})
    public once = vi.fn((event: string, cb: Function) => {
      eventListeners[`once:${event}`] = cb
    })
    public on = vi.fn((event: string, cb: Function) => {
      eventListeners[`on:${event}`] = cb
    })
    public webContents = {
      openDevTools: vi.fn(),
      send: vi.fn()
    }
    constructor(opts?: any) {
      lastWindowOptions = opts
      mockWindowInstance = this
    }
  }

  class MockTray {
    public setToolTip = vi.fn()
    public setContextMenu = vi.fn()
    public setImage = vi.fn()
    public destroy = vi.fn()
    public on = vi.fn((event: string, cb: Function) => {
      eventListeners[`tray:${event}`] = cb
    })
    constructor() {
      mockTrayInstance = this
    }
  }

  return {
    BrowserWindow: MockBrowserWindow,
    Tray: MockTray,
    Menu: {
      buildFromTemplate: vi.fn((template) => template)
    },
    nativeImage: {
      createEmpty: vi.fn(() => ({
        addRepresentation: vi.fn(),
        isEmpty: vi.fn(() => false)
      })),
      createFromPath: vi.fn(() => ({
        isEmpty: vi.fn(() => false),
        resize: vi.fn(() => ({
          toPNG: vi.fn(() => Buffer.from('png')),
          isEmpty: vi.fn(() => false)
        }))
      }))
    },
    app: {
      getPath: vi.fn(() => 'C:\\MockAppData'),
      getAppPath: vi.fn(() => 'C:\\MockAppPath'),
      getVersion: vi.fn(() => '2.0.0'),
      quit: vi.fn()
    }
  }
})

import { Menu } from 'electron'
import { WindowManager } from '../../electron/core/window-manager'
import { TrayManager } from '../../electron/core/tray-manager'
import { SingBoxService } from '../../electron/services/singbox.service'
import { NetworkService } from '../../electron/services/network.service'

describe('WindowManager & TrayManager Full Lifecycle', () => {
  let windowManager: WindowManager
  let trayManager: TrayManager

  beforeEach(() => {
    windowManager = WindowManager.getInstance()
    trayManager = TrayManager.getInstance()
  })

  it('should create BrowserWindow with sandbox: true, show: false, and defer showAndFocus until ready-to-show', () => {
    const win = windowManager.createWindow()
    expect(win).toBeDefined()
    expect(windowManager.getWindow()).toBe(win)
    expect(lastWindowOptions.show).toBe(false)
    expect(lastWindowOptions.webPreferences.sandbox).toBe(true)
    expect(lastWindowOptions.webPreferences.contextIsolation).toBe(true)
    expect(lastWindowOptions.webPreferences.nodeIntegration).toBe(false)

    // Calling showAndFocus before ready-to-show must NOT flash window synchronously
    windowManager.showAndFocus()
    expect(win.show).not.toHaveBeenCalled()

    // Trigger ready-to-show -> now window shows & focuses
    if (eventListeners['once:ready-to-show']) {
      eventListeners['once:ready-to-show']()
    }
    expect(win.show).toHaveBeenCalled()
    expect(win.focus).toHaveBeenCalled()

    // Trigger showAndFocus after ready-to-show
    windowManager.showAndFocus()
    expect(win.restore).toHaveBeenCalled()

    // Trigger maximize and unmaximize
    if (eventListeners['on:maximize']) {
      eventListeners['on:maximize']()
    }
    if (eventListeners['on:unmaximize']) {
      eventListeners['on:unmaximize']()
    }

    // Trigger close when app is quitting
    windowManager.setQuitting(true)
    const mockEvent = { defaultPrevented: false, preventDefault: vi.fn() }
    if (eventListeners['on:close']) {
      eventListeners['on:close'](mockEvent)
    }

    // Trigger window closed
    if (eventListeners['on:closed']) {
      eventListeners['on:closed']()
    }
    expect(windowManager.getWindow()).toBeNull()
  })

  it('should create Tray and update context menu on VPN state change', async () => {
    vi.spyOn(SingBoxService.getInstance(), 'toggle').mockResolvedValue({ success: true, isRunning: false })
    vi.spyOn(NetworkService.getInstance(), 'flushDns').mockResolvedValue()

    trayManager.createTray()
    expect(trayManager).toBeDefined()

    const prevDev = process.env.EXILIUM_DEV_BUILD
    process.env.EXILIUM_DEV_BUILD = 'true'
    trayManager.updateTrayMenu(true)
    expect(mockTrayInstance.setToolTip).toHaveBeenCalledWith(expect.stringContaining('[DEV BUILD]'))
    trayManager.updateTrayMenu(false)
    process.env.EXILIUM_DEV_BUILD = prevDev

    // Execute context menu & submenu click handlers for comprehensive coverage
    const buildFromTemplateMock = vi.mocked(Menu.buildFromTemplate)
    const lastCall = buildFromTemplateMock.mock.calls[buildFromTemplateMock.mock.calls.length - 1]
    if (lastCall && Array.isArray(lastCall[0])) {
      expect(JSON.stringify(lastCall[0])).not.toContain('Resident Shield')
      for (const item of lastCall[0]) {
        if (typeof (item as any).click === 'function') {
          await (item as any).click()
        }
        if (Array.isArray((item as any).submenu)) {
          for (const sub of (item as any).submenu) {
            if (typeof sub.click === 'function') {
              await sub.click()
            }
          }
        }
      }
    }

    // Trigger tray double click
    if (eventListeners['tray:double-click']) {
      eventListeners['tray:double-click']()
    }

    // Trigger tray single click
    if (eventListeners['tray:click']) {
      eventListeners['tray:click']()
    }
  })
})
