import { invoke } from "@tauri-apps/api/core";

import { arrayFrom, normalizeEvidence, normalizeReportHistory, optionalProp } from "../../lib/tauri-normalizers";
import type { Evidence, ReportHistory, ReportOutputFormat } from "../../lib/tauri";

const DEFAULT_REPORT_HISTORY_LIMIT = 50;

export type ReportType = "technical" | "executive";

export interface ReportBranding {
  companyName?: string;
  analystName?: string;
  footerText?: string;
  primaryColor?: string;
}

export function generateReport(
  scanId: string,
  format: ReportOutputFormat,
  reportType: ReportType = "technical",
  branding?: ReportBranding
) {
  return invoke<string>("generate_report", { scanId, format, reportType, ...branding });
}

export function getReportHistory(scanId: string, options?: { limit?: number; offset?: number }): Promise<ReportHistory[]> {
  return invoke<unknown>("get_report_history", {
    scanId,
    limit: options?.limit ?? DEFAULT_REPORT_HISTORY_LIMIT,
    ...optionalProp("offset", options?.offset),
  }).then((items) => arrayFrom(items).map(normalizeReportHistory));
}

export function openReportFile(filePath: string) {
  return invoke<void>("open_report_file", { filePath });
}

export function revealReportFile(filePath: string) {
  return invoke<void>("reveal_report_file", { filePath });
}

export function downloadReportFile(filePath: string) {
  return invoke<string>("download_report_file", { filePath });
}

export function getFindingEvidence(findingId: string): Promise<Evidence[]> {
  return invoke<unknown>("get_finding_evidence", { findingId }).then((items) =>
    arrayFrom(items).map(normalizeEvidence)
  );
}

export function exportEvidence(findingId: string) {
  return invoke<string>("export_evidence_zip", { findingId });
}
