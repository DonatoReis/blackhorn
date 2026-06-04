import { useTranslation } from "react-i18next";
import type { DnsMode, DnsRunStatus } from "../types";
import { DnsQuickChips } from "./DnsQuickChips";
import { DnsTabs } from "./DnsTabs";

interface DnsQueryCardProps {
  mode: DnsMode;
  domain: string;
  queries: number;
  status: DnsRunStatus;
  onModeChange: (mode: DnsMode) => void;
  onDomainChange: (domain: string) => void;
  onQueriesChange: (queries: number) => void;
  onQuickDomain: (domain: string) => void;
  onExecute: () => void;
}

export function DnsQueryCard({
  mode,
  domain,
  queries,
  status,
  onModeChange,
  onDomainChange,
  onQueriesChange,
  onQuickDomain,
  onExecute,
}: DnsQueryCardProps) {
  const { t } = useTranslation("dns");
  const loading = status === "loading";
  const description = t(`operation.descriptions.${mode}`);

  return (
    <section
      aria-label={t("operation.aria")}
      style={{
        border: "1px solid var(--border)",
        borderRadius: 8,
        background: "color-mix(in srgb, var(--app-bg-surface, var(--bg-surface)) 94%, transparent)",
        boxShadow: "0 10px 24px rgba(0,0,0,0.16)",
        overflow: "hidden",
        padding: 22,
      }}
    >
      <div style={{
        display: "grid",
        gridTemplateColumns: "minmax(0, 1fr)",
        gap: 14,
        alignItems: "center",
        marginBottom: 20,
      }}>
        <div style={{ minWidth: 0 }}>
          <div style={{
            fontSize: 9,
            letterSpacing: "0.18em",
            color: "var(--text-muted)",
            textTransform: "uppercase",
            marginBottom: 10,
          }}>
            {t("operation.moduleActive")}
          </div>
          <DnsTabs active={mode} disabled={loading} onChange={onModeChange} />
        </div>
      </div>

      <div style={{
        display: "grid",
        gridTemplateColumns: "minmax(0, 1fr)",
        gap: 16,
      }}>
        <p style={{
          margin: 0,
          color: "color-mix(in srgb, var(--text-secondary) 86%, var(--text-primary))",
          fontSize: 12,
          lineHeight: 1.6,
          maxWidth: 820,
        }}>
          {description}
        </p>

        <div style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 12,
          alignItems: "end",
        }}>
          <label style={{
            minWidth: mode === "udp_scan" ? 320 : 260,
            flex: "1 1 320px",
            display: "grid",
            gap: 7,
          }}>
            <span style={{
              color: "var(--text-secondary)",
              fontSize: 9,
              letterSpacing: "0.16em",
              textTransform: "uppercase",
            }}>
              {t("operation.domainLabel")}
            </span>
            <input
              value={domain}
              disabled={loading}
              onChange={event => onDomainChange(event.currentTarget.value)}
              onKeyDown={event => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  onExecute();
                }
              }}
              placeholder={t("operation.placeholder")}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              style={{
                width: "100%",
                height: 48,
                border: "1px solid var(--border)",
                borderRadius: 8,
                background: "color-mix(in srgb, var(--app-bg-elevated, var(--bg-elevated)) 88%, transparent)",
                color: "var(--text-primary)",
                outline: "none",
                padding: "0 16px",
                fontSize: 13,
                letterSpacing: "0.04em",
              }}
            />
          </label>

          {mode !== "udp_scan" && (
            <label style={{
              width: 126,
              flex: "0 0 126px",
              display: "grid",
              gap: 7,
            }}>
              <span style={{
                color: "var(--text-secondary)",
                fontSize: 9,
                letterSpacing: "0.16em",
                textTransform: "uppercase",
              }}>
                {t("operation.repeatLabel")}
              </span>
              <input
                type="number"
                min={1}
                max={20}
                value={queries}
                disabled={loading}
                onChange={event => onQueriesChange(Math.max(1, Math.min(20, Number(event.currentTarget.value) || 1)))}
                style={{
                  width: "100%",
                  height: 48,
                  border: "1px solid var(--border)",
                  borderRadius: 8,
                  background: "color-mix(in srgb, var(--app-bg-elevated, var(--bg-elevated)) 88%, transparent)",
                  color: "var(--text-primary)",
                  outline: "none",
                  padding: "0 12px",
                  fontSize: 12,
                }}
              />
            </label>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={onExecute}
            style={{
              height: 48,
              flex: "0 0 152px",
              border: "none",
              borderRadius: 999,
              background: loading ? "var(--app-bg-muted, var(--bg-muted))" : "var(--accent-orange)",
              color: loading ? "var(--text-muted)" : "#fff",
              cursor: loading ? "not-allowed" : "pointer",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 9,
              fontSize: 10,
              fontWeight: 700,
              letterSpacing: "0.16em",
              textTransform: "uppercase",
              boxShadow: loading ? "none" : "0 6px 14px color-mix(in srgb, var(--accent-orange) 12%, transparent)",
            }}
          >
            <ExecuteIcon />
            {loading ? t("operation.executing") : t("operation.execute")}
          </button>
        </div>

        <DnsQuickChips disabled={loading} onSelect={onQuickDomain} />
      </div>
    </section>
  );
}

function ExecuteIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3 8h9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="m9 4 4 4-4 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
