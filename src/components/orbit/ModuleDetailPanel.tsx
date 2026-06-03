import React from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import type { ModuleState } from '../../store/scan'
import type { ScanStatus } from '../../lib/tauri'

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
  const text = `${mod.error_message ?? ''} ${mod.stderr_preview ?? ''} ${mod.skip_reason ?? ''}`.toLowerCase()
  if (mod.status === 'running') {
    return { confidence: 50, outcome: t('progress.detail.outcomes.running'), reason: t('progress.detail.reasons.running') }
  }
  if (mod.status === 'pending') {
    return { confidence: 0, outcome: t('progress.detail.outcomes.pending'), reason: t('progress.detail.reasons.pending') }
  }
  if (mod.status === 'skipped') {
    const reason = mod.skip_reason || t('progress.detail.reasons.skipped')
    return { confidence: reason ? 70 : 45, outcome: t('progress.detail.outcomes.skipped'), reason }
  }
  if (mod.status === 'timed_out') {
    return { confidence: 30, outcome: t('progress.detail.outcomes.timeout'), reason: t('progress.detail.reasons.timeout') }
  }
  if (mod.status === 'failed') {
    const runtimeMismatch = text.includes('unsupported operand type(s) for |') || text.includes('python runtime incompat')
    return {
      confidence: runtimeMismatch ? 72 : 35,
      outcome: runtimeMismatch ? t('progress.detail.outcomes.runtimeIssue') : t('progress.detail.outcomes.failed'),
      reason: mod.error_message || mod.stderr_preview || t('progress.detail.reasons.failed'),
    }
  }
  if (mod.outputs_count > 0) {
    return {
      confidence: mod.outputs_count >= 3 ? 88 : 76,
      outcome: t('progress.detail.outcomes.evidence'),
      reason: t('progress.detail.reasons.outputsStored', { count: mod.outputs_count }),
    }
  }
  return {
    confidence: 56,
    outcome: t('progress.detail.outcomes.noOutput'),
    reason: t('progress.detail.reasons.noOutput'),
  }
}

function confidenceColor(score: number) {
  if (score >= 75) return 'var(--accent-teal)'
  if (score >= 45) return 'var(--medium)'
  return 'var(--critical)'
}

function CodeBlock({ children }: { children: string }) {
  return (
    <pre style={{
      margin: 0, padding: '8px 10px', borderRadius: 4,
      background: 'var(--app-bg-base, var(--bg-base))', border: '1px solid var(--border)',
      fontSize: 9, color: 'var(--text-secondary)', fontFamily: 'var(--app-mono-font-family)',
      lineHeight: 1.5, whiteSpace: 'pre-wrap', wordBreak: 'break-all',
      maxHeight: 120, overflowY: 'auto',
    }}>{children}</pre>
  )
}

function suggestedAction(mod: ModuleState, t: ScanT): string | null {
  const text = `${mod.error_message ?? ''} ${mod.stderr_preview ?? ''} ${mod.skip_reason ?? ''}`.toLowerCase()
  if (mod.skip_reason?.toLowerCase().includes('binary not installed')) {
    return t('progress.detail.actions.installMissingTool')
  }
  if (mod.status === 'timed_out') {
    return t('progress.detail.actions.increaseTimeout')
  }
  if (text.includes('unsupported operand type(s) for |') || text.includes('python runtime incompat')) {
    return t('progress.detail.actions.fixPythonRuntime')
  }
  if (text.includes('no such file') || text.includes('command not found')) {
    return t('progress.detail.actions.checkBinary')
  }
  if (text.includes('exited with code 64') || text.includes('usage:')) {
    return t('progress.detail.actions.reviewArguments')
  }
  if (text.includes('permission denied')) {
    return t('progress.detail.actions.fixPermissions')
  }
  if (text.includes('network') || text.includes('timeout') || text.includes('connection refused')) {
    return t('progress.detail.actions.checkNetwork')
  }
  if (mod.status === 'failed') {
    return t('progress.detail.actions.openLogs')
  }
  if (mod.status === 'completed' && mod.outputs_count === 0) {
    return t('progress.detail.actions.noNormalizedOutput')
  }
  return null
}

interface Props {
  module: ModuleState
  onClose: () => void
  onRetry?: (moduleId: string) => void
  scanStatus?: ScanStatus | 'idle'
}

export function ModuleDetailPanel({ module: mod, onClose, onRetry, scanStatus = 'idle' }: Props) {
  const { t } = useTranslation('scan')
  const noFindings = mod.status === 'completed' && mod.outputs_count === 0
  const sc = noFindings
    ? { color: 'var(--text-secondary)', labelKey: 'noFindings', dot: 'var(--text-secondary)' }
    : STATUS_CONFIG[mod.status] ?? STATUS_CONFIG.skipped
  const action = suggestedAction(mod, t)
  const retryEligible = mod.status === 'failed' || mod.status === 'timed_out' || mod.status === 'skipped' || noFindings
  const retryBlocked = scanStatus === 'running' || scanStatus === 'paused' || scanStatus === 'planning' || scanStatus === 'awaiting_approval'
  const retryDisabledReason = retryBlocked
    ? t('progress.detail.retryAvailableWhenDone')
    : null
  const trace = traceFor(mod, t)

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
            background: 'rgba(0,200,204,0.035)',
            border: '1px solid rgba(0,200,204,0.14)',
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
            }}>{mod.skip_reason}</div>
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
            }}>{mod.error_message}</div>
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

        {/* resolved binary */}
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

        {/* stdin lines */}
        {mod.stdin_lines_count != null && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <div style={{ fontSize: 7, letterSpacing: '0.12em', color: 'var(--text-muted)', textTransform: 'uppercase' }}>{t('progress.detail.stdinLines')}</div>
            <div style={{ fontSize: 11, color: 'var(--text-primary)' }}>{mod.stdin_lines_count}</div>
          </div>
        )}

        {/* stderr preview */}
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

        {noFindings && !mod.stdout_preview && !mod.stderr_preview && (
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
