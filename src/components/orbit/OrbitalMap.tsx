import React, { useEffect, useRef, useState, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useDocumentVisible } from '../../hooks/useDocumentVisible'
import { useVisualEffectsEnabled } from '../../hooks/useVisualEffectsEnabled'

interface OrbitalNode {
  id: string
  label: string
  type: 'root' | 'subdomain' | 'ip' | 'port' | 'web' | 'finding'
  angle?: number
  orbit?: number
  rawType?: string
  properties?: Record<string, unknown>
  firstSeen?: string
  lastSeen?: string
  criticality?: number
  inScope?: boolean
}

interface OrbitalMapProps {
  target: string
  assets: Array<{
    type: string
    value: string
    properties?: Record<string, unknown>
    criticality?: number
    in_scope?: boolean
    first_seen?: string
    last_seen?: string
  }>
  active: boolean
  size?: number
}

const ORBIT_CONFIG = [
  { radius: 72,  maxNodes: 6,  color: 'var(--accent-teal)',    lineOpacity: 0.3 },
  { radius: 120, maxNodes: 10, color: 'var(--low)',            lineOpacity: 0.2 },
  { radius: 168, maxNodes: 14, color: 'var(--accent-orange)',  lineOpacity: 0.15 },
  { radius: 210, maxNodes: 18, color: 'var(--medium)',         lineOpacity: 0.1 },
]
const MAX_ORBITAL_NODES = ORBIT_CONFIG.reduce((total, orbit) => total + orbit.maxNodes, 0)
const DEFAULT_ORBIT_CONFIG = ORBIT_CONFIG[0] ?? {
  radius: 72,
  maxNodes: 6,
  color: 'var(--accent-teal)',
  lineOpacity: 0.3,
}

function nodeColor(type: OrbitalNode['type']): string {
  switch (type) {
    case 'root':     return 'var(--accent-orange)'
    case 'subdomain': return 'var(--accent-teal)'
    case 'ip':       return 'var(--low)'
    case 'port':     return 'var(--medium)'
    case 'web':      return 'var(--accent-teal)'
    case 'finding':  return 'var(--critical)'
    default:         return 'var(--text-muted)'
  }
}

function nodeRadius(type: OrbitalNode['type']): number {
  switch (type) {
    case 'root':     return 14
    case 'subdomain': return 5
    case 'ip':       return 4
    case 'finding':  return 5.5
    default:         return 3.5
  }
}

function fmtTime(value: string | undefined, locale: string | undefined): string {
  if (!value) return '--:--:--'
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? new Date(ms).toLocaleTimeString(locale, { hour12: false }) : '--:--:--'
}

function optionalNodeField<K extends keyof OrbitalNode>(
  key: K,
  value: OrbitalNode[K] | undefined
): Partial<OrbitalNode> {
  return value === undefined ? {} : { [key]: value } as Partial<OrbitalNode>
}

function assetToNode(asset: OrbitalMapProps['assets'][number], idx: number): OrbitalNode {
  const type = ((): OrbitalNode['type'] => {
    if (asset.type === 'subdomain') return 'subdomain'
    if (asset.type === 'ip' || asset.type === 'dns_record') return 'ip'
    if (asset.type === 'port') return 'port'
    if (asset.type === 'url' || asset.type === 'web') return 'web'
    return 'subdomain'
  })()
  return {
    id: `${asset.type}-${idx}`,
    label: asset.value,
    type,
    rawType: asset.type,
    ...optionalNodeField('properties', asset.properties),
    ...optionalNodeField('firstSeen', asset.first_seen),
    ...optionalNodeField('lastSeen', asset.last_seen),
    ...optionalNodeField('criticality', asset.criticality),
    ...optionalNodeField('inScope', asset.in_scope),
  }
}

