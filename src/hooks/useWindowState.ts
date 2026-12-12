import { useState, useEffect } from 'react'
import type { WindowMaterial } from '../../shared/types'

export function useWindowState() {
  const [isMaximized, setIsMaximized] = useState(false)
  const [material, setMaterial] = useState<WindowMaterial>('fallback')
  const [isDev, setIsDev] = useState(false)

  useEffect(() => {
    window.electronAPI?.isWindowMaximized?.().then((val) => {
      setIsMaximized(Boolean(val))
    })
    window.electronAPI?.getWindowMaterial?.().then((mat) => {
      if (mat === 'mica' || mat === 'fallback') {
        setMaterial(mat)
      }
    })
    window.electronAPI?.isDevBuild?.().then((dev) => {
      setIsDev(Boolean(dev))
    })

    const unsub = window.electronAPI?.onWindowMaximizedChange?.((max) => {
      setIsMaximized(Boolean(max))
    })
    return () => unsub?.()
  }, [])

  return {
    isMaximized,
    material,
    isDev
  }
}
