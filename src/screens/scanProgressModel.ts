import type { Asset, Decision, ScanMetrics, ScanPlanPreview, ScanSummary } from '../lib/tauri'
import type { ModuleState as StoreModuleState } from '../store/scan'

export interface LogEntry {
  id: number
  time: string
  module: string
  value: string
  type: 'SUBDOMAIN' | 'RESOLVED' | 'WEB' | 'FINDING' | 'PORT' | 'SECRET'
  severity?: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW'
}

export interface ProgressModuleState {
  id: string
  name: string
  category: string
  status: 'pending' | 'running' | 'done' | 'failed' | 'skipped'
  progress: number
  assets: number
  findings: number
  elapsed: number
  stage: number
  error?: string
}

export function logTypeFor(moduleId: string, preview: string): LogEntry['type'] {
  if (preview.startsWith('[')) return 'FINDING'
  if (moduleId.includes('subfinder')) return 'SUBDOMAIN'
  if (moduleId.includes('dnsx')) return 'RESOLVED'
  if (moduleId.includes('naabu')) return 'PORT'
  if (moduleId.includes('trufflehog') || moduleId.includes('gitleaks')) return 'SECRET'
  return 'WEB'
}

export function logSeverity(value: string): LogEntry['severity'] {
  const normalized = value.toUpperCase()
  if (
    normalized === 'CRITICAL' ||
    normalized === 'HIGH' ||
    normalized === 'MEDIUM' ||
    normalized === 'LOW'
  ) {
    return normalized
  }
  return undefined
}

export function storeStatusToView(status?: StoreModuleState['status']): ProgressModuleState['status'] {
  if (status === 'completed' || status === 'timed_out') return 'done'
  if (status === 'skipped') return 'skipped'
  if (status === 'running') return 'running'
  if (status === 'failed') return 'failed'
  return 'pending'
}

export function progressFor(status: ProgressModuleState['status']) {
  if (status === 'done' || status === 'failed' || status === 'skipped') return 100
  if (status === 'running') return 35
  return 0
}

export function timestampMs(value?: string) {
  if (!value) return undefined
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? ms : undefined
}

export function formatEventTime(value: number | undefined) {
  if (value == null || !Number.isFinite(value)) return '--:--:--'
  return new Date(value).toLocaleTimeString('pt-BR', { hour12: false })
}

export function elapsedSecondsFor(
  state: StoreModuleState | undefined,
  viewStatus: ProgressModuleState['status'],
  nowMs: number
) {
  if (!state) return 0
  if (state.duration_ms != null) {
    return state.duration_ms > 0 ? Math.max(1, Math.ceil(state.duration_ms / 1000)) : 0
  }

  const started = timestampMs(state.started_at)
  const completed = timestampMs(state.completed_at)
  if (started && completed && completed >= started) {
    const durationMs = completed - started
    return durationMs > 0 ? Math.max(1, Math.ceil(durationMs / 1000)) : 0
  }

  if (viewStatus === 'running' && started) {
    return Math.max(0, Math.floor((nowMs - started) / 1000))
  }

  return 0
}

