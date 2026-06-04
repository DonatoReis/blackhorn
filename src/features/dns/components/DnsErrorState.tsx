import { useTranslation } from "react-i18next";

interface DnsErrorStateProps {
  message: string;
}

export function DnsErrorState({ message }: DnsErrorStateProps) {
  const { t } = useTranslation("dns");
  return (
    <div
      role="alert"
      style={{
        minHeight: 160,
        border: "1px solid color-mix(in srgb, var(--critical) 34%, var(--border))",
        borderRadius: 8,
        background: "color-mix(in srgb, var(--critical) 5%, var(--app-bg-surface, var(--bg-surface)))",
        padding: 18,
        display: "grid",
        gap: 10,
        alignContent: "center",
      }}
    >
      <div style={{
        color: "var(--critical)",
        fontSize: 10,
        letterSpacing: "0.18em",
        textTransform: "uppercase",
        fontWeight: 700,
      }}>
        {t("error.title")}
      </div>
      <div style={{
        color: "var(--text-primary)",
        fontSize: 12,
        lineHeight: 1.6,
      }}>
        {message || t("error.fallback")}
      </div>
      <div style={{
        color: "var(--text-muted)",
        fontSize: 10,
        lineHeight: 1.6,
      }}>
        {t("error.hint")}
      </div>
    </div>
  );
}
