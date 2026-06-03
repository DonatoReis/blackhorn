import React, { useDeferredValue, useEffect, useState, useMemo, useCallback, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { formatTauriError } from '../lib/tauri'
import type { Asset, Finding as CoreFinding, FindingStatus, ScanSummary } from '../lib/tauri'
import { EmptyFindingsState } from '../components/orbit/EmptyFindingsState'
import { FindingDetailPanel } from '../components/orbit/FindingDetailPanel'
import { FindingMiniGauge } from '../components/orbit/FindingMiniGauge'
import { ReconInventoryPanel } from '../components/orbit/ReconInventoryPanel'
import { RiskCoverageNotice } from '../components/orbit/RiskCoverageNotice'
import type { ModuleState } from '../store/scan'
import type { ScanProfile } from '../lib/tauri'
import {
  FINDING_ROW_HEIGHT,
  FINDING_ROW_OVERSCAN,
  SEV_COLORS,
  SEV_ORDER,
  STATUS_COLORS,
  STATUS_OPTIONS,
  evidenceIntegrityScore,
  findingFingerprint,
  integrityColor,
  toCoreStatus,
  toFinding,
  type Severity,
  type SortKey,
  type Status,
} from './findingsModel'


interface FindingsProps {
  findings?: CoreFinding[]
  assets?: Asset[]
  profile?: ScanProfile
  summary?: ScanSummary | null
  moduleStates?: Record<string, ModuleState>
  onStatusChange?: (id: string, status: FindingStatus, reason?: string) => void | Promise<void>
  onViewProgress?: () => void
  onViewReport?: () => void
}

function formatError(err: unknown) {
  return formatTauriError(err)
}

export function Findings({
  findings = [],
  assets = [],
  profile = 'standard',
  summary,
  moduleStates = {},
  onStatusChange,
  onViewProgress,
  onViewReport,
}: FindingsProps) {
  const { t: tf } = useTranslation('findings')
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
  const viewportFrameRef = useRef<number | null>(null)
  const [listViewport, setListViewport] = useState({ scrollTop: 0, height: 600 })
  const deferredSearch = useDeferredValue(search)

  const liveFindings = useMemo(() => findings.map(toFinding), [findings])
  const maxRiskScore = useMemo(() => findings.length ? Math.max(...findings.map(f => f.risk_score)) : 0, [findings])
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

  const scheduleListViewportUpdate = useCallback(() => {
    if (viewportFrameRef.current != null) return
    viewportFrameRef.current = window.requestAnimationFrame(() => {
      viewportFrameRef.current = null
      updateListViewport()
    })
  }, [updateListViewport])

  useEffect(() => {
    const scroller = tableScrollRef.current
    if (scroller) scroller.scrollTop = 0
    scheduleListViewportUpdate()
  }, [filterSev, filterStatus, filterModule, searchLower, sortKey, liveFindings.length, scheduleListViewportUpdate])

  useEffect(() => {
    scheduleListViewportUpdate()
    window.addEventListener('resize', scheduleListViewportUpdate)
    return () => {
      window.removeEventListener('resize', scheduleListViewportUpdate)
      if (viewportFrameRef.current != null) {
        window.cancelAnimationFrame(viewportFrameRef.current)
        viewportFrameRef.current = null
      }
    }
  }, [scheduleListViewportUpdate])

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
      setStatusError(tf('errors.updateStatus', { error: formatError(err) }))
    })
  }, [liveFindings, onStatusChange, statusMap, tf])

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
    { k: 'risk', l: tf('sort.risk') }, { k: 'severity', l: tf('sort.severity') }, { k: 'date', l: tf('sort.date') },
    { k: 'module', l: tf('sort.module') }, { k: 'asset', l: tf('sort.asset') },
  ]

  return (
    <div className="app-screen-surface" style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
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
                color: filterSev === sev ? col.text : 'var(--text-secondary)' }}>{c} {tf(`severity.${sev}`)}</span>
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
            }}>{statusCounts[status] || 0} {tf(`status.${status}`)}</button>
        ))}

        <div style={{ flex: 1 }} />

        {modules.length > 1 && (
          <select value={filterModule} onChange={e => setFilterModule(e.target.value)}
            style={{
              padding: '4px 7px', borderRadius: 6, background: 'var(--app-bg-surface, var(--bg-surface))',
              border: '1px solid var(--border)', color: 'var(--text-secondary)',
              fontFamily: 'inherit', fontSize: 8, cursor: 'pointer', outline: 'none',
            }}>
            <option value="ALL">{tf('filter.allModules')}</option>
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

        <input type="text" aria-label={tf('filter.searchPlaceholder')} value={search}
          onChange={e => setSearch(e.target.value)} placeholder={tf('filter.searchPlaceholder')}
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
          }}>{tf('filter.clear')}</button>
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
              {tf('evidenceQuality.title')}
            </div>
            <div style={{ fontSize: 10, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              {tf('evidenceQuality.subtitle')}
            </div>
          </div>
          {[
            { label: tf('evidenceQuality.integrity'), value: `${evidenceQuality.average}%`, color: integrityColor(evidenceQuality.average) },
            { label: tf('evidenceQuality.coverage'), value: `${evidenceQuality.coverage}%`, color: evidenceQuality.coverage >= 75 ? 'var(--accent-teal)' : 'var(--medium)' },
            { label: tf('evidenceQuality.strong'), value: evidenceQuality.strong, color: 'var(--accent-teal)' },
            { label: tf('evidenceQuality.weak'), value: evidenceQuality.weak, color: evidenceQuality.weak ? 'var(--critical)' : 'var(--text-secondary)' },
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
        <div ref={tableScrollRef} onScroll={scheduleListViewportUpdate} style={{ flex: 1, overflowY: 'auto' }}>
          {assets.length > 0 && (
            <div style={{ padding: '14px 24px', borderBottom: '1px solid var(--border)', display: 'grid', gap: 12 }}>
              <RiskCoverageNotice
                profile={profile}
                assets={assets}
                findings={findings}
                riskScore={maxRiskScore}
                compact
              />
              <ReconInventoryPanel
                target={summary?.target_value ?? ''}
                assets={assets}
                findings={findings}
                variant="compact"
              />
            </div>
          )}

          {/* Bulk actions bar */}
          {selectedIds.size > 0 && (
            <div style={{
              position: 'sticky', top: 0, zIndex: 2,
              padding: '8px 24px', borderBottom: '1px solid var(--border)',
              background: 'rgba(0,200,204,0.07)',
              display: 'flex', gap: 10, alignItems: 'center',
            }}>
              <span style={{ fontSize: 9, color: 'var(--accent-teal)', letterSpacing: '0.1em' }}>
                {tf('bulkActions.selected', { count: selectedIds.size })}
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
                <option value="">{tf('bulkActions.changeStatus')}</option>
                {STATUS_OPTIONS.map(s => <option key={s} value={s}>{tf(`status.${s}`)}</option>)}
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
                >{tf('bulkActions.apply')}</button>
              )}
              <button type="button"
                onClick={() => { setSelectedIds(new Set()); setBulkStatus('') }}
                style={{
                  padding: '4px 8px', borderRadius: 6, background: 'transparent',
                  border: '1px solid var(--border)', cursor: 'pointer', fontFamily: 'inherit',
                  fontSize: 7, color: 'var(--text-muted)',
                }}
              >{tf('bulkActions.clear')}</button>
            </div>
          )}

          <div style={{
            display: 'grid', gridTemplateColumns: '24px 90px 40px 1fr 150px 100px',
            gap: 10, padding: '6px 24px', fontSize: 7, letterSpacing: '0.2em',
            color: 'var(--text-muted)', textTransform: 'uppercase',
            borderBottom: '1px solid var(--border)',
            position: 'sticky', top: selectedIds.size > 0 ? 41 : 0, background: 'var(--app-screen-background, var(--app-bg-base, var(--bg-base)))', backdropFilter: 'var(--app-screen-backdrop-filter, none)', zIndex: 1,
          }}>
            <input type="checkbox" style={{ width: 12, height: 12, cursor: 'pointer' }}
              checked={filtered.length > 0 && filtered.every(f => selectedIds.has(f.id))}
              onChange={e => {
                if (e.target.checked) setSelectedIds(new Set(filtered.map(f => f.id)))
                else setSelectedIds(new Set())
              }}
            />
            <span>{tf('columns.sev')}</span><span>{tf('columns.risk')}</span><span>{tf('columns.finding')}</span><span>{tf('columns.asset')}</span><span>{tf('columns.status')}</span>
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
                  }}>{tf(`severity.${f.severity}`)}</span>

                  <div style={{ alignSelf: 'center' }}>
                    <FindingMiniGauge value={f.riskScore} severity={f.severity} />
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
                  }}>{tf(`status.${st}`)}</span>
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
              i18nT={tf}
            />
          )}
        </div>

        {/* detalhe lateral */}
        {selectedFinding && (
          <FindingDetailPanel
            finding={{ ...selectedFinding, status: statusMap[selectedFinding.id] || selectedFinding.status }}
            statusMap={statusMap}
            onStatusChange={handleStatusChange}
            onClose={() => setSelected(null)}
            i18nT={tf}
          />
        )}
      </div>
    </div>
  )
}
