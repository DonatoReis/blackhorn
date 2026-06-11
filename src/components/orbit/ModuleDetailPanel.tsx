import React from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import type { ModuleState } from '../../store/scan'
import type { ScanStatus } from '../../lib/tauri'
import { classifyModuleOutcome, redactOperationalText } from '../../lib/moduleOutcome'

const STATUS_CONFIG = {
  pending:   { color: 'var(--text-muted)',     labelKey: 'pending',   dot: 'var(--text-muted)' },
  running:   { color: 'var(--accent-orange)',  labelKey: 'running',   dot: 'var(--accent-orange)' },
  completed: { color: 'var(--accent-teal)',    labelKey: 'completed', dot: 'var(--accent-teal)' },
  failed:    { color: 'var(--critical)',        labelKey: 'failed',    dot: 'var(--critical)' },
  timed_out: { color: 'var(--medium)',          labelKey: 'timedOut',  dot: 'var(--medium)' },
  skipped:   { color: 'var(--text-secondary)', labelKey: 'skipped',   dot: 'var(--text-secondary)' },
} as const

type ScanT = TFunction<'scan'>

function fmtMs(ms?: number): string {
  if (!ms) return '–'
  if (ms < 1000) return `${ms}ms`
  return `${(ms / 1000).toFixed(1)}s`
}

function fmtTime(value?: string): string {
  if (!value) return '--:--:--'
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? new Date(ms).toLocaleTimeString() : '--:--:--'
}

function traceFor(mod: ModuleState, t: ScanT) {
  const outcome = classifyModuleOutcome(mod)
  const reason = outcome.reasonText
    ? redactOperationalText(outcome.reasonText) ?? outcome.reasonText
    : outcome.reasonKey === 'outputsStored'
      ? t('progress.detail.reasons.outputsStored', { count: mod.outputs_count })
      : t(`progress.detail.reasons.${outcome.reasonKey}`)

  return {
    confidence: outcome.confidence,
    outcome: t(`progress.detail.outcomes.${outcome.outcomeKey}`),
    reason,
  }
}

function confidenceColor(score: number) {
  if (score >= 75) return 'var(--accent-teal)'
  if (score >= 45) return 'var(--medium)'
  return 'var(--critical)'
}

function CodeBlock({ children }: { children: string }) {
  const display = redactOperationalText(children) ?? children
  return (
    <pre style={{
      margin: 0, padding: '8px 10px', borderRadius: 4,
      background: 'var(--app-bg-base, var(--bg-base))', border: '1px solid var(--border)',
      fontSize: 9, color: 'var(--text-secondary)', fontFamily: 'var(--app-mono-font-family)',
      lineHeight: 1.5, whiteSpace: 'pre-wrap', wordBreak: 'break-all',
      maxHeight: 120, overflowY: 'auto',
    }}>{display}</pre>
  )
}

function suggestedAction(mod: ModuleState, t: ScanT): string | null {
  const key = classifyModuleOutcome(mod).actionKey
  return key ? t(`progress.detail.actions.${key}`) : null
}

interface Props {
  module: ModuleState
  onClose: () => void
  onRetry?: (moduleId: string) => void
  scanStatus?: ScanStatus | 'idle'
}

