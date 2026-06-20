import type {
  Asset,
  AssetRelation,
  AssetType,
  AuditEvent,
  CoreHealth,
  Evidence,
  Finding,
  FindingMetadata,
  FindingStatus,
  ModuleOptionSchema,
  ModulePolicyPreview,
  ModulePreview,
  ModuleRuntimeSettings,
  ModuleSecretSchema,
  ModuleSettingsSchema,
  ModuleSettingType,
  NetworkTelemetry,
  Project,
  ReportHistory,
  ScanComparison,
  ScanJob,
  ScanJobStatus,
  ScanPlanPreview,
  ScanPlanTrace,
  ScanSnapshot,
  ScanStatus,
  ScanSummary,
  Severity,
  SystemToolInfo,
  TargetType,
  ToolDiagnosticResult,
  ToolInfo,
  ToolsResponse,
  ToolStatus,
} from "./tauri-types";
import { sanitizeLogMessage } from "./logger";
import {
  arrayFrom,
  boolOr,
  isRecord,
  numberOr,
  optionalNumber,
  optionalProp,
  parseJSONField,
  recordFrom,
} from "./tauri-normalizer-utils";

export { arrayFrom, isRecord, optionalProp } from "./tauri-normalizer-utils";

function sanitizeOperationalText(value: unknown, fallback = "") {
  return sanitizeLogMessage(String(value ?? fallback));
}

function optionalOperationalText(value: unknown) {
  return value == null || value === "" ? undefined : sanitizeOperationalText(value);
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

function normalizeModuleSettingType(value: unknown): ModuleSettingType {
  const type = String(value || "string");
  if (type === "boolean" || type === "integer" || type === "choice") return type;
  return "string";
}

function normalizeModuleOptionSchema(value: unknown): ModuleOptionSchema {
  const raw = recordFrom(value);
  return {
    key: String(raw.key || ""),
    label: String(raw.label || raw.key || ""),
    type: normalizeModuleSettingType(raw.type),
    default: raw.default,
    choices: arrayFrom(raw.choices).map(String).filter(Boolean),
    advanced: boolOr(raw.advanced, false),
    ...optionalProp("flag", typeof raw.flag === "string" ? raw.flag : undefined),
    ...optionalProp("min", optionalNumber(raw.min)),
    ...optionalProp("max", optionalNumber(raw.max)),
    ...optionalProp("step", optionalNumber(raw.step)),
    ...optionalProp("description", typeof raw.description === "string" ? raw.description : undefined),
  };
}

function normalizeModuleSecretSchema(value: unknown): ModuleSecretSchema {
  const raw = recordFrom(value);
  return {
    key: String(raw.key || ""),
    label: String(raw.label || raw.key || ""),
    required: boolOr(raw.required, false),
    advanced: boolOr(raw.advanced, false),
    ...optionalProp("env_var", typeof raw.env_var === "string" ? raw.env_var : undefined),
    ...optionalProp("flag", typeof raw.flag === "string" ? raw.flag : undefined),
    ...optionalProp("description", typeof raw.description === "string" ? raw.description : undefined),
  };
}

export function normalizeModuleSettingsSchema(value: unknown): ModuleSettingsSchema {
  const raw = recordFrom(value);
  return {
    module_id: String(raw.module_id || ""),
    options: arrayFrom(raw.options).map(normalizeModuleOptionSchema).filter((opt) => opt.key),
    secrets: arrayFrom(raw.secrets).map(normalizeModuleSecretSchema).filter((secret) => secret.key),
  };
}

function normalizeModuleRuntimeSettings(value: unknown): ModuleRuntimeSettings {
  const raw = recordFrom(value);
  const options = recordFrom(raw.options);
  const rawSecrets = recordFrom(raw.secrets);
  const secrets: Record<string, string> = {};
  Object.entries(rawSecrets).forEach(([key, secret]) => {
    if (typeof secret === "string" && secret) secrets[key] = secret;
  });
  return { options, secrets };
}

export function normalizeModuleRuntimeSettingsMap(value: unknown): Record<string, ModuleRuntimeSettings> {
  const raw = recordFrom(value);
  const result: Record<string, ModuleRuntimeSettings> = {};
  Object.entries(raw).forEach(([moduleId, settings]) => {
    result[moduleId] = normalizeModuleRuntimeSettings(settings);
  });
  return result;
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
    ...optionalProp("description", raw?.description == null ? undefined : String(raw.description)),
    ...optionalProp("input_types", Array.isArray(raw?.input_types) ? raw.input_types.map(String) : undefined),
    ...optionalProp("output_types", Array.isArray(raw?.output_types) ? raw.output_types.map(String) : undefined),
    ...optionalProp("gates", Array.isArray(raw?.gates) ? raw.gates.map(String) : undefined),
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
    trace: normalizeScanPlanTrace(raw?.trace),
  };
}

