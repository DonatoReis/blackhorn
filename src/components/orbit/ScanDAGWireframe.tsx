import React, { useMemo } from 'react'

interface WireframeModule {
  id: string
  name: string
  category: string
  intensity: string
  stage: number
  status?: 'pending' | 'running' | 'done' | 'failed' | 'skipped'
}

interface ScanDAGWireframeProps {
  modules: WireframeModule[]
  width?: number
  height?: number
}

const STAGE_LABELS: Record<number, string> = {
  0: 'PASSIVE RECON',
  1: 'ACTIVE PROBING',
  2: 'FINGERPRINTING',
  3: 'WEB CRAWLING',
  4: 'VULN SCANNING',
}

const INTENSITY_COLORS: Record<string, string> = {
  PASSIVE:    'var(--accent-teal)',
  SAFE:       'var(--accent-teal)',
  STANDARD:   'var(--medium)',
  AGGRESSIVE: 'var(--accent-orange)',
}

const STATUS_FILL: Record<string, string> = {
  running: 'rgba(0,200,204,0.15)',
  done:    'rgba(0,200,204,0.06)',
  failed:  'rgba(255,59,48,0.1)',
  skipped: 'var(--app-bg-muted, var(--bg-muted))',
  pending: 'var(--app-bg-elevated, var(--bg-elevated))',
}

const STATUS_STROKE: Record<string, string> = {
  running: 'rgba(0,200,204,0.7)',
  done:    'rgba(0,200,204,0.3)',
  failed:  'rgba(255,59,48,0.5)',
  skipped: 'var(--border)',
  pending: 'var(--border-active)',
}

