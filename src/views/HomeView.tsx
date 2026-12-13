import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Briefcase,
  Check,
  ChevronDown,
  ChevronRight,
  Gauge,
  Globe,
  Home,
  Loader2,
  MapPinOff,
  Power,
  RefreshCw,
  Shield,
  ShieldCheck,
  Square,
  Zap
} from 'lucide-react'
import type {
  AppMode,
  AppSettings,
  ConfigProfile,
  ServiceCheckItem,
  ServicesHealthResult,
  SpeedtestProgress,
  SpeedtestResult,
  VpnStatus
} from '../../shared/types'
import {
  formatTimezoneCompact,
  formatTimezoneShort,
  getExpectedZoneForProfile
} from '../lib/timezones'
import { formatProfileCompactName, formatProfileDisplay } from '../../shared/profile-display'
import { cn } from '../lib/cn'
import { GemDot, type GemTone } from '../components/ui/GemDot'
import { GlassCard } from '../components/ui/GlassCard'
import { GlassButton } from '../components/ui/GlassButton'
import { SegmentedControl } from '../components/ui/SegmentedControl'
import { FluentDialog } from '../components/ui/FluentDialog'
import { useToast } from '../components/ui/ToastProvider'

interface HomeViewProps {
  status: VpnStatus
  settings: AppSettings
  currentMode: AppMode
  profiles: ConfigProfile[]
  isToggling: boolean
  isSwitchingMode: boolean
  speedtestProgress: SpeedtestProgress
  speedtestResult: SpeedtestResult | null
  speedtestRunning: boolean
  servicesHealth?: ServicesHealthResult | null
  servicesChecking?: boolean
  onToggleVpn: () => Promise<{ success: boolean; isRunning: boolean; error?: string } | undefined>
  onSwitchMode: (mode: AppMode) => Promise<{ success: boolean; mode: AppMode; error?: string } | undefined>
  onSelectProfile: (profileId: string) => Promise<{ success: boolean; error?: string } | undefined>
  onRunSpeedtest: () => Promise<void>
  onCancelSpeedtest: () => Promise<void>
  onCheckServices?: () => Promise<ServicesHealthResult | null>
  onOpenProfilesTab: () => void
  onOpenDiagnosis: () => void
}

const DEFAULT_SERVICES: ServiceCheckItem[] = [
  { id: 'youtube', name: 'YouTube', status: 'idle', latencyMs: null },
  { id: 'gemini', name: 'Gemini', status: 'idle', latencyMs: null },
  { id: 'chatgpt', name: 'ChatGPT', status: 'idle', latencyMs: null },
  { id: 'discord', name: 'Discord', status: 'idle', latencyMs: null }
]

function formatUptime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds))
  const h = Math.floor(safe / 3600)
  const m = Math.floor((safe % 3600) / 60)
  const s = safe % 60
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':')
}

function serviceTone(item: ServiceCheckItem, isChecking: boolean): GemTone {
  if (isChecking) return 'amber'
  if (item.status === 'ok') return 'emerald'
  if (item.status === 'blocked') return 'amber'
  if (item.status === 'unreachable') return 'rose'
  return 'neutral'
}

function serviceMetaLabel(item: ServiceCheckItem, isChecking: boolean): string {
  if (isChecking) return '...'
  if (item.status === 'ok') {
    return item.latencyMs != null ? `${item.latencyMs} мс` : 'ОК'
  }
  if (item.status === 'blocked') return 'Регион'
  if (item.status === 'unreachable') return 'Нет ответа'
  return '—'
}

