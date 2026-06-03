import { useState, useEffect, useRef, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { ModuleDetailPanel } from '../components/orbit/ModuleDetailPanel'
import { ScanTimeline } from '../components/orbit/ScanTimeline'
import { ScanPercentDial } from '../components/orbit/ScanPercentDial'
import { Waveform } from '../components/orbit/Waveform'
import { DataMatrixFeed } from '../components/orbit/DataMatrixFeed'
import { OrbitalMap } from '../components/orbit/OrbitalMap'
import { AssetRadar } from '../components/orbit/AssetRadar'
import { ObservabilityPanel } from '../components/orbit/ObservabilityPanel'
import { useNetworkTelemetry } from '../hooks/useNetworkTelemetry'
import { useDocumentVisible } from '../hooks/useDocumentVisible'
import type { Asset, Finding, ScanPlanPreview, ScanStatus, ScanSummary, ScanMetrics, Decision } from '../lib/tauri'
import type { ModuleState as StoreModuleState } from '../store/scan'
import {
  elapsedSecondsFor,
  deriveObservabilityMetrics,
  formatDb,
  formatDbm,
  formatElapsed,
  formatEventTime,
  formatFrequencyMhz,
  formatModuleElapsed,
  formatRate,
  logSeverity,
  logTypeFor,
  logTypeForAsset,
  moduleColor,
  moduleLineColor,
  progressFor,
  shortChannel,
  storeStatusToView,
  timestampMs,
  type LogEntry,
  type ProgressModuleState as ModuleState,
} from './scanProgressModel'

type CriticalAlert = { id: string; title: string } | null

const MATRIX_OUTPUT_EVENT_LIMIT = 600
const MATRIX_ASSET_EVENT_LIMIT = 600
const MATRIX_FINDING_EVENT_LIMIT = 400
const MATRIX_TOTAL_EVENT_LIMIT = 1500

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
  const { t } = useTranslation('scan')
  const documentVisible = useDocumentVisible()
  const [logs] = useState<LogEntry[]>([])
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
    const outputEvents = recentOutputs
      .slice(-MATRIX_OUTPUT_EVENT_LIMIT)
      .map(entry => ({ module_id: entry.module_id, preview: entry.preview, ts: entry.ts }))
    const assetEvents = assets.slice(-MATRIX_ASSET_EVENT_LIMIT).map(asset => ({
      module_id: `asset.${asset.type}`,
      preview: asset.value,
      ts: timestampMs(asset.last_seen || asset.first_seen) ?? Date.now(),
    }))
    const findingEvents = findings.slice(-MATRIX_FINDING_EVENT_LIMIT).map(finding => ({
      module_id: finding.module_id,
      preview: `[${finding.severity.toUpperCase()}] ${finding.title}`,
      ts: timestampMs(finding.found_at) ?? Date.now(),
    }))
    return [
      ...outputEvents,
      ...assetEvents,
      ...findingEvents,
    ].sort((a, b) => a.ts - b.ts).slice(-MATRIX_TOTAL_EVENT_LIMIT)
  }, [plan, recentOutputs, assets, findings])

  const derivedObservability = useMemo(() => {
    return deriveObservabilityMetrics({
      plan,
      moduleStates,
      nowMs,
      summary,
      scanId,
      assetsCount: assets.length,
      findingsCount: findings.length,
    })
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
        t('progress.networkTooltip.signal', { value: quality }),
        `RSSI ${formatDbm(networkSignal.rssiDbm)}`,
        t('progress.networkTooltip.noise', { value: formatDbm(networkSignal.noiseDbm) }),
        `SNR ${formatDb(snrDb)}`,
        t('progress.networkTooltip.band', { value: band }),
        t('progress.networkTooltip.channel', { value: networkSignal.channel ?? '—' }),
        `RX ${formatRate(networkSignal.rxBps)}`,
        `TX ${formatRate(networkSignal.txBps)}`,
        t('progress.networkTooltip.packetRate', { value: Math.round(networkSignal.packetRate) }),
      ].join(' · '),
    }
  }, [networkSignal, t])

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

  const completedModules = useMemo(() =>
    displayModules.filter(m => m.status === 'done' || m.status === 'failed' || m.status === 'skipped').length,
    [displayModules]
  )

  const visualizationTabs = [
    { id: 'matrix',        label: t('progress.tabs.dataMatrix') },
    { id: 'orbital',       label: t('progress.tabs.orbitalMap') },
    { id: 'radar',         label: t('progress.tabs.assetRadar') },
    { id: 'observability', label: t('progress.tabs.observability') },
    { id: 'timeline',      label: t('progress.tabs.timeline') },
  ] as const

  return (
    <div className="app-screen-surface" style={{
      flex: 1, display: 'flex', flexDirection: 'column',
      overflow: 'hidden', minHeight: 0,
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
            {t('progress.criticalAlert', { title: criticalAlert.title })}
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
          <ScanPercentDial value={totalProgress} complete={isComplete} label={t('progress.status.complete')} />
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
            {isComplete
              ? t('progress.status.complete')
              : (status as string) === 'paused'
                ? t('progress.status.paused')
                : t('progress.status.scanning')}{' '}
            <span style={{ color: 'var(--accent-teal)' }}>...</span>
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
            {t('progress.currentMeta', {
              stage: currentStage || '—',
              modules: activeModules,
              assets: assetsFound,
            })}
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
            ▪ {t('progress.network')} ///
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
            <span style={{ color: networkDisplay.qualityColor }}>{networkSignal.online ? `${networkDisplay.quality}%` : t('progress.offline')}</span>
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
            >{focusMode ? t('progress.exitFocus') : t('progress.focus')}</button>
          )}
          {status === 'running' && onPause && (
            <button type="button" onClick={onPause}
              style={{
                padding: '8px 18px', borderRadius: 100, background: 'none',
                border: '1px solid rgba(230,92,0,0.35)', cursor: 'pointer',
                fontFamily: 'inherit', fontSize: 9, letterSpacing: '0.15em',
                color: 'var(--accent-orange)', textTransform: 'uppercase',
              }}
            >⏸ {t('progress.pause')}</button>
          )}
          {(status as string) === 'paused' && onResume && (
            <button type="button" onClick={onResume}
              style={{
                padding: '8px 18px', borderRadius: 100, background: 'none',
                border: '1px solid rgba(0,200,204,0.35)', cursor: 'pointer',
                fontFamily: 'inherit', fontSize: 9, letterSpacing: '0.15em',
                color: 'var(--accent-teal)', textTransform: 'uppercase',
              }}
            >▶ {t('progress.resume')}</button>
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
            >{t('progress.viewFindings')} →</button>
          ) : !cancelConfirm ? (
            <button type="button" onClick={() => setCancelConfirm(true)}
              style={{
                padding: '8px 18px', borderRadius: 100, background: 'none',
                border: '1px solid rgba(255,59,48,0.35)', cursor: 'pointer',
                fontFamily: 'inherit', fontSize: 9, letterSpacing: '0.15em',
                color: 'var(--critical)', textTransform: 'uppercase',
              }}
            >{t('progress.cancel')}</button>
          ) : (
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <span style={{ fontSize: 8, color: 'var(--text-muted)', letterSpacing: '0.1em' }}>{t('progress.confirm')}</span>
              <button type="button" onClick={() => { setCancelConfirm(false); onCancel() }}
                style={{
                  padding: '6px 10px', borderRadius: 6,
                  background: 'rgba(255,59,48,0.15)', border: '1px solid rgba(255,59,48,0.5)',
                  cursor: 'pointer', fontFamily: 'inherit', fontSize: 8, letterSpacing: '0.12em',
                  color: 'var(--critical)', textTransform: 'uppercase',
                }}
              >{t('progress.yesStop')}</button>
              <button type="button" onClick={() => setCancelConfirm(false)}
                style={{
                  padding: '6px 10px', borderRadius: 6,
                  background: 'none', border: '1px solid var(--border)',
                  cursor: 'pointer', fontFamily: 'inherit', fontSize: 8, letterSpacing: '0.12em',
                  color: 'var(--text-muted)', textTransform: 'uppercase',
                }}
              >{t('progress.no')}</button>
            </div>
          )}
        </div>
      </div>

      <div role="tablist" aria-label={t('progress.visualizations')} style={{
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
        }}>{displayLogs.length}<br />{t('progress.events')}</span>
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
                    {t('progress.stageNumber', { stage: stageNum })}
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
                {t('progress.awaitingPlan')}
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
              <span><span style={{ color: 'var(--accent-teal)' }}>●</span> {t('progress.completeCount', { completed: completedModules, total: displayModules.length })}</span>
              <span><span style={{ color: 'var(--accent-orange)' }}>⚑</span> {t('progress.findingsCount', { count: findings.length })}</span>
              <span>{t('progress.elapsedValue', { value: formatElapsed(elapsedSecs) })}</span>
              <span>{t('progress.severitySummary', {
                critical: sevCounts.critical,
                high: sevCounts.high,
                medium: sevCounts.medium,
                low: sevCounts.low,
                info: sevCounts.info,
              })}</span>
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
                {t('progress.noActiveScan')}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
