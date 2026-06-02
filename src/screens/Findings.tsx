import React, { useDeferredValue, useEffect, useState, useMemo, useCallback, useRef } from 'react'
import { formatTauriError, orbit } from '../lib/tauri'
import type { Asset, Finding as CoreFinding, FindingStatus, ScanSummary } from '../lib/tauri'
import { EvidencePanel } from '../components/orbit/EvidencePanel'
import type { ModuleState } from '../store/scan'

type Severity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'INFO'
type Status = 'OPEN' | 'CONFIRMED' | 'FALSE POSITIVE' | 'ACCEPTED RISK' | 'FIXED'
type SortKey = 'risk' | 'severity' | 'date' | 'module' | 'asset'

interface Finding {
  id: string; title: string; asset: string; severity: Severity; riskScore: number
  status: Status; statusReason: string; notes: string; customTags: string[]
  description: string; remediation: string; cveIds: string[]; module: string
  tags: string[]; foundAt: string; evidenceCount: number; confidence: string
}

interface FindingsProps {
  findings?: CoreFinding[]
  assets?: Asset[]
  summary?: ScanSummary | null
  moduleStates?: Record<string, ModuleState>
  onStatusChange?: (id: string, status: FindingStatus, reason?: string) => void | Promise<void>
  onViewProgress?: () => void
  onViewReport?: () => void
}

const SEV_COLORS: Record<Severity, { bg: string; text: string; border: string }> = {
  CRITICAL: { bg: 'rgba(255,59,48,0.1)',  text: 'var(--critical)', border: 'rgba(255,59,48,0.35)' },
  HIGH:     { bg: 'rgba(230,92,0,0.1)',   text: 'var(--high)', border: 'rgba(230,92,0,0.35)' },
  MEDIUM:   { bg: 'rgba(245,166,35,0.1)', text: 'var(--medium)', border: 'rgba(245,166,35,0.35)' },
  LOW:      { bg: 'rgba(74,144,217,0.1)', text: 'var(--low)', border: 'rgba(74,144,217,0.35)' },
  INFO:     { bg: 'rgba(107,112,128,0.1)',text: 'var(--info)', border: 'rgba(107,112,128,0.3)' },
}

const STATUS_COLORS: Record<Status, string> = {
  'OPEN': 'var(--accent-orange)', 'CONFIRMED': 'var(--critical)',
  'FALSE POSITIVE': 'var(--text-muted)', 'ACCEPTED RISK': 'var(--medium)', 'FIXED': 'var(--accent-teal)',
}

const SEV_ORDER: Record<Severity, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3, INFO: 4 }
const STATUS_OPTIONS: Status[] = ['OPEN', 'CONFIRMED', 'ACCEPTED RISK', 'FALSE POSITIVE', 'FIXED']
const MODULE_DONE_STATUSES: ModuleState['status'][] = ['completed', 'failed', 'timed_out', 'skipped']
const FINDING_ROW_HEIGHT = 58
const FINDING_ROW_OVERSCAN = 8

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

function formatDuration(seconds?: number) {
  if (!seconds || seconds < 0) return '—'
  if (seconds < 60) return `${Math.round(seconds)}s`
  const mins = Math.floor(seconds / 60)
  const secs = Math.round(seconds % 60)
  return secs ? `${mins}m ${secs}s` : `${mins}m`
}

function formatAssetTime(value?: string) {
  if (!value) return '—'
  const ts = Date.parse(value)
  if (Number.isNaN(ts)) return '—'
  return new Date(ts).toLocaleTimeString('pt-BR', { hour12: false })
}

function formatError(err: unknown) {
  return formatTauriError(err)
}

function assetTypeLabel(type: string) {
  return ASSET_TYPE_LABELS[type] ?? type.replace(/_/g, ' ').toUpperCase()
}

function sortedAssetPreview(assets: Asset[]) {
  return assets
    .slice()
    .sort((a, b) => {
      const at = Date.parse(a.last_seen || a.first_seen || '')
      const bt = Date.parse(b.last_seen || b.first_seen || '')
      return (Number.isNaN(bt) ? 0 : bt) - (Number.isNaN(at) ? 0 : at)
    })
    .slice(0, 10)
}

function toStatus(s: FindingStatus): Status {
  const map: Record<FindingStatus, Status> = {
    open: 'OPEN', confirmed: 'CONFIRMED', false_positive: 'FALSE POSITIVE',
    accepted_risk: 'ACCEPTED RISK', fixed: 'FIXED',
  }
  return map[s]
}
function toCoreStatus(s: Status): FindingStatus {
  const map: Record<Status, FindingStatus> = {
    'OPEN': 'open', 'CONFIRMED': 'confirmed', 'FALSE POSITIVE': 'false_positive',
    'ACCEPTED RISK': 'accepted_risk', 'FIXED': 'fixed',
  }
  return map[s]
}
function toFinding(f: CoreFinding): Finding {
  return {
    id: f.id, title: f.title, asset: f.asset_value,
    severity: f.severity.toUpperCase() as Severity, riskScore: f.risk_score,
    status: toStatus(f.status), statusReason: f.status_reason ?? '',
    notes: f.notes ?? '', customTags: f.custom_tags ?? [],
    description: f.description, remediation: f.remediation || '',
    cveIds: f.cve_ids ?? [], module: f.module_id, tags: f.tags ?? [],
    foundAt: f.found_at, evidenceCount: f.evidence_count, confidence: f.confidence,
  }
}

function stableHash(value: string) {
  let hash = 2166136261
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).toUpperCase().padStart(8, '0')
}

function findingFingerprint(f: Finding) {
  return stableHash(`${f.id}:${f.module}:${f.asset}:${f.title}:${f.foundAt}`)
}

function confidenceScore(value: string) {
  const normalized = value.toLowerCase()
  if (normalized === 'high' || normalized === 'confirmed') return 90
  if (normalized === 'medium') return 64
  if (normalized === 'low') return 36
  return 50
}

function evidenceIntegrityScore(f: Finding) {
  const confidence = confidenceScore(f.confidence) / 100
  const evidence = Math.min(1, f.evidenceCount / 3)
  const references = Math.min(1, (f.cveIds.length + f.tags.length) / 5)
  const severityWeight = Math.min(1, f.riskScore / 10)
  return Math.round((confidence * 0.42 + evidence * 0.34 + references * 0.14 + severityWeight * 0.1) * 100)
}

function integrityColor(score: number) {
  if (score >= 75) return 'var(--accent-teal)'
  if (score >= 45) return 'var(--medium)'
  return 'var(--critical)'
}

