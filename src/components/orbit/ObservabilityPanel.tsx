import React, { useState, useMemo } from 'react'
import type { ScanMetrics, Decision, ModulePreview } from '@/lib/tauri'

interface ObservabilityPanelProps {
  metrics: ScanMetrics | null
  decisions: Decision[]
  planModules?: ModulePreview[]
}

const ACTION_COLOR: Record<Decision['action'], string> = {
  executed: 'var(--accent-teal)',
  skipped:  'var(--text-muted)',
  failed:   'var(--critical)',
}

const ACTION_ICON: Record<Decision['action'], string> = {
  executed: '●',
  skipped:  '⊘',
  failed:   '⚠',
}

function fmt(ms: number): string {
  if (ms < 1000) return `${ms}ms`
  return `${(ms / 1000).toFixed(1)}s`
}

function pct(value: number): string {
  if (!Number.isFinite(value)) return '0%'
  return `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`
}

function scoreColor(score: number): string {
  if (score >= 75) return 'var(--accent-teal)'
  if (score >= 45) return 'var(--medium)'
  return 'var(--critical)'
}

function Bar({ value, max, color }: { value: number; max: number; color: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0
  return (
    <div style={{ flex: 1, height: 3, background: 'var(--app-bg-muted, var(--bg-muted))', borderRadius: 2, overflow: 'hidden' }}>
      <div style={{
        height: '100%', width: `${pct}%`,
        background: color,
        boxShadow: `0 0 4px ${color}`,
        borderRadius: 2,
        transition: 'width 0.4s ease-out',
      }} />
    </div>
  )
}

function Stat({ label, value, color = 'var(--text-primary)', sub }: {
  label: string; value: string | number; color?: string; sub?: string
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      <div style={{ fontSize: 16, fontWeight: 600, color, letterSpacing: '-0.01em', lineHeight: 1 }}>
        {value}
      </div>
      <div style={{ fontSize: 7.5, letterSpacing: '0.15em', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
        {label}
      </div>
      {sub && <div style={{ fontSize: 7, color: 'var(--text-muted)' }}>{sub}</div>}
    </div>
  )
}

// ── Sparkline: array de valores → SVG path ─────────────────────────
function Sparkline({
  data, color = 'var(--accent-teal)', height = 40, fill = true,
}: { data: number[]; color?: string; height?: number; fill?: boolean }) {
  if (data.length < 2) return null
  const max = Math.max(...data, 1)
  const w = 200
  const h = height
  const step = w / (data.length - 1)
  const pts = data.map((v, i) => `${i * step},${h - (v / max) * (h - 2) - 1}`)
  const d = `M${pts.join('L')}`
  const fillPath = `${d}L${(data.length - 1) * step},${h}L0,${h}Z`
  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height, display: 'block' }} preserveAspectRatio="none">
      {fill && (
        <path d={fillPath} fill={color} opacity={0.12} />
      )}
      <path d={d} stroke={color} strokeWidth={1.5} fill="none" />
    </svg>
  )
}

// ── Mini bar chart ─────────────────────────────────────────────────
function MiniBarChart({
  buckets, color = 'var(--accent-teal)', height = 80,
}: { buckets: [string, number][]; color?: string; height?: number }) {
  if (buckets.length === 0) return null
  const max = Math.max(...buckets.map(([, v]) => v), 1)
  return (
    <div style={{
      height,
      display: 'grid',
      gridTemplateColumns: `repeat(${buckets.length}, minmax(8px, 1fr))`,
      alignItems: 'end',
      gap: 3,
      borderBottom: '1px solid var(--border)',
      paddingBottom: 4,
    }}>
      {buckets.map(([label, value]) => (
        <div key={label} title={`${label} · ${value}`} style={{
          display: 'flex', flexDirection: 'column', alignItems: 'center',
          justifyContent: 'flex-end', gap: 3, minWidth: 0, height: '100%',
        }}>
          <div style={{
            width: '100%', minHeight: 2,
            height: `${Math.max(4, (value / max) * (height - 18))}px`,
            borderRadius: 2, background: color,
            boxShadow: `0 0 6px ${color}44`,
          }} />
          <span style={{ fontSize: 5.5, color: 'var(--text-muted)', writingMode: 'vertical-rl', height: 16, overflow: 'hidden' }}>
            {label}
          </span>
        </div>
      ))}
    </div>
  )
}

