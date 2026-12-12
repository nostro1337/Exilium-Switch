import { useState, useEffect, useCallback, useRef } from 'react'
import type { AppMode, ConfigProfile } from '../../shared/types'

export function useProfiles(mode: AppMode) {
  const [profiles, setProfiles] = useState<ConfigProfile[]>([])
  const [loading, setLoading] = useState(false)
  const requestSeqRef = useRef(0)

  const reload = useCallback(async () => {
    const reqId = ++requestSeqRef.current
    setLoading(true)
    try {
      const list = await window.electronAPI?.getProfiles?.(mode)
      // B1 race guard: ignore stale responses if mode changed while awaiting IPC
      if (reqId === requestSeqRef.current && Array.isArray(list)) {
        setProfiles(list)
      }
    } catch {
      // Keep previous list on transient error
    } finally {
      if (reqId === requestSeqRef.current) {
        setLoading(false)
      }
    }
  }, [mode])

  useEffect(() => {
    void reload()
    const unsubscribe = window.electronAPI?.onProfilesChange?.(() => {
      void reload()
    })
    return () => {
      unsubscribe?.()
    }
  }, [reload])

  const selectProfile = useCallback(
    async (profileId: string) => {
      const res = await window.electronAPI?.selectProfile?.(profileId)
      if (res?.success) {
        await reload()
      }
      return res
    },
    [reload]
  )

  const importProfileFile = useCallback(async () => {
    const res = await window.electronAPI?.importProfile?.(mode)
    if (res?.success) {
      await reload()
    }
    return res
  }, [mode, reload])

  const importProfileLink = useCallback(
    async (uri: string) => {
      const res = await window.electronAPI?.importVlessLink?.(uri, mode)
      if (res?.success) {
        await reload()
      }
      return res
    },
    [mode, reload]
  )

  const renameProfile = useCallback(
    async (profileId: string, newName: string) => {
      const res = await window.electronAPI?.renameProfile?.(profileId, newName)
      if (res?.success) {
        await reload()
      }
      return res
    },
    [reload]
  )

  const deleteProfile = useCallback(
    async (profileId: string) => {
      const res = await window.electronAPI?.deleteProfile?.(profileId)
      if (res?.success) {
        await reload()
      }
      return res
    },
    [reload]
  )

  const clearAllProfiles = useCallback(async () => {
    const res = await window.electronAPI?.clearAllProfiles?.(mode)
    if (res?.success) {
      await reload()
    }
    return res
  }, [mode, reload])

  return {
    profiles,
    loading,
    reload,
    selectProfile,
    importProfileFile,
    importProfileLink,
    renameProfile,
    deleteProfile,
    clearAllProfiles
  }
}
