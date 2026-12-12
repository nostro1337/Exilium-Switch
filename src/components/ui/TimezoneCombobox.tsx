import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Check, ChevronDown, LocateFixed, Search } from 'lucide-react'
import { WINDOWS_TIMEZONES, formatTimezoneLabel } from '../../lib/timezones'
import { cn } from '../../lib/cn'
import { GlassButton } from './GlassButton'

interface TimezoneComboboxProps {
  label: string
  description?: string
  value: string
  onChange: (tzId: string) => void
  onDetect?: () => Promise<void>
  detecting?: boolean
}

export function TimezoneCombobox({
  label,
  description,
  value,
  onChange,
  onDetect,
  detecting = false
}: TimezoneComboboxProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return WINDOWS_TIMEZONES
    return WINDOWS_TIMEZONES.filter(
      (tz) =>
        tz.label.toLowerCase().includes(q) ||
        tz.id.toLowerCase().includes(q) ||
        tz.offset.toLowerCase().includes(q) ||
        tz.region.toLowerCase().includes(q)
    )
  }, [query])

  useEffect(() => {
    if (!open) return
    const timer = setTimeout(() => searchInputRef.current?.focus(), 20)
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    window.addEventListener('keydown', handleKey)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('mousedown', handleOutside)
      window.removeEventListener('keydown', handleKey)
    }
  }, [open])

  const trimmedQuery = query.trim()
  const hasExactMatch = WINDOWS_TIMEZONES.some(
    (z) => z.id.toLowerCase() === trimmedQuery.toLowerCase()
  )

  return (
    <div ref={rootRef} className="relative space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <span className="block text-[12.5px] font-medium text-zinc-200">{label}</span>
          {description && <span className="block text-[11px] text-zinc-500 mt-0.5">{description}</span>}
        </div>
        {onDetect && (
          <GlassButton
            variant="ghost"
            size="xs"
            loading={detecting}
            onClick={() => void onDetect()}
            title="Определить текущий часовой пояс Windows"
          >
            {!detecting && <LocateFixed className="w-3.5 h-3.5" />}
            <span>Определить</span>
          </GlassButton>
        )}
      </div>

      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => {
          setOpen((prev) => !prev)
          setQuery('')
        }}
        className={cn(
          'w-full h-9 px-3 rounded-[10px] flex items-center justify-between gap-2 text-left transition-all',
          'bg-white/[0.04] hover:bg-white/[0.07] border border-white/[0.1] hover:border-white/[0.18]',
          'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40',
          open && 'border-white/[0.24] bg-white/[0.07]'
        )}
      >
        <div className="min-w-0 flex-1">
          <span className="block text-[12.5px] text-white truncate">{formatTimezoneLabel(value)}</span>
        </div>
        <ChevronDown
          className={cn('w-3.5 h-3.5 text-zinc-400 shrink-0 transition-transform duration-150', open && 'rotate-180')}
        />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={{ duration: 0.14 }}
            className="absolute left-0 right-0 top-full mt-1.5 z-40 rounded-fluent glass-elevated overflow-hidden"
          >
            <div className="p-2 border-b border-white/[0.08]">
              <div className="relative flex items-center">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Поиск города или часового пояса (например, Москва, UTC+03)..."
                  className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/[0.22] select-text"
                />
              </div>
            </div>

            <div role="listbox" className="max-h-48 overflow-y-auto p-1">
              {filtered.map((tz) => {
                const selected = tz.id.toLowerCase() === value.toLowerCase()
                return (
                  <button
                    key={tz.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => {
                      onChange(tz.id)
                      setOpen(false)
                    }}
                    className={cn(
                      'w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-left transition-colors',
                      selected
                        ? 'bg-white/[0.12] text-white'
                        : 'text-zinc-300 hover:bg-white/[0.06] hover:text-white'
                    )}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium truncate">{tz.label}</div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[10.5px] font-mono text-zinc-400">{tz.offset}</span>
                      {selected && <Check className="w-3.5 h-3.5 text-white" />}
                    </div>
                  </button>
                )
              })}

              {trimmedQuery.length >= 3 && !hasExactMatch && (
                <button
                  type="button"
                  onClick={() => {
                    onChange(trimmedQuery)
                    setOpen(false)
                  }}
                  className="w-full px-2.5 py-2 rounded-lg text-left text-xs text-zinc-200 hover:bg-white/[0.08] transition-colors"
                >
                  Использовать вручную: <span className="font-mono text-white">{trimmedQuery}</span>
                </button>
              )}

              {filtered.length === 0 && trimmedQuery.length < 3 && (
                <div className="px-3 py-4 text-center text-xs text-zinc-500">
                  Ничего не найдено
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
