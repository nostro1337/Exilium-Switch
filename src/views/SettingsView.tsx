import { useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Check,
  Download,
  FolderSearch,
  Globe,
  Info,
  Monitor,
  RotateCcw,
  Shield,
  Snowflake
} from 'lucide-react'
import type { AppSettings } from '../../shared/types'
import { formatTimezoneLabel } from '../lib/timezones'
import { cn } from '../lib/cn'
import { GemDot } from '../components/ui/GemDot'
import { GlassCard } from '../components/ui/GlassCard'
import { GlassButton } from '../components/ui/GlassButton'
import { FluentSwitch } from '../components/ui/FluentSwitch'
import { TimezoneCombobox } from '../components/ui/TimezoneCombobox'
import { useToast } from '../components/ui/ToastProvider'

interface SettingsViewProps {
  settings: AppSettings
  currentVersion: string
  hasUpdateBadge: boolean
  onUpdateSettings: (partial: Partial<AppSettings>) => Promise<AppSettings | undefined>
  onOpenUpdates: () => void
}

export function SettingsView({
  settings,
  currentVersion,
  hasUpdateBadge,
  onUpdateSettings,
  onOpenUpdates
}: SettingsViewProps) {
  const { notify } = useToast()
  const [savedBadge, setSavedBadge] = useState(false)
  const [detectingTz, setDetectingTz] = useState(false)
  const [pickingZapret, setPickingZapret] = useState(false)
  const [isScrolled, setIsScrolled] = useState(false)
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const triggerSavedIndicator = () => {
    setSavedBadge(true)
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current)
    savedTimerRef.current = setTimeout(() => setSavedBadge(false), 1800)
  }

  const patch = async (partial: Partial<AppSettings>) => {
    await onUpdateSettings(partial)
    triggerSavedIndicator()
  }

  const handleDetectTimezone = async () => {
    setDetectingTz(true)
    try {
      const res = await window.electronAPI?.detectSystemTimezone?.()
      if (res?.success && res.timezone) {
        await patch({ realZone: res.timezone })
        notify('Часовой пояс определён', {
          variant: 'success',
          description: formatTimezoneLabel(res.timezone)
        })
      } else {
        notify('Не удалось определить часовой пояс', {
          variant: 'warn',
          description: res?.error
        })
      }
    } finally {
      setDetectingTz(false)
    }
  }

  const handlePickZapret = async () => {
    setPickingZapret(true)
    try {
      const res = await window.electronAPI?.pickZapretScript?.()
      if (res?.success && res.path) {
        triggerSavedIndicator()
        notify('Скрипт Zapret выбран', {
          variant: 'success',
          description: res.path
        })
      } else if (res && !res.canceled && res.error) {
        notify('Ошибка выбора файла', { variant: 'error', description: res.error })
      }
    } finally {
      setPickingZapret(false)
    }
  }

  const handleResetZapretPath = async () => {
    await patch({ zapretScriptPath: '' })
    notify('Включён автопоиск Zapret', { variant: 'info' })
  }

  return (
    <div className="h-full w-full max-w-[920px] mx-auto flex flex-col relative overflow-hidden">
      {/* Scrollable Settings Container with Frosted Sticky Header + Soft Edge Fade */}
      <div
        onScroll={(e) => setIsScrolled(e.currentTarget.scrollTop > 8)}
        className="flex-1 overflow-y-auto px-4 pb-4"
      >
        {/* Sticky Blurred Header */}
        <div
          data-scrolled={isScrolled}
          className={cn(
            'sticky top-0 z-20 -mx-4 px-4 pt-3 pb-2.5 flex items-center justify-between gap-2 transition-all duration-200',
            isScrolled
              ? 'sticky-glass-header border-b border-white/[0.08] shadow-[0_8px_20px_rgba(0,0,0,0.32)]'
              : 'bg-transparent border-b border-transparent'
          )}
        >
          <div>
            <h1 className="text-[15px] font-semibold text-white tracking-tight">Настройки</h1>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              Изменения сохраняются автоматически
            </p>
          </div>

          <AnimatePresence>
            {savedBadge && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.08] border border-white/[0.14] text-[11px] text-zinc-200"
              >
                <Check className="w-3 h-3 text-emerald-400" />
                <span>Сохранено</span>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="pt-2 grid grid-cols-1 gap-3 min-[820px]:grid-cols-2 min-[820px]:items-start">
          {/* Section 1: System & Startup */}
          <GlassCard padding="md" className="space-y-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
              <Monitor className="w-3.5 h-3.5 text-zinc-400" />
              <span>Система и запуск Windows</span>
            </div>

            <div className="space-y-3 divide-y divide-white/[0.06]">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[12.5px] font-medium text-zinc-100">Автозапуск с Windows</div>
                  <div className="text-[11px] text-zinc-500">
                    Автоматический запуск при входе в систему
                  </div>
                </div>
                <FluentSwitch
                  aria-label="Автозапуск с Windows"
                  checked={Boolean(settings.autoStart)}
                  onChange={(v) => void patch({ autoStart: v })}
                />
              </div>

              <div className="pt-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[12.5px] font-medium text-zinc-100">Запускать свёрнутым</div>
                  <div className="text-[11px] text-zinc-500">
                    Сразу в системный трей без открытия окна
                  </div>
                </div>
                <FluentSwitch
                  aria-label="Запускать свёрнутым в трей"
                  checked={Boolean(settings.startMinimized)}
                  onChange={(v) => void patch({ startMinimized: v })}
                />
              </div>

              <div className="pt-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[12.5px] font-medium text-zinc-100">Сворачивать при закрытии</div>
                  <div className="text-[11px] text-zinc-500">
                    Кнопка «×» прячет окно в трей вместо выхода
                  </div>
                </div>
                <FluentSwitch
                  aria-label="Сворачивать в трей при закрытии"
                  checked={Boolean(settings.minimizeToTray)}
                  onChange={(v) => void patch({ minimizeToTray: v })}
                />
              </div>

              <div className="pt-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[12.5px] font-medium text-zinc-100">Системные уведомления</div>
                  <div className="text-[11px] text-zinc-500">
                    Показывать уведомления Windows о подключении и обновлениях
                  </div>
                </div>
                <FluentSwitch
                  aria-label="Системные уведомления Windows"
                  checked={settings.notificationsEnabled !== false}
                  onChange={(v) => void patch({ notificationsEnabled: v })}
                />
              </div>
            </div>
          </GlassCard>

          {/* Section 2: Защита (часовые пояса) */}
          <GlassCard padding="md" className="space-y-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
              <Globe className="w-3.5 h-3.5 text-zinc-400" />
              <span>Защита (часовые пояса)</span>
            </div>

            <div className="space-y-3.5">
              <TimezoneCombobox
                label="Ваш часовой пояс"
                description="Возвращается автоматически при отключении VPN"
                value={settings.realZone}
                onChange={(tz) => void patch({ realZone: tz })}
                onDetect={handleDetectTimezone}
                detecting={detectingTz}
              />

              <TimezoneCombobox
                label="Часовой пояс защиты по умолчанию"
                description="Применяется в режиме «Дом» (для профилей США и других стран подбирается автоматически)"
                value={settings.fakeZone}
                onChange={(tz) => void patch({ fakeZone: tz })}
              />
            </div>
          </GlassCard>

          {/* Section 3: Совместимость с Zapret */}
          <GlassCard padding="md" className="space-y-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
              <Shield className="w-3.5 h-3.5 text-zinc-400" />
              <span>Совместимость с Zapret</span>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[12.5px] font-medium text-zinc-100">Автопауза Zapret</div>
                <div className="text-[11px] text-zinc-500">
                  Временно приостанавливать Zapret на время VPN и возвращать после
                </div>
              </div>
              <FluentSwitch
                aria-label="Автопауза Zapret при включении VPN"
                checked={settings.coexistWithZapret !== false}
                onChange={(v) => void patch({ coexistWithZapret: v })}
              />
            </div>

            <div className="pt-2.5 border-t border-white/[0.06] space-y-2">
              <div className="text-[11.5px] font-medium text-zinc-300">
                Файл запуска Zapret (.bat)
              </div>
              <div
                title={settings.zapretScriptPath || 'Автоматический поиск папки Zapret'}
                className="px-2.5 py-2 rounded-[10px] bg-white/[0.03] border border-white/[0.08] text-[11px] font-mono text-zinc-400 truncate select-text"
              >
                {settings.zapretScriptPath ? settings.zapretScriptPath : 'Автопоиск в стандартных папках Zapret'}
              </div>
              <div className="flex items-center gap-2">
                <GlassButton
                  variant="secondary"
                  size="xs"
                  loading={pickingZapret}
                  onClick={() => void handlePickZapret()}
                >
                  {!pickingZapret && <FolderSearch className="w-3.5 h-3.5" />}
                  <span>Выбрать .bat</span>
                </GlassButton>
                {settings.zapretScriptPath && (
                  <GlassButton
                    variant="ghost"
                    size="xs"
                    onClick={() => void handleResetZapretPath()}
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Сбросить</span>
                  </GlassButton>
                )}
              </div>
            </div>
          </GlassCard>

          {/* Section 4: Визуал */}
          <GlassCard padding="md" className="space-y-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
              <Snowflake className="w-3.5 h-3.5 text-zinc-400" />
              <span>Визуал</span>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[12.5px] font-medium text-zinc-100">Зимнее настроение</div>
                <div className="text-[11px] text-zinc-500">
                  Мягкий снегопад и снежная шапка на нижней панели
                </div>
              </div>
              <FluentSwitch
                aria-label="Зимнее настроение"
                checked={settings.winterTheme !== false}
                onChange={(v) => void patch({ winterTheme: v })}
              />
            </div>
          </GlassCard>

          {/* Section 5: About & Updates */}
          <GlassCard padding="md" className="space-y-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
              <Info className="w-3.5 h-3.5 text-zinc-400" />
              <span>О приложении</span>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-[13px] font-semibold text-white">Exilium Switch</div>
                <div className="text-[11px] font-mono text-zinc-400 mt-0.5">
                  Версия v{currentVersion} • by Nostro
                </div>
              </div>

              <GlassButton variant="secondary" size="sm" onClick={onOpenUpdates}>
                <Download className="w-3.5 h-3.5" />
                <span>Обновления</span>
                {hasUpdateBadge && <GemDot tone="amber" size="xs" />}
              </GlassButton>
            </div>
          </GlassCard>
        </div>
      </div>

      {/* Subtle bottom scroll dissolve veil */}
      <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-5 bg-gradient-to-t from-[#09090b]/80 to-transparent" />
    </div>
  )
}
