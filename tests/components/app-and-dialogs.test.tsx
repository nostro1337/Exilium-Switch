import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react'
import { App } from '../../src/App'
import { DEFAULT_SETTINGS, type AuditDiagnosisResult, type LogEntry } from '../../shared/types'

const auditResult: AuditDiagnosisResult = {
  hostname: 'WORKSTATION-01',
  currentUser: 'Nostro',
  isAdministrator: true,
  domainJoined: true,
  domainName: 'aviabasa.local',
  domainControllers: [{ name: 'DC01', ip: '192.168.12.1' }],
  dnsServers: ['192.168.12.1'],
  dnsSuffixes: ['aviabasa.local'],
  defaultGateway: '192.168.12.254',
  ipAddress: '192.168.12.50',
  vpsReachable: true,
  vpsLatencyMs: 42,
  recommendedMode: 'office',
  recommendationReason: 'Обнаружен корпоративный домен aviabasa.local',
  checks: [
    { id: 'admin-rights', title: 'Права администратора', status: 'ok', detail: 'Запущено от имени администратора' },
    { id: 'system-proxy', title: 'Системный прокси Windows', status: 'warn', detail: 'Включён прокси', fixId: 'reset-proxy', fixLabel: 'Сбросить' }
  ],
  readyCount: 1,
  totalCount: 2,
  fixableCount: 1
}

