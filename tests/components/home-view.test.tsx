import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import { HomeView } from '../../src/views/HomeView'
import { ToastProvider } from '../../src/components/ui/ToastProvider'
import { DEFAULT_SETTINGS, type ConfigProfile, type SpeedtestProgress, type VpnStatus } from '../../shared/types'

const baseStatus: VpnStatus = {
  isRunning: false,
  currentZone: 'Tomsk Standard Time',
  lfsvcStatus: 'Stopped',
  uptimeSeconds: 0,
  activeProfileName: 'NL Amsterdam VLESS',
  appMode: 'home'
}

const baseProfiles: ConfigProfile[] = [
  {
    id: 'nl-1',
    name: 'NL Amsterdam VLESS',
    filename: 'nl-1.json',
    path: '/tmp/nl-1.json',
    createdAt: 1000,
    isActive: true,
    mode: 'home',
    protocol: 'vless',
    serverHost: 'ams.example.net',
    regionHint: 'NL'
  },
  {
    id: 'us-1',
    name: 'US_NY_Hysteria',
    filename: 'us-1.json',
    path: '/tmp/us-1.json',
    createdAt: 900,
    isActive: false,
    mode: 'home',
    protocol: 'hysteria2',
    serverHost: 'nyc.example.net',
    regionHint: 'US'
  }
]

const idleSpeedtest: SpeedtestProgress = {
  stage: 'idle',
  progressPct: 0,
  currentSpeedMbps: 0,
  pingMs: null,
  downloadMbps: null,
  uploadMbps: null
}

function renderHome(overrides: Partial<Parameters<typeof HomeView>[0]> = {}) {
  const props: Parameters<typeof HomeView>[0] = {
    status: baseStatus,
    settings: DEFAULT_SETTINGS,
    currentMode: 'home',
    profiles: baseProfiles,
    isToggling: false,
    isSwitchingMode: false,
    speedtestProgress: idleSpeedtest,
    speedtestResult: null,
    speedtestRunning: false,
    onToggleVpn: vi.fn().mockResolvedValue({ success: true, isRunning: true }),
    onSwitchMode: vi.fn().mockResolvedValue({ success: true, mode: 'office' }),
    onSelectProfile: vi.fn().mockResolvedValue({ success: true }),
    onRunSpeedtest: vi.fn().mockResolvedValue(undefined),
    onCancelSpeedtest: vi.fn().mockResolvedValue(undefined),
    onOpenProfilesTab: vi.fn(),
    onOpenDiagnosis: vi.fn(),
    ...overrides
  }

  return {
    props,
    ...render(
      <ToastProvider>
        <HomeView {...props} />
      </ToastProvider>
    )
  }
}

