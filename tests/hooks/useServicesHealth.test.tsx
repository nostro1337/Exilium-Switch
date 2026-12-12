import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react'
import { useServicesHealth } from '../../src/hooks/useServicesHealth'

function HealthHarness({ isRunning, ctx = '' }: { isRunning: boolean; ctx?: string }) {
  const { health, checking, checkNow } = useServicesHealth(isRunning, ctx)
  return (
    <div>
      <span data-testid="checking">{String(checking)}</span>
      <span data-testid="country">{health?.exitCountryCode || 'none'}</span>
      <button type="button" onClick={() => void checkNow()}>run</button>
    </div>
  )
}

describe('useServicesHealth Hook', () => {
  const mockCheck = vi.fn()

  beforeEach(() => {
    vi.useFakeTimers()
    mockCheck.mockReset()
    mockCheck.mockResolvedValue({
      checkedAt: Date.now(),
      exitCountryCode: 'NL',
      exitCountryName: 'Нидерланды',
      allHealthy: true,
      services: []
    })
    ;(window as unknown as { electronAPI: unknown }).electronAPI = {
      checkServicesHealth: mockCheck
    }
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('triggers manual check and auto-checks 2s after VPN transitions to connected', async () => {
    const { rerender } = render(<HealthHarness isRunning={false} />)
    expect(mockCheck).not.toHaveBeenCalled()

    // Manual trigger
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'run' }))
    })
    expect(mockCheck).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('country').textContent).toBe('NL')

    // Transition disconnected -> connected triggers auto-check after 2000ms
    rerender(<HealthHarness isRunning={true} />)
    expect(mockCheck).toHaveBeenCalledTimes(1)

    await act(async () => {
      vi.advanceTimersByTime(2100)
    })
    expect(mockCheck).toHaveBeenCalledTimes(2)

    // Switching live tunnel context clears stale country and re-triggers auto-check
    rerender(<HealthHarness isRunning={true} ctx="home:profile-2" />)
    expect(screen.getByTestId('country').textContent).toBe('none')
    await act(async () => {
      vi.advanceTimersByTime(2100)
    })
    expect(mockCheck).toHaveBeenCalledTimes(3)

    // Disconnecting clears stale VPN probe results
    rerender(<HealthHarness isRunning={false} ctx="home:profile-2" />)
    expect(screen.getByTestId('country').textContent).toBe('none')
  })
})