function MiniGauge({ value, severity }: { value: number; severity: Severity }) {
  const v = Math.max(0, Math.min(10, Number.isFinite(value) ? value : 0))
  const color = SEV_COLORS[severity].text
  const r = 12; const cx = 16; const cy = 16; const circ = 2 * Math.PI * r
  const dash = (v / 10) * circ * 0.75
  return (
    <div style={{ position: 'relative', width: 32, height: 32 }}>
      <svg width={32} height={32}>
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="var(--border)" strokeWidth={2.5}
          strokeDasharray={`${circ * 0.75} ${circ * 0.25}`} strokeDashoffset={circ * 0.375}
          strokeLinecap="round" transform={`rotate(135 ${cx} ${cy})`} />
        <circle cx={cx} cy={cy} r={r} fill="none" stroke={color} strokeWidth={2.5}
          strokeDasharray={`${dash} ${circ - dash + circ * 0.25}`}
          strokeDashoffset={circ * 0.375} strokeLinecap="round"
          transform={`rotate(135 ${cx} ${cy})`} />
      </svg>
      <div style={{
        position: 'absolute', inset: 0, display: 'flex', alignItems: 'center',
        justifyContent: 'center', fontSize: 8, fontWeight: 500, color,
      }}>{v.toFixed(1).replace('.0', '')}</div>
    </div>
  )
}

