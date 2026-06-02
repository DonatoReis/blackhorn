import React from 'react'
import type { ModuleState } from '../../store/scan'
import type { ScanStatus } from '../../lib/tauri'

const STATUS_CONFIG = {
  pending:   { color: 'var(--text-muted)',     label: 'PENDING',    dot: 'var(--text-muted)' },
  running:   { color: 'var(--accent-orange)',  label: 'RUNNING',    dot: 'var(--accent-orange)' },
  completed: { color: 'var(--accent-teal)',    label: 'COMPLETED',  dot: 'var(--accent-teal)' },
  failed:    { color: 'var(--critical)',        label: 'FAILED',     dot: 'var(--critical)' },
  timed_out: { color: 'var(--medium)',          label: 'TIMED OUT',  dot: 'var(--medium)' },
  skipped:   { color: 'var(--text-secondary)', label: 'SKIPPED',    dot: 'var(--text-secondary)' },
} as const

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

function traceFor(mod: ModuleState) {
  const text = `${mod.error_message ?? ''} ${mod.stderr_preview ?? ''} ${mod.skip_reason ?? ''}`.toLowerCase()
  if (mod.status === 'running') {
    return { confidence: 50, outcome: 'running', reason: 'module is still collecting evidence' }
  }
  if (mod.status === 'pending') {
    return { confidence: 0, outcome: 'pending', reason: 'module has not executed yet' }
  }
  if (mod.status === 'skipped') {
    const reason = mod.skip_reason || 'module skipped by policy or unmet precondition'
    return { confidence: reason ? 70 : 45, outcome: 'skipped', reason }
  }
  if (mod.status === 'timed_out') {
    return { confidence: 30, outcome: 'timeout', reason: 'runtime exceeded the configured module budget' }
  }
  if (mod.status === 'failed') {
    const runtimeMismatch = text.includes('unsupported operand type(s) for |') || text.includes('python runtime incompat')
    return {
      confidence: runtimeMismatch ? 72 : 35,
      outcome: runtimeMismatch ? 'tool/runtime issue' : 'failed execution',
      reason: mod.error_message || mod.stderr_preview || 'module exited with an error before producing usable evidence',
    }
  }
  if (mod.outputs_count > 0) {
    return {
      confidence: mod.outputs_count >= 3 ? 88 : 76,
      outcome: 'evidence produced',
      reason: `${mod.outputs_count} normalized output${mod.outputs_count === 1 ? '' : 's'} stored for this module`,
    }
  }
  return {
    confidence: 56,
    outcome: 'no normalized output',
    reason: 'execution finished, but parser/evidence extraction produced no normalized records',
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

function suggestedAction(mod: ModuleState): string | null {
  const text = `${mod.error_message ?? ''} ${mod.stderr_preview ?? ''} ${mod.skip_reason ?? ''}`.toLowerCase()
  if (mod.skip_reason?.toLowerCase().includes('binary not installed')) {
    return 'Install the missing tool from Tools, then retry this module.'
  }
  if (mod.status === 'timed_out') {
    return 'Increase this module timeout in Settings or rerun with a narrower target.'
  }
  if (text.includes('unsupported operand type(s) for |') || text.includes('python runtime incompat')) {
    return 'Python runtime incompatível; reparar ferramentas/Python na tela Tools.'
  }
  if (text.includes('no such file') || text.includes('command not found')) {
    return 'Check the resolved binary path and reinstall the tool from Tools.'
  }
  if (text.includes('exited with code 64') || text.includes('usage:')) {
    return 'The command rejected its arguments. Review the command preview and module wrapper.'
  }
  if (text.includes('permission denied')) {
    return 'Fix executable permissions for the resolved binary or reinstall the managed tool.'
  }
  if (text.includes('network') || text.includes('timeout') || text.includes('connection refused')) {
    return 'Verify internet/DNS connectivity, then retry with a lower rate limit.'
  }
  if (mod.status === 'failed') {
    return 'Open stderr/stdout below, then retry after correcting the tool or target precondition.'
  }
  if (mod.status === 'completed' && mod.outputs_count === 0) {
    return 'No normalized output was produced. Check stdout to confirm whether the target had no data or parser rules need adjustment.'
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
  const noFindings = mod.status === 'completed' && mod.outputs_count === 0
  const sc = noFindings
    ? { color: 'var(--text-secondary)', label: 'NO FINDINGS', dot: 'var(--text-secondary)' }
    : STATUS_CONFIG[mod.status] ?? STATUS_CONFIG.skipped
  const action = suggestedAction(mod)
  const retryEligible = mod.status === 'failed' || mod.status === 'timed_out' || mod.status === 'skipped' || noFindings
  const retryBlocked = scanStatus === 'running' || scanStatus === 'paused' || scanStatus === 'planning' || scanStatus === 'awaiting_approval'
  const retryDisabledReason = retryBlocked
    ? 'Retry fica disponível quando o scan atual terminar.'
    : null
  const trace = traceFor(mod)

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
              {sc.label}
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
            ['DURATION', fmtMs(mod.duration_ms)],
            ['OUTPUTS', String(mod.outputs_count)],
            ['EXIT CODE', mod.exit_code != null ? String(mod.exit_code) : '–'],
          ].map(([k, v]) => (
            <div key={k} style={{ background: 'var(--app-bg-elevated, var(--bg-elevated))', borderRadius: 4, padding: '6px 8px', textAlign: 'center' }}>
              <div style={{ fontSize: 7, letterSpacing: '0.12em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 2 }}>{k}</div>
              <div style={{ fontSize: 12, color: 'var(--text-primary)', fontWeight: 500 }}>{v}</div>
            </div>
          ))}
        </div>

        <div>
          <div style={{ fontSize: 7, letterSpacing: '0.12em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 4 }}>DECISION TRACE</div>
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
              <span style={{ fontSize: 7.5, color: 'var(--text-muted)', letterSpacing: '0.12em', textTransform: 'uppercase' }}>Outcome</span>
              <span style={{ fontSize: 8, color: 'var(--text-secondary)', textAlign: 'right', textTransform: 'uppercase' }}>{trace.outcome}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
              <span style={{ fontSize: 7.5, color: 'var(--text-muted)', letterSpacing: '0.12em', textTransform: 'uppercase' }}>Confidence</span>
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
            <div style={{ fontSize: 7, letterSpacing: '0.12em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 4 }}>SKIP REASON</div>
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
            <div style={{ fontSize: 7, letterSpacing: '0.12em', color: 'var(--critical)', textTransform: 'uppercase', marginBottom: 4 }}>ERROR</div>
            <div style={{
              padding: '7px 10px', borderRadius: 4, background: 'rgba(255,59,48,0.06)',
              border: '1px solid rgba(255,59,48,0.2)', fontSize: 9, color: 'var(--critical)',
              lineHeight: 1.5, wordBreak: 'break-word',
            }}>{mod.error_message}</div>
          </div>
        )}

        {action && (
          <div>
            <div style={{ fontSize: 7, letterSpacing: '0.12em', color: 'var(--accent-orange)', textTransform: 'uppercase', marginBottom: 4 }}>SUGGESTED ACTION</div>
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
            <div style={{ fontSize: 7, letterSpacing: '0.12em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 4 }}>RESOLVED BINARY</div>
            <CodeBlock>{mod.resolved_binary}</CodeBlock>
          </div>
        )}

        {(mod.command_preview || mod.process_id) && (
          <div>
            <div style={{ fontSize: 7, letterSpacing: '0.12em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 4 }}>PROCESS</div>
            <CodeBlock>{[
              mod.process_id ? `PID: ${mod.process_id}` : '',
              mod.command_preview ? `CMD: ${mod.command_preview}` : '',
            ].filter(Boolean).join('\n')}</CodeBlock>
          </div>
        )}

        {/* stdin lines */}
        {mod.stdin_lines_count != null && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <div style={{ fontSize: 7, letterSpacing: '0.12em', color: 'var(--text-muted)', textTransform: 'uppercase' }}>STDIN LINES</div>
            <div style={{ fontSize: 11, color: 'var(--text-primary)' }}>{mod.stdin_lines_count}</div>
          </div>
        )}

        {/* stderr preview */}
        {mod.stderr_preview && (
          <div>
            <div style={{ fontSize: 7, letterSpacing: '0.12em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 4 }}>STDERR (preview)</div>
            <CodeBlock>{mod.stderr_preview}</CodeBlock>
          </div>
        )}

        {mod.stdout_preview && (
          <div>
            <div style={{ fontSize: 7, letterSpacing: '0.12em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 4 }}>STDOUT (preview)</div>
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
            Module finished successfully and returned no normalized findings or assets.
          </div>
        )}

        {/* timing */}
        {(mod.started_at || mod.completed_at) && (
          <div>
            <div style={{ fontSize: 7, letterSpacing: '0.12em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 4 }}>TIMING</div>
            <div style={{ fontSize: 9, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 3 }}>
              {mod.started_at && <span>Started: {fmtTime(mod.started_at)}</span>}
              {mod.completed_at && <span>Completed: {fmtTime(mod.completed_at)}</span>}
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
          }}>↺ RETRY MODULE</button>
        </div>
      )}
    </div>
  )
}
