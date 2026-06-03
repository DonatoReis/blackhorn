import React, { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { RecentScan } from '../store/recentScans'

interface RecentScansProps {
  scans: RecentScan[]
  onUse: (scan: RecentScan) => void
  onClear: () => void
}

const RECENT_SCAN_PAGE_SIZE = 24

function statusColor(status: RecentScan['status']) {
  if (status === 'completed') return 'var(--accent-teal)'
  if (status === 'running' || status === 'planned') return 'var(--accent-orange)'
  if (status === 'failed' || status === 'cancelled') return 'var(--critical)'
  return 'var(--text-muted)'
}

function fmtDate(value: string, locale?: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString(locale || undefined, {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

export function RecentScans({ scans, onUse, onClear }: RecentScansProps) {
  const { t, i18n } = useTranslation('scan')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<RecentScan['status'] | 'all'>('all')
  const [page, setPage] = useState(0)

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

  const pageCount = Math.max(1, Math.ceil(filtered.length / RECENT_SCAN_PAGE_SIZE))
  const pageIndex = Math.min(page, pageCount - 1)
  const pageStart = pageIndex * RECENT_SCAN_PAGE_SIZE
  const visibleScans = filtered.slice(pageStart, pageStart + RECENT_SCAN_PAGE_SIZE)

  useEffect(() => {
    setPage(0)
  }, [query, status, scans.length])

  useEffect(() => {
    setPage(current => Math.min(current, pageCount - 1))
  }, [pageCount])

  return (
    <div className="app-screen-surface" style={{
      flex: 1,
      overflow: 'hidden',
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
            {t('recent.title')}
          </div>
          <div style={{
            marginTop: 4,
            fontSize: 8,
            color: 'var(--text-muted)',
            letterSpacing: '0.12em',
            textTransform: 'uppercase',
          }}>
            {t('recent.counts', { visible: filtered.length, total: scans.length })}
          </div>
        </div>

        <input
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          placeholder={t('recent.searchPlaceholder')}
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
          title={t('recent.filterTitle')}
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
          <option value="all">{t('recent.allStatus')}</option>
          {statuses.map(item => (
            <option key={item} value={item}>{t(`recent.status.${item}`)}</option>
          ))}
        </select>

        <button
          type="button"
          disabled={scans.length === 0}
          onClick={onClear}
          title={t('recent.clearTitle')}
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
          {t('recent.clear')}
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
            {t('recent.empty')}
          </div>
        ) : (
          <>
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))',
              gap: 10,
            }}>
              {visibleScans.map(scan => (
                <button
                  key={`${scan.scanId}:${scan.target}`}
                  type="button"
                  title={t('recent.useTarget', { target: scan.target })}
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
                      {t(`recent.status.${scan.status}`)}
                    </span>
                  </div>

                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                    gap: 8,
                  }}>
                    {[
                      [t('recent.profile'), scan.profile],
                      [t('recent.assets'), scan.assetsFound],
                      [t('recent.findings'), scan.findingsCount],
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
                    <span>{fmtDate(scan.updatedAt, i18n.language)}</span>
                    <span>{scan.scanId.slice(0, 8)}</span>
                  </div>
                </button>
              ))}
            </div>

            {pageCount > 1 && (
              <div style={{
                marginTop: 14,
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
                gap: 8,
              }}>
                <button
                  type="button"
                  disabled={pageIndex === 0}
                  onClick={() => setPage(value => Math.max(0, value - 1))}
                  style={{
                    width: 30,
                    height: 28,
                    borderRadius: 6,
                    border: '1px solid var(--border)',
                    background: 'var(--app-bg-surface, var(--bg-surface))',
                    color: pageIndex === 0 ? 'var(--text-muted)' : 'var(--text-secondary)',
                    cursor: pageIndex === 0 ? 'not-allowed' : 'pointer',
                    fontFamily: 'inherit',
                    fontSize: 12,
                  }}
                >
                  {'<'}
                </button>
                <span style={{
                  minWidth: 54,
                  textAlign: 'center',
                  color: 'var(--text-muted)',
                  fontSize: 8,
                  letterSpacing: '0.16em',
                  fontVariantNumeric: 'tabular-nums',
                }}>
                  {pageIndex + 1}/{pageCount}
                </span>
                <button
                  type="button"
                  disabled={pageIndex >= pageCount - 1}
                  onClick={() => setPage(value => Math.min(pageCount - 1, value + 1))}
                  style={{
                    width: 30,
                    height: 28,
                    borderRadius: 6,
                    border: '1px solid var(--border)',
                    background: 'var(--app-bg-surface, var(--bg-surface))',
                    color: pageIndex >= pageCount - 1 ? 'var(--text-muted)' : 'var(--text-secondary)',
                    cursor: pageIndex >= pageCount - 1 ? 'not-allowed' : 'pointer',
                    fontFamily: 'inherit',
                    fontSize: 12,
                  }}
                >
                  {'>'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
