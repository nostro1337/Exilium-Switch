import type { HTMLAttributes, ReactNode } from 'react'
import { cn } from '../../lib/cn'

interface GlassCardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode
  interactive?: boolean
  elevated?: boolean
  padding?: 'none' | 'sm' | 'md' | 'lg'
}

const PADDING_MAP = {
  none: '',
  sm: 'p-3',
  md: 'p-4',
  lg: 'p-5'
}

export function GlassCard({
  children,
  interactive = false,
  elevated = false,
  padding = 'md',
  className,
  ...rest
}: GlassCardProps) {
  return (
    <div
      className={cn(
        'rounded-fluent-lg',
        elevated ? 'glass-elevated' : 'glass-card',
        interactive && 'glass-card-interactive cursor-pointer',
        PADDING_MAP[padding],
        className
      )}
      {...rest}
    >
      {children}
    </div>
  )
}
