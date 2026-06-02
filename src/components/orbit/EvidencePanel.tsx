import React, { useEffect, useState, useCallback } from 'react'
import { formatTauriError, orbit, type Evidence } from '../../lib/tauri'

const TYPE_ICONS: Record<string, string> = {
  'request_response': '⇄',
  'screenshot':       '⬡',
  'raw_output':       '≡',
}

const TYPE_LABELS: Record<string, string> = {
  'request_response': 'REQUEST/RESPONSE',
  'screenshot':       'SCREENSHOT',
  'raw_output':       'RAW OUTPUT',
}

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

function formatError(err: unknown) {
  return formatTauriError(err)
}

interface Props {
  findingId: string
  evidenceCount: number
}

export function EvidencePanel({ findingId, evidenceCount }: Props) {
  const [evidences, setEvidences] = useState<Evidence[]>([])
  const [loading, setLoading] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (evidenceCount === 0) {
      setEvidences([])
      setError(null)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const data = await orbit.getFindingEvidence(findingId)
      setEvidences(data)
    } catch (err) {
      setEvidences([])
      setError(`Failed to load evidence: ${formatError(err)}`)
    } finally {
      setLoading(false)
    }
  }, [findingId, evidenceCount])

  useEffect(() => { void load() }, [load])

  const handleExport = async () => {
    setExporting(true)
    setError(null)
    try {
      await orbit.exportEvidence(findingId)
    } catch (err) {
      setError(`Failed to export evidence: ${formatError(err)}`)
    } finally {
      setExporting(false)
    }
  }

  const handleCopyHash = async (hash: string) => {
    setError(null)
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable')
      await navigator.clipboard.writeText(hash)
    } catch (err) {
      setError(`Failed to copy hash: ${formatError(err)}`)
    }
  }

  if (evidenceCount === 0) return null

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
        <div style={{
          fontSize: 7, letterSpacing: '0.12em', color: 'var(--text-muted)',
          textTransform: 'uppercase',
        }}>EVIDENCE STORE ({evidenceCount})</div>
        {evidences.length > 0 && (
          <button
            type="button"
            disabled={exporting}
            onClick={handleExport}
            style={{
              marginLeft: 'auto', padding: '2px 8px', borderRadius: 4,
              border: '1px solid var(--border)', background: 'transparent',
              cursor: exporting ? 'default' : 'pointer', fontFamily: 'inherit',
              fontSize: 7, color: 'var(--text-muted)', letterSpacing: '0.08em',
              textTransform: 'uppercase',
            }}
          >{exporting ? '…' : '↓ EXPORT ZIP'}</button>
        )}
      </div>

      {loading && (
        <div style={{ fontSize: 8, color: 'var(--text-muted)', padding: '4px 0' }}>Loading…</div>
      )}

      {error && (
        <div style={{
          marginBottom: 6,
          padding: '5px 8px',
          borderRadius: 4,
          border: '1px solid rgba(255,59,48,0.22)',
          background: 'rgba(255,59,48,0.07)',
          color: 'var(--critical)',
          fontSize: 8,
          letterSpacing: '0.04em',
          wordBreak: 'break-word',
        }}>⚑ {error}</div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {evidences.map(ev => {
          const isOpen = expanded === ev.id
          return (
            <div key={ev.id} style={{
              borderRadius: 4, border: '1px solid var(--border)',
              background: 'var(--app-bg-elevated, var(--bg-elevated))', overflow: 'hidden',
            }}>
              {/* header da evidência */}
              <button
                type="button"
                onClick={() => setExpanded(isOpen ? null : ev.id)}
                style={{
                  width: '100%', padding: '6px 10px',
                  display: 'flex', alignItems: 'center', gap: 8,
                  background: 'transparent', border: 'none',
                  cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left',
                }}
              >
                <span style={{ fontSize: 10, color: 'var(--accent-teal)', flexShrink: 0 }}>
                  {TYPE_ICONS[ev.type] ?? '●'}
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{
                    fontSize: 8, color: 'var(--text-secondary)',
                    letterSpacing: '0.08em', textTransform: 'uppercase',
                  }}>{TYPE_LABELS[ev.type] ?? ev.type}</div>
                  <div style={{
                    fontSize: 7, color: 'var(--text-muted)', fontFamily: 'var(--app-mono-font-family)',
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  }}>SHA256: {ev.hash_sha256.substring(0, 16)}… · {formatBytes(ev.size_bytes)}</div>
                </div>
                <span style={{ fontSize: 9, color: 'var(--text-muted)' }}>{isOpen ? '▲' : '▼'}</span>
              </button>

              {/* preview expandido */}
              {isOpen && ev.preview && (
                <pre style={{
                  margin: 0, padding: '8px 10px',
                  borderTop: '1px solid var(--border)',
                  background: 'var(--app-bg-base, var(--bg-base))',
                  fontSize: 8, color: 'var(--text-secondary)',
                  fontFamily: 'var(--app-mono-font-family)', lineHeight: 1.5,
                  whiteSpace: 'pre-wrap', wordBreak: 'break-all',
                  maxHeight: 200, overflowY: 'auto',
                }}>{ev.preview}</pre>
              )}

              {/* hash completo */}
              {isOpen && (
                <div style={{
                  padding: '4px 10px', borderTop: '1px solid var(--border)',
                  fontSize: 7, color: 'var(--text-muted)', fontFamily: 'var(--app-mono-font-family)',
                  display: 'flex', alignItems: 'center', gap: 6,
                }}>
                  <span style={{ color: 'var(--text-muted)' }}>SHA256:</span>
                  <span style={{ color: 'var(--text-secondary)', wordBreak: 'break-all' }}>{ev.hash_sha256}</span>
                  <button
                    type="button"
                    onClick={() => handleCopyHash(ev.hash_sha256)}
                    style={{
                      marginLeft: 'auto', padding: '1px 6px', borderRadius: 3,
                      border: '1px solid var(--border)', background: 'transparent',
                      cursor: 'pointer', fontFamily: 'inherit',
                      fontSize: 6, color: 'var(--text-muted)', flexShrink: 0,
                    }}
                  >COPY</button>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