export function OrbitalMap({ target, assets, active, size = 460 }: OrbitalMapProps) {
  const { t, i18n } = useTranslation('scan')
  const documentVisible = useDocumentVisible()
  const visualEffectsEnabled = useVisualEffectsEnabled()
  const locale = i18n.language || undefined
  const cx = size / 2
  const cy = size / 2
  const [rotation, setRotation] = useState(0)
  const frameRef = useRef<number | null>(null)
  const startRef = useRef<number | null>(null)
  const lastRotationUpdateRef = useRef(0)
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const dragRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null)

  // Rotação via rAF — pausa automaticamente quando aba/documento oculto
  useEffect(() => {
    if (!active || !visualEffectsEnabled || !documentVisible) return
    const animate = (ts: number) => {
      if (!startRef.current) startRef.current = ts
      if (ts - lastRotationUpdateRef.current >= 120) {
        lastRotationUpdateRef.current = ts
        setRotation(((ts - startRef.current) / 60000) * 360)
      }
      frameRef.current = requestAnimationFrame(animate)
    }
    frameRef.current = requestAnimationFrame(animate)
    return () => { if (frameRef.current) cancelAnimationFrame(frameRef.current) }
  }, [active, visualEffectsEnabled, documentVisible])

  // Distribuição de nodes memoizada — recalcula apenas quando assets muda
  const nodes = useMemo<OrbitalNode[]>(() => {
    const result: OrbitalNode[] = []
    const orbitBuckets: OrbitalNode[][] = ORBIT_CONFIG.map(() => [])
    for (let i = 0; i < assets.length; i++) {
      const asset = assets[i]
      if (!asset) continue
      const node = assetToNode(asset, i)
      const orbitIdx = i % ORBIT_CONFIG.length
      const bucket = orbitBuckets[orbitIdx]
      const config = ORBIT_CONFIG[orbitIdx]
      if (!bucket || !config) continue
      if (bucket.length < config.maxNodes) {
        node.orbit = orbitIdx
        bucket.push(node)
        result.push(node)
        if (result.length >= MAX_ORBITAL_NODES) break
      }
    }
    for (let oi = 0; oi < orbitBuckets.length; oi++) {
      const bucket = orbitBuckets[oi]
      if (!bucket) continue
      bucket.forEach((node, i) => {
        node.angle = (i / Math.max(bucket.length, 1)) * Math.PI * 2
      })
    }
    return result
  }, [assets])

  const rootLabel = target.length > 18 ? target.slice(0, 16) + '..' : target
  const selectedNode = nodes.find(node => node.id === selectedId) ?? null
  const legend = useMemo(() => {
    const counts = new Map<string, { count: number; color: string }>()
    for (const node of nodes) {
      const key = node.rawType || node.type
      const entry = counts.get(key) ?? { count: 0, color: nodeColor(node.type) }
      entry.count += 1
      counts.set(key, entry)
    }
    return Array.from(counts.entries()).sort((a, b) => b[1].count - a[1].count)
  }, [nodes])

  function resetViewport() {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }

  return (
    <div
      style={{ position: 'relative', width: size, height: size, flexShrink: 0, touchAction: 'none' }}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        dragRef.current = { x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y }
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        const drag = dragRef.current
        if (!drag) return
        setPan({
          x: drag.panX + event.clientX - drag.x,
          y: drag.panY + event.clientY - drag.y,
        })
      }}
      onPointerUp={(event) => {
        dragRef.current = null
        event.currentTarget.releasePointerCapture(event.pointerId)
      }}
      onWheel={(event) => {
        event.preventDefault()
        setZoom(value => Math.min(2.2, Math.max(0.55, value + (event.deltaY < 0 ? 0.08 : -0.08))))
      }}
    >
      <svg width={size} height={size} style={{ overflow: 'visible' }}>
        <defs>
          <radialGradient id="orbital-core" cx="50%" cy="50%" r="50%">
            <stop offset="0%"   stopColor="rgba(230,92,0,0.3)" />
            <stop offset="60%"  stopColor="rgba(230,92,0,0.06)" />
            <stop offset="100%" stopColor="transparent" />
          </radialGradient>
          <filter id="orbital-glow">
            <feGaussianBlur stdDeviation="2.5" result="blur" />
            <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
          <filter id="node-glow">
            <feGaussianBlur stdDeviation="1.5" result="blur" />
            <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>

        <g transform={`translate(${pan.x}, ${pan.y}) translate(${cx}, ${cy}) scale(${zoom}) translate(${-cx}, ${-cy})`}>
          {/* ambient core glow */}
          <circle cx={cx} cy={cy} r={55} fill="url(#orbital-core)" />

          {/* orbit rings */}
          {ORBIT_CONFIG.map(({ radius, color, lineOpacity }, i) => (
            <g key={i}>
              <circle
                cx={cx} cy={cy} r={radius}
                fill="none"
                stroke={color}
                strokeWidth={0.75}
                strokeDasharray={i % 2 === 0 ? '4,6' : '1,8'}
                opacity={lineOpacity * 2}
              />
              {Array.from({ length: 36 }).map((_, ti) => {
                const a = (ti / 36) * Math.PI * 2
                const inner = radius - 3
                const outer = radius + 3
                return (
                  <line key={ti}
                    x1={cx + inner * Math.cos(a)} y1={cy + inner * Math.sin(a)}
                    x2={cx + outer * Math.cos(a)} y2={cy + outer * Math.sin(a)}
                    stroke={color} strokeWidth={0.5} opacity={lineOpacity}
                  />
                )
              })}
            </g>
          ))}

          {/* orbit rotation group */}
          <g transform={`rotate(${rotation}, ${cx}, ${cy})`}>
            {nodes.map(node => {
              if (node.angle === undefined || node.orbit === undefined) return null
              const { radius } = ORBIT_CONFIG[node.orbit] ?? DEFAULT_ORBIT_CONFIG
              const a = node.angle
              const x = cx + radius * Math.cos(a)
              const y = cy + radius * Math.sin(a)
              const r = nodeRadius(node.type)
              const color = nodeColor(node.type)
              const isHovered = hoveredId === node.id
              const isSelected = selectedId === node.id

              return (
                <g key={node.id}
                  transform={`rotate(${-rotation}, ${x}, ${y})`}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation()
                    setSelectedId(node.id)
                  }}
                  onMouseEnter={() => setHoveredId(node.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  style={{ cursor: 'pointer' }}
                >
                  <line
                    x1={cx} y1={cy} x2={x} y2={y}
                    stroke={color} strokeWidth={isSelected ? 0.9 : 0.5}
                    opacity={isHovered || isSelected ? 0.55 : 0.08}
                    style={{ transition: 'opacity 0.2s' }}
                  />

                  <circle cx={x} cy={y} r={r + (isSelected ? 5 : 2)} fill={color} opacity={isSelected ? 0.2 : 0.12} />
                  <circle cx={x} cy={y} r={r} fill={color} opacity={isSelected ? 1 : 0.85}
                    filter="url(#node-glow)"
                  />

                  {(isHovered || isSelected) && (
                    <g>
                      <rect
                        x={x + 8} y={y - 9}
                        width={Math.min(node.label.length * 5.5, 140) + 8}
                        height={16} rx={2}
                        fill="var(--app-bg-base, var(--bg-base))" stroke={color} strokeWidth={0.5}
                        opacity={0.92}
                      />
                      <text
                        x={x + 12} y={y + 1.5}
                        fontSize={7} fill={color}
                        fontFamily="var(--app-font-family)"
                        letterSpacing="0.05em"
                      >
                        {node.label.length > 24 ? node.label.slice(0, 22) + '..' : node.label}
                      </text>
                    </g>
                  )}
                </g>
              )
            })}
          </g>

          {/* crosshair at center */}
          {[
            { dx: -28, dy: 0 },
            { dx: 28, dy: 0 },
            { dx: 0, dy: -28 },
            { dx: 0, dy: 28 },
          ].map(({ dx, dy }, i) => (
            <line key={i}
              x1={cx + (dx > 0 ? 18 : dx < 0 ? -18 : 0)}
              y1={cy + (dy > 0 ? 18 : dy < 0 ? -18 : 0)}
              x2={cx + dx} y2={cy + dy}
              stroke="var(--accent-orange)" strokeWidth={0.8} opacity={0.5}
            />
          ))}

          {/* center core */}
          <circle cx={cx} cy={cy} r={18} fill="none"
            stroke="var(--accent-orange)" strokeWidth={1} opacity={0.3}
          />
          <circle cx={cx} cy={cy} r={12} fill="rgba(230,92,0,0.15)"
            stroke="var(--accent-orange)" strokeWidth={1} opacity={0.6}
          />
          <text
            x={cx} y={cy + 3.5}
            textAnchor="middle" fontSize={7}
            fill="var(--accent-orange)"
            fontFamily="var(--app-font-family)"
            letterSpacing="0"
            fontWeight={500}
          >
            {rootLabel}
          </text>

          {/* orbit direction arrows */}
          {ORBIT_CONFIG.slice(0, 2).map(({ radius, color }, i) => {
            const a = (i % 2 === 0 ? 1 : -1) * rotation * (Math.PI / 180) + Math.PI / 2
            const x = cx + radius * Math.cos(a)
            const y = cy + radius * Math.sin(a)
            return (
              <circle key={`dir-${i}`} cx={x} cy={y} r={2}
                fill={color} opacity={0.6}
              />
            )
          })}

          <text
            x={cx} y={cy + 30}
            textAnchor="middle" fontSize={6.5}
            fill="rgba(230,92,0,0.4)"
            fontFamily="var(--app-font-family)"
            letterSpacing="0.15em"
          >
            {t('progress.orbital.assetsCount', { count: nodes.length })}
          </text>
        </g>
      </svg>

      <div style={{
        position: 'absolute',
        top: 6,
        left: 6,
        display: 'flex',
        gap: 4,
        alignItems: 'center',
      }}>
        {[
          { label: '-', title: t('progress.orbital.zoomOut'), run: () => setZoom(value => Math.max(0.55, value - 0.15)) },
          { label: '+', title: t('progress.orbital.zoomIn'), run: () => setZoom(value => Math.min(2.2, value + 0.15)) },
          { label: '0', title: t('progress.orbital.resetView'), run: resetViewport },
        ].map(action => (
          <button
            key={action.title}
            type="button"
            title={action.title}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={action.run}
            style={{
              width: 24,
              height: 22,
              borderRadius: 4,
              border: '1px solid var(--border)',
              background: 'var(--app-bg-base, var(--bg-base))',
              color: 'var(--text-secondary)',
              cursor: 'pointer',
              fontFamily: 'inherit',
              fontSize: 9,
            }}
          >
            {action.label}
          </button>
        ))}
        <span style={{ fontSize: 7, color: 'var(--text-muted)', letterSpacing: '0.08em' }}>
          {Math.round(zoom * 100)}%
        </span>
      </div>

      {selectedNode && (
        <div
          onPointerDown={(event) => event.stopPropagation()}
          style={{
            position: 'absolute',
            top: 36,
            left: 6,
            width: 176,
            border: '1px solid var(--border)',
            borderRadius: 6,
            background: 'color-mix(in srgb, var(--app-bg-base, var(--bg-base)) 94%, transparent)',
            padding: 10,
            boxShadow: '0 14px 36px rgba(0,0,0,0.36)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontSize: 8, color: nodeColor(selectedNode.type), letterSpacing: '0.14em', textTransform: 'uppercase' }}>
              {selectedNode.rawType || selectedNode.type}
            </span>
            <button
              type="button"
              aria-label={t('progress.orbital.closeDetails')}
              onClick={() => setSelectedId(null)}
              style={{ border: 'none', background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 10 }}
            >
              x
            </button>
          </div>
          <div title={selectedNode.label} style={{
            marginTop: 7,
            color: 'var(--text-primary)',
            fontSize: 9,
            lineHeight: 1.4,
            overflowWrap: 'anywhere',
          }}>
            {selectedNode.label}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, marginTop: 10 }}>
            <div>
              <div style={{ fontSize: 6.5, color: 'var(--text-muted)', letterSpacing: '0.12em' }}>{t('progress.orbital.criticality')}</div>
              <div style={{ fontSize: 9, color: 'var(--text-secondary)' }}>{selectedNode.criticality ?? '-'}</div>
            </div>
            <div>
              <div style={{ fontSize: 6.5, color: 'var(--text-muted)', letterSpacing: '0.12em' }}>{t('progress.orbital.scope')}</div>
              <div style={{ fontSize: 9, color: selectedNode.inScope === false ? 'var(--medium)' : 'var(--accent-teal)' }}>
                {selectedNode.inScope === false ? t('progress.orbital.outOfScope') : t('progress.orbital.inScope')}
              </div>
            </div>
          </div>
          {(selectedNode.firstSeen || selectedNode.lastSeen) && (
            <div style={{ marginTop: 9, fontSize: 7, color: 'var(--text-muted)', lineHeight: 1.5 }}>
              {selectedNode.firstSeen && <div>{t('progress.orbital.firstSeen', { time: fmtTime(selectedNode.firstSeen, locale) })}</div>}
              {selectedNode.lastSeen && <div>{t('progress.orbital.lastSeen', { time: fmtTime(selectedNode.lastSeen, locale) })}</div>}
            </div>
          )}
        </div>
      )}

      {/* orbit labels */}
      <div style={{
        position: 'absolute', bottom: 4, left: 0, right: 0,
        display: 'flex', justifyContent: 'center', gap: 8, flexWrap: 'wrap', padding: '0 8px',
      }}>
        {legend.slice(0, 6).map(([label, { color, count }]) => (
          <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <div style={{ width: 4, height: 4, borderRadius: '50%', background: color }} />
            <span style={{ fontSize: 6.5, color: 'var(--text-muted)', opacity: 0.7, letterSpacing: '0.12em', textTransform: 'uppercase' }}>
              {label} {count}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
