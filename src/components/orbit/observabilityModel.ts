import type { Decision, ModulePreview, ScanMetrics } from '@/lib/tauri'
import { isParserGapDecisionReason } from '@/lib/moduleOutcome'

export type DecisionFilter = 'all' | Decision['action']

export const ACTION_COLOR: Record<Decision['action'], string> = {
  executed: 'var(--accent-teal)',
  skipped: 'var(--text-muted)',
  failed: 'var(--critical)',
}

export const ACTION_ICON: Record<Decision['action'], string> = {
  executed: '●',
  skipped: '⊘',
  failed: '⚠',
}

export const CONFIDENCE_LEVELS = ['low', 'medium', 'high', 'confirmed'] as const

export const CONFIDENCE_COLOR: Record<(typeof CONFIDENCE_LEVELS)[number], string> = {
  low: 'var(--low)',
  medium: 'var(--medium)',
  high: 'var(--high)',
  confirmed: 'var(--critical)',
}

export interface DependencyRow {
  id: string
  name: string
  category: string
  dependsOn: string[]
}

export interface QualitySignals {
  confidenceScore: number
  evidenceCoverage: number
  parserGapRate: number
  failureRate: number
  explainability: number
  avoidedModules: number
  parserGapCount: number
  completedDecisions: number
  summaryKey: 'strongEvidencePath' | 'partialEvidencePath' | 'weakEvidencePath'
}

export type ModuleLatencyRow = ScanMetrics['modules'][number] & { maxLat: number }
export type GanttModuleRow = ScanMetrics['modules'][number] & { startMs: number }

