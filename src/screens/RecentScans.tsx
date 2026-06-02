import React, { useMemo, useState } from 'react'
import type { RecentScan } from '../store/recentScans'

interface RecentScansProps {
  scans: RecentScan[]
  onUse: (scan: RecentScan) => void
  onClear: () => void
}

function statusColor(status: RecentScan['status']) {
  if (status === 'completed') return 'var(--accent-teal)'
  if (status === 'running' || status === 'planned') return 'var(--accent-orange)'
  if (status === 'failed' || status === 'cancelled') return 'var(--critical)'
  return 'var(--text-muted)'
}

function fmtDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'UNKNOWN'
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

export function RecentScans({ scans, onUse, onClear }: RecentScansProps) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<RecentScan['status'] | 'all'>('all')

  const statuses = useMemo(() => (
    Array.from(new Set(scans.map(scan => scan.status))).sort()
  ), [scans])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return scans.filter(scan => {
      if (status !== 'all' && scan.status !== status) return false
      if (needle && !`${scan.target} ${scan.profile} ${scan.status}`.toLowerCase().includes(needle)) return false
      return true
    })
  }, [query, scans, status])

  return (
    <div style={{
      flex: 1,
      overflow: 'hidden',
      background: 'var(--app-bg-base, var(--bg-base))',
      display: 'flex',
      flexDirection: 'column',
    }}>
      <header style={{
        minHeight: 72,
        padding: '18px clamp(20px, 3vw, 34px)',
        borderBottom: '1px solid var(--border)',
        display: 'flex',
        alignItems: 'center',
        gap: 16,
        flexWrap: 'wrap',
        flexShrink: 0,
      }}>
        <div style={{ minWidth: 220, flex: '1 1 260px' }}>
          <div style={{
            fontSize: 12,
            color: 'var(--text-primary)',
            letterSpacing: '0.18em',
            textTransform: 'uppercase',
          }}>
            Recent scans
          </div>
          <div style={{
            marginTop: 4,
            fontSize: 8,
            color: 'var(--text-muted)',
            letterSpacing: '0.12em',
            textTransform: 'uppercase',
          }}>
            {filtered.length}/{scans.length} targets
          </div>
        </div>

        <input
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          placeholder="SEARCH TARGET"
          spellCheck={false}
          style={{
            height: 34,
            flex: '1 1 220px',
            borderRadius: 6,
            border: '1px solid var(--border)',
            background: 'var(--app-bg-surface, var(--bg-surface))',
            color: 'var(--text-primary)',
            fontFamily: 'inherit',
            fontSize: 9,
            letterSpacing: '0.1em',
            padding: '0 11px',
            outline: 'none',
          }}
        />

        <select
          value={status}
          onChange={(event) => setStatus(event.currentTarget.value as RecentScan['status'] | 'all')}
          title="Filter recent scans by status"
          style={{
            height: 34,
            borderRadius: 6,
            border: '1px solid var(--border)',
            background: 'var(--app-bg-surface, var(--bg-surface))',
            color: 'var(--text-secondary)',
            fontFamily: 'inherit',
            fontSize: 9,
            letterSpacing: '0.08em',
            padding: '0 9px',
          }}
        >
          <option value="all">ALL STATUS</option>
          {statuses.map(item => (
            <option key={item} value={item}>{item.toUpperCase()}</option>
          ))}
        </select>

        <button
          type="button"
          disabled={scans.length === 0}
          onClick={onClear}
          title="Clear local recent scan history"
          style={{
            height: 34,
            borderRadius: 6,
            border: '1px solid rgba(255,59,48,0.32)',
            background: 'transparent',
            color: scans.length ? 'var(--critical)' : 'var(--text-muted)',
            cursor: scans.length ? 'pointer' : 'not-allowed',
            fontFamily: 'inherit',
            fontSize: 8,
            letterSpacing: '0.12em',
            textTransform: 'uppercase',
            padding: '0 12px',
          }}
        >
          Clear
        </button>
      </header>

      <div style={{ flex: 1, overflowY: 'auto', padding: '22px clamp(20px, 3vw, 34px)' }}>
        {filtered.length === 0 ? (
          <div style={{
            minHeight: 260,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            border: '1px solid var(--border)',
            borderRadius: 8,
            background: 'var(--app-bg-surface, var(--bg-surface))',
            color: 'var(--text-muted)',
            fontSize: 9,
            letterSpacing: '0.14em',
            textTransform: 'uppercase',
          }}>
            No recent scans
          </div>
        ) : (
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))',
            gap: 10,
          }}>
            {filtered.map(scan => (
              <button
                key={`${scan.scanId}:${scan.target}`}
                type="button"
                title={`Use ${scan.target}`}
                onClick={() => onUse(scan)}
                style={{
                  minHeight: 124,
                  borderRadius: 8,
                  border: '1px solid var(--border)',
                  background: 'var(--app-bg-surface, var(--bg-surface))',
                  color: 'var(--text-primary)',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  padding: 14,
                  textAlign: 'left',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                  <span style={{
                    minWidth: 0,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    fontSize: 11,
                    color: 'var(--text-primary)',
                  }}>
                    {scan.target}
                  </span>
                  <span style={{
                    flexShrink: 0,
                    color: statusColor(scan.status),
                    fontSize: 7.5,
                    letterSpacing: '0.1em',
                    textTransform: 'uppercase',
                  }}>
                    {scan.status}
                  </span>
                </div>

                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                  gap: 8,
                }}>
                  {[
                    ['PROFILE', scan.profile],
                    ['ASSETS', scan.assetsFound],
                    ['FINDINGS', scan.findingsCount],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <div style={{ color: 'var(--text-muted)', fontSize: 6.5, letterSpacing: '0.14em' }}>{label}</div>
                      <div style={{ marginTop: 3, color: 'var(--text-secondary)', fontSize: 9 }}>{value}</div>
                    </div>
                  ))}
                </div>

                <div style={{
                  marginTop: 'auto',
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 8,
                  color: 'var(--text-muted)',
                  fontSize: 7.5,
                  letterSpacing: '0.08em',
                }}>
                  <span>{fmtDate(scan.updatedAt)}</span>
                  <span>{scan.scanId.slice(0, 8)}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
