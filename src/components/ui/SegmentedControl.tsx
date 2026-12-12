import type { ReactNode } from 'react'
import { motion } from 'framer-motion'
import { cn } from '../../lib/cn'

export interface SegmentOption<T extends string> {
  value: T
  label: string
  icon?: ReactNode
  badge?: ReactNode
  disabled?: boolean
}

interface SegmentedControlProps<T extends string> {
  options: SegmentOption<T>[]
  value: T
  onChange: (value: T) => void
  layoutId: string
  size?: 'xs' | 'sm' | 'md'
  disabled?: boolean
  className?: string
  'aria-label'?: string
}

const SIZE_STYLES = {
  xs: 'h-7 px-2.5 text-[11px] gap-1',
  sm: 'h-8 px-3 text-xs gap-1.5',
  md: 'h-9 px-4 text-[13px] gap-2'
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  layoutId,
  size = 'sm',
  disabled = false,
  className,
  'aria-label': ariaLabel
}: SegmentedControlProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        'inline-flex items-center p-1 rounded-fluent bg-white/[0.04] border border-white/[0.08] shadow-[inset_0_1px_2px_rgba(0,0,0,0.45)]',
        className
      )}
    >
      {options.map((opt) => {
        const isActive = opt.value === value
        const isDisabled = disabled || Boolean(opt.disabled)
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={isActive}
            disabled={isDisabled}
            onClick={() => {
              if (!isActive && !isDisabled) {
                onChange(opt.value)
              }
            }}
            className={cn(
              'relative flex-1 inline-flex items-center justify-center font-medium rounded-[9px] transition-colors duration-150 select-none',
              'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40',
              'disabled:opacity-45 disabled:pointer-events-none',
              SIZE_STYLES[size],
              isActive ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
            )}
          >
            {isActive && (
              <motion.span
                layoutId={layoutId}
                transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                className="absolute inset-0 rounded-[9px] bg-white/[0.13] border border-white/[0.18] shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_2px_8px_rgba(0,0,0,0.35)]"
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {opt.icon}
              <span>{opt.label}</span>
              {opt.badge}
            </span>
          </button>
        )
      })}
    </div>
  )
}
