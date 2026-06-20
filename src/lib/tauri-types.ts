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
  description?: string;
  input_types?: string[];
  output_types?: string[];
  gates?: string[];
  disabled?: boolean;
  disabled_reason?: "user" | "dependency" | "policy";
  blocked_by?: string[];
  missing_context?: string[];
}

export interface ScanPlanTrace {
  planner_version: string;
  policy_version: string;
  plan_hash: string;
  target_hash: string;
  cache_key: string;
  cache_hit: boolean;
  cache_age_ms: number;
  built_at: string;
  updated_at: string;
  processing_mode: string;
  decision_reason: string;
  confidence: number;
  avoided_modules: number;
  fallback_used: boolean;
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
  trace: ScanPlanTrace;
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

export type ModuleSettingType = "boolean" | "integer" | "string" | "choice";

export interface ModuleOptionSchema {
  key: string;
  label: string;
  type: ModuleSettingType;
  flag?: string;
  default: unknown;
  min?: number;
  max?: number;
  step?: number;
  choices?: string[];
  description?: string;
  advanced?: boolean;
}

export interface ModuleSecretSchema {
  key: string;
  label: string;
  env_var?: string;
  flag?: string;
  description?: string;
  required?: boolean;
  advanced?: boolean;
}

export interface ModuleSettingsSchema {
  module_id: string;
  options: ModuleOptionSchema[];
  secrets: ModuleSecretSchema[];
}

export interface ModuleRuntimeSettings {
  options: Record<string, unknown>;
  secrets: Record<string, string>;
}

export interface RiskScoreFactor {
  name: string;
  value: number;
  impact: string;
  explanation: string;
}

export interface RiskScoreMetadata {
  total: number;
  band: string;
  cvss_base?: number;
  epss_factor?: number;
  asset_criticality?: number;
  exposure_factor?: number;
  confidence_divisor?: number;
  explanation: string;
  factors: RiskScoreFactor[];
}

export interface FindingMetadata {
  risk_score?: RiskScoreMetadata;
  [key: string]: unknown;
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
  metadata?: FindingMetadata;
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
  action: "executed" | "skipped" | "failed";
  reason: string;
  confidence: number;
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
  modules_avoided: number;
  avg_confidence: number;
  explainability_rate: number;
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
  tools_dir_ok?: boolean;
  platform?: { os: string; arch: string };
  memory?: {
    alloc_bytes: number;
    sys_bytes: number;
    heap_alloc_bytes: number;
    heap_inuse_bytes: number;
    heap_idle_bytes: number;
    next_gc_bytes: number;
    num_gc: number;
  };
  planner_cache?: {
    entries: number;
    max_entries: number;
    ttl_seconds: number;
    lookups: number;
    hits: number;
    misses: number;
    evictions: number;
    hit_rate: number;
  };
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
  entropy: number;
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

export interface AppEvents {
  "app:quick-target": Record<string, never>;
  "app:main-window": Record<string, never>;
  "app:quick-target-plan": QuickTargetPlanPayload;
}

export interface QuickTargetPlanPayload {
  plan: ScanPlanPreview;
  target: string;
  profile: ScanProfile;
}
