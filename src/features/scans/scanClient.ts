import { invoke } from "@tauri-apps/api/core";

import {
  arrayFrom,
  normalizeAuditEvent,
  normalizeModulePolicy,
  normalizeScanComparison,
  normalizeScanJob,
  normalizeScanPlan,
  normalizeScanSnapshot,
  normalizeScanSummary,
  optionalProp,
} from "../../lib/tauri-normalizers";
import type {
  AuditEvent,
  ModulePolicyPreview,
  QuickTargetPlanPayload,
  ScanComparison,
  ScanJob,
  ScanPlanPreview,
  ScanSnapshot,
  ScanSummary,
  TargetInput,
} from "../../lib/tauri";

const DEFAULT_SCAN_SNAPSHOT_FINDINGS_LIMIT = 250;
const DEFAULT_SCAN_SNAPSHOT_ASSETS_LIMIT = 800;
const DEFAULT_SCAN_JOBS_LIMIT = 200;
const DEFAULT_SCAN_AUDIT_LIMIT = 200;

export function analyzeTarget(input: TargetInput): Promise<ScanPlanPreview> {
  return invoke<unknown>("analyze_target", { input }).then(normalizeScanPlan);
}

export function startScan(
  scanId: string,
  options?: { disabledModules?: string[]; rateLimitPerSec?: number; moduleStages?: string[][] }
) {
  const payload = {
    scanId,
    disabledModules: options?.disabledModules ?? [],
    ...optionalProp("rateLimitPerSec", options?.rateLimitPerSec),
    ...optionalProp("moduleStages", options?.moduleStages),
  };
  return invoke<void>("start_scan", payload);
}

export function previewScanModulePolicy(
  scanId: string,
  disabledModules: string[],
  moduleStages?: string[][]
): Promise<ModulePolicyPreview> {
  return invoke<unknown>("preview_scan_module_policy", {
    scanId,
    disabledModules,
    ...optionalProp("moduleStages", moduleStages),
  }).then(normalizeModulePolicy);
}

export function cancelScan(scanId: string) {
  return invoke<void>("cancel_scan", { scanId });
}

export function pauseScan(scanId: string) {
  return invoke<void>("pause_scan", { scanId });
}

export function resumeScan(scanId: string) {
  return invoke<void>("resume_scan", { scanId });
}

export function approveScan(
  scanId: string,
  options?: { disabledModules?: string[]; rateLimitPerSec?: number; moduleStages?: string[][] }
) {
  const payload = {
    scanId,
    disabledModules: options?.disabledModules ?? [],
    ...optionalProp("rateLimitPerSec", options?.rateLimitPerSec),
    ...optionalProp("moduleStages", options?.moduleStages),
  };
  return invoke<void>("approve_scan", payload);
}

export function getScanSummary(scanId: string): Promise<ScanSummary> {
  return invoke<unknown>("get_scan_summary", { scanId }).then(normalizeScanSummary);
}

export function getScanJobs(scanId: string, options?: { limit?: number; offset?: number }): Promise<ScanJob[]> {
  return invoke<unknown>("get_scan_jobs", {
    scanId,
    limit: options?.limit ?? DEFAULT_SCAN_JOBS_LIMIT,
    ...optionalProp("offset", options?.offset),
  }).then((items) => arrayFrom(items).map(normalizeScanJob));
}

export function getScanSnapshot(
  scanId: string,
  options?: { findingsLimit?: number; assetsLimit?: number }
): Promise<ScanSnapshot> {
  return invoke<unknown>("get_scan_snapshot", {
    scanId,
    findingsLimit: options?.findingsLimit ?? DEFAULT_SCAN_SNAPSHOT_FINDINGS_LIMIT,
    assetsLimit: options?.assetsLimit ?? DEFAULT_SCAN_SNAPSHOT_ASSETS_LIMIT,
  }).then(normalizeScanSnapshot);
}

export function listScans(projectId?: string, options?: { limit?: number; offset?: number }): Promise<ScanSummary[]> {
  return invoke<unknown>("list_scans", {
    projectId,
    ...optionalProp("limit", options?.limit),
    ...optionalProp("offset", options?.offset),
  }).then((items) => arrayFrom(items).map(normalizeScanSummary));
}

export function retryModule(scanId: string, moduleId: string) {
  return invoke<void>("retry_module", { scanId, moduleId });
}

export function getScanAuditLog(scanId: string, options?: { limit?: number; offset?: number }): Promise<AuditEvent[]> {
  return invoke<unknown>("get_scan_audit_log", {
    scanId,
    limit: options?.limit ?? DEFAULT_SCAN_AUDIT_LIMIT,
    ...optionalProp("offset", options?.offset),
  }).then((items) => arrayFrom(items).map(normalizeAuditEvent));
}

export function compareScans(scanIdA: string, scanIdB: string, options?: { limit?: number }): Promise<ScanComparison> {
  return invoke<unknown>("compare_scans", {
    scanIdA,
    scanIdB,
    ...optionalProp("limit", options?.limit),
  }).then(normalizeScanComparison);
}

export function completeQuickTarget(payload: QuickTargetPlanPayload) {
  return invoke<void>("complete_quick_target", { payload });
}
