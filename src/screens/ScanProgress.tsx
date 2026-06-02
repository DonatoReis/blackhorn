import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { ModuleDetailPanel } from '../components/orbit/ModuleDetailPanel'
import { ScanTimeline } from '../components/orbit/ScanTimeline'
import { Waveform } from '../components/orbit/Waveform'
import { DataMatrixFeed } from '../components/orbit/DataMatrixFeed'
import { OrbitalMap } from '../components/orbit/OrbitalMap'
import { AssetRadar } from '../components/orbit/AssetRadar'
import { ObservabilityPanel } from '../components/orbit/ObservabilityPanel'
import { useNetworkTelemetry } from '../hooks/useNetworkTelemetry'
import { useDocumentVisible } from '../hooks/useDocumentVisible'
import type { Asset, Finding, ScanPlanPreview, ScanStatus, ScanSummary, ScanMetrics, Decision } from '../lib/tauri'
import type { ModuleState as StoreModuleState } from '../store/scan'

interface LogEntry {
  id: number
  time: string
  module: string
  value: string
  type: 'SUBDOMAIN' | 'RESOLVED' | 'WEB' | 'FINDING' | 'PORT' | 'SECRET'
  severity?: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW'
}

interface ModuleState {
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

type CriticalAlert = { id: string; title: string } | null

interface ScanProgressProps {
  target: string
  scanId?: string | null
  plan?: ScanPlanPreview | null
  status?: ScanStatus | 'idle'
  moduleStates?: Record<string, StoreModuleState>
  recentOutputs?: Array<{ module_id: string; preview: string; ts: number }>
  findings?: Finding[]
  assets?: Asset[]
  summary?: ScanSummary | null
  metrics?: ScanMetrics | null
  decisions?: Decision[]
  onViewFindings: () => void
  onCancel: () => void
  onPause?: () => void
  onResume?: () => void
  onRetryModule?: (moduleId: string) => void | Promise<void>
  focusMode?: boolean
  onToggleFocus?: () => void
}

const TYPE_COLORS: Record<string, string> = {
  SUBDOMAIN: 'var(--text-primary)',
  RESOLVED:  'var(--text-primary)',
  WEB:       'var(--accent-teal)',
  FINDING:   'var(--accent-orange)',
  PORT:      'var(--text-secondary)',
  SECRET:    'var(--critical)',
}

const STATUS_ICONS: Record<string, string> = {
  pending: '○',
  running: '◉',
  done:    '●',
  failed:  '⚠',
  skipped: '⊘',
}

function logTypeFor(moduleId: string, preview: string): LogEntry['type'] {
  if (preview.startsWith('[')) return 'FINDING'
  if (moduleId.includes('subfinder')) return 'SUBDOMAIN'
  if (moduleId.includes('dnsx')) return 'RESOLVED'
  if (moduleId.includes('naabu')) return 'PORT'
  if (moduleId.includes('trufflehog') || moduleId.includes('gitleaks')) return 'SECRET'
  return 'WEB'
}

function logSeverity(value: string): LogEntry['severity'] {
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

function storeStatusToView(status?: StoreModuleState['status']): ModuleState['status'] {
  if (status === 'completed' || status === 'timed_out') return 'done'
  if (status === 'skipped') return 'skipped'
  if (status === 'running') return 'running'
  if (status === 'failed') return 'failed'
  return 'pending'
}

function progressFor(status: ModuleState['status']) {
  if (status === 'done' || status === 'failed' || status === 'skipped') return 100
  if (status === 'running') return 35
  return 0
}

function timestampMs(value?: string) {
  if (!value) return undefined
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? ms : undefined
}

function formatEventTime(value: number | undefined) {
  if (value == null || !Number.isFinite(value)) return '--:--:--'
  return new Date(value).toLocaleTimeString('pt-BR', { hour12: false })
}

function elapsedSecondsFor(state: StoreModuleState | undefined, viewStatus: ModuleState['status'], nowMs: number) {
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

function formatRate(bytesPerSecond: number) {
  return `${formatBytes(bytesPerSecond)}/s`
}

function formatDb(value?: number) {
  return value == null ? '—' : `${Math.round(value)}dB`
}

function formatDbm(value?: number) {
  return value == null ? '—' : `${Math.round(value)}dBm`
}

function formatFrequencyMhz(value?: number) {
  if (!value) return '—'
  return `${(value / 1000).toFixed(value % 1000 === 0 ? 0 : 2)}GHz`
}

function shortChannel(value?: string) {
  if (!value) return '—'
  const match = value.match(/\d+/)
  return match ? `CH ${match[0]}` : value
}

function logTypeForAsset(asset: Asset): LogEntry['type'] {
  if (asset.type === 'subdomain') return 'SUBDOMAIN'
  if (asset.type === 'ip' || asset.type === 'dns_record') return 'RESOLVED'
  if (asset.type === 'port') return 'PORT'
  if (asset.type === 'repository') return 'SECRET'
  return 'WEB'
}

export function ScanProgress({
  target,
  scanId,
  plan,
  status = 'idle',
  moduleStates = {},
  recentOutputs = [],
  findings = [],
  assets = [],
  summary,
  metrics = null,
  decisions = [],
  onViewFindings,
  onCancel,
  onPause,
  onResume,
  onRetryModule,
  focusMode = false,
  onToggleFocus,
}: ScanProgressProps) {
  const documentVisible = useDocumentVisible()
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [criticalAlert, setCriticalAlert] = useState<CriticalAlert>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [selectedModuleId, setSelectedModuleId] = useState<string | null>(null)
  const [cancelConfirm, setCancelConfirm] = useState(false)
  const logContainerRef = useRef<HTMLDivElement>(null)
  const dismissedCriticalIdRef = useRef<string | null>(null)

  // Mapa module_id → count de findings — recalculado só quando findings muda
  const findingsByModule = useMemo(() => {
    const map: Record<string, number> = {}
    for (const f of findings) {
      map[f.module_id] = (map[f.module_id] ?? 0) + 1
    }
    return map
  }, [findings])

  // Módulos memoizados — recalcula só quando plan/moduleStates/status/nowMs/findingsByModule mudam
  const displayModules = useMemo<ModuleState[]>(() => {
    if (!plan) return []
    return plan.modules.map(mod => {
      const stage = Math.max(1, (plan.stages.findIndex(s => s.includes(mod.id)) + 1) || 1)
      const state = moduleStates[mod.id]
      const viewStatus = storeStatusToView(state?.status)
      return {
        id: mod.id,
        name: mod.name,
        category: mod.category,
        status: status === 'completed' && viewStatus === 'pending' ? 'done' : viewStatus,
        progress: status === 'completed' && viewStatus === 'pending' ? 100 : progressFor(viewStatus),
        assets: state?.outputs_count ?? 0,
        findings: findingsByModule[mod.id] ?? 0,
        elapsed: elapsedSecondsFor(state, viewStatus, nowMs),
        stage,
        ...(state?.error_message == null ? {} : { error: state.error_message }),
      }
    })
  }, [plan, moduleStates, status, nowMs, findingsByModule])

  // Logs de eventos — memoizados, recalcula só quando recentOutputs/assets/findings mudam
  const displayLogs = useMemo<LogEntry[]>(() => {
    if (!plan) return logs
    const eventLogs: LogEntry[] = recentOutputs.slice().reverse().map((entry, i) => {
      const severity = entry.preview.includes('[critical]') || entry.preview.includes('[CRITICAL]')
        ? 'CRITICAL' as const
        : undefined
      return {
        id: entry.ts + i,
        time: formatEventTime(entry.ts),
        module: entry.module_id.split('.').pop() || entry.module_id,
        value: entry.preview,
        type: logTypeFor(entry.module_id, entry.preview),
        ...(severity ? { severity } : {}),
      }
    })
    if (eventLogs.length) return eventLogs
    return [
      ...assets.slice(-60).map((asset, i) => ({
        id: 100000 + i,
        time: formatEventTime(timestampMs(asset.last_seen || asset.first_seen) ?? Date.now()),
        module: asset.type,
        value: asset.value,
        type: logTypeForAsset(asset),
      })),
      ...findings.slice(-40).map((finding, i) => {
        const severity = logSeverity(finding.severity)
        return {
          id: 200000 + i,
          time: formatEventTime(timestampMs(finding.found_at) ?? Date.now()),
          module: finding.module_id.split('.').pop() || finding.module_id,
          value: finding.title,
          type: 'FINDING' as const,
          ...(severity ? { severity } : {}),
        }
      }),
    ]
  }, [plan, recentOutputs, assets, findings, logs])

  // Eventos para a matrix — memoizados separadamente (aba diferente do log)
  const matrixEvents = useMemo(() => {
    if (!plan) return recentOutputs
    return [
      ...recentOutputs.map(entry => ({ module_id: entry.module_id, preview: entry.preview, ts: entry.ts })),
      ...assets.map(asset => ({
        module_id: `asset.${asset.type}`,
        preview: asset.value,
        ts: timestampMs(asset.last_seen || asset.first_seen) ?? Date.now(),
      })),
      ...findings.map(finding => ({
        module_id: finding.module_id,
        preview: `[${finding.severity.toUpperCase()}] ${finding.title}`,
        ts: timestampMs(finding.found_at) ?? Date.now(),
      })),
    ].sort((a, b) => a.ts - b.ts)
  }, [plan, recentOutputs, assets, findings])

  const derivedObservability = useMemo(() => {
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

    const derivedDecisions: Decision[] = []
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

        derivedDecisions.push({
          timestamp: state?.completed_at ?? state?.started_at ?? new Date(nowMs).toISOString(),
          module_id: mod.id,
          module_name: state?.name ?? mod.name,
          action,
          reason,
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

    const fallbackMetrics: ScanMetrics = {
      scan_id: scanId ?? '',
      elapsed_ms: elapsedMs,
      modules_total: sourceModules.length,
      modules_executed: executed,
      modules_skipped: skipped,
      modules_failed: failed,
      outputs_total: outputsTotal,
      assets_found: summary?.assets_found ?? assets.length,
      findings_found: summary?.findings_count ?? findings.length,
      avg_latency_ms: avgLatency,
      skip_rate: sourceModules.length > 0 ? skipped / sourceModules.length : 0,
      modules,
      decisions: derivedDecisions.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp)),
    }

    return { metrics: fallbackMetrics, decisions: fallbackMetrics.decisions }
  }, [assets.length, findings.length, moduleStates, nowMs, plan, scanId, summary])

  const observabilityDecisions = decisions.length > 0
    ? decisions
    : derivedObservability?.decisions ?? []
  const observabilityMetrics = metrics
    ? {
      ...metrics,
      modules: metrics.modules.length > 0 ? metrics.modules : derivedObservability?.metrics.modules ?? [],
      decisions: metrics.decisions.length > 0 ? metrics.decisions : observabilityDecisions,
    }
    : derivedObservability?.metrics ?? null

  const totalProgress = useMemo(() =>
    displayModules.length
      ? displayModules.reduce((s, m) => s + m.progress, 0) / displayModules.length
      : 0,
    [displayModules]
  )

  const isComplete = useMemo(() =>
    status === 'completed' || (displayModules.length > 0 && displayModules.every(m => m.status === 'done' || m.status === 'failed' || m.status === 'skipped')),
    [status, displayModules]
  )

  const networkSignal = useNetworkTelemetry(!isComplete)
  const networkDisplay = useMemo(() => {
    const quality = Math.round(networkSignal.signalQuality * 100)
    const snrDb = networkSignal.snrDb ?? (
      networkSignal.rssiDbm != null && networkSignal.noiseDbm != null
        ? networkSignal.rssiDbm - networkSignal.noiseDbm
        : undefined
    )
    const qualityColor = !networkSignal.online
      ? 'var(--critical)'
      : quality >= 72
        ? 'var(--accent-teal)'
        : quality >= 42
          ? 'var(--medium)'
          : 'var(--high)'
    const band = networkSignal.band ?? formatFrequencyMhz(networkSignal.frequencyMhz)
    return {
      quality,
      qualityColor,
      snrDb,
      band: band === '—' ? 'LINK' : band,
      channel: shortChannel(networkSignal.channel),
      tooltip: [
        `signal ${quality}%`,
        `RSSI ${formatDbm(networkSignal.rssiDbm)}`,
        `noise ${formatDbm(networkSignal.noiseDbm)}`,
        `SNR ${formatDb(snrDb)}`,
        `band ${band}`,
        `channel ${networkSignal.channel ?? '—'}`,
        `RX ${formatRate(networkSignal.rxBps)}`,
        `TX ${formatRate(networkSignal.txBps)}`,
        `${Math.round(networkSignal.packetRate)} pkt/s`,
      ].join(' · '),
    }
  }, [networkSignal])

  useEffect(() => {
    const latestCritical = findings
      .slice()
      .reverse()
      .find(f => f.severity.toUpperCase() === 'CRITICAL')

    if (!latestCritical) {
      dismissedCriticalIdRef.current = null
      setCriticalAlert(null)
      return
    }

    if (latestCritical.id === dismissedCriticalIdRef.current) return
    setCriticalAlert(current =>
      current?.id === latestCritical.id
        ? current
        : { id: latestCritical.id, title: latestCritical.title }
    )
  }, [findings])

  // auto-scroll log — só rola quando o comprimento muda, não em cada render
  const prevLogLen = useRef(0)
  useEffect(() => {
    if (displayLogs.length === prevLogLen.current) return
    prevLogLen.current = displayLogs.length
    const el = logContainerRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [displayLogs.length])

  const { currentStage, activeModules, stageNumbers, assetsFound } = useMemo(() => {
    const running = displayModules.filter(m => m.status === 'running')
    return {
      currentStage: running.length ? Math.max(...running.map(m => m.stage)) : 0,
      activeModules: running.length,
      stageNumbers: Array.from(new Set(displayModules.map(m => m.stage))).sort((a, b) => a - b),
      assetsFound: Math.max(assets.length, summary?.assets_found ?? 0),
    }
  }, [displayModules, assets.length, summary?.assets_found])

  type RightTab = 'matrix' | 'orbital' | 'radar' | 'observability' | 'timeline'
  const [rightTab, setRightTab] = useState<RightTab>('matrix')

  useEffect(() => {
    if (activeModules === 0 || !documentVisible) return
    const id = setInterval(() => setNowMs(Date.now()), 1000)
    return () => clearInterval(id)
  }, [activeModules, documentVisible])

  // Contagens de findings por severidade
  const sevCounts = useMemo(() => {
    const counts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 }
    for (const f of findings) {
      const s = f.severity.toLowerCase()
      if (s === 'critical') counts.critical++
      else if (s === 'high') counts.high++
      else if (s === 'medium') counts.medium++
      else if (s === 'low') counts.low++
      else counts.info++
    }
    return counts
  }, [findings])

  // Tempo total elapsed em segundos
  const elapsedSecs = useMemo(() => {
    if (summary?.duration_secs) return summary.duration_secs
    if (observabilityMetrics?.elapsed_ms) return Math.floor(observabilityMetrics.elapsed_ms / 1000)
    return 0
  }, [summary, observabilityMetrics])

  function formatElapsed(secs: number) {
    if (secs <= 0) return '0s'
    const h = Math.floor(secs / 3600)
    const m = Math.floor((secs % 3600) / 60)
    const s = secs % 60
    if (h > 0) return `${h}h ${m}m`
    if (m > 0) return `${m}m ${s}s`
    return `${s}s`
  }

  const completedModules = useMemo(() =>
    displayModules.filter(m => m.status === 'done' || m.status === 'failed' || m.status === 'skipped').length,
    [displayModules]
  )

  function moduleColor(modStatus: ModuleState['status']) {
    if (modStatus === 'running') return 'var(--accent-teal)'
    if (modStatus === 'failed') return 'var(--critical)'
    if (modStatus === 'skipped') return 'var(--text-muted)'
    if (modStatus === 'done') return 'var(--text-secondary)'
    return 'rgba(139,152,168,0.75)'
  }

  function moduleLineColor(modStatus: ModuleState['status']) {
    if (modStatus === 'running') return 'var(--accent-teal)'
    if (modStatus === 'failed') return 'var(--critical)'
    if (modStatus === 'skipped') return 'rgba(139,152,168,0.38)'
    return 'rgba(139,152,168,0.55)'
  }

  function formatModuleElapsed(mod: ModuleState) {
    if (mod.elapsed <= 0) return '00:00'
    const mins = Math.floor(mod.elapsed / 60)
    const secs = mod.elapsed % 60
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  }

  const visualizationTabs = [
    { id: 'matrix',        label: 'DATA MATRIX' },
    { id: 'orbital',       label: 'ORBITAL MAP' },
    { id: 'radar',         label: 'ASSET RADAR' },
    { id: 'observability', label: 'OBSERVABILITY' },
    { id: 'timeline',      label: 'TIMELINE' },
  ] as const

  return (
    <div style={{
      flex: 1, display: 'flex', flexDirection: 'column',
      background: 'var(--app-bg-base, var(--bg-base))', overflow: 'hidden', minHeight: 0,
    }}>
      {/* critical alert banner */}
      {criticalAlert && (
        <div
          className="animate-fade-in-up"
          style={{
            padding: '10px 32px', flexShrink: 0,
            backgroundImage: 'repeating-linear-gradient(-45deg, transparent, transparent 6px, rgba(255,59,48,0.08) 6px, rgba(255,59,48,0.08) 12px)',
            backgroundColor: 'rgba(255,59,48,0.07)',
            borderBottom: '1px solid rgba(255,59,48,0.35)',
            display: 'flex', alignItems: 'center', gap: 12,
          }}
        >
          <span style={{ color: 'var(--critical)', fontSize: 12, animation: 'pulse-orange 1s ease-in-out infinite' }}>⚑</span>
          <span style={{
            fontSize: 10, letterSpacing: '0.2em', fontWeight: 500,
            color: 'var(--critical)', textTransform: 'uppercase',
          }}>
            CRITICAL — {criticalAlert.title}
          </span>
          <button
            type="button"
            onClick={() => {
              dismissedCriticalIdRef.current = criticalAlert.id
              setCriticalAlert(null)
            }}
            style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--critical)', fontSize: 11 }}
          >✕</button>
        </div>
      )}

      <div style={{
        minHeight: 172,
        padding: '22px 32px 18px',
        borderBottom: '1px solid var(--border)',
        flexShrink: 0,
        display: 'grid',
        gridTemplateColumns: '132px minmax(260px, 1fr) minmax(260px, 440px) auto',
        alignItems: 'center',
        gap: '14px 24px',
      }}>
        <div style={{ gridColumn: '1 / 2', justifySelf: 'center' }}>
          <ScanPercentDial value={totalProgress} complete={isComplete} />
        </div>

        <div style={{ minWidth: 0, gridColumn: '2 / 3' }}>
          <div style={{
            fontSize: 16,
            color: 'var(--text-primary)',
            letterSpacing: '0.04em',
            fontWeight: 600,
            marginBottom: 10,
            textTransform: 'uppercase',
          }}>
            {isComplete ? 'COMPLETE' : (status as string) === 'paused' ? 'PAUSED' : 'SCANNING'} <span style={{ color: 'var(--accent-teal)' }}>...</span>
          </div>
          <div
            title={target}
            style={{
              fontSize: 13,
              fontWeight: 600,
              color: 'var(--accent-orange)',
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              letterSpacing: '0.04em',
              marginBottom: 12,
            }}
          >
            {target}
          </div>
          <div style={{
            fontSize: 10,
            color: 'var(--text-muted)',
            letterSpacing: '0.18em',
            textTransform: 'uppercase',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}>
            Stage {currentStage || '—'} · {activeModules} modules active · {assetsFound} assets
          </div>
        </div>

        <div style={{ minWidth: 0, gridColumn: '3 / 4' }}>
          <div style={{
            fontSize: 9,
            letterSpacing: '0.22em',
            color: networkDisplay.qualityColor,
            textTransform: 'uppercase',
            marginBottom: 8,
          }}>
            ▪ Network ///
          </div>
          <div
            title={networkDisplay.tooltip}
            style={{
              height: 46,
              borderRadius: 4,
              border: '1px solid rgba(0,200,204,0.22)',
              background: 'rgba(0,200,204,0.035)',
              display: 'flex',
              alignItems: 'center',
              padding: '0 12px',
            }}
          >
            <Waveform height={28} bars={54} color="#ffffff" active={!isComplete} telemetry={networkSignal} />
          </div>
          <div style={{
            marginTop: 7,
            display: 'flex',
            gap: 12,
            color: 'var(--text-muted)',
            fontSize: 8,
            letterSpacing: '0.08em',
          }}>
            <span style={{ color: networkDisplay.qualityColor }}>{networkSignal.online ? `${networkDisplay.quality}%` : 'offline'}</span>
            <span>SNR {formatDb(networkDisplay.snrDb)}</span>
            <span>RTT {networkSignal.latencyMs != null ? `${Math.round(networkSignal.latencyMs)}ms` : '—'}</span>
          </div>
        </div>

        <div style={{
          gridColumn: '4 / 5',
          display: 'flex',
          gap: 10,
          alignItems: 'center',
          justifyContent: 'flex-end',
          flexWrap: 'wrap',
        }}>
          {onToggleFocus && !isComplete && (
            <button type="button" onClick={onToggleFocus}
              style={{
                padding: '8px 18px', borderRadius: 100, background: 'none',
                border: '1px solid rgba(0,200,204,0.3)', cursor: 'pointer',
                fontFamily: 'inherit', fontSize: 9, letterSpacing: '0.15em',
                color: 'var(--accent-teal)', textTransform: 'uppercase',
              }}
            >{focusMode ? 'EXIT FOCUS' : 'FOCUS'}</button>
          )}
          {status === 'running' && onPause && (
            <button type="button" onClick={onPause}
              style={{
                padding: '8px 18px', borderRadius: 100, background: 'none',
                border: '1px solid rgba(230,92,0,0.35)', cursor: 'pointer',
                fontFamily: 'inherit', fontSize: 9, letterSpacing: '0.15em',
                color: 'var(--accent-orange)', textTransform: 'uppercase',
              }}
            >⏸ PAUSE</button>
          )}
          {(status as string) === 'paused' && onResume && (
            <button type="button" onClick={onResume}
              style={{
                padding: '8px 18px', borderRadius: 100, background: 'none',
                border: '1px solid rgba(0,200,204,0.35)', cursor: 'pointer',
                fontFamily: 'inherit', fontSize: 9, letterSpacing: '0.15em',
                color: 'var(--accent-teal)', textTransform: 'uppercase',
              }}
            >▶ RESUME</button>
          )}
          {isComplete ? (
            <button type="button" onClick={onViewFindings}
              style={{
                padding: '9px 20px', borderRadius: 100,
                background: 'var(--accent-orange)', border: 'none',
                cursor: 'pointer', fontFamily: 'inherit',
                fontSize: 9, letterSpacing: '0.18em',
                color: '#fff', textTransform: 'uppercase', fontWeight: 600,
              }}
            >VIEW FINDINGS →</button>
          ) : !cancelConfirm ? (
            <button type="button" onClick={() => setCancelConfirm(true)}
              style={{
                padding: '8px 18px', borderRadius: 100, background: 'none',
                border: '1px solid rgba(255,59,48,0.35)', cursor: 'pointer',
                fontFamily: 'inherit', fontSize: 9, letterSpacing: '0.15em',
                color: 'var(--critical)', textTransform: 'uppercase',
              }}
            >CANCEL</button>
          ) : (
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <span style={{ fontSize: 8, color: 'var(--text-muted)', letterSpacing: '0.1em' }}>CONFIRM?</span>
              <button type="button" onClick={() => { setCancelConfirm(false); onCancel() }}
                style={{
                  padding: '6px 10px', borderRadius: 6,
                  background: 'rgba(255,59,48,0.15)', border: '1px solid rgba(255,59,48,0.5)',
                  cursor: 'pointer', fontFamily: 'inherit', fontSize: 8, letterSpacing: '0.12em',
                  color: 'var(--critical)', textTransform: 'uppercase',
                }}
              >YES, STOP</button>
              <button type="button" onClick={() => setCancelConfirm(false)}
                style={{
                  padding: '6px 10px', borderRadius: 6,
                  background: 'none', border: '1px solid var(--border)',
                  cursor: 'pointer', fontFamily: 'inherit', fontSize: 8, letterSpacing: '0.12em',
                  color: 'var(--text-muted)', textTransform: 'uppercase',
                }}
              >NO</button>
            </div>
          )}
        </div>
      </div>

      <div role="tablist" aria-label="Scan visualizations" style={{
        height: 58,
        padding: '0 32px',
        borderBottom: '1px solid var(--border)',
        display: 'flex',
        alignItems: 'stretch',
        gap: 18,
        flexShrink: 0,
      }}>
        {visualizationTabs.map(tab => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={rightTab === tab.id}
            onClick={() => setRightTab(tab.id)}
            style={{
              minWidth: tab.id === 'observability' ? 154 : 116,
              padding: '0 10px',
              border: 'none',
              background: 'none',
              cursor: 'pointer',
              fontFamily: 'inherit',
              fontSize: 9,
              letterSpacing: '0.17em',
              lineHeight: 1.2,
              textTransform: 'uppercase',
              color: rightTab === tab.id ? 'var(--accent-teal)' : 'var(--text-muted)',
              borderBottom: rightTab === tab.id
                ? '2px solid var(--accent-teal)'
                : '2px solid transparent',
              transition: 'color 0.15s, border-color 0.15s',
              marginBottom: -1,
              whiteSpace: 'normal',
            }}
          >
            {tab.label}
          </button>
        ))}
        <span style={{
          marginLeft: 'auto',
          fontSize: 9,
          color: 'var(--text-muted)',
          alignSelf: 'center',
          letterSpacing: '0.08em',
          textAlign: 'right',
          lineHeight: 1.35,
        }}>{displayLogs.length}<br />events</span>
      </div>

      <div className="scan-progress-layout" style={{ flex: 1, display: 'flex', overflow: 'hidden', minHeight: 0 }}>
        <div className="scan-progress-main" style={{
          width: '60%', display: 'flex', flexDirection: 'column',
          borderRight: '1px solid var(--border)', overflow: 'hidden', minWidth: 0,
        }}>
          <div style={{ flex: 1, overflowY: 'auto', padding: '24px 32px 28px' }}>
            {stageNumbers.length > 0 ? stageNumbers.map(stageNum => {
              const stageModules = displayModules.filter(mod => mod.stage === stageNum)
              return (
                <div key={stageNum} style={{ marginBottom: 18 }}>
                  <div style={{
                    color: 'var(--accent-orange)',
                    fontSize: 9,
                    letterSpacing: '0.22em',
                    textTransform: 'uppercase',
                    marginBottom: 12,
                  }}>
                    Stage {stageNum}
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    {stageModules.map(mod => {
                      const isSelectedMod = selectedModuleId === mod.id
                      const isActive = mod.status === 'running'
                      const progress = mod.progress
                      const color = moduleColor(mod.status)
                      const state = moduleStates[mod.id]
                      const error = mod.error || state?.skip_reason
                      const lineColor = moduleLineColor(mod.status)
                      const planMod = plan?.modules.find(item => item.id === mod.id)

                      return (
                        <div
                          key={mod.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => setSelectedModuleId(isSelectedMod ? null : mod.id)}
                          onKeyDown={e => { if (e.key === 'Enter') setSelectedModuleId(isSelectedMod ? null : mod.id) }}
                          style={{
                            display: 'grid',
                            gridTemplateColumns: '20px minmax(140px, 260px) minmax(180px, 1fr) 80px 62px',
                            alignItems: 'center',
                            columnGap: 14,
                            minHeight: error ? 58 : 44,
                            padding: '5px 0',
                            marginLeft: isActive ? -32 : 0,
                            marginRight: isActive ? -32 : 0,
                            paddingLeft: isActive ? 32 : 0,
                            paddingRight: isActive ? 32 : 0,
                            background: isActive
                              ? 'rgba(230,92,0,0.055)'
                              : isSelectedMod
                                ? 'rgba(0,200,204,0.04)'
                                : 'transparent',
                            borderLeft: isSelectedMod ? '2px solid var(--accent-teal)' : '2px solid transparent',
                            cursor: 'pointer',
                            opacity: mod.status === 'skipped' ? 0.48 : 1,
                          }}
                        >
                          <span style={{
                            width: isActive ? 20 : 8,
                            height: isActive ? 20 : 8,
                            borderRadius: isActive ? 4 : '50%',
                            border: isActive ? '1px solid rgba(0,200,204,0.28)' : 'none',
                            background: isActive ? 'rgba(0,200,204,0.08)' : color,
                            boxShadow: isActive ? '0 0 12px rgba(0,200,204,0.4)' : 'none',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color,
                            fontSize: 8,
                          }}>
                            {isActive ? '◎' : ''}
                          </span>

                          <div style={{ minWidth: 0 }}>
                            <div title={mod.name} style={{
                              color: isActive ? 'var(--text-primary)' : color,
                              fontSize: isActive ? 13 : 12,
                              fontWeight: isActive ? 600 : 400,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              letterSpacing: '0.02em',
                            }}>
                              {mod.name}
                            </div>
                            {error && (
                              <div title={error} style={{
                                marginTop: 3,
                                color: mod.status === 'failed' ? 'var(--critical)' : 'var(--text-muted)',
                                fontSize: 8,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}>
                                {error}
                              </div>
                            )}
                          </div>

                          <div style={{
                            height: 3,
                            borderRadius: 3,
                            background: 'rgba(139,152,168,0.18)',
                            overflow: 'hidden',
                          }}>
                            <div style={{
                              height: '100%',
                              width: `${Math.max(0, Math.min(100, progress))}%`,
                              borderRadius: 3,
                              background: lineColor,
                              boxShadow: isActive ? '0 0 8px var(--accent-teal)' : 'none',
                              transition: 'width 0.25s ease-out',
                            }} />
                          </div>

                          <div style={{
                            color: mod.assets > 0 ? 'var(--accent-teal)' : 'var(--text-muted)',
                            fontSize: 10,
                            textAlign: 'right',
                            fontVariantNumeric: 'tabular-nums',
                            letterSpacing: '0.08em',
                          }}>
                            {mod.assets > 0 ? `↗ ${mod.assets}` : ''}
                            {mod.findings > 0 && <span style={{ color: 'var(--accent-orange)', marginLeft: 7 }}>⚑ {mod.findings}</span>}
                          </div>

                          <div style={{
                            color: 'var(--text-muted)',
                            fontSize: 10,
                            textAlign: 'right',
                            fontVariantNumeric: 'tabular-nums',
                            letterSpacing: '0.04em',
                          }}>
                            {formatModuleElapsed(mod)}
                          </div>

                          {isSelectedMod && planMod && (
                            <div style={{
                              gridColumn: '2 / -1',
                              marginTop: 5,
                              color: 'var(--text-muted)',
                              fontSize: 8,
                              letterSpacing: '0.14em',
                              textTransform: 'uppercase',
                            }}>
                              {planMod.category} · {planMod.intensity}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            }) : (
              <div style={{
                padding: '54px 24px',
                color: 'var(--text-muted)',
                fontSize: 10,
                letterSpacing: '0.14em',
                lineHeight: 1.7,
                textTransform: 'uppercase',
                textAlign: 'center',
              }}>
                Awaiting execution plan
              </div>
            )}

            <div style={{
              marginTop: 18,
              paddingTop: 14,
              borderTop: '1px solid var(--border)',
              display: 'flex',
              flexWrap: 'wrap',
              gap: 14,
              color: 'var(--text-muted)',
              fontSize: 8,
              letterSpacing: '0.14em',
              textTransform: 'uppercase',
            }}>
              <span><span style={{ color: 'var(--accent-teal)' }}>●</span> {completedModules}/{displayModules.length} complete</span>
              <span><span style={{ color: 'var(--accent-orange)' }}>⚑</span> {findings.length} findings</span>
              <span>{formatElapsed(elapsedSecs)} elapsed</span>
              <span>critical {sevCounts.critical} · high {sevCounts.high} · med {sevCounts.medium} · low {sevCounts.low} · info {sevCounts.info}</span>
            </div>
          </div>

          {selectedModuleId && (() => {
            const selState = moduleStates[selectedModuleId]
            if (!selState) return null
            return (
              <ModuleDetailPanel
                module={selState}
                onClose={() => setSelectedModuleId(null)}
                {...(onRetryModule ? { onRetry: onRetryModule } : {})}
                scanStatus={status}
              />
            )
          })()}
        </div>

        <div className="scan-progress-side" style={{
          width: '40%', display: 'flex', flexDirection: 'column',
          overflow: 'hidden', minWidth: 0, minHeight: 0,
        }}>
          <div style={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            {rightTab === 'matrix' && (
              <DataMatrixFeed events={matrixEvents} active={!isComplete && status === 'running'} />
            )}
            {rightTab === 'orbital' && (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', padding: 8 }}>
                <OrbitalMap target={target} assets={assets} active={!isComplete} size={340} />
              </div>
            )}
            {rightTab === 'radar' && (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', padding: 8 }}>
                <AssetRadar assets={assets} findings={findings} active={!isComplete} size={340} />
              </div>
            )}
            {rightTab === 'observability' && (
              <ObservabilityPanel
                metrics={observabilityMetrics}
                decisions={observabilityDecisions}
                planModules={plan?.modules ?? []}
              />
            )}
            {rightTab === 'timeline' && scanId && <ScanTimeline scanId={scanId} />}
            {rightTab === 'timeline' && !scanId && (
              <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 9 }}>
                No scan active.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function ScanPercentDial({ value, complete }: { value: number; complete: boolean }) {
  const pct = Math.round(Math.max(0, Math.min(100, value)))
  const size = 124
  const center = size / 2
  const tickCount = 52
  const activeTicks = Math.round((pct / 100) * tickCount)
  const ticks = Array.from({ length: tickCount }, (_, index) => {
    const angle = (index / tickCount) * Math.PI * 2 - Math.PI / 2
    const major = index % 4 === 0
    const inner = major ? 51 : 55
    const outer = 63
    const active = index < activeTicks
    return {
      active,
      x1: center + Math.cos(angle) * inner,
      y1: center + Math.sin(angle) * inner,
      x2: center + Math.cos(angle) * outer,
      y2: center + Math.sin(angle) * outer,
      width: major ? 2 : 1.4,
    }
  })

  return (
    <div style={{
      width: size,
      height: size,
      maxWidth: size,
      maxHeight: size,
      position: 'relative',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
      overflow: 'hidden',
      contain: 'layout paint size',
      isolation: 'isolate',
    }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ position: 'absolute', inset: 0 }}>
        {ticks.map((tick, index) => (
          <line
            key={index}
            x1={tick.x1}
            y1={tick.y1}
            x2={tick.x2}
            y2={tick.y2}
            stroke={tick.active ? 'var(--accent-teal)' : 'rgba(139,152,168,0.22)'}
            strokeWidth={tick.width}
            strokeLinecap="round"
            style={{ filter: tick.active && !complete ? 'drop-shadow(0 0 4px var(--accent-teal))' : 'none' }}
          />
        ))}
        <circle
          cx={center}
          cy={center}
          r={41}
          fill="rgba(0,0,0,0.1)"
          stroke="rgba(139,152,168,0.24)"
          strokeWidth={2}
        />
      </svg>
      <div style={{
        width: 82,
        height: 82,
        borderRadius: '50%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
        zIndex: 1,
      }}>
        <div style={{
          color: complete ? 'var(--accent-teal)' : 'var(--accent-teal)',
          fontSize: 18,
          fontWeight: 700,
          lineHeight: 1,
        }}>
          {pct}%
        </div>
        <div style={{
          marginTop: 6,
          color: 'var(--text-muted)',
          fontSize: 9,
          letterSpacing: '0.15em',
          textTransform: 'uppercase',
        }}>
          Complete
        </div>
      </div>
    </div>
  )
}
