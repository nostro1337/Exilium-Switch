import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { X } from 'lucide-react'
import { GemDot, type GemTone } from './GemDot'

export type ToastVariant = 'success' | 'info' | 'warn' | 'error'

export interface ToastMessage {
  id: number
  title: string
  description?: string
  variant: ToastVariant
}

interface ToastContextValue {
  notify: (title: string, options?: { variant?: ToastVariant; description?: string; durationMs?: number }) => void
  dismiss: (id: number) => void
}

const ToastContext = createContext<ToastContextValue | null>(null)

const VARIANT_TONE: Record<ToastVariant, GemTone> = {
  success: 'emerald',
  info: 'neutral',
  warn: 'amber',
  error: 'rose'
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastMessage[]>([])
  const nextIdRef = useRef(1)
  const timersRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map())

  const dismiss = useCallback((id: number) => {
    const timer = timersRef.current.get(id)
    if (timer) {
      clearTimeout(timer)
      timersRef.current.delete(id)
    }
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const notify = useCallback(
    (title: string, options?: { variant?: ToastVariant; description?: string; durationMs?: number }) => {
      const id = nextIdRef.current++
      const variant: ToastVariant = options?.variant ?? 'info'
      const durationMs = options?.durationMs ?? (variant === 'error' ? 5000 : 3200)

      setToasts((prev) => {
        const next = [...prev, { id, title, description: options?.description, variant }]
        return next.slice(-3)
      })

      const timer = setTimeout(() => {
        dismiss(id)
      }, durationMs)
      timersRef.current.set(id, timer)
    },
    [dismiss]
  )

  const value = useMemo(() => ({ notify, dismiss }), [notify, dismiss])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-label="Уведомления"
        className="fixed bottom-[78px] left-1/2 -translate-x-1/2 z-[60] flex flex-col items-center gap-2 w-[calc(100%-32px)] max-w-[390px] pointer-events-none"
      >
        <AnimatePresence initial={false}>
          {toasts.map((toast) => (
            <motion.div
              key={toast.id}
              role="status"
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="pointer-events-auto w-full glass-elevated rounded-fluent px-3.5 py-2.5 flex items-start gap-2.5"
            >
              <GemDot tone={VARIANT_TONE[toast.variant]} size="sm" className="mt-1.5" />
              <div className="flex-1 min-w-0">
                <p className="text-[12.5px] font-medium text-white leading-snug break-words">
                  {toast.title}
                </p>
                {toast.description && (
                  <p className="text-[11px] text-zinc-400 leading-snug mt-0.5 break-words">
                    {toast.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismiss(toast.id)}
                aria-label="Скрыть уведомление"
                className="w-5 h-5 rounded-md inline-flex items-center justify-center text-zinc-500 hover:text-white hover:bg-white/[0.08] transition-colors shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  )
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext)
  if (!ctx) {
    return {
      notify: () => {},
      dismiss: () => {}
    }
  }
  return ctx
}