function confidenceForDecision(action: Decision['action'], outputs: number, reason: string) {
  if (action === 'executed') {
    if (outputs >= 3) return 88
    if (outputs > 0) return 76
    return 56
  }
  if (action === 'skipped') return reason ? 70 : 45
  return reason ? 35 : 25
}

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`
}

export function formatRate(bytesPerSecond: number) {
  return `${formatBytes(bytesPerSecond)}/s`
}

export function formatDb(value?: number) {
  return value == null ? '—' : `${Math.round(value)}dB`
}

export function formatDbm(value?: number) {
  return value == null ? '—' : `${Math.round(value)}dBm`
}

export function formatFrequencyMhz(value?: number) {
  if (!value) return '—'
  return `${(value / 1000).toFixed(value % 1000 === 0 ? 0 : 2)}GHz`
}

export function shortChannel(value?: string) {
  if (!value) return '—'
  const match = value.match(/\d+/)
  return match ? `CH ${match[0]}` : value
}

export function logTypeForAsset(asset: Asset): LogEntry['type'] {
  if (asset.type === 'subdomain') return 'SUBDOMAIN'
  if (asset.type === 'ip' || asset.type === 'dns_record') return 'RESOLVED'
  if (asset.type === 'port') return 'PORT'
  if (asset.type === 'repository') return 'SECRET'
  return 'WEB'
}

export function formatElapsed(secs: number) {
  if (secs <= 0) return '0s'
  const h = Math.floor(secs / 3600)
  const m = Math.floor((secs % 3600) / 60)
  const s = secs % 60
  if (h > 0) return `${h}h ${m}m`
  if (m > 0) return `${m}m ${s}s`
  return `${s}s`
}

export function moduleColor(status: ProgressModuleState['status']) {
  if (status === 'running') return 'var(--accent-teal)'
  if (status === 'failed') return 'var(--critical)'
  if (status === 'skipped') return 'var(--text-muted)'
  if (status === 'done') return 'var(--text-secondary)'
  return 'rgba(139,152,168,0.75)'
}

export function moduleLineColor(status: ProgressModuleState['status']) {
  if (status === 'running') return 'var(--accent-teal)'
  if (status === 'failed') return 'var(--critical)'
  if (status === 'skipped') return 'rgba(139,152,168,0.38)'
  return 'rgba(139,152,168,0.55)'
}

export function formatModuleElapsed(mod: ProgressModuleState) {
  if (mod.elapsed <= 0) return '00:00'
  const mins = Math.floor(mod.elapsed / 60)
  const secs = mod.elapsed % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

export function deriveObservabilityMetrics({
  plan,
  moduleStates,
  nowMs,
  summary,
  scanId,
  assetsCount,
  findingsCount,
}: {
  plan: ScanPlanPreview | null | undefined
  moduleStates: Record<string, StoreModuleState>
  nowMs: number
  summary: ScanSummary | null | undefined
  scanId: string | null | undefined
  assetsCount: number
  findingsCount: number
}): { metrics: ScanMetrics; decisions: Decision[] } | null {
  const planModules = plan?.modules ?? []
  const planStages = plan?.stages ?? []
  const sourceModules = planModules.length > 0
    ? planModules.map((mod) => ({
      id: mod.id,
      name: mod.name,
      stage: Math.max(1, (planStages.findIndex(s => s.includes(mod.id)) + 1) || 1),
    }))
    : Object.values(moduleStates).map((mod) => ({
      id: mod.id,
      name: mod.name,
      stage: mod.stage ?? 1,
    }))

  if (sourceModules.length === 0) return null

  let outputsTotal = 0
  let executed = 0
  let skipped = 0
  let failed = 0
  let firstStart = Number.POSITIVE_INFINITY
  let lastSeen = 0
  const durations: number[] = []
  const decisions: Decision[] = []

  const modules = sourceModules.map((mod) => {
    const state = moduleStates[mod.id]
    const started = timestampMs(state?.started_at)
    const completed = timestampMs(state?.completed_at)
    const duration = state?.duration_ms ?? (
      started && completed && completed >= started
        ? completed - started
        : state?.status === 'running' && started
          ? Math.max(0, nowMs - started)
          : 0
    )
    const status = state?.status ?? 'queued'
    const outputs = state?.outputs_count ?? 0

    outputsTotal += outputs
    if (duration > 0) durations.push(duration)
    if (started) firstStart = Math.min(firstStart, started)
    if (completed) lastSeen = Math.max(lastSeen, completed)
    if (started && status === 'running') lastSeen = Math.max(lastSeen, nowMs)

    if (status === 'completed') executed += 1
    if (status === 'skipped') skipped += 1
    if (status === 'failed' || status === 'timed_out') failed += 1

    if (status === 'completed' || status === 'failed' || status === 'timed_out' || status === 'skipped') {
      const action: Decision['action'] = status === 'skipped'
        ? 'skipped'
        : status === 'failed' || status === 'timed_out'
          ? 'failed'
          : 'executed'
      const reason = state?.skip_reason
        ?? state?.error_message
        ?? (status === 'timed_out'
          ? 'module timed out'
          : outputs > 0
            ? `produced ${outputs} normalized output${outputs === 1 ? '' : 's'}`
            : 'completed with no normalized outputs')

      decisions.push({
        timestamp: state?.completed_at ?? state?.started_at ?? new Date(nowMs).toISOString(),
        module_id: mod.id,
        module_name: state?.name ?? mod.name,
        action,
        reason,
        confidence: confidenceForDecision(action, outputs, reason),
        duration_ms: duration,
        outputs,
        stage: state?.stage ?? mod.stage,
      })
    }

    return {
      module_id: mod.id,
      status,
      duration_ms: duration,
      outputs,
    }
  })

  const elapsedMs = summary?.duration_secs
    ? Math.max(0, summary.duration_secs * 1000)
    : Number.isFinite(firstStart)
      ? Math.max(0, (lastSeen || nowMs) - firstStart)
      : durations.reduce((sum, value) => sum + value, 0)
  const avgLatency = durations.length
    ? Math.round(durations.reduce((sum, value) => sum + value, 0) / durations.length)
    : 0
  const explainedDecisions = decisions.filter(decision => decision.reason.trim()).length
  const avgConfidence = decisions.length
    ? Math.round(decisions.reduce((sum, decision) => sum + decision.confidence, 0) / decisions.length)
    : 0

  const metrics: ScanMetrics = {
    scan_id: scanId ?? '',
    elapsed_ms: elapsedMs,
    modules_total: sourceModules.length,
    modules_executed: executed,
    modules_skipped: skipped,
    modules_failed: failed,
    outputs_total: outputsTotal,
    assets_found: summary?.assets_found ?? assetsCount,
    findings_found: summary?.findings_count ?? findingsCount,
    avg_latency_ms: avgLatency,
    skip_rate: sourceModules.length > 0 ? skipped / sourceModules.length : 0,
    modules_avoided: skipped,
    avg_confidence: avgConfidence,
    explainability_rate: decisions.length > 0 ? explainedDecisions / decisions.length : 0,
    modules,
    decisions: decisions.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp)),
  }

  return { metrics, decisions: metrics.decisions }
}
