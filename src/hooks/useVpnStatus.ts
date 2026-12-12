import { useState, useEffect, useCallback } from 'react'
import type { VpnStatus, AppMode } from '../../shared/types'

export function useVpnStatus() {
  const [status, setStatus] = useState<VpnStatus>({
    isRunning: false,
    currentZone: 'Tomsk Standard Time',
    lfsvcStatus: 'Stopped',
    uptimeSeconds: 0,
    activeProfileName: 'Основной профиль',
    appMode: 'home'
  })
  const [isToggling, setIsToggling] = useState(false)
  const [isSwitchingMode, setIsSwitchingMode] = useState(false)

  const refreshStatus = useCallback(async () => {
    try {
      const fresh = await window.electronAPI?.getStatus()
      if (fresh) setStatus(fresh)
      return fresh
    } catch {
      return undefined
    }
  }, [])

  // Initial fetch and push subscription
  useEffect(() => {
    void refreshStatus()

    const unsubscribe = window.electronAPI?.onStatusChange?.((updated) => {
      if (updated) setStatus(updated)
    })

    return () => {
      unsubscribe?.()
    }
  }, [refreshStatus])

  // 1-second client-side uptime ticker when connected and window is visible
  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | null = null

    const updateUptime = () => {
      if (status.isRunning && status.startTime) {
        const computed = Math.max(0, Math.floor((Date.now() - status.startTime) / 1000))
        setStatus((prev) => ({
          ...prev,
          uptimeSeconds: computed
        }))
      }
    }

    const startTicker = () => {
      if (interval) clearInterval(interval)
      if (status.isRunning && !document.hidden) {
        const startTime = status.startTime
        interval = setInterval(() => {
          if (startTime) {
            setStatus((prev) => ({
              ...prev,
              uptimeSeconds: Math.max(0, Math.floor((Date.now() - startTime) / 1000))
            }))
          } else {
            setStatus((prev) => ({
              ...prev,
              uptimeSeconds: prev.uptimeSeconds + 1
            }))
          }
        }, 1000)
      }
    }

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        updateUptime()
        startTicker()
      } else if (interval) {
        clearInterval(interval)
        interval = null
      }
    }

    if (!document.hidden && status.isRunning) {
      startTicker()
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      if (interval) clearInterval(interval)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [status.isRunning, status.startTime])

  const toggleVpn = useCallback(async () => {
    if (isToggling || isSwitchingMode) return undefined
    setIsToggling(true)
    try {
      const res = await window.electronAPI?.toggleVpn()
      if (res) {
        setStatus((prev) => ({
          ...prev,
          isRunning: res.isRunning,
          uptimeSeconds: res.isRunning ? prev.uptimeSeconds : 0
        }))
        await refreshStatus()
      }
      return res
    } catch (err: unknown) {
      return {
        success: false,
        isRunning: status.isRunning,
        error: err instanceof Error ? err.message : String(err)
      }
    } finally {
      setIsToggling(false)
    }
  }, [isToggling, isSwitchingMode, refreshStatus, status.isRunning])

  const setMode = useCallback(
    async (mode: AppMode) => {
      if (isToggling || isSwitchingMode) return undefined
      setIsSwitchingMode(true)
      try {
        const res = await window.electronAPI?.setAppMode(mode)
        await refreshStatus()
        return res
      } catch (err: unknown) {
        return {
          success: false,
          mode,
          error: err instanceof Error ? err.message : String(err)
        }
      } finally {
        setIsSwitchingMode(false)
      }
    },
    [isToggling, isSwitchingMode, refreshStatus]
  )

  return {
    status,
    isToggling,
    isSwitchingMode,
    toggleVpn,
    setMode,
    refreshStatus
  }
}
