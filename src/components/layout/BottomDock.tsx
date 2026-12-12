import { motion } from 'framer-motion'
import { Home, Layers, Settings, Terminal } from 'lucide-react'
import { GemDot } from '../ui/GemDot'
import { SnowCap } from '../ui/WinterAtmosphere'
import { cn } from '../../lib/cn'

export type AppTab = 'home' | 'profiles' | 'logs' | 'settings'

interface BottomDockProps {
  activeTab: AppTab
  onSelectTab: (tab: AppTab) => void
  unreadErrors: number
  winterTheme?: boolean
}

const NAV_ITEMS: Array<{
  id: AppTab
  label: string
  shortcut: string
  Icon: typeof Home
}> = [
  { id: 'home', label: 'Главная', shortcut: 'Ctrl+1', Icon: Home },
  { id: 'profiles', label: 'Профили', shortcut: 'Ctrl+2', Icon: Layers },
  { id: 'logs', label: 'Логи', shortcut: 'Ctrl+3', Icon: Terminal },
  { id: 'settings', label: 'Настройки', shortcut: 'Ctrl+4', Icon: Settings }
]

export function BottomDock({ activeTab, onSelectTab, unreadErrors, winterTheme = false }: BottomDockProps) {
  return (
    <nav
      aria-label="Основная навигация"
      className="shrink-0 px-4 pb-3.5 pt-2 flex justify-center z-30"
    >
      <div className="relative glass-elevated rounded-2xl p-1.5 inline-flex items-center gap-1 w-full max-w-[420px]">
        {winterTheme && <SnowCap />}
        {NAV_ITEMS.map(({ id, label, shortcut, Icon }) => {
          const isActive = activeTab === id
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-label={label}
              title={`${label} (${shortcut})`}
              onClick={() => onSelectTab(id)}
              className={cn(
                'relative flex-1 h-10 rounded-[12px] inline-flex items-center justify-center gap-1.5 px-2 transition-colors duration-150',
                'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40',
                isActive ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
              )}
            >
              {isActive && (
                <motion.span
                  layoutId="bottom-dock-pill"
                  transition={{ type: 'spring', stiffness: 460, damping: 35 }}
                  className="absolute inset-0 rounded-[12px] bg-white/[0.12] border border-white/[0.18] shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_4px_14px_rgba(0,0,0,0.35)]"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-1.5">
                <span className="relative">
                  <Icon className="w-[15px] h-[15px]" />
                  {id === 'logs' && unreadErrors > 0 && !isActive && (
                    <GemDot
                      tone="rose"
                      size="xs"
                      aria-label={`Новых ошибок: ${unreadErrors}`}
                      className="absolute -top-1 -right-1.5"
                    />
                  )}
                </span>
                <span className="text-[11.5px] font-medium tracking-tight">{label}</span>
              </span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}
