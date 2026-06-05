import type { ScanEvents } from "./tauri-types";
import {
  normalizeAsset,
  normalizeFinding,
  normalizeScanJobStatus,
  normalizeScanPlan,
  normalizeScanSummary,
} from "./tauri-normalizers";
import { arrayFrom, boolOr, numberOr, optionalNumber, recordFrom } from "./tauri-normalizer-utils";
import { sanitizeLogMessage } from "./logger";

function sanitizeOperationalText(value: unknown, fallback = "") {
  return sanitizeLogMessage(String(value ?? fallback));
}

function optionalOperationalText(value: unknown) {
  return value == null ? undefined : sanitizeOperationalText(value);
}

export function normalizeEventPayload<K extends keyof ScanEvents>(
  event: K,
  payload: unknown
): ScanEvents[K] {
  const raw = recordFrom(payload);
  switch (event) {
    case "scan:plan_ready":
      return normalizeScanPlan(payload) as ScanEvents[K];
    case "scan:finding":
      return { ...raw, finding: normalizeFinding(raw.finding) } as ScanEvents[K];
    case "scan:asset":
      return { ...raw, asset: normalizeAsset(raw.asset) } as ScanEvents[K];
    case "scan:completed":
      return { ...raw, summary: normalizeScanSummary(raw.summary) } as ScanEvents[K];
    case "scan:metrics":
      return {
        scan_id: String(raw?.scan_id ?? ""),
        metrics: normalizeScanMetrics(raw?.metrics),
      } as ScanEvents[K];
    case "scan:module_started":
      return {
        scan_id: String(raw?.scan_id ?? ""),
        module_id: String(raw?.module_id ?? ""),
        module_name: String(raw?.module_name ?? raw?.module_id ?? ""),
        stage: optionalNumber(raw?.stage),
      } as ScanEvents[K];
    case "scan:module_completed":
      return {
        scan_id: String(raw?.scan_id ?? ""),
        module_id: String(raw?.module_id ?? ""),
        module_name: raw?.module_name == null ? undefined : String(raw.module_name),
        outputs_count: numberOr(raw?.outputs_count, 0),
        status: raw?.status == null ? undefined : normalizeScanJobStatus(raw.status),
        exit_code: numberOr(raw?.exit_code, 0),
        timed_out: boolOr(raw?.timed_out),
        skipped: boolOr(raw?.skipped),
        skip_reason: optionalOperationalText(raw?.skip_reason),
        duration_ms: optionalNumber(raw?.duration_ms),
        stage: optionalNumber(raw?.stage),
        resolved_binary: raw?.resolved_binary == null ? undefined : String(raw.resolved_binary),
        stderr_preview: optionalOperationalText(raw?.stderr_preview),
        stdout_preview: optionalOperationalText(raw?.stdout_preview),
        command_preview: optionalOperationalText(raw?.command_preview),
        process_id: optionalNumber(raw?.process_id),
        stdin_count: optionalNumber(raw?.stdin_count),
      } as ScanEvents[K];
    case "scan:module_skipped":
      return {
        scan_id: String(raw?.scan_id ?? ""),
        module_id: String(raw?.module_id ?? ""),
        module_name: String(raw?.module_name ?? raw?.module_id ?? ""),
        reason: sanitizeOperationalText(raw?.reason, "skipped"),
        stage: numberOr(raw?.stage, 0),
      } as ScanEvents[K];
    case "scan:output":
      return {
        scan_id: String(raw?.scan_id ?? ""),
        module_id: String(raw?.module_id ?? ""),
        preview: sanitizeOperationalText(raw?.preview),
      } as ScanEvents[K];
    case "scan:plan_updated":
      return {
        scan_id: String(raw?.scan_id ?? ""),
        new_modules: arrayFrom(raw?.new_modules).map(String),
      } as ScanEvents[K];
    case "scan:module_retry_started":
      return {
        scan_id: String(raw?.scan_id ?? ""),
        module_id: String(raw?.module_id ?? ""),
        module_name: String(raw?.module_name ?? raw?.module_id ?? ""),
      } as ScanEvents[K];
    case "scan:module_retry_completed":
      return {
        scan_id: String(raw?.scan_id ?? ""),
        module_id: String(raw?.module_id ?? ""),
        error: optionalOperationalText(raw?.error),
      } as ScanEvents[K];
    case "scan:module_retry_failed":
      return {
        scan_id: String(raw?.scan_id ?? ""),
        module_id: String(raw?.module_id ?? ""),
        error: sanitizeOperationalText(raw?.error, "retry failed"),
      } as ScanEvents[K];
    case "scan:failed":
      return {
        scan_id: String(raw?.scan_id ?? ""),
        error: sanitizeOperationalText(raw?.error, "scan failed"),
      } as ScanEvents[K];
    case "scan:paused":
      return {
        scan_id: String(raw?.scan_id ?? ""),
        reason: sanitizeOperationalText(raw?.reason),
      } as ScanEvents[K];
    case "scan:resumed":
      return {
        scan_id: String(raw?.scan_id ?? ""),
      } as ScanEvents[K];
    default:
      return payload as ScanEvents[K];
  }
}

