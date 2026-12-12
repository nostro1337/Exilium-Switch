import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react'
import { TitleBar } from '../../src/components/layout/TitleBar'
import { TimezoneCombobox } from '../../src/components/ui/TimezoneCombobox'
import { ToastProvider, useToast } from '../../src/components/ui/ToastProvider'
import { UpdateDialog } from '../../src/components/dialogs/UpdateDialog'
import { DiagnosisDialog } from '../../src/components/dialogs/DiagnosisDialog'
import { SettingsView } from '../../src/views/SettingsView'
import { ProfilesView } from '../../src/views/ProfilesView'
import { useUpdater } from '../../src/hooks/useUpdater'
import {
  formatTimezoneLabel,
  formatTimezoneShort,
  getExpectedZoneForProfile
} from '../../src/lib/timezones'
import { DEFAULT_SETTINGS, type UpdateInfo, type UpdateProgress } from '../../shared/types'

function ToastTester() {
  const { notify } = useToast()
  return (
    <button
      type="button"
      onClick={() => notify('Тестовый тост', { variant: 'warn', description: 'Детали' })}
    >
      Trigger Toast
    </button>
  )
}

function UpdaterHarness() {
  const u = useUpdater()
  return (
    <div>
      <span data-testid="u-state">{u.state}</span>
      <span data-testid="u-err">{u.errorMessage || ''}</span>
      <span data-testid="u-rel-err">{u.releasesError || ''}</span>
      <button type="button" onClick={() => void u.checkForUpdates()}>check</button>
      <button type="button" onClick={() => void u.startDownload()}>download</button>
      <button type="button" onClick={() => void u.quitAndInstall()}>install</button>
      <button type="button" onClick={() => void u.loadReleaseNotes()}>notes</button>
    </div>
  )
}

