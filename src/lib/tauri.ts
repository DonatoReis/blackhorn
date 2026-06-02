import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export type AppErrorCode =
  | "not_found"
  | "invalid_input"
  | "permission_denied"
  | "network"
  | "io"
  | "internal";

export interface AppError {
  code: AppErrorCode;
  message: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function recordFrom(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

export function formatTauriError(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  if (isRecord(err)) {
    const message = err.message;
    if (typeof message === "string" && message.trim()) return message;
    const code = err.code;
    if (typeof code === "string" && code.trim()) return code.replaceAll("_", " ");
  }
  return String(err);
}

// ─── Tipos de domínio ────────────────────────────────────────────

export type TargetType =
  | "domain"
  | "subdomain"
  | "ip"
  | "ip_range"
  | "url"
  | "repository"
  | "cloud"
  | "organization";

export type ScanProfile =
  | "passive"
  | "safe_active"
  | "fast"
  | "stealth"
  | "standard"
  | "deep"
  | "aggressive";

export type Severity = "critical" | "high" | "medium" | "low" | "info";

export type FindingStatus =
  | "open"
  | "confirmed"
  | "false_positive"
  | "accepted_risk"
  | "fixed";

export type AssetType =
  | "subdomain"
  | "ip"
  | "port"
  | "url"
  | "dns_record"
  | "certificate"
  | "tech"
  | "bucket"
  | "repository";

export type ScanStatus =
  | "planning"
  | "awaiting_approval"
  | "running"
  | "paused"
  | "completed"
  | "failed"
  | "cancelled";

export type ToolStatus = "installed" | "missing" | "outdated" | "checking";
export type ReportOutputFormat = "html" | "csv" | "json" | "sarif" | "pdf" | "markdown";

export type ScanJobStatus =
  | "queued"
  | "running"
  | "completed"
  | "failed"
  | "timed_out"
  | "skipped";

// ─── Entidades principais ────────────────────────────────────────

export interface TargetInput {
  raw_input: string;
  project_id: string;
  profile: ScanProfile;
  authorization_note?: string;
}

export interface ModulePreview {
  id: string;
  name: string;
  category: string;
  intensity: string;
  estimated_duration_secs: number;
  depends_on: string[];
  preconditions: string[];
  produces: string[];
  disabled?: boolean;
  disabled_reason?: "user" | "dependency" | "policy";
  blocked_by?: string[];
  missing_context?: string[];
}

export interface ScanPlanPreview {
  scan_id: string;
  target_type: TargetType;
  target_value: string;
  modules: ModulePreview[];
  stages: string[][];
  estimated_duration_mins: number;
  requires_approval: boolean;
  modules_blocked: string[];
}

export interface BlockedModulePreview {
  module_id: string;
  reason: string;
  disabled_reason: "dependency";
  blocked_by: string[];
  missing_context: string[];
}

export interface ModulePolicyPreview {
  disabled_modules: string[];
  blocked_modules: BlockedModulePreview[];
  effective_modules: string[];
}

export interface Finding {
  id: string;
  title: string;
  description: string;
  severity: Severity;
  risk_score: number;
  confidence: "high" | "medium" | "low";
  asset_value: string;
  asset_type: AssetType;
  template_id?: string;
  cve_ids: string[];
  cwe_ids: string[];
  status: FindingStatus;
  status_reason?: string;
  notes?: string;
  custom_tags?: string[];
  remediation?: string;
  references: string[];
  tags: string[];
  found_at: string;
  module_id: string;
  evidence_count: number;
}

export interface Asset {
  id: string;
  type: AssetType;
  value: string;
  properties: Record<string, unknown>;
  criticality: number;
  in_scope: boolean;
  first_seen: string;
  last_seen: string;
}

export interface AssetRelation {
  id?: string;
  scan_id?: string;
  from_id: string;
  to_id: string;
  relation: string;
  created_at?: string;
}

export interface ScanSummary {
  scan_id: string;
  status: ScanStatus;
  target_value: string;
  assets_found: number;
  findings_count: number;
  critical_count: number;
  high_count: number;
  medium_count: number;
  low_count: number;
  duration_secs: number;
  completed_at?: string;
}

export interface Decision {
  timestamp: string;
  module_id: string;
  module_name: string;
  action: 'executed' | 'skipped' | 'failed';
  reason: string;
  duration_ms: number;
  outputs: number;
  stage: number;
}

export interface ModuleMetric {
  module_id: string;
  status: string;
  duration_ms: number;
  outputs: number;
}

export interface ScanMetrics {
  scan_id: string;
  elapsed_ms: number;
  modules_total: number;
  modules_executed: number;
  modules_skipped: number;
  modules_failed: number;
  outputs_total: number;
  assets_found: number;
  findings_found: number;
  avg_latency_ms: number;
  skip_rate: number;
  modules: ModuleMetric[];
  decisions: Decision[];
}

export interface ScanJob {
  id: string;
  scan_id: string;
  module_id: string;
  module_name: string;
  status: ScanJobStatus;
  started_at?: string;
  completed_at?: string;
  duration_ms?: number;
  outputs_count: number;
  exit_code?: number;
  error_message?: string;
  timed_out: boolean;
  skip_reason?: string;
  stderr_preview?: string;
  stdout_preview?: string;
  resolved_binary?: string;
  stdin_lines_count?: number;
  command_preview?: string;
  process_id?: number;
}

export interface AuditEvent {
  action: string;
  entity_type: string;
  entity_id: string;
  details: string;
  timestamp: string;
}

export interface ReportHistory {
  id: string;
  scan_id: string;
  format: string;
  report_type: string;
  file_path: string;
  size_bytes: number;
  created_at: string;
}

export interface ScanComparison {
  scan_a: string;
  scan_b: string;
  findings_new: Finding[];
  findings_fixed: Finding[];
  assets_new: Asset[];
  assets_removed: Asset[];
  findings_a_count: number;
  findings_b_count: number;
  assets_a_count: number;
  assets_b_count: number;
}

export interface Project {
  id: string;
  name: string;
  client?: string;
  description?: string;
  color?: string;
  created_at: string;
  targets_count: number;
  last_scan_at?: string;
}

export interface ToolInfo {
  id: string;
  name: string;
  version?: string;
  min_version?: string;
  status: ToolStatus;
  description: string;
  required_for: string[];
  resolved_path?: string;
  install_hint?: string;
  docs_url?: string;
}

export interface ToolsResponse {
  tools: ToolInfo[];
  resolved_path: string;
}

export interface SystemToolInfo {
  name: string;
  path: string;
  managed: boolean;
}

export interface ToolDiagnosticResult {
  tools_dir: string;
  tools_dir_ok: boolean;
  path_dirs: string[];
  system_tools: SystemToolInfo[];
  perm_issues: string[];
  platform?: { os: string; arch: string };
}

export interface CoreHealth {
  status: string;
  version: string;
  schema_version?: string;
  db_ok?: boolean;
  modules?: number;
  data_dir?: string;
  tools_dir_ok?: boolean;
  platform?: { os: string; arch: string };
}

export interface ScanSnapshot {
  summary?: ScanSummary;
  jobs?: ScanJob[];
  findings?: Finding[];
  assets?: Asset[];
  errors: Partial<Record<"summary" | "jobs" | "findings" | "assets", string>>;
}

export interface Evidence {
  id: string;
  finding_id: string;
  type: "request_response" | "screenshot" | "raw_output";
  preview: string;
  hash_sha256: string;
  size_bytes: number;
  collected_at: string;
}

export interface RiskComponents {
  cvss_base: number;
  epss_factor: number;
  asset_criticality: number;
  exposure_factor: number;
  confidence_divisor: number;
}

export interface NetworkTelemetry {
  received_bytes: number;
  transmitted_bytes: number;
  received_packets: number;
  transmitted_packets: number;
  interface_count: number;
  interfaces: string[];
  sample_ms: number;
  wifi_rssi_dbm?: number;
  wifi_noise_dbm?: number;
  wifi_channel?: string;
  wifi_band?: string;
  wifi_frequency_mhz?: number;
  wifi_snr_db?: number;
  internet_online: boolean;
  latency_ms?: number;
  dns_ok: boolean;
  dns_latency_ms?: number;
}

const MODULE_META: Record<
  string,
  { category: string; intensity: string; estimated_duration_secs: number }
> = {
  "recon.subfinder": {
    category: "SUBDOMAIN DISCOVERY",
    intensity: "safe_active",
    estimated_duration_secs: 300,
  },
  "recon.dnsx": {
    category: "DNS RESOLUTION",
    intensity: "safe_active",
    estimated_duration_secs: 180,
  },
  "scan.naabu": {
    category: "PORT SCANNING",
    intensity: "standard",
    estimated_duration_secs: 480,
  },
  "web.httpx": {
    category: "WEB PROBING",
    intensity: "safe_active",
    estimated_duration_secs: 240,
  },
  "web.nuclei": {
    category: "VULN DETECTION",
    intensity: "standard",
    estimated_duration_secs: 1200,
  },
  "web.katana": {
    category: "WEB CRAWLING",
    intensity: "standard",
    estimated_duration_secs: 600,
  },
  "secret.trufflehog": {
    category: "SECRET DETECTION",
    intensity: "safe_active",
    estimated_duration_secs: 900,
  },
  "secret.gitleaks": {
    category: "GIT SECRETS",
    intensity: "safe_active",
    estimated_duration_secs: 600,
  },
};

function parseJSONField<T>(value: unknown, fallback: T): T {
  if (value == null) return fallback;
  if (typeof value !== "string") return value as T;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function numberOr(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function optionalNumber(value: unknown): number | undefined {
  if (value == null) return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function boolOr(value: unknown, fallback = false): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true" || normalized === "1" || normalized === "yes") return true;
    if (normalized === "false" || normalized === "0" || normalized === "no") return false;
  }
  return fallback;
}

function optionalProp<K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } {
  return value === undefined ? {} : { [key]: value } as { [P in K]?: V };
}

function arrayFrom(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function normalizeSeverity(value: unknown): Severity {
  const s = String(value || "info").toLowerCase();
  if (s === "critical" || s === "high" || s === "medium" || s === "low" || s === "info") {
    return s;
  }
  return "info";
}

function normalizeFindingStatus(value: unknown): FindingStatus {
  const s = String(value || "open");
  if (
    s === "open" ||
    s === "confirmed" ||
    s === "false_positive" ||
    s === "accepted_risk" ||
    s === "fixed"
  ) {
    return s;
  }
  return "open";
}

function normalizeScanStatus(value: unknown): ScanStatus {
  const s = String(value || "planning");
  if (
    s === "planning" ||
    s === "awaiting_approval" ||
    s === "running" ||
    s === "paused" ||
    s === "completed" ||
    s === "failed" ||
    s === "cancelled"
  ) {
    return s;
  }
  return "planning";
}

function normalizeAssetType(value: unknown): AssetType {
  const s = String(value || "url");
  if (
    s === "subdomain" ||
    s === "ip" ||
    s === "port" ||
    s === "url" ||
    s === "dns_record" ||
    s === "certificate" ||
    s === "tech" ||
    s === "bucket" ||
    s === "repository"
  ) {
    return s;
  }
  return "url";
}

function normalizeDisabledReason(value: unknown): ModulePreview["disabled_reason"] | undefined {
  if (value === "user" || value === "dependency" || value === "policy") return value;
  return undefined;
}

export function normalizeModule(value: unknown): ModulePreview {
  const raw = recordFrom(value);
  const id = String(raw?.id ?? raw?.module_id ?? "");
  const meta = MODULE_META[id] ?? {
    category: String(raw?.category ?? "MODULE"),
    intensity: String(raw?.intensity ?? "standard"),
    estimated_duration_secs: numberOr(raw?.estimated_duration_secs, 300),
  };
  return {
    id,
    name: String(raw?.name ?? id),
    category: String(raw?.category ?? meta.category),
    intensity: String(raw?.intensity ?? meta.intensity),
    estimated_duration_secs: numberOr(raw?.estimated_duration_secs, meta.estimated_duration_secs),
    depends_on: arrayFrom(raw?.depends_on).map(String),
    preconditions: arrayFrom(raw?.preconditions).map(String),
    produces: arrayFrom(raw?.produces).map(String),
    ...optionalProp("disabled", raw?.disabled == null ? undefined : boolOr(raw.disabled)),
    ...optionalProp("disabled_reason", normalizeDisabledReason(raw?.disabled_reason)),
    ...optionalProp("blocked_by", Array.isArray(raw?.blocked_by) ? raw.blocked_by.map(String) : undefined),
    ...optionalProp("missing_context", Array.isArray(raw?.missing_context) ? raw.missing_context.map(String) : undefined),
  };
}

export function normalizeScanPlan(value: unknown): ScanPlanPreview {
  const raw = recordFrom(value);
  return {
    scan_id: String(raw?.scan_id ?? raw?.id ?? ""),
    target_type: String(raw?.target_type ?? "domain") as TargetType,
    target_value: String(raw?.target_value ?? ""),
    modules: Array.isArray(raw?.modules) ? raw.modules.map(normalizeModule) : [],
    stages: arrayFrom(raw?.stages).map((stage) => arrayFrom(stage).map(String)),
    estimated_duration_mins: numberOr(raw?.estimated_duration_mins, 0),
    requires_approval: boolOr(raw?.requires_approval),
    modules_blocked: arrayFrom(raw?.modules_blocked).map(String),
  };
}

export function normalizeModulePolicy(value: unknown): ModulePolicyPreview {
  const raw = recordFrom(value);
  return {
    disabled_modules: Array.isArray(raw?.disabled_modules) ? raw.disabled_modules.map(String) : [],
    blocked_modules: Array.isArray(raw?.blocked_modules)
      ? raw.blocked_modules.map((entry) => {
        const item = recordFrom(entry);
        return {
        module_id: String(item?.module_id ?? ""),
        reason: String(item?.reason ?? ""),
        disabled_reason: "dependency" as const,
        blocked_by: Array.isArray(item?.blocked_by) ? item.blocked_by.map(String) : [],
        missing_context: Array.isArray(item?.missing_context) ? item.missing_context.map(String) : [],
        };
      })
      : [],
    effective_modules: Array.isArray(raw?.effective_modules) ? raw.effective_modules.map(String) : [],
  };
}

export function normalizeFinding(value: unknown): Finding {
  const raw = recordFrom(value);
  return {
    id: String(raw?.id ?? ""),
    title: String(raw?.title ?? ""),
    description: String(raw?.description ?? ""),
    severity: normalizeSeverity(raw?.severity),
    risk_score: numberOr(raw?.risk_score, 0),
    confidence: String(raw?.confidence ?? "medium") as "high" | "medium" | "low",
    asset_value: String(raw?.asset_value ?? raw?.host ?? ""),
    asset_type: normalizeAssetType(raw?.asset_type),
    ...optionalProp("template_id", raw?.template_id == null ? undefined : String(raw.template_id)),
    cve_ids: parseJSONField<string[]>(raw?.cve_ids, []),
    cwe_ids: parseJSONField<string[]>(raw?.cwe_ids, []),
    status: normalizeFindingStatus(raw?.status),
    ...optionalProp("status_reason", raw?.status_reason == null ? undefined : String(raw.status_reason)),
    ...optionalProp("notes", raw?.notes == null ? undefined : String(raw.notes)),
    custom_tags: parseJSONField<string[]>(raw?.custom_tags, []),
    ...optionalProp("remediation", raw?.remediation == null ? undefined : String(raw.remediation)),
    references: parseJSONField<string[]>(raw?.references, []),
    tags: parseJSONField<string[]>(raw?.tags, []),
    found_at: String(raw?.found_at ?? ""),
    module_id: String(raw?.module_id ?? ""),
    evidence_count: numberOr(raw?.evidence_count, 0),
  };
}

export function normalizeAsset(value: unknown): Asset {
  const raw = recordFrom(value);
  return {
    id: String(raw?.id ?? ""),
    type: normalizeAssetType(raw?.type),
    value: String(raw?.value ?? ""),
    properties: parseJSONField<Record<string, unknown>>(raw?.properties, {}),
    criticality: numberOr(raw?.criticality, 1),
    in_scope: boolOr(raw?.in_scope, true),
    first_seen: String(raw?.first_seen ?? ""),
    last_seen: String(raw?.last_seen ?? ""),
  };
}

function normalizeAssetRelation(value: unknown): AssetRelation {
  const raw = recordFrom(value);
  return {
    ...optionalProp("id", raw?.id == null ? undefined : String(raw.id)),
    ...optionalProp("scan_id", raw?.scan_id == null ? undefined : String(raw.scan_id)),
    from_id: String(raw?.from_id ?? ""),
    to_id: String(raw?.to_id ?? ""),
    relation: String(raw?.relation ?? ""),
    ...optionalProp("created_at", raw?.created_at == null ? undefined : String(raw.created_at)),
  };
}

function normalizeEvidence(value: unknown): Evidence {
  const raw = recordFrom(value);
  const t = String(raw?.type ?? "raw_output");
  const type: Evidence["type"] =
    t === "request_response" || t === "screenshot" || t === "raw_output"
      ? t
      : "raw_output";
  return {
    id: String(raw?.id ?? ""),
    finding_id: String(raw?.finding_id ?? ""),
    type,
    preview: String(raw?.preview ?? ""),
    hash_sha256: String(raw?.hash_sha256 ?? raw?.hash ?? ""),
    size_bytes: numberOr(raw?.size_bytes, 0),
    collected_at: String(raw?.collected_at ?? ""),
  };
}

function normalizeReportHistory(value: unknown): ReportHistory {
  const raw = recordFrom(value);
  return {
    id: String(raw?.id ?? ""),
    scan_id: String(raw?.scan_id ?? ""),
    format: String(raw?.format ?? ""),
    report_type: String(raw?.report_type ?? "technical"),
    file_path: String(raw?.file_path ?? ""),
    size_bytes: numberOr(raw?.size_bytes, 0),
    created_at: String(raw?.created_at ?? ""),
  };
}

function normalizeScanComparison(value: unknown): ScanComparison {
  const raw = recordFrom(value);
  return {
    scan_a: String(raw?.scan_a ?? ""),
    scan_b: String(raw?.scan_b ?? ""),
    findings_new: arrayFrom(raw?.findings_new).map(normalizeFinding),
    findings_fixed: arrayFrom(raw?.findings_fixed).map(normalizeFinding),
    assets_new: arrayFrom(raw?.assets_new).map(normalizeAsset),
    assets_removed: arrayFrom(raw?.assets_removed).map(normalizeAsset),
    findings_a_count: numberOr(raw?.findings_a_count, 0),
    findings_b_count: numberOr(raw?.findings_b_count, 0),
    assets_a_count: numberOr(raw?.assets_a_count, 0),
    assets_b_count: numberOr(raw?.assets_b_count, 0),
  };
}

function normalizeToolStatus(value: unknown): ToolStatus {
  const s = String(value || "missing");
  if (s === "installed" || s === "missing" || s === "outdated" || s === "checking") return s;
  return "missing";
}

function normalizeToolInfo(value: unknown): ToolInfo {
  const raw = recordFrom(value);
  return {
    id: String(raw?.id ?? raw?.name ?? ""),
    name: String(raw?.name ?? raw?.id ?? ""),
    ...optionalProp("version", raw?.version == null ? undefined : String(raw.version)),
    ...optionalProp("min_version", raw?.min_version == null ? undefined : String(raw.min_version)),
    status: normalizeToolStatus(raw?.status),
    description: String(raw?.description ?? ""),
    required_for: arrayFrom(raw?.required_for).map(String),
    ...optionalProp("resolved_path", raw?.resolved_path == null ? undefined : String(raw.resolved_path)),
    ...optionalProp("install_hint", raw?.install_hint == null ? undefined : String(raw.install_hint)),
    ...optionalProp("docs_url", raw?.docs_url == null ? undefined : String(raw.docs_url)),
  };
}

function normalizeToolsResponse(value: unknown): ToolsResponse {
  const raw = recordFrom(value);
  const tools = Array.isArray(value) ? value : arrayFrom(raw?.tools);
  return {
    tools: tools.map(normalizeToolInfo),
    resolved_path: String(raw?.resolved_path ?? ""),
  };
}

export function normalizeScanSummary(value: unknown): ScanSummary {
  const raw = recordFrom(value);
  return {
    scan_id: String(raw?.scan_id ?? raw?.id ?? ""),
    status: normalizeScanStatus(raw?.status),
    target_value: String(raw?.target_value ?? ""),
    assets_found: numberOr(raw?.assets_found, 0),
    findings_count: numberOr(raw?.findings_count, 0),
    critical_count: numberOr(raw?.critical_count, 0),
    high_count: numberOr(raw?.high_count, 0),
    medium_count: numberOr(raw?.medium_count, 0),
    low_count: numberOr(raw?.low_count, 0),
    duration_secs: numberOr(raw?.duration_secs, 0),
    ...optionalProp("completed_at", raw?.completed_at == null ? undefined : String(raw.completed_at)),
  };
}

function normalizeScanJobStatus(value: unknown): ScanJobStatus {
  const s = String(value || "queued");
  if (
    s === "queued" ||
    s === "running" ||
    s === "completed" ||
    s === "failed" ||
    s === "timed_out" ||
    s === "skipped"
  ) {
    return s;
  }
  return "queued";
}

export function normalizeScanJob(value: unknown): ScanJob {
  const raw = recordFrom(value);
  return {
    id: String(raw?.id ?? ""),
    scan_id: String(raw?.scan_id ?? ""),
    module_id: String(raw?.module_id ?? ""),
    module_name: String(raw?.module_name ?? raw?.module_id ?? ""),
    status: normalizeScanJobStatus(raw?.status),
    ...optionalProp("started_at", raw?.started_at == null ? undefined : String(raw.started_at)),
    ...optionalProp("completed_at", raw?.completed_at == null ? undefined : String(raw.completed_at)),
    ...optionalProp("duration_ms", optionalNumber(raw?.duration_ms)),
    outputs_count: numberOr(raw?.outputs_count, 0),
    ...optionalProp("skip_reason", raw?.skip_reason ? String(raw.skip_reason) : undefined),
    ...optionalProp("stderr_preview", raw?.stderr_preview ? String(raw.stderr_preview) : undefined),
    ...optionalProp("stdout_preview", raw?.stdout_preview ? String(raw.stdout_preview) : undefined),
    ...optionalProp("resolved_binary", raw?.resolved_binary ? String(raw.resolved_binary) : undefined),
    ...optionalProp("stdin_lines_count", optionalNumber(raw?.stdin_lines_count)),
    ...optionalProp("command_preview", raw?.command_preview ? String(raw.command_preview) : undefined),
    ...optionalProp("process_id", optionalNumber(raw?.process_id)),
    ...optionalProp("exit_code", optionalNumber(raw?.exit_code)),
    ...optionalProp("error_message", raw?.error_message == null ? undefined : String(raw.error_message)),
    timed_out: boolOr(raw?.timed_out),
  };
}

function normalizeAuditEvent(value: unknown): AuditEvent {
  const raw = recordFrom(value);
  return {
    action: String(raw?.action ?? ""),
    entity_type: String(raw?.entity_type ?? ""),
    entity_id: String(raw?.entity_id ?? ""),
    details: typeof raw?.details === "string" ? raw.details : JSON.stringify(raw?.details ?? {}),
    timestamp: String(raw?.timestamp ?? ""),
  };
}

function normalizePlatform(value: unknown): { os: string; arch: string } | undefined {
  if (!isRecord(value)) return undefined;
  const raw = value;
  return {
    os: String(raw.os ?? ""),
    arch: String(raw.arch ?? ""),
  };
}

function normalizeSystemToolInfo(value: unknown): SystemToolInfo {
  const raw = recordFrom(value);
  return {
    name: String(raw?.name ?? ""),
    path: String(raw?.path ?? ""),
    managed: boolOr(raw?.managed),
  };
}

function normalizeToolDiagnostic(value: unknown): ToolDiagnosticResult {
  const raw = recordFrom(value);
  return {
    tools_dir: String(raw?.tools_dir ?? ""),
    tools_dir_ok: boolOr(raw?.tools_dir_ok),
    path_dirs: arrayFrom(raw?.path_dirs).map(String),
    system_tools: arrayFrom(raw?.system_tools).map(normalizeSystemToolInfo),
    perm_issues: arrayFrom(raw?.perm_issues).map(String),
    ...optionalProp("platform", normalizePlatform(raw?.platform)),
  };
}

function normalizeScanSnapshot(value: unknown): ScanSnapshot {
  const raw = recordFrom(value);
  const errors: ScanSnapshot["errors"] = {};

  if (isRecord(raw.errors)) {
    for (const [key, message] of Object.entries(raw.errors)) {
      if (
        (key === "summary" || key === "jobs" || key === "findings" || key === "assets") &&
        typeof message === "string"
      ) {
        errors[key] = message;
      }
    }
  }

  return {
    ...optionalProp("summary", raw.summary == null ? undefined : normalizeScanSummary(raw.summary)),
    ...optionalProp("jobs", raw.jobs == null ? undefined : arrayFrom(raw.jobs).map(normalizeScanJob)),
    ...optionalProp("findings", raw.findings == null ? undefined : arrayFrom(raw.findings).map(normalizeFinding)),
    ...optionalProp("assets", raw.assets == null ? undefined : arrayFrom(raw.assets).map(normalizeAsset)),
    errors,
  };
}

function normalizeNetworkTelemetry(value: unknown): NetworkTelemetry {
  const raw = recordFrom(value);
  return {
    received_bytes: numberOr(raw?.received_bytes, 0),
    transmitted_bytes: numberOr(raw?.transmitted_bytes, 0),
    received_packets: numberOr(raw?.received_packets, 0),
    transmitted_packets: numberOr(raw?.transmitted_packets, 0),
    interface_count: numberOr(raw?.interface_count, 0),
    interfaces: arrayFrom(raw?.interfaces).map(String),
    sample_ms: numberOr(raw?.sample_ms, Date.now()),
    ...optionalProp("wifi_rssi_dbm", optionalNumber(raw?.wifi_rssi_dbm)),
    ...optionalProp("wifi_noise_dbm", optionalNumber(raw?.wifi_noise_dbm)),
    ...optionalProp("wifi_channel", raw?.wifi_channel == null ? undefined : String(raw.wifi_channel)),
    ...optionalProp("wifi_band", raw?.wifi_band == null ? undefined : String(raw.wifi_band)),
    ...optionalProp("wifi_frequency_mhz", optionalNumber(raw?.wifi_frequency_mhz)),
    ...optionalProp("wifi_snr_db", optionalNumber(raw?.wifi_snr_db)),
    internet_online: boolOr(raw?.internet_online),
    ...optionalProp("latency_ms", optionalNumber(raw?.latency_ms)),
    dns_ok: boolOr(raw?.dns_ok),
    ...optionalProp("dns_latency_ms", optionalNumber(raw?.dns_latency_ms)),
  };
}

function normalizeProject(value: unknown): Project {
  const raw = recordFrom(value);
  return {
    id: String(raw?.id ?? ""),
    name: String(raw?.name ?? ""),
    ...optionalProp("client", raw?.client == null ? undefined : String(raw.client)),
    ...optionalProp("description", raw?.description == null ? undefined : String(raw.description)),
    ...optionalProp("color", raw?.color == null ? undefined : String(raw.color)),
    created_at: String(raw?.created_at ?? ""),
    targets_count: numberOr(raw?.targets_count, 0),
    ...optionalProp("last_scan_at", raw?.last_scan_at == null ? undefined : String(raw.last_scan_at)),
  };
}

function normalizeEventPayload<K extends keyof ScanEvents>(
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
        skip_reason: raw?.skip_reason == null ? undefined : String(raw.skip_reason),
        duration_ms: optionalNumber(raw?.duration_ms),
        stage: optionalNumber(raw?.stage),
        resolved_binary: raw?.resolved_binary == null ? undefined : String(raw.resolved_binary),
        stderr_preview: raw?.stderr_preview == null ? undefined : String(raw.stderr_preview),
        stdout_preview: raw?.stdout_preview == null ? undefined : String(raw.stdout_preview),
        command_preview: raw?.command_preview == null ? undefined : String(raw.command_preview),
        process_id: optionalNumber(raw?.process_id),
        stdin_count: optionalNumber(raw?.stdin_count),
      } as ScanEvents[K];
    case "scan:module_skipped":
      return {
        scan_id: String(raw?.scan_id ?? ""),
        module_id: String(raw?.module_id ?? ""),
        module_name: String(raw?.module_name ?? raw?.module_id ?? ""),
        reason: String(raw?.reason ?? "skipped"),
        stage: numberOr(raw?.stage, 0),
      } as ScanEvents[K];
    case "scan:output":
      return {
        scan_id: String(raw?.scan_id ?? ""),
        module_id: String(raw?.module_id ?? ""),
        preview: String(raw?.preview ?? ""),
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
        error: raw?.error == null ? undefined : String(raw.error),
      } as ScanEvents[K];
    case "scan:module_retry_failed":
      return {
        scan_id: String(raw?.scan_id ?? ""),
        module_id: String(raw?.module_id ?? ""),
        error: String(raw?.error ?? "retry failed"),
      } as ScanEvents[K];
    case "scan:failed":
      return {
        scan_id: String(raw?.scan_id ?? ""),
        error: String(raw?.error ?? "scan failed"),
      } as ScanEvents[K];
    case "scan:paused":
      return {
        scan_id: String(raw?.scan_id ?? ""),
        reason: String(raw?.reason ?? ""),
      } as ScanEvents[K];
    case "scan:resumed":
      return {
        scan_id: String(raw?.scan_id ?? ""),
      } as ScanEvents[K];
    default:
      return payload as ScanEvents[K];
  }
}

// ─── Commands (invoke) ───────────────────────────────────────────

export const orbit = {
  // Projetos
  listProjects: () => invoke<unknown>("list_projects").then((items) =>
    arrayFrom(items).map(normalizeProject)
  ),
  createProject: (name: string, client?: string, description?: string) =>
    invoke<unknown>("create_project", { name, client, description }).then(normalizeProject),
  deleteProject: (projectId: string) =>
    invoke<void>("delete_project", { projectId }),

  // Targets e scans
  analyzeTarget: (input: TargetInput) =>
    invoke<unknown>("analyze_target", { input }).then(normalizeScanPlan),
  startScan: (scanId: string, options?: { disabledModules?: string[]; rateLimitPerSec?: number; moduleStages?: string[][] }) => {
    const payload = {
      scanId,
      disabledModules: options?.disabledModules ?? [],
      ...optionalProp("rateLimitPerSec", options?.rateLimitPerSec),
      ...optionalProp("moduleStages", options?.moduleStages),
    };
    return invoke<void>("start_scan", payload);
  },
  previewScanModulePolicy: (scanId: string, disabledModules: string[], moduleStages?: string[][]) =>
    invoke<unknown>("preview_scan_module_policy", {
      scanId,
      disabledModules,
      ...optionalProp("moduleStages", moduleStages),
    }).then(normalizeModulePolicy),
  cancelScan: (scanId: string) => invoke<void>("cancel_scan", { scanId }),
  pauseScan: (scanId: string) => invoke<void>("pause_scan", { scanId }),
  resumeScan: (scanId: string) => invoke<void>("resume_scan", { scanId }),
  approveScan: (scanId: string, options?: { disabledModules?: string[]; rateLimitPerSec?: number; moduleStages?: string[][] }) => {
    const payload = {
      scanId,
      disabledModules: options?.disabledModules ?? [],
      ...optionalProp("rateLimitPerSec", options?.rateLimitPerSec),
      ...optionalProp("moduleStages", options?.moduleStages),
    };
    return invoke<void>("approve_scan", payload);
  },
  getScanSummary: (scanId: string) =>
    invoke<unknown>("get_scan_summary", { scanId }).then(normalizeScanSummary),
  getScanJobs: (scanId: string) =>
    invoke<unknown>("get_scan_jobs", { scanId }).then((items) =>
      arrayFrom(items).map(normalizeScanJob)
    ),
  getScanSnapshot: (scanId: string, options?: { findingsLimit?: number; assetsLimit?: number }) =>
    invoke<unknown>("get_scan_snapshot", {
      scanId,
      ...optionalProp("findingsLimit", options?.findingsLimit),
      ...optionalProp("assetsLimit", options?.assetsLimit),
    }).then(normalizeScanSnapshot),
  listScans: (projectId?: string) =>
    invoke<unknown>("list_scans", { projectId }).then((items) =>
      arrayFrom(items).map(normalizeScanSummary)
    ),

  // Assets e findings
  getAssets: (scanId: string) =>
    invoke<unknown>("get_assets", { scanId }).then((items) => arrayFrom(items).map(normalizeAsset)),
  getAssetRelations: (scanId: string) =>
    invoke<unknown>("get_asset_relations", { scanId }).then((items) => arrayFrom(items).map(normalizeAssetRelation)),
  getFindings: (scanId: string) =>
    invoke<unknown>("get_findings", { scanId }).then((items) => arrayFrom(items).map(normalizeFinding)),
  updateFindingStatus: (findingId: string, status: FindingStatus, reason?: string) =>
    invoke<void>("update_finding_status", { findingId, status, reason }),
  updateFindingNotes: (findingId: string, notes: string) =>
    invoke<void>("update_finding_notes", { findingId, notes }),
  updateFindingTags: (findingId: string, tags: string[]) =>
    invoke<void>("update_finding_tags", { findingId, tags }),
  getFindingEvidence: (findingId: string) =>
    invoke<unknown>("get_finding_evidence", { findingId }).then((items) => arrayFrom(items).map(normalizeEvidence)),

  // Retry de módulo
  retryModule: (scanId: string, moduleId: string) =>
    invoke<void>("retry_module", { scanId, moduleId }),

  // Timeline / audit
  getScanAuditLog: (scanId: string) =>
    invoke<unknown>("get_scan_audit_log", { scanId }).then((items) =>
      arrayFrom(items).map(normalizeAuditEvent)
    ),

  // Relatórios
  generateReport: (
    scanId: string,
    format: ReportOutputFormat,
    reportType: "technical" | "executive" = "technical",
    branding?: { companyName?: string; analystName?: string; footerText?: string; primaryColor?: string }
  ) =>
    invoke<string>("generate_report", { scanId, format, reportType, ...branding }),
  getReportHistory: (scanId: string) =>
    invoke<unknown>("get_report_history", { scanId }).then((items) => arrayFrom(items).map(normalizeReportHistory)),
  exportEvidence: (findingId: string) =>
    invoke<string>("export_evidence_zip", { findingId }),
  openReportFile: (filePath: string) => invoke<void>("open_report_file", { filePath }),
  revealReportFile: (filePath: string) => invoke<void>("reveal_report_file", { filePath }),
  downloadReportFile: (filePath: string) =>
    invoke<string>("download_report_file", { filePath }),

  // Ferramentas
  checkTools: () =>
    invoke<unknown>("check_tools").then((r) => normalizeToolsResponse(r).tools),
  checkToolsFull: () => invoke<unknown>("check_tools").then(normalizeToolsResponse),
  downloadTools: (toolIds: string[]) =>
    invoke<void>("download_tools", { toolIds }),
  updateTool: (toolId: string) => invoke<void>("update_tool", { toolId }),
  updateTools: () => invoke<void>("update_tools"),
  repairTools: () => invoke<void>("repair_tools"),

  // Configuração de módulos
  getModuleTimeouts: () => invoke<Record<string, number>>("get_module_timeouts"),
  setModuleTimeout: (moduleId: string, timeoutSec: number) =>
    invoke<void>("set_module_timeout", { moduleId, timeoutSec }),
  setModuleTimeouts: (timeouts: Record<string, number>) =>
    invoke<void>("set_module_timeouts", { timeouts }),

  // Comparação de scans
  compareScans: (scanIdA: string, scanIdB: string) =>
    invoke<unknown>("compare_scans", { scanIdA, scanIdB }).then(normalizeScanComparison),

  // Exportar finding para Jira/GitHub Issues via deep-link
  exportFindingToGitHub: (findingId: string, repoUrl: string) =>
    invoke<string>("export_finding_github", { findingId, repoUrl }),
  exportFindingToJira: (findingId: string, jiraUrl: string, projectKey: string) =>
    invoke<string>("export_finding_jira", { findingId, jiraUrl, projectKey }),

  // Diagnóstico de ferramentas
  toolDiagnostic: () => invoke<unknown>("tool_diagnostic").then(normalizeToolDiagnostic),

  // Core health + crash log
  coreHealth: () => invoke<CoreHealth>("core_health"),
  getCrashLog: () => invoke<{ entries: string[]; size_bytes: number }>("get_crash_log"),
  getNetworkTelemetry: () => invoke<unknown>("get_network_telemetry").then(normalizeNetworkTelemetry),
};

// ─── Eventos (listen) ────────────────────────────────────────────

export interface ScanEvents {
  "scan:plan_ready": ScanPlanPreview;
  "scan:module_started": {
    scan_id: string;
    module_id: string;
    module_name: string;
    stage?: number;
  };
  "scan:module_completed": {
    scan_id: string;
    module_id: string;
    module_name?: string;
    outputs_count: number;
    status?: ScanJobStatus;
    exit_code: number;
    timed_out: boolean;
    skipped?: boolean;
    skip_reason?: string;
    duration_ms?: number;
    stage?: number;
    resolved_binary?: string;
    stderr_preview?: string;
    stdout_preview?: string;
    command_preview?: string;
    process_id?: number;
    stdin_count?: number;
  };
  "scan:module_retry_started": { scan_id: string; module_id: string; module_name: string };
  "scan:module_retry_completed": { scan_id: string; module_id: string; error?: string };
  "scan:module_retry_failed": { scan_id: string; module_id: string; error: string };
  "scan:module_skipped": {
    scan_id: string;
    module_id: string;
    module_name: string;
    reason: string;
    stage: number;
  };
  "scan:metrics": { scan_id: string; metrics: ScanMetrics };
  "scan:finding": { scan_id: string; finding: Finding };
  "scan:asset": { scan_id: string; asset: Asset };
  "scan:output": { scan_id: string; module_id: string; preview: string };
  "scan:plan_updated": { scan_id: string; new_modules: string[] };
  "scan:completed": { scan_id: string; summary: ScanSummary; metrics?: ScanMetrics };
  "scan:failed": { scan_id: string; error: string };
  "scan:paused": { scan_id: string; reason: string };
  "scan:resumed": { scan_id: string };
  "tool:download_progress": {
    tool_id: string;
    progress: number;
    status: string;
  };
  "tool:download_complete": { tool_id: string };
  "tool:download_error": { tool_id: string; error: string };
  "tool:repair_started": { tools: string[] };
  "tool:repair_completed": { repaired: number };
  "core:ready": { version: string };
  "core:error": { message: string };
}

export function onScanEvent<K extends keyof ScanEvents>(
  event: K,
  handler: (payload: ScanEvents[K]) => void
): Promise<UnlistenFn> {
  return listen<ScanEvents[K]>(event, (e) =>
    handler(normalizeEventPayload(event, e.payload))
  );
}
