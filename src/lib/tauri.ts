import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { sanitizeLogMessage } from "./logger";
import {
  arrayFrom,
  isRecord,
  normalizeAsset,
  normalizeAssetRelation,
  normalizeAuditEvent,
  normalizeCoreHealth,
  normalizeCrashLog,
  normalizeEvidence,
  normalizeFinding,
  normalizeModulePolicy,
  normalizeModuleRuntimeSettingsMap,
  normalizeModuleSettingsSchema,
  normalizeNetworkTelemetry,
  normalizeProject,
  normalizeReportHistory,
  normalizeScanComparison,
  normalizeScanJob,
  normalizeScanPlan,
  normalizeScanSnapshot,
  normalizeScanSummary,
  normalizeToolDiagnostic,
  normalizeToolsResponse,
  optionalProp,
} from "./tauri-normalizers";
import { normalizeEventPayload } from "./tauri-event-normalizers";

import type { AppError, AppErrorCode, AppEvents, FindingStatus, ModuleRuntimeSettings, ModuleSettingsSchema, QuickTargetPlanPayload, ReportOutputFormat, ScanEvents, TargetInput } from "./tauri-types";
export type * from "./tauri-types";

type NativeRgbaColor = [number, number, number, number];
type NativeWindowTheme = "light" | "dark";
const APP_ERROR_CODES: ReadonlySet<AppErrorCode> = new Set([
  "not_found",
  "invalid_input",
  "permission_denied",
  "network",
  "io",
  "internal",
]);
const MODULE_SETTINGS_SCHEMA_CACHE_MS = 5 * 60 * 1000;
const DEFAULT_SCAN_SNAPSHOT_FINDINGS_LIMIT = 250;
const DEFAULT_SCAN_SNAPSHOT_ASSETS_LIMIT = 800;
const DEFAULT_SCAN_JOBS_LIMIT = 200;
const DEFAULT_SCAN_AUDIT_LIMIT = 200;
const DEFAULT_REPORT_HISTORY_LIMIT = 50;
let moduleSettingsSchemaCache: { expiresAt: number; value: ModuleSettingsSchema[] } | null = null;
let moduleSettingsSchemaInflight: Promise<ModuleSettingsSchema[]> | null = null;

function isTauriRuntime() {
  if (typeof window === "undefined") return false;
  const runtime = window as unknown as Record<string, unknown>;
  return "__TAURI_INTERNALS__" in runtime || "__TAURI__" in runtime;
}

function getModuleSettingsSchemaCached() {
  const now = Date.now();
  if (moduleSettingsSchemaCache && moduleSettingsSchemaCache.expiresAt > now) {
    return Promise.resolve(moduleSettingsSchemaCache.value);
  }
  if (moduleSettingsSchemaInflight) return moduleSettingsSchemaInflight;

  moduleSettingsSchemaInflight = invoke<unknown>("get_module_settings_schema")
    .then((items) => arrayFrom(items).map(normalizeModuleSettingsSchema).filter((schema) => schema.module_id))
    .then((value) => {
      moduleSettingsSchemaCache = {
        value,
        expiresAt: Date.now() + MODULE_SETTINGS_SCHEMA_CACHE_MS,
      };
      return value;
    })
    .finally(() => {
      moduleSettingsSchemaInflight = null;
    });
  return moduleSettingsSchemaInflight;
}

export function formatTauriError(err: unknown): string {
  if (isAppError(err)) return sanitizeLogMessage(err.message);
  if (err instanceof Error) {
    if (!isTauriRuntime() && /invoke|__TAURI__|TAURI_INTERNALS/i.test(err.message)) {
      return "Runtime Tauri indisponível neste preview local";
    }
    return sanitizeLogMessage(err.message);
  }
  if (typeof err === "string") return sanitizeLogMessage(err);
  if (isRecord(err)) {
    const message = err.message;
    if (typeof message === "string" && message.trim()) return sanitizeLogMessage(message);
    const code = err.code;
    if (typeof code === "string" && code.trim()) return sanitizeLogMessage(code.replaceAll("_", " "));
  }
  return sanitizeLogMessage(String(err));
}

