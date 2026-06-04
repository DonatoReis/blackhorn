import { arrayFrom, isRecord } from "../../lib/tauri-normalizers";
import type {
  DnsBenchmarkResponse,
  DnsBenchmarkResult,
  DnsCompareResponse,
  DnsFlags,
  DnsProtocol,
  DnsProtocolComparison,
  DnsQueryResult,
  DnsResolver,
  DnsResponse,
  DnsScanResponse,
  DnsScanSummary,
  DnsValidationErrorKey,
} from "./types";

export const QUICK_DNS_DOMAINS = [
  "google.com",
  "cloudflare.com",
  "wikipedia.org",
  "gov.br",
  "iana.org",
  "example.com",
] as const;

export function normalizeDomainInput(value: string): { domain: string; errorKey?: DnsValidationErrorKey } {
  let input = value.trim();
  if (!input) return { domain: "", errorKey: "validation.empty" };
  if (input.includes("://")) {
    try {
      const parsed = new URL(input);
      input = parsed.hostname;
    } catch {
      return { domain: "", errorKey: "validation.invalidUrl" };
    }
  } else {
    input = input.replace(/^\/\//, "");
    const cutAt = input.search(/[/?#]/);
    if (cutAt >= 0) input = input.slice(0, cutAt);
  }

  input = input.trim().toLowerCase().replace(/\.$/, "");
  if (input.includes("@")) return { domain: "", errorKey: "validation.removeCredentials" };
  if (/^\[[^\]]+\](:\d+)?$/.test(input)) return { domain: "", errorKey: "validation.ipUnsupported" };
  if (/:\d+$/.test(input) && input.split(":").length === 2) input = input.replace(/:\d+$/, "");
  if (isIpAddress(input)) return { domain: "", errorKey: "validation.ipUnsupported" };
  if (input.length > 253) return { domain: "", errorKey: "validation.tooLong" };
  if (!input.includes(".")) return { domain: "", errorKey: "validation.missingDot" };

  const labels = input.split(".");
  for (const label of labels) {
    if (!label) return { domain: "", errorKey: "validation.emptyLabel" };
    if (label.length > 63) return { domain: "", errorKey: "validation.labelTooLong" };
    if (label.startsWith("-") || label.endsWith("-")) {
      return { domain: "", errorKey: "validation.labelHyphen" };
    }
    if (!/^[a-z0-9-]+$/.test(label)) {
      return { domain: "", errorKey: "validation.invalidCharacters" };
    }
  }
  return { domain: input };
}

export function formatMs(value?: number) {
  if (value == null || !Number.isFinite(value)) return "—";
  if (Math.abs(value) < 10) return `${value.toFixed(1)} ms`;
  return `${Math.round(value)} ms`;
}

export function formatPercent(value?: number) {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value >= 0 ? "+" : ""}${value.toFixed(1)}%`;
}

export function modeTitle(mode: string) {
  if (mode === "performance") return "DESEMPENHO";
  if (mode === "udp_dot") return "UDP × DOT";
  return "SCAN UDP";
}

export function maxBenchmarkLatency(results: DnsBenchmarkResult[]) {
  return Math.max(1, ...results.map(result => result.averageLatencyMs || 0));
}

export function normalizeResolvers(value: unknown): DnsResolver[] {
  const raw = isRecord(value) ? value.resolvers : value;
  return arrayFrom(raw).map(item => {
    const resolver = isRecord(item) ? item : {};
    return {
      id: String(resolver.id ?? ""),
      name: String(resolver.name ?? ""),
      address: String(resolver.address ?? ""),
      supportsUdp: Boolean(resolver.supportsUdp),
      supportsDot: Boolean(resolver.supportsDot),
      ...(typeof resolver.dotHostname === "string" && resolver.dotHostname ? { dotHostname: resolver.dotHostname } : {}),
    };
  }).filter(resolver => resolver.id && resolver.address);
}

export function normalizeDnsResponse(value: unknown): DnsResponse {
  const raw = isRecord(value) ? value : {};
  const mode = String(raw.mode ?? "udp_scan");
  if (mode === "performance") return normalizeBenchmarkResponse(raw);
  if (mode === "udp_dot") return normalizeCompareResponse(raw);
  return normalizeScanResponse(raw);
}

function normalizeScanResponse(raw: Record<string, unknown>): DnsScanResponse {
  return {
    domain: String(raw.domain ?? ""),
    mode: "udp_scan",
    recordType: String(raw.recordType ?? "A"),
    perspective: String(raw.perspective ?? ""),
    perspectiveCode: String(raw.perspectiveCode ?? "local_execution"),
    summary: normalizeSummary(raw.summary),
    results: arrayFrom(raw.results).map(normalizeQueryResult),
  };
}

function normalizeBenchmarkResponse(raw: Record<string, unknown>): DnsBenchmarkResponse {
  return {
    domain: String(raw.domain ?? ""),
    mode: "performance",
    recordType: String(raw.recordType ?? "A"),
    queries: numberOr(raw.queries, 0),
    perspective: String(raw.perspective ?? ""),
    perspectiveCode: String(raw.perspectiveCode ?? "local_execution"),
    summary: normalizeSummary(raw.summary),
    results: arrayFrom(raw.results).map(normalizeBenchmarkResult),
  };
}

function normalizeCompareResponse(raw: Record<string, unknown>): DnsCompareResponse {
  return {
    domain: String(raw.domain ?? ""),
    mode: "udp_dot",
    recordType: String(raw.recordType ?? "A"),
    queries: numberOr(raw.queries, 0),
    perspective: String(raw.perspective ?? ""),
    perspectiveCode: String(raw.perspectiveCode ?? "local_execution"),
    technicalNote: String(raw.technicalNote ?? ""),
    technicalNoteCode: String(raw.technicalNoteCode ?? "dot_handshake"),
    summary: normalizeSummary(raw.summary),
    results: arrayFrom(raw.results).map(normalizeProtocolComparison),
  };
}

function normalizeSummary(value: unknown): DnsScanSummary {
  const raw = isRecord(value) ? value : {};
  return {
    total: numberOr(raw.total, 0),
    success: numberOr(raw.success, 0),
    timeout: numberOr(raw.timeout, 0),
    noResponse: numberOr(raw.noResponse, 0),
    divergent: numberOr(raw.divergent, 0),
    errors: numberOr(raw.errors, 0),
    fastestResolver: optionalString(raw.fastestResolver),
    slowestResolver: optionalString(raw.slowestResolver),
    averageLatencyMs: optionalNumber(raw.averageLatencyMs),
    medianLatencyMs: optionalNumber(raw.medianLatencyMs),
  };
}

function normalizeQueryResult(value: unknown): DnsQueryResult {
  const raw = isRecord(value) ? value : {};
  return {
    resolverId: String(raw.resolverId ?? ""),
    resolverName: String(raw.resolverName ?? ""),
    resolverAddress: String(raw.resolverAddress ?? ""),
    protocol: normalizeProtocol(raw.protocol),
    domain: String(raw.domain ?? ""),
    rcode: String(raw.rcode ?? ""),
    latencyMs: numberOr(raw.latencyMs, 0),
    recordsA: arrayFrom(raw.recordsA).map(String),
    recordsAAAA: arrayFrom(raw.recordsAAAA).map(String),
    cname: arrayFrom(raw.cname).map(String),
    flags: normalizeFlags(raw.flags),
    errorType: optionalString(raw.errorType),
    errorMessage: optionalString(raw.errorMessage),
    alerts: arrayFrom(raw.alerts).map(String),
    alertCodes: normalizeAlertCodes(raw.alertCodes, raw.alerts),
  };
}

function normalizeBenchmarkResult(value: unknown): DnsBenchmarkResult {
  const raw = isRecord(value) ? value : {};
  return {
    resolverId: String(raw.resolverId ?? ""),
    resolverName: String(raw.resolverName ?? ""),
    resolverAddress: String(raw.resolverAddress ?? ""),
    domain: String(raw.domain ?? ""),
    queries: numberOr(raw.queries, 0),
    samplesMs: arrayFrom(raw.samplesMs).map(item => numberOr(item, 0)).filter(value => value > 0),
    averageLatencyMs: numberOr(raw.averageLatencyMs, 0),
    medianLatencyMs: numberOr(raw.medianLatencyMs, 0),
    minLatencyMs: numberOr(raw.minLatencyMs, 0),
    maxLatencyMs: numberOr(raw.maxLatencyMs, 0),
    timeoutCount: numberOr(raw.timeoutCount, 0),
    errorCount: numberOr(raw.errorCount, 0),
    rcode: optionalString(raw.rcode),
    recordsA: arrayFrom(raw.recordsA).map(String),
    alerts: arrayFrom(raw.alerts).map(String),
    alertCodes: normalizeAlertCodes(raw.alertCodes, raw.alerts),
  };
}

function normalizeProtocolComparison(value: unknown): DnsProtocolComparison {
  const raw = isRecord(value) ? value : {};
  return {
    resolverId: String(raw.resolverId ?? ""),
    resolverName: String(raw.resolverName ?? ""),
    resolverAddress: String(raw.resolverAddress ?? ""),
    dotHostname: optionalString(raw.dotHostname),
    domain: String(raw.domain ?? ""),
    udpLatencyMs: optionalNumber(raw.udpLatencyMs),
    dotLatencyMs: optionalNumber(raw.dotLatencyMs),
    differenceMs: optionalNumber(raw.differenceMs),
    overheadPercent: optionalNumber(raw.overheadPercent),
    udpRcode: optionalString(raw.udpRcode),
    dotRcode: optionalString(raw.dotRcode),
    tlsStatus: String(raw.tlsStatus ?? "unknown"),
    errorType: optionalString(raw.errorType),
    errorMessage: optionalString(raw.errorMessage),
    alerts: arrayFrom(raw.alerts).map(String),
    alertCodes: normalizeAlertCodes(raw.alertCodes, raw.alerts),
  };
}

function normalizeFlags(value: unknown): DnsFlags {
  const raw = isRecord(value) ? value : {};
  return {
    ra: Boolean(raw.ra),
    aa: Boolean(raw.aa),
  };
}

function normalizeProtocol(value: unknown): DnsProtocol {
  return value === "DoT" ? "DoT" : "UDP";
}

function normalizeAlertCodes(value: unknown, fallback: unknown) {
  const codes = arrayFrom(value).map(String).filter(Boolean);
  if (codes.length > 0) return codes;
  return arrayFrom(fallback).map(String).filter(Boolean);
}

function optionalString(value: unknown) {
  return typeof value === "string" && value ? value : undefined;
}

function optionalNumber(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function numberOr(value: unknown, fallback: number) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function isIpAddress(value: string) {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(value)) return true;
  return value.includes(":");
}
