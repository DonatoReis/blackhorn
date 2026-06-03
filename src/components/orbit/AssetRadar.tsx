import React, { useEffect, useRef, useState, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useDocumentVisible } from '../../hooks/useDocumentVisible'
import { useVisualEffectsEnabled } from '../../hooks/useVisualEffectsEnabled'

interface AssetNode {
  id: string
  label: string
  type: string
  x: number
  y: number
  connections: string[]
  isNew: boolean
}

interface AssetRadarProps {
  assets: Array<{ type: string; value: string; first_seen?: string; last_seen?: string }>
  findings: Array<{ severity: string; title: string }>
  active: boolean
  size?: number
}

const TYPE_COLOR: Record<string, string> = {
  subdomain:  'var(--accent-teal)',
  ip:         'var(--low)',
  dns_record: 'var(--low)',
  port:       'var(--medium)',
  url:        'var(--accent-orange)',
  web:        'var(--accent-orange)',
  tech:       'var(--info)',
  cert:       'var(--accent-teal)',
}

function typeColor(t: string) {
  return TYPE_COLOR[t] ?? 'var(--info)'
}

function isNewAsset(asset: { first_seen?: string; last_seen?: string }) {
  const first = asset.first_seen ? Date.parse(asset.first_seen) : NaN
  const last = asset.last_seen ? Date.parse(asset.last_seen) : NaN
  if (!Number.isFinite(first) || !Number.isFinite(last)) return true
  return Math.abs(last - first) < 5000
}

function layoutNodes(assets: AssetRadarProps['assets'], cx: number, cy: number) {
  const nodes: AssetNode[] = []
  const groups: Record<string, AssetRadarProps['assets']> = {}

  for (const a of assets.slice(0, 40)) {
    const bucket = groups[a.type] ?? []
    bucket.push(a)
    groups[a.type] = bucket
  }

  const types = Object.keys(groups)
  const ringRadius = [62, 105, 148, 185]

  types.forEach((type, ti) => {
    const items = (groups[type] ?? []).slice(0, 10)
    const r = ringRadius[Math.min(ti, ringRadius.length - 1)] ?? 185
    const previousType = types[ti - 1]
    const previousCount = previousType ? groups[previousType]?.length ?? 1 : 1
    items.forEach((item, ii) => {
      const angle = (ii / items.length) * Math.PI * 2 - Math.PI / 2 + (ti * 0.4)
      nodes.push({
        id: `${type}-${ii}`,
        label: item.value,
        type,
        x: cx + r * Math.cos(angle),
        y: cy + r * Math.sin(angle),
        connections: ti === 0 || !previousType ? [] : [`${previousType}-${ii % Math.max(previousCount, 1)}`],
        isNew: isNewAsset(item),
      })
    })
  })

  return nodes
}

function RadarSweep({ cx, cy, r, active }: { cx: number; cy: number; r: number; active: boolean }) {
  const documentVisible = useDocumentVisible()
  const visualEffectsEnabled = useVisualEffectsEnabled()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const frameRef = useRef<number | null>(null)
  const angleRef = useRef(0)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !active || !visualEffectsEnabled || !documentVisible) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    // Cria o gradiente uma única vez — reutilizado a cada frame
    const grd = ctx.createRadialGradient(cx, cy, 0, cx, cy, r)
    grd.addColorStop(0, 'rgba(0,200,204,0.08)')
    grd.addColorStop(1, 'rgba(0,200,204,0)')

    const draw = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      angleRef.current = (angleRef.current + 0.015) % (Math.PI * 2)

      ctx.save()
      ctx.beginPath()
      ctx.moveTo(cx, cy)
      ctx.arc(cx, cy, r, angleRef.current - 0.6, angleRef.current)
      ctx.closePath()
      ctx.fillStyle = grd
      ctx.fill()
      ctx.restore()

      ctx.save()
      ctx.strokeStyle = 'rgba(0,200,204,0.5)'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(cx, cy)
      ctx.lineTo(cx + r * Math.cos(angleRef.current), cy + r * Math.sin(angleRef.current))
      ctx.stroke()
      ctx.restore()

      frameRef.current = requestAnimationFrame(draw)
    }

    frameRef.current = requestAnimationFrame(draw)
    return () => { if (frameRef.current) cancelAnimationFrame(frameRef.current) }
  }, [active, visualEffectsEnabled, documentVisible, cx, cy, r])

  return (
    <canvas
      ref={canvasRef}
      width={r * 2 + 20}
      height={r * 2 + 20}
      style={{
        position: 'absolute',
        left: cx - r - 10,
        top: cy - r - 10,
        pointerEvents: 'none',
      }}
    />
  )
}