export function isAppError(err: unknown): err is AppError {
  if (!isRecord(err)) return false;
  return typeof err.message === "string" &&
    typeof err.code === "string" &&
    APP_ERROR_CODES.has(err.code as AppErrorCode);
}

export function getTauriErrorCode(err: unknown): AppErrorCode | null {
  if (isAppError(err)) return err.code;
  if (!isRecord(err) || typeof err.code !== "string") return null;
  return APP_ERROR_CODES.has(err.code as AppErrorCode) ? err.code as AppErrorCode : null;
}

export function normalizeTauriError(err: unknown): AppError {
  if (isAppError(err)) return err;
  const code = getTauriErrorCode(err) ?? "internal";
  return { code, message: formatTauriError(err) };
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
  getScanJobs: (scanId: string, options?: { limit?: number; offset?: number }) =>
    invoke<unknown>("get_scan_jobs", {
      scanId,
      limit: options?.limit ?? DEFAULT_SCAN_JOBS_LIMIT,
      ...optionalProp("offset", options?.offset),
    }).then((items) =>
      arrayFrom(items).map(normalizeScanJob)
    ),
  getScanSnapshot: (scanId: string, options?: { findingsLimit?: number; assetsLimit?: number }) =>
    invoke<unknown>("get_scan_snapshot", {
      scanId,
      findingsLimit: options?.findingsLimit ?? DEFAULT_SCAN_SNAPSHOT_FINDINGS_LIMIT,
      assetsLimit: options?.assetsLimit ?? DEFAULT_SCAN_SNAPSHOT_ASSETS_LIMIT,
    }).then(normalizeScanSnapshot),
  listScans: (projectId?: string, options?: { limit?: number; offset?: number }) =>
    invoke<unknown>("list_scans", {
      projectId,
      ...optionalProp("limit", options?.limit),
      ...optionalProp("offset", options?.offset),
    }).then((items) =>
      arrayFrom(items).map(normalizeScanSummary)
    ),

  // Assets e findings
  getAssets: (scanId: string, options?: { limit?: number; offset?: number }) =>
    invoke<unknown>("get_assets", {
      scanId,
      ...optionalProp("limit", options?.limit),
      ...optionalProp("offset", options?.offset),
    }).then((items) => arrayFrom(items).map(normalizeAsset)),
  getAssetRelations: (scanId: string, options?: { limit?: number; offset?: number }) =>
    invoke<unknown>("get_asset_relations", {
      scanId,
      ...optionalProp("limit", options?.limit),
      ...optionalProp("offset", options?.offset),
    }).then((items) => arrayFrom(items).map(normalizeAssetRelation)),
  getFindings: (scanId: string, options?: { limit?: number; offset?: number }) =>
    invoke<unknown>("get_findings", {
      scanId,
      ...optionalProp("limit", options?.limit),
      ...optionalProp("offset", options?.offset),
    }).then((items) => arrayFrom(items).map(normalizeFinding)),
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
  getScanAuditLog: (scanId: string, options?: { limit?: number; offset?: number }) =>
    invoke<unknown>("get_scan_audit_log", {
      scanId,
      limit: options?.limit ?? DEFAULT_SCAN_AUDIT_LIMIT,
      ...optionalProp("offset", options?.offset),
    }).then((items) =>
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
  getReportHistory: (scanId: string, options?: { limit?: number; offset?: number }) =>
    invoke<unknown>("get_report_history", {
      scanId,
      limit: options?.limit ?? DEFAULT_REPORT_HISTORY_LIMIT,
      ...optionalProp("offset", options?.offset),
    }).then((items) => arrayFrom(items).map(normalizeReportHistory)),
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
  getModuleSettingsSchema: getModuleSettingsSchemaCached,
  getModuleSettings: () =>
    invoke<unknown>("get_module_settings").then(normalizeModuleRuntimeSettingsMap),
  setModuleSettings: (
    moduleId: string,
    settings: ModuleRuntimeSettings,
    clearSecrets: string[] = []
  ) =>
    invoke<void>("set_module_settings", {
      moduleId,
      options: settings.options,
      secrets: settings.secrets,
      clearSecrets,
    }),
  getModuleTimeouts: () => invoke<Record<string, number>>("get_module_timeouts"),
  setModuleTimeout: (moduleId: string, timeoutSec: number) =>
    invoke<void>("set_module_timeout", { moduleId, timeoutSec }),
  setModuleTimeouts: (timeouts: Record<string, number>) =>
    invoke<void>("set_module_timeouts", { timeouts }),

  // Comparação de scans
  compareScans: (scanIdA: string, scanIdB: string, options?: { limit?: number }) =>
    invoke<unknown>("compare_scans", {
      scanIdA,
      scanIdB,
      ...optionalProp("limit", options?.limit),
    }).then(normalizeScanComparison),

  // Exportar finding para Jira/GitHub Issues via deep-link
  exportFindingToGitHub: (findingId: string, repoUrl: string) =>
    invoke<string>("export_finding_github", { findingId, repoUrl }),
  exportFindingToJira: (findingId: string, jiraUrl: string, projectKey: string) =>
    invoke<string>("export_finding_jira", { findingId, jiraUrl, projectKey }),

  // Diagnóstico de ferramentas
  toolDiagnostic: () => invoke<unknown>("tool_diagnostic").then(normalizeToolDiagnostic),

  // Core health + crash log
  coreHealth: () => invoke<unknown>("core_health").then(normalizeCoreHealth),
  getCrashLog: () => invoke<unknown>("get_crash_log").then(normalizeCrashLog),
  getNetworkTelemetry: () => invoke<unknown>("get_network_telemetry").then(normalizeNetworkTelemetry),
  restoreMainWindow: () => invoke<void>("restore_main_window"),
  completeQuickTarget: (payload: QuickTargetPlanPayload) =>
    invoke<void>("complete_quick_target", { payload }),

  setCurrentWindowBackgroundColor: async (color: NativeRgbaColor, theme?: NativeWindowTheme) => {
    if (!isTauriRuntime()) return;
    const [{ getCurrentWindow }, { getCurrentWebviewWindow }] = await Promise.all([
      import("@tauri-apps/api/window"),
      import("@tauri-apps/api/webviewWindow"),
    ]);
    const currentWindow = getCurrentWindow();
    await currentWindow.setBackgroundColor(color);
    if (theme) await currentWindow.setTheme(theme);
    await getCurrentWebviewWindow().setBackgroundColor(color);
  },

  checkForAppUpdate: async () => {
    const { check } = await import("@tauri-apps/plugin-updater");
    const update = await check();
    if (!update) return "No update available";
    return `Update available: ${update.version}`;
  },
  installAppUpdate: async () => {
    const [{ check }, { relaunch }] = await Promise.all([
      import("@tauri-apps/plugin-updater"),
      import("@tauri-apps/plugin-process"),
    ]);
    const update = await check();
    if (!update) return "No update available";
    await update.downloadAndInstall();
    await relaunch();
    return `Installed update: ${update.version}`;
  },
};

// ─── Eventos (listen) ────────────────────────────────────────────

export function onScanEvent<K extends keyof ScanEvents>(
  event: K,
  handler: (payload: ScanEvents[K]) => void
): Promise<UnlistenFn> {
  return listen<ScanEvents[K]>(event, (e) =>
    handler(normalizeEventPayload(event, e.payload))
  );
}

export function onAppEvent<K extends keyof AppEvents>(
  event: K,
  handler: (payload: AppEvents[K]) => void
): Promise<UnlistenFn> {
  return listen<AppEvents[K]>(event, (e) => handler(e.payload));
}
