import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  Copy,
  Download,
  FolderOpen,
  ScrollText,
  Search,
  Trash2,
  X
} from 'lucide-react'
import type { LogType } from '../../shared/types'
import type { NormalizedLogEntry } from '../hooks/useLogs'
import { GemDot, type GemTone } from '../components/ui/GemDot'
import { GlassCard } from '../components/ui/GlassCard'
import { GlassButton } from '../components/ui/GlassButton'
import { SegmentedControl } from '../components/ui/SegmentedControl'
import { useToast } from '../components/ui/ToastProvider'
import { cn } from '../lib/cn'

type LogFilter = 'all' | 'info' | 'success' | 'warn' | 'error'

interface LogsViewProps {
  logs: NormalizedLogEntry[]
  onClearLogs: () => Promise<void>
}

const LOG_GEM_TONE: Record<LogType, GemTone> = {
  info: 'neutral',
  dev: 'neutral',
  success: 'emerald',
  warn: 'amber',
  error: 'rose'
}

export function LogsView({ logs, onClearLogs }: LogsViewProps) {
  const { notify } = useToast()
  const [filter, setFilter] = useState<LogFilter>('all')
  const [search, setSearch] = useState('')
  const [autoScroll, setAutoScroll] = useState(true)
  const scrollContainerRef = useRef<HTMLDivElement>(null)

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase()
    return logs.filter((entry) => {
      if (filter !== 'all') {
        if (filter === 'info') {
          if (entry.type !== 'info' && entry.type !== 'dev') return false
        } else if (entry.type !== filter) {
          return false
        }
      }
      if (!q) return true
      return (
        entry.text.toLowerCase().includes(q) ||
        entry.time.toLowerCase().includes(q)
      )
    })
  }, [logs, filter, search])

  useEffect(() => {
    if (!autoScroll) return
    const el = scrollContainerRef.current
    if (el) {
      el.scrollTop = el.scrollHeight
    }
  }, [filteredLogs.length, autoScroll])

  const handleScroll = () => {
    const el = scrollContainerRef.current
    if (!el) return
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    setAutoScroll(distanceFromBottom < 36)
  }

  const scrollToBottom = () => {
    const el = scrollContainerRef.current
    if (el) {
      el.scrollTop = el.scrollHeight
    }
    setAutoScroll(true)
  }

  const handleCopy = async () => {
    if (filteredLogs.length === 0) {
      notify('Нечего копировать', { variant: 'info' })
      return
    }
    const text = filteredLogs
      .map((l) => `[${l.time}] ${l.text}`)
      .join('\n')
    try {
      await navigator.clipboard.writeText(text)
      notify(`Скопировано записей: ${filteredLogs.length}`, { variant: 'success' })
    } catch {
      notify('Не удалось скопировать в буфер', { variant: 'error' })
    }
  }

  const handleExport = async () => {
    const res = await window.electronAPI?.exportLogs?.()
    if (res?.success) {
      notify('Журнал сохранён в файл', {
        variant: 'success',
        description: res.savedPath
      })
    } else if (res?.error && res.error !== 'Отменено пользователем') {
      notify('Ошибка сохранения журнала', { variant: 'error', description: res.error })
    }
  }

  const handleClear = async () => {
    await onClearLogs()
    notify('Журнал событий очищен', { variant: 'info' })
  }

  return (
    <div className="h-full w-full max-w-[960px] mx-auto px-4 pt-3 pb-2 flex flex-col gap-2.5">
      {/* Header & Quick Actions */}
      <div className="flex items-center justify-between gap-2 shrink-0">
        <div>
          <h1 className="text-[15px] font-semibold text-white tracking-tight">Журнал событий</h1>
          <p data-testid="logs-counter" className="text-[11px] text-zinc-500 tabular-nums mt-0.5">
            Показано <span className="font-mono text-zinc-300">{filteredLogs.length}</span> из{' '}
            <span className="font-mono text-zinc-400">{logs.length}</span> · подробный лог в папке
          </p>
        </div>

        <div className="flex items-center gap-1">
          <GlassButton
            variant="ghost"
            size="icon"
            title="Копировать события"
            aria-label="Копировать журнал"
            onClick={() => void handleCopy()}
          >
            <Copy className="w-3.5 h-3.5" />
          </GlassButton>
          <GlassButton
            variant="ghost"
            size="icon"
            title="Сохранить журнал в файл"
            aria-label="Экспортировать логи"
            onClick={() => void handleExport()}
          >
            <Download className="w-3.5 h-3.5" />
          </GlassButton>
          <GlassButton
            variant="ghost"
            size="icon"
            title="Открыть папку с подробными логами"
            aria-label="Открыть папку логов"
            onClick={() => void window.electronAPI?.openLogsFolder?.()}
          >
            <FolderOpen className="w-3.5 h-3.5" />
          </GlassButton>
          <GlassButton
            variant="danger"
            size="icon"
            className="bg-transparent border-transparent"
            title="Очистить журнал"
            aria-label="Очистить журнал"
            onClick={() => void handleClear()}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </GlassButton>
        </div>
      </div>

      {/* Search + Level Filter */}
      <div className="flex flex-col gap-2 shrink-0 min-[700px]:flex-row min-[700px]:items-center">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск по событиям..."
            aria-label="Поиск по журналу"
            className="w-full h-8 pl-8 pr-7 rounded-[10px] bg-white/[0.04] border border-white/[0.085] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/[0.22] select-text"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Сбросить поиск"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <SegmentedControl<LogFilter>
          layoutId="logs-level-filter"
          aria-label="Фильтр по уровню событий"
          size="xs"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'Все' },
            { value: 'info', label: 'События' },
            { value: 'success', label: 'Успешно' },
            { value: 'warn', label: 'Важно' },
            { value: 'error', label: 'Ошибки' }
          ]}
        />
      </div>

      {/* Clean Human-Readable Event Stream */}
      <GlassCard padding="none" className="flex-1 min-h-0 relative flex flex-col overflow-hidden">
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          className="flex-1 overflow-y-auto p-2.5 text-[12px] leading-[1.5] select-text space-y-1"
        >
          {filteredLogs.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-zinc-500 gap-2 py-12 select-none">
              <ScrollText className="w-5 h-5 text-zinc-600" />
              <span className="text-xs">
                {logs.length === 0 ? 'Журнал событий пуст' : 'Нет записей по текущему фильтру'}
              </span>
            </div>
          ) : (
            filteredLogs.map((entry) => (
              <div
                key={entry.uid}
                className={cn(
                  'px-2.5 py-1.5 rounded-lg flex items-start gap-2.5 transition-colors hover:bg-white/[0.04]',
                  entry.type === 'error' && 'bg-rose-500/[0.07]'
                )}
              >
                <GemDot tone={LOG_GEM_TONE[entry.type]} size="xs" className="mt-[6px]" />
                <span className="text-[11px] font-mono text-zinc-500 shrink-0 tabular-nums mt-[1px]">
                  {entry.time}
                </span>
                <span
                  className={cn(
                    'flex-1 break-words',
                    entry.type === 'error'
                      ? 'text-zinc-100 font-medium'
                      : entry.type === 'warn'
                        ? 'text-zinc-200'
                        : entry.type === 'success'
                          ? 'text-zinc-100'
                          : 'text-zinc-300'
                  )}
                >
                  {entry.text}
                </span>
              </div>
            ))
          )}
        </div>

        {/* Sticky Jump-to-Bottom Pill */}
        {!autoScroll && filteredLogs.length > 0 && (
          <div className="absolute bottom-3 right-3">
            <GlassButton
              variant="secondary"
              size="xs"
              onClick={scrollToBottom}
              className="glass-elevated rounded-full px-3"
            >
              <ArrowDown className="w-3 h-3" />
              <span>Вниз</span>
            </GlassButton>
          </div>
        )}
      </GlassCard>
    </div>
  )
}
