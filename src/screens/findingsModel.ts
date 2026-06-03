import type { TFunction } from 'i18next'
import type { Asset, Finding as CoreFinding, FindingStatus, RiskScoreFactor } from '../lib/tauri'
import type { ModuleState } from '../store/scan'

export type Severity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'INFO'
export type Status = 'OPEN' | 'CONFIRMED' | 'FALSE POSITIVE' | 'ACCEPTED RISK' | 'FIXED'
export type SortKey = 'risk' | 'severity' | 'date' | 'module' | 'asset'
export type FindingsT = TFunction<'findings'>

export interface UiFinding {
  id: string
  title: string
  asset: string
  severity: Severity
  riskScore: number
  status: Status
  statusReason: string
  notes: string
  customTags: string[]
  description: string
  remediation: string
  cveIds: string[]
  module: string
  tags: string[]
  foundAt: string
  evidenceCount: number
  confidence: string
  riskBand: string
  riskExplanation: string
  riskFactors: RiskScoreFactor[]
}

export const SEV_COLORS: Record<Severity, { bg: string; text: string; border: string }> = {
  CRITICAL: { bg: 'rgba(255,59,48,0.1)', text: 'var(--critical)', border: 'rgba(255,59,48,0.35)' },
  HIGH: { bg: 'rgba(230,92,0,0.1)', text: 'var(--high)', border: 'rgba(230,92,0,0.35)' },
  MEDIUM: { bg: 'rgba(245,166,35,0.1)', text: 'var(--medium)', border: 'rgba(245,166,35,0.35)' },
  LOW: { bg: 'rgba(74,144,217,0.1)', text: 'var(--low)', border: 'rgba(74,144,217,0.35)' },
  INFO: { bg: 'rgba(107,112,128,0.1)', text: 'var(--info)', border: 'rgba(107,112,128,0.3)' },
}

export const STATUS_COLORS: Record<Status, string> = {
  OPEN: 'var(--accent-orange)',
  CONFIRMED: 'var(--critical)',
  'FALSE POSITIVE': 'var(--text-muted)',
  'ACCEPTED RISK': 'var(--medium)',
  FIXED: 'var(--accent-teal)',
}

export const SEV_ORDER: Record<Severity, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3, INFO: 4 }
export const STATUS_OPTIONS: Status[] = ['OPEN', 'CONFIRMED', 'ACCEPTED RISK', 'FALSE POSITIVE', 'FIXED']
export const MODULE_DONE_STATUSES: ModuleState['status'][] = ['completed', 'failed', 'timed_out', 'skipped']
export const FINDING_ROW_HEIGHT = 58
export const FINDING_ROW_OVERSCAN = 8

const ASSET_TYPE_LABELS: Record<string, string> = {
  subdomain: 'SUBDOMAINS',
  ip: 'IPS',
  port: 'PORTS',
  url: 'URLS',
  dns_record: 'DNS',
  certificate: 'CERTS',
  tech: 'TECH',
  bucket: 'BUCKETS',
  repository: 'REPOS',
}

export function formatDuration(seconds?: number) {
  if (!seconds || seconds < 0) return '—'
  if (seconds < 60) return `${Math.round(seconds)}s`
  const mins = Math.floor(seconds / 60)
  const secs = Math.round(seconds % 60)
  return secs ? `${mins}m ${secs}s` : `${mins}m`
}

export function formatAssetTime(value?: string) {
  if (!value) return '—'
  const ts = Date.parse(value)
  if (Number.isNaN(ts)) return '—'
  return new Date(ts).toLocaleTimeString('pt-BR', { hour12: false })
}

export function assetTypeLabel(type: string, i18nT?: FindingsT) {
  const fallback = ASSET_TYPE_LABELS[type] ?? type.replace(/_/g, ' ').toUpperCase()
  return i18nT ? i18nT(`assetTypes.${type}`, { defaultValue: fallback }) : fallback
}

