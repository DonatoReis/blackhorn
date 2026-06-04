import type React from "react";
import { useTranslation } from "react-i18next";
import type { DnsBenchmarkResponse, DnsCompareResponse, DnsResponse, DnsScanResponse } from "../types";
import { formatMs, formatPercent, maxBenchmarkLatency } from "../utils";
import { DnsLatencyBar } from "./DnsLatencyBar";
import { DnsSummary } from "./DnsSummary";

type DnsTranslate = ReturnType<typeof useTranslation<"dns">>["t"];

interface DnsResultsTableProps {
  result: DnsResponse;
}

export function DnsResultsTable({ result }: DnsResultsTableProps) {
  const { t } = useTranslation("dns");
  return (
    <section
      aria-label={t("table.aria")}
      style={{
        border: "1px solid var(--border)",
        borderRadius: 8,
        background: "color-mix(in srgb, var(--app-bg-surface, var(--bg-surface)) 92%, transparent)",
        overflow: "hidden",
        boxShadow: "0 10px 24px rgba(0,0,0,0.14)",
      }}
    >
      <div style={{ padding: "18px 20px", borderBottom: "1px solid var(--border)" }}>
        <DnsSummary result={result} />
      </div>
      {result.mode === "udp_dot" && (
        <div style={{
          padding: "12px 18px",
          borderBottom: "1px solid var(--border)",
          color: "var(--text-secondary)",
          fontSize: 10,
          lineHeight: 1.6,
        }}>
          {t(`notes.${(result as DnsCompareResponse).technicalNoteCode || "dot_handshake"}`)}
        </div>
      )}
      <div style={{ overflowX: "auto" }}>
        {result.mode === "performance"
          ? <BenchmarkTable result={result as DnsBenchmarkResponse} />
          : result.mode === "udp_dot"
            ? <CompareTable result={result as DnsCompareResponse} />
            : <ScanTable result={result as DnsScanResponse} />}
      </div>
    </section>
  );
}

