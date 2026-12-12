import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

const handlers: Record<string, Function> = {}

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'exilium-ipc-test-'))
const tempFilePath = path.join(tempDir, 'test_profile.json')
const tempInvalidPath = path.join(tempDir, 'invalid_profile.json')
const tempExportedLogsPath = path.join(tempDir, 'exported_logs.log')

let dialogOpenResult: { canceled: boolean; filePaths: string[] } = { canceled: false, filePaths: [tempFilePath] }
let dialogSaveResult: { canceled: boolean; filePath: string } = { canceled: false, filePath: tempExportedLogsPath }

vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: Function) => {
      handlers[channel] = handler
    }),
    on: vi.fn()
  },
  dialog: {
    showOpenDialog: vi.fn(async () => dialogOpenResult),
    showSaveDialog: vi.fn(async () => dialogSaveResult)
  },
  app: {
    getPath: vi.fn(() => tempDir),
    getAppPath: vi.fn(() => tempDir),
    getVersion: vi.fn(() => '1.6.5'),
    setLoginItemSettings: vi.fn(),
    quit: vi.fn()
  },
  shell: {
    openPath: vi.fn(async () => '')
  }
}))

vi.mock('../../electron/utils/exec', () => ({
  execFileAsync: vi.fn(async () => ({ stdout: '', stderr: '' })),
  execFileSyncSafe: vi.fn(() => ''),
  runPowerShell: vi.fn(async () => '[]'),
  encodePowerShellCommand: vi.fn((s: string) => Buffer.from(s, 'utf16le').toString('base64')),
  setRegistryDword: vi.fn(async () => true),
  isValidWindowsTimezoneId: vi.fn(() => true)
}))

import { registerProfilesIpc } from '../../electron/ipc/profiles.ipc'
import { registerLogsIpc } from '../../electron/ipc/logs.ipc'
import { IPC_CHANNELS } from '../../shared/ipc-channels'

describe('Profiles & Logs IPC Deep Branch Coverage (Isolated in tmpdir)', () => {
  const broadcastMock = vi.fn()
  const mockWin = {
    isDestroyed: vi.fn(() => false),
    webContents: { send: vi.fn() }
  }

  beforeEach(() => {
    vi.clearAllMocks()
    fs.writeFileSync(
      tempFilePath,
      JSON.stringify({
        log: { level: 'info' },
        outbounds: [{ type: 'vless', tag: 'proxy-out' }]
      })
    )
    fs.writeFileSync(tempInvalidPath, 'not a valid json')

    const deps = {
      getMainWindow: () => mockWin as any,
      broadcast: broadcastMock,
      onTrayRefresh: vi.fn()
    }
    registerProfilesIpc(deps)
    registerLogsIpc(deps)
  })

  afterAll(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true })
    } catch {}
  })

  it('should handle import-profile dialog file selection and import successfully', async () => {
    dialogOpenResult = { canceled: false, filePaths: [tempFilePath] }
    const res = await handlers[IPC_CHANNELS.IMPORT_PROFILE]({}, 'home')
    expect(res.success).toBe(true)
    expect(res.profile).toBeDefined()

    // Rename imported profile via RENAME_PROFILE IPC
    const renameRes = await handlers[IPC_CHANNELS.RENAME_PROFILE]({}, res.profile.id, 'My Custom Home')
    expect(renameRes.success).toBe(true)
    expect(renameRes.profile?.name).toBe('My Custom Home')

    // Cleanup
    await handlers[IPC_CHANNELS.DELETE_PROFILE]({}, res.profile.id)
  })

  it('should handle import-profile when user cancels dialog', async () => {
    dialogOpenResult = { canceled: true, filePaths: [] }
    const res = await handlers[IPC_CHANNELS.IMPORT_PROFILE]({}, 'home')
    expect(res).toEqual({ success: false, canceled: true, error: 'Импорт отменен' })
  })

  it('should handle import-profile with unreadable/missing file without throwing', async () => {
    dialogOpenResult = { canceled: false, filePaths: [path.join(tempDir, 'does_not_exist.json')] }
    const res = await handlers[IPC_CHANNELS.IMPORT_PROFILE]({}, 'home')
    expect(res.success).toBe(false)
    expect(res.error).toContain('Ошибка чтения файла')
  })

  it('should handle import-profile with invalid JSON content', async () => {
    dialogOpenResult = { canceled: false, filePaths: [tempInvalidPath] }
    const res = await handlers[IPC_CHANNELS.IMPORT_PROFILE]({}, 'home')
    expect(res.success).toBe(false)
  })

  it('should handle import-vless-link IPC successfully', async () => {
    const validLink = 'vless://uuid-1234@89.124.94.246:443?type=tcp&security=reality&pbk=test#Deep-IPC-Test'
    const res = await handlers[IPC_CHANNELS.IMPORT_VLESS_LINK]({}, validLink, 'home')
    expect(res.success).toBe(true)
    expect(res.profile).toBeDefined()
    await handlers[IPC_CHANNELS.DELETE_PROFILE]({}, res.profile.id)
  })

  it('should handle export-logs when file path selected', async () => {
    dialogSaveResult = { canceled: false, filePath: tempExportedLogsPath }
    const res = await handlers[IPC_CHANNELS.EXPORT_LOGS]()
    expect(res.success).toBe(true)
    expect(fs.existsSync(tempExportedLogsPath)).toBe(true)
  })

  it('should handle export-logs when user cancels save dialog', async () => {
    dialogSaveResult = { canceled: true, filePath: '' }
    const res = await handlers[IPC_CHANNELS.EXPORT_LOGS]()
    expect(res).toEqual({ success: false, error: 'Отменено пользователем' })
  })
})
