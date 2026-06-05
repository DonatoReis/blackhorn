import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Asset, Finding } from '../../lib/tauri'
import { AssetRadar } from './AssetRadar'

interface ReconInventoryPanelProps {
  target?: string
  assets: Asset[]
  findings: Finding[]
  variant?: 'full' | 'compact'
}

const TYPE_COLORS: Record<string, string> = {
  subdomain: 'var(--accent-teal)',
  url: 'var(--accent-orange)',
  ip: 'var(--low)',
  port: 'var(--medium)',
  dns_record: 'var(--low)',
  certificate: 'var(--accent-teal)',
  tech: 'var(--info)',
  bucket: 'var(--medium)',
  repository: 'var(--accent-orange)',
}

const TYPE_LABELS: Record<string, string> = {
  subdomain: 'SUBDOMAINS',
  url: 'URLS',
  ip: 'IPS',
  port: 'PORTAS',
  dns_record: 'DNS',
  certificate: 'CERTIFICADOS',
  tech: 'TECNOLOGIAS',
  bucket: 'BUCKETS',
  repository: 'REPOSITORIOS',
}

const RECON_ASSET_INITIAL_LIMIT = 80
const RECON_ASSET_PAGE_SIZE = 80

function colorForType(type: string) {
  return TYPE_COLORS[type] ?? 'var(--text-muted)'
}

function fallbackTypeLabel(type: string) {
  return TYPE_LABELS[type] ?? type.replace(/_/g, ' ').toUpperCase()
}

function formatAssetTime(value?: string, locale?: string) {
  if (!value) return '--:--'
  const ms = Date.parse(value)
  return Number.isFinite(ms)
    ? new Date(ms).toLocaleTimeString(locale || undefined, { hour12: false })
    : '--:--'
}

function sortedAssets(assets: Asset[]) {
  return assets.slice().sort((a, b) => {
    const typeCmp = a.type.localeCompare(b.type)
    return typeCmp || a.value.localeCompare(b.value)
  })
}

