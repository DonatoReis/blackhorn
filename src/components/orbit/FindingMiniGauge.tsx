import { SEV_COLORS, type Severity } from '../../screens/findingsModel'

export function FindingMiniGauge({ value, severity }: { value: number; severity: Severity }) {
  const v = Math.max(0, Math.min(10, Number.isFinite(value) ? value : 0))
  const color = SEV_COLORS[severity].text
  const r = 12
  const cx = 16
  const cy = 16
  const circ = 2 * Math.PI * r
  const dash = (v / 10) * circ * 0.75

  return (
    <div style={{ position: 'relative', width: 32, height: 32 }}>
      <svg width={32} height={32}>
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill="none"
          stroke="var(--border)"
          strokeWidth={2.5}
          strokeDasharray={`${circ * 0.75} ${circ * 0.25}`}
          strokeDashoffset={circ * 0.375}
          strokeLinecap="round"
          transform={`rotate(135 ${cx} ${cy})`}
        />
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={2.5}
          strokeDasharray={`${dash} ${circ - dash + circ * 0.25}`}
          strokeDashoffset={circ * 0.375}
          strokeLinecap="round"
          transform={`rotate(135 ${cx} ${cy})`}
        />
      </svg>
      <div style={{
        position: 'absolute', inset: 0, display: 'flex', alignItems: 'center',
        justifyContent: 'center', fontSize: 8, fontWeight: 500, color,
      }}>{v.toFixed(1).replace('.0', '')}</div>
    </div>
  )
}