export function AssetRadar({ assets, findings, active, size = 420 }: AssetRadarProps) {
  const { t } = useTranslation('scan')
  const documentVisible = useDocumentVisible()
  const visualEffectsEnabled = useVisualEffectsEnabled()
  const cx = size / 2
  const cy = size / 2
  const maxR = size / 2 - 20
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [typeFilter, setTypeFilter] = useState('all')

  // Memoizados — recalcula só quando assets/findings mudam, não a cada blink
  const typeCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const asset of assets) counts.set(asset.type, (counts.get(asset.type) ?? 0) + 1)
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1])
  }, [assets])
  const filteredAssets = useMemo(() => (
    typeFilter === 'all' ? assets : assets.filter(asset => asset.type === typeFilter)
  ), [assets, typeFilter])
  const nodes = useMemo(() => layoutNodes(filteredAssets, cx, cy), [filteredAssets, cx, cy])
  const newCount = useMemo(() => filteredAssets.filter(isNewAsset).length, [filteredAssets])
  const knownCount = Math.max(0, filteredAssets.length - newCount)
  const criticals = useMemo(() => findings.filter(f => f.severity.toLowerCase() === 'critical').length, [findings])
  const highs     = useMemo(() => findings.filter(f => f.severity.toLowerCase() === 'high').length, [findings])

  const alertBlinkActive = active && visualEffectsEnabled && documentVisible

  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      {/* radar canvas sweep */}
      <RadarSweep cx={cx} cy={cy} r={maxR - 10} active={active} />

      <svg width={size} height={size} style={{ position: 'absolute', inset: 0 }}>
        <defs>
          <radialGradient id="radar-bg" cx="50%" cy="50%" r="50%">
            <stop offset="0%"   stopColor="rgba(0,200,204,0.06)" />
            <stop offset="100%" stopColor="transparent" />
          </radialGradient>
          <filter id="radar-node-glow">
            <feGaussianBlur stdDeviation="2" result="blur" />
            <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>

        {/* background fill */}
        <circle cx={cx} cy={cy} r={maxR} fill="url(#radar-bg)" />

        {/* concentric rings */}
        {[0.25, 0.5, 0.75, 1].map((pct, i) => (
          <circle key={i}
            cx={cx} cy={cy} r={maxR * pct}
            fill="none"
            stroke="rgba(0,200,204,0.1)"
            strokeWidth={0.75}
            strokeDasharray={i % 2 === 0 ? 'none' : '2,4'}
          />
        ))}

        {/* cross hairs */}
        <line x1={cx - maxR} y1={cy} x2={cx + maxR} y2={cy}
          stroke="rgba(0,200,204,0.08)" strokeWidth={0.75} />
        <line x1={cx} y1={cy - maxR} x2={cx} y2={cy + maxR}
          stroke="rgba(0,200,204,0.08)" strokeWidth={0.75} />

        {/* 45° diagonals */}
        {[45, 135].map(deg => {
          const rad = deg * Math.PI / 180
          return (
            <line key={deg}
              x1={cx - maxR * Math.cos(rad)} y1={cy - maxR * Math.sin(rad)}
              x2={cx + maxR * Math.cos(rad)} y2={cy + maxR * Math.sin(rad)}
              stroke="rgba(0,200,204,0.04)" strokeWidth={0.5}
            />
          )
        })}

        {/* connection edges */}
        {nodes.map(node =>
          node.connections.map(connId => {
            const target = nodes.find(n => n.id === connId)
            if (!target) return null
            return (
              <line key={`${node.id}-${connId}`}
                x1={node.x} y1={node.y}
                x2={target.x} y2={target.y}
                stroke="rgba(0,200,204,0.1)"
                strokeWidth={0.5}
              />
            )
          })
        )}

        {/* nodes */}
        {nodes.map(node => {
          const color = typeColor(node.type)
          const r = node.type === 'subdomain' ? 4.5 : node.type === 'ip' ? 3.5 : 3
          const isHovered = hoveredId === node.id
          const labelText = node.label.length > 20 ? node.label.slice(0, 18) + '..' : node.label

          return (
            <g key={node.id}
              onMouseEnter={() => setHoveredId(node.id)}
              onMouseLeave={() => setHoveredId(null)}
              style={{ cursor: 'pointer' }}
            >
              {/* glow halo */}
              <circle cx={node.x} cy={node.y} r={r + 3} fill={color} opacity={0.08} />
              {node.isNew && (
                <circle cx={node.x} cy={node.y} r={r + 5} fill="none" stroke={color} strokeWidth={0.7} opacity={0.45} />
              )}
              <circle cx={node.x} cy={node.y} r={r} fill={color} opacity={0.8}
                filter="url(#radar-node-glow)"
              />

              {/* hover tooltip */}
              {isHovered && (
                <g>
                  <rect
                    x={node.x + 7} y={node.y - 10}
                    width={Math.min(labelText.length * 5.2 + 28, 156)} height={16}
                    rx={2} fill="var(--app-bg-base, var(--bg-base))" stroke={color} strokeWidth={0.5}
                    opacity={0.92}
                  />
                  <text
                    x={node.x + 11} y={node.y + 1}
                    fontSize={7} fill={color}
                    fontFamily="var(--app-font-family)"
                    letterSpacing="0.04em"
                  >
                    {labelText}
                  </text>
                  {node.isNew && (
                    <text
                      x={node.x + Math.min(labelText.length * 5.2 + 16, 138)}
                      y={node.y + 1}
                      fontSize={6}
                      fill="var(--accent-orange)"
                      fontFamily="var(--app-font-family)"
                    >
                      {t('progress.radar.new')}
                    </text>
                  )}
                </g>
              )}
            </g>
          )
        })}

        {/* center dot */}
        <circle cx={cx} cy={cy} r={5} fill="var(--accent-teal)" opacity={0.9} />
        <circle cx={cx} cy={cy} r={9} fill="none"
          stroke="var(--accent-teal)" strokeWidth={1} opacity={0.3} />

        {/* finding alert blips */}
        {criticals > 0 && (
          <circle cx={cx - 18} cy={cy - 18} r={alertBlinkActive ? 5 : 6}
            fill="rgba(255,59,48,0.7)" opacity={alertBlinkActive ? 0.5 : 0.85}
          >
            {alertBlinkActive && (
              <>
                <animate attributeName="r" values="5;6.5;5" dur="800ms" repeatCount="indefinite" />
                <animate attributeName="opacity" values="0.5;0.95;0.5" dur="800ms" repeatCount="indefinite" />
              </>
            )}
          </circle>
        )}
        {highs > 0 && (
          <circle cx={cx + 18} cy={cy - 18} r={alertBlinkActive ? 4 : 5}
            fill="rgba(230,92,0,0.7)" opacity={alertBlinkActive ? 0.5 : 0.85}
          >
            {alertBlinkActive && (
              <>
                <animate attributeName="r" values="4;5.5;4" dur="800ms" repeatCount="indefinite" />
                <animate attributeName="opacity" values="0.5;0.95;0.5" dur="800ms" repeatCount="indefinite" />
              </>
            )}
          </circle>
        )}
      </svg>

      <div style={{
        position: 'absolute',
        top: 8,
        left: 8,
        display: 'flex',
        gap: 5,
        alignItems: 'center',
        maxWidth: size - 120,
        overflow: 'hidden',
      }}>
        <select
          value={typeFilter}
          onChange={(event) => setTypeFilter(event.currentTarget.value)}
          title={t('progress.radar.filterTitle')}
          style={{
            height: 24,
            maxWidth: 140,
            border: '1px solid var(--border)',
            borderRadius: 4,
            background: 'var(--app-bg-base, var(--bg-base))',
            color: 'var(--text-secondary)',
            fontFamily: 'inherit',
            fontSize: 7,
            letterSpacing: '0.08em',
          }}
        >
          <option value="all">{t('progress.radar.allTypes')}</option>
          {typeCounts.map(([type, count]) => (
            <option key={type} value={type}>{type.toUpperCase()} ({count})</option>
          ))}
        </select>
        {typeFilter !== 'all' && (
          <button
            type="button"
            onClick={() => setTypeFilter('all')}
            title={t('progress.radar.clearTypeFilter')}
            style={{
              width: 24,
              height: 24,
              borderRadius: 4,
              border: '1px solid var(--border)',
              background: 'var(--app-bg-base, var(--bg-base))',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              fontFamily: 'inherit',
              fontSize: 8,
            }}
          >
            x
          </button>
        )}
      </div>

      {/* legend bottom */}
      <div style={{
        position: 'absolute', bottom: 2, left: 0, right: 0,
        display: 'flex', justifyContent: 'center', gap: 10,
      }}>
        {(typeFilter === 'all' ? typeCounts.slice(0, 5) : [[typeFilter, filteredAssets.length]] as Array<[string, number]>).map(([type, count]) => (
          <div key={type} style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
            <div style={{ width: 3, height: 3, borderRadius: '50%', background: typeColor(type) }} />
            <span style={{ fontSize: 6, color: 'var(--text-muted)', opacity: 0.65, letterSpacing: '0.1em', textTransform: 'uppercase' }}>
              {type.replace('_', '')} {count}
            </span>
          </div>
        ))}
      </div>

      {/* stats overlay top-right */}
      <div style={{
        position: 'absolute', top: 8, right: 8,
        display: 'flex', flexDirection: 'column', gap: 2, alignItems: 'flex-end',
      }}>
        <div style={{ fontSize: 8, color: 'rgba(0,200,204,0.5)', letterSpacing: '0.15em' }}>
          {t('progress.radar.nodes', { count: nodes.length })}
        </div>
        <div style={{ fontSize: 7, color: 'var(--accent-orange)', letterSpacing: '0.08em' }}>
          {t('progress.radar.newCount', { count: newCount })}
        </div>
        <div style={{ fontSize: 7, color: 'var(--text-muted)', letterSpacing: '0.08em' }}>
          {t('progress.radar.knownCount', { count: knownCount })}
        </div>
        {criticals > 0 && (
          <div style={{
            fontSize: 7.5, color: 'var(--critical)', letterSpacing: '0.1em',
            animation: visualEffectsEnabled && documentVisible ? 'pulse-orange 1s ease-in-out infinite' : 'none',
          }}>
            ⚑ {t('progress.radar.criticalCount', { count: criticals })}
          </div>
        )}
      </div>
    </div>
  )
}
