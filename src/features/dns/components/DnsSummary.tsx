import { useTranslation } from "react-i18next";
import type { DnsResponse } from "../types";
import { formatMs } from "../utils";

interface DnsSummaryProps {
  result: DnsResponse;
}

export function DnsSummary({ result }: DnsSummaryProps) {
  const { t } = useTranslation("dns");
  const summary = result.summary;
  const stats = [
    { key: "servers", value: summary.total, tone: "primary" },
    { key: "success", value: summary.success, tone: "success" },
    { key: "timeout", value: summary.timeout, tone: "muted" },
    { key: "noResponse", value: summary.noResponse, tone: "muted" },
    { key: "divergent", value: summary.divergent, tone: "warn" },
    { key: "errors", value: summary.errors, tone: "warn" },
  ];

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        flexWrap: "wrap",
      }}>
        <div>
          <div style={{
            color: "var(--accent-teal)",
            fontSize: 10,
            letterSpacing: "0.18em",
            textTransform: "uppercase",
            marginBottom: 5,
          }}>
            {t(`modes.${result.mode}.summaryTitle`)} · {result.domain.toUpperCase()}
          </div>
          <div style={{
            color: "color-mix(in srgb, var(--text-secondary) 74%, var(--text-primary))",
            fontSize: 10,
            letterSpacing: "0.08em",
            lineHeight: 1.5,
          }}>
            {t(`notes.${result.perspectiveCode || "local_execution"}`)}
          </div>
        </div>
        <div style={{
          color: "var(--text-secondary)",
          fontSize: 10,
          letterSpacing: "0.08em",
        }}>
          {t("summary.latencyLine", {
            average: formatMs(summary.averageLatencyMs),
            median: formatMs(summary.medianLatencyMs),
          })}
        </div>
      </div>

      <div style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "baseline",
        gap: "14px 28px",
      }}>
        {stats.map(stat => (
          <div
            key={stat.key}
            style={{
              display: "inline-flex",
              alignItems: "baseline",
              gap: 7,
              minWidth: 0,
            }}
          >
            <div style={{
              color: stat.tone === "success"
                ? "var(--accent-teal)"
                : stat.tone === "warn"
                  ? "var(--accent-orange)"
                  : "var(--text-primary)",
              fontSize: 24,
              fontWeight: 800,
              lineHeight: 1,
              letterSpacing: 0,
            }}>
              {stat.value}
            </div>
            <div style={{
              color: "color-mix(in srgb, var(--text-secondary) 76%, var(--text-primary))",
              fontSize: 11,
              letterSpacing: "0.04em",
              whiteSpace: "nowrap",
            }}>
              {t(`summary.labels.${stat.key}`)}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
