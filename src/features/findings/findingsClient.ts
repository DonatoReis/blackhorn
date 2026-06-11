import { invoke } from "@tauri-apps/api/core";

import { arrayFrom, normalizeFinding, optionalProp } from "../../lib/tauri-normalizers";
import type { Finding, FindingStatus } from "../../lib/tauri";

export function getFindings(scanId: string, options?: { limit?: number; offset?: number }): Promise<Finding[]> {
  return invoke<unknown>("get_findings", {
    scanId,
    ...optionalProp("limit", options?.limit),
    ...optionalProp("offset", options?.offset),
  }).then((items) => arrayFrom(items).map(normalizeFinding));
}

export function updateFindingStatus(findingId: string, status: FindingStatus, reason?: string) {
  return invoke<void>("update_finding_status", { findingId, status, reason });
}

export function updateFindingNotes(findingId: string, notes: string) {
  return invoke<void>("update_finding_notes", { findingId, notes });
}

export function updateFindingTags(findingId: string, tags: string[]) {
  return invoke<void>("update_finding_tags", { findingId, tags });
}

export function exportFindingToGitHub(findingId: string, repoUrl: string) {
  return invoke<string>("export_finding_github", { findingId, repoUrl });
}

export function exportFindingToJira(findingId: string, jiraUrl: string, projectKey: string) {
  return invoke<string>("export_finding_jira", { findingId, jiraUrl, projectKey });
}
