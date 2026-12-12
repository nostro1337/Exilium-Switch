import { cn } from '../../lib/cn'

export type GemTone = 'emerald' | 'amber' | 'rose' | 'neutral'

interface GemDotProps {
  tone?: GemTone
  size?: 'xs' | 'sm' | 'md'
  pulse?: boolean
  className?: string
  'aria-label'?: string
}

const TONE_STYLES: Record<GemTone, string> = {
  emerald: 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.65)] ring-1 ring-emerald-200/40',
  amber: 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.55)] ring-1 ring-amber-200/40',
  rose: 'bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.55)] ring-1 ring-rose-200/40',
  neutral: 'bg-zinc-500 ring-1 ring-white/15'
}

const SIZE_STYLES: Record<'xs' | 'sm' | 'md', string> = {
  xs: 'w-1.5 h-1.5',
  sm: 'w-2 h-2',
  md: 'w-2.5 h-2.5'
}

export function GemDot({
  tone = 'neutral',
  size = 'sm',
  pulse = false,
  className,
  'aria-label': ariaLabel
}: GemDotProps) {
  return (
    <span
      role={ariaLabel ? 'status' : undefined}
      aria-label={ariaLabel}
      className={cn(
        'inline-block rounded-full shrink-0 transition-all duration-300',
        SIZE_STYLES[size],
        TONE_STYLES[tone],
        pulse && 'animate-pulse',
        className
      )}
    />
  )
}
