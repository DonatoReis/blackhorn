interface ScanPercentDialProps {
  value: number
  complete: boolean
  label: string
}

export function ScanPercentDial({ value, complete, label }: ScanPercentDialProps) {
  const pct = Math.round(Math.max(0, Math.min(100, value)))
  const size = 124
  const center = size / 2
  const tickCount = 52
  const activeTicks = Math.round((pct / 100) * tickCount)
  const ticks = Array.from({ length: tickCount }, (_, index) => {
    const angle = (index / tickCount) * Math.PI * 2 - Math.PI / 2
    const major = index % 4 === 0
    const inner = major ? 51 : 55
    const outer = 63
    const active = index < activeTicks
    return {
      active,
      x1: center + Math.cos(angle) * inner,
      y1: center + Math.sin(angle) * inner,
      x2: center + Math.cos(angle) * outer,
      y2: center + Math.sin(angle) * outer,
      width: major ? 2 : 1.4,
    }
  })

  return (
    <div style={{
      width: size,
      height: size,
      maxWidth: size,
      maxHeight: size,
      position: 'relative',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
      overflow: 'hidden',
      contain: 'layout paint size',
      isolation: 'isolate',
    }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ position: 'absolute', inset: 0 }}>
        {ticks.map((tick, index) => (
          <line
            key={index}
            x1={tick.x1}
            y1={tick.y1}
            x2={tick.x2}
            y2={tick.y2}
            stroke={tick.active ? 'var(--accent-teal)' : 'rgba(139,152,168,0.22)'}
            strokeWidth={tick.width}
            strokeLinecap="round"
            style={{ filter: tick.active && !complete ? 'drop-shadow(0 0 4px var(--accent-teal))' : 'none' }}
          />
        ))}
        <circle
          cx={center}
          cy={center}
          r={41}
          fill="rgba(0,0,0,0.1)"
          stroke="rgba(139,152,168,0.24)"
          strokeWidth={2}
        />
      </svg>
      <div style={{
        width: 82,
        height: 82,
        borderRadius: '50%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
        zIndex: 1,
      }}>
        <div style={{
          color: 'var(--accent-teal)',
          fontSize: 18,
          fontWeight: 700,
          lineHeight: 1,
        }}>
          {pct}%
        </div>
        <div style={{
          marginTop: 6,
          color: 'var(--text-muted)',
          fontSize: 9,
          letterSpacing: '0.15em',
          textTransform: 'uppercase',
        }}>
          {label}
        </div>
      </div>
    </div>
  )
}
