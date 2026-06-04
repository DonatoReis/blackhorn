import { useTranslation } from "react-i18next";

interface DnsEmptyStateProps {
  loading?: boolean;
}

export function DnsEmptyState({ loading = false }: DnsEmptyStateProps) {
  const { t } = useTranslation("dns");
  return (
    <div
      role={loading ? "status" : "note"}
      aria-live={loading ? "polite" : undefined}
      style={{
        minHeight: 220,
        border: "1px dashed var(--border)",
        borderRadius: 8,
        background: "color-mix(in srgb, var(--app-bg-elevated, var(--bg-elevated)) 74%, transparent)",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 12,
        textAlign: "center",
        padding: 24,
      }}
    >
      <div style={{
        width: 44,
        height: 44,
        borderRadius: "50%",
        border: "1px solid color-mix(in srgb, var(--accent-teal) 32%, var(--border))",
        color: "var(--accent-teal)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: 20,
        animation: loading ? "pulse-dot 1.6s ease-in-out infinite" : undefined,
      }}>
        {loading ? "…" : "⌁"}
      </div>
      <div style={{
        color: "var(--text-primary)",
        fontSize: 12,
        letterSpacing: "0.08em",
      }}>
        {loading ? t("loading.title") : t("empty.title")}
      </div>
      <div style={{
        maxWidth: 560,
        color: "var(--text-muted)",
        fontSize: 10,
        lineHeight: 1.6,
      }}>
        {loading ? t("loading.description") : t("empty.description")}
      </div>
    </div>
  );
}
