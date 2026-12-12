import { useEffect, useRef } from 'react'

interface Flake {
  x: number
  y: number
  r: number
  vy: number
  vx: number
  phase: number
  opacity: number
}

/**
 * Minimalist ambient monochrome snowfall layer.
 * Pauses automatically when the window is hidden (0% background CPU)
 * and gracefully skips rendering in reduced-motion or headless environments.
 */
export function WinterSnowfall({ enabled }: { enabled: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!enabled) return
    const canvas = canvasRef.current
    if (!canvas) return

    let ctx: CanvasRenderingContext2D | null = null
    try {
      ctx = canvas.getContext('2d')
    } catch {
      return
    }
    if (!ctx) return

    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    let width = window.innerWidth
    let height = window.innerHeight
    const dpr = Math.min(window.devicePixelRatio || 1, 2)

    const resize = () => {
      width = window.innerWidth
      height = window.innerHeight
      canvas.width = Math.max(1, Math.floor(width * dpr))
      canvas.height = Math.max(1, Math.floor(height * dpr))
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      ctx?.setTransform(dpr, 0, 0, dpr, 0, 0)
    }

    resize()

    const count = 28
    const flakes: Flake[] = Array.from({ length: count }, (_, idx) => ({
      x: ((idx * 97.3) % 100) * 0.01 * width,
      y: ((idx * 53.7) % 100) * 0.01 * height,
      r: 0.9 + (idx % 4) * 0.38,
      vy: 0.22 + (idx % 5) * 0.09,
      vx: 0.08 + (idx % 3) * 0.05,
      phase: idx * 0.85,
      opacity: 0.16 + (idx % 5) * 0.085
    }))

    let rafId = 0
    let tick = 0

    const drawFrame = () => {
      if (!ctx) return
      ctx.clearRect(0, 0, width, height)
      tick += 0.012

      for (const f of flakes) {
        if (!reducedMotion) {
          f.y += f.vy
          f.x += Math.sin(tick + f.phase) * f.vx
          if (f.y > height + 4) {
            f.y = -4
            f.x = (f.x + width * 0.37) % Math.max(1, width)
          }
          if (f.x < -4) f.x = width + 4
          if (f.x > width + 4) f.x = -4
        }

        ctx.beginPath()
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2)
        ctx.fillStyle = `rgba(226, 236, 250, ${f.opacity})`
        ctx.fill()
      }

      if (!reducedMotion && !document.hidden) {
        rafId = window.requestAnimationFrame(drawFrame)
      }
    }

    const handleVisibility = () => {
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId)
          rafId = 0
        }
      } else if (!rafId) {
        rafId = window.requestAnimationFrame(drawFrame)
      }
    }

    window.addEventListener('resize', resize)
    document.addEventListener('visibilitychange', handleVisibility)
    drawFrame()

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId)
      window.removeEventListener('resize', resize)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [enabled])

  if (!enabled) return null

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-testid="winter-snowfall"
      className="fixed inset-0 pointer-events-none z-[5]"
    />
  )
}

/**
 * Minimalist frosted snowdrift cap perched cleanly along the top rim of the floating dock.
 */
export function SnowCap() {
  return (
    <svg
      aria-hidden="true"
      data-testid="winter-snow-cap"
      viewBox="0 0 400 14"
      preserveAspectRatio="none"
      className="pointer-events-none select-none absolute -top-[7px] left-[10px] right-[10px] w-[calc(100%-20px)] h-[10px] z-20 drop-shadow-[0_1px_4px_rgba(200,220,255,0.22)]"
    >
      <defs>
        <linearGradient id="exilium-snow-cap-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f3f7fe" stopOpacity="0.96" />
          <stop offset="65%" stopColor="#dce6f5" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#bac9e0" stopOpacity="0.82" />
        </linearGradient>
      </defs>
      <path
        d="M0,14 C10,6 28,4 48,6 C72,8 88,3 116,4 C144,5 162,8 192,5 C220,2 246,4 274,7 C302,9 326,3 356,5 C376,6 390,8 400,14 Z"
        fill="url(#exilium-snow-cap-grad)"
      />
    </svg>
  )
}
