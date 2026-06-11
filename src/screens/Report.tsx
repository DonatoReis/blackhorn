import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArcGauge } from '../components/orbit/ArcGauge'
import { ReconInventoryPanel } from '../components/orbit/ReconInventoryPanel'
import { RiskCoverageNotice, assessRiskCoverage } from '../components/orbit/RiskCoverageNotice'
import { formatTauriError, type ReportHistory } from '../lib/tauri'
import type { Asset, Finding, ScanSummary } from '../lib/tauri'
import { downloadReportFile, generateReport, getReportHistory, openReportFile, revealReportFile } from '../features/reports/reportClient'

type ExportFormat = 'html' | 'pdf' | 'json' | 'zip' | 'csv' | 'sarif' | 'markdown'
type ReportType = 'technical' | 'executive'
type SnapshotAction = 'open' | 'download' | 'reveal'

interface BrandingConfig {
  companyName?: string
  analystName?: string
  reportFooter?: string
  primaryColor?: string
}

interface ReportProps {
  target: string
  scanId?: string | null
  profile?: string
  summary?: ScanSummary | null
  findings?: Finding[]
  assets?: Asset[]
  branding?: BrandingConfig
  onExport: (format: ExportFormat, reportType?: ReportType) => void | Promise<void>
}

const SEVERITY_COLORS: Record<string, string> = {
  CRITICAL: 'var(--critical)',
  HIGH: 'var(--high)',
  MEDIUM: 'var(--medium)',
  LOW: 'var(--low)',
  INFO: 'var(--info)',
}

function formatDuration(seconds: number) {
  if (!seconds) return '—'
  if (seconds < 60) return `${seconds}s`
  return `~${Math.round(seconds / 60)}m`
}

