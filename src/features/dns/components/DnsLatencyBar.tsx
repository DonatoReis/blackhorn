interface DnsLatencyBarProps {
  value: number;
  max: number;
  compact?: boolean;
}

export function DnsLatencyBar({ value, max, compact = false }: DnsLatencyBarProps) {
  const pct = Math.max(4, Math.min(100, max > 0 ? value / max * 100 : 0));
  return (
    <div style={{
      width: "100%",
      minWidth: compact ? 92 : 90,
      height: compact ? 6 : 8,
      borderRadius: 999,
      background: "color-mix(in srgb, var(--app-bg-muted, var(--bg-muted)) 82%, transparent)",
      overflow: "hidden",
    }}>
      <div style={{
        width: `${pct}%`,
        height: "100%",
        borderRadius: 999,
        background: "linear-gradient(90deg, var(--accent-teal), var(--accent-orange))",
      }} />
    </div>
  );
}