export function fmtDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`
  return `${(ms / 1000).toFixed(1)}s`
}

export function formatPercent(value: number): string {
  if (!Number.isFinite(value)) return '0%'
  return `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`
}

export function scoreColor(score: number): string {
  if (score >= 75) return 'var(--accent-teal)'
  if (score >= 45) return 'var(--medium)'
  return 'var(--critical)'
}

export function moduleShortName(moduleId: string): string {
  return moduleId.split('.').pop() ?? moduleId
}

export function getModuleStatusColor(status: string): string {
  if (status === 'failed') return 'var(--critical)'
  if (status === 'completed') return 'var(--accent-teal)'
  return 'var(--text-muted)'
}

export function sortModulesByLatency(metrics: ScanMetrics | null): ModuleLatencyRow[] {
  if (!metrics) return []
  const maxLat = Math.max(...metrics.modules.map(module => module.duration_ms), 1)
  return [...metrics.modules]
    .filter(module => module.duration_ms > 0)
    .sort((a, b) => b.duration_ms - a.duration_ms)
    .slice(0, 10)
    .map(module => ({ ...module, maxLat }))
}

export function filterDecisions(
  decisions: Decision[],
  search: string,
  filter: DecisionFilter,
): Decision[] {
  const needle = search.trim().toLowerCase()
  return [...decisions]
    .reverse()
    .filter(decision => filter === 'all' || decision.action === filter)
    .filter(decision => {
      if (!needle) return true
      return (
        decision.module_name.toLowerCase().includes(needle) ||
        decision.reason.toLowerCase().includes(needle)
      )
    })
}

export function buildOutputBuckets(
  decisions: Decision[],
  locale: string | undefined,
): [string, number][] {
  const buckets = new Map<string, number>()
  for (const decision of decisions) {
    if (decision.outputs <= 0) continue
    const date = new Date(decision.timestamp)
    if (Number.isNaN(date.getTime())) continue
    const label = date.toLocaleTimeString(locale, {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
    buckets.set(label, (buckets.get(label) ?? 0) + decision.outputs)
  }
  return Array.from(buckets.entries()).slice(-16)
}

export function buildAssetRateBuckets(
  decisions: Decision[],
  locale: string | undefined,
): [string, number][] {
  const buckets = new Map<string, number>()
  for (const decision of decisions) {
    if (decision.action !== 'executed' || decision.outputs <= 0) continue
    const date = new Date(decision.timestamp)
    if (Number.isNaN(date.getTime())) continue
    const label = date.toLocaleTimeString(locale, {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
    buckets.set(label, (buckets.get(label) ?? 0) + decision.outputs)
  }

  let acc = 0
  return Array.from(buckets.entries()).slice(-16).map(([label, value]) => {
    acc += value
    return [label, acc]
  })
}

export function deriveGanttRows(
  metrics: ScanMetrics | null,
  decisions: Decision[],
): GanttModuleRow[] {
  if (!metrics || metrics.modules.length === 0) return []
  const totalMs = metrics.elapsed_ms || 1
  const moduleOrder = new Map<string, number>()
  let seq = 0

  for (const decision of decisions) {
    if (!moduleOrder.has(decision.module_name)) {
      moduleOrder.set(decision.module_name, seq)
      seq += 1
    }
  }

  const orderedCount = Math.max(moduleOrder.size, 1)
  return [...metrics.modules]
    .filter(module => module.duration_ms > 0)
    .sort((a, b) => {
      const orderA = moduleOrder.get(moduleShortName(a.module_id)) ?? 999
      const orderB = moduleOrder.get(moduleShortName(b.module_id)) ?? 999
      return orderA - orderB
    })
    .slice(0, 12)
    .map((module, index) => {
      const orderIdx = moduleOrder.get(moduleShortName(module.module_id)) ?? index
      const startMs = Math.round((orderIdx / orderedCount) * (totalMs - module.duration_ms))
      return { ...module, startMs: Math.max(0, startMs) }
    })
}

export function derivePerfHeuristics(
  metrics: ScanMetrics | null,
  outputBuckets: [string, number][],
): { outputsPerSec: string; efficiency: number; peakBucket: number } | null {
  if (!metrics || metrics.elapsed_ms === 0) return null
  const elapsedSec = metrics.elapsed_ms / 1000
  const outputsPerSec = metrics.outputs_total / Math.max(elapsedSec, 1)
  const peakBucket = Math.max(...outputBuckets.map(([, value]) => value), 0)
  const avgBucket = outputBuckets.length > 0
    ? outputBuckets.reduce((sum, [, value]) => sum + value, 0) / outputBuckets.length
    : 0
  const efficiency = avgBucket > 0
    ? Math.min(100, Math.round((avgBucket / Math.max(peakBucket, 1)) * 100))
    : 0

  return { outputsPerSec: outputsPerSec.toFixed(1), efficiency, peakBucket }
}

export function deriveConfidenceDist(decisions: Decision[]): {
  dist: Record<(typeof CONFIDENCE_LEVELS)[number], number>
  total: number
} {
  const dist = { low: 0, medium: 0, high: 0, confirmed: 0 }
  for (const decision of decisions) {
    if (decision.confidence >= 85) dist.confirmed += 1
    else if (decision.confidence >= 70) dist.high += 1
    else if (decision.confidence >= 45) dist.medium += 1
    else dist.low += 1
  }
  const total = Object.values(dist).reduce((sum, value) => sum + value, 0)
  return { dist, total }
}

export function deriveDependencyRows(planModules: ModulePreview[]): DependencyRow[] {
  return planModules.map(module => ({
    id: module.id,
    name: module.name,
    category: module.category,
    dependsOn: module.depends_on ?? [],
  }))
}

export function deriveQualitySignals(
  metrics: ScanMetrics | null,
  decisions: Decision[],
  planModules: ModulePreview[],
): QualitySignals | null {
  if (!metrics) return null

  const completedDecisions = decisions.filter(decision =>
    decision.action === 'executed' ||
    decision.action === 'failed' ||
    decision.action === 'skipped',
  )
  const executed = completedDecisions.filter(decision => decision.action === 'executed')
  const failed = completedDecisions.filter(decision => decision.action === 'failed')
  const skipped = completedDecisions.filter(decision => decision.action === 'skipped')
  const withEvidence = executed.filter(decision => decision.outputs > 0)
  const parserGapCount = executed.filter(decision => isParserGapDecisionReason(decision.reason)).length
  const explained = completedDecisions.filter(decision => decision.reason.trim().length > 0).length
  const directPolicySkips = planModules.filter(module => module.disabled || module.disabled_reason).length

  const evidenceCoverage = executed.length > 0
    ? withEvidence.length / executed.length
    : metrics.assets_found > 0 || metrics.findings_found > 0
      ? 1
      : 0
  const parserGapRate = executed.length > 0 ? parserGapCount / executed.length : 0
  const failureRate = completedDecisions.length > 0 ? failed.length / completedDecisions.length : 0
  const explainability = completedDecisions.length > 0 ? explained / completedDecisions.length : 0
  const confidenceScore = Math.round(Math.max(0, Math.min(1,
    evidenceCoverage * 0.34 +
    (1 - parserGapRate) * 0.24 +
    (1 - failureRate) * 0.24 +
    explainability * 0.18,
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
    summaryKey: confidenceScore >= 75
      ? 'strongEvidencePath'
      : confidenceScore >= 45
        ? 'partialEvidencePath'
        : 'weakEvidencePath',
  }
}
