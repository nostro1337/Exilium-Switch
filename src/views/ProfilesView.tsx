import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Briefcase,
  Check,
  ClipboardPaste,
  FileJson,
  FolderOpen,
  Home,
  Link2,
  Pencil,
  Trash2,
  X
} from 'lucide-react'
import type { AppMode, ConfigProfile } from '../../shared/types'
import { formatProfileCompactName, formatProfileDisplay } from '../../shared/profile-display'
import { useProfiles } from '../hooks/useProfiles'
import { cn } from '../lib/cn'
import { GemDot } from '../components/ui/GemDot'
import { GlassCard } from '../components/ui/GlassCard'
import { GlassButton } from '../components/ui/GlassButton'
import { SegmentedControl } from '../components/ui/SegmentedControl'
import { FluentDialog } from '../components/ui/FluentDialog'
import { useToast } from '../components/ui/ToastProvider'

interface ProfilesViewProps {
  activeAppMode: AppMode
  isVpnRunning: boolean
  onProfilesMutated: () => Promise<void>
}

const SUPPORTED_URI_RE = /^(vless|hysteria2|hy2):\/\//i

export function ProfilesView({
  activeAppMode,
  isVpnRunning,
  onProfilesMutated
}: ProfilesViewProps) {
  const { notify } = useToast()
  const [viewMode, setViewMode] = useState<AppMode>(activeAppMode)
  const {
    profiles,
    loading,
    selectProfile,
    importProfileFile,
    importProfileLink,
    renameProfile,
    deleteProfile,
    clearAllProfiles
  } = useProfiles(viewMode)

  const [manualInputOpen, setManualInputOpen] = useState(false)
  const [uriInput, setUriInput] = useState('')
  const [importing, setImporting] = useState(false)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingName, setEditingName] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [clearDialogOpen, setClearDialogOpen] = useState(false)
  const [pendingSwitchProfile, setPendingSwitchProfile] = useState<ConfigProfile | null>(null)
  const [busyProfileId, setBusyProfileId] = useState<string | null>(null)

  useEffect(() => {
    setViewMode(activeAppMode)
  }, [activeAppMode])

  const handleImportUri = async (rawUri: string) => {
    const trimmed = rawUri.trim()
    if (!SUPPORTED_URI_RE.test(trimmed)) {
      notify('Неподдерживаемая ссылка', {
        variant: 'warn',
        description: 'Скопируйте рабочую ссылку профиля (vless:// или hysteria2://).'
      })
      return
    }
    setImporting(true)
    try {
      const res = await importProfileLink(trimmed)
      if (res?.success) {
        notify('Профиль добавлен', {
          variant: 'success',
          description: res.profile ? formatProfileCompactName(res.profile.name) : undefined
        })
        setUriInput('')
        setManualInputOpen(false)
        await onProfilesMutated()
      } else {
        notify('Не удалось добавить ссылку', {
          variant: 'error',
          description: res?.error || 'Проверьте корректность ссылки.'
        })
      }
    } finally {
      setImporting(false)
    }
  }

  const handleClipboardImport = async () => {
    try {
      const text = await navigator.clipboard.readText()
      if (!text || !text.trim()) {
        setManualInputOpen(true)
        notify('Буфер обмена пуст', {
          variant: 'info',
          description: 'Вставьте ссылку подключения вручную в поле ниже.'
        })
        return
      }
      await handleImportUri(text)
    } catch {
      setManualInputOpen(true)
      notify('Нет доступа к буферу', {
        variant: 'info',
        description: 'Вставьте ссылку в поле ниже.'
      })
    }
  }

  const handleFileImport = async () => {
    setImporting(true)
    try {
      const res = await importProfileFile()
      if (res?.success) {
        notify('Профиль из файла добавлен', {
          variant: 'success',
          description: res.profile ? formatProfileCompactName(res.profile.name) : undefined
        })
        await onProfilesMutated()
      } else if (res && !res.canceled && res.error && res.error !== 'Отменено пользователем' && res.error !== 'Импорт отменен') {
        notify('Ошибка импорта файла', {
          variant: 'error',
          description: res.error
        })
      }
    } finally {
      setImporting(false)
    }
  }

  const performSelect = async (profile: ConfigProfile) => {
    setBusyProfileId(profile.id)
    try {
      const res = await selectProfile(profile.id)
      const displayName = formatProfileCompactName(profile.name)
      if (res?.success) {
        notify(`Активен: ${displayName}`, {
          variant: 'success',
          description:
            isVpnRunning && viewMode === activeAppMode
              ? 'Соединение переключено на выбранный профиль.'
              : undefined
        })
        await onProfilesMutated()
      } else if (res) {
        notify('Не удалось выбрать профиль', {
          variant: 'error',
          description: res.error
        })
      }
    } finally {
      setBusyProfileId(null)
    }
  }

  const handleSelect = (profile: ConfigProfile) => {
    if (profile.isActive || busyProfileId) return
    if (isVpnRunning && viewMode === activeAppMode) {
      setPendingSwitchProfile(profile)
      return
    }
    void performSelect(profile)
  }

  const handleSaveRename = async (profileId: string) => {
    const clean = editingName.trim()
    if (!clean) {
      setEditingId(null)
      return
    }
    setBusyProfileId(profileId)
    try {
      const res = await renameProfile(profileId, clean)
      if (res?.success) {
        notify('Профиль переименован', { variant: 'success', description: clean })
        setEditingId(null)
        await onProfilesMutated()
      } else {
        notify('Не удалось переименовать', {
          variant: 'error',
          description: res?.error
        })
      }
    } finally {
      setBusyProfileId(null)
    }
  }

  const handleDelete = async (profile: ConfigProfile) => {
    setBusyProfileId(profile.id)
    try {
      const res = await deleteProfile(profile.id)
      if (res?.success) {
        notify('Профиль удалён', { variant: 'info', description: formatProfileCompactName(profile.name) })
        setConfirmDeleteId(null)
        await onProfilesMutated()
      } else {
        notify('Ошибка удаления', { variant: 'error', description: res?.error })
      }
    } finally {
      setBusyProfileId(null)
    }
  }

  const handleClearAll = async () => {
    const res = await clearAllProfiles()
    setClearDialogOpen(false)
    if (res?.success) {
      notify(`Удалено профилей: ${res.count}`, { variant: 'info' })
      await onProfilesMutated()
    } else if (res) {
      notify('Ошибка очистки профилей', { variant: 'error', description: res.error })
    }
  }

  return (
    <div className="h-full w-full max-w-[920px] mx-auto px-4 pt-3 pb-2 flex flex-col gap-3">
      {/* Header & Mode Switch */}
      <div className="flex flex-col gap-2.5 shrink-0 min-[820px]:flex-row min-[820px]:items-center min-[820px]:justify-between">
        <div>
          <h1 className="text-[15px] font-semibold text-white tracking-tight">Профили подключения</h1>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            Добавляйте серверы по ссылке или из файла конфигурации
          </p>
        </div>

        <SegmentedControl<AppMode>
          layoutId="profiles-mode-tab"
          aria-label="Фильтр профилей по режиму"
          size="xs"
          value={viewMode}
          onChange={setViewMode}
          className="w-full min-[820px]:w-[220px]"
          options={[
            { value: 'home', label: 'Дом', icon: <Home className="w-3 h-3" /> },
            { value: 'office', label: 'Офис', icon: <Briefcase className="w-3 h-3" /> }
          ]}
        />
      </div>

      {/* Action Bar */}
      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <GlassButton
          variant="primary"
          size="sm"
          loading={importing}
          onClick={() => void handleClipboardImport()}
        >
          {!importing && <ClipboardPaste className="w-3.5 h-3.5" />}
          <span>Из буфера</span>
        </GlassButton>

        <GlassButton
          variant="secondary"
          size="sm"
          disabled={importing}
          onClick={() => void handleFileImport()}
        >
          <FileJson className="w-3.5 h-3.5" />
          <span>Из файла</span>
        </GlassButton>

        <GlassButton
          variant="ghost"
          size="sm"
          onClick={() => setManualInputOpen((v) => !v)}
          aria-expanded={manualInputOpen}
        >
          <Link2 className="w-3.5 h-3.5" />
          <span>Вставить ссылку</span>
        </GlassButton>

        {profiles.length > 0 && (
          <GlassButton
            variant="danger"
            size="sm"
            className="ml-auto"
            onClick={() => setClearDialogOpen(true)}
            aria-label="Очистить все профили режима"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Очистить</span>
          </GlassButton>
        )}
      </div>

      {/* Collapsible Manual Link Input */}
      <AnimatePresence>
        {manualInputOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.16 }}
            className="overflow-hidden shrink-0"
          >
            <GlassCard padding="sm" className="flex items-center gap-2">
              <input
                type="text"
                value={uriInput}
                onChange={(e) => setUriInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && uriInput.trim()) {
                    void handleImportUri(uriInput)
                  } else if (e.key === 'Escape') {
                    setManualInputOpen(false)
                  }
                }}
                placeholder="Вставьте ссылку vless:// или hysteria2://..."
                aria-label="Ссылка профиля"
                className="flex-1 h-8 px-2.5 rounded-lg bg-white/[0.04] border border-white/[0.09] text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/[0.24] select-text"
              />
              <GlassButton
                variant="primary"
                size="xs"
                loading={importing}
                disabled={!uriInput.trim()}
                onClick={() => void handleImportUri(uriInput)}
              >
                Добавить
              </GlassButton>
              <GlassButton
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                aria-label="Скрыть поле ввода"
                onClick={() => setManualInputOpen(false)}
              >
                <X className="w-3.5 h-3.5" />
              </GlassButton>
            </GlassCard>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Profile List with soft scroll fade */}
      <div className="flex-1 overflow-y-auto pr-0.5 pt-1 pb-2 space-y-2 scroll-fade-bottom">
        {loading && profiles.length === 0 ? (
          <div className="space-y-2">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-[68px] rounded-fluent-lg bg-white/[0.03] border border-white/[0.06] animate-pulse"
              />
            ))}
          </div>
        ) : profiles.length === 0 ? (
          <GlassCard padding="lg" className="text-center py-10 flex flex-col items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-white/[0.05] border border-white/[0.08] flex items-center justify-center text-zinc-400">
              <FolderOpen className="w-5 h-5" />
            </div>
            <div className="text-sm font-medium text-zinc-200">
              Нет профилей для режима «{viewMode === 'office' ? 'Офис' : 'Дом'}»
            </div>
            <p className="text-xs text-zinc-500 max-w-[300px]">
              Скопируйте ссылку подключения и нажмите «Из буфера» или добавьте файл конфигурации.
            </p>
          </GlassCard>
        ) : (
          <div className="grid grid-cols-1 gap-2 min-[820px]:grid-cols-2">
            {profiles.map((profile) => {
              const isEditing = editingId === profile.id
              const isConfirmingDelete = confirmDeleteId === profile.id
              const isBusy = busyProfileId === profile.id
              const display = formatProfileDisplay(profile)

              return (
                <GlassCard
                  key={profile.id}
                  padding="sm"
                  className={cn(
                    'transition-all duration-150 flex items-center justify-between gap-2.5',
                    profile.isActive
                      ? 'bg-white/[0.08] border-white/[0.22]'
                      : 'hover:bg-white/[0.06] hover:border-white/[0.14]'
                  )}
                >
                  {/* Left: Activate / Rename */}
                  {isEditing ? (
                    <div className="flex-1 flex items-center gap-1.5 min-w-0">
                      <input
                        type="text"
                        autoFocus
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleSaveRename(profile.id)
                          if (e.key === 'Escape') setEditingId(null)
                        }}
                        aria-label="Новое имя профиля"
                        className="flex-1 h-7 px-2 rounded-lg bg-white/[0.07] border border-white/[0.22] text-xs text-white focus:outline-none select-text min-w-0"
                      />
                      <GlassButton
                        variant="primary"
                        size="icon"
                        className="h-7 w-7"
                        aria-label="Сохранить имя"
                        onClick={() => void handleSaveRename(profile.id)}
                      >
                        <Check className="w-3.5 h-3.5" />
                      </GlassButton>
                      <GlassButton
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        aria-label="Отменить переименование"
                        onClick={() => setEditingId(null)}
                      >
                        <X className="w-3.5 h-3.5" />
                      </GlassButton>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleSelect(profile)}
                      className="flex-1 min-w-0 text-left flex items-center gap-2.5 focus-visible:outline-none"
                    >
                      <GemDot
                        tone={profile.isActive ? 'emerald' : 'neutral'}
                        size="sm"
                        aria-label={profile.isActive ? 'Активный профиль' : 'Неактивный профиль'}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[13px] font-medium text-white truncate">
                            {display.title}
                          </span>
                          {display.deviceTag && (
                            <span className="px-1.5 py-[0.5px] rounded text-[9.5px] font-medium bg-white/[0.06] text-zinc-400 border border-white/[0.08] shrink-0">
                              {display.deviceTag}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-zinc-400 min-w-0">
                          {display.subtitle && (
                            <span className="truncate">{display.subtitle}</span>
                          )}
                          {display.regionLabel && (
                            <span className="px-1.5 py-[0.5px] rounded text-[10px] bg-white/[0.06] text-zinc-300 border border-white/[0.08] shrink-0">
                              {display.regionLabel}
                            </span>
                          )}
                          {!display.subtitle && !display.regionLabel && display.protocolLabel && (
                            <span className="text-[10.5px] text-zinc-500">
                              {display.protocolLabel}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  )}

                  {/* Right: Actions */}
                  {!isEditing && (
                    <div className="flex items-center gap-1 shrink-0">
                      {isConfirmingDelete ? (
                        <>
                          <GlassButton
                            variant="danger"
                            size="xs"
                            loading={isBusy}
                            onClick={() => void handleDelete(profile)}
                          >
                            Удалить
                          </GlassButton>
                          <GlassButton
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            aria-label="Отмена удаления"
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            <X className="w-3.5 h-3.5" />
                          </GlassButton>
                        </>
                      ) : (
                        <>
                          <GlassButton
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            title="Переименовать"
                            aria-label={`Переименовать ${display.title}`}
                            onClick={() => {
                              setConfirmDeleteId(null)
                              setEditingId(profile.id)
                              setEditingName(profile.name)
                            }}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </GlassButton>
                          <GlassButton
                            variant="danger"
                            size="icon"
                            className="h-7 w-7 bg-transparent border-transparent"
                            title="Удалить профиль"
                            aria-label={`Удалить ${display.title}`}
                            onClick={() => setConfirmDeleteId(profile.id)}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </GlassButton>
                        </>
                      )}
                    </div>
                  )}
                </GlassCard>
              )
            })}
          </div>
        )}
      </div>

      {/* Reconnect Confirmation Dialog when switching profile while VPN is running */}
      <FluentDialog
        isOpen={pendingSwitchProfile !== null}
        onClose={() => setPendingSwitchProfile(null)}
        title="Переподключиться?"
        subtitle={pendingSwitchProfile ? formatProfileCompactName(pendingSwitchProfile.name) : undefined}
        maxWidthClass="max-w-[360px]"
        footer={
          <>
            <GlassButton variant="ghost" size="sm" onClick={() => setPendingSwitchProfile(null)}>
              Отмена
            </GlassButton>
            <GlassButton
              variant="primary"
              size="sm"
              onClick={() => {
                const target = pendingSwitchProfile
                setPendingSwitchProfile(null)
                if (target) void performSelect(target)
              }}
            >
              Переподключить
            </GlassButton>
          </>
        }
      >
        <p className="text-xs text-zinc-300 leading-relaxed">
          Для переключения на профиль «{pendingSwitchProfile ? formatProfileCompactName(pendingSwitchProfile.name) : ''}»
          текущее VPN-соединение будет перезапущено.
        </p>
      </FluentDialog>

      {/* Clear All Confirmation Dialog */}
      <FluentDialog
        isOpen={clearDialogOpen}
        onClose={() => setClearDialogOpen(false)}
        title="Очистить все профили?"
        subtitle={`Режим «${viewMode === 'office' ? 'Офис' : 'Дом'}» (${profiles.length})`}
        maxWidthClass="max-w-[360px]"
        footer={
          <>
            <GlassButton variant="ghost" size="sm" onClick={() => setClearDialogOpen(false)}>
              Отмена
            </GlassButton>
            <GlassButton variant="danger" size="sm" onClick={() => void handleClearAll()}>
              Удалить все
            </GlassButton>
          </>
        }
      >
        <p className="text-xs text-zinc-300 leading-relaxed">
          Все сохранённые профили в режиме «{viewMode === 'office' ? 'Офис' : 'Дом'}» будут удалены с диска. Это действие нельзя отменить.
        </p>
      </FluentDialog>
    </div>
  )
}
