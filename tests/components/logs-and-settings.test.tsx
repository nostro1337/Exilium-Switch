import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import { LogsView } from '../../src/views/LogsView'
import { SettingsView } from '../../src/views/SettingsView'
import { ToastProvider } from '../../src/components/ui/ToastProvider'
import { DEFAULT_SETTINGS } from '../../shared/types'
import type { NormalizedLogEntry } from '../../src/hooks/useLogs'

const sampleLogs: NormalizedLogEntry[] = [
  { uid: 1, time: '10:00:01', text: 'sing-box успешно запущен', type: 'success' },
  { uid: 2, time: '10:00:02', text: 'DNS адаптер обновлён', type: 'info' },
  { uid: 3, time: '10:00:03', text: 'Ошибка подключения к узлу', type: 'error' }
]

describe('LogsView & SettingsView', () => {
  const mockApi = {
    exportLogs: vi.fn().mockResolvedValue({ success: true, savedPath: 'C:\\logs\\export.log' }),
    openLogsFolder: vi.fn().mockResolvedValue(undefined),
    detectSystemTimezone: vi.fn().mockResolvedValue({ success: true, timezone: 'Russian Standard Time' }),
    pickZapretScript: vi.fn().mockResolvedValue({ success: true, path: 'C:\\zapret\\general (ALT11).bat' })
  }

  beforeEach(() => {
    vi.clearAllMocks()
    ;(window as unknown as { electronAPI: unknown }).electronAPI = mockApi
  })

  afterEach(() => {
    cleanup()
  })

  it('LogsView filters by search & severity, copies, exports, and calls real clearLogs', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    })
    const onClearLogs = vi.fn().mockResolvedValue(undefined)

    render(
      <ToastProvider>
        <LogsView logs={sampleLogs} onClearLogs={onClearLogs} />
      </ToastProvider>
    )

    expect(screen.getByTestId('logs-counter').textContent).toContain('Показано 3 из 3')

    // Filter errors
    fireEvent.click(screen.getByRole('tab', { name: 'Ошибки' }))
    expect(screen.getByTestId('logs-counter').textContent).toContain('Показано 1 из 3')
    expect(screen.getByText('Ошибка подключения к узлу')).toBeTruthy()

    // Copy filtered
    fireEvent.click(screen.getByRole('button', { name: 'Копировать журнал' }))
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Ошибка подключения к узлу'))
    })

    // Search
    fireEvent.click(screen.getByRole('tab', { name: 'Все' }))
    fireEvent.change(screen.getByLabelText('Поиск по журналу'), { target: { value: 'DNS' } })
    expect(screen.getByTestId('logs-counter').textContent).toContain('Показано 1 из 3')

    // Export & Clear
    fireEvent.click(screen.getByRole('button', { name: 'Экспортировать логи' }))
    await waitFor(() => expect(mockApi.exportLogs).toHaveBeenCalled())

    fireEvent.click(screen.getByRole('button', { name: 'Очистить журнал' }))
    await waitFor(() => expect(onClearLogs).toHaveBeenCalledTimes(1))
  })

  it('SettingsView auto-saves switches, detects system timezone, and picks Zapret script', async () => {
    const onUpdateSettings = vi.fn().mockResolvedValue(DEFAULT_SETTINGS)
    const onOpenUpdates = vi.fn()

    render(
      <ToastProvider>
        <SettingsView
          settings={DEFAULT_SETTINGS}
          currentVersion="1.6.5"
          hasUpdateBadge={false}
          onUpdateSettings={onUpdateSettings}
          onOpenUpdates={onOpenUpdates}
        />
      </ToastProvider>
    )

    // Toggle autostart switch
    fireEvent.click(screen.getByRole('switch', { name: 'Автозапуск с Windows' }))
    await waitFor(() => {
      expect(onUpdateSettings).toHaveBeenCalledWith({ autoStart: true })
      expect(screen.getByText('Сохранено')).toBeTruthy()
    })

    // Detect timezone
    fireEvent.click(screen.getByRole('button', { name: 'Определить' }))
    await waitFor(() => {
      expect(mockApi.detectSystemTimezone).toHaveBeenCalled()
      expect(onUpdateSettings).toHaveBeenCalledWith({ realZone: 'Russian Standard Time' })
    })

    // Pick Zapret script
    fireEvent.click(screen.getByRole('button', { name: 'Выбрать .bat' }))
    await waitFor(() => {
      expect(mockApi.pickZapretScript).toHaveBeenCalled()
      expect(screen.getByText('Скрипт Zapret выбран')).toBeTruthy()
    })

    // Toggle notifications switch
    fireEvent.click(screen.getByRole('switch', { name: 'Системные уведомления Windows' }))
    await waitFor(() => {
      expect(onUpdateSettings).toHaveBeenCalledWith({ notificationsEnabled: false })
    })

    // Toggle winter theme switch in Visual section
    fireEvent.click(screen.getByRole('switch', { name: 'Зимнее настроение' }))
    await waitFor(() => {
      expect(onUpdateSettings).toHaveBeenCalledWith({ winterTheme: false })
    })

    // Open updates
    fireEvent.click(screen.getByRole('button', { name: /Обновления/i }))
    expect(onOpenUpdates).toHaveBeenCalledTimes(1)
  })
})