export function ReconInventoryPanel({ target = '', assets, findings, variant = 'full' }: ReconInventoryPanelProps) {
  const { t, i18n } = useTranslation('common')
  const [assetVisibleLimit, setAssetVisibleLimit] = useState(RECON_ASSET_INITIAL_LIMIT)
  const counts = new Map<string, Asset[]>()
  for (const asset of assets) {
    const group = counts.get(asset.type) ?? []
    group.push(asset)
    counts.set(asset.type, group)
  }
  const groups = Array.from(counts.entries())
    .map(([type, items]) => ({ type, items: sortedAssets(items), color: colorForType(type) }))
    .sort((a, b) => b.items.length - a.items.length || a.type.localeCompare(b.type))

  const orderedAssets = sortedAssets(assets)
  const visibleAssets = orderedAssets.slice(0, assetVisibleLimit)
  const hiddenAssetCount = Math.max(0, orderedAssets.length - visibleAssets.length)
  const inScope = assets.filter(asset => asset.in_scope).length
  const criticalAssets = assets.filter(asset => asset.criticality >= 2).length
  const highSignalFindings = findings.filter(finding => ['critical', 'high'].includes(finding.severity.toLowerCase())).length
  const radarSize = variant === 'compact' ? 238 : 286
  const labelForType = (type: string) => t(`recon.types.${type}`, { defaultValue: fallbackTypeLabel(type) })

  useEffect(() => {
    setAssetVisibleLimit(RECON_ASSET_INITIAL_LIMIT)
  }, [assets.length, target, variant])

  return (
    <section style={{
      border: '1px solid rgba(0,200,204,0.16)',
      background: 'linear-gradient(135deg, rgba(0,200,204,0.045), rgba(230,92,0,0.025)), var(--app-bg-surface, var(--bg-surface))',
      borderRadius: 10,
      overflow: 'hidden',
      boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.015)',
    }}>
      <div style={{
        padding: variant === 'compact' ? '11px 16px' : '14px 20px',
        borderBottom: '1px solid var(--border)',
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        flexWrap: 'wrap',
      }}>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{
            fontSize: 8,
            color: 'var(--accent-teal)',
            letterSpacing: '0.24em',
            textTransform: 'uppercase',
          }}>
            {t('recon.title')}
          </div>
          <div style={{ marginTop: 4, fontSize: 10, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
            {t('recon.description')}
          </div>
        </div>
        <div style={{
          padding: '4px 8px',
          borderRadius: 100,
          border: '1px solid rgba(230,92,0,0.26)',
          color: 'var(--accent-orange)',
          fontSize: 7,
          letterSpacing: '0.14em',
          textTransform: 'uppercase',
          maxWidth: 280,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}>
          {target || t('recon.targetFallback')}
        </div>
      </div>

      <div style={{
        padding: variant === 'compact' ? 14 : 18,
        display: 'grid',
        gridTemplateColumns: variant === 'compact'
          ? 'minmax(0, 1fr)'
          : 'minmax(260px, 0.85fr) minmax(0, 1.15fr)',
        gap: 16,
        alignItems: 'start',
      }}>
        <div style={{
          minWidth: 0,
          display: 'flex',
          flexDirection: variant === 'compact' ? 'row' : 'column',
          gap: 12,
          alignItems: variant === 'compact' ? 'center' : 'stretch',
          flexWrap: 'wrap',
        }}>
          <div style={{
            alignSelf: 'center',
            borderRadius: 8,
            background: 'rgba(0,0,0,0.12)',
            border: '1px solid rgba(0,200,204,0.08)',
            overflow: 'hidden',
          }}>
            <AssetRadar assets={assets} findings={findings} active={assets.length > 0} size={radarSize} />
          </div>

          <div style={{
            flex: 1,
            minWidth: 220,
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: 8,
          }}>
            {[
              { label: t('recon.stats.assets'), value: assets.length, color: 'var(--accent-teal)' },
              { label: t('recon.stats.inScope'), value: inScope, color: 'var(--text-secondary)' },
              { label: t('recon.stats.types'), value: groups.length, color: 'var(--accent-orange)' },
              { label: t('recon.stats.highSignal'), value: highSignalFindings || criticalAssets, color: highSignalFindings ? 'var(--critical)' : 'var(--medium)' },
            ].map(stat => (
              <div key={stat.label} style={{
                border: '1px solid var(--border)',
                borderRadius: 7,
                background: 'var(--app-bg-elevated, var(--bg-elevated))',
                padding: '9px 10px',
                minWidth: 0,
              }}>
                <div style={{ fontSize: 18, lineHeight: 1, color: stat.color, fontVariantNumeric: 'tabular-nums' }}>{stat.value}</div>
                <div style={{ marginTop: 5, fontSize: 7, color: 'var(--text-muted)', letterSpacing: '0.16em', textTransform: 'uppercase' }}>{stat.label}</div>
              </div>
            ))}
          </div>
        </div>

        <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8 }}>
            {groups.length === 0 ? (
              <div style={{
                gridColumn: '1 / -1',
                padding: '24px 12px',
                textAlign: 'center',
                color: 'var(--text-muted)',
                fontSize: 10,
                border: '1px dashed var(--border)',
                borderRadius: 7,
              }}>
                {t('recon.empty')}
              </div>
            ) : groups.map(group => (
              <div key={group.type} style={{
                border: `1px solid color-mix(in srgb, ${group.color} 22%, transparent)`,
                borderRadius: 7,
                background: `color-mix(in srgb, ${group.color} 5%, transparent)`,
                padding: '9px 10px',
                minWidth: 0,
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <span style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: group.color,
                    boxShadow: `0 0 8px ${group.color}`,
                    flexShrink: 0,
                  }} />
                  <span style={{
                    minWidth: 0,
                    flex: 1,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    color: group.color,
                    fontSize: 7,
                    letterSpacing: '0.14em',
                    textTransform: 'uppercase',
                  }}>
                    {labelForType(group.type)}
                  </span>
                  <span style={{ color: group.color, fontSize: 13, fontVariantNumeric: 'tabular-nums' }}>{group.items.length}</span>
                </div>
                <div style={{ marginTop: 7, display: 'grid', gap: 3 }}>
                  {group.items.slice(0, 3).map(item => (
                    <div key={`${item.type}:${item.value}`} title={item.value} style={{
                      color: 'var(--text-secondary)',
                      fontSize: 8,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}>
                      {item.value}
                    </div>
                  ))}
                  {group.items.length > 3 && (
                    <div style={{ color: 'var(--text-muted)', fontSize: 7, letterSpacing: '0.1em', textTransform: 'uppercase' }}>
                      {t('recon.additional', { count: group.items.length - 3 })}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          {orderedAssets.length > 0 && (
            <div style={{
              border: '1px solid var(--border)',
              borderRadius: 8,
              overflow: 'hidden',
              background: 'rgba(0,0,0,0.1)',
            }}>
              <div style={{
                display: 'grid',
                gridTemplateColumns: '92px minmax(0, 1fr) 64px 58px',
                gap: 10,
                padding: '7px 10px',
                borderBottom: '1px solid var(--border)',
                color: 'var(--text-muted)',
                fontSize: 7,
                letterSpacing: '0.18em',
                textTransform: 'uppercase',
              }}>
                <span>{t('recon.columns.type')}</span>
                <span>{t('recon.columns.value')}</span>
                <span>{t('recon.columns.scope')}</span>
                <span>{t('recon.columns.seen')}</span>
              </div>
              <div style={{ maxHeight: variant === 'compact' ? 220 : 280, overflowY: 'auto' }}>
                {visibleAssets.map(asset => {
                  const color = colorForType(asset.type)
                  return (
                    <div key={`${asset.type}:${asset.value}`} style={{
                      display: 'grid',
                      gridTemplateColumns: '92px minmax(0, 1fr) 64px 58px',
                      gap: 10,
                      padding: '7px 10px',
                      borderBottom: '1px solid rgba(255,255,255,0.035)',
                      alignItems: 'center',
                    }}>
                      <span style={{ color, fontSize: 7, letterSpacing: '0.12em', textTransform: 'uppercase', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {labelForType(asset.type)}
                      </span>
                      <span title={asset.value} style={{ color: 'var(--text-secondary)', fontSize: 9, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {asset.value}
                      </span>
                      <span style={{ color: asset.in_scope ? 'var(--accent-teal)' : 'var(--text-muted)', fontSize: 8, letterSpacing: '0.1em', textTransform: 'uppercase' }}>
                        {asset.in_scope ? t('recon.scope.yes') : t('recon.scope.no')}
                      </span>
                      <span style={{ color: 'var(--text-muted)', fontSize: 8, fontVariantNumeric: 'tabular-nums' }}>
                        {formatAssetTime(asset.first_seen || asset.last_seen, i18n.language)}
                      </span>
                    </div>
                  )
                })}
              </div>
              {hiddenAssetCount > 0 && (
                <div style={{
                  padding: '8px 10px',
                  borderTop: '1px solid var(--border)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  flexWrap: 'wrap',
                }}>
                  <span style={{ color: 'var(--text-muted)', fontSize: 7, letterSpacing: '0.12em', textTransform: 'uppercase' }}>
                    {t('recon.showing', { visible: visibleAssets.length, total: orderedAssets.length })}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAssetVisibleLimit(limit => Math.min(orderedAssets.length, limit + RECON_ASSET_PAGE_SIZE))}
                    style={{
                      padding: '4px 9px',
                      borderRadius: 6,
                      border: '1px solid rgba(0,200,204,0.24)',
                      background: 'rgba(0,200,204,0.06)',
                      color: 'var(--accent-teal)',
                      cursor: 'pointer',
                      fontFamily: 'inherit',
                      fontSize: 7,
                      letterSpacing: '0.12em',
                      textTransform: 'uppercase',
                    }}
                  >
                    {t('recon.showMore', { count: Math.min(RECON_ASSET_PAGE_SIZE, hiddenAssetCount) })}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