function formatFileSize(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatDateTime(value: string) {
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? new Date(ms).toLocaleString() : '—'
}

function formatError(err: unknown) {
  return formatTauriError(err)
}

function sortReportHistory(history: ReportHistory[]) {
  return history.slice().sort((a, b) => {
    const left = Date.parse(a.created_at)
    const right = Date.parse(b.created_at)
    return (Number.isFinite(right) ? right : 0) - (Number.isFinite(left) ? left : 0)
  })
}

interface TopFindingRow {
  finding: Finding
  count: number
}

function topFindingKey(finding: Finding) {
  return [
    finding.severity.toLowerCase(),
    finding.asset_value.trim().toLowerCase(),
    finding.title.trim().toLowerCase(),
    finding.risk_score.toFixed(1),
  ].join('|')
}

function buildTopFindingRows(findings: Finding[]): TopFindingRow[] {
  const grouped = new Map<string, TopFindingRow>()

  for (const finding of findings) {
    const key = topFindingKey(finding)
    const current = grouped.get(key)
    if (current) {
      current.count += Math.max(1, finding.evidence_count || 1)
      continue
    }
    grouped.set(key, { finding, count: Math.max(1, finding.evidence_count || 1) })
  }

  return Array.from(grouped.values())
    .sort((a, b) => {
      const riskDelta = b.finding.risk_score - a.finding.risk_score
      return riskDelta !== 0 ? riskDelta : b.count - a.count
    })
    .slice(0, 5)
}

export function Report({ target, scanId, profile = 'standard', summary, findings = [], assets = [], branding, onExport }: ReportProps) {
  const { t, i18n } = useTranslation('report')
  const [reportType, setReportType] = useState<ReportType>('technical')
  const [history, setHistory] = useState<ReportHistory[]>([])
  const [generating, setGenerating] = useState<ExportFormat | null>(null)
  const [snapshotAction, setSnapshotAction] = useState<string | null>(null)
  const [reportError, setReportError] = useState<string | null>(null)
  const [reportNotice, setReportNotice] = useState<string | null>(null)

  useEffect(() => {
    if (!scanId) {
      setHistory([])
      setReportError(null)
      return
    }
    let cancelled = false
    setReportError(null)
    getReportHistory(scanId)
      .then(nextHistory => {
        if (!cancelled) setHistory(sortReportHistory(nextHistory))
      })
      .catch(err => {
        if (!cancelled) setReportError(t('errors.loadHistory', { error: formatError(err) }))
      })
    return () => {
      cancelled = true
    }
  }, [scanId, t])

  async function handleGenerate(fmt: ExportFormat) {
    setGenerating(fmt)
    setReportError(null)
    setReportNotice(null)
    try {
      if (fmt !== 'zip' && scanId) {
        // Gera via reportClient com branding opcional.
        const path = await generateReport(scanId, fmt, reportType, branding ? {
          companyName: branding.companyName ?? '',
          analystName: branding.analystName ?? '',
          footerText: branding.reportFooter ?? '',
          primaryColor: branding.primaryColor ?? '',
        } : undefined)
        if (path) {
          const h = await getReportHistory(scanId)
          setHistory(sortReportHistory(h))
          setReportNotice(t('notices.generated', { file: path.split('/').pop() }))
          return
        }
      }
      await onExport(fmt, reportType)
      if (scanId) {
        const h = await getReportHistory(scanId)
        setHistory(sortReportHistory(h))
      }
    } catch (err) {
      setReportError(t('errors.generate', { format: fmt.toUpperCase(), error: formatError(err) }))
    } finally {
      setGenerating(null)
    }
  }

  async function handleSnapshotAction(action: SnapshotAction, item: ReportHistory) {
    const actionKey = `${item.id}:${action}`
    setSnapshotAction(actionKey)
    setReportError(null)
    setReportNotice(null)
    try {
      if (action === 'open') {
        await openReportFile(item.file_path)
        setReportNotice(t('notices.opened', { file: item.file_path.split('/').pop() }))
      } else if (action === 'download') {
        const path = await downloadReportFile(item.file_path)
        setReportNotice(t('notices.saved', { path }))
      } else {
        await revealReportFile(item.file_path)
        setReportNotice(t('notices.revealed'))
      }
    } catch (err) {
      setReportError(t('errors.snapshotAction', { action: t(`actions.${action}`), error: formatError(err) }))
    } finally {
      setSnapshotAction(null)
    }
  }

  const severityFindings = (['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO'] as const).map(sev => ({
    sev,
    count: findings.filter(f => f.severity.toUpperCase() === sev).length,
    color: SEVERITY_COLORS[sev],
  }))

  const totalFindings = findings.length
  const riskScore = totalFindings ? Math.max(...findings.map(f => f.risk_score)) : 0
  const riskKey = riskScore >= 9 ? 'critical'
    : riskScore >= 7 ? 'high'
      : riskScore >= 4 ? 'medium'
        : riskScore > 0 ? 'low'
          : 'none'

  const baseRiskLabel = t(`riskLabels.${riskKey}`)
  const riskCoverage = assessRiskCoverage({ profile, assets, findings, riskScore })
  const riskLabel = riskCoverage.limited && riskKey !== 'none' ? `${baseRiskLabel} observado` : baseRiskLabel

  const generatedAt = new Date().toLocaleString(i18n.language || undefined, {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  })

  const stats = [
    { val: String(totalFindings), label: t('stats.findings'), color: 'var(--text-primary)' },
    { val: String(severityFindings.find(s => s.sev === 'CRITICAL')?.count ?? 0), label: t('stats.critical'), color: 'var(--critical)' },
    { val: String(assets.length || summary?.assets_found || 0), label: t('stats.assets'), color: 'var(--accent-teal)' },
    { val: formatDuration(summary?.duration_secs ?? 0), label: t('stats.scanTime'), color: 'var(--text-secondary)' },
  ]

  const topFindings = buildTopFindingRows(findings)

  const riskColor = riskScore >= 9 ? 'var(--critical)'
    : riskScore >= 7 ? 'var(--high)'
    : riskScore >= 4 ? 'var(--medium)'
    : riskScore > 0 ? 'var(--low)'
    : 'var(--text-muted)'

  return (
    <div className="app-screen-surface" style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>

      {/* ── HEADER ── */}
      <div style={{
        padding: '16px 28px 14px',
        borderBottom: '1px solid var(--border)',
        flexShrink: 0,
        display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap',
      }}>
        <svg width="18" height="18" viewBox="0 0 20 20" style={{ flexShrink: 0 }}>
          <polygon points="10,1 19,17 1,17" fill="none" stroke="var(--accent-orange)" strokeWidth="1.2" />
          <polygon points="10,17 4,7 16,7" fill="none" stroke="var(--accent-orange)" strokeWidth="0.8" opacity={0.5} />
        </svg>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{
            fontSize: 10, letterSpacing: '0.28em', textTransform: 'uppercase',
            color: 'var(--text-primary)', fontWeight: 500,
          }}>{t('header.title')}</div>
          <div style={{
            marginTop: 3, fontSize: 9, letterSpacing: '0.08em',
            color: 'var(--text-muted)', display: 'flex', gap: 14, flexWrap: 'wrap',
          }}>
            <span>{t('meta.target')}: <span style={{ color: 'var(--accent-orange)' }}>{target || summary?.target_value || '—'}</span></span>
            <span>{t('meta.generated')}: <span style={{ color: 'var(--text-secondary)' }}>{generatedAt}</span></span>
            <span>{t('meta.profile')}: <span style={{ color: 'var(--accent-teal)' }}>{profile.toUpperCase()}</span></span>
          </div>
        </div>

        {/* report type toggle */}
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexShrink: 0 }}>
          {(['technical', 'executive'] as const).map(type => (
            <button key={type} type="button" onClick={() => setReportType(type)} style={{
              padding: '5px 13px', borderRadius: 6,
              background: reportType === type ? 'rgba(0,200,204,0.1)' : 'none',
              border: `1px solid ${reportType === type ? 'var(--accent-teal)' : 'var(--border)'}`,
              cursor: 'pointer', fontFamily: 'inherit',
              fontSize: 8, letterSpacing: '0.14em', textTransform: 'uppercase',
              color: reportType === type ? 'var(--accent-teal)' : 'var(--text-muted)',
            }}>{t(`types.${type}`)}</button>
          ))}
        </div>
      </div>

      {/* ── CORPO SCROLLÁVEL ── */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '20px 28px', display: 'flex', flexDirection: 'column', gap: 16 }}>

        {/* ── BARRA DE PROGRESSO + SEVERITY CARDS ── */}
        <div style={{
          background: 'var(--app-bg-surface, var(--bg-surface))', border: '1px solid var(--border)',
          borderRadius: 10, padding: '16px 20px',
        }}>
          {/* header da barra */}
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10,
          }}>
            <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-primary)' }}>
              {t('summary.counts', {
                findings: totalFindings,
                assets: assets.length || summary?.assets_found || 0,
              })}
            </span>
            <div style={{ display: 'flex', gap: 14, fontSize: 9, color: 'var(--text-muted)', letterSpacing: '0.1em' }}>
              <span style={{ color: riskColor }}>● {riskLabel}</span>
              {summary?.duration_secs ? <span>⏱ {formatDuration(summary.duration_secs)}</span> : null}
            </div>
          </div>

          {/* barra segmentada por severidade */}
          <div style={{ display: 'flex', gap: 2, height: 10, borderRadius: 4, overflow: 'hidden', marginBottom: 10 }}>
            {totalFindings === 0 ? (
              <div style={{ flex: 1, background: 'var(--app-bg-muted, var(--bg-muted))', borderRadius: 4 }} />
            ) : (
              severityFindings.map(sf => sf.count > 0 && (
                <div
                  key={sf.sev}
                  title={`${t(`severity.${sf.sev.toLowerCase()}`)}: ${sf.count}`}
                  style={{
                    flex: sf.count,
                    background: sf.color,
                    opacity: 0.85,
                    borderRadius: 2,
                    transition: 'flex 0.4s',
                  }}
                />
              ))
            )}
          </div>

          {/* severity cards estilo Pentest Matrix */}
          <div style={{ display: 'flex', gap: 8 }}>
            {severityFindings.map(sf => (
              <div key={sf.sev} style={{
                flex: 1, padding: '10px 14px', borderRadius: 8,
                background: sf.count > 0 ? `color-mix(in srgb, ${sf.color} 8%, transparent)` : 'var(--app-bg-elevated, var(--bg-elevated))',
                border: `1px solid ${sf.count > 0 ? `color-mix(in srgb, ${sf.color} 30%, transparent)` : 'var(--border)'}`,
                transition: 'all 0.3s',
              }}>
                <div style={{
                  display: 'flex', alignItems: 'center', gap: 5, marginBottom: 4,
                  fontSize: 8, letterSpacing: '0.16em', textTransform: 'uppercase',
                  color: sf.count > 0 ? sf.color : 'var(--text-muted)',
                }}>
                  <span style={{
                    width: 6, height: 6, borderRadius: '50%',
                    background: sf.count > 0 ? sf.color : 'var(--text-muted)',
                    display: 'inline-block', opacity: sf.count > 0 ? 1 : 0.35,
                    flexShrink: 0,
                  }} />
                  {t(`severity.${sf.sev.toLowerCase()}`)}
                </div>
                <div style={{
                  fontSize: 24, fontWeight: 700, lineHeight: 1,
                  color: sf.count > 0 ? sf.color : 'var(--text-muted)',
                  letterSpacing: '-0.02em',
                  opacity: sf.count > 0 ? 1 : 0.3,
                }}>{sf.count}</div>
              </div>
            ))}
          </div>
        </div>

        {/* ── LAYOUT 60/40: risk gauge + findings by severity | top findings ── */}
        <div style={{ display: 'flex', gap: 12 }}>

          {/* ESQUERDA — risk score + severity bars */}
          <div style={{
            flex: '0 0 300px', background: 'var(--app-bg-surface, var(--bg-surface))',
            border: '1px solid var(--border)', borderRadius: 10, padding: '20px',
            display: 'flex', flexDirection: 'column', gap: 16,
          }}>
            <div style={{
              fontSize: 8, letterSpacing: '0.25em',
              color: 'var(--text-muted)', textTransform: 'uppercase',
            }}>{t('stats.riskScore')}</div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
              <div style={{ position: 'relative', flexShrink: 0 }}>
                <ArcGauge
                  value={(riskScore / 10) * 100}
                  size={130}
                  openAngle={80}
                  color={riskColor}
                  tickCount={36}
                  showTicks
                  showValue={false}
                />
                <div style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 4,
                  textAlign: 'center',
                  pointerEvents: 'none',
                }}>
                  <span style={{
                    minWidth: 64,
                    fontSize: 28,
                    fontWeight: 300,
                    color: riskColor,
                    lineHeight: 0.95,
                    fontVariantNumeric: 'tabular-nums',
                  }}>
                    {riskScore.toFixed(1)}
                  </span>
                  <span style={{ fontSize: 7, letterSpacing: '0.15em', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                    {riskLabel}
                  </span>
                </div>
              </div>

              {/* mini stats */}
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
                {stats.map(s => (
                  <div key={s.label} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <span style={{ fontSize: 20, fontWeight: 300, color: s.color, lineHeight: 1 }}>{s.val}</span>
                    <span style={{ fontSize: 7, letterSpacing: '0.18em', color: 'var(--text-muted)', textTransform: 'uppercase' }}>{s.label}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* findings by severity bars */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{
                fontSize: 8, letterSpacing: '0.22em',
                color: 'var(--text-muted)', textTransform: 'uppercase',
              }}>{t('sections.findingsBySeverity')}</div>
              {severityFindings.map(sf => (
                <div key={sf.sev} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{
                    width: 58, fontSize: 8, letterSpacing: '0.1em',
                    color: sf.color, textTransform: 'uppercase', flexShrink: 0,
                  }}>{t(`severity.${sf.sev.toLowerCase()}`)}</span>
                  <div style={{
                    flex: 1, height: 4,
                    background: 'var(--app-bg-muted, var(--bg-muted))', borderRadius: 2, overflow: 'hidden',
                  }}>
                    <div style={{
                      height: '100%', borderRadius: 2,
                      width: `${totalFindings ? (sf.count / totalFindings) * 100 : 0}%`,
                      background: sf.color,
                      boxShadow: sf.count > 0 ? `0 0 5px ${sf.color}` : 'none',
                      transition: 'width 0.5s ease-out',
                    }} />
                  </div>
                  <span style={{
                    width: 18, fontSize: 10, color: sf.count > 0 ? sf.color : 'var(--text-muted)',
                    textAlign: 'right', fontWeight: 500, flexShrink: 0,
                  }}>{sf.count}</span>
                </div>
              ))}
            </div>
          </div>

          {/* DIREITA — top findings */}
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 0 }}>
            <div style={{
              fontSize: 8, letterSpacing: '0.25em', textTransform: 'uppercase',
              color: 'var(--text-muted)', marginBottom: 8,
            }}>{t('sections.topFindings')}</div>

            <div style={{
              background: 'var(--app-bg-surface, var(--bg-surface))', border: '1px solid var(--border)',
              borderRadius: 10, overflow: 'hidden',
            }}>
              {topFindings.length === 0 ? (
                <div style={{
                  padding: '28px 20px', color: 'var(--text-muted)',
                  fontSize: 10, lineHeight: 1.7, textAlign: 'center',
                }}>
                  {t('empty.noFindings')}
                </div>
              ) : (
                topFindings.map((row, i) => {
                  const f = row.finding
                  const sev = f.severity.toUpperCase()
                  const color = SEVERITY_COLORS[sev] ?? 'var(--info)'
                  return (
                    <div key={topFindingKey(f)} style={{
                      display: 'flex', alignItems: 'center', gap: 12,
                      padding: '11px 16px',
                      borderBottom: i < topFindings.length - 1 ? '1px solid var(--border)' : 'none',
                      transition: 'background 0.15s',
                    }}>
                      <span style={{
                        padding: '2px 8px', borderRadius: 4,
                        border: `1px solid ${color}`,
                        fontSize: 7, color, textTransform: 'uppercase',
                        flexShrink: 0, letterSpacing: '0.1em',
                        background: `color-mix(in srgb, ${color} 8%, transparent)`,
                      }}>{t(`severity.${sev.toLowerCase()}`)}</span>
                      <span style={{
                        fontSize: 11, fontWeight: 600, color,
                        minWidth: 26, textAlign: 'right', flexShrink: 0,
                      }}>{f.risk_score.toFixed(1)}</span>
                      <span style={{
                        flex: 1, fontSize: 10, color: 'var(--text-primary)',
                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                      }}>{f.title}</span>
                      {row.count > 1 && (
                        <span
                          title={t('summary.duplicateEvidence', { count: row.count })}
                          style={{
                            fontSize: 8,
                            color: 'var(--text-muted)',
                            border: '1px solid var(--border)',
                            borderRadius: 999,
                            padding: '2px 6px',
                            flexShrink: 0,
                          }}
                        >×{row.count}</span>
                      )}
                      <span style={{
                        fontSize: 9, color: 'var(--accent-teal)',
                        flexShrink: 0, maxWidth: 180,
                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                      }}>{f.asset_value}</span>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        </div>

        <RiskCoverageNotice
          profile={profile}
          assets={assets}
          findings={findings}
          riskScore={riskScore}
        />

        <ReconInventoryPanel
          target={target || summary?.target_value || ''}
          assets={assets}
          findings={findings}
        />

        {/* ── EXPORT ── */}
        <div style={{
          background: 'var(--app-bg-surface, var(--bg-surface))', border: '1px solid var(--border)',
          borderRadius: 10, padding: '16px 20px',
          display: 'flex', flexDirection: 'column', gap: 12,
        }}>
          <div style={{
            fontSize: 8, letterSpacing: '0.22em', textTransform: 'uppercase',
            color: 'var(--text-muted)',
          }}>{t('sections.exportReport')}</div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              disabled={generating !== null}
              onClick={() => handleGenerate('html')}
              style={{
                padding: '9px 20px', borderRadius: 6,
                background: generating === 'html' ? 'rgba(230,92,0,0.7)' : 'var(--accent-orange)',
                border: 'none', cursor: generating !== null ? 'not-allowed' : 'pointer',
                fontFamily: 'inherit', fontSize: 9, letterSpacing: '0.18em',
                color: '#fff', textTransform: 'uppercase', fontWeight: 600,
                opacity: generating && generating !== 'html' ? 0.6 : 1,
              }}
            >{generating === 'html' ? '…' : t('actions.exportHtml')}</button>

            {([
              { fmt: 'pdf'      as ExportFormat, label: t('formats.pdf') },
              { fmt: 'csv'      as ExportFormat, label: t('formats.csv') },
              { fmt: 'json'     as ExportFormat, label: t('formats.json') },
              { fmt: 'markdown' as ExportFormat, label: t('formats.md') },
              { fmt: 'sarif'    as ExportFormat, label: t('formats.sarif') },
              { fmt: 'zip'      as ExportFormat, label: t('formats.evidenceZip'), disabled: findings.length === 0 },
            ]).map(b => (
              <button
                key={b.fmt}
                type="button"
                disabled={generating !== null || !!b.disabled}
                onClick={() => handleGenerate(b.fmt)}
                style={{
                  padding: '9px 16px', borderRadius: 6,
                  background: 'none', border: '1px solid var(--border-active)',
                  cursor: generating !== null || b.disabled ? 'not-allowed' : 'pointer',
                  fontFamily: 'inherit', fontSize: 9, letterSpacing: '0.15em',
                  color: b.disabled ? 'var(--text-muted)' : 'var(--text-secondary)',
                  textTransform: 'uppercase',
                  opacity: (generating && generating !== b.fmt) || b.disabled ? 0.5 : 1,
                }}
              >{generating === b.fmt ? '…' : b.label}</button>
            ))}
          </div>

          {reportError && (
            <div style={{
              padding: '7px 10px', borderRadius: 6,
              background: 'rgba(255,59,48,0.07)', border: '1px solid rgba(255,59,48,0.22)',
              color: 'var(--critical)', fontSize: 8, letterSpacing: '0.05em', wordBreak: 'break-word',
            }}>⚑ {reportError}</div>
          )}

          {reportNotice && (
            <div style={{
              padding: '7px 10px', borderRadius: 6,
              background: 'rgba(0,200,204,0.06)', border: '1px solid rgba(0,200,204,0.2)',
              color: 'var(--accent-teal)', fontSize: 8, letterSpacing: '0.05em', wordBreak: 'break-word',
            }}>{reportNotice}</div>
          )}
        </div>

        {/* ── REPORT SNAPSHOTS ── */}
        {history.length > 0 && (
          <div>
            <div style={{
              fontSize: 8, letterSpacing: '0.22em', textTransform: 'uppercase',
              color: 'var(--text-muted)', marginBottom: 8,
            }}>{t('sections.reportSnapshots')}</div>
            <div style={{
              background: 'var(--app-bg-surface, var(--bg-surface))', border: '1px solid var(--border)',
              borderRadius: 10, overflow: 'hidden',
            }}>
              {history.map((h, idx) => (
                <div key={h.id} style={{
                  display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
                  padding: '9px 14px',
                  borderBottom: idx < history.length - 1 ? '1px solid var(--border)' : 'none',
                }}>
                  <span style={{
                    padding: '2px 7px', borderRadius: 4,
                    background: 'rgba(0,200,204,0.08)', border: '1px solid rgba(0,200,204,0.2)',
                    fontSize: 7, color: 'var(--accent-teal)', textTransform: 'uppercase', letterSpacing: '0.1em',
                  }}>{h.format}</span>
                  <span style={{ fontSize: 8, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>{h.report_type}</span>
                  <span title={h.file_path} style={{
                    flex: '1 1 180px', minWidth: 120,
                    color: 'var(--text-secondary)', fontSize: 8,
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  }}>{h.file_path.split('/').pop()}</span>
                  <span style={{ fontSize: 8, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                    {formatFileSize(h.size_bytes)}
                  </span>
                  <span style={{ fontSize: 8, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                    {formatDateTime(h.created_at)}
                  </span>
                  <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                    {(['open', 'download', 'reveal'] as const).map((action) => {
                      const busy = snapshotAction === `${h.id}:${action}`
                      return (
                        <button
                          key={action}
                          type="button"
                          disabled={snapshotAction !== null}
                          onClick={() => handleSnapshotAction(action, h)}
                          style={{
                            padding: '4px 8px', borderRadius: 4,
                            background: action === 'open' ? 'rgba(0,200,204,0.08)' : 'transparent',
                            border: `1px solid ${action === 'open' ? 'rgba(0,200,204,0.28)' : 'var(--border)'}`,
                            color: action === 'open' ? 'var(--accent-teal)' : 'var(--text-secondary)',
                            cursor: snapshotAction === null ? 'pointer' : 'not-allowed',
                            fontFamily: 'inherit', fontSize: 7, letterSpacing: '0.12em', textTransform: 'uppercase',
                            opacity: snapshotAction && !busy ? 0.45 : 1,
                          }}
                        >{busy ? '…' : t(`actions.${action}`)}</button>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

      </div>
    </div>
  )
}