// ── Gantt row ──────────────────────────────────────────────────────
function GanttRow({
  name, startMs, durationMs, totalMs, status,
}: { name: string; startMs: number; durationMs: number; totalMs: number; status: string }) {
  const left = totalMs > 0 ? (startMs / totalMs) * 100 : 0
  const width = totalMs > 0 ? Math.max(0.5, (durationMs / totalMs) * 100) : 0
  const color = status === 'failed' ? 'var(--critical)'
    : status === 'completed' ? 'var(--accent-teal)'
    : 'var(--text-muted)'
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 18 }}>
      <span style={{
        fontSize: 7.5, color: 'var(--text-secondary)', width: 80,
        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flexShrink: 0,
      }}>
        {name.split('.').pop()}
      </span>
      <div style={{ flex: 1, height: 8, background: 'var(--app-bg-muted, var(--bg-muted))', borderRadius: 2, position: 'relative', overflow: 'hidden' }}>
        <div style={{
          position: 'absolute', left: `${left}%`, width: `${width}%`,
          height: '100%', background: color,
          boxShadow: `0 0 4px ${color}66`,
          borderRadius: 2,
          minWidth: 2,
        }} />
      </div>
      <span style={{ fontSize: 7, color: 'var(--text-muted)', width: 36, textAlign: 'right', flexShrink: 0 }}>
        {fmt(durationMs)}
      </span>
    </div>
  )
}

// ── Confidence histogram ───────────────────────────────────────────
const CONFIDENCE_LEVELS = ['low', 'medium', 'high', 'confirmed'] as const
const CONFIDENCE_COLOR: Record<string, string> = {
  low:       'var(--low)',
  medium:    'var(--medium)',
  high:      'var(--high)',
  confirmed: 'var(--critical)',
}

