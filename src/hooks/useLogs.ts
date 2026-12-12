import { useState, useEffect, useCallback, useRef } from 'react'
import type { LogEntry } from '../../shared/types'

export interface NormalizedLogEntry extends LogEntry {
  uid: number
}

const MAX_LOG_ENTRIES = 1000

export function useLogs(isViewingLogs: boolean) {
  const [logs, setLogs] = useState<NormalizedLogEntry[]>([])
  const [unreadErrors, setUnreadErrors] = useState(0)
  const fallbackIdRef = useRef(1)
  const isViewingRef = useRef(isViewingLogs)

  useEffect(() => {
    isViewingRef.current = isViewingLogs
    if (isViewingLogs) {
      setUnreadErrors(0)
    }
  }, [isViewingLogs])

  const normalize = useCallback((entry: LogEntry): NormalizedLogEntry => {
    const uid = typeof entry.id === 'number' ? entry.id : fallbackIdRef.current++
    if (uid >= fallbackIdRef.current) {
      fallbackIdRef.current = uid + 1
    }
    return { ...entry, uid }
  }, [])

  useEffect(() => {
    let active = true
    window.electronAPI?.getRecentLogs?.().then((recent) => {
      if (!active || !Array.isArray(recent)) return
      setLogs(recent.slice(-MAX_LOG_ENTRIES).map(normalize))
    })

    const unsub = window.electronAPI?.onLog?.((entry) => {
      const normalized = normalize(entry)
      setLogs((prev) => {
        const next = prev.length >= MAX_LOG_ENTRIES ? prev.slice(-(MAX_LOG_ENTRIES - 1)) : prev
        return [...next, normalized]
      })
      if (entry.type === 'error' && !isViewingRef.current) {
        setUnreadErrors((count) => count + 1)
      }
    })

    return () => {
      active = false
      unsub?.()
    }
  }, [normalize])

  const clearLogs = useCallback(async () => {
    try {
      await window.electronAPI?.clearLogs?.()
    } catch {}
    setLogs([])
    setUnreadErrors(0)
  }, [])

  return {
    logs,
    unreadErrors,
    clearLogs
  }
}
