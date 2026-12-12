import { cn } from '../../lib/cn'

interface FluentSwitchProps {
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
  id?: string
  'aria-label': string
}

export function FluentSwitch({
  checked,
  onChange,
  disabled = false,
  id,
  'aria-label': ariaLabel
}: FluentSwitchProps) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-[22px] w-[40px] shrink-0 items-center rounded-full border transition-all duration-200',
        'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/45',
        'disabled:opacity-45 disabled:pointer-events-none',
        checked
          ? 'bg-white border-white shadow-[0_0_12px_rgba(255,255,255,0.2)]'
          : 'bg-white/[0.04] border-white/[0.28] hover:border-white/[0.45] hover:bg-white/[0.08]'
      )}
    >
      <span
        className={cn(
          'inline-block h-[14px] w-[14px] rounded-full transition-all duration-200',
          checked
            ? 'translate-x-[20px] bg-zinc-950'
            : 'translate-x-[2px] bg-zinc-300'
        )}
      />
    </button>
  )
}
