import { Copy, Download, Minus, Square, Stethoscope, X } from 'lucide-react'
import appIcon from '../../assets/ExiliumAppIcon.png'
import { GemDot } from '../ui/GemDot'
import { cn } from '../../lib/cn'

interface TitleBarProps {
  isMaximized: boolean
  isDev: boolean
  isVpnRunning: boolean
  hasUpdateBadge: boolean
  onOpenUpdates: () => void
  onOpenDiagnosis: () => void
}

export function TitleBar({
  isMaximized,
  isDev,
  isVpnRunning,
  hasUpdateBadge,
  onOpenUpdates,
  onOpenDiagnosis
}: TitleBarProps) {
  return (
    <header
      onDoubleClick={() => window.electronAPI?.toggleMaximizeWindow?.()}
      className="h-10 shrink-0 flex items-center justify-between pl-3.5 pr-1 border-b border-white/[0.06] app-drag-region select-none"
    >
      {/* Brand + Status */}
      <div className="flex items-center gap-2 min-w-0">
        <img
          src={appIcon}
          alt="Exilium Switch"
          className="w-[18px] h-[18px] rounded-[5px] object-contain shrink-0"
          draggable={false}
        />
        <span className="text-[12.5px] font-semibold tracking-tight text-zinc-100 truncate">
          Exilium Switch
        </span>
        {isDev && (
          <span className="px-1.5 py-[1px] rounded text-[9.5px] font-mono font-semibold tracking-wider uppercase bg-white/[0.09] text-zinc-300 border border-white/[0.14]">
            DEV
          </span>
        )}
        <GemDot
          tone={isVpnRunning ? 'emerald' : 'neutral'}
          size="xs"
          aria-label={isVpnRunning ? 'VPN подключён' : 'VPN отключён'}
          className="ml-0.5"
        />
      </div>

      {/* Actions & Native-style Window Controls */}
      <div className="flex items-center app-no-drag">
        <button
          type="button"
          onClick={onOpenDiagnosis}
          title="Диагностика устройства"
          aria-label="Диагностика устройства"
          className="h-7 w-7 mr-0.5 rounded-lg inline-flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.08] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40"
        >
          <Stethoscope className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onOpenUpdates}
          title={hasUpdateBadge ? 'Доступно обновление' : 'Центр обновлений'}
          aria-label="Центр обновлений"
          className="relative h-7 w-7 mr-1.5 rounded-lg inline-flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.08] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40"
        >
          <Download className="w-3.5 h-3.5" />
          {hasUpdateBadge && (
            <GemDot tone="amber" size="xs" className="absolute top-1 right-1" />
          )}
        </button>

        <div className="h-3.5 w-px bg-white/[0.09] mr-1" />

        <button
          type="button"
          onClick={() => window.electronAPI?.minimizeWindow?.()}
          title="Свернуть"
          aria-label="Свернуть окно"
          className="h-8 w-9 rounded-md inline-flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.08] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => window.electronAPI?.toggleMaximizeWindow?.()}
          title={isMaximized ? 'Восстановить' : 'Развернуть'}
          aria-label={isMaximized ? 'Восстановить окно' : 'Развернуть окно'}
          className="h-8 w-9 rounded-md inline-flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.08] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40"
        >
          {isMaximized ? (
            <Copy className="w-3 h-3 rotate-90" />
          ) : (
            <Square className="w-3 h-3" />
          )}
        </button>

        <button
          type="button"
          onClick={() => window.electronAPI?.closeWindow?.()}
          title="Закрыть"
          aria-label="Закрыть окно"
          className={cn(
            'h-8 w-9 rounded-md inline-flex items-center justify-center text-zinc-400 transition-colors',
            'hover:bg-[#c42b1c]/90 hover:text-white',
            'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40'
          )}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </header>
  )
}