function ScanTable({ result }: { result: DnsScanResponse }) {
  const { t } = useTranslation("dns");
  const max = Math.max(...result.results.map(row => row.latencyMs || 0), 0);
  const headers = ["server", "ip", "latency", "rcode", "recordsA", "flags", "alerts"];
  return (
    <table style={tableStyle}>
      <thead>
        <tr>
          {headers.map(header => <Th key={header}>{t(`table.headers.${header}`)}</Th>)}
        </tr>
      </thead>
      <tbody>
        {result.results.map(row => (
          <tr key={row.resolverId}>
            <Td strong>{row.resolverName}</Td>
            <Td>{row.resolverAddress}</Td>
            <Td>
              {row.errorType === "timeout"
                ? t("table.timeout")
                : <LatencyCell value={row.latencyMs} max={max} />}
            </Td>
            <Td><RcodeBadge value={row.rcode || row.errorType || "—"} /></Td>
            <Td>{row.recordsA.length ? row.recordsA.join(", ") : t("table.empty")}</Td>
            <Td>{`${row.flags.ra ? "RA" : "ra-"} / ${row.flags.aa ? "AA" : "aa-"}`}</Td>
            <Td>{formatAlerts(row.alertCodes, row.alerts, row.errorType, row.errorMessage, t)}</Td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function BenchmarkTable({ result }: { result: DnsBenchmarkResponse }) {
  const { t } = useTranslation("dns");
  const max = maxBenchmarkLatency(result.results);
  const headers = ["ranking", "server", "average", "median", "minMax", "timeouts", "latency", "alerts"];
  return (
    <table style={tableStyle}>
      <thead>
        <tr>
          {headers.map(header => <Th key={header}>{t(`table.headers.${header}`)}</Th>)}
        </tr>
      </thead>
      <tbody>
        {result.results.map((row, idx) => (
          <tr key={row.resolverId}>
            <Td strong>#{idx + 1}</Td>
            <Td strong>{row.resolverName}<Subtext>{row.resolverAddress}</Subtext></Td>
            <Td>{formatMs(row.averageLatencyMs)}</Td>
            <Td>{formatMs(row.medianLatencyMs)}</Td>
            <Td>{formatMs(row.minLatencyMs)} / {formatMs(row.maxLatencyMs)}</Td>
            <Td>{row.timeoutCount}</Td>
            <Td><DnsLatencyBar value={row.averageLatencyMs} max={max} compact /></Td>
            <Td>{formatAlerts(row.alertCodes, row.alerts, undefined, undefined, t)}</Td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function CompareTable({ result }: { result: DnsCompareResponse }) {
  const { t } = useTranslation("dns");
  const headers = ["resolver", "udp", "dot", "difference", "overhead", "tls", "rcode", "alerts"];
  return (
    <table style={tableStyle}>
      <thead>
        <tr>
          {headers.map(header => <Th key={header}>{t(`table.headers.${header}`)}</Th>)}
        </tr>
      </thead>
      <tbody>
        {result.results.map(row => (
          <tr key={row.resolverId}>
            <Td strong>{row.resolverName}<Subtext>{row.resolverAddress}{row.dotHostname ? ` · ${row.dotHostname}` : ""}</Subtext></Td>
            <Td>{formatMs(row.udpLatencyMs)}</Td>
            <Td>{formatMs(row.dotLatencyMs)}</Td>
            <Td>{formatMs(row.differenceMs)}</Td>
            <Td>{formatPercent(row.overheadPercent)}</Td>
            <Td><RcodeBadge value={row.tlsStatus} label={t(`tlsStatus.${row.tlsStatus}`, { defaultValue: row.tlsStatus })} /></Td>
            <Td>{row.udpRcode || t("table.empty")} / {row.dotRcode || t("table.empty")}</Td>
            <Td>{formatAlerts(row.alertCodes, row.alerts, row.errorType, row.errorMessage, t)}</Td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Th({ children }: { children: string }) {
  return (
    <th style={{
      padding: "13px 14px",
      borderBottom: "1px solid var(--border)",
      color: "color-mix(in srgb, var(--text-muted) 82%, var(--text-secondary))",
      fontSize: 8,
      letterSpacing: "0.14em",
      textTransform: "uppercase",
      textAlign: "left",
      whiteSpace: "nowrap",
    }}>
      {children}
    </th>
  );
}

function Td({ children, strong = false }: { children: React.ReactNode; strong?: boolean }) {
  return (
    <td style={{
      padding: "15px 14px",
      borderBottom: "1px solid var(--border)",
      color: strong ? "var(--text-primary)" : "var(--text-secondary)",
      fontSize: strong ? 11 : 10,
      fontWeight: strong ? 700 : 500,
      lineHeight: 1.5,
      verticalAlign: "middle",
      minWidth: 92,
    }}>
      {children}
    </td>
  );
}

function Subtext({ children }: { children: React.ReactNode }) {
  return (
    <span style={{
      display: "block",
      marginTop: 2,
      color: "var(--text-muted)",
      fontSize: 8,
      letterSpacing: "0.04em",
    }}>
      {children}
    </span>
  );
}

function RcodeBadge({ value, label }: { value: string; label?: string }) {
  const isOk = value === "NOERROR" || value === "ok";
  const isWarn = value.includes("NXDOMAIN") || value.includes("SERVFAIL") || value.includes("REFUSED") || value.includes("handshake");
  return (
    <span style={{
      display: "inline-flex",
      alignItems: "center",
      minHeight: 22,
      borderRadius: 999,
      padding: "0 9px",
      border: `1px solid ${isOk ? "color-mix(in srgb, var(--accent-teal) 38%, var(--border))" : isWarn ? "color-mix(in srgb, var(--accent-orange) 42%, var(--border))" : "var(--border)"}`,
      background: isOk
        ? "color-mix(in srgb, var(--accent-teal) 10%, transparent)"
        : isWarn
          ? "color-mix(in srgb, var(--accent-orange) 10%, transparent)"
          : "transparent",
      color: isOk ? "var(--accent-teal)" : isWarn ? "var(--accent-orange)" : "var(--text-secondary)",
      fontSize: 8,
      letterSpacing: "0.1em",
      textTransform: "uppercase",
      whiteSpace: "nowrap",
    }}>
      {label || value || "—"}
    </span>
  );
}

function formatAlerts(
  alertCodes: string[],
  fallbackAlerts: string[],
  errorType: string | undefined,
  errorMessage: string | undefined,
  t: DnsTranslate,
) {
  const codes = alertCodes.length ? alertCodes : fallbackAlerts;
  const text = codes.length
    ? codes.map(code => t(`alerts.${code}`, { defaultValue: code })).join(" · ")
    : errorType
      ? t(`error.types.${errorType}`, { defaultValue: errorMessage || errorType })
      : t("table.empty");
  if (text === t("table.empty")) return text;
  return (
    <span title={errorMessage || text}>
      {text}
    </span>
  );
}

function LatencyCell({ value, max }: { value: number; max: number }) {
  return (
    <div style={{
      display: "grid",
      gridTemplateColumns: "minmax(86px, 0.82fr) auto",
      alignItems: "center",
      gap: 10,
      minWidth: 156,
    }}>
      <DnsLatencyBar value={value} max={max} compact />
      <span style={{
        color: "var(--text-secondary)",
        whiteSpace: "nowrap",
      }}>
        {formatMs(value)}
      </span>
    </div>
  );
}

const tableStyle: React.CSSProperties = {
  width: "100%",
  minWidth: 860,
  borderCollapse: "collapse",
  tableLayout: "auto",
};
