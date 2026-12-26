import { useState, useEffect, useCallback } from 'react'
import type { ReleaseNoteItem, UpdateInfo, UpdateProgress } from '../../shared/types'

export type UpdateState =
  | 'idle'
  | 'checking'
  | 'available'
  | 'up-to-date'
  | 'downloading'
  | 'downloaded'
  | 'dev-disabled'
  | 'error'

export function useUpdater() {
  const [currentVersion, setCurrentVersion] = useState('2.0.5')
  const [state, setState] = useState<UpdateState>('idle')
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null)
  const [progress, setProgress] = useState<UpdateProgress | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [releases, setReleases] = useState<ReleaseNoteItem[]>([])
  const [releasesLoading, setReleasesLoading] = useState(false)
  const [releasesError, setReleasesError] = useState<string | null>(null)

  useEffect(() => {
    window.electronAPI?.getAppVersion?.().then((v) => {
      if (v) setCurrentVersion(v)
    })

    const unsubs = [
      window.electronAPI?.onUpdateChecking?.(() => {
        setState('checking')
        setErrorMessage(null)
      }),
      window.electronAPI?.onUpdateAvailable?.((info) => {
        setUpdateInfo(info)
        setState('available')
        setErrorMessage(null)
      }),
      window.electronAPI?.onUpdateNotAvailable?.(() => {
        setState((prev) => (prev === 'dev-disabled' ? prev : 'up-to-date'))
      }),
      window.electronAPI?.onUpdateProgress?.((p) => {
        setProgress(p)
        setState('downloading')
      }),
      window.electronAPI?.onUpdateDownloaded?.((info) => {
        setUpdateInfo(info)
        setState('downloaded')
      }),
      window.electronAPI?.onUpdateError?.((err) => {
        setErrorMessage(err?.message || 'Ошибка проверки обновлений')
        setState('error')
      })
    ]

    return () => {
      unsubs.forEach((u) => u?.())
    }
  }, [])

  const checkForUpdates = useCallback(async () => {
    setState('checking')
    setErrorMessage(null)
    try {
      const res = await window.electronAPI?.checkForUpdates?.()
      if (!res) {
        setState('idle')
        return
      }
      if (res.error === 'Dev mode') {
        setState('dev-disabled')
        return
      }
      if (!res.success) {
        setErrorMessage(res.error || 'Не удалось проверить обновления')
        setState('error')
        return
      }
      if (res.updateAvailable && res.version) {
        setUpdateInfo((prev) => prev || { version: res.version! })
        setState('available')
      } else {
        setState('up-to-date')
      }
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : String(err))
      setState('error')
    }
  }, [])

  const startDownload = useCallback(async () => {
    setState('downloading')
    setErrorMessage(null)
    try {
      const res = await window.electronAPI?.startUpdateDownload?.()
      if (res && !res.success) {
        setErrorMessage(res.error || 'Не удалось скачать обновление')
        setState('error')
      }
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : String(err))
      setState('error')
    }
  }, [])

  const quitAndInstall = useCallback(async () => {
    await window.electronAPI?.quitAndInstallUpdate?.()
  }, [])

  const loadReleaseNotes = useCallback(async () => {
    setReleasesLoading(true)
    setReleasesError(null)
    try {
      const res = await window.electronAPI?.getReleaseNotes?.()
      if (res?.success) {
        setReleases(res.releases)
      } else {
        setReleasesError(res?.error || 'Не удалось загрузить историю версий')
      }
    } catch (err: unknown) {
      setReleasesError(err instanceof Error ? err.message : String(err))
    } finally {
      setReleasesLoading(false)
    }
  }, [])

  return {
    currentVersion,
    state,
    updateInfo,
    progress,
    errorMessage,
    releases,
    releasesLoading,
    releasesError,
    hasUpdateBadge: state === 'available' || state === 'downloaded',
    checkForUpdates,
    startDownload,
    quitAndInstall,
    loadReleaseNotes
  }
}