function normalizeScanPlanTrace(value: unknown): ScanPlanTrace {
  const raw = recordFrom(value);
  return {
    planner_version: String(raw?.planner_version ?? ""),
    policy_version: String(raw?.policy_version ?? ""),
    plan_hash: String(raw?.plan_hash ?? ""),
    target_hash: String(raw?.target_hash ?? ""),
    cache_key: String(raw?.cache_key ?? ""),
    cache_hit: boolOr(raw?.cache_hit),
    cache_age_ms: numberOr(raw?.cache_age_ms, 0),
    built_at: String(raw?.built_at ?? ""),
    updated_at: String(raw?.updated_at ?? ""),
    processing_mode: String(raw?.processing_mode ?? ""),
    decision_reason: String(raw?.decision_reason ?? ""),
    confidence: numberOr(raw?.confidence, 0),
    avoided_modules: numberOr(raw?.avoided_modules, 0),
    fallback_used: boolOr(raw?.fallback_used),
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
    metadata: parseJSONField<FindingMetadata>(raw?.metadata, {}),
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

export function normalizeAssetRelation(value: unknown): AssetRelation {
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

export function normalizeEvidence(value: unknown): Evidence {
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
    preview: sanitizeOperationalText(raw?.preview),
    hash_sha256: String(raw?.hash_sha256 ?? raw?.hash ?? ""),
    size_bytes: numberOr(raw?.size_bytes, 0),
    entropy: numberOr(raw?.entropy, 0),
    collected_at: String(raw?.collected_at ?? ""),
  };
}

export function normalizeReportHistory(value: unknown): ReportHistory {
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

export function normalizeScanComparison(value: unknown): ScanComparison {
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

export function normalizeToolsResponse(value: unknown): ToolsResponse {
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

export function normalizeScanJobStatus(value: unknown): ScanJobStatus {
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
    ...optionalProp("skip_reason", optionalOperationalText(raw?.skip_reason)),
    ...optionalProp("stderr_preview", optionalOperationalText(raw?.stderr_preview)),
    ...optionalProp("stdout_preview", optionalOperationalText(raw?.stdout_preview)),
    ...optionalProp("resolved_binary", raw?.resolved_binary ? String(raw.resolved_binary) : undefined),
    ...optionalProp("stdin_lines_count", optionalNumber(raw?.stdin_lines_count)),
    ...optionalProp("command_preview", optionalOperationalText(raw?.command_preview)),
    ...optionalProp("process_id", optionalNumber(raw?.process_id)),
    ...optionalProp("exit_code", optionalNumber(raw?.exit_code)),
    ...optionalProp("error_message", optionalOperationalText(raw?.error_message)),
    timed_out: boolOr(raw?.timed_out),
  };
}

export function normalizeAuditEvent(value: unknown): AuditEvent {
  const raw = recordFrom(value);
  return {
    action: String(raw?.action ?? ""),
    entity_type: String(raw?.entity_type ?? ""),
    entity_id: String(raw?.entity_id ?? ""),
    details: sanitizeOperationalText(typeof raw?.details === "string" ? raw.details : JSON.stringify(raw?.details ?? {})),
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

export function normalizeToolDiagnostic(value: unknown): ToolDiagnosticResult {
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

export function normalizeCoreHealth(value: unknown): CoreHealth {
  const raw = recordFrom(value);
  return {
    status: String(raw?.status ?? "unknown"),
    version: String(raw?.version ?? ""),
    ...optionalProp("schema_version", raw?.schema_version == null ? undefined : String(raw.schema_version)),
    ...optionalProp("db_ok", raw?.db_ok == null ? undefined : boolOr(raw.db_ok)),
    ...optionalProp("modules", optionalNumber(raw?.modules)),
    ...optionalProp("tools_dir_ok", raw?.tools_dir_ok == null ? undefined : boolOr(raw.tools_dir_ok)),
    ...optionalProp("platform", normalizePlatform(raw?.platform)),
    ...optionalProp("memory", normalizeCoreMemory(raw?.memory)),
    ...optionalProp("planner_cache", normalizePlannerCache(raw?.planner_cache)),
  };
}

function normalizeCoreMemory(value: unknown): CoreHealth["memory"] | undefined {
  const raw = recordFrom(value);
  if (!raw) return undefined;
  return {
    alloc_bytes: numberOr(raw.alloc_bytes, 0),
    sys_bytes: numberOr(raw.sys_bytes, 0),
    heap_alloc_bytes: numberOr(raw.heap_alloc_bytes, 0),
    heap_inuse_bytes: numberOr(raw.heap_inuse_bytes, 0),
    heap_idle_bytes: numberOr(raw.heap_idle_bytes, 0),
    next_gc_bytes: numberOr(raw.next_gc_bytes, 0),
    num_gc: numberOr(raw.num_gc, 0),
  };
}

function normalizePlannerCache(value: unknown): CoreHealth["planner_cache"] | undefined {
  const raw = recordFrom(value);
  if (!raw) return undefined;
  return {
    entries: numberOr(raw.entries, 0),
    max_entries: numberOr(raw.max_entries, 0),
    ttl_seconds: numberOr(raw.ttl_seconds, 0),
    lookups: numberOr(raw.lookups, 0),
    hits: numberOr(raw.hits, 0),
    misses: numberOr(raw.misses, 0),
    evictions: numberOr(raw.evictions, 0),
    hit_rate: numberOr(raw.hit_rate, 0),
  };
}

export function normalizeCrashLog(value: unknown): { entries: string[]; size_bytes: number } {
  const raw = recordFrom(value);
  return {
    entries: arrayFrom(raw?.entries).map(String).filter(Boolean),
    size_bytes: numberOr(raw?.size_bytes, 0),
  };
}

export function normalizeScanSnapshot(value: unknown): ScanSnapshot {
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

export function normalizeNetworkTelemetry(value: unknown): NetworkTelemetry {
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

export function normalizeProject(value: unknown): Project {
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