describe('App Shell, Navigation, UpdateDialog & DiagnosisDialog', () => {
  let logCallback: ((entry: LogEntry) => void) | null = null
  let openUpdateCallback: (() => void) | null = null

  const createMockApi = () => ({
    isDevBuild: vi.fn().mockResolvedValue(true),
    isWindowMaximized: vi.fn().mockResolvedValue(false),
    getWindowMaterial: vi.fn().mockResolvedValue('mica'),
    onWindowMaximizedChange: vi.fn().mockReturnValue(() => {}),
    minimizeWindow: vi.fn(),
    toggleMaximizeWindow: vi.fn(),
    closeWindow: vi.fn(),
    getStatus: vi.fn().mockResolvedValue({
      isRunning: false,
      currentZone: 'Tomsk Standard Time',
      lfsvcStatus: 'Stopped',
      uptimeSeconds: 0,
      activeProfileName: 'NL Main',
      appMode: 'home'
    }),
    onStatusChange: vi.fn().mockReturnValue(() => {}),
    toggleVpn: vi.fn().mockResolvedValue({ success: true, isRunning: true }),
    setAppMode: vi.fn().mockResolvedValue({ success: true, mode: 'office' }),
    getSettings: vi.fn().mockResolvedValue(DEFAULT_SETTINGS),
    saveSettings: vi.fn().mockResolvedValue(DEFAULT_SETTINGS),
    onSettingsChange: vi.fn().mockReturnValue(() => {}),
    getProfiles: vi.fn().mockResolvedValue([]),
    selectProfile: vi.fn().mockResolvedValue({ success: true }),
    getRecentLogs: vi.fn().mockResolvedValue([]),
    onLog: vi.fn().mockImplementation((cb: (entry: LogEntry) => void) => {
      logCallback = cb
      return () => {
        logCallback = null
      }
    }),
    clearLogs: vi.fn().mockResolvedValue({ success: true }),
    runSpeedtest: vi.fn().mockResolvedValue({
      pingMs: 28,
      downloadMbps: 220,
      uploadMbps: 95,
      timestamp: new Date().toISOString()
    }),
    cancelSpeedtest: vi.fn().mockResolvedValue({ success: true }),
    onSpeedtestProgress: vi.fn().mockReturnValue(() => {}),
    getAppVersion: vi.fn().mockResolvedValue('2.0.0'),
    getReleaseNotes: vi.fn().mockResolvedValue({
      success: true,
      releases: [
        {
          version: '2.0.0',
          name: 'Exilium Switch 2.0.0',
          date: '2026-12-12',
          body: '- Обновлён интерфейс\n- Добавлена проверка сервисов',
          url: 'https://github.com/nostro1337/Exilium-Switch/releases/tag/v2.0.0'
        }
      ]
    }),
    checkForUpdates: vi.fn().mockResolvedValue({ success: true, updateAvailable: false, error: 'Dev mode' }),
    startUpdateDownload: vi.fn().mockResolvedValue({ success: true }),
    quitAndInstallUpdate: vi.fn().mockResolvedValue(undefined),
    onUpdateChecking: vi.fn().mockReturnValue(() => {}),
    onUpdateAvailable: vi.fn().mockReturnValue(() => {}),
    onUpdateNotAvailable: vi.fn().mockReturnValue(() => {}),
    onUpdateProgress: vi.fn().mockReturnValue(() => {}),
    onUpdateDownloaded: vi.fn().mockReturnValue(() => {}),
    onUpdateError: vi.fn().mockReturnValue(() => {}),
    onOpenUpdateModal: vi.fn().mockImplementation((cb: () => void) => {
      openUpdateCallback = cb
      return () => {
        openUpdateCallback = null
      }
    }),
    onOpenDiagnosisModal: vi.fn().mockReturnValue(() => {}),
    onProfilesChange: vi.fn().mockReturnValue(() => {}),
    checkServicesHealth: vi.fn().mockResolvedValue(null),
    runSystemAutoFix: vi.fn().mockResolvedValue({ success: true, results: [], audit: auditResult }),
    runSystemAudit: vi.fn().mockResolvedValue(auditResult)
  })

  let mockApi: ReturnType<typeof createMockApi>

  beforeEach(() => {
    logCallback = null
    openUpdateCallback = null
    mockApi = createMockApi()
    ;(window as unknown as { electronAPI: unknown }).electronAPI = mockApi
  })

  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('applies mica material, shows DEV badge, switches tabs via dock and Ctrl+1..4 shortcuts', async () => {
    const { container } = render(<App />)

    await waitFor(() => {
      expect(container.querySelector('[data-material="mica"]')).toBeTruthy()
      expect(screen.getByText('DEV')).toBeTruthy()
      expect(screen.getByTestId('winter-snowfall')).toBeTruthy()
      expect(screen.getByTestId('winter-snow-cap')).toBeTruthy()
    })

    // Ctrl+4 -> Settings
    fireEvent.keyDown(window, { key: '4', ctrlKey: true })
    await waitFor(() => expect(screen.getByText('Система и запуск Windows')).toBeTruthy())

    // Emit an error log while away from Logs tab -> rose gem badge appears on Logs tab
    act(() => {
      logCallback?.({ id: 99, time: '12:00:00', text: 'Test fatal error', type: 'error' })
    })
    await waitFor(() => {
      expect(screen.getByLabelText('Новых ошибок: 1')).toBeTruthy()
    })

    // Click Logs tab -> opens Logs and clears unread badge
    fireEvent.click(screen.getByRole('tab', { name: 'Логи' }))
    await waitFor(() => {
      expect(screen.getByText('Test fatal error')).toBeTruthy()
      expect(screen.queryByLabelText('Новых ошибок: 1')).toBeNull()
    })
  })

  it('opens UpdateDialog cleanly in Dev mode without hanging spinner and displays dynamic GitHub releases', async () => {
    render(<App />)

    fireEvent.click(screen.getByRole('button', { name: 'Центр обновлений' }))
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Центр обновлений' })).toBeTruthy()
      expect(screen.getByText('v2.0.0')).toBeTruthy()
      expect(screen.getByText('Текущая')).toBeTruthy()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Проверить' }))
    await waitFor(() => {
      expect(screen.getByText('Режим разработки (DEV)')).toBeTruthy()
    })

    // Escape closes dialog
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Центр обновлений' })).toBeNull()
    })

    // IPC trigger opens UpdateDialog
    act(() => {
      openUpdateCallback?.()
    })
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Центр обновлений' })).toBeTruthy()
    })
  })

  it('opens DiagnosisDialog, shows device readiness checks + auto-fix, and applies recommended Office mode', async () => {
    render(<App />)

    fireEvent.click(screen.getByRole('button', { name: 'Диагностика устройства' }))
    await waitFor(() => {
      expect(screen.getByTestId('diagnosis-readiness').textContent).toBe('Готово: 1 из 2')
      expect(screen.getByText('Системный прокси Windows')).toBeTruthy()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Сбросить' }))
    await waitFor(() => {
      expect(mockApi.runSystemAutoFix).toHaveBeenCalledWith('reset-proxy')
    })

    fireEvent.click(screen.getByRole('button', { name: 'Переключить в «Офис»' }))
    await waitFor(() => {
      expect(mockApi.setAppMode).toHaveBeenCalledWith('office')
    })
  })

  it('asks for reconnect confirmation in DiagnosisDialog when switching mode while VPN is active', async () => {
    mockApi.getStatus.mockResolvedValue({
      isRunning: true,
      currentZone: 'W. Europe Standard Time',
      lfsvcStatus: 'Stopped',
      uptimeSeconds: 120,
      activeProfileName: 'NL Main',
      appMode: 'home'
    })
    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Отключить VPN' })).toBeTruthy()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Диагностика устройства' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Переключить в «Офис»' })).toBeTruthy()
    })

    // First click while VPN active asks for confirmation instead of immediately calling setAppMode
    fireEvent.click(screen.getByRole('button', { name: 'Переключить в «Офис»' }))
    expect(mockApi.setAppMode).not.toHaveBeenCalled()
    expect(screen.getByText(/Переподключиться\?/)).toBeTruthy()

    // Confirming calls setAppMode('office')
    fireEvent.click(screen.getByRole('button', { name: 'Переподключить' }))
    await waitFor(() => {
      expect(mockApi.setAppMode).toHaveBeenCalledWith('office')
    })
  })

  it('switches from Home to Office when VPN is OFF without showing Home profiles under Office or "Переключение..." (v2.0.1 e2e regression)', async () => {
    let activeMode: 'home' | 'office' = 'home'
    let statusCb: ((s: Record<string, unknown>) => void) | null = null
    let profilesCb: (() => void) | null = null

    const homeList = [
      { id: 'h1', name: '💻 ПК • Основной (Тотальная маскировка)', filename: 'h1.json', path: '/h1', createdAt: 4, isActive: true, mode: 'home' },
      { id: 'h2', name: '🇺🇸 ПК • США (Домашний ISP)', filename: 'h2.json', path: '/h2', createdAt: 3, isActive: false, mode: 'home' }
    ]
    const officeList = [
      { id: 'o1', name: '🏢 ПК • Работа (Пробитие DPI)', filename: 'o1.json', path: '/o1', createdAt: 5, isActive: true, mode: 'office' }
    ]

    mockApi.getStatus.mockImplementation(async () => ({
      isRunning: false,
      currentZone: 'Tomsk Standard Time',
      lfsvcStatus: 'Stopped',
      uptimeSeconds: 0,
      activeProfileId: activeMode === 'office' ? 'o1' : 'h1',
      activeProfileName: activeMode === 'office' ? officeList[0].name : homeList[0].name,
      appMode: activeMode
    }))
    mockApi.onStatusChange.mockImplementation((cb: (s: Record<string, unknown>) => void) => {
      statusCb = cb
      return () => { statusCb = null }
    })
    mockApi.onProfilesChange.mockImplementation((cb: () => void) => {
      profilesCb = cb
      return () => { profilesCb = null }
    })
    mockApi.getProfiles.mockImplementation(async (mode?: string) => (mode === 'office' ? officeList : homeList))
    mockApi.setAppMode.mockImplementation(async (mode: 'home' | 'office') => {
      activeMode = mode
      statusCb?.({
        isRunning: false,
        currentZone: 'Tomsk Standard Time',
        lfsvcStatus: 'Stopped',
        uptimeSeconds: 0,
        activeProfileId: 'o1',
        activeProfileName: officeList[0].name,
        appMode: 'office'
      })
      profilesCb?.()
      return { success: true, mode }
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByText('Основной')).toBeTruthy()
    })

    // Click "Офис" while VPN is OFF
    fireEvent.click(screen.getByRole('tab', { name: 'Офис' }))

    // Orb MUST remain "Отключён", NEVER "Переключение..."
    expect(screen.getByTestId('orb-status-label').textContent).toBe('Отключён')
    expect(screen.queryByTestId('orb-busy-spinner')).toBeNull()

    await waitFor(() => {
      expect(screen.getByText('Работа')).toBeTruthy()
    })

    // Open Quick Profile dropdown — MUST show ONLY Office profile ("Работа"), NEVER Home profiles
    fireEvent.click(screen.getByRole('button', { name: 'Быстрый выбор профиля' }))
    await waitFor(() => {
      expect(screen.getByRole('option', { name: /Работа/i })).toBeTruthy()
    })
    expect(screen.queryByRole('option', { name: /Основной/i })).toBeNull()
    expect(screen.queryByRole('option', { name: /США/i })).toBeNull()
  })
})
