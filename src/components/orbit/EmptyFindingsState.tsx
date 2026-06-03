import type { Asset, ScanSummary } from '../../lib/tauri'
import type { ModuleState } from '../../store/scan'
import {
  MODULE_DONE_STATUSES,
  assetTypeLabel,
  formatAssetTime,
  formatDuration,
  sortedAssetPreview,
  type FindingsT,
} from '../../screens/findingsModel'

interface EmptyFindingsStateProps {
  hasActiveFilters: boolean
  assets: Asset[]
  summary?: ScanSummary | null
  moduleStates: Record<string, ModuleState>
  onClearFilters: () => void
  onViewProgress?: () => void
  onViewReport?: () => void
  i18nT: FindingsT
}

export function EmptyFindingsState({
  hasActiveFilters,
  assets,
  summary,
  moduleStates,
  onClearFilters,
  onViewProgress,
  onViewReport,
  i18nT,
}: EmptyFindingsStateProps) {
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
  const title = summary?.status === 'completed'
    ? i18nT('empty.reconComplete')
    : hasReconData ? i18nT('empty.reconData') : i18nT('empty.noFindings')

  if (hasActiveFilters) {
    return (
      <div style={{
        padding: '56px 24px', display: 'flex', flexDirection: 'column',
        alignItems: 'center', gap: 10, color: 'var(--text-muted)',
      }}>
        <div style={{ fontSize: 8, letterSpacing: '0.2em', textTransform: 'uppercase', color: 'var(--accent-teal)' }}>
          {i18nT('empty.noMatches')}
        </div>
        <div style={{ fontSize: 10, color: 'var(--text-secondary)' }}>
          {i18nT('empty.noMatchesDesc')}
        </div>
        <button type="button" onClick={onClearFilters} style={{
          padding: '6px 12px', borderRadius: 6, border: '1px solid var(--border)',
          background: 'var(--app-bg-surface, var(--bg-surface))', color: 'var(--accent-teal)', cursor: 'pointer',
          fontFamily: 'inherit', fontSize: 8, letterSpacing: '0.12em', textTransform: 'uppercase',
        }}>{i18nT('filter.clearFilters')}</button>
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
              {assetTotal > 0 ? i18nT('empty.assetsDiscovered', { count: assetTotal }) : i18nT('empty.noVulnerabilities')}
            </div>
            <div style={{ marginTop: 8, fontSize: 10, color: 'var(--text-secondary)', lineHeight: 1.6, maxWidth: 620 }}>
              {assetTotal > 0
                ? i18nT('empty.assetsPreserved')
                : i18nT('empty.noNormalizedFindings')}
            </div>
          </div>
          {(onViewProgress || onViewReport) && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {onViewProgress && (
                <button type="button" onClick={onViewProgress} style={{
                  padding: '7px 12px', borderRadius: 6, border: '1px solid var(--border)',
                  background: 'var(--app-bg-surface, var(--bg-surface))', color: 'var(--text-secondary)', cursor: 'pointer',
                  fontFamily: 'inherit', fontSize: 8, letterSpacing: '0.12em', textTransform: 'uppercase',
                }}>{i18nT('detail.progress')}</button>
              )}
              {onViewReport && (
                <button type="button" onClick={onViewReport} style={{
                  padding: '7px 12px', borderRadius: 6,
                  border: '1px solid rgba(0,200,204,0.35)', background: 'rgba(0,200,204,0.08)',
                  color: 'var(--accent-teal)', cursor: 'pointer', fontFamily: 'inherit',
                  fontSize: 8, letterSpacing: '0.12em', textTransform: 'uppercase',
                }}>{i18nT('detail.report')}</button>
              )}
            </div>
          )}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8 }}>
          {[
            { label: i18nT('stats.assets'), value: String(assetTotal), color: 'var(--accent-teal)' },
            { label: i18nT('stats.findings'), value: String(summary?.findings_count ?? 0), color: 'var(--text-primary)' },
            { label: i18nT('stats.modules'), value: modules.length ? `${terminalModules}/${modules.length}` : '—', color: failedModules ? 'var(--high)' : 'var(--text-secondary)' },
            { label: i18nT('stats.duration'), value: formatDuration(summary?.duration_secs), color: 'var(--text-secondary)' },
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
              }}>{count} {assetTypeLabel(type, i18nT)}</span>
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
            <span>{i18nT('table.type')}</span><span>{i18nT('columns.asset')}</span><span>{i18nT('table.criticality')}</span><span>{i18nT('table.lastSeen')}</span>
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
                }}>{assetTypeLabel(asset.type, i18nT)}</span>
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
                {i18nT('empty.noNormalizedAssets')}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
