import type React from "react";
import { useTranslation } from "react-i18next";
import type { DnsMode } from "../types";

const TABS: Array<{ id: DnsMode; icon: React.ReactNode }> = [
  { id: "udp_scan", icon: <ScanIcon /> },
  { id: "performance", icon: <PerformanceIcon /> },
  { id: "udp_dot", icon: <DotIcon /> },
];

interface DnsTabsProps {
  active: DnsMode;
  disabled: boolean;
  onChange: (mode: DnsMode) => void;
}

export function DnsTabs({ active, disabled, onChange }: DnsTabsProps) {
  const { t } = useTranslation("dns");
  return (
    <div
      role="tablist"
      aria-label={t("tabs.aria")}
      style={{
        display: "flex",
        gap: 8,
        flexWrap: "wrap",
      }}
    >
      {TABS.map(tab => {
        const selected = active === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={selected}
            disabled={disabled}
            onClick={() => onChange(tab.id)}
            style={{
              minHeight: 38,
              padding: "0 15px",
              borderRadius: 8,
              border: `1px solid ${selected ? "color-mix(in srgb, var(--accent-orange) 42%, var(--border))" : "var(--border)"}`,
              background: selected
                ? "color-mix(in srgb, var(--accent-orange) 12%, var(--app-bg-elevated, var(--bg-elevated)))"
                : "color-mix(in srgb, var(--app-bg-surface, var(--bg-surface)) 78%, transparent)",
              color: selected ? "var(--accent-orange)" : "var(--text-secondary)",
              cursor: disabled ? "not-allowed" : "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: 9,
              fontSize: 11,
              fontWeight: selected ? 700 : 600,
              letterSpacing: "0.04em",
              boxShadow: selected ? "0 4px 10px color-mix(in srgb, var(--accent-orange) 8%, transparent)" : "none",
              transition: "background 0.16s ease, border-color 0.16s ease, color 0.16s ease, box-shadow 0.16s ease",
            }}
          >
            <span aria-hidden="true" style={{ display: "inline-flex", color: "currentColor" }}>
              {tab.icon}
            </span>
            {t(`tabs.${tab.id}`)}
          </button>
        );
      })}
    </div>
  );
}

function ScanIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 1.5 13.6 4.8v6.4L8 14.5l-5.6-3.3V4.8L8 1.5Z" stroke="currentColor" strokeWidth="1.4" />
      <path d="M8 5.1v5.8M5.1 8h5.8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" opacity="0.72" />
    </svg>
  );
}

function PerformanceIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M2.4 11.8h11.2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" opacity="0.45" />
      <path d="M4 10V7.8M8 10V4.4M12 10V6.1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function DotIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 1.8 12.8 4v3.7c0 3-1.9 5.1-4.8 6.5-2.9-1.4-4.8-3.5-4.8-6.5V4L8 1.8Z" stroke="currentColor" strokeWidth="1.35" />
      <path d="M6 8h4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" opacity="0.72" />
    </svg>
  );
}