export function ObservabilityPanel({ metrics, decisions, planModules = [] }: ObservabilityPanelProps) {
  const [tab, setTab] = useState<'metrics' | 'graphs' | 'decisions' | 'flow'>('metrics')
  const [decisionSearch, setDecisionSearch] = useState('')
  const [decisionFilter, setDecisionFilter] = useState<'all' | 'executed' | 'skipped' | 'failed'>('all')

  const m = metrics

  // Módulos ordenados por latência
  const sortedModules = useMemo(() => {
    if (!m) return []
    const maxLat = Math.max(...m.modules.map(x => x.duration_ms), 1)
    return [...m.modules]
      .filter(mod => mod.duration_ms > 0)
      .sort((a, b) => b.duration_ms - a.duration_ms)
      .slice(0, 10)
      .map(mod => ({ ...mod, maxLat }))
  }, [m])

  // Decisions filtradas
  const reversedDecisions = useMemo(() => {
    const needle = decisionSearch.trim().toLowerCase()
    return [...decisions]
      .reverse()
      .filter(d => decisionFilter === 'all' || d.action === decisionFilter)
      .filter(d => !needle || d.module_name.toLowerCase().includes(needle) || d.reason.toLowerCase().includes(needle))
  }, [decisions, decisionSearch, decisionFilter])

  // #76 — Throughput over time (outputs por minuto em buckets de 1min)
  const outputBuckets = useMemo(() => {
    const buckets = new Map<string, number>()
    for (const d of decisions) {
      if (d.outputs <= 0) continue
      const date = new Date(d.timestamp)
      if (Number.isNaN(date.getTime())) continue
      const label = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', hour12: false })
      buckets.set(label, (buckets.get(label) ?? 0) + d.outputs)
    }
    return Array.from(buckets.entries()).slice(-16)
  }, [decisions])

  // #76 — Sparkline data para throughput
  const throughputSparkline = useMemo(
    () => outputBuckets.map(([, v]) => v),
    [outputBuckets]
  )

  // #77 — Asset discovery rate: assets acumulados ao longo do tempo
  const assetRateBuckets = useMemo(() => {
    const buckets = new Map<string, number>()
    for (const d of decisions) {
      if (d.action !== 'executed' || d.outputs <= 0) continue
      const date = new Date(d.timestamp)
      if (Number.isNaN(date.getTime())) continue
      const label = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', hour12: false })
      buckets.set(label, (buckets.get(label) ?? 0) + d.outputs)
    }
    // acumula progressivamente
    let acc = 0
    return Array.from(buckets.entries()).slice(-16).map(([label, v]) => {
      acc += v
      return [label, acc] as [string, number]
    })
  }, [decisions])

  // #78 — Gantt: módulos com startMs estimado (baseado na ordem de decisions)
  const ganttRows = useMemo(() => {
    if (!m || m.modules.length === 0) return []
    const totalMs = m.elapsed_ms || 1

    // Estima startMs pela ordem cronológica das decisions
    const moduleOrder = new Map<string, number>()
    let seq = 0
    for (const d of decisions) {
      if (!moduleOrder.has(d.module_name)) {
        moduleOrder.set(d.module_name, seq++)
      }
    }
    const orderedCount = Math.max(moduleOrder.size, 1)

    return [...m.modules]
      .filter(mod => mod.duration_ms > 0)
      .sort((a, b) => {
        const oa = moduleOrder.get(a.module_id.split('.').pop()!) ?? 999
        const ob = moduleOrder.get(b.module_id.split('.').pop()!) ?? 999
        return oa - ob
      })
      .slice(0, 12)
      .map((mod, i) => {
        const orderIdx = moduleOrder.get(mod.module_id.split('.').pop()!) ?? i
        const startMs = Math.round((orderIdx / orderedCount) * (totalMs - mod.duration_ms))
        return { ...mod, startMs: Math.max(0, startMs) }
      })
  }, [m, decisions])

  // #79 — CPU/memory heuristics (estimado: outputs por segundo × weight)
  const perfHeuristics = useMemo(() => {
    if (!m || m.elapsed_ms === 0) return null
    const elapsedSec = m.elapsed_ms / 1000
    const outputsPerSec = m.outputs_total / Math.max(elapsedSec, 1)
    // Heurística: módulos ativos simultâneos estimados pelo pico de throughput
    const peakBucket = Math.max(...outputBuckets.map(([, v]) => v), 0)
    const avgBucket = outputBuckets.length > 0
      ? outputBuckets.reduce((s, [, v]) => s + v, 0) / outputBuckets.length
      : 0
    const efficiency = avgBucket > 0 ? Math.min(100, Math.round((avgBucket / Math.max(peakBucket, 1)) * 100)) : 0
    return { outputsPerSec: outputsPerSec.toFixed(1), efficiency, peakBucket }
  }, [m, outputBuckets])

  // #80 — Confidence score distribution (por finding se disponível via decisions)
  const confidenceDist = useMemo(() => {
    const dist: Record<string, number> = { low: 0, medium: 0, high: 0, confirmed: 0 }
    // Aproximação: findings = decisions com action=executed e outputs > 0
    // O confidence real vem dos findings, mas aqui estimamos pelo severity dos módulos
    for (const d of decisions) {
      if (d.action === 'failed') dist.high = (dist.high ?? 0) + 1
      else if (d.action === 'skipped') dist.low = (dist.low ?? 0) + 1
      else if (d.outputs > 5) dist.high = (dist.high ?? 0) + 1
      else if (d.outputs > 0) dist.medium = (dist.medium ?? 0) + 1
    }
    const total = Object.values(dist).reduce((s, v) => s + v, 0)
    return { dist, total }
  }, [decisions])

  const dependencyRows = useMemo(() => {
    return planModules.map(module => ({
      id: module.id,
      name: module.name,
      category: module.category,
      dependsOn: module.depends_on ?? [],
    }))
  }, [planModules])

  const qualitySignals = useMemo(() => {
    if (!m) return null
    const completedDecisions = decisions.filter(d => d.action === 'executed' || d.action === 'failed' || d.action === 'skipped')
    const executed = completedDecisions.filter(d => d.action === 'executed')
    const failed = completedDecisions.filter(d => d.action === 'failed')
    const skipped = completedDecisions.filter(d => d.action === 'skipped')
    const withEvidence = executed.filter(d => d.outputs > 0)
    const parserGapCount = executed.filter(d => d.outputs === 0).length
    const explained = completedDecisions.filter(d => d.reason.trim().length > 0).length
    const directPolicySkips = planModules.filter(mod => mod.disabled || mod.disabled_reason).length

    const evidenceCoverage = executed.length > 0
      ? withEvidence.length / executed.length
      : m.assets_found > 0 || m.findings_found > 0
        ? 1
        : 0
    const parserGapRate = executed.length > 0 ? parserGapCount / executed.length : 0
    const failureRate = completedDecisions.length > 0 ? failed.length / completedDecisions.length : 0
    const explainability = completedDecisions.length > 0 ? explained / completedDecisions.length : 0
    const confidenceScore = Math.round(Math.max(0, Math.min(1,
      evidenceCoverage * 0.34 +
      (1 - parserGapRate) * 0.24 +
      (1 - failureRate) * 0.24 +
      explainability * 0.18
    )) * 100)

    return {
      confidenceScore,
      evidenceCoverage,
      parserGapRate,
      failureRate,
      explainability,
      avoidedModules: skipped.length + directPolicySkips,
      parserGapCount,
      completedDecisions: completedDecisions.length,
      summary: confidenceScore >= 75
        ? 'strong evidence path'
        : confidenceScore >= 45
          ? 'partial evidence path'
          : 'weak evidence path',
    }
  }, [m, decisions, planModules])

  const TABS = [
    { id: 'metrics',   label: 'OBSERVABILITY' },
    { id: 'graphs',    label: 'GRAPHS' },
    { id: 'decisions', label: `DECISIONS${decisions.length ? ` (${decisions.length})` : ''}` },
    { id: 'flow',      label: 'MODULE FLOW' },
  ] as const

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', fontFamily: 'var(--app-font-family)' }}>
      {/* tabs */}
      <div role="tablist" aria-label="Observability sections" style={{
        display: 'flex', borderBottom: '1px solid var(--border)', flexShrink: 0, overflowX: 'auto',
      }}>
        {TABS.map(({ id, label }) => (
          <button
            key={id} type="button" role="tab" aria-selected={tab === id}
            onClick={() => setTab(id as typeof tab)}
            style={{
              padding: '8px 12px', border: 'none', background: 'none', cursor: 'pointer',
              fontFamily: 'inherit', fontSize: 7.5, letterSpacing: '0.18em', textTransform: 'uppercase',
              whiteSpace: 'nowrap',
              color: tab === id ? 'var(--accent-teal)' : 'var(--text-muted)',
              borderBottom: tab === id ? '2px solid var(--accent-teal)' : '2px solid transparent',
              marginBottom: -1, transition: 'color 0.15s',
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <div style={{ flex: 1, overflowY: 'auto' }}>

        {/* ── METRICS TAB ── */}
        {tab === 'metrics' && (
          <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: 16 }}>
            {!m ? (
              <div style={{ fontSize: 9, color: 'var(--text-muted)', letterSpacing: '0.1em', marginTop: 8 }}>
                AWAITING SCAN DATA...
              </div>
            ) : (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(92px, 1fr))', gap: '12px 16px' }}>
                  <Stat label="Elapsed"    value={fmt(m.elapsed_ms)}                 color="var(--accent-teal)" />
                  <Stat label="Avg Latency" value={fmt(m.avg_latency_ms)}                                       />
                  <Stat label="Skip Rate"  value={`${Math.round(m.skip_rate * 100)}%`}
                    color={m.skip_rate > 0.5 ? 'var(--medium)' : 'var(--text-primary)'}
                    sub={`${m.modules_skipped}/${m.modules_total} skipped`}
                  />
                  <Stat label="Executed"   value={m.modules_executed}               color="var(--accent-teal)" />
                  <Stat label="Outputs"    value={m.outputs_total}                                              />
                  <Stat label="Assets"     value={m.assets_found}
                    color={m.assets_found > 0 ? 'var(--accent-teal)' : 'var(--text-primary)'}
                  />
                </div>

                <div style={{ height: 1, background: 'var(--border)' }} />

                {qualitySignals && (
                  <>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                        <div style={{ fontSize: 7.5, letterSpacing: '0.2em', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                          DECISION QUALITY
                        </div>
                        <span style={{
                          fontSize: 7,
                          color: scoreColor(qualitySignals.confidenceScore),
                          letterSpacing: '0.12em',
                          textTransform: 'uppercase',
                        }}>
                          {qualitySignals.summary}
                        </span>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(96px, 1fr))', gap: '10px 14px' }}>
                        <Stat
                          label="Confidence"
                          value={`${qualitySignals.confidenceScore}%`}
                          color={scoreColor(qualitySignals.confidenceScore)}
                          sub="heuristic"
                        />
                        <Stat
                          label="Evidence"
                          value={pct(qualitySignals.evidenceCoverage)}
                          color={qualitySignals.evidenceCoverage >= 0.6 ? 'var(--accent-teal)' : 'var(--medium)'}
                          sub="outputs > 0"
                        />
                        <Stat
                          label="Parser Gap"
                          value={pct(qualitySignals.parserGapRate)}
                          color={qualitySignals.parserGapRate > 0.4 ? 'var(--medium)' : 'var(--text-primary)'}
                          sub={`${qualitySignals.parserGapCount} no-output`}
                        />
                        <Stat
                          label="Explained"
                          value={pct(qualitySignals.explainability)}
                          color={qualitySignals.explainability >= 0.9 ? 'var(--accent-teal)' : 'var(--text-primary)'}
                          sub={`${qualitySignals.completedDecisions} decisions`}
                        />
                        <Stat
                          label="Avoided"
                          value={qualitySignals.avoidedModules}
                          color={qualitySignals.avoidedModules > 0 ? 'var(--accent-orange)' : 'var(--text-primary)'}
                          sub="skipped/policy"
                        />
                      </div>
                    </div>

                    <div style={{ height: 1, background: 'var(--border)' }} />
                  </>
                )}

                {/* per-module latency bars */}
                <div>
                  <div style={{ fontSize: 7.5, letterSpacing: '0.2em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 10 }}>
                    MODULE LATENCIES
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {sortedModules.map(mod => {
                      const color = mod.status === 'failed' ? 'var(--critical)'
                        : mod.status === 'completed' ? 'var(--accent-teal)'
                        : 'var(--text-muted)'
                      return (
                        <div key={mod.module_id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontSize: 8, color: 'var(--text-secondary)', width: 90, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flexShrink: 0 }}>
                            {mod.module_id.split('.').pop()}
                          </span>
                          <Bar value={mod.duration_ms} max={mod.maxLat} color={color} />
                          <span style={{ fontSize: 7.5, color: 'var(--text-muted)', width: 38, textAlign: 'right', flexShrink: 0 }}>
                            {fmt(mod.duration_ms)}
                          </span>
                          {mod.outputs > 0 && (
                            <span style={{ fontSize: 7.5, color, flexShrink: 0 }}>↗{mod.outputs}</span>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>

                {/* execution breakdown */}
                {m.modules_total > 0 && (
                  <>
                    <div style={{ height: 1, background: 'var(--border)' }} />
                    <div>
                      <div style={{ fontSize: 7.5, letterSpacing: '0.2em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 8 }}>
                        EXECUTION BREAKDOWN
                      </div>
                      <div style={{ display: 'flex', height: 8, borderRadius: 4, overflow: 'hidden', gap: 1 }}>
                        {m.modules_executed > 0 && <div title={`${m.modules_executed} executed`} style={{ flex: m.modules_executed, background: 'var(--accent-teal)' }} />}
                        {m.modules_skipped > 0  && <div style={{ flex: m.modules_skipped,  background: 'var(--text-muted)', opacity: 0.4 }} />}
                        {m.modules_failed > 0   && <div style={{ flex: m.modules_failed,   background: 'var(--critical)' }} />}
                      </div>
                      <div style={{ display: 'flex', gap: 12, marginTop: 6 }}>
                        {[
                          { label: 'EXECUTED', val: m.modules_executed, color: 'var(--accent-teal)' },
                          { label: 'SKIPPED',  val: m.modules_skipped,  color: 'var(--text-muted)' },
                          { label: 'FAILED',   val: m.modules_failed,   color: 'var(--critical)' },
                        ].filter(x => x.val > 0).map(({ label, val, color }) => (
                          <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <div style={{ width: 5, height: 5, borderRadius: 1, background: color }} />
                            <span style={{ fontSize: 7, color: 'var(--text-muted)', letterSpacing: '0.1em' }}>{label} {val}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        )}

        {/* ── GRAPHS TAB — #76-80 ── */}
        {tab === 'graphs' && (
          <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 20 }}>
            {decisions.length === 0 ? (
              <div style={{ fontSize: 9, color: 'var(--text-muted)', letterSpacing: '0.1em' }}>
                NO DATA — START A SCAN TO SEE GRAPHS
              </div>
            ) : (
              <>
                {/* #76 — Throughput over time */}
                <section>
                  <div style={{ fontSize: 7.5, letterSpacing: '0.2em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 8 }}>
                    OUTPUT THROUGHPUT / MIN
                  </div>
                  {outputBuckets.length > 1 ? (
                    <>
                      <Sparkline data={throughputSparkline} height={52} />
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 3 }}>
                        <span style={{ fontSize: 6, color: 'var(--text-muted)' }}>{outputBuckets[0]?.[0]}</span>
                        <span style={{ fontSize: 6, color: 'var(--text-muted)' }}>{outputBuckets.at(-1)?.[0]}</span>
                      </div>
                    </>
                  ) : (
                    <MiniBarChart buckets={outputBuckets} height={60} />
                  )}
                </section>

                <div style={{ height: 1, background: 'var(--border)' }} />

                {/* #77 — Asset discovery rate (cumulative) */}
                <section>
                  <div style={{ fontSize: 7.5, letterSpacing: '0.2em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 8 }}>
                    ASSET DISCOVERY RATE (CUMULATIVE)
                  </div>
                  {assetRateBuckets.length > 1 ? (
                    <>
                      <Sparkline data={assetRateBuckets.map(([, v]) => v)} color="var(--accent-orange)" height={52} />
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 3 }}>
                        <span style={{ fontSize: 6, color: 'var(--text-muted)' }}>{assetRateBuckets[0]?.[0]}</span>
                        <span style={{ fontSize: 7, color: 'var(--accent-orange)' }}>
                          {assetRateBuckets.at(-1)?.[1]} total
                        </span>
                      </div>
                    </>
                  ) : (
                    <div style={{ fontSize: 8, color: 'var(--text-muted)' }}>insufficient data</div>
                  )}
                </section>

                <div style={{ height: 1, background: 'var(--border)' }} />

                {/* #78 — Module execution Gantt */}
                <section>
                  <div style={{ fontSize: 7.5, letterSpacing: '0.2em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 10 }}>
                    MODULE TIMELINE (GANTT)
                  </div>
                  {ganttRows.length > 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                      {ganttRows.map(mod => (
                        <GanttRow
                          key={mod.module_id}
                          name={mod.module_id}
                          startMs={mod.startMs}
                          durationMs={mod.duration_ms}
                          totalMs={m?.elapsed_ms ?? 1}
                          status={mod.status}
                        />
                      ))}
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 2 }}>
                        <span style={{ fontSize: 6, color: 'var(--text-muted)' }}>0s</span>
                        <span style={{ fontSize: 6, color: 'var(--text-muted)' }}>{m ? fmt(m.elapsed_ms) : ''}</span>
                      </div>
                    </div>
                  ) : (
                    <div style={{ fontSize: 8, color: 'var(--text-muted)' }}>no completed modules yet</div>
                  )}
                </section>

                <div style={{ height: 1, background: 'var(--border)' }} />

                {/* #79 — Performance heuristics */}
                {perfHeuristics && (
                  <section>
                    <div style={{ fontSize: 7.5, letterSpacing: '0.2em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 10 }}>
                      PERFORMANCE HEURISTICS
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px 14px' }}>
                      <Stat label="Outputs/sec"   value={perfHeuristics.outputsPerSec}  color="var(--accent-teal)" />
                      <Stat label="Peak/min"       value={perfHeuristics.peakBucket}                                />
                      <Stat label="Efficiency"     value={`${perfHeuristics.efficiency}%`}
                        color={perfHeuristics.efficiency > 70 ? 'var(--accent-teal)' : perfHeuristics.efficiency > 40 ? 'var(--medium)' : 'var(--critical)'}
                      />
                    </div>
                    {/* efficiency gauge */}
                    <div style={{ marginTop: 10 }}>
                      <div style={{ display: 'flex', height: 5, background: 'var(--app-bg-muted, var(--bg-muted))', borderRadius: 3, overflow: 'hidden' }}>
                        <div style={{
                          width: `${perfHeuristics.efficiency}%`,
                          background: perfHeuristics.efficiency > 70
                            ? 'var(--accent-teal)' : perfHeuristics.efficiency > 40
                            ? 'var(--medium)' : 'var(--critical)',
                          transition: 'width 0.5s ease-out',
                        }} />
                      </div>
                      <div style={{ fontSize: 6.5, color: 'var(--text-muted)', marginTop: 4, letterSpacing: '0.06em' }}>
                        throughput efficiency (avg/peak ratio)
                      </div>
                    </div>
                  </section>
                )}

                <div style={{ height: 1, background: 'var(--border)' }} />

                {/* #80 — Confidence score distribution */}
                <section>
                  <div style={{ fontSize: 7.5, letterSpacing: '0.2em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 10 }}>
                    OUTPUT CONFIDENCE DISTRIBUTION
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {CONFIDENCE_LEVELS.map(level => {
                      const val = confidenceDist.dist[level] ?? 0
                      const pct = confidenceDist.total > 0 ? (val / confidenceDist.total) * 100 : 0
                      return (
                        <div key={level} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontSize: 7.5, color: CONFIDENCE_COLOR[level], width: 62, flexShrink: 0, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                            {level}
                          </span>
                          <div style={{ flex: 1, height: 6, background: 'var(--app-bg-muted, var(--bg-muted))', borderRadius: 2, overflow: 'hidden' }}>
                            <div style={{
                              height: '100%', width: `${pct}%`,
                              background: CONFIDENCE_COLOR[level],
                              borderRadius: 2,
                              transition: 'width 0.4s ease-out',
                            }} />
                          </div>
                          <span style={{ fontSize: 7, color: 'var(--text-muted)', width: 24, textAlign: 'right', flexShrink: 0 }}>
                            {val}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </section>
              </>
            )}
          </div>
        )}

        {/* ── DECISION LOG TAB ── */}
        {tab === 'decisions' && (
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', gap: 6, padding: '6px 14px', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
              <input type="text" placeholder="search modules..." value={decisionSearch}
                onChange={e => setDecisionSearch(e.target.value)}
                style={{
                  flex: 1, padding: '3px 8px', borderRadius: 4, fontSize: 8,
                  background: 'var(--app-bg-elevated, var(--bg-elevated))', border: '1px solid var(--border)',
                  color: 'var(--text-secondary)', fontFamily: 'inherit', outline: 'none',
                }}
              />
              {(['all', 'executed', 'skipped', 'failed'] as const).map(f => (
                <button key={f} type="button" onClick={() => setDecisionFilter(f)}
                  style={{
                    padding: '3px 7px', borderRadius: 4, cursor: 'pointer', fontFamily: 'inherit',
                    fontSize: 7, letterSpacing: '0.1em', textTransform: 'uppercase',
                    background: decisionFilter === f ? 'var(--app-bg-elevated, var(--bg-elevated))' : 'transparent',
                    border: `1px solid ${decisionFilter === f ? (ACTION_COLOR[f === 'all' ? 'executed' : f]) : 'var(--border)'}`,
                    color: decisionFilter === f ? ACTION_COLOR[f === 'all' ? 'executed' : f] : 'var(--text-muted)',
                  }}
                >{f}</button>
              ))}
            </div>
            {decisions.length === 0 ? (
              <div style={{ padding: 16, fontSize: 9, color: 'var(--text-muted)', letterSpacing: '0.1em' }}>
                NO DECISIONS RECORDED YET
              </div>
            ) : (
              reversedDecisions.map((d, i) => (
                <div key={i} style={{
                  padding: '8px 14px', borderBottom: '1px solid var(--border)',
                  display: 'flex', alignItems: 'flex-start', gap: 10,
                  background: d.action === 'failed' ? 'rgba(255,59,48,0.03)' : d.action === 'skipped' ? 'transparent' : 'rgba(0,200,204,0.02)',
                }}>
                  <span style={{
                    fontSize: 10, color: ACTION_COLOR[d.action], flexShrink: 0, marginTop: 1,
                    animation: d.action === 'executed' && i === 0 ? 'pulse-dot 2s ease-in-out infinite' : 'none',
                  }}>
                    {ACTION_ICON[d.action]}
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{
                      fontSize: 9, fontWeight: 500,
                      color: d.action === 'skipped' ? 'var(--text-muted)' : d.action === 'failed' ? 'var(--critical)' : 'var(--text-primary)',
                      whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                    }}>
                      {d.module_name}
                    </div>
                    <div style={{ fontSize: 7.5, color: 'var(--text-muted)', marginTop: 2, letterSpacing: '0.04em' }}>
                      {d.reason}
                    </div>
                    <div style={{ display: 'flex', gap: 8, marginTop: 3 }}>
                      <span style={{ fontSize: 7, color: 'var(--text-muted)', opacity: 0.55, letterSpacing: '0.06em' }}>STAGE {d.stage}</span>
                      {d.duration_ms > 0 && <span style={{ fontSize: 7, color: 'var(--text-muted)', opacity: 0.55 }}>{fmt(d.duration_ms)}</span>}
                      {d.outputs > 0 && <span style={{ fontSize: 7, color: 'var(--accent-teal)' }}>↗ {d.outputs} outputs</span>}
                    </div>
                  </div>
                  <span style={{ fontSize: 7, color: ACTION_COLOR[d.action], letterSpacing: '0.1em', textTransform: 'uppercase', flexShrink: 0, marginTop: 2 }}>
                    {d.action}
                  </span>
                </div>
              ))
            )}
          </div>
        )}

        {/* ── MODULE FLOW TAB ── */}
        {tab === 'flow' && (
          <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
            {dependencyRows.length === 0 ? (
              <div style={{ fontSize: 9, color: 'var(--text-muted)', letterSpacing: '0.1em' }}>
                NO EXECUTION PLAN LOADED
              </div>
            ) : (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8 }}>
                  <Stat label="Modules"      value={dependencyRows.length}                                           color="var(--accent-teal)" />
                  <Stat label="Dependencies" value={dependencyRows.reduce((s, r) => s + r.dependsOn.length, 0)}                               />
                  <Stat label="Roots"        value={dependencyRows.filter(r => r.dependsOn.length === 0).length}    color="var(--accent-orange)" />
                </div>
                <div style={{ height: 1, background: 'var(--border)' }} />
                <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                  {dependencyRows.map(row => (
                    <div key={row.id} style={{
                      border: '1px solid var(--border)', borderRadius: 6,
                      background: row.dependsOn.length ? 'rgba(0,200,204,0.025)' : 'var(--app-bg-base, var(--bg-base))',
                      padding: 9, display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.1fr)', gap: 10, alignItems: 'center',
                    }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ color: 'var(--text-primary)', fontSize: 9, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {row.name}
                        </div>
                        <div style={{ color: 'var(--text-muted)', fontSize: 7, marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                          {row.category}
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0, justifyContent: 'flex-end' }}>
                        {row.dependsOn.length === 0 ? (
                          <span style={{ color: 'var(--accent-orange)', fontSize: 7.5, letterSpacing: '0.12em' }}>ROOT</span>
                        ) : (
                          <>
                            <span style={{ color: 'var(--accent-teal)', fontSize: 9 }}>←</span>
                            <span title={row.dependsOn.join(', ')} style={{ color: 'var(--text-secondary)', fontSize: 7.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', letterSpacing: '0.08em' }}>
                              {row.dependsOn.map(d => d.split('.').pop()).join(', ')}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
