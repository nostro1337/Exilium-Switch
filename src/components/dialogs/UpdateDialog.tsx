import { useEffect, useMemo } from 'react'
import { Download, History, RefreshCw, RotateCcw } from 'lucide-react'
import type { ReleaseNoteItem, UpdateInfo, UpdateProgress } from '../../../shared/types'
import type { UpdateState } from '../../hooks/useUpdater'
import { mergeReleaseHistory } from '../../lib/changelog'
import { FluentDialog } from '../ui/FluentDialog'
import { GlassCard } from '../ui/GlassCard'
import { GlassButton } from '../ui/GlassButton'
import { GemDot, type GemTone } from '../ui/GemDot'

interface UpdateDialogProps {
  isOpen: boolean
  onClose: () => void
  currentVersion: string
  state: UpdateState
  updateInfo: UpdateInfo | null
  progress: UpdateProgress | null
  errorMessage: string | null
  releases: ReleaseNoteItem[]
  releasesLoading: boolean
  releasesError: string | null
  onCheckUpdates: () => Promise<void>
  onStartDownload: () => Promise<void>
  onQuitAndInstall: () => Promise<void>
  onLoadReleaseNotes: () => Promise<void>
}

export function UpdateDialog({
  isOpen,
  onClose,
  currentVersion,
  state,
  updateInfo,
  progress,
  errorMessage,
  releases,
  releasesLoading,
  onCheckUpdates,
  onStartDownload,
  onQuitAndInstall,
  onLoadReleaseNotes
}: UpdateDialogProps) {
  useEffect(() => {
    if (isOpen && releases.length === 0 && !releasesLoading) {
      void onLoadReleaseNotes()
    }
  }, [isOpen, releases.length, releasesLoading, onLoadReleaseNotes])

  const editorialReleases = useMemo(
    () => mergeReleaseHistory(releases),
    [releases]
  )

  const statusMeta: { label: string; detail: string; tone: GemTone } = (() => {
    switch (state) {
      case 'checking':
        return { label: 'Проверка обновлений...', detail: 'Ищем свежий выпуск', tone: 'amber' }
      case 'available':
        return {
          label: `Доступна версия v${updateInfo?.version || 'новая'}`,
          detail: 'Готово к загрузке в фоновом режиме',
          tone: 'amber'
        }
      case 'downloading':
        return {
          label: `Загрузка обновления (${Math.round(progress?.percent || 0)}%)`,
          detail: progress?.bytesPerSecond
            ? `${(progress.bytesPerSecond / (1024 * 1024)).toFixed(2)} МБ/с`
            : 'Скачивание пакета установки...',
          tone: 'amber'
        }
      case 'downloaded':
        return {
          label: `Версия v${updateInfo?.version || ''} загружена`,
          detail: 'VPN будет корректно отключён перед установкой',
          tone: 'emerald'
        }
      case 'up-to-date':
        return {
          label: 'Установлена актуальная версия',
          detail: `Текущая сборка v${currentVersion}`,
          tone: 'emerald'
        }
      case 'dev-disabled':
        return {
          label: 'Режим разработки (DEV)',
          detail: 'Автоустановка отключена в Dev-сборке, история обновлений доступна ниже',
          tone: 'neutral'
        }
      case 'error':
        return {
          label: 'Не удалось проверить обновления',
          detail: errorMessage || 'Проверьте подключение к интернету',
          tone: 'rose'
        }
      default:
        return {
          label: `Текущая версия v${currentVersion}`,
          detail: 'Нажмите «Проверить», чтобы проверить наличие обновлений',
          tone: 'neutral'
        }
    }
  })()

  return (
    <FluentDialog
      isOpen={isOpen}
      onClose={onClose}
      title="Центр обновлений"
      subtitle={`Exilium Switch v${currentVersion} • by Nostro`}
      icon={<Download className="w-4 h-4" />}
      maxWidthClass="max-w-[480px]"
    >
      <div className="space-y-4">
        {/* Status Banner */}
        <GlassCard padding="md" className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <GemDot
                tone={statusMeta.tone}
                size="sm"
                pulse={state === 'checking' || state === 'downloading'}
                className="mt-1"
              />
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-white">{statusMeta.label}</div>
                <div className="text-[11px] text-zinc-400 mt-0.5 break-words">{statusMeta.detail}</div>
              </div>
            </div>

            {state === 'available' ? (
              <GlassButton variant="primary" size="xs" onClick={() => void onStartDownload()}>
                <Download className="w-3.5 h-3.5" />
                <span>Скачать</span>
              </GlassButton>
            ) : state === 'downloaded' ? (
              <GlassButton variant="primary" size="xs" onClick={() => void onQuitAndInstall()}>
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Установить</span>
              </GlassButton>
            ) : (
              <GlassButton
                variant="secondary"
                size="xs"
                loading={state === 'checking'}
                disabled={state === 'downloading'}
                onClick={() => void onCheckUpdates()}
              >
                {state !== 'checking' && <RefreshCw className="w-3 h-3" />}
                <span>Проверить</span>
              </GlassButton>
            )}
          </div>

          {state === 'downloading' && (
            <div className="space-y-1">
              <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className="h-full rounded-full bg-white transition-all duration-200"
                  style={{ width: `${Math.min(100, Math.max(2, progress?.percent || 0))}%` }}
                />
              </div>
            </div>
          )}
        </GlassCard>

        {/* Clean Editorial Release History */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300">
              <History className="w-3.5 h-3.5 text-zinc-400" />
              <span>История изменений</span>
            </div>
            <GlassButton
              variant="ghost"
              size="xs"
              loading={releasesLoading}
              onClick={() => void onLoadReleaseNotes()}
            >
              Обновить
            </GlassButton>
          </div>

          <div className="space-y-2.5 select-text">
            {editorialReleases.map((rel) => {
              const isCurrent = rel.version === currentVersion
              return (
                <GlassCard key={rel.version} padding="sm" className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[12.5px] font-mono font-semibold text-white shrink-0">
                        v{rel.version}
                      </span>
                      {isCurrent && (
                        <span className="px-1.5 py-[1px] rounded text-[9.5px] font-medium bg-white/[0.12] text-white border border-white/[0.18] shrink-0">
                          Текущая
                        </span>
                      )}
                    </div>
                    {rel.date && (
                      <span className="text-[10.5px] font-mono text-zinc-500 shrink-0">
                        {rel.date}
                      </span>
                    )}
                  </div>

                  {rel.title && (
                    <div className="text-[12px] font-medium text-zinc-200 leading-snug">
                      {rel.title}
                    </div>
                  )}

                  {rel.items.length > 0 && (
                    <ul className="space-y-1.5 text-[11.5px] text-zinc-400 leading-relaxed">
                      {rel.items.map((line, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="w-1 h-1 rounded-full bg-zinc-500 mt-[7px] shrink-0" />
                          <span className="break-words">{line}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </GlassCard>
              )
            })}
          </div>
        </div>
      </div>
    </FluentDialog>
  )
}
