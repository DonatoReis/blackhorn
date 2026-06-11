import { invoke } from "@tauri-apps/api/core";

import { normalizeToolDiagnostic, normalizeToolsResponse } from "../../lib/tauri-normalizers";
import type { ToolDiagnosticResult, ToolInfo, ToolsResponse } from "../../lib/tauri";

export function checkTools(): Promise<ToolInfo[]> {
  return invoke<unknown>("check_tools").then((response) => normalizeToolsResponse(response).tools);
}

export function checkToolsFull(): Promise<ToolsResponse> {
  return invoke<unknown>("check_tools").then(normalizeToolsResponse);
}

export function downloadTools(toolIds: string[]) {
  return invoke<void>("download_tools", { toolIds });
}

export function updateTool(toolId: string) {
  return invoke<void>("update_tool", { toolId });
}

export function updateTools() {
  return invoke<void>("update_tools");
}

export function repairTools() {
  return invoke<void>("repair_tools");
}

export function toolDiagnostic(): Promise<ToolDiagnosticResult> {
  return invoke<unknown>("tool_diagnostic").then(normalizeToolDiagnostic);
}