export function ModuleDetailPanel({ module: mod, onClose, onRetry, scanStatus = 'idle' }: Props) {
  const { t } = useTranslation('scan')
  const outcome = classifyModuleOutcome(mod)
  const statusOverride = outcome.statusKey !== (STATUS_CONFIG[mod.status]?.labelKey ?? '')
  const sc = statusOverride
    ? { color: outcome.parserGap ? 'var(--medium)' : 'var(--text-secondary)', labelKey: outcome.statusKey, dot: outcome.parserGap ? 'var(--medium)' : 'var(--text-secondary)' }
    : STATUS_CONFIG[mod.status] ?? STATUS_CONFIG.skipped
  const action = suggestedAction(mod, t)
  const retryEligible = outcome.retryable
  const retryBlocked = scanStatus === 'running' || scanStatus === 'paused' || scanStatus === 'planning' || scanStatus === 'awaiting_approval'
  const retryDisabledReason = retryBlocked
    ? t('progress.detail.retryAvailableWhenDone')
    : null
  const trace = traceFor(mod, t)
  const hasTechnicalDetails = Boolean(
    mod.resolved_binary ||
    mod.command_preview ||
    mod.process_id ||
    mod.stdin_lines_count != null ||
    mod.stderr_preview ||
    mod.stdout_preview
  )

  return (
    <div style={{
      position: 'absolute', top: 0, right: 0, bottom: 0, width: 360,
      background: 'var(--app-bg-surface, var(--bg-surface))', borderLeft: '1px solid var(--border)',
      display: 'flex', flexDirection: 'column', zIndex: 10,
    }}>
      {/* header */}
      <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--border)', display: 'flex', gap: 8, alignItems: 'flex-start' }}>
        <div style={{ flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 3 }}>
            <div style={{ width: 6, height: 6, borderRadius: '50%', background: sc.dot, flexShrink: 0 }} />
            <span style={{ fontSize: 7, letterSpacing: '0.12em', color: sc.color, textTransform: 'uppercase' }}>
              {t(`progress.detail.status.${sc.labelKey}`)}
            </span>
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-primary)', fontWeight: 500 }}>{mod.name}</div>
          <div style={{ fontSize: 8, color: 'var(--text-muted)', marginTop: 1 }}>{mod.id}</div>
        </div>
        <button type="button" onClick={onClose} style={{
          width: 22, height: 22, borderRadius: 4, border: '1px solid var(--border)',
          background: 'transparent', cursor: 'pointer', color: 'var(--text-muted)',
          fontSize: 13, display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>×</button>
      </div>

      {/* body */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 12 }}>

        {/* stats */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
          {[
            [t('progress.detail.duration'), fmtMs(mod.duration_ms)],
            [t('progress.detail.outputs'), String(mod.outputs_count)],
            [t('progress.detail.exitCode'), mod.exit_code != null ? String(mod.exit_code) : '–'],
          ].map(([k, v]) => (
            <div key={k} style={{ background: 'var(--app-bg-elevated, var(--bg-elevated))', borderRadius: 4, padding: '6px 8px', textAlign: 'center' }}>
              <div style={{ fontSize: 7, letterSpacing: '0.12em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 2 }}>{k}</div>
              <div style={{ fontSize: 12, color: 'var(--text-primary)', fontWeight: 500 }}>{v}</div>
            </div>
          ))}
        </div>

        <div>
          <div style={{ fontSize: 7, letterSpacing: '0.12em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 4 }}>{t('progress.detail.decisionTrace')}</div>
          <div style={{
            padding: '8px 10px',
            borderRadius: 4,
            background: 'color-mix(in srgb, var(--accent-teal) 4%, transparent)',
            border: '1px solid color-mix(in srgb, var(--accent-teal) 18%, transparent)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
              <span style={{ fontSize: 7.5, color: 'var(--text-muted)', letterSpacing: '0.12em', textTransform: 'uppercase' }}>{t('progress.detail.outcome')}</span>
              <span style={{ fontSize: 8, color: 'var(--text-secondary)', textAlign: 'right', textTransform: 'uppercase' }}>{trace.outcome}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
              <span style={{ fontSize: 7.5, color: 'var(--text-muted)', letterSpacing: '0.12em', textTransform: 'uppercase' }}>{t('progress.detail.confidence')}</span>
              <span style={{ fontSize: 8, color: confidenceColor(trace.confidence), fontVariantNumeric: 'tabular-nums' }}>{trace.confidence}%</span>
            </div>
            <div style={{ fontSize: 8, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              {trace.reason}
            </div>
          </div>
        </div>

        {/* skip reason */}
        {mod.skip_reason && (
          <div>
            <div style={{ fontSize: 7, letterSpacing: '0.12em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 4 }}>{t('progress.detail.skipReason')}</div>
            <div style={{
              padding: '7px 10px', borderRadius: 4, background: 'rgba(139,152,168,0.08)',
              border: '1px solid rgba(139,152,168,0.2)', fontSize: 9, color: 'var(--text-secondary)',
              lineHeight: 1.5,
            }}>{redactOperationalText(mod.skip_reason) ?? mod.skip_reason}</div>
          </div>
        )}

        {/* error */}
        {mod.error_message && (
          <div>
            <div style={{ fontSize: 7, letterSpacing: '0.12em', color: 'var(--critical)', textTransform: 'uppercase', marginBottom: 4 }}>{t('progress.detail.error')}</div>
            <div style={{
              padding: '7px 10px', borderRadius: 4, background: 'rgba(255,59,48,0.06)',
              border: '1px solid rgba(255,59,48,0.2)', fontSize: 9, color: 'var(--critical)',
              lineHeight: 1.5, wordBreak: 'break-word',
            }}>{redactOperationalText(mod.error_message) ?? mod.error_message}</div>
          </div>
        )}

        {action && (
          <div>
            <div style={{ fontSize: 7, letterSpacing: '0.12em', color: 'var(--accent-orange)', textTransform: 'uppercase', marginBottom: 4 }}>{t('progress.detail.suggestedAction')}</div>
            <div style={{
              padding: '7px 10px', borderRadius: 4, background: 'rgba(230,92,0,0.07)',
              border: '1px solid rgba(230,92,0,0.22)', fontSize: 9, color: 'var(--text-secondary)',
              lineHeight: 1.5,
            }}>{action}</div>
          </div>
        )}

        {hasTechnicalDetails && (
          <details style={{
            border: '1px solid var(--border)',
            borderRadius: 5,
            background: 'color-mix(in srgb, var(--app-bg-elevated, var(--bg-elevated)) 72%, transparent)',
            overflow: 'hidden',
          }}>
            <summary style={{
              cursor: 'pointer',
              padding: '8px 10px',
              color: 'var(--text-secondary)',
              fontSize: 7,
              letterSpacing: '0.12em',
              textTransform: 'uppercase',
              userSelect: 'none',
            }}>
              {t('progress.detail.technicalDetails')}
            </summary>
            <div style={{ padding: '0 10px 10px', display: 'flex', flexDirection: 'column', gap: 10 }}>
              {mod.resolved_binary && (
                <div>
                  <div style={{ fontSize: 7, letterSpacing: '0.12em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 4 }}>{t('progress.detail.resolvedBinary')}</div>
                  <CodeBlock>{mod.resolved_binary}</CodeBlock>
                </div>
              )}

              {(mod.command_preview || mod.process_id) && (
                <div>
                  <div style={{ fontSize: 7, letterSpacing: '0.12em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 4 }}>{t('progress.detail.process')}</div>
                  <CodeBlock>{[
                    mod.process_id ? `PID: ${mod.process_id}` : '',
                    mod.command_preview ? `CMD: ${mod.command_preview}` : '',
                  ].filter(Boolean).join('\n')}</CodeBlock>
                </div>
              )}

              {mod.stdin_lines_count != null && (
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 8,
                  alignItems: 'center',
                  padding: '6px 8px',
                  borderRadius: 4,
                  background: 'var(--app-bg-base, var(--bg-base))',
                  border: '1px solid var(--border)',
                }}>
                  <div style={{ fontSize: 7, letterSpacing: '0.12em', color: 'var(--text-muted)', textTransform: 'uppercase' }}>{t('progress.detail.stdinLines')}</div>
                  <div style={{ fontSize: 10, color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>{mod.stdin_lines_count}</div>
                </div>
              )}

              {mod.stderr_preview && (
                <div>
                  <div style={{ fontSize: 7, letterSpacing: '0.12em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 4 }}>{t('progress.detail.stderrPreview')}</div>
                  <CodeBlock>{mod.stderr_preview}</CodeBlock>
                </div>
              )}

              {mod.stdout_preview && (
                <div>
                  <div style={{ fontSize: 7, letterSpacing: '0.12em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 4 }}>{t('progress.detail.stdoutPreview')}</div>
                  <CodeBlock>{mod.stdout_preview}</CodeBlock>
                </div>
              )}
            </div>
          </details>
        )}

        {(outcome.code === 'validEmpty' || outcome.code === 'notApplicable' || outcome.code === 'noInput') && !mod.stdout_preview && !mod.stderr_preview && (
          <div style={{
            padding: '8px 10px',
            borderRadius: 4,
            background: 'rgba(139,152,168,0.06)',
            border: '1px solid rgba(139,152,168,0.18)',
            color: 'var(--text-secondary)',
            fontSize: 9,
            lineHeight: 1.5,
          }}>
            {t(`progress.detail.emptyBody.${outcome.code}`)}
          </div>
        )}

        {outcome.code === 'parserGap' && !mod.stdout_preview && !mod.stderr_preview && (
          <div style={{
            padding: '8px 10px',
            borderRadius: 4,
            background: 'rgba(139,152,168,0.06)',
            border: '1px solid rgba(139,152,168,0.18)',
            color: 'var(--text-secondary)',
            fontSize: 9,
            lineHeight: 1.5,
          }}>
            {t('progress.detail.noNormalizedBody')}
          </div>
        )}

        {/* timing */}
        {(mod.started_at || mod.completed_at) && (
          <div>
            <div style={{ fontSize: 7, letterSpacing: '0.12em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 4 }}>{t('progress.detail.timing')}</div>
            <div style={{ fontSize: 9, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 3 }}>
              {mod.started_at && <span>{t('progress.detail.started')}: {fmtTime(mod.started_at)}</span>}
              {mod.completed_at && <span>{t('progress.detail.completedAt')}: {fmtTime(mod.completed_at)}</span>}
            </div>
          </div>
        )}
      </div>

      {/* footer actions */}
      {retryEligible && onRetry && (
        <div style={{ padding: '10px 14px', borderTop: '1px solid var(--border)' }}>
          {retryDisabledReason && (
            <div style={{
              marginBottom: 7,
              color: 'var(--text-muted)',
              fontSize: 7,
              letterSpacing: '0.08em',
              lineHeight: 1.35,
            }}>
              {retryDisabledReason}
            </div>
          )}
          <button type="button" onClick={() => onRetry(mod.id)} disabled={retryBlocked} style={{
            width: '100%', padding: '7px', borderRadius: 4,
            background: retryBlocked ? 'rgba(139,152,168,0.06)' : 'rgba(230,92,0,0.1)',
            border: retryBlocked ? '1px solid var(--border)' : '1px solid rgba(230,92,0,0.3)',
            cursor: retryBlocked ? 'not-allowed' : 'pointer',
            fontFamily: 'inherit', fontSize: 8,
            letterSpacing: '0.12em',
            color: retryBlocked ? 'var(--text-muted)' : 'var(--accent-orange)',
            textTransform: 'uppercase',
            opacity: retryBlocked ? 0.7 : 1,
          }}>↺ {t('progress.detail.retryModule')}</button>
        </div>
      )}
    </div>
  )
}
