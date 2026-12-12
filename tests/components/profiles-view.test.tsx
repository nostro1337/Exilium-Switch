import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import { ProfilesView } from '../../src/views/ProfilesView'
import { ToastProvider } from '../../src/components/ui/ToastProvider'
import type { ConfigProfile } from '../../shared/types'

const sampleProfiles: ConfigProfile[] = [
  {
    id: 'p1',
    name: 'Основной NL',
    filename: 'p1.json',
    path: '/tmp/p1.json',
    createdAt: 1000,
    isActive: true,
    mode: 'home',
    protocol: 'vless',
    serverHost: 'nl.example.com',
    regionHint: 'NL'
  },
  {
    id: 'p2',
    name: 'Резервный HY2',
    filename: 'p2.json',
    path: '/tmp/p2.json',
    createdAt: 900,
    isActive: false,
    mode: 'home',
    protocol: 'hysteria2',
    serverHost: 'de.example.com',
    regionHint: 'DE'
  }
]

describe('ProfilesView', () => {
  const mockApi = {
    getProfiles: vi.fn(),
    selectProfile: vi.fn(),
    importProfile: vi.fn(),
    importVlessLink: vi.fn(),
    renameProfile: vi.fn(),
    deleteProfile: vi.fn(),
    clearAllProfiles: vi.fn()
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockApi.getProfiles.mockResolvedValue(sampleProfiles)
    mockApi.selectProfile.mockResolvedValue({ success: true })
    mockApi.importProfile.mockResolvedValue({ success: true, profile: sampleProfiles[0] })
    mockApi.importVlessLink.mockResolvedValue({ success: true, profile: sampleProfiles[1] })
    mockApi.renameProfile.mockResolvedValue({ success: true, profile: { ...sampleProfiles[0], name: 'Новый NL' } })
    mockApi.deleteProfile.mockResolvedValue({ success: true })
    mockApi.clearAllProfiles.mockResolvedValue({ success: true, count: 2 })
    ;(window as unknown as { electronAPI: unknown }).electronAPI = mockApi
  })

  afterEach(() => {
    cleanup()
  })

  it('imports hysteria2:// link from clipboard in 1 click', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        readText: vi.fn().mockResolvedValue('hysteria2://pass@de.example.com:443#MyHY2')
      }
    })
    const onProfilesMutated = vi.fn().mockResolvedValue(undefined)

    render(
      <ToastProvider>
        <ProfilesView activeAppMode="home" isVpnRunning={false} onProfilesMutated={onProfilesMutated} />
      </ToastProvider>
    )

    await waitFor(() => expect(screen.getByText('Основной NL')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Из буфера' }))

    await waitFor(() => {
      expect(mockApi.importVlessLink).toHaveBeenCalledWith(
        'hysteria2://pass@de.example.com:443#MyHY2',
        'home'
      )
      expect(onProfilesMutated).toHaveBeenCalled()
    })
  })

  it('warns on unsupported URI when pasting manually', async () => {
    render(
      <ToastProvider>
        <ProfilesView activeAppMode="home" isVpnRunning={false} onProfilesMutated={vi.fn()} />
      </ToastProvider>
    )

    await waitFor(() => expect(screen.getByText('Основной NL')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Вставить ссылку' }))

    const input = screen.getByLabelText('Ссылка профиля')
    fireEvent.change(input, { target: { value: 'http://not-a-vpn-link' } })
    fireEvent.click(screen.getByRole('button', { name: 'Добавить' }))

    await waitFor(() => {
      expect(screen.getByText('Неподдерживаемая ссылка')).toBeTruthy()
      expect(mockApi.importVlessLink).not.toHaveBeenCalled()
    })
  })

  it('supports inline rename and deleting an active profile with inline confirmation', async () => {
    const onProfilesMutated = vi.fn().mockResolvedValue(undefined)
    render(
      <ToastProvider>
        <ProfilesView activeAppMode="home" isVpnRunning={false} onProfilesMutated={onProfilesMutated} />
      </ToastProvider>
    )

    await waitFor(() => expect(screen.getByText('Основной NL')).toBeTruthy())

    // Rename
    fireEvent.click(screen.getByRole('button', { name: 'Переименовать Основной NL' }))
    const renameInput = screen.getByLabelText('Новое имя профиля')
    fireEvent.change(renameInput, { target: { value: 'Новый NL' } })
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить имя' }))

    await waitFor(() => {
      expect(mockApi.renameProfile).toHaveBeenCalledWith('p1', 'Новый NL')
    })

    // Delete active profile
    fireEvent.click(screen.getByRole('button', { name: 'Удалить Основной NL' }))
    fireEvent.click(screen.getByRole('button', { name: 'Удалить' }))

    await waitFor(() => {
      expect(mockApi.deleteProfile).toHaveBeenCalledWith('p1')
      expect(onProfilesMutated).toHaveBeenCalled()
    })
  })

  it('renders empty state when no profiles exist', async () => {
    mockApi.getProfiles.mockResolvedValue([])
    render(
      <ToastProvider>
        <ProfilesView activeAppMode="office" isVpnRunning={false} onProfilesMutated={vi.fn()} />
      </ToastProvider>
    )

    await waitFor(() => {
      expect(screen.getByText(/Нет профилей для режима «Офис»/)).toBeTruthy()
    })
  })
})