function normalizeDecision(value: unknown): ScanEvents["scan:metrics"]["metrics"]["decisions"][number] {
  const raw = recordFrom(value);
  const action = raw.action === "skipped" || raw.action === "failed" ? raw.action : "executed";
  const outputs = numberOr(raw.outputs, 0);
  const reason = sanitizeOperationalText(raw.reason);
  return {
    timestamp: String(raw.timestamp ?? new Date(0).toISOString()),
    module_id: String(raw.module_id ?? ""),
    module_name: String(raw.module_name ?? raw.module_id ?? ""),
    action,
    reason,
    confidence: numberOr(raw.confidence, fallbackDecisionConfidence(action, outputs, reason)),
    duration_ms: numberOr(raw.duration_ms, 0),
    outputs,
    stage: numberOr(raw.stage, 0),
  };
}

function normalizeModuleMetric(value: unknown): ScanEvents["scan:metrics"]["metrics"]["modules"][number] {
  const raw = recordFrom(value);
  return {
    module_id: String(raw.module_id ?? ""),
    status: String(raw.status ?? ""),
    duration_ms: numberOr(raw.duration_ms, 0),
    outputs: numberOr(raw.outputs, 0),
  };
}

function normalizeScanMetrics(value: unknown): ScanEvents["scan:metrics"]["metrics"] {
  const raw = recordFrom(value);
  const decisions = arrayFrom(raw.decisions).map(normalizeDecision);
  const modulesSkipped = numberOr(raw.modules_skipped, 0);
  const avgConfidence = decisions.length > 0
    ? Math.round(decisions.reduce((sum, decision) => sum + decision.confidence, 0) / decisions.length)
    : 0;
  const explained = decisions.filter(decision => decision.reason.trim()).length;
  return {
    scan_id: String(raw.scan_id ?? ""),
    elapsed_ms: numberOr(raw.elapsed_ms, 0),
    modules_total: numberOr(raw.modules_total, 0),
    modules_executed: numberOr(raw.modules_executed, 0),
    modules_skipped: modulesSkipped,
    modules_failed: numberOr(raw.modules_failed, 0),
    outputs_total: numberOr(raw.outputs_total, 0),
    assets_found: numberOr(raw.assets_found, 0),
    findings_found: numberOr(raw.findings_found, 0),
    avg_latency_ms: numberOr(raw.avg_latency_ms, 0),
    skip_rate: numberOr(raw.skip_rate, 0),
    modules_avoided: numberOr(raw.modules_avoided, modulesSkipped),
    avg_confidence: numberOr(raw.avg_confidence, avgConfidence),
    explainability_rate: numberOr(raw.explainability_rate, decisions.length > 0 ? explained / decisions.length : 0),
    modules: arrayFrom(raw.modules).map(normalizeModuleMetric),
    decisions,
  };
}

function fallbackDecisionConfidence(action: "executed" | "skipped" | "failed", outputs: number, reason: string) {
  if (action === "executed") {
    if (outputs >= 3) return 88;
    if (outputs > 0) return 76;
    return 56;
  }
  if (action === "skipped") return reason ? 70 : 45;
  return reason ? 35 : 25;
}