function EmptyFindingsState({
  hasActiveFilters,
  assets,
  summary,
  moduleStates,
  onClearFilters,
  onViewProgress,
  onViewReport,
}: {
  hasActiveFilters: boolean
  assets: Asset[]
  summary?: ScanSummary | null
  moduleStates: Record<string, ModuleState>
  onClearFilters: () => void
  onViewProgress?: () => void
  onViewReport?: () => void
}) {
  const modules = Object.values(moduleStates)
  const terminalModules = modules.filter(mod => MODULE_DONE_STATUSES.includes(mod.status)).length
  const failedModules = modules.filter(mod => mod.status === 'failed' || mod.status === 'timed_out').length
  const assetTotal = Math.max(assets.length, summary?.assets_found ?? 0)
  const assetPreview = sortedAssetPreview(assets)
  const typeCounts = assets.reduce<Record<string, number>>((acc, asset) => {
    acc[asset.type] = (acc[asset.type] ?? 0) + 1
    return acc
  }, {})
  const topTypes = Object.entries(typeCounts).sort((a, b) => b[1] - a[1]).slice(0, 6)
  const hasReconData = assetTotal > 0 || modules.length > 0 || Boolean(summary)
  const title = summary?.status === 'completed' ? 'Recon complete' : hasReconData ? 'Recon data' : 'No findings'

  if (hasActiveFilters) {
    return (
      <div style={{
        padding: '56px 24px', display: 'flex', flexDirection: 'column',
        alignItems: 'center', gap: 10, color: 'var(--text-muted)',
      }}>
        <div style={{ fontSize: 8, letterSpacing: '0.2em', textTransform: 'uppercase', color: 'var(--accent-teal)' }}>
          No matches
        </div>
        <div style={{ fontSize: 10, color: 'var(--text-secondary)' }}>
          Nenhuma vulnerabilidade corresponde aos filtros atuais.
        </div>
        <button type="button" onClick={onClearFilters} style={{
          padding: '6px 12px', borderRadius: 6, border: '1px solid var(--border)',
          background: 'var(--app-bg-surface, var(--bg-surface))', color: 'var(--accent-teal)', cursor: 'pointer',
          fontFamily: 'inherit', fontSize: 8, letterSpacing: '0.12em', textTransform: 'uppercase',
        }}>CLEAR FILTERS</button>
      </div>
    )
  }

  return (
    <div style={{
      padding: '32px 24px 48px',
      display: 'flex',
      justifyContent: 'center',
      color: 'var(--text-muted)',
    }}>
      <div style={{ width: 'min(900px, 100%)', display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{
              fontSize: 8, letterSpacing: '0.24em', textTransform: 'uppercase',
              color: hasReconData ? 'var(--accent-teal)' : 'var(--text-muted)', marginBottom: 8,
            }}>
              {title}
            </div>
            <div style={{ fontSize: 18, color: 'var(--text-primary)', lineHeight: 1.35, wordBreak: 'break-word' }}>
              {assetTotal > 0 ? `${assetTotal} assets descobertos, 0 vulnerabilidades normalizadas.` : 'Nenhuma vulnerabilidade encontrada neste scan.'}
            </div>
            <div style={{ marginTop: 8, fontSize: 10, color: 'var(--text-secondary)', lineHeight: 1.6, maxWidth: 620 }}>
              {assetTotal > 0
                ? 'O recon foi preservado como inventario. Findings aparecem aqui quando um modulo gera uma vulnerabilidade normalizada.'
                : 'Os modulos executados nao retornaram findings normalizados para este alvo.'}
            </div>
          </div>
          {(onViewProgress || onViewReport) && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {onViewProgress && (
                <button type="button" onClick={onViewProgress} style={{
                  padding: '7px 12px', borderRadius: 6, border: '1px solid var(--border)',
                  background: 'var(--app-bg-surface, var(--bg-surface))', color: 'var(--text-secondary)', cursor: 'pointer',
                  fontFamily: 'inherit', fontSize: 8, letterSpacing: '0.12em', textTransform: 'uppercase',
                }}>PROGRESS</button>
              )}
              {onViewReport && (
                <button type="button" onClick={onViewReport} style={{
                  padding: '7px 12px', borderRadius: 6,
                  border: '1px solid rgba(0,200,204,0.35)', background: 'rgba(0,200,204,0.08)',
                  color: 'var(--accent-teal)', cursor: 'pointer', fontFamily: 'inherit',
                  fontSize: 8, letterSpacing: '0.12em', textTransform: 'uppercase',
                }}>REPORT</button>
              )}
            </div>
          )}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8 }}>
          {[
            { label: 'ASSETS', value: String(assetTotal), color: 'var(--accent-teal)' },
            { label: 'FINDINGS', value: String(summary?.findings_count ?? 0), color: 'var(--text-primary)' },
            { label: 'MODULES', value: modules.length ? `${terminalModules}/${modules.length}` : '—', color: failedModules ? 'var(--high)' : 'var(--text-secondary)' },
            { label: 'DURATION', value: formatDuration(summary?.duration_secs), color: 'var(--text-secondary)' },
          ].map(stat => (
            <div key={stat.label} style={{
              border: '1px solid var(--border)', background: 'var(--app-bg-surface, var(--bg-surface))',
              borderRadius: 6, padding: '12px 14px',
            }}>
              <div style={{ fontSize: 20, color: stat.color, lineHeight: 1 }}>{stat.value}</div>
              <div style={{ marginTop: 6, fontSize: 7, color: 'var(--text-muted)', letterSpacing: '0.18em', textTransform: 'uppercase' }}>
                {stat.label}
              </div>
            </div>
          ))}
        </div>

        {topTypes.length > 0 && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {topTypes.map(([type, count]) => (
              <span key={type} style={{
                padding: '5px 8px', borderRadius: 100, border: '1px solid rgba(0,200,204,0.22)',
                background: 'rgba(0,200,204,0.06)', color: 'var(--accent-teal)',
                fontSize: 8, letterSpacing: '0.08em', textTransform: 'uppercase',
              }}>{count} {assetTypeLabel(type)}</span>
            ))}
          </div>
        )}

        <div style={{
          border: '1px solid var(--border)',
          background: 'var(--app-bg-surface, var(--bg-surface))',
          borderRadius: 6,
          overflowX: 'auto',
          overflowY: 'hidden',
        }}>
          <div style={{
            display: 'grid', gridTemplateColumns: '100px minmax(160px, 1fr) 92px 92px',
            gap: 10, padding: '8px 12px', borderBottom: '1px solid var(--border)',
            fontSize: 7, letterSpacing: '0.18em', color: 'var(--text-muted)', textTransform: 'uppercase',
            minWidth: 520,
          }}>
            <span>TYPE</span><span>ASSET</span><span>CRITICALITY</span><span>LAST SEEN</span>
          </div>
          <div>
            {assetPreview.length > 0 ? assetPreview.map(asset => (
              <div key={asset.id} style={{
                display: 'grid', gridTemplateColumns: '100px minmax(160px, 1fr) 92px 92px',
                gap: 10, padding: '9px 12px', borderBottom: '1px solid var(--border)',
                alignItems: 'center', minWidth: 520,
              }}>
                <span style={{
                  fontSize: 8, color: 'var(--accent-teal)', letterSpacing: '0.08em',
                  textTransform: 'uppercase', overflow: 'hidden', textOverflow: 'ellipsis',
                }}>{assetTypeLabel(asset.type)}</span>
                <span style={{
                  fontSize: 10, color: 'var(--text-primary)', overflow: 'hidden',
                  textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}>{asset.value}</span>
                <span style={{ fontSize: 9, color: asset.criticality > 0 ? 'var(--accent-orange)' : 'var(--text-muted)' }}>
                  {asset.criticality}
                </span>
                <span style={{ fontSize: 9, color: 'var(--text-secondary)' }}>
                  {formatAssetTime(asset.last_seen || asset.first_seen)}
                </span>
              </div>
            )) : (
              <div style={{ padding: '18px 12px', fontSize: 10, color: 'var(--text-secondary)' }}>
                Nenhum asset normalizado ficou associado a este scan.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

async function copyMarkdown(f: Finding) {
  const md = [
    `## [${f.severity}] ${f.title}`,
    ``,
    `**Asset:** \`${f.asset}\`  `,
    `**Module:** \`${f.module}\`  `,
    `**Risk Score:** ${f.riskScore.toFixed(1)}  `,
    `**Confidence:** ${f.confidence.toUpperCase()}  `,
    `**Evidence:** ${f.evidenceCount} item(s)  `,
    `**Fingerprint:** \`${findingFingerprint(f)}\`  `,
    `**Status:** ${f.status}`,
    ``,
    `### Description`,
    f.description,
    ...(f.remediation ? [``, `### Remediation`, f.remediation] : []),
    ...(f.cveIds.length > 0 ? [``, `**CVEs:** ${f.cveIds.join(', ')}`] : []),
  ].join('\n')
  if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable')
  await navigator.clipboard.writeText(md)
}

function DetailPanel({
  finding, statusMap, onStatusChange, onClose,
}: {
  finding: Finding; statusMap: Record<string, Status>
  onStatusChange: (id: string, s: Status, reason?: string) => void
  onClose: () => void
}) {
  const currentStatus = statusMap[finding.id] || finding.status
  const col = SEV_COLORS[finding.severity]
  const [notes, setNotes] = useState(finding.notes)
  const [tagInput, setTagInput] = useState('')
  const [localTags, setLocalTags] = useState<string[]>(finding.customTags)
  const [statusReason, setStatusReason] = useState(finding.statusReason)
  const [pendingStatus, setPendingStatus] = useState<Status | null>(null)
  const [copied, setCopied] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const notesTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // sync notes/tags when finding changes (different selection)
  React.useEffect(() => {
    setNotes(finding.notes)
    setLocalTags(finding.customTags)
    setStatusReason(finding.statusReason)
    setPendingStatus(null)
    setSaveError(null)
  }, [finding.id])

  React.useEffect(() => {
    return () => {
      if (notesTimer.current) clearTimeout(notesTimer.current)
      if (copiedTimer.current) clearTimeout(copiedTimer.current)
    }
  }, [finding.id])

  const handleNotesChange = useCallback((v: string) => {
    setNotes(v)
    setSaveError(null)
    if (notesTimer.current) clearTimeout(notesTimer.current)
    notesTimer.current = setTimeout(() => {
      orbit.updateFindingNotes(finding.id, v)
        .catch(err => setSaveError(`Failed to save notes: ${formatError(err)}`))
    }, 800)
  }, [finding.id])

  const addTag = useCallback(() => {
    const t = tagInput.trim()
    if (!t || localTags.includes(t)) { setTagInput(''); return }
    const previous = localTags
    const next = [...localTags, t]
    setLocalTags(next); setTagInput('')
    setSaveError(null)
    orbit.updateFindingTags(finding.id, next).catch(err => {
      setLocalTags(previous)
      setSaveError(`Failed to save tags: ${formatError(err)}`)
    })
  }, [tagInput, localTags, finding.id])

  const removeTag = useCallback((t: string) => {
    const previous = localTags
    const next = localTags.filter(x => x !== t)
    setLocalTags(next)
    setSaveError(null)
    orbit.updateFindingTags(finding.id, next).catch(err => {
      setLocalTags(previous)
      setSaveError(`Failed to save tags: ${formatError(err)}`)
    })
  }, [localTags, finding.id])

  const applyStatus = useCallback((s: Status) => {
    if (s === 'OPEN') { onStatusChange(finding.id, s); setPendingStatus(null) }
    else setPendingStatus(s)
  }, [finding.id, onStatusChange])

  const confirmStatus = useCallback(() => {
    if (!pendingStatus) return
    onStatusChange(finding.id, pendingStatus, statusReason)
    setPendingStatus(null)
  }, [pendingStatus, statusReason, finding.id, onStatusChange])

  const handleCopy = async () => {
    setSaveError(null)
    try {
      await copyMarkdown(finding)
      setCopied(true)
      if (copiedTimer.current) clearTimeout(copiedTimer.current)
      copiedTimer.current = setTimeout(() => setCopied(false), 1500)
    } catch (err) {
      setCopied(false)
      setSaveError(`Failed to copy Markdown: ${formatError(err)}`)
    }
  }

  const integrityScore = evidenceIntegrityScore(finding)
  const fingerprint = findingFingerprint(finding)

  return (
    <div style={{
      width: 400, flexShrink: 0, borderLeft: '1px solid var(--border)',
      background: 'var(--app-bg-surface, var(--bg-surface))', display: 'flex', flexDirection: 'column', overflow: 'hidden',
    }}>
      {/* header */}
      <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', gap: 8, alignItems: 'flex-start' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <span style={{
            display: 'inline-block', padding: '2px 7px', borderRadius: 100,
            background: col.bg, border: `1px solid ${col.border}`,
            fontSize: 7, letterSpacing: '0.1em', color: col.text,
            textTransform: 'uppercase', fontWeight: 600, marginBottom: 5,
          }}>{finding.severity}</span>
          <div style={{ fontSize: 11, color: 'var(--text-primary)', fontWeight: 500, lineHeight: 1.4, wordBreak: 'break-word' }}>
            {finding.title}
          </div>
          <div style={{ fontSize: 9, color: 'var(--accent-teal)', marginTop: 2 }}>{finding.asset}</div>
        </div>
        <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
          <button type="button" onClick={handleCopy} title="Copy as Markdown" style={{
            padding: '4px 8px', borderRadius: 4, border: '1px solid var(--border)',
            background: 'transparent', cursor: 'pointer', fontFamily: 'inherit',
            fontSize: 7, letterSpacing: '0.1em', textTransform: 'uppercase',
            color: copied ? 'var(--accent-teal)' : 'var(--text-muted)',
          }}>{copied ? 'COPIED' : 'MD'}</button>
          <button type="button" onClick={onClose} style={{
            width: 22, height: 22, borderRadius: 4, border: '1px solid var(--border)',
            background: 'transparent', cursor: 'pointer', color: 'var(--text-muted)',
            fontSize: 13, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
          }}>×</button>
        </div>
      </div>

      {/* body */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* meta grid */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
          {[
            ['MODULE', finding.module.replace(/^(web|recon|scan|secret)\./, '')],
            ['CONFIDENCE', finding.confidence.toUpperCase()],
            ['RISK SCORE', finding.riskScore.toFixed(1)],
            ['EVIDENCE', String(finding.evidenceCount)],
          ].map(([k, v]) => (
            <div key={k} style={{ background: 'var(--app-bg-elevated, var(--bg-elevated))', borderRadius: 4, padding: '7px 9px' }}>
              <div style={{ fontSize: 7, letterSpacing: '0.14em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 2 }}>{k}</div>
              <div style={{ fontSize: 11, color: 'var(--text-primary)' }}>{v}</div>
            </div>
          ))}
        </div>

        <div>
          <div style={{ fontSize: 7, letterSpacing: '0.14em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 5 }}>
            EVIDENCE INTEGRITY
          </div>
          <div style={{
            border: '1px solid rgba(0,200,204,0.14)',
            background: 'rgba(0,200,204,0.035)',
            borderRadius: 5,
            padding: '8px 10px',
            display: 'grid',
            gridTemplateColumns: '1fr auto',
            gap: '7px 10px',
            alignItems: 'center',
          }}>
            <span style={{ fontSize: 7, color: 'var(--text-muted)', letterSpacing: '0.12em', textTransform: 'uppercase' }}>Integrity</span>
            <span style={{ fontSize: 9, color: integrityColor(integrityScore), fontVariantNumeric: 'tabular-nums' }}>{integrityScore}%</span>
            <span style={{ fontSize: 7, color: 'var(--text-muted)', letterSpacing: '0.12em', textTransform: 'uppercase' }}>Fingerprint</span>
            <span style={{ fontSize: 8, color: 'var(--text-secondary)', letterSpacing: '0.08em' }}>{fingerprint}</span>
            <div style={{ gridColumn: '1 / -1', fontSize: 8, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              Score baseado em confiança, quantidade de evidências, referências/tags e peso de risco.
            </div>
          </div>
        </div>

        {/* status */}
        <div>
          <div style={{ fontSize: 7, letterSpacing: '0.14em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 5 }}>STATUS</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            {STATUS_OPTIONS.map(s => (
              <button key={s} type="button" aria-pressed={currentStatus === s}
                onClick={() => applyStatus(s)}
                style={{
                  padding: '3px 8px', borderRadius: 100,
                  border: `1px solid ${currentStatus === s ? STATUS_COLORS[s] : 'var(--border)'}`,
                  background: currentStatus === s ? 'var(--app-bg-elevated, var(--bg-elevated))' : 'none',
                  cursor: 'pointer', fontFamily: 'inherit', fontSize: 7,
                  letterSpacing: '0.1em', color: STATUS_COLORS[s], textTransform: 'uppercase',
                }}>{s}</button>
            ))}
          </div>
          {pendingStatus && (
            <div style={{ marginTop: 7 }}>
              <input autoFocus type="text"
                placeholder={`Reason for ${pendingStatus}...`}
                value={statusReason} onChange={e => setStatusReason(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && confirmStatus()}
                style={{
                  width: '100%', padding: '5px 8px', borderRadius: 4,
                  background: 'var(--app-bg-elevated, var(--bg-elevated))', border: '1px solid var(--border)',
                  color: 'var(--text-primary)', fontFamily: 'inherit', fontSize: 9, outline: 'none',
                  boxSizing: 'border-box',
                }} />
              <div style={{ display: 'flex', gap: 4, marginTop: 5 }}>
                <button type="button" onClick={confirmStatus} style={{
                  flex: 1, padding: '5px', borderRadius: 4,
                  background: STATUS_COLORS[pendingStatus], border: 'none',
                  color: '#000', cursor: 'pointer', fontFamily: 'inherit',
                  fontSize: 7, letterSpacing: '0.1em', textTransform: 'uppercase', fontWeight: 700,
                }}>CONFIRM</button>
                <button type="button" onClick={() => setPendingStatus(null)} style={{
                  padding: '5px 10px', borderRadius: 4, border: '1px solid var(--border)',
                  background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer',
                  fontFamily: 'inherit', fontSize: 7,
                }}>CANCEL</button>
              </div>
            </div>
          )}
          {finding.statusReason && !pendingStatus && (
            <div style={{ marginTop: 3, fontSize: 8, color: 'var(--text-muted)', fontStyle: 'italic' }}>
              {finding.statusReason}
            </div>
          )}
        </div>

        {/* description */}
        <div>
          <div style={{ fontSize: 7, letterSpacing: '0.14em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 5 }}>DESCRIPTION</div>
          <p style={{ fontSize: 10, color: 'var(--text-secondary)', lineHeight: 1.7, margin: 0 }}>{finding.description}</p>
        </div>

        {/* remediation */}
        {finding.remediation && (
          <div style={{ background: 'var(--app-bg-elevated, var(--bg-elevated))', border: '1px solid var(--border)', borderRadius: 4, padding: '9px 11px' }}>
            <div style={{ fontSize: 7, letterSpacing: '0.14em', color: 'var(--accent-teal)', textTransform: 'uppercase', marginBottom: 5 }}>REMEDIATION</div>
            <p style={{ fontSize: 10, color: 'var(--text-secondary)', lineHeight: 1.6, margin: 0 }}>{finding.remediation}</p>
          </div>
        )}

        {/* CVEs */}
        {finding.cveIds.length > 0 && (
          <div>
            <div style={{ fontSize: 7, letterSpacing: '0.14em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 5 }}>CVEs</div>
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {finding.cveIds.map(cve => (
                <span key={cve} style={{
                  padding: '2px 7px', borderRadius: 100, background: 'rgba(255,59,48,0.08)',
                  border: '1px solid rgba(255,59,48,0.3)', fontSize: 8, color: 'var(--critical)',
                }}>{cve}</span>
              ))}
            </div>
          </div>
        )}

        {/* notes */}
        <div>
          <div style={{ fontSize: 7, letterSpacing: '0.14em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 5 }}>ANALYST NOTES</div>
          <textarea value={notes} onChange={e => handleNotesChange(e.target.value)}
            placeholder="Add analyst notes..."
            rows={3}
            style={{
              width: '100%', padding: '7px 9px', borderRadius: 4,
              background: 'var(--app-bg-elevated, var(--bg-elevated))', border: '1px solid var(--border)',
              color: 'var(--text-secondary)', fontFamily: 'inherit', fontSize: 9,
              lineHeight: 1.6, resize: 'vertical', outline: 'none', boxSizing: 'border-box',
            }} />
        </div>

        {saveError && (
          <div style={{
            padding: '6px 8px',
            borderRadius: 4,
            border: '1px solid rgba(255,59,48,0.22)',
            background: 'rgba(255,59,48,0.07)',
            color: 'var(--critical)',
            fontSize: 8,
            letterSpacing: '0.04em',
            wordBreak: 'break-word',
          }}>⚑ {saveError}</div>
        )}

        {/* custom tags */}
        <div>
          <div style={{ fontSize: 7, letterSpacing: '0.14em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 5 }}>TAGS</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 5 }}>
            {localTags.map(t => (
              <span key={t} style={{
                padding: '2px 7px', borderRadius: 100, background: 'rgba(0,200,204,0.08)',
                border: '1px solid rgba(0,200,204,0.2)', fontSize: 7, color: 'var(--accent-teal)',
                display: 'flex', alignItems: 'center', gap: 3,
              }}>
                {t}
                <button type="button" onClick={() => removeTag(t)} style={{
                  background: 'none', border: 'none', cursor: 'pointer', color: 'inherit',
                  padding: 0, fontSize: 9, lineHeight: 1,
                }}>×</button>
              </span>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 4 }}>
            <input type="text" value={tagInput} onChange={e => setTagInput(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && addTag()}
              placeholder="Add tag..."
              style={{
                flex: 1, padding: '4px 7px', borderRadius: 4,
                background: 'var(--app-bg-elevated, var(--bg-elevated))', border: '1px solid var(--border)',
                color: 'var(--text-secondary)', fontFamily: 'inherit', fontSize: 8, outline: 'none',
              }} />
            <button type="button" onClick={addTag} style={{
              padding: '4px 9px', borderRadius: 4, border: '1px solid var(--border)',
              background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer',
              fontFamily: 'inherit', fontSize: 9,
            }}>+</button>
          </div>
        </div>

        {/* Evidence Store */}
        <EvidencePanel findingId={finding.id} evidenceCount={finding.evidenceCount} />
      </div>
    </div>
  )
}

export function Findings({
  findings = [],
  assets = [],
  summary,
  moduleStates = {},
  onStatusChange,
  onViewProgress,
  onViewReport,
}: FindingsProps) {
  const [selected, setSelected] = useState<string | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [bulkStatus, setBulkStatus] = useState<Status | ''>('')
  const [filterSev, setFilterSev] = useState<Severity | 'ALL'>('ALL')
  const [filterStatus, setFilterStatus] = useState<Status | 'ALL'>('ALL')
  const [filterModule, setFilterModule] = useState('ALL')
  const [search, setSearch] = useState('')
  const [sortKey, setSortKey] = useState<SortKey>('risk')
  const [statusMap, setStatusMap] = useState<Record<string, Status>>({})
  const [statusError, setStatusError] = useState<string | null>(null)
  const tableScrollRef = useRef<HTMLDivElement>(null)
  const rowsContainerRef = useRef<HTMLDivElement>(null)
  const [listViewport, setListViewport] = useState({ scrollTop: 0, height: 600 })
  const deferredSearch = useDeferredValue(search)

  const liveFindings = useMemo(() => findings.map(toFinding), [findings])
  const evidenceQuality = useMemo(() => {
    if (liveFindings.length === 0) return null
    const scores = liveFindings.map(evidenceIntegrityScore)
    const average = Math.round(scores.reduce((sum, value) => sum + value, 0) / scores.length)
    const withEvidence = liveFindings.filter(f => f.evidenceCount > 0).length
    const strong = scores.filter(score => score >= 75).length
    const weak = scores.filter(score => score < 45).length
    const traceable = liveFindings.filter(f => findingFingerprint(f).length > 0).length
    return {
      average,
      withEvidence,
      strong,
      weak,
      traceable,
      coverage: Math.round((withEvidence / liveFindings.length) * 100),
      traceability: Math.round((traceable / liveFindings.length) * 100),
    }
  }, [liveFindings])
  const counts = useMemo(() =>
    liveFindings.reduce<Record<string, number>>((a, f) => { a[f.severity] = (a[f.severity] || 0) + 1; return a }, {}),
    [liveFindings])
  const modules = useMemo(() => Array.from(new Set(liveFindings.map(f => f.module))).sort(), [liveFindings])
  const searchLower = useMemo(() => deferredSearch.toLowerCase(), [deferredSearch])

  const filtered = useMemo(() => {
    let list = liveFindings
      .filter(f => filterSev === 'ALL' || f.severity === filterSev)
      .filter(f => filterStatus === 'ALL' || (statusMap[f.id] || f.status) === filterStatus)
      .filter(f => filterModule === 'ALL' || f.module === filterModule)
      .filter(f => !deferredSearch || f.title.toLowerCase().includes(searchLower) || f.asset.toLowerCase().includes(searchLower))
    switch (sortKey) {
      case 'risk':     return [...list].sort((a, b) => b.riskScore - a.riskScore)
      case 'severity': return [...list].sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity])
      case 'date':     return [...list].sort((a, b) => b.foundAt.localeCompare(a.foundAt))
      case 'module':   return [...list].sort((a, b) => a.module.localeCompare(b.module))
      case 'asset':    return [...list].sort((a, b) => a.asset.localeCompare(b.asset))
      default:         return list
    }
  }, [liveFindings, filterSev, filterStatus, filterModule, statusMap, deferredSearch, searchLower, sortKey])

  const updateListViewport = useCallback(() => {
    const scroller = tableScrollRef.current
    if (!scroller) return
    const rowsTop = rowsContainerRef.current?.offsetTop ?? 0
    const next = {
      scrollTop: Math.max(0, scroller.scrollTop - rowsTop),
      height: scroller.clientHeight,
    }
    setListViewport(prev => (
      Math.abs(prev.scrollTop - next.scrollTop) < FINDING_ROW_HEIGHT && prev.height === next.height
        ? prev
        : next
    ))
  }, [])

  useEffect(() => {
    const scroller = tableScrollRef.current
    if (scroller) scroller.scrollTop = 0
    window.requestAnimationFrame(updateListViewport)
  }, [filterSev, filterStatus, filterModule, searchLower, sortKey, liveFindings.length, updateListViewport])

  useEffect(() => {
    window.requestAnimationFrame(updateListViewport)
    window.addEventListener('resize', updateListViewport)
    return () => window.removeEventListener('resize', updateListViewport)
  }, [updateListViewport])

  const virtualRows = useMemo(() => {
    const startIndex = Math.max(0, Math.floor(listViewport.scrollTop / FINDING_ROW_HEIGHT) - FINDING_ROW_OVERSCAN)
    const visibleCount = Math.ceil(listViewport.height / FINDING_ROW_HEIGHT) + FINDING_ROW_OVERSCAN * 2
    const endIndex = Math.min(filtered.length, startIndex + visibleCount)
    return {
      startIndex,
      items: filtered.slice(startIndex, endIndex),
      totalHeight: filtered.length * FINDING_ROW_HEIGHT,
    }
  }, [filtered, listViewport])

  const handleStatusChange = useCallback((id: string, s: Status, reason?: string) => {
    const prev = statusMap[id] ?? liveFindings.find(f => f.id === id)?.status ?? 'OPEN'
    setStatusError(null)
    setStatusMap(p => ({ ...p, [id]: s }))
    Promise.resolve(onStatusChange?.(id, toCoreStatus(s), reason)).catch((err) => {
      setStatusMap(p => ({ ...p, [id]: prev }))
      setStatusError(`Falha ao atualizar status: ${formatError(err)}`)
    })
  }, [liveFindings, onStatusChange, statusMap])

  const selectedFinding = useMemo(() =>
    selected ? (filtered.find(f => f.id === selected) ?? liveFindings.find(f => f.id === selected) ?? null) : null,
    [selected, filtered, liveFindings])

  const statusCounts = useMemo(() =>
    liveFindings.reduce<Record<string, number>>((acc, f) => {
      const s = statusMap[f.id] || f.status; acc[s] = (acc[s] || 0) + 1; return acc
    }, {}), [liveFindings, statusMap])

  const hasActiveFilters = filterSev !== 'ALL' || filterStatus !== 'ALL' || filterModule !== 'ALL' || search.trim().length > 0
  const clearFilters = () => { setFilterSev('ALL'); setFilterStatus('ALL'); setFilterModule('ALL'); setSearch('') }

  const SORT_OPTS: { k: SortKey; l: string }[] = [
    { k: 'risk', l: 'RISK' }, { k: 'severity', l: 'SEV' }, { k: 'date', l: 'DATE' },
    { k: 'module', l: 'MOD' }, { k: 'asset', l: 'ASSET' },
  ]

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: 'var(--app-bg-base, var(--bg-base))', overflow: 'hidden' }}>
      {/* toolbar */}
      <div style={{
        padding: '10px 24px', borderBottom: '1px solid var(--border)',
        display: 'flex', gap: 6, flexShrink: 0, flexWrap: 'wrap', alignItems: 'center',
      }}>
        {(['CRITICAL','HIGH','MEDIUM','LOW','INFO'] as Severity[]).map(sev => {
          const c = counts[sev] || 0
          const col = SEV_COLORS[sev]
          return (
            <button key={sev} type="button" aria-pressed={filterSev === sev}
              onClick={() => setFilterSev(filterSev === sev ? 'ALL' : sev)}
              style={{
                display: 'flex', alignItems: 'center', gap: 5, padding: '5px 10px',
                borderRadius: 6, cursor: 'pointer',
                border: `1px solid ${filterSev === sev ? col.border : 'var(--border)'}`,
                background: filterSev === sev ? col.bg : 'var(--app-bg-surface, var(--bg-surface))',
              }}>
              <span style={{ width: 5, height: 5, borderRadius: '50%', background: col.text, flexShrink: 0,
                boxShadow: filterSev === sev ? `0 0 5px ${col.text}` : 'none' }} />
              <span style={{ fontSize: 7, letterSpacing: '0.1em', textTransform: 'uppercase', fontWeight: 500,
                color: filterSev === sev ? col.text : 'var(--text-secondary)' }}>{c} {sev}</span>
            </button>
          )
        })}

        <div style={{ width: 1, height: 16, background: 'var(--border)', flexShrink: 0 }} />

        {STATUS_OPTIONS.map(status => (
          <button key={status} type="button" aria-pressed={filterStatus === status}
            onClick={() => setFilterStatus(filterStatus === status ? 'ALL' : status)}
            style={{
              padding: '4px 8px', borderRadius: 6, cursor: 'pointer', fontFamily: 'inherit',
              border: `1px solid ${filterStatus === status ? STATUS_COLORS[status] : 'var(--border)'}`,
              background: filterStatus === status ? 'var(--app-bg-elevated, var(--bg-elevated))' : 'var(--app-bg-surface, var(--bg-surface))',
              color: filterStatus === status ? STATUS_COLORS[status] : 'var(--text-secondary)',
              fontSize: 7, letterSpacing: '0.08em', textTransform: 'uppercase',
            }}>{statusCounts[status] || 0} {status}</button>
        ))}

        <div style={{ flex: 1 }} />

        {modules.length > 1 && (
          <select value={filterModule} onChange={e => setFilterModule(e.target.value)}
            style={{
              padding: '4px 7px', borderRadius: 6, background: 'var(--app-bg-surface, var(--bg-surface))',
              border: '1px solid var(--border)', color: 'var(--text-secondary)',
              fontFamily: 'inherit', fontSize: 8, cursor: 'pointer', outline: 'none',
            }}>
            <option value="ALL">ALL MODULES</option>
            {modules.map(m => <option key={m} value={m}>{m.replace(/^(web|recon|scan|secret)\./, '')}</option>)}
          </select>
        )}

        <div style={{ display: 'flex', gap: 2, border: '1px solid var(--border)', borderRadius: 6, padding: 2 }}>
          {SORT_OPTS.map(({ k, l }) => (
            <button key={k} type="button" onClick={() => setSortKey(k)} style={{
              padding: '3px 7px', borderRadius: 4, border: 'none',
              background: sortKey === k ? 'var(--app-bg-elevated, var(--bg-elevated))' : 'transparent',
              color: sortKey === k ? 'var(--text-primary)' : 'var(--text-muted)',
              cursor: 'pointer', fontFamily: 'inherit', fontSize: 7, letterSpacing: '0.08em',
            }}>{l}</button>
          ))}
        </div>

        <input type="text" aria-label="Search findings" value={search}
          onChange={e => setSearch(e.target.value)} placeholder="search..."
          style={{
            padding: '5px 10px', borderRadius: 100, background: 'var(--app-bg-elevated, var(--bg-elevated))',
            border: '1px solid var(--border)', outline: 'none', fontFamily: 'inherit',
            fontSize: 9, color: 'var(--text-secondary)', width: 140,
          }} />

        {hasActiveFilters && (
          <button type="button" onClick={clearFilters} style={{
            padding: '4px 9px', borderRadius: 6, border: '1px solid var(--border)',
            background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer',
            fontFamily: 'inherit', fontSize: 7, letterSpacing: '0.1em', textTransform: 'uppercase',
          }}>CLEAR</button>
        )}
      </div>

      {statusError && (
        <div style={{
          padding: '7px 24px',
          borderBottom: '1px solid rgba(255,59,48,0.22)',
          background: 'rgba(255,59,48,0.07)',
          color: 'var(--critical)',
          fontSize: 8,
          letterSpacing: '0.05em',
          wordBreak: 'break-word',
          flexShrink: 0,
        }}>
          ⚑ {statusError}
        </div>
      )}

      {evidenceQuality && (
        <div style={{
          padding: '10px 24px',
          borderBottom: '1px solid var(--border)',
          background: 'rgba(0,200,204,0.025)',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))',
          gap: 8,
          alignItems: 'stretch',
          flexShrink: 0,
        }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 8, color: 'var(--accent-teal)', letterSpacing: '0.22em', textTransform: 'uppercase', marginBottom: 5 }}>
              EVIDENCE QUALITY
            </div>
            <div style={{ fontSize: 10, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              Rastreamento técnico dos findings antes de virar relatório.
            </div>
          </div>
          {[
            { label: 'Integrity', value: `${evidenceQuality.average}%`, color: integrityColor(evidenceQuality.average) },
            { label: 'Coverage', value: `${evidenceQuality.coverage}%`, color: evidenceQuality.coverage >= 75 ? 'var(--accent-teal)' : 'var(--medium)' },
            { label: 'Strong', value: evidenceQuality.strong, color: 'var(--accent-teal)' },
            { label: 'Weak', value: evidenceQuality.weak, color: evidenceQuality.weak ? 'var(--critical)' : 'var(--text-secondary)' },
          ].map(item => (
            <div key={item.label} style={{
              border: '1px solid var(--border)',
              background: 'var(--app-bg-surface, var(--bg-surface))',
              borderRadius: 6,
              padding: '8px 10px',
              minWidth: 0,
            }}>
              <div style={{ fontSize: 15, color: item.color, lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>{item.value}</div>
              <div style={{ marginTop: 5, fontSize: 7, color: 'var(--text-muted)', letterSpacing: '0.16em', textTransform: 'uppercase' }}>{item.label}</div>
            </div>
          ))}
        </div>
      )}

      {/* content */}
      <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
        {/* table */}
        <div ref={tableScrollRef} onScroll={updateListViewport} style={{ flex: 1, overflowY: 'auto' }}>

          {/* Bulk actions bar */}
          {selectedIds.size > 0 && (
            <div style={{
              position: 'sticky', top: 0, zIndex: 2,
              padding: '8px 24px', borderBottom: '1px solid var(--border)',
              background: 'rgba(0,200,204,0.07)',
              display: 'flex', gap: 10, alignItems: 'center',
            }}>
              <span style={{ fontSize: 9, color: 'var(--accent-teal)', letterSpacing: '0.1em' }}>
                {selectedIds.size} SELECTED
              </span>
              <div style={{ flex: 1 }} />
              <select
                value={bulkStatus}
                onChange={e => setBulkStatus(e.target.value as Status | '')}
                style={{
                  padding: '4px 8px', borderRadius: 6, background: 'var(--app-bg-elevated, var(--bg-elevated))',
                  border: '1px solid var(--border)', color: 'var(--text-secondary)',
                  fontFamily: 'inherit', fontSize: 8, cursor: 'pointer', outline: 'none',
                }}
              >
                <option value="">Change status…</option>
                {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
              {bulkStatus && (
                <button type="button"
                  onClick={() => {
                    selectedIds.forEach(id => handleStatusChange(id, bulkStatus as Status))
                    setSelectedIds(new Set())
                    setBulkStatus('')
                  }}
                  style={{
                    padding: '5px 12px', borderRadius: 6,
                    background: 'rgba(0,200,204,0.1)', border: '1px solid rgba(0,200,204,0.3)',
                    cursor: 'pointer', fontFamily: 'inherit', fontSize: 8,
                    color: 'var(--accent-teal)', letterSpacing: '0.1em', textTransform: 'uppercase',
                  }}
                >APPLY</button>
              )}
              <button type="button"
                onClick={() => { setSelectedIds(new Set()); setBulkStatus('') }}
                style={{
                  padding: '4px 8px', borderRadius: 6, background: 'transparent',
                  border: '1px solid var(--border)', cursor: 'pointer', fontFamily: 'inherit',
                  fontSize: 7, color: 'var(--text-muted)',
                }}
              >CLEAR</button>
            </div>
          )}

          <div style={{
            display: 'grid', gridTemplateColumns: '24px 90px 40px 1fr 150px 100px',
            gap: 10, padding: '6px 24px', fontSize: 7, letterSpacing: '0.2em',
            color: 'var(--text-muted)', textTransform: 'uppercase',
            borderBottom: '1px solid var(--border)',
            position: 'sticky', top: selectedIds.size > 0 ? 41 : 0, background: 'var(--app-bg-base, var(--bg-base))', zIndex: 1,
          }}>
            <input type="checkbox" style={{ width: 12, height: 12, cursor: 'pointer' }}
              checked={filtered.length > 0 && filtered.every(f => selectedIds.has(f.id))}
              onChange={e => {
                if (e.target.checked) setSelectedIds(new Set(filtered.map(f => f.id)))
                else setSelectedIds(new Set())
              }}
            />
            <span>SEV</span><span>RISK</span><span>FINDING</span><span>ASSET</span><span>STATUS</span>
          </div>

          <div
            ref={rowsContainerRef}
            style={{
              height: virtualRows.totalHeight,
              minHeight: filtered.length === 0 ? 0 : FINDING_ROW_HEIGHT,
              position: 'relative',
            }}
          >
            {virtualRows.items.map((f, localIndex) => {
              const rowIndex = virtualRows.startIndex + localIndex
              const st = statusMap[f.id] || f.status
              const col = SEV_COLORS[f.severity]
              const isSelected = selected === f.id

              const isBulkSelected = selectedIds.has(f.id)
              return (
                <div key={f.id} role="button" tabIndex={0}
                  aria-selected={isSelected}
                  onClick={() => setSelected(isSelected ? null : f.id)}
                  onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelected(isSelected ? null : f.id) } }}
                  className={isSelected ? '' : 'finding-row'}
                  style={{
                    position: 'absolute',
                    top: rowIndex * FINDING_ROW_HEIGHT,
                    left: 0,
                    right: 0,
                    height: FINDING_ROW_HEIGHT,
                    display: 'grid', gridTemplateColumns: '24px 90px 40px 1fr 150px 100px',
                    gap: 10, padding: '9px 24px', cursor: 'pointer',
                    borderBottom: '1px solid var(--border)',
                    background: isBulkSelected ? 'rgba(0,200,204,0.04)' : isSelected ? 'var(--app-bg-surface, var(--bg-surface))' : 'transparent',
                    borderLeft: isSelected ? '2px solid var(--accent-orange)' : isBulkSelected ? '2px solid var(--accent-teal)' : '2px solid transparent',
                    transition: 'background 0.1s',
                  }}>
                  <input type="checkbox" style={{ width: 12, height: 12, cursor: 'pointer', alignSelf: 'center' }}
                    checked={isBulkSelected}
                    onClick={e => e.stopPropagation()}
                    onChange={e => {
                      const next = new Set(selectedIds)
                      if (e.target.checked) next.add(f.id)
                      else next.delete(f.id)
                      setSelectedIds(next)
                    }}
                  />
                  <span style={{
                    padding: '2px 7px', borderRadius: 100, width: 'fit-content', alignSelf: 'center',
                    background: col.bg, border: `1px solid ${col.border}`,
                    fontSize: 7, letterSpacing: '0.1em', color: col.text,
                    textTransform: 'uppercase', fontWeight: 600,
                  }}>{f.severity}</span>

                  <div style={{ alignSelf: 'center' }}>
                    <MiniGauge value={f.riskScore} severity={f.severity} />
                  </div>

                  <div style={{ alignSelf: 'center', minWidth: 0 }}>
                    <div style={{ fontSize: 11, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {f.title}
                    </div>
                    <div style={{ fontSize: 8, color: 'var(--text-muted)', marginTop: 1, display: 'flex', alignItems: 'center', gap: 4 }}>
                      {f.module.replace(/^(web|recon|scan|secret)\./, '')}
                      {f.customTags.slice(0, 2).map(t => (
                        <span key={t} style={{
                          padding: '1px 5px', borderRadius: 100,
                          background: 'rgba(0,200,204,0.08)', border: '1px solid rgba(0,200,204,0.15)',
                          color: 'var(--accent-teal)', fontSize: 7,
                        }}>{t}</span>
                      ))}
                    </div>
                  </div>

                  <span style={{
                    fontSize: 9, color: 'var(--accent-teal)', overflow: 'hidden',
                    textOverflow: 'ellipsis', whiteSpace: 'nowrap', alignSelf: 'center',
                  }}>{f.asset}</span>

                  <span style={{
                    padding: '2px 7px', borderRadius: 100, width: 'fit-content', alignSelf: 'center',
                    border: '1px solid var(--border)', fontSize: 7, color: STATUS_COLORS[st],
                    textTransform: 'uppercase', letterSpacing: '0.08em',
                  }}>{st}</span>
                </div>
              )
            })}
          </div>

          {filtered.length === 0 && (
            <EmptyFindingsState
              hasActiveFilters={hasActiveFilters}
              assets={assets}
              summary={summary ?? null}
              moduleStates={moduleStates}
              onClearFilters={clearFilters}
              {...(onViewProgress ? { onViewProgress } : {})}
              {...(onViewReport ? { onViewReport } : {})}
            />
          )}
        </div>

        {/* detalhe lateral */}
        {selectedFinding && (
          <DetailPanel
            finding={{ ...selectedFinding, status: statusMap[selectedFinding.id] || selectedFinding.status }}
            statusMap={statusMap}
            onStatusChange={handleStatusChange}
            onClose={() => setSelected(null)}
          />
        )}
      </div>
    </div>
  )
}
