import { QUICK_DNS_DOMAINS } from "../utils";

interface DnsQuickChipsProps {
  disabled: boolean;
  onSelect: (domain: string) => void;
}

export function DnsQuickChips({ disabled, onSelect }: DnsQuickChipsProps) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>
      {QUICK_DNS_DOMAINS.map(domain => (
        <button
          key={domain}
          type="button"
          disabled={disabled}
          onClick={() => onSelect(domain)}
          style={{
            minHeight: 26,
            padding: "0 11px",
            borderRadius: 999,
            border: "1px solid var(--border)",
            background: "color-mix(in srgb, var(--app-bg-elevated, var(--bg-elevated)) 82%, transparent)",
            color: "color-mix(in srgb, var(--text-secondary) 82%, var(--text-primary))",
            cursor: disabled ? "not-allowed" : "pointer",
            fontSize: 9,
            letterSpacing: "0.06em",
          }}
        >
          {domain}
        </button>
      ))}
    </div>
  );
}