export function HomeView({
  status,
  settings,
  currentMode,
  profiles,
  isToggling,
  isSwitchingMode,
  speedtestProgress,
  speedtestResult,
  speedtestRunning,
  servicesHealth = null,
  servicesChecking = false,
  onToggleVpn,
  onSwitchMode,
  onSelectProfile,
  onRunSpeedtest,
  onCancelSpeedtest,
  onCheckServices,
  onOpenProfilesTab,
  onOpenDiagnosis
}: HomeViewProps) {
  const { notify } = useToast()
  const [profileMenuOpen, setProfileMenuOpen] = useState(false)
  const [shieldDetailOpen, setShieldDetailOpen] = useState(false)
  const [selectingProfileId, setSelectingProfileId] = useState<string | null>(null)
  const [pendingModeSwitch, setPendingModeSwitch] = useState<AppMode | null>(null)
  const [pendingProfileSwitch, setPendingProfileSwitch] = useState<ConfigProfile | null>(null)
  const profilePopoverRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!profileMenuOpen) return
    const handleOutside = (e: MouseEvent) => {
      if (profilePopoverRef.current && !profilePopoverRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false)
      }
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setProfileMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    window.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      window.removeEventListener('keydown', handleKey)
    }
  }, [profileMenuOpen])

  const modeProfiles = useMemo(
    () => profiles.filter((p) => !p.mode || p.mode === currentMode),
    [profiles, currentMode]
  )

  const activeProfile = useMemo(() => {
    if (status.activeProfileId) {
      const byId = modeProfiles.find((p) => p.id === status.activeProfileId)
      if (byId) return byId
    }
    return modeProfiles.find((p) => p.isActive) || modeProfiles[0] || null
  }, [modeProfiles, status.activeProfileId])

  const rawProfileName = activeProfile?.name || (status.appMode === currentMode ? status.activeProfileName : '') || ''
  const profileDisplay = useMemo(
    () =>
      activeProfile
        ? formatProfileDisplay(activeProfile)
        : rawProfileName
          ? formatProfileDisplay({ name: rawProfileName })
          : null,
    [activeProfile, rawProfileName]
  )

  const expectedFakeZone = useMemo(
    () => getExpectedZoneForProfile(rawProfileName, settings.fakeZone),
    [rawProfileName, settings.fakeZone]
  )

  const protectionState = useMemo(() => {
    if (currentMode === 'office') {
      return {
        title: 'Обычный доступ',
        subtitle: status.isRunning ? 'Рабочая сеть и VPN активны' : 'Корпоративная сеть напрямую',
        tone: (status.isRunning ? 'emerald' : 'neutral') as GemTone,
        zoneLabel: formatTimezoneCompact(status.currentZone || settings.realZone),
        geoSummary: 'Без смены часового пояса',
        geoDetail: 'Не изменяется в режиме «Офис»'
      }
    }

    const currentLower = (status.currentZone || '').toLowerCase()
    const expectedLower = expectedFakeZone.toLowerCase()
    const isZoneSpoofed =
      status.isRunning &&
      (currentLower === expectedLower ||
        (currentLower !== (settings.realZone || '').toLowerCase() && currentLower.length > 0))
    const isGeoBlocked = status.lfsvcStatus === 'Stopped'

    if (status.isRunning) {
      return {
        title: formatTimezoneShort(status.currentZone || expectedFakeZone),
        subtitle: isZoneSpoofed && isGeoBlocked ? 'Пояс, гео и DNS скрыты' : 'Соединение защищено',
        tone: (isZoneSpoofed ? 'emerald' : 'amber') as GemTone,
        zoneLabel: formatTimezoneCompact(status.currentZone || expectedFakeZone),
        geoSummary: isGeoBlocked ? 'Геолокация выключена' : 'Геолокация активна',
        geoDetail: isGeoBlocked ? 'Выключена' : 'Активна'
      }
    }

    return {
      title: 'Готово',
      subtitle: formatTimezoneShort(status.currentZone || settings.realZone),
      tone: 'neutral' as GemTone,
      zoneLabel: formatTimezoneCompact(status.currentZone || settings.realZone),
      geoSummary: 'Обычный режим',
      geoDetail: status.lfsvcStatus === 'Running' ? 'Включена' : 'Выключена'
    }
  }, [currentMode, status.isRunning, status.currentZone, status.lfsvcStatus, expectedFakeZone, settings.realZone])

  const isBusy = isToggling || isSwitchingMode || Boolean(selectingProfileId)
  // Power Orb only enters busy/reconnecting animation when toggling OR switching mode/profile WHILE VPN is active
  const isOrbBusy = isToggling || (status.isRunning && (isSwitchingMode || Boolean(selectingProfileId)))

  const orbStatusLabel =
    status.isRunning && isSwitchingMode
      ? 'Переключение...'
      : isToggling
        ? status.isRunning
          ? 'Отключение...'
          : 'Подключение...'
        : status.isRunning
          ? 'Защищён'
          : 'Отключён'

  const orbGemTone: GemTone = isOrbBusy
    ? 'amber'
    : status.isRunning
      ? 'emerald'
      : 'neutral'

  const handleToggleClick = async () => {
    if (isBusy) return
    const res = await onToggleVpn()
    if (res && !res.success) {
      notify('Не удалось переключить VPN', {
        variant: 'error',
        description: res.error || 'Проверьте профиль и журнал событий.'
      })
    }
  }

  const performModeSwitch = async (nextMode: AppMode) => {
    const wasRunning = status.isRunning
    const res = await onSwitchMode(nextMode)
    const label = nextMode === 'office' ? 'Офис' : 'Дом'
    if (res?.success) {
      notify(
        wasRunning ? `Режим переключён: ${label}` : `Выбран режим: ${label}`,
        {
          variant: 'success',
          description: wasRunning ? 'Соединение перезапущено в новом режиме.' : undefined
        }
      )
    } else if (res) {
      notify('Ошибка смены режима', {
        variant: 'error',
        description: res.error || 'Не удалось переключить режим.'
      })
    }
  }

  const handleModeChange = (nextMode: AppMode) => {
    if (nextMode === currentMode || isBusy) return
    if (status.isRunning) {
      setPendingModeSwitch(nextMode)
      return
    }
    void performModeSwitch(nextMode)
  }

  const performProfileSwitch = async (profile: ConfigProfile) => {
    setSelectingProfileId(profile.id)
    try {
      const res = await onSelectProfile(profile.id)
      const compactName = formatProfileCompactName(profile.name)
      if (res?.success) {
        notify(`Профиль: ${compactName}`, {
          variant: 'success',
          description: status.isRunning ? 'Соединение переключено на новый профиль.' : undefined
        })
      } else if (res) {
        notify('Не удалось выбрать профиль', {
          variant: 'error',
          description: res.error
        })
      }
    } finally {
      setSelectingProfileId(null)
      setProfileMenuOpen(false)
    }
  }

  const handleQuickProfileSelect = (profile: ConfigProfile) => {
    if (profile.isActive || selectingProfileId) {
      setProfileMenuOpen(false)
      return
    }
    if (status.isRunning) {
      setProfileMenuOpen(false)
      setPendingProfileSwitch(profile)
      return
    }
    void performProfileSwitch(profile)
  }

  const pingValue = speedtestRunning
    ? speedtestProgress.pingMs
    : speedtestResult?.pingMs ?? speedtestProgress.pingMs
  const downValue = speedtestRunning
    ? speedtestProgress.downloadMbps
    : speedtestResult?.downloadMbps ?? speedtestProgress.downloadMbps
  const upValue = speedtestRunning
    ? speedtestProgress.uploadMbps
    : speedtestResult?.uploadMbps ?? speedtestProgress.uploadMbps

  const speedStageLabel =
    speedtestProgress.stage === 'ping'
      ? 'Пинг...'
      : speedtestProgress.stage === 'download'
        ? 'Загрузка...'
        : speedtestProgress.stage === 'upload'
          ? 'Отдача...'
          : 'Замер...'

  const serviceItems = servicesHealth?.services ?? DEFAULT_SERVICES
  const exitLabel =
    servicesHealth?.exitCountryName && servicesHealth?.exitCountryCode
      ? `${servicesHealth.exitCountryName} · ${servicesHealth.exitCountryCode}`
      : null

  return (
    <div className="h-full w-full max-w-[980px] mx-auto px-4 pt-2.5 pb-1.5 flex flex-col min-[820px]:grid min-[820px]:grid-cols-12 min-[820px]:gap-5 min-[820px]:items-center">
      {/* LEFT / PRIMARY COLUMN: Mode Switch + Quick Profile + Power Orb */}
      <section className="flex-1 min-h-0 flex flex-col items-center justify-between min-[820px]:col-span-6 min-[820px]:h-full min-[820px]:justify-center min-[820px]:gap-7">
        {/* Top Controls: Mode Segmented + Active Profile Quick-Switcher */}
        <div className="w-full min-[820px]:max-w-[380px] flex flex-col items-center gap-2">
          <SegmentedControl<AppMode>
            layoutId="home-mode-pill"
            aria-label="Режим работы"
            value={currentMode}
            disabled={isBusy}
            onChange={handleModeChange}
            className="w-full"
            options={[
              { value: 'home', label: 'Дом', icon: <Home className="w-3.5 h-3.5" /> },
              { value: 'office', label: 'Офис', icon: <Briefcase className="w-3.5 h-3.5" /> }
            ]}
          />

          {/* Quick Profile Chip + Popover */}
          <div ref={profilePopoverRef} className="relative w-full">
            <button
              type="button"
              aria-expanded={profileMenuOpen}
              aria-haspopup="listbox"
              aria-label="Быстрый выбор профиля"
              onClick={() => setProfileMenuOpen((v) => !v)}
              className={cn(
                'w-full h-9 px-3 rounded-fluent flex items-center justify-between gap-2 transition-all',
                'bg-white/[0.04] hover:bg-white/[0.075] border border-white/[0.085] hover:border-white/[0.16]',
                'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40',
                profileMenuOpen && 'bg-white/[0.08] border-white/[0.2]'
              )}
            >
              <div className="flex items-center gap-2 min-w-0">
                <GemDot tone={activeProfile ? (status.isRunning ? 'emerald' : 'neutral') : 'amber'} size="xs" />
                <span className="text-[12px] font-medium text-zinc-100 truncate">
                  {profileDisplay ? profileDisplay.title : 'Профиль не выбран'}
                </span>
                {profileDisplay?.subtitle && (
                  <span className="text-[11px] text-zinc-500 truncate hidden min-[400px]:inline">
                    · {profileDisplay.subtitle}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {profileDisplay?.regionCode && (
                  <span className="px-1.5 py-[1px] rounded text-[9.5px] font-mono text-zinc-300 bg-white/[0.06] border border-white/[0.08]">
                    {profileDisplay.regionCode}
                  </span>
                )}
                <ChevronDown
                  className={cn(
                    'w-3.5 h-3.5 text-zinc-400 transition-transform duration-150',
                    profileMenuOpen && 'rotate-180'
                  )}
                />
              </div>
            </button>

            <AnimatePresence>
              {profileMenuOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 4, scale: 0.98 }}
                  transition={{ duration: 0.14 }}
                  className="absolute left-0 right-0 top-full mt-1.5 z-40 rounded-fluent-lg glass-elevated overflow-hidden"
                >
                  <div className="px-3 py-2 border-b border-white/[0.07] flex items-center justify-between">
                    <span className="text-[10.5px] font-medium uppercase tracking-wider text-zinc-400">
                      Профили · {currentMode === 'office' ? 'Офис' : 'Дом'}
                    </span>
                    <span className="text-[10.5px] font-mono text-zinc-500">{modeProfiles.length}</span>
                  </div>

                  <div role="listbox" className="max-h-48 overflow-y-auto p-1.5 space-y-0.5">
                    {modeProfiles.length === 0 ? (
                      <div className="px-3 py-4 text-center">
                        <p className="text-xs text-zinc-400">Нет профилей для этого режима</p>
                        <GlassButton
                          variant="secondary"
                          size="xs"
                          className="mt-2"
                          onClick={() => {
                            setProfileMenuOpen(false)
                            onOpenProfilesTab()
                          }}
                        >
                          Добавить профиль
                        </GlassButton>
                      </div>
                    ) : (
                      modeProfiles.map((p) => {
                        const isSelecting = selectingProfileId === p.id
                        const formatted = formatProfileDisplay(p)
                        return (
                          <button
                            key={p.id}
                            type="button"
                            role="option"
                            aria-selected={Boolean(p.isActive)}
                            disabled={Boolean(selectingProfileId)}
                            onClick={() => handleQuickProfileSelect(p)}
                            className={cn(
                              'w-full px-2.5 py-2 rounded-[10px] flex items-center justify-between gap-2 text-left transition-colors',
                              p.isActive
                                ? 'bg-white/[0.11] text-white'
                                : 'text-zinc-300 hover:bg-white/[0.06] hover:text-white'
                            )}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-medium truncate">{formatted.title}</div>
                              {formatted.subtitle && (
                                <div className="text-[10.5px] text-zinc-400 truncate mt-0.5">
                                  {formatted.subtitle}
                                </div>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {formatted.regionCode && (
                                <span className="px-1.5 py-[1px] rounded text-[9px] font-mono text-zinc-400 bg-white/[0.05]">
                                  {formatted.regionCode}
                                </span>
                              )}
                              {isSelecting ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-300" />
                              ) : p.isActive ? (
                                <Check className="w-3.5 h-3.5 text-white" />
                              ) : null}
                            </div>
                          </button>
                        )
                      })
                    )}
                  </div>

                  <div className="p-1.5 border-t border-white/[0.07] bg-white/[0.02]">
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false)
                        onOpenProfilesTab()
                      }}
                      className="w-full h-7 px-2.5 rounded-lg flex items-center justify-between text-[11px] text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors"
                    >
                      <span>Управление профилями</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Center Hero Glass Power Orb */}
        <div className="my-auto min-[820px]:my-0 py-1.5 flex flex-col items-center">
          <div className="relative flex items-center justify-center">
            {/* Subtle outer monochrome ambient ring */}
            <motion.div
              initial={{ scale: 1, opacity: 0.06 }}
              animate={{
                scale: status.isRunning ? [1, 1.06, 1] : 1,
                opacity: status.isRunning ? [0.22, 0.42, 0.22] : isOrbBusy ? 0.28 : 0.06
              }}
              transition={{
                duration: status.isRunning ? 3.6 : 0.4,
                repeat: status.isRunning ? Infinity : 0,
                ease: 'easeInOut'
              }}
              className="absolute w-[166px] h-[166px] min-[820px]:w-[184px] min-[820px]:h-[184px] rounded-full border border-white/25 pointer-events-none"
            />

            <div className="absolute w-[150px] h-[150px] min-[820px]:w-[166px] min-[820px]:h-[166px] rounded-full border border-white/[0.08] pointer-events-none" />

            <motion.button
              type="button"
              aria-label={status.isRunning ? 'Отключить VPN' : 'Включить VPN'}
              aria-pressed={status.isRunning}
              disabled={isOrbBusy}
              whileHover={{ scale: isOrbBusy ? 1 : 1.028 }}
              whileTap={{ scale: isOrbBusy ? 1 : 0.965 }}
              onClick={() => void handleToggleClick()}
              className={cn(
                'relative w-[134px] h-[134px] min-[820px]:w-[148px] min-[820px]:h-[148px] rounded-full flex items-center justify-center transition-all duration-300',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 focus-visible:ring-offset-4 focus-visible:ring-offset-transparent',
                'disabled:cursor-wait',
                status.isRunning
                  ? 'bg-gradient-to-b from-white/[0.20] via-white/[0.10] to-white/[0.04] border border-white/[0.36] shadow-orb-on'
                  : 'bg-gradient-to-b from-white/[0.085] via-white/[0.03] to-black/50 border border-white/[0.13] hover:border-white/[0.24] shadow-orb-off'
              )}
            >
              {/* Inner glass rim */}
              <span className="absolute inset-[6px] rounded-full border border-white/[0.08] pointer-events-none" />

              {/* Subtle sweeping rim arc while connecting/switching active tunnel */}
              {isOrbBusy && (
                <svg
                  aria-hidden="true"
                  data-testid="orb-busy-spinner"
                  viewBox="0 0 120 120"
                  className="absolute inset-[3px] w-[calc(100%-6px)] h-[calc(100%-6px)] animate-spin pointer-events-none"
                  style={{ animationDuration: '1.15s' }}
                >
                  <circle
                    cx="60"
                    cy="60"
                    r="56"
                    fill="none"
                    stroke="rgba(255,255,255,0.58)"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeDasharray="78 274"
                  />
                </svg>
              )}

              <Power
                className={cn(
                  'w-11 h-11 min-[820px]:w-12 min-[820px]:h-12 transition-all duration-300',
                  isOrbBusy
                    ? 'text-zinc-300 opacity-70 scale-95'
                    : status.isRunning
                      ? 'text-white drop-shadow-[0_0_14px_rgba(255,255,255,0.55)]'
                      : 'text-zinc-400 group-hover:text-zinc-200'
                )}
                strokeWidth={1.65}
              />
            </motion.button>
          </div>

          {/* Clean Monochrome Status Capsule */}
          <div className="mt-3.5 h-7 flex items-center justify-center">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.045] border border-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
              <GemDot tone={orbGemTone} size="xs" pulse={isOrbBusy} />
              <span data-testid="orb-status-label" className="text-[11.5px] font-medium tracking-tight text-zinc-200">
                {orbStatusLabel}
              </span>
              {status.isRunning && !isOrbBusy && (
                <>
                  <span className="text-zinc-600">·</span>
                  <span
                    data-testid="vpn-uptime"
                    className="text-[11.5px] font-mono tabular-nums text-zinc-300"
                  >
                    {formatUptime(status.uptimeSeconds)}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* RIGHT / BOTTOM BENTO GRID: Защита + Скорость + Проверка сервисов (+ Диагностика устройства on Maximize) */}
      <section className="w-full shrink-0 pb-0.5 space-y-2 min-[820px]:col-span-6 min-[820px]:space-y-3">
        <div className="grid grid-cols-2 gap-2 min-[820px]:gap-3">
          {/* Bento 1: Защита */}
          <GlassCard
            interactive
            padding="sm"
            onClick={() => setShieldDetailOpen((v) => !v)}
            role="button"
            tabIndex={0}
            aria-expanded={shieldDetailOpen}
            aria-label="Детали защиты"
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                setShieldDetailOpen((v) => !v)
              }
            }}
            className="flex flex-col justify-between min-h-[106px] relative"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 min-w-0">
                {status.isRunning ? (
                  <ShieldCheck className="w-3.5 h-3.5 text-zinc-200 shrink-0" />
                ) : (
                  <Shield className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                )}
                <span className="text-[11px] font-medium text-zinc-400 truncate">
                  Защита
                </span>
              </div>
              <GemDot tone={protectionState.tone} size="xs" />
            </div>

            <div className="mt-1.5">
              <div
                data-testid="shield-region-title"
                className="text-[13.5px] font-semibold text-white truncate leading-tight"
              >
                {protectionState.title}
              </div>
              <div className="text-[10.5px] text-zinc-400 truncate mt-0.5" title={protectionState.subtitle}>
                {protectionState.subtitle}
              </div>
            </div>

            <div className="mt-2 pt-1.5 border-t border-white/[0.06] flex items-center justify-between text-[10px] text-zinc-400">
              <span className="inline-flex items-center gap-1 truncate">
                <MapPinOff className="w-3 h-3 shrink-0 text-zinc-500" />
                <span className="truncate">{protectionState.geoSummary}</span>
              </span>
              <span className="text-zinc-500 font-mono shrink-0 ml-1">
                {shieldDetailOpen ? '−' : '+'}
              </span>
            </div>

            <AnimatePresence>
              {shieldDetailOpen && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.16 }}
                  className="overflow-hidden"
                >
                  <div className="mt-1.5 pt-1.5 border-t border-white/[0.07] space-y-1 text-[10px] text-zinc-400">
                    <div className="flex justify-between gap-2">
                      <span className="text-zinc-500 shrink-0">Пояс:</span>
                      <span className="text-zinc-200 truncate">{protectionState.zoneLabel}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-zinc-500 shrink-0">Гео:</span>
                      <span className="text-zinc-200 truncate">{protectionState.geoDetail}</span>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </GlassCard>

          {/* Bento 2: Скорость */}
          <GlassCard padding="sm" className="flex flex-col justify-between min-h-[106px]">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 min-w-0">
                <Gauge className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
                <span className="text-[11px] font-medium text-zinc-400 truncate">
                  Скорость
                </span>
              </div>

              {speedtestRunning ? (
                <button
                  type="button"
                  onClick={() => void onCancelSpeedtest()}
                  aria-label="Остановить проверку скорости"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium bg-white/[0.08] hover:bg-rose-500/20 text-zinc-200 hover:text-rose-200 border border-white/[0.1] transition-colors"
                >
                  <Square className="w-2.5 h-2.5 fill-current" />
                  <span>Стоп</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void onRunSpeedtest()}
                  aria-label="Проверить скорость"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium bg-white/[0.07] hover:bg-white/[0.14] text-zinc-200 border border-white/[0.1] transition-colors"
                >
                  <Zap className="w-2.5 h-2.5" />
                  <span>Проверить</span>
                </button>
              )}
            </div>

            {speedtestRunning ? (
              <div className="my-auto pt-1.5 space-y-1.5">
                <div className="flex items-baseline justify-between gap-1">
                  <span className="text-[10.5px] text-zinc-400">{speedStageLabel}</span>
                  <span
                    data-testid="speedtest-pct"
                    className="text-[10.5px] font-mono tabular-nums text-zinc-200"
                  >
                    {Math.round(speedtestProgress.progressPct)}%
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                  <motion.div
                    className="h-full rounded-full bg-white"
                    initial={false}
                    animate={{ width: `${Math.min(100, Math.max(4, speedtestProgress.progressPct))}%` }}
                    transition={{ duration: 0.2 }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-zinc-400">
                  <span>{pingValue != null ? `${pingValue} мс` : '— мс'}</span>
                  <span className="text-zinc-200">
                    {speedtestProgress.currentSpeedMbps > 0
                      ? `${speedtestProgress.currentSpeedMbps.toFixed(1)} Мбит/с`
                      : '—'}
                  </span>
                </div>
              </div>
            ) : (
              <div className="mt-1.5 space-y-1.5">
                <div className="flex items-baseline justify-between">
                  <span className="text-[10.5px] text-zinc-500">Пинг</span>
                  <span className="text-[13px] font-mono font-semibold tabular-nums text-white">
                    {pingValue != null ? `${pingValue} мс` : '—'}
                  </span>
                </div>
                <div className="pt-1.5 border-t border-white/[0.06] grid grid-cols-2 gap-1 text-[10px] font-mono tabular-nums">
                  <div className="inline-flex items-center gap-1 text-zinc-300 truncate" title="Загрузка (Мбит/с)">
                    <ArrowDown className="w-3 h-3 text-zinc-500 shrink-0" />
                    <span>{downValue != null ? `${downValue.toFixed(1)}` : '—'}</span>
                  </div>
                  <div className="inline-flex items-center justify-end gap-1 text-zinc-300 truncate" title="Отдача (Мбит/с)">
                    <ArrowUp className="w-3 h-3 text-zinc-500 shrink-0" />
                    <span>{upValue != null ? `${upValue.toFixed(1)}` : '—'}</span>
                  </div>
                </div>
              </div>
            )}
          </GlassCard>
        </div>

        {/* Bento 3: Проверка сервисов (Full-width compact bento card) */}
        <GlassCard padding="sm" className="space-y-2" data-testid="services-health-widget">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 min-w-0">
              <Globe className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
              <span className="text-[11px] font-medium text-zinc-300 truncate">
                Проверка сервисов
              </span>
              {exitLabel && (
                <span
                  data-testid="exit-country-badge"
                  className="px-1.5 py-[1px] rounded text-[9.5px] font-medium text-zinc-300 bg-white/[0.06] border border-white/[0.09] truncate"
                >
                  {exitLabel}
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={servicesChecking || !onCheckServices}
              onClick={() => void onCheckServices?.()}
              aria-label="Проверить доступность сервисов"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium bg-white/[0.07] hover:bg-white/[0.14] text-zinc-200 border border-white/[0.1] transition-colors disabled:opacity-50 shrink-0"
            >
              <RefreshCw className={cn('w-2.5 h-2.5', servicesChecking && 'animate-spin')} />
              <span>{servicesChecking ? 'Проверка...' : 'Проверить'}</span>
            </button>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {serviceItems.map((svc) => (
              <div
                key={svc.id}
                title={svc.detail || (svc.status === 'ok' ? 'Доступен' : 'Нажмите «Проверить»')}
                className="px-2 py-1.5 rounded-[10px] bg-white/[0.03] border border-white/[0.06] flex flex-col justify-between gap-1 min-w-0"
              >
                <div className="flex items-center justify-between gap-1 min-w-0">
                  <span className="text-[10.5px] font-medium text-zinc-200 truncate">
                    {svc.name}
                  </span>
                  <GemDot
                    tone={serviceTone(svc, servicesChecking)}
                    size="xs"
                    pulse={servicesChecking}
                  />
                </div>
                <div className="text-[9.5px] font-mono tabular-nums text-zinc-500 truncate">
                  {serviceMetaLabel(svc, servicesChecking)}
                </div>
              </div>
            ))}
          </div>
        </GlassCard>

        {/* Extra Desktop Context Card visible only when expanded/maximized (>= 820px) */}
        <GlassCard padding="sm" className="hidden min-[820px]:flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-[10px] bg-white/[0.06] border border-white/[0.09] flex items-center justify-center text-zinc-300 shrink-0">
              <Activity className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-medium text-zinc-100">Диагностика устройства</div>
              <div className="text-[11px] text-zinc-500 truncate">
                Проверка системы, сети, защиты и авто-исправление проблем
              </div>
            </div>
          </div>
          <GlassButton variant="secondary" size="xs" onClick={onOpenDiagnosis}>
            Открыть
          </GlassButton>
        </GlassCard>
      </section>

      {/* Reconnect Confirmation Dialog: Mode Switch while VPN Active */}
      <FluentDialog
        isOpen={pendingModeSwitch !== null}
        onClose={() => setPendingModeSwitch(null)}
        title="Переподключиться?"
        subtitle={pendingModeSwitch === 'office' ? 'Переход в режим «Офис»' : 'Переход в режим «Дом»'}
        maxWidthClass="max-w-[360px]"
        footer={
          <>
            <GlassButton variant="ghost" size="sm" onClick={() => setPendingModeSwitch(null)}>
              Отмена
            </GlassButton>
            <GlassButton
              variant="primary"
              size="sm"
              onClick={() => {
                const target = pendingModeSwitch
                setPendingModeSwitch(null)
                if (target) void performModeSwitch(target)
              }}
            >
              Переподключить
            </GlassButton>
          </>
        }
      >
        <p className="text-xs text-zinc-300 leading-relaxed">
          Сейчас активно VPN-соединение. Для перехода в режим «{pendingModeSwitch === 'office' ? 'Офис' : 'Дом'}»
          туннель будет кратковременно перезапущен.
        </p>
      </FluentDialog>

      {/* Reconnect Confirmation Dialog: Profile Switch while VPN Active */}
      <FluentDialog
        isOpen={pendingProfileSwitch !== null}
        onClose={() => setPendingProfileSwitch(null)}
        title="Переподключиться?"
        subtitle={pendingProfileSwitch ? formatProfileCompactName(pendingProfileSwitch.name) : undefined}
        maxWidthClass="max-w-[360px]"
        footer={
          <>
            <GlassButton variant="ghost" size="sm" onClick={() => setPendingProfileSwitch(null)}>
              Отмена
            </GlassButton>
            <GlassButton
              variant="primary"
              size="sm"
              onClick={() => {
                const target = pendingProfileSwitch
                setPendingProfileSwitch(null)
                if (target) void performProfileSwitch(target)
              }}
            >
              Переподключить
            </GlassButton>
          </>
        }
      >
        <p className="text-xs text-zinc-300 leading-relaxed">
          Для переключения на профиль «{pendingProfileSwitch ? formatProfileCompactName(pendingProfileSwitch.name) : ''}»
          текущее VPN-соединение будет перезапущено.
        </p>
      </FluentDialog>
    </div>
  )
}