export function sortedAssetPreview(assets: Asset[]) {
  return assets
    .slice()
    .sort((a, b) => {
      const at = Date.parse(a.last_seen || a.first_seen || '')
      const bt = Date.parse(b.last_seen || b.first_seen || '')
      return (Number.isNaN(bt) ? 0 : bt) - (Number.isNaN(at) ? 0 : at)
    })
    .slice(0, 10)
}

export function toStatus(s: FindingStatus): Status {
  const map: Record<FindingStatus, Status> = {
    open: 'OPEN',
    confirmed: 'CONFIRMED',
    false_positive: 'FALSE POSITIVE',
    accepted_risk: 'ACCEPTED RISK',
    fixed: 'FIXED',
  }
  return map[s]
}

export function toCoreStatus(s: Status): FindingStatus {
  const map: Record<Status, FindingStatus> = {
    OPEN: 'open',
    CONFIRMED: 'confirmed',
    'FALSE POSITIVE': 'false_positive',
    'ACCEPTED RISK': 'accepted_risk',
    FIXED: 'fixed',
  }
  return map[s]
}

export function toFinding(f: CoreFinding): UiFinding {
  const risk = extractRiskScoreMetadata(f)
  return {
    id: f.id,
    title: f.title,
    asset: f.asset_value,
    severity: f.severity.toUpperCase() as Severity,
    riskScore: f.risk_score,
    status: toStatus(f.status),
    statusReason: f.status_reason ?? '',
    notes: f.notes ?? '',
    customTags: f.custom_tags ?? [],
    description: f.description,
    remediation: f.remediation || '',
    cveIds: f.cve_ids ?? [],
    module: f.module_id,
    tags: f.tags ?? [],
    foundAt: f.found_at,
    evidenceCount: f.evidence_count,
    confidence: f.confidence,
    riskBand: risk.band,
    riskExplanation: risk.explanation,
    riskFactors: risk.factors,
  }
}

function extractRiskScoreMetadata(f: CoreFinding) {
  const rawRisk = asRecord(f.metadata?.risk_score)
  if (!rawRisk) return { band: '', explanation: '', factors: [] as RiskScoreFactor[] }
  return {
    band: typeof rawRisk.band === 'string' ? rawRisk.band : '',
    explanation: typeof rawRisk.explanation === 'string' ? rawRisk.explanation : '',
    factors: Array.isArray(rawRisk.factors)
      ? rawRisk.factors.map(normalizeRiskFactor).filter((factor) => factor.name || factor.explanation)
      : [],
  }
}

function normalizeRiskFactor(value: unknown): RiskScoreFactor {
  const raw = asRecord(value)
  return {
    name: typeof raw?.name === 'string' ? raw.name : '',
    value: typeof raw?.value === 'number' ? raw.value : 0,
    impact: typeof raw?.impact === 'string' ? raw.impact : '',
    explanation: typeof raw?.explanation === 'string' ? raw.explanation : '',
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function stableHash(value: string) {
  let hash = 2166136261
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).toUpperCase().padStart(8, '0')
}

export function findingFingerprint(f: UiFinding) {
  return stableHash(`${f.id}:${f.module}:${f.asset}:${f.title}:${f.foundAt}`)
}

function confidenceScore(value: string) {
  const normalized = value.toLowerCase()
  if (normalized === 'high' || normalized === 'confirmed') return 90
  if (normalized === 'medium') return 64
  if (normalized === 'low') return 36
  return 50
}

export function evidenceIntegrityScore(f: UiFinding) {
  const confidence = confidenceScore(f.confidence) / 100
  const evidence = Math.min(1, f.evidenceCount / 3)
  const references = Math.min(1, (f.cveIds.length + f.tags.length) / 5)
  const severityWeight = Math.min(1, f.riskScore / 10)
  return Math.round((confidence * 0.42 + evidence * 0.34 + references * 0.14 + severityWeight * 0.1) * 100)
}

export function integrityColor(score: number) {
  if (score >= 75) return 'var(--accent-teal)'
  if (score >= 45) return 'var(--medium)'
  return 'var(--critical)'
}