export function ScanDAGWireframe({ modules, width = 700, height = 420 }: ScanDAGWireframeProps) {
  const stages = useMemo(() => {
    const map: Record<number, WireframeModule[]> = {}
    for (const m of modules) {
      const bucket = map[m.stage] ?? []
      bucket.push(m)
      map[m.stage] = bucket
    }
    return Object.entries(map)
      .sort(([a], [b]) => Number(a) - Number(b))
      .map(([s, mods]) => ({ stage: Number(s), mods }))
  }, [modules])

  if (stages.length === 0) return null

  const PAD = 32
  const stageW = (width - PAD * 2) / Math.max(stages.length, 1)
  const nodeH = 36
  const nodeW = stageW * 0.78
  const stageGap = stageW * 0.22

  // compute node positions
  type NodePos = WireframeModule & { x: number; y: number; w: number; h: number }
  const positioned: NodePos[] = []

  for (let si = 0; si < stages.length; si++) {
    const stageInfo = stages[si]
    if (!stageInfo) continue
    const { mods } = stageInfo
    const colX = PAD + si * stageW + stageGap / 2
    const totalH = mods.length * nodeH + (mods.length - 1) * 6
    const startY = (height - totalH) / 2

    for (let mi = 0; mi < mods.length; mi++) {
      const mod = mods[mi]
      if (!mod) continue
      positioned.push({
        ...mod,
        x: colX,
        y: startY + mi * (nodeH + 6),
        w: nodeW,
        h: nodeH,
      })
    }
  }

  // edges: connect last node of stage N to first node of stage N+1
  const edges: Array<{ x1: number; y1: number; x2: number; y2: number; color: string }> = []
  for (let si = 0; si < stages.length - 1; si++) {
    const fromStage = stages[si]
    const toStage = stages[si + 1]
    if (!fromStage || !toStage) continue
    const fromMods = positioned.filter(p => p.stage === fromStage.stage)
    const toMods   = positioned.filter(p => p.stage === toStage.stage)
    if (!fromMods.length || !toMods.length) continue

    const fromCenterY = fromMods.reduce((s, m) => s + m.y + m.h / 2, 0) / fromMods.length
    const toCenterY   = toMods.reduce((s, m) => s + m.y + m.h / 2, 0) / toMods.length

    const fromFirst = fromMods[0]
    const toFirst = toMods[0]
    if (!fromFirst || !toFirst) continue
    const fromX = fromFirst.x + fromFirst.w
    const toX   = toFirst.x

    edges.push({
      x1: fromX, y1: fromCenterY,
      x2: toX,   y2: toCenterY,
      color: 'var(--accent-teal-dim)',
    })
  }

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      style={{ overflow: 'visible' }}
    >
      <defs>
        <filter id="dag-glow">
          <feGaussianBlur stdDeviation="1.5" result="blur" />
          <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
        <marker id="dag-arrow" markerWidth="6" markerHeight="6"
          refX="5" refY="3" orient="auto">
          <path d="M0,0 L0,6 L6,3 Z" fill="var(--accent-teal-dim)" />
        </marker>
      </defs>

      {/* background grid */}
      {Array.from({ length: 20 }).map((_, i) => (
        <line key={`hg-${i}`}
          x1={0} y1={i * (height / 20)}
          x2={width} y2={i * (height / 20)}
          stroke="var(--border)" strokeWidth={0.5} opacity={0.22}
        />
      ))}
      {Array.from({ length: 28 }).map((_, i) => (
        <line key={`vg-${i}`}
          x1={i * (width / 28)} y1={0}
          x2={i * (width / 28)} y2={height}
          stroke="var(--border)" strokeWidth={0.5} opacity={0.22}
        />
      ))}

      {/* stage column labels + vertical guide */}
      {stages.map(({ stage }, si) => {
        const colX = PAD + si * stageW + stageGap / 2 + nodeW / 2
        return (
          <g key={`stage-${stage}`}>
            <line
              x1={colX} y1={12}
              x2={colX} y2={height - 12}
              stroke="var(--accent-teal-dim)"
              opacity={0.12}
              strokeWidth={1}
              strokeDasharray="3,6"
            />
            <text
              x={colX} y={14}
              textAnchor="middle"
              fontSize={7} fontFamily="var(--app-font-family)"
              letterSpacing="0.18em" fill="var(--accent-teal)"
              opacity={0.45}
            >
              {STAGE_LABELS[stage] ?? `STAGE ${stage}`}
            </text>

            {/* crosshair corners */}
            {[
              { dx: -1, dy: -1 },
              { dx: 1, dy: -1 },
              { dx: -1, dy: 1 },
              { dx: 1, dy: 1 },
            ].map(({ dx, dy }, i) => {
              const bx = colX - nodeW / 2 - stageGap / 2
              const by = 24
              return (
                <g key={i} transform={`translate(${bx + (dx > 0 ? nodeW + stageGap - 10 : 2)}, ${by + (dy > 0 ? height - 36 : 2)})`}>
                  <line x1={0} y1={0} x2={dx * 8} y2={0} stroke="var(--accent-teal-dim)" strokeWidth={0.8} opacity={0.35} />
                  <line x1={0} y1={0} x2={0} y2={dy * 8} stroke="var(--accent-teal-dim)" strokeWidth={0.8} opacity={0.35} />
                </g>
              )
            })}
          </g>
        )
      })}

      {/* edges */}
      {edges.map((e, i) => {
        const midX = (e.x1 + e.x2) / 2
        return (
          <path key={i}
            d={`M${e.x1},${e.y1} C${midX},${e.y1} ${midX},${e.y2} ${e.x2},${e.y2}`}
            fill="none"
            stroke={e.color}
            strokeWidth={1}
            opacity={0.45}
            strokeDasharray="4,4"
            markerEnd="url(#dag-arrow)"
          />
        )
      })}

      {/* nodes */}
      {positioned.map(node => {
        const color = INTENSITY_COLORS[node.intensity.toUpperCase()] ?? 'var(--info)'
        const fill  = STATUS_FILL[node.status ?? 'pending']
        const stroke = STATUS_STROKE[node.status ?? 'pending']
        const isRunning = node.status === 'running'
        const isDone = node.status === 'done'
        const isSkipped = node.status === 'skipped'

        const truncName = node.name.length > 14 ? node.name.slice(0, 12) + '..' : node.name

        return (
          <g key={node.id} filter={isRunning ? 'url(#dag-glow)' : undefined}>
            {/* callout line */}
            <line
              x1={node.x + node.w / 2}
              y1={node.y}
              x2={node.x + node.w / 2}
              y2={node.y - 10}
              stroke="var(--accent-teal-dim)"
              opacity={0.28}
              strokeWidth={0.5}
            />
            <circle
              cx={node.x + node.w / 2}
              cy={node.y - 12}
              r={1.5}
              fill="var(--accent-teal-dim)"
              opacity={0.45}
            />

            {/* module card */}
            <rect
              x={node.x} y={node.y}
              width={node.w} height={node.h}
              rx={4}
              fill={fill}
              stroke={isRunning ? color : stroke}
              strokeWidth={isRunning ? 1.2 : 0.7}
            />

            {/* active scan line */}
            {isRunning && (
              <rect
                x={node.x} y={node.y}
                width={4} height={node.h}
                rx={4}
                fill={color}
                opacity={0.7}
              />
            )}

            {/* done check */}
            {isDone && (
              <text
                x={node.x + node.w - 10}
                y={node.y + node.h / 2 + 3}
                fontSize={8} fill="var(--accent-teal)"
                fontFamily="var(--app-font-family)"
                opacity={0.6}
              >✓</text>
            )}

            {/* skipped */}
            {isSkipped && (
              <text
                x={node.x + node.w - 12}
                y={node.y + node.h / 2 + 3}
                fontSize={8} fill="var(--text-muted)"
                fontFamily="var(--app-font-family)"
                opacity={0.7}
              >⊘</text>
            )}

            {/* intensity dot */}
            <circle
              cx={node.x + 10}
              cy={node.y + node.h / 2}
              r={3}
              fill={color}
              opacity={isSkipped ? 0.2 : 0.7}
            />

            {/* module name */}
            <text
              x={node.x + 20}
              y={node.y + node.h / 2 - 3}
              fontSize={8.5} fontFamily="var(--app-font-family)"
              fontWeight={isRunning ? 600 : 400}
              fill={isSkipped ? 'var(--text-muted)'
                : isRunning ? 'var(--text-primary)'
                : isDone ? 'var(--text-secondary)'
                : 'var(--text-secondary)'}
              opacity={isSkipped ? 0.6 : isDone ? 0.72 : 1}
              letterSpacing="0.02em"
            >
              {truncName}
            </text>

            {/* category */}
            <text
              x={node.x + 20}
              y={node.y + node.h / 2 + 9}
              fontSize={6.5} fontFamily="var(--app-font-family)"
              fill={isSkipped ? 'var(--text-muted)' : 'var(--text-secondary)'}
              opacity={isSkipped ? 0.45 : 0.72}
              letterSpacing="0.1em"
            >
              {node.category.toUpperCase().slice(0, 16)}
            </text>

            {/* intensity badge (right) */}
            <text
              x={node.x + node.w - 6}
              y={node.y + 11}
              textAnchor="end"
              fontSize={6} fontFamily="var(--app-font-family)"
              fill={isSkipped ? 'var(--text-muted)' : color}
              letterSpacing="0.12em"
              opacity={0.7}
            >
              {node.intensity.toUpperCase().slice(0, 7)}
            </text>
          </g>
        )
      })}

      {/* corner frame */}
      {[
        { fx: 0, fy: 0, dx: 1, dy: 1 },
        { fx: 1, fy: 0, dx: -1, dy: 1 },
        { fx: 0, fy: 1, dx: 1, dy: -1 },
        { fx: 1, fy: 1, dx: -1, dy: -1 },
      ].map(({ fx, fy, dx, dy }, i) => (
        <g key={`frame-${i}`}>
          <line
            x1={fx*width + 1} y1={fy*height + 1}
            x2={fx*width + dx*16} y2={fy*height + 1}
            stroke="var(--accent-teal-dim)" strokeWidth={1} opacity={0.5}
          />
          <line
            x1={fx*width + 1} y1={fy*height + 1}
            x2={fx*width + 1} y2={fy*height + dy*16}
            stroke="var(--accent-teal-dim)" strokeWidth={1} opacity={0.5}
          />
        </g>
      ))}
    </svg>
  )
}