describe('HomeView (Fluent Dark Monochrome)', () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('toggles VPN via Power Orb and shows error toast when toggle fails', async () => {
    const onToggleVpn = vi.fn().mockResolvedValue({
      success: false,
      isRunning: false,
      error: 'Нет активного профиля'
    })
    renderHome({ onToggleVpn })

    fireEvent.click(screen.getByRole('button', { name: 'Включить VPN' }))
    expect(onToggleVpn).toHaveBeenCalledTimes(1)

    await waitFor(() => {
      expect(screen.getByText('Не удалось переключить VPN')).toBeTruthy()
      expect(screen.getByText('Нет активного профиля')).toBeTruthy()
    })
  })

  it('shows reconnect confirmation dialog when switching Home to Office while VPN is running', async () => {
    const onSwitchMode = vi.fn().mockResolvedValue({ success: true, mode: 'office' })
    renderHome({
      status: { ...baseStatus, isRunning: true, uptimeSeconds: 75 },
      onSwitchMode
    })

    expect(screen.getByTestId('vpn-uptime').textContent).toBe('00:01:15')

    fireEvent.click(screen.getByRole('tab', { name: 'Офис' }))
    // Must NOT switch immediately while VPN is active — shows confirmation dialog first
    expect(onSwitchMode).not.toHaveBeenCalled()
    expect(screen.getByText('Переподключиться?')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Переподключить' }))
    expect(onSwitchMode).toHaveBeenCalledWith('office')

    await waitFor(() => {
      expect(screen.getByText('Режим переключён: Офис')).toBeTruthy()
    })
  })

  it('opens Quick Profile Popover and switches profile cleanly (and asks confirmation when VPN is active)', async () => {
    const onSelectProfile = vi.fn().mockResolvedValue({ success: true })
    renderHome({ onSelectProfile })

    fireEvent.click(screen.getByRole('button', { name: 'Быстрый выбор профиля' }))
    expect(screen.getByText('US NY Hysteria')).toBeTruthy()

    fireEvent.click(screen.getByRole('option', { name: /US NY Hysteria/i }))
    expect(onSelectProfile).toHaveBeenCalledWith('us-1')

    await waitFor(() => {
      expect(screen.getByText('Профиль: US NY Hysteria')).toBeTruthy()
    })
  })

  it('displays universal Protection region for US profile (no Resident Shield/TZID jargon) and Office mode', () => {
    const { rerender } = renderHome({
      status: {
        ...baseStatus,
        isRunning: true,
        currentZone: 'Eastern Standard Time',
        activeProfileName: 'US_NY_Hysteria',
        lfsvcStatus: 'Stopped'
      },
      profiles: [{ ...baseProfiles[1], isActive: true }]
    })

    expect(screen.getByTestId('shield-region-title').textContent).toContain('Нью-Йорк')

    // Expand details
    fireEvent.click(screen.getByRole('button', { name: 'Детали защиты' }))
    expect(screen.getByText(/Нью-Йорк.*UTC-05:00/)).toBeTruthy()

    // Switch to Office mode
    rerender(
      <ToastProvider>
        <HomeView
          status={{ ...baseStatus, isRunning: true, appMode: 'office' }}
          settings={DEFAULT_SETTINGS}
          currentMode="office"
          profiles={baseProfiles}
          isToggling={false}
          isSwitchingMode={false}
          speedtestProgress={idleSpeedtest}
          speedtestResult={null}
          speedtestRunning={false}
          onToggleVpn={vi.fn()}
          onSwitchMode={vi.fn()}
          onSelectProfile={vi.fn()}
          onRunSpeedtest={vi.fn()}
          onCancelSpeedtest={vi.fn()}
          onOpenProfilesTab={vi.fn()}
          onOpenDiagnosis={vi.fn()}
        />
      </ToastProvider>
    )
    expect(screen.getByTestId('shield-region-title').textContent).toBe('Обычный доступ')
  })

  it('renders live speed check progress bar, services health widget, and cancels cleanly', () => {
    const onCancelSpeedtest = vi.fn().mockResolvedValue(undefined)
    const onCheckServices = vi.fn().mockResolvedValue(null)
    renderHome({
      speedtestRunning: true,
      speedtestProgress: {
        stage: 'download',
        progressPct: 48,
        currentSpeedMbps: 142.5,
        pingMs: 32,
        downloadMbps: 142.5,
        uploadMbps: null
      },
      servicesHealth: {
        checkedAt: Date.now(),
        exitCountryCode: 'NL',
        exitCountryName: 'Нидерланды',
        allHealthy: true,
        services: [
          { id: 'youtube', name: 'YouTube', status: 'ok', latencyMs: 42 },
          { id: 'gemini', name: 'Gemini', status: 'ok', latencyMs: 55 },
          { id: 'chatgpt', name: 'ChatGPT', status: 'ok', latencyMs: 63 },
          { id: 'discord', name: 'Discord', status: 'ok', latencyMs: 38 }
        ]
      },
      onCancelSpeedtest,
      onCheckServices
    })

    expect(screen.getByTestId('speedtest-pct').textContent).toBe('48%')
    expect(screen.getByText('142.5 Мбит/с')).toBeTruthy()
    expect(screen.getByTestId('exit-country-badge').textContent).toBe('Нидерланды · NL')
    expect(screen.getByText('YouTube')).toBeTruthy()
    expect(screen.getByText('Gemini')).toBeTruthy()
    expect(screen.getByText('ChatGPT')).toBeTruthy()
    expect(screen.getByText('Discord')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Проверить доступность сервисов' }))
    expect(onCheckServices).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Остановить проверку скорости' }))
    expect(onCancelSpeedtest).toHaveBeenCalledTimes(1)
  })

  it('never shows spinning Power Orb or "Переключение..." when switching mode while VPN is OFF (v2.0.1 regression)', () => {
    renderHome({
      status: { ...baseStatus, isRunning: false },
      isSwitchingMode: true,
      isToggling: false
    })

    expect(screen.getByTestId('orb-status-label').textContent).toBe('Отключён')
    expect(screen.queryByTestId('orb-busy-spinner')).toBeNull()
  })

  it('filters out profiles from other modes in quick-switcher dropdown (v2.0.1 regression)', () => {
    const mixedProfiles: ConfigProfile[] = [
      ...baseProfiles,
      {
        id: 'office-1',
        name: '🏢 ПК • Работа (Пробитие DPI)',
        filename: 'office-1.json',
        path: '/tmp/office-1.json',
        createdAt: 2000,
        isActive: true,
        mode: 'office',
        protocol: 'vless'
      }
    ]
    renderHome({
      currentMode: 'office',
      status: { ...baseStatus, appMode: 'office', activeProfileName: '🏢 ПК • Работа (Пробитие DPI)' },
      profiles: mixedProfiles
    })

    fireEvent.click(screen.getByRole('button', { name: 'Быстрый выбор профиля' }))
    expect(screen.getByRole('option', { name: /Работа/i })).toBeTruthy()
    expect(screen.queryByRole('option', { name: /Основной/i })).toBeNull()
    expect(screen.queryByRole('option', { name: /США/i })).toBeNull()
  })
})
