import { invoke } from "@tauri-apps/api/core";

import {
  normalizeCoreHealth,
  normalizeCrashLog,
  normalizeNetworkTelemetry,
} from "../../lib/tauri-normalizers";
import type { CoreHealth, NetworkTelemetry } from "../../lib/tauri";

type NativeRgbaColor = [number, number, number, number];
type NativeWindowTheme = "light" | "dark";

export interface CrashLog {
  entries: string[];
  size_bytes: number;
}

function isTauriRuntime() {
  if (typeof window === "undefined") return false;
  const runtime = window as unknown as Record<string, unknown>;
  return "__TAURI_INTERNALS__" in runtime || "__TAURI__" in runtime;
}

export function coreHealth(): Promise<CoreHealth> {
  return invoke<unknown>("core_health").then(normalizeCoreHealth);
}

export function getCrashLog(): Promise<CrashLog> {
  return invoke<unknown>("get_crash_log").then(normalizeCrashLog);
}

export function getNetworkTelemetry(): Promise<NetworkTelemetry> {
  return invoke<unknown>("get_network_telemetry").then(normalizeNetworkTelemetry);
}

export async function setCurrentWindowBackgroundColor(color: NativeRgbaColor, theme?: NativeWindowTheme) {
  if (!isTauriRuntime()) return;
  const [{ getCurrentWindow }, { getCurrentWebviewWindow }] = await Promise.all([
    import("@tauri-apps/api/window"),
    import("@tauri-apps/api/webviewWindow"),
  ]);
  const currentWindow = getCurrentWindow();
  await currentWindow.setBackgroundColor(color);
  if (theme) await currentWindow.setTheme(theme);
  await getCurrentWebviewWindow().setBackgroundColor(color);
}

export async function checkForAppUpdate() {
  const { check } = await import("@tauri-apps/plugin-updater");
  const update = await check();
  if (!update) return "No update available";
  return `Update available: ${update.version}`;
}

export async function installAppUpdate() {
  const [{ check }, { relaunch }] = await Promise.all([
    import("@tauri-apps/plugin-updater"),
    import("@tauri-apps/plugin-process"),
  ]);
  const update = await check();
  if (!update) return "No update available";
  await update.downloadAndInstall();
  await relaunch();
  return `Installed update: ${update.version}`;
}
