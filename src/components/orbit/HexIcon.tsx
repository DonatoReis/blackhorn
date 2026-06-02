import React from 'react'

interface HexIconProps {
  size?: number
  color?: string
  borderColor?: string
  active?: boolean
  children?: React.ReactNode
  glow?: boolean
}

export function HexIcon({ size = 28, color = '#1a1d22', borderColor = '#3d4047', active, children, glow }: HexIconProps) {
  const s = size
  // hexágono flat-top
  const points = Array.from({ length: 6 }, (_, i) => {
    const a = (i * 60 - 30) * Math.PI / 180
    return `${s/2 + (s/2-1.5)*Math.cos(a)},${s/2 + (s/2-1.5)*Math.sin(a)}`
  }).join(' ')

  return (
    <div style={{ position: 'relative', width: s, height: s, flexShrink: 0 }}>
      <svg width={s} height={s} style={{ position: 'absolute', inset: 0 }}>
        <polygon
          points={points}
          fill={active ? 'rgba(230,92,0,0.15)' : color}
          stroke={active ? 'var(--accent-orange)' : borderColor}
          strokeWidth={1}
          style={glow ? { filter: 'drop-shadow(0 0 4px var(--accent-orange))' } : undefined}
        />
      </svg>
      <div style={{
        position: 'absolute', inset: 0,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: s * 0.32,
        color: active ? 'var(--accent-orange)' : 'var(--text-secondary)',
      }}>
        {children}
      </div>
    </div>
  )
}