describe('UI Primitives, Timezones, Dialogs & Hooks Complete Coverage', () => {
  const mockApi = {
    minimizeWindow: vi.fn(),
    toggleMaximizeWindow: vi.fn(),
    closeWindow: vi.fn(),
    getAppVersion: vi.fn().mockResolvedValue('1.6.5'),
    checkForUpdates: vi.fn().mockResolvedValue({ success: true, updateAvailable: true, version: '2.0.0' }),
    startUpdateDownload: vi.fn().mockResolvedValue({ success: true }),
    quitAndInstallUpdate: vi.fn().mockResolvedValue(undefined),
    getReleaseNotes: vi.fn().mockResolvedValue({ success: false, releases: [], error: 'Offline' }),
    onUpdateChecking: vi.fn().mockReturnValue(() => {}),
    onUpdateAvailable: vi.fn().mockReturnValue(() => {}),
    onUpdateNotAvailable: vi.fn().mockReturnValue(() => {}),
    onUpdateProgress: vi.fn().mockReturnValue(() => {}),
    onUpdateDownloaded: vi.fn().mockReturnValue(() => {}),
    onUpdateError: vi.fn().mockReturnValue(() => {}),
    runSystemAudit: vi.fn(),
    getProfiles: vi.fn().mockResolvedValue([
      {
        id: 'p1',
        name: 'First',
        filename: 'p1.json',
        path: '/tmp/p1.json',
        createdAt: 2,
        isActive: true,
        mode: 'home',
        protocol: 'vless'
      },
      {
        id: 'p2',
        name: 'Second',
        filename: 'p2.json',
        path: '/tmp/p2.json',
        createdAt: 1,
        isActive: false,
        mode: 'home',
        protocol: 'custom'
      }
    ]),
    selectProfile: vi.fn().mockResolvedValue({ success: true }),
    importProfile: vi.fn().mockResolvedValue({ success: true, profile: { id: 'p3', name: 'Imported JSON' } }),
    clearAllProfiles: vi.fn().mockResolvedValue({ success: true, count: 2 })
  }

  beforeEach(() => {
    vi.clearAllMocks()
    ;(window as unknown as { electronAPI: unknown }).electronAPI = mockApi
  })

  afterEach(() => {
    cleanup()
  })

  it('covers all timezone helper branches', () => {
    expect(formatTimezoneLabel(undefined)).toBe('Не задан')
    expect(formatTimezoneLabel('Custom/Zone')).toBe('Custom/Zone')
    expect(formatTimezoneShort(undefined)).toBe('—')
    expect(formatTimezoneShort('Custom Standard Time')).toBe('Custom')
    expect(getExpectedZoneForProfile('US_NY_Node', 'W. Europe Standard Time')).toBe('Eastern Standard Time')
    expect(getExpectedZoneForProfile('Los Angeles VPS', 'W. Europe Standard Time')).toBe('Pacific Standard Time')
    expect(getExpectedZoneForProfile('London UK', 'W. Europe Standard Time')).toBe('GMT Standard Time')
    expect(getExpectedZoneForProfile('Helsinki FI', 'W. Europe Standard Time')).toBe('FLE Standard Time')
    expect(getExpectedZoneForProfile('Tokyo JP', 'W. Europe Standard Time')).toBe('Tokyo Standard Time')
    expect(getExpectedZoneForProfile('Singapore SG', 'W. Europe Standard Time')).toBe('Singapore Standard Time')
    expect(getExpectedZoneForProfile('NL Main', 'W. Europe Standard Time')).toBe('W. Europe Standard Time')
  })

  it('handles all TitleBar window buttons, double click, and badges', () => {
    const onOpenUpdates = vi.fn()
    const onOpenDiagnosis = vi.fn()
    const { container } = render(
      <TitleBar
        isMaximized={true}
        isDev={true}
        isVpnRunning={true}
        hasUpdateBadge={true}
        onOpenUpdates={onOpenUpdates}
        onOpenDiagnosis={onOpenDiagnosis}
      />
    )

    fireEvent.doubleClick(container.querySelector('header')!)
    fireEvent.click(screen.getByRole('button', { name: 'Свернуть окно' }))
    fireEvent.click(screen.getByRole('button', { name: 'Восстановить окно' }))
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть окно' }))
    fireEvent.click(screen.getByRole('button', { name: 'Центр обновлений' }))
    fireEvent.click(screen.getByRole('button', { name: 'Диагностика устройства' }))

    expect(mockApi.minimizeWindow).toHaveBeenCalledTimes(1)
    expect(mockApi.toggleMaximizeWindow).toHaveBeenCalledTimes(2)
    expect(mockApi.closeWindow).toHaveBeenCalledTimes(1)
    expect(onOpenUpdates).toHaveBeenCalledTimes(1)
    expect(onOpenDiagnosis).toHaveBeenCalledTimes(1)
  })

  it('opens TimezoneCombobox, filters list, selects known and custom TZIDs, and handles Escape', async () => {
    const onChange = vi.fn()
    render(
      <TimezoneCombobox
        label="Часовой пояс"
        value="Tomsk Standard Time"
        onChange={onChange}
      />
    )

    const trigger = screen.getByRole('button', { name: /Томск/i })
    fireEvent.click(trigger)

    const search = screen.getByPlaceholderText(/Поиск города/i)
    fireEvent.change(search, { target: { value: 'Токио' } })
    fireEvent.click(screen.getByRole('option', { name: /Токио/i }))
    expect(onChange).toHaveBeenCalledWith('Tokyo Standard Time')

    // Reopen and use custom manual TZID
    fireEvent.click(trigger)
    fireEvent.change(screen.getByPlaceholderText(/Поиск города/i), {
      target: { value: 'Mars Standard Time' }
    })
    fireEvent.click(screen.getByRole('button', { name: /Использовать вручную/i }))
    expect(onChange).toHaveBeenCalledWith('Mars Standard Time')

    // Reopen and close with Escape
    fireEvent.click(trigger)
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByRole('listbox')).toBeNull()
    })
  })

  it('dismisses toasts manually and works safely without provider', async () => {
    // Outside provider fallback
    render(<ToastTester />)
    fireEvent.click(screen.getByRole('button', { name: 'Trigger Toast' }))
    cleanup()

    // Inside provider
    render(
      <ToastProvider>
        <ToastTester />
      </ToastProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: 'Trigger Toast' }))
    expect(screen.getByText('Тестовый тост')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Скрыть уведомление' }))
    await waitFor(() => {
      expect(screen.queryByText('Тестовый тост')).toBeNull()
    })
  })

  it('covers UpdateDialog states: available, downloading, downloaded, error, and empty', () => {
    const onStartDownload = vi.fn().mockResolvedValue(undefined)
    const onQuitAndInstall = vi.fn().mockResolvedValue(undefined)
    const baseProps = {
      isOpen: true,
      onClose: vi.fn(),
      currentVersion: '1.6.5',
      updateInfo: { version: '2.0.0' } as UpdateInfo,
      progress: { percent: 62, bytesPerSecond: 2 * 1024 * 1024, transferred: 100, total: 160 } as UpdateProgress,
      errorMessage: 'Сеть недоступна',
      releases: [],
      releasesLoading: false,
      releasesError: 'Offline',
      onCheckUpdates: vi.fn().mockResolvedValue(undefined),
      onStartDownload,
      onQuitAndInstall,
      onLoadReleaseNotes: vi.fn().mockResolvedValue(undefined)
    }

    const { rerender } = render(<UpdateDialog {...baseProps} state="available" />)
    fireEvent.click(screen.getByRole('button', { name: 'Скачать' }))
    expect(onStartDownload).toHaveBeenCalledTimes(1)

    rerender(<UpdateDialog {...baseProps} state="downloading" />)
    expect(screen.getByText(/Загрузка обновления \(62%\)/)).toBeTruthy()

    rerender(<UpdateDialog {...baseProps} state="downloaded" />)
    fireEvent.click(screen.getByRole('button', { name: 'Установить' }))
    expect(onQuitAndInstall).toHaveBeenCalledTimes(1)

    rerender(<UpdateDialog {...baseProps} state="error" />)
    expect(screen.getByText('Не удалось проверить обновления')).toBeTruthy()

    rerender(<UpdateDialog {...baseProps} state="up-to-date" />)
    expect(screen.getByText('Установлена актуальная версия')).toBeTruthy()
  })

  it('covers DiagnosisDialog error state and copy report action', async () => {
    mockApi.runSystemAudit.mockRejectedValueOnce(new Error('Audit timeout'))
    render(
      <ToastProvider>
        <DiagnosisDialog isOpen={true} currentMode="home" onClose={vi.fn()} onApplyMode={vi.fn()} />
      </ToastProvider>
    )
    await waitFor(() => expect(screen.getByText('Audit timeout')).toBeTruthy())

    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    mockApi.runSystemAudit.mockResolvedValueOnce({
      hostname: 'HOST-2',
      currentUser: 'User',
      isAdministrator: false,
      domainJoined: false,
      domainName: '',
      domainControllers: [],
      dnsServers: [],
      dnsSuffixes: [],
      defaultGateway: '192.168.1.1',
      ipAddress: '192.168.1.10',
      vpsReachable: false,
      vpsLatencyMs: 0,
      recommendedMode: 'home',
      recommendationReason: 'Домашняя сеть',
      checks: [{ id: 'admin-rights', title: 'Права администратора', status: 'ok', detail: 'Готово' }],
      readyCount: 1,
      totalCount: 1,
      fixableCount: 0
    })

    fireEvent.click(screen.getByRole('button', { name: 'Повторить диагностику' }))
    await waitFor(() => expect(screen.getByText('Домашняя сеть')).toBeTruthy())

    fireEvent.click(screen.getByRole('button', { name: 'Копировать' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining('HOST-2')))
  })

  it('covers useUpdater hook callbacks, download, install, and release notes error', async () => {
    let availableCb: ((i: UpdateInfo) => void) | null = null
    let progressCb: ((p: UpdateProgress) => void) | null = null
    let downloadedCb: ((i: UpdateInfo) => void) | null = null
    let errorCb: ((e: { message: string }) => void) | null = null

    mockApi.onUpdateAvailable.mockImplementation((cb) => { availableCb = cb; return () => {} })
    mockApi.onUpdateProgress.mockImplementation((cb) => { progressCb = cb; return () => {} })
    mockApi.onUpdateDownloaded.mockImplementation((cb) => { downloadedCb = cb; return () => {} })
    mockApi.onUpdateError.mockImplementation((cb) => { errorCb = cb; return () => {} })

    render(<UpdaterHarness />)

    fireEvent.click(screen.getByRole('button', { name: 'check' }))
    await waitFor(() => expect(screen.getByTestId('u-state').textContent).toBe('available'))

    act(() => {
      availableCb?.({ version: '2.0.0' })
      progressCb?.({ percent: 50, bytesPerSecond: 1000, transferred: 50, total: 100 })
    })
    expect(screen.getByTestId('u-state').textContent).toBe('downloading')

    act(() => {
      downloadedCb?.({ version: '2.0.0' })
    })
    expect(screen.getByTestId('u-state').textContent).toBe('downloaded')

    fireEvent.click(screen.getByRole('button', { name: 'download' }))
    fireEvent.click(screen.getByRole('button', { name: 'install' }))
    fireEvent.click(screen.getByRole('button', { name: 'notes' }))

    await waitFor(() => {
      expect(mockApi.startUpdateDownload).toHaveBeenCalled()
      expect(mockApi.quitAndInstallUpdate).toHaveBeenCalled()
      expect(screen.getByTestId('u-rel-err').textContent).toBe('Offline')
    })

    act(() => {
      errorCb?.({ message: 'Boom' })
    })
    expect(screen.getByTestId('u-state').textContent).toBe('error')
    expect(screen.getByTestId('u-err').textContent).toBe('Boom')
  })

  it('covers SettingsView Zapret reset & switches and ProfilesView JSON import, select, and Clear All', async () => {
    const onUpdateSettings = vi.fn().mockResolvedValue(DEFAULT_SETTINGS)
    render(
      <ToastProvider>
        <SettingsView
          settings={{ ...DEFAULT_SETTINGS, zapretScriptPath: 'C:\\zapret\\general.bat' }}
          currentVersion="1.6.5"
          hasUpdateBadge={true}
          onUpdateSettings={onUpdateSettings}
          onOpenUpdates={vi.fn()}
        />
      </ToastProvider>
    )

    fireEvent.click(screen.getByRole('switch', { name: 'Запускать свёрнутым в трей' }))
    fireEvent.click(screen.getByRole('switch', { name: 'Сворачивать в трей при закрытии' }))
    fireEvent.click(screen.getByRole('switch', { name: 'Автопауза Zapret при включении VPN' }))
    fireEvent.click(screen.getByRole('button', { name: 'Сбросить' }))

    await waitFor(() => {
      expect(onUpdateSettings).toHaveBeenCalledWith({ zapretScriptPath: '' })
    })

    cleanup()

    const onMutated = vi.fn().mockResolvedValue(undefined)
    render(
      <ToastProvider>
        <ProfilesView activeAppMode="home" isVpnRunning={true} onProfilesMutated={onMutated} />
      </ToastProvider>
    )

    await waitFor(() => expect(screen.getByText('Second')).toBeTruthy())

    fireEvent.click(screen.getByText('Second'))
    // VPN is active, so reconnect confirmation dialog opens first
    fireEvent.click(screen.getByRole('button', { name: 'Переподключить' }))
    await waitFor(() => expect(mockApi.selectProfile).toHaveBeenCalledWith('p2'))

    fireEvent.click(screen.getByRole('button', { name: 'Из файла' }))
    await waitFor(() => expect(mockApi.importProfile).toHaveBeenCalledWith('home'))

    fireEvent.click(screen.getByRole('button', { name: 'Очистить все профили режима' }))
    fireEvent.click(screen.getByRole('button', { name: 'Удалить все' }))
    await waitFor(() => expect(mockApi.clearAllProfiles).toHaveBeenCalledWith('home'))
  })
})
