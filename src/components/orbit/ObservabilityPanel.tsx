import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ScanMetrics, Decision, ModulePreview } from '@/lib/tauri'
import { Bar, GanttRow, MiniBarChart, Sparkline, Stat } from './ObservabilityPrimitives'
import {
  ACTION_COLOR,
  ACTION_ICON,
  CONFIDENCE_COLOR,
  CONFIDENCE_LEVELS,
  type DecisionFilter,
  buildAssetRateBuckets,
  buildOutputBuckets,
  deriveConfidenceDist,
  deriveDependencyRows,
  deriveGanttRows,
  derivePerfHeuristics,
  deriveQualitySignals,
  filterDecisions,
  fmtDuration as fmt,
  formatPercent as pct,
  getModuleStatusColor,
  moduleShortName,
  scoreColor,
  sortModulesByLatency,
} from './observabilityModel'

interface ObservabilityPanelProps {
  metrics: ScanMetrics | null
  decisions: Decision[]
  planModules?: ModulePreview[]
}

export function ObservabilityPanel({ metrics, decisions, planModules = [] }: ObservabilityPanelProps) {
  const { t, i18n } = useTranslation('scan')
  const [tab, setTab] = useState<'metrics' | 'graphs' | 'decisions' | 'flow'>('metrics')
  const [decisionSearch, setDecisionSearch] = useState('')
  const [decisionFilter, setDecisionFilter] = useState<DecisionFilter>('all')

  const m = metrics
  const locale = i18n.language || undefined
  const obsKey = 'progress.observability'

  const sortedModules = useMemo(() => {
    return sortModulesByLatency(m)
  }, [m])

  const reversedDecisions = useMemo(() => {
    return filterDecisions(decisions, decisionSearch, decisionFilter)
  }, [decisions, decisionSearch, decisionFilter])

  const outputBuckets = useMemo(() => {
    return buildOutputBuckets(decisions, locale)
  }, [decisions, locale])

  const throughputSparkline = useMemo(
    () => outputBuckets.map(([, v]) => v),
    [outputBuckets]
  )

  const assetRateBuckets = useMemo(() => {
    return buildAssetRateBuckets(decisions, locale)
  }, [decisions, locale])

  const ganttRows = useMemo(() => {
    return deriveGanttRows(m, decisions)
  }, [m, decisions])

  const perfHeuristics = useMemo(() => {
    return derivePerfHeuristics(m, outputBuckets)
  }, [m, outputBuckets])

  const confidenceDist = useMemo(() => {
    return deriveConfidenceDist(decisions)
  }, [decisions])

  const dependencyRows = useMemo(() => {
    return deriveDependencyRows(planModules)
  }, [planModules])

  const qualitySignals = useMemo(() => {
    return deriveQualitySignals(m, decisions, planModules)
  }, [m, decisions, planModules])

  const TABS = [
    { id: 'metrics',   label: t(`${obsKey}.tabs.metrics`) },
    { id: 'graphs',    label: t(`${obsKey}.tabs.graphs`) },
    { id: 'decisions', label: t(`${obsKey}.tabs.decisions`, { count: decisions.length }) },
    { id: 'flow',      label: t(`${obsKey}.tabs.flow`) },
  ] as const

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', fontFamily: 'var(--app-font-family)' }}>
      {/* tabs */}
      <div role="tablist" aria-label={t(`${obsKey}.sectionsLabel`)} style={{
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
                {t(`${obsKey}.awaitingData`)}
              </div>
            ) : (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(92px, 1fr))', gap: '12px 16px' }}>
                  <Stat label={t(`${obsKey}.stats.elapsed`)}    value={fmt(m.elapsed_ms)}                 color="var(--accent-teal)" />
                  <Stat label={t(`${obsKey}.stats.avgLatency`)} value={fmt(m.avg_latency_ms)}                                       />
                  <Stat label={t(`${obsKey}.stats.skipRate`)}  value={`${Math.round(m.skip_rate * 100)}%`}
                    color={m.skip_rate > 0.5 ? 'var(--medium)' : 'var(--text-primary)'}
                    sub={t(`${obsKey}.stats.skippedCount`, { skipped: m.modules_skipped, total: m.modules_total })}
                  />
                  <Stat label={t(`${obsKey}.stats.executed`)}   value={m.modules_executed}               color="var(--accent-teal)" />
                  <Stat label={t(`${obsKey}.stats.outputs`)}    value={m.outputs_total}                                              />
                  <Stat label={t(`${obsKey}.stats.assets`)}     value={m.assets_found}
                    color={m.assets_found > 0 ? 'var(--accent-teal)' : 'var(--text-primary)'}
                  />
                  <Stat label="AVOIDED" value={m.modules_avoided}
                    color={m.modules_avoided > 0 ? 'var(--accent-orange)' : 'var(--text-primary)'}
                    sub="modules skipped before execution"
                  />
                  <Stat label="AVG CONF" value={`${m.avg_confidence}%`}
                    color={scoreColor(m.avg_confidence)}
                    sub="decision confidence"
                  />
                  <Stat label="EXPLAINED" value={pct(m.explainability_rate)}
                    color={m.explainability_rate >= 0.9 ? 'var(--accent-teal)' : 'var(--medium)'}
                    sub="decisions with reasons"
                  />
                </div>

                <div style={{ height: 1, background: 'var(--border)' }} />

                {qualitySignals && (
                  <>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                        <div style={{ fontSize: 7.5, letterSpacing: '0.2em', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                          {t(`${obsKey}.quality.title`)}
                        </div>
                        <span style={{
                          fontSize: 7,
                          color: scoreColor(qualitySignals.confidenceScore),
                          letterSpacing: '0.12em',
                          textTransform: 'uppercase',
                        }}>
                          {t(`${obsKey}.quality.${qualitySignals.summaryKey}`)}
                        </span>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(96px, 1fr))', gap: '10px 14px' }}>
                        <Stat
                          label={t(`${obsKey}.quality.confidence`)}
                          value={`${qualitySignals.confidenceScore}%`}
                          color={scoreColor(qualitySignals.confidenceScore)}
                          sub={t(`${obsKey}.quality.heuristic`)}
                        />
                        <Stat
                          label={t(`${obsKey}.quality.evidence`)}
                          value={pct(qualitySignals.evidenceCoverage)}
                          color={qualitySignals.evidenceCoverage >= 0.6 ? 'var(--accent-teal)' : 'var(--medium)'}
                          sub={t(`${obsKey}.quality.outputsPositive`)}
                        />
                        <Stat
                          label={t(`${obsKey}.quality.parserGap`)}
                          value={pct(qualitySignals.parserGapRate)}
                          color={qualitySignals.parserGapRate > 0.4 ? 'var(--medium)' : 'var(--text-primary)'}
                          sub={t(`${obsKey}.quality.noOutputCount`, { count: qualitySignals.parserGapCount })}
                        />
                        <Stat
                          label={t(`${obsKey}.quality.explained`)}
                          value={pct(qualitySignals.explainability)}
                          color={qualitySignals.explainability >= 0.9 ? 'var(--accent-teal)' : 'var(--text-primary)'}
                          sub={t(`${obsKey}.quality.decisionsCount`, { count: qualitySignals.completedDecisions })}
                        />
                        <Stat
                          label={t(`${obsKey}.quality.avoided`)}
                          value={qualitySignals.avoidedModules}
                          color={qualitySignals.avoidedModules > 0 ? 'var(--accent-orange)' : 'var(--text-primary)'}
                          sub={t(`${obsKey}.quality.skippedPolicy`)}
                        />
                      </div>
                    </div>

                    <div style={{ height: 1, background: 'var(--border)' }} />
                  </>
                )}

                {/* per-module latency bars */}
                <div>
                  <div style={{ fontSize: 7.5, letterSpacing: '0.2em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 10 }}>
                    {t(`${obsKey}.moduleLatencies`)}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {sortedModules.map(mod => {
                      const color = getModuleStatusColor(mod.status)
                      return (
                        <div key={mod.module_id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontSize: 8, color: 'var(--text-secondary)', width: 90, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flexShrink: 0 }}>
                            {moduleShortName(mod.module_id)}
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
                        {t(`${obsKey}.executionBreakdown`)}
                      </div>
                      <div style={{ display: 'flex', height: 8, borderRadius: 4, overflow: 'hidden', gap: 1 }}>
                        {m.modules_executed > 0 && <div title={t(`${obsKey}.breakdown.executedCount`, { count: m.modules_executed })} style={{ flex: m.modules_executed, background: 'var(--accent-teal)' }} />}
                        {m.modules_skipped > 0  && <div style={{ flex: m.modules_skipped,  background: 'var(--text-muted)', opacity: 0.4 }} />}
                        {m.modules_failed > 0   && <div style={{ flex: m.modules_failed,   background: 'var(--critical)' }} />}
                      </div>
                      <div style={{ display: 'flex', gap: 12, marginTop: 6 }}>
                        {[
                          { key: 'executed', val: m.modules_executed, color: 'var(--accent-teal)' },
                          { key: 'skipped',  val: m.modules_skipped,  color: 'var(--text-muted)' },
                          { key: 'failed',   val: m.modules_failed,   color: 'var(--critical)' },
                        ].filter(x => x.val > 0).map(({ key, val, color }) => (
                          <div key={key} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <div style={{ width: 5, height: 5, borderRadius: 1, background: color }} />
                            <span style={{ fontSize: 7, color: 'var(--text-muted)', letterSpacing: '0.1em' }}>
                              {t(`${obsKey}.breakdown.${key}`)} {val}
                            </span>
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
                {t(`${obsKey}.noGraphData`)}
              </div>
            ) : (
              <>
                {/* #76 — Throughput over time */}
                <section>
                  <div style={{ fontSize: 7.5, letterSpacing: '0.2em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 8 }}>
                    {t(`${obsKey}.graphs.outputThroughput`)}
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
                    {t(`${obsKey}.graphs.assetDiscoveryRate`)}
                  </div>
                  {assetRateBuckets.length > 1 ? (
                    <>
                      <Sparkline data={assetRateBuckets.map(([, v]) => v)} color="var(--accent-orange)" height={52} />
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 3 }}>
                        <span style={{ fontSize: 6, color: 'var(--text-muted)' }}>{assetRateBuckets[0]?.[0]}</span>
                        <span style={{ fontSize: 7, color: 'var(--accent-orange)' }}>
                          {t(`${obsKey}.graphs.total`, { count: assetRateBuckets.at(-1)?.[1] ?? 0 })}
                        </span>
                      </div>
                    </>
                  ) : (
                    <div style={{ fontSize: 8, color: 'var(--text-muted)' }}>{t(`${obsKey}.insufficientData`)}</div>
                  )}
                </section>

                <div style={{ height: 1, background: 'var(--border)' }} />

                {/* #78 — Module execution Gantt */}
                <section>
                  <div style={{ fontSize: 7.5, letterSpacing: '0.2em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 10 }}>
                    {t(`${obsKey}.graphs.moduleTimeline`)}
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
                    <div style={{ fontSize: 8, color: 'var(--text-muted)' }}>{t(`${obsKey}.noCompletedModules`)}</div>
                  )}
                </section>

                <div style={{ height: 1, background: 'var(--border)' }} />

                {/* #79 — Performance heuristics */}
                {perfHeuristics && (
                  <section>
                    <div style={{ fontSize: 7.5, letterSpacing: '0.2em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 10 }}>
                      {t(`${obsKey}.graphs.performanceHeuristics`)}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px 14px' }}>
                      <Stat label={t(`${obsKey}.graphs.outputsPerSec`)}   value={perfHeuristics.outputsPerSec}  color="var(--accent-teal)" />
                      <Stat label={t(`${obsKey}.graphs.peakPerMin`)}       value={perfHeuristics.peakBucket}                                />
                      <Stat label={t(`${obsKey}.graphs.efficiency`)}     value={`${perfHeuristics.efficiency}%`}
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
                        {t(`${obsKey}.graphs.efficiencyHint`)}
                      </div>
                    </div>
                  </section>
                )}

                <div style={{ height: 1, background: 'var(--border)' }} />

                {/* #80 — Confidence score distribution */}
                <section>
                  <div style={{ fontSize: 7.5, letterSpacing: '0.2em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 10 }}>
                    {t(`${obsKey}.graphs.confidenceDistribution`)}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {CONFIDENCE_LEVELS.map(level => {
                      const val = confidenceDist.dist[level] ?? 0
                      const pct = confidenceDist.total > 0 ? (val / confidenceDist.total) * 100 : 0
                      return (
                        <div key={level} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontSize: 7.5, color: CONFIDENCE_COLOR[level], width: 62, flexShrink: 0, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                            {t(`${obsKey}.confidence.${level}`)}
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
              <input type="text" placeholder={t(`${obsKey}.decisions.searchPlaceholder`)} value={decisionSearch}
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
                >{t(`${obsKey}.decisions.filters.${f}`)}</button>
              ))}
            </div>
            {decisions.length === 0 ? (
              <div style={{ padding: 16, fontSize: 9, color: 'var(--text-muted)', letterSpacing: '0.1em' }}>
                {t(`${obsKey}.decisions.empty`)}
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
                      <span style={{ fontSize: 7, color: 'var(--text-muted)', opacity: 0.55, letterSpacing: '0.06em' }}>
                        {t(`${obsKey}.decisions.stage`, { stage: d.stage })}
                      </span>
                      {d.duration_ms > 0 && <span style={{ fontSize: 7, color: 'var(--text-muted)', opacity: 0.55 }}>{fmt(d.duration_ms)}</span>}
                      {d.outputs > 0 && <span style={{ fontSize: 7, color: 'var(--accent-teal)' }}>↗ {t(`${obsKey}.decisions.outputs`, { count: d.outputs })}</span>}
                    </div>
                  </div>
                  <span style={{ fontSize: 7, color: ACTION_COLOR[d.action], letterSpacing: '0.1em', textTransform: 'uppercase', flexShrink: 0, marginTop: 2 }}>
                    {t(`${obsKey}.actions.${d.action}`)}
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
                {t(`${obsKey}.flow.empty`)}
              </div>
            ) : (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8 }}>
                  <Stat label={t(`${obsKey}.flow.modules`)}      value={dependencyRows.length}                                           color="var(--accent-teal)" />
                  <Stat label={t(`${obsKey}.flow.dependencies`)} value={dependencyRows.reduce((s, r) => s + r.dependsOn.length, 0)}                               />
                  <Stat label={t(`${obsKey}.flow.roots`)}        value={dependencyRows.filter(r => r.dependsOn.length === 0).length}    color="var(--accent-orange)" />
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
                          <span style={{ color: 'var(--accent-orange)', fontSize: 7.5, letterSpacing: '0.12em' }}>{t(`${obsKey}.flow.root`)}</span>
                        ) : (
                          <>
                            <span style={{ color: 'var(--accent-teal)', fontSize: 9 }}>←</span>
                            <span title={row.dependsOn.join(', ')} style={{ color: 'var(--text-secondary)', fontSize: 7.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', letterSpacing: '0.08em' }}>
                              {row.dependsOn.map(moduleShortName).join(', ')}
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
