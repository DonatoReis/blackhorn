import React, { useCallback, useRef, useState } from 'react'
import { formatTauriError, orbit } from '../../lib/tauri'
import { EvidencePanel } from './EvidencePanel'
import {
  SEV_COLORS,
  STATUS_COLORS,
  STATUS_OPTIONS,
  evidenceIntegrityScore,
  findingFingerprint,
  integrityColor,
  type FindingsT,
  type Status,
  type UiFinding,
} from '../../screens/findingsModel'

type Finding = UiFinding

function formatError(err: unknown) {
  return formatTauriError(err)
}

async function copyMarkdown(f: Finding, i18nT: FindingsT) {
  const md = [
    `## [${f.severity}] ${f.title}`,
    ``,
    `**Asset:** \`${f.asset}\`  `,
    `**${i18nT('detail.module')}:** \`${f.module}\`  `,
    `**${i18nT('detail.riskScore')}:** ${f.riskScore.toFixed(1)}  `,
    `**${i18nT('detail.confidence')}:** ${f.confidence.toUpperCase()}  `,
    `**${i18nT('detail.evidence')}:** ${f.evidenceCount} item(s)  `,
    `**${i18nT('detail.fingerprint')}:** \`${findingFingerprint(f)}\`  `,
    `**${i18nT('detail.status')}:** ${i18nT(`status.${f.status}`)}`,
    ``,
    ...(f.riskExplanation ? [`### Risk decision`, f.riskExplanation, ``] : []),
    `### ${i18nT('detail.description')}`,
    f.description,
    ...(f.remediation ? [``, `### ${i18nT('detail.remediation')}`, f.remediation] : []),
    ...(f.cveIds.length > 0 ? [``, `**CVEs:** ${f.cveIds.join(', ')}`] : []),
  ].join('\n')
  if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable')
  await navigator.clipboard.writeText(md)
}

