import React from 'react'

interface ArcGaugeProps {
  value: number        // 0–100
  size?: number        // px
  strokeWidth?: number
  openAngle?: number   // graus que ficam "abertos" embaixo (0 = círculo completo)
  color?: string
  showTicks?: boolean
  tickCount?: number
  label?: string
  sublabel?: string
  showValue?: boolean
}

export function ArcGauge({
  value,
  size = 160,
  strokeWidth = 2,
  openAngle = 60,
  color = 'var(--accent-teal)',
  showTicks = true,
  tickCount = 36,
  label,
  sublabel,
  showValue = true,
}: ArcGaugeProps) {
  const normalizedValue = Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0
  const cx = size / 2
  const cy = size / 2
  const r = size / 2 - strokeWidth * 2 - 8

  // arco começa em (270 - openAngle/2) e vai até (270 + openAngle/2) — o gap fica embaixo
  const startDeg = 270 - openAngle / 2 + openAngle / 2  // = 270
  const gapHalf = openAngle / 2
  const arcStartDeg = 270 + gapHalf      // ângulo onde o arco começa (depois do gap)
  const arcEndDeg   = 270 - gapHalf + 360 // ângulo onde o arco termina

  const totalArcDeg = 360 - openAngle

  function polar(deg: number, radius: number) {
    const rad = (deg - 90) * (Math.PI / 180)
    return {
      x: cx + radius * Math.cos(rad),
      y: cy + radius * Math.sin(rad),
    }
  }

  function describeArc(startDeg: number, endDeg: number, radius: number) {
    const s = polar(startDeg, radius)
    const e = polar(endDeg, radius)
    const large = (endDeg - startDeg) % 360 > 180 ? 1 : 0
    return `M ${s.x} ${s.y} A ${radius} ${radius} 0 ${large} 1 ${e.x} ${e.y}`
  }

  // arco de fundo: de arcStartDeg até arcStartDeg + totalArcDeg
  const bgStart = arcStartDeg
  const bgEnd   = arcStartDeg + totalArcDeg

  // arco de progresso
  const progressEnd = arcStartDeg + (totalArcDeg * normalizedValue) / 100

  // ticks ao redor
  const tickInner = r + 6
  const tickOuter = r + 12

  const ticks = showTicks ? Array.from({ length: tickCount }, (_, i) => {
    const deg = arcStartDeg + (totalArcDeg / (tickCount - 1)) * i
    const inner = polar(deg, tickInner)
    const outer = polar(deg, tickOuter + (i % 3 === 0 ? 3 : 0))
    const isMajor = i % 3 === 0
    const isActive = deg <= progressEnd
    return { inner, outer, isMajor, isActive, deg }
  }) : []

  // marcador (dot) na ponta do progresso
  const markerPos = polar(progressEnd, r)

  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size}>
        {/* ticks */}
        {ticks.map((t, i) => (
          <line
            key={i}
            x1={t.inner.x} y1={t.inner.y}
            x2={t.outer.x} y2={t.outer.y}
            stroke={t.isActive ? color : 'var(--border-active)'}
            opacity={t.isActive ? 1 : 0.55}
            strokeWidth={t.isMajor ? 1.5 : 0.8}
            strokeLinecap="round"
          />
        ))}

        {/* arco fundo */}
        <path
          d={describeArc(bgStart, bgEnd, r)}
          fill="none"
          stroke="var(--border)"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
        />

        {/* arco progresso */}
        {normalizedValue > 0 && (
          <path
            d={describeArc(bgStart, progressEnd, r)}
            fill="none"
            stroke={color}
            strokeWidth={strokeWidth + 0.5}
            strokeLinecap="round"
            style={{ filter: `drop-shadow(0 0 4px ${color})` }}
          />
        )}

        {/* marcador */}
        {normalizedValue > 0 && (
          <circle
            cx={markerPos.x} cy={markerPos.y} r={3}
            fill={color}
            style={{ filter: `drop-shadow(0 0 6px ${color})` }}
          />
        )}
      </svg>

      {/* conteúdo central */}
      <div style={{
        position: 'absolute', inset: 0,
        display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center',
        gap: 2,
      }}>
        {showValue && (
          <span style={{
            fontFamily: 'inherit',
            fontSize: size * 0.18,
            fontWeight: 500,
            color: color,
            lineHeight: 1,
          }}>
            {Math.round(normalizedValue)}%
          </span>
        )}
        {label && (
          <span style={{
            fontFamily: 'inherit',
            fontSize: 9,
            fontWeight: 400,
            color: 'var(--text-secondary)',
            letterSpacing: '0.1em',
            textTransform: 'uppercase',
          }}>{label}</span>
        )}
        {sublabel && (
          <span style={{
            fontFamily: 'inherit',
            fontSize: 9,
            color: 'var(--text-muted)',
          }}>{sublabel}</span>
        )}
      </div>
    </div>
  )
}
