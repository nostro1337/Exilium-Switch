import { useCallback, useEffect, useMemo, useState } from 'react'
import { Copy, RefreshCw, Stethoscope, Wrench } from 'lucide-react'
import type { AppMode, AuditDiagnosisResult, DeviceCheckStatus, DeviceFixId } from '../../../shared/types'
import { FluentDialog } from '../ui/FluentDialog'
import { GlassCard } from '../ui/GlassCard'
import { GlassButton } from '../ui/GlassButton'
import { GemDot, type GemTone } from '../ui/GemDot'
import { useToast } from '../ui/ToastProvider'

interface DiagnosisDialogProps {
  isOpen: boolean
  currentMode: AppMode
  isVpnRunning?: boolean
  onClose: () => void
  onApplyMode: (mode: AppMode) => Promise<unknown>
}

const CHECK_SEVERITY_RANK: Record<DeviceCheckStatus, number> = {
  fail: 0,
  warn: 1,
  ok: 2
}

function checkStatusTone(status: DeviceCheckStatus): GemTone {
  if (status === 'ok') return 'emerald'
  if (status === 'warn') return 'amber'
  return 'rose'
}

export function DiagnosisDialog({
  isOpen,
  currentMode,
  isVpnRunning = false,
  onClose,
  onApplyMode
}: DiagnosisDialogProps) {
  const { notify } = useToast()
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<AuditDiagnosisResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [applying, setApplying] = useState(false)
  const [confirmModeSwitch, setConfirmModeSwitch] = useState(false)
  const [fixingTarget, setFixingTarget] = useState<DeviceFixId | 'all' | null>(null)

  const runAudit = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await window.electronAPI?.runSystemAudit?.()
      if (res) {
        setResult(res)
      } else {
        setError('Не удалось получить данные диагностики')
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (isOpen) {
      setConfirmModeSwitch(false)
      void runAudit()
    }
  }, [isOpen, runAudit])

  const handleAutoFix = async (target: DeviceFixId | 'all') => {
    if (fixingTarget) return
    setFixingTarget(target)
    try {
      const res = await window.electronAPI?.runSystemAutoFix?.(target)
      if (res?.audit) {
        setResult(res.audit)
      }
      if (res?.success) {
        notify(
          target === 'all' ? 'Исправления применены' : 'Проблема исправлена',
          {
            variant: 'success',
            description: res.results[0]?.message
          }
        )
      } else if (res) {
        notify('Часть исправлений не выполнена', {
          variant: 'warn',
          description: res.results.find((r) => !r.success)?.message
        })
      }
    } catch (err: unknown) {
      notify('Ошибка авто-исправления', {
        variant: 'error',
        description: err instanceof Error ? err.message : String(err)
      })
    } finally {
      setFixingTarget(null)
    }
  }

  const handleCopyReport = async () => {
    if (!result) return
    const checkLines = (result.checks || []).map((c) => {
      const mark = c.status === 'ok' ? '[ОК]' : c.status === 'warn' ? '[Внимание]' : '[Ошибка]'
      return `${mark} ${c.title}: ${c.detail}`
    })
    const report = [
      `Диагностика устройства Exilium Switch`,
      `Компьютер: ${result.hostname} (${result.currentUser})`,
      `Готовность: ${result.readyCount ?? 0} из ${result.totalCount ?? 0}`,
      `Рекомендуемый режим: ${result.recommendedMode === 'office' ? 'Офис' : 'Дом'}`,
      `Сеть: IP ${result.ipAddress || '—'}, шлюз ${result.defaultGateway || '—'}, DNS ${result.dnsServers.join(', ') || '—'}`,
      '',
      ...checkLines
    ].join('\n')
    try {
      await navigator.clipboard.writeText(report)
      notify('Отчёт диагностики скопирован', { variant: 'success' })
    } catch {
      notify('Не удалось скопировать отчёт', { variant: 'error' })
    }
  }

  const handleApplyRecommended = async () => {
    if (!result) return
    if (isVpnRunning && !confirmModeSwitch) {
      setConfirmModeSwitch(true)
      return
    }
    setApplying(true)
    try {
      await onApplyMode(result.recommendedMode)
      setConfirmModeSwitch(false)
      onClose()
    } finally {
      setApplying(false)
    }
  }

  const checks = useMemo(() => {
    const list = result?.checks ?? []
    return [...list].sort((a, b) => CHECK_SEVERITY_RANK[a.status] - CHECK_SEVERITY_RANK[b.status])
  }, [result?.checks])
  const readyCount = result?.readyCount ?? checks.filter((c) => c.status === 'ok').length
  const totalCount = result?.totalCount ?? checks.length
  const fixableCount = result?.fixableCount ?? checks.filter((c) => Boolean(c.fixId)).length
  const allReady = totalCount > 0 && readyCount === totalCount

  return (
    <FluentDialog
      isOpen={isOpen}
      onClose={onClose}
      title="Диагностика устройства"
      subtitle="Проверка готовности системы, сети и защиты"
      icon={<Stethoscope className="w-4 h-4" />}
      maxWidthClass="max-w-[480px]"
      headerRight={
        <GlassButton
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          loading={loading}
          title="Повторить диагностику"
          aria-label="Повторить диагностику"
          onClick={() => void runAudit()}
        >
          {!loading && <RefreshCw className="w-3.5 h-3.5" />}
        </GlassButton>
      }
      footer={
        result ? (
          <>
            <GlassButton variant="ghost" size="sm" onClick={() => void handleCopyReport()}>
              <Copy className="w-3.5 h-3.5" />
              <span>Копировать</span>
            </GlassButton>
            {fixableCount > 0 && (
              <GlassButton
                variant="secondary"
                size="sm"
                loading={fixingTarget === 'all'}
                disabled={Boolean(fixingTarget)}
                onClick={() => void handleAutoFix('all')}
              >
                {fixingTarget !== 'all' && <Wrench className="w-3.5 h-3.5" />}
                <span>Исправить всё</span>
              </GlassButton>
            )}
            {result.recommendedMode !== currentMode && (
              confirmModeSwitch ? (
                <>
                  <GlassButton variant="ghost" size="sm" onClick={() => setConfirmModeSwitch(false)}>
                    Отмена
                  </GlassButton>
                  <GlassButton
                    variant="primary"
                    size="sm"
                    loading={applying}
                    onClick={() => void handleApplyRecommended()}
                  >
                    Переподключить
                  </GlassButton>
                </>
              ) : (
                <GlassButton
                  variant="primary"
                  size="sm"
                  loading={applying}
                  onClick={() => void handleApplyRecommended()}
                >
                  Переключить в «{result.recommendedMode === 'office' ? 'Офис' : 'Дом'}»
                </GlassButton>
              )
            )}
          </>
        ) : undefined
      }
    >
      {loading && !result ? (
        <div className="space-y-2.5 py-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-12 rounded-fluent bg-white/[0.04] border border-white/[0.07] animate-pulse" />
          ))}
        </div>
      ) : error ? (
        <GlassCard padding="md" className="text-xs text-zinc-300 space-y-2">
          <div className="flex items-center gap-2 font-medium text-white">
            <GemDot tone="rose" size="sm" />
            <span>Ошибка диагностики</span>
          </div>
          <p className="text-zinc-400">{error}</p>
        </GlassCard>
      ) : result ? (
        <div className="space-y-3 select-text">
          {/* Summary Readiness & Mode Recommendation */}
          <GlassCard padding="sm" className="bg-white/[0.06] border-white/[0.14] space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <GemDot tone={allReady ? 'emerald' : 'amber'} size="sm" />
                <span data-testid="diagnosis-readiness" className="text-xs font-semibold text-white">
                  {totalCount > 0
                    ? `Готово: ${readyCount} из ${totalCount}`
                    : `Рекомендуемый режим: ${result.recommendedMode === 'office' ? 'Офис' : 'Дом'}`}
                </span>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-white/[0.08] text-zinc-200 border border-white/[0.1]">
                Режим: {result.recommendedMode === 'office' ? 'Офис' : 'Дом'}
              </span>
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              {result.recommendationReason}
            </p>
            {confirmModeSwitch && (
              <div className="pt-1.5 border-t border-white/[0.08] text-[11px] text-zinc-200 leading-relaxed">
                Переподключиться? Сейчас активно VPN-соединение — при переходе в режим «{result.recommendedMode === 'office' ? 'Офис' : 'Дом'}» туннель будет кратковременно перезапущен.
              </div>
            )}
          </GlassCard>

          {/* 12 Device Readiness Checks */}
          {checks.length > 0 && (
            <div className="space-y-1.5">
              {checks.map((item) => {
                const isFixingThis = fixingTarget === item.fixId || fixingTarget === 'all'
                return (
                  <GlassCard
                    key={item.id}
                    padding="sm"
                    className="flex items-start justify-between gap-2.5 py-2"
                  >
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      <GemDot
                        tone={checkStatusTone(item.status)}
                        size="xs"
                        className="mt-[5px]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[12px] font-medium text-zinc-100 leading-snug">
                          {item.title}
                        </div>
                        <div className="text-[11px] text-zinc-400 leading-relaxed mt-0.5 break-words">
                          {item.detail}
                        </div>
                      </div>
                    </div>

                    {item.fixId && (
                      <GlassButton
                        variant="secondary"
                        size="xs"
                        loading={isFixingThis}
                        disabled={Boolean(fixingTarget)}
                        onClick={() => void handleAutoFix(item.fixId!)}
                        className="shrink-0 mt-0.5"
                      >
                        {item.fixLabel || 'Исправить'}
                      </GlassButton>
                    )}
                  </GlassCard>
                )
              })}
            </div>
          )}
        </div>
      ) : null}
    </FluentDialog>
  )
}