export function FindingDetailPanel({
  finding, statusMap, onStatusChange, onClose, i18nT,
}: {
  finding: Finding; statusMap: Record<string, Status>
  onStatusChange: (id: string, s: Status, reason?: string) => void
  onClose: () => void
  i18nT: FindingsT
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
        .catch(err => setSaveError(i18nT('errors.saveNotes', { error: formatError(err) })))
    }, 800)
  }, [finding.id, i18nT])

  const addTag = useCallback(() => {
    const t = tagInput.trim()
    if (!t || localTags.includes(t)) { setTagInput(''); return }
    const previous = localTags
    const next = [...localTags, t]
    setLocalTags(next); setTagInput('')
    setSaveError(null)
    orbit.updateFindingTags(finding.id, next).catch(err => {
      setLocalTags(previous)
      setSaveError(i18nT('errors.saveTags', { error: formatError(err) }))
    })
  }, [tagInput, localTags, finding.id, i18nT])

  const removeTag = useCallback((t: string) => {
    const previous = localTags
    const next = localTags.filter(x => x !== t)
    setLocalTags(next)
    setSaveError(null)
    orbit.updateFindingTags(finding.id, next).catch(err => {
      setLocalTags(previous)
      setSaveError(i18nT('errors.saveTags', { error: formatError(err) }))
    })
  }, [localTags, finding.id, i18nT])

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
      await copyMarkdown(finding, i18nT)
      setCopied(true)
      if (copiedTimer.current) clearTimeout(copiedTimer.current)
      copiedTimer.current = setTimeout(() => setCopied(false), 1500)
    } catch (err) {
      setCopied(false)
      setSaveError(i18nT('errors.copyMarkdown', { error: formatError(err) }))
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
          <button type="button" onClick={handleCopy} title={i18nT('detail.copyMarkdownTitle')} style={{
            padding: '4px 8px', borderRadius: 4, border: '1px solid var(--border)',
            background: 'transparent', cursor: 'pointer', fontFamily: 'inherit',
            fontSize: 7, letterSpacing: '0.1em', textTransform: 'uppercase',
            color: copied ? 'var(--accent-teal)' : 'var(--text-muted)',
          }}>{copied ? i18nT('detail.copied') : i18nT('detail.copyMd')}</button>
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
            [i18nT('detail.module'), finding.module.replace(/^(web|recon|scan|secret)\./, '')],
            [i18nT('detail.confidence'), finding.confidence.toUpperCase()],
            [i18nT('detail.riskScore'), finding.riskScore.toFixed(1)],
            [i18nT('detail.evidence'), String(finding.evidenceCount)],
          ].map(([k, v]) => (
            <div key={k} style={{ background: 'var(--app-bg-elevated, var(--bg-elevated))', borderRadius: 4, padding: '7px 9px' }}>
              <div style={{ fontSize: 7, letterSpacing: '0.14em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 2 }}>{k}</div>
              <div style={{ fontSize: 11, color: 'var(--text-primary)' }}>{v}</div>
            </div>
          ))}
        </div>

        <div>
          <div style={{ fontSize: 7, letterSpacing: '0.14em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 5 }}>
            {i18nT('detail.evidenceIntegrity')}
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
            <span style={{ fontSize: 7, color: 'var(--text-muted)', letterSpacing: '0.12em', textTransform: 'uppercase' }}>{i18nT('detail.integrity')}</span>
            <span style={{ fontSize: 9, color: integrityColor(integrityScore), fontVariantNumeric: 'tabular-nums' }}>{integrityScore}%</span>
            <span style={{ fontSize: 7, color: 'var(--text-muted)', letterSpacing: '0.12em', textTransform: 'uppercase' }}>{i18nT('detail.fingerprint')}</span>
            <span style={{ fontSize: 8, color: 'var(--text-secondary)', letterSpacing: '0.08em' }}>{fingerprint}</span>
            <div style={{ gridColumn: '1 / -1', fontSize: 8, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              {i18nT('detail.integrityDesc')}
            </div>
          </div>
        </div>

        {finding.riskExplanation && (
          <div style={{
            border: '1px solid rgba(245,166,35,0.18)',
            background: 'rgba(245,166,35,0.035)',
            borderRadius: 5,
            padding: '9px 11px',
          }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
              <div style={{ fontSize: 7, letterSpacing: '0.14em', color: 'var(--medium)', textTransform: 'uppercase' }}>
                Risk decision
              </div>
              {finding.riskBand && (
                <span style={{
                  padding: '2px 6px',
                  borderRadius: 100,
                  border: '1px solid rgba(245,166,35,0.24)',
                  color: 'var(--medium)',
                  fontSize: 7,
                  letterSpacing: '0.1em',
                  textTransform: 'uppercase',
                }}>
                  {finding.riskBand}
                </span>
              )}
            </div>
            <div style={{ fontSize: 9, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              {finding.riskExplanation}
            </div>
            {finding.riskFactors.length > 0 && (
              <div style={{ marginTop: 8, display: 'grid', gap: 5 }}>
                {finding.riskFactors.map((factor) => (
                  <div key={`${factor.name}:${factor.value}:${factor.impact}`} style={{
                    display: 'grid',
                    gridTemplateColumns: 'minmax(80px, 0.7fr) auto',
                    gap: '2px 8px',
                    alignItems: 'baseline',
                  }}>
                    <span style={{ fontSize: 7, color: 'var(--text-muted)', letterSpacing: '0.12em', textTransform: 'uppercase' }}>
                      {factor.name || 'factor'}
                    </span>
                    <span style={{ fontSize: 8, color: 'var(--text-secondary)', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                      {factor.value.toFixed(2)} {factor.impact}
                    </span>
                    {factor.explanation && (
                      <span style={{ gridColumn: '1 / -1', fontSize: 8, color: 'var(--text-muted)', lineHeight: 1.45 }}>
                        {factor.explanation}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* status */}
        <div>
          <div style={{ fontSize: 7, letterSpacing: '0.14em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 5 }}>{i18nT('detail.status')}</div>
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
                }}>{i18nT(`status.${s}`)}</button>
            ))}
          </div>
          {pendingStatus && (
            <div style={{ marginTop: 7 }}>
              <input autoFocus type="text"
                placeholder={i18nT('detail.reasonPlaceholder', { status: i18nT(`status.${pendingStatus}`) })}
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
                }}>{i18nT('detail.confirm')}</button>
                <button type="button" onClick={() => setPendingStatus(null)} style={{
                  padding: '5px 10px', borderRadius: 4, border: '1px solid var(--border)',
                  background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer',
                  fontFamily: 'inherit', fontSize: 7,
                }}>{i18nT('detail.cancel')}</button>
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
          <div style={{ fontSize: 7, letterSpacing: '0.14em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 5 }}>{i18nT('detail.description')}</div>
          <p style={{ fontSize: 10, color: 'var(--text-secondary)', lineHeight: 1.7, margin: 0 }}>{finding.description}</p>
        </div>

        {/* remediation */}
        {finding.remediation && (
          <div style={{ background: 'var(--app-bg-elevated, var(--bg-elevated))', border: '1px solid var(--border)', borderRadius: 4, padding: '9px 11px' }}>
            <div style={{ fontSize: 7, letterSpacing: '0.14em', color: 'var(--accent-teal)', textTransform: 'uppercase', marginBottom: 5 }}>{i18nT('detail.remediation')}</div>
            <p style={{ fontSize: 10, color: 'var(--text-secondary)', lineHeight: 1.6, margin: 0 }}>{finding.remediation}</p>
          </div>
        )}

        {/* CVEs */}
        {finding.cveIds.length > 0 && (
          <div>
            <div style={{ fontSize: 7, letterSpacing: '0.14em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 5 }}>{i18nT('detail.cves')}</div>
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
          <div style={{ fontSize: 7, letterSpacing: '0.14em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 5 }}>{i18nT('detail.analystNotes')}</div>
          <textarea value={notes} onChange={e => handleNotesChange(e.target.value)}
            placeholder={i18nT('detail.addNotesPlaceholder')}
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
          <div style={{ fontSize: 7, letterSpacing: '0.14em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 5 }}>{i18nT('detail.tags')}</div>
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
              placeholder={i18nT('detail.addTagPlaceholder')}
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
