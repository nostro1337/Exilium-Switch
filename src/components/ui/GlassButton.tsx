import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { cn } from '../../lib/cn'

export type GlassButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
export type GlassButtonSize = 'xs' | 'sm' | 'md' | 'icon'

interface GlassButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: GlassButtonVariant
  size?: GlassButtonSize
  loading?: boolean
  children: ReactNode
}

const VARIANT_CLASSES: Record<GlassButtonVariant, string> = {
  primary:
    'bg-white text-zinc-950 hover:bg-zinc-200 active:bg-zinc-300 font-medium shadow-[0_2px_12px_rgba(255,255,255,0.16)] border border-white/80',
  secondary:
    'bg-white/[0.06] text-zinc-100 hover:bg-white/[0.11] active:bg-white/[0.14] border border-white/[0.1] hover:border-white/[0.18] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]',
  ghost:
    'bg-transparent text-zinc-300 hover:text-white hover:bg-white/[0.07] active:bg-white/[0.1] border border-transparent',
  danger:
    'bg-white/[0.04] text-zinc-300 hover:text-rose-200 hover:bg-rose-500/[0.14] active:bg-rose-500/[0.2] border border-white/[0.08] hover:border-rose-400/30'
}

const SIZE_CLASSES: Record<GlassButtonSize, string> = {
  xs: 'h-7 px-2.5 text-[11px] rounded-lg gap-1.5',
  sm: 'h-8 px-3 text-xs rounded-[10px] gap-1.5',
  md: 'h-9 px-4 text-[13px] rounded-fluent gap-2',
  icon: 'h-8 w-8 rounded-[10px] p-0'
}

export function GlassButton({
  variant = 'secondary',
  size = 'sm',
  loading = false,
  disabled,
  type = 'button',
  className,
  children,
  ...rest
}: GlassButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center whitespace-nowrap transition-all duration-150',
        'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40',
        'disabled:opacity-45 disabled:pointer-events-none',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className
      )}
      {...rest}
    >
      {loading && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
      {children}
    </button>
  )
}
