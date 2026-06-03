import { memo } from 'react'
import { fmtDuration, getModuleStatusColor, moduleShortName } from './observabilityModel'

interface BarProps {
  value: number
  max: number
  color: string
}

interface StatProps {
  label: string
  value: string | number
  color?: string
  sub?: string
}

interface SparklineProps {
  data: number[]
  color?: string
  height?: number
  fill?: boolean
}

interface MiniBarChartProps {
  buckets: [string, number][]
  color?: string
  height?: number
}

interface GanttRowProps {
  name: string
  startMs: number
  durationMs: number
  totalMs: number
  status: string
}

export const Bar = memo(function Bar({ value, max, color }: BarProps) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0
  return (
    <div style={{ flex: 1, height: 3, background: 'var(--app-bg-muted, var(--bg-muted))', borderRadius: 2, overflow: 'hidden' }}>
      <div style={{
        height: '100%',
        width: `${pct}%`,
        background: color,
        boxShadow: `0 0 4px ${color}`,
        borderRadius: 2,
        transition: 'width 0.4s ease-out',
      }} />
    </div>
  )
})

export const Stat = memo(function Stat({
  label,
  value,
  color = 'var(--text-primary)',
  sub,
}: StatProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      <div style={{ fontSize: 16, fontWeight: 600, color, letterSpacing: '-0.01em', lineHeight: 1 }}>
        {value}
      </div>
      <div style={{ fontSize: 7.5, letterSpacing: '0.15em', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
        {label}
      </div>
      {sub && <div style={{ fontSize: 7, color: 'var(--text-muted)' }}>{sub}</div>}
    </div>
  )
})

export const Sparkline = memo(function Sparkline({
  data,
  color = 'var(--accent-teal)',
  height = 40,
  fill = true,
}: SparklineProps) {
  if (data.length < 2) return null
  const max = Math.max(...data, 1)
  const width = 200
  const step = width / (data.length - 1)
  const points = data.map((value, index) => `${index * step},${height - (value / max) * (height - 2) - 1}`)
  const path = `M${points.join('L')}`
  const fillPath = `${path}L${(data.length - 1) * step},${height}L0,${height}Z`

  return (
    <svg viewBox={`0 0 ${width} ${height}`} style={{ width: '100%', height, display: 'block' }} preserveAspectRatio="none">
      {fill && <path d={fillPath} fill={color} opacity={0.12} />}
      <path d={path} stroke={color} strokeWidth={1.5} fill="none" />
    </svg>
  )
})

export const MiniBarChart = memo(function MiniBarChart({
  buckets,
  color = 'var(--accent-teal)',
  height = 80,
}: MiniBarChartProps) {
  if (buckets.length === 0) return null
  const max = Math.max(...buckets.map(([, value]) => value), 1)
  return (
    <div style={{
      height,
      display: 'grid',
      gridTemplateColumns: `repeat(${buckets.length}, minmax(8px, 1fr))`,
      alignItems: 'end',
      gap: 3,
      borderBottom: '1px solid var(--border)',
      paddingBottom: 4,
    }}>
      {buckets.map(([label, value]) => (
        <div key={label} title={`${label} · ${value}`} style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'flex-end',
          gap: 3,
          minWidth: 0,
          height: '100%',
        }}>
          <div style={{
            width: '100%',
            minHeight: 2,
            height: `${Math.max(4, (value / max) * (height - 18))}px`,
            borderRadius: 2,
            background: color,
            boxShadow: `0 0 6px ${color}44`,
          }} />
          <span style={{ fontSize: 5.5, color: 'var(--text-muted)', writingMode: 'vertical-rl', height: 16, overflow: 'hidden' }}>
            {label}
          </span>
        </div>
      ))}
    </div>
  )
})

export const GanttRow = memo(function GanttRow({
  name,
  startMs,
  durationMs,
  totalMs,
  status,
}: GanttRowProps) {
  const left = totalMs > 0 ? (startMs / totalMs) * 100 : 0
  const width = totalMs > 0 ? Math.max(0.5, (durationMs / totalMs) * 100) : 0
  const color = getModuleStatusColor(status)

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 18 }}>
      <span style={{
        fontSize: 7.5,
        color: 'var(--text-secondary)',
        width: 80,
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
        flexShrink: 0,
      }}>
        {moduleShortName(name)}
      </span>
      <div style={{ flex: 1, height: 8, background: 'var(--app-bg-muted, var(--bg-muted))', borderRadius: 2, position: 'relative', overflow: 'hidden' }}>
        <div style={{
          position: 'absolute',
          left: `${left}%`,
          width: `${width}%`,
          height: '100%',
          background: color,
          boxShadow: `0 0 4px ${color}66`,
          borderRadius: 2,
          minWidth: 2,
        }} />
      </div>
      <span style={{ fontSize: 7, color: 'var(--text-muted)', width: 36, textAlign: 'right', flexShrink: 0 }}>
        {fmtDuration(durationMs)}
      </span>
    </div>
  )
})
