import { useCallback, useEffect, useRef, useState } from 'react'
import type { ServicesHealthResult } from '../../shared/types'

const AUTO_CHECK_DELAY_MS = 2000

export function useServicesHealth(isVpnRunning: boolean, tunnelContextKey = '') {
  const [result, setResult] = useState<ServicesHealthResult | null>(null)
  const [checking, setChecking] = useState(false)
  const wasRunningRef = useRef(isVpnRunning)
  const lastContextRef = useRef(tunnelContextKey)
  const checkingRef = useRef(false)

  const checkNow = useCallback(async () => {
    if (checkingRef.current) return null
    if (!window.electronAPI?.checkServicesHealth) return null
    checkingRef.current = true
    setChecking(true)
    try {
      const res = await window.electronAPI.checkServicesHealth()
      if (res) {
        setResult(res)
      }
      return res ?? null
    } catch {
      return null
    } finally {
      checkingRef.current = false
      setChecking(false)
    }
  }, [])

  // Auto-check ~2 seconds after VPN connects or switches active tunnel; clear stale results on disconnect
  useEffect(() => {
    const prevRunning = wasRunningRef.current
    const prevContext = lastContextRef.current
    wasRunningRef.current = isVpnRunning
    lastContextRef.current = tunnelContextKey

    if (prevRunning && !isVpnRunning) {
      setResult(null)
      return undefined
    }

    const justConnected = !prevRunning && isVpnRunning
    const switchedLiveTunnel = prevRunning && isVpnRunning && tunnelContextKey !== prevContext

    if (justConnected || switchedLiveTunnel) {
      if (switchedLiveTunnel) {
        setResult(null)
      }
      const timer = setTimeout(() => {
        void checkNow()
      }, AUTO_CHECK_DELAY_MS)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [isVpnRunning, tunnelContextKey, checkNow])

  return {
    health: result,
    checking,
    checkNow
  }
}
