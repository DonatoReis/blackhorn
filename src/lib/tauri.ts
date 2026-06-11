import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { sanitizeLogMessage } from "./logger";
import { isRecord } from "./tauri-normalizers";
import { normalizeEventPayload } from "./tauri-event-normalizers";

import type { AppError, AppErrorCode, AppEvents, ScanEvents } from "./tauri-types";
export type * from "./tauri-types";

const APP_ERROR_CODES: ReadonlySet<AppErrorCode> = new Set([
  "not_found",
  "invalid_input",
  "permission_denied",
  "network",
  "io",
  "internal",
]);
function isTauriRuntime() {
  if (typeof window === "undefined") return false;
  const runtime = window as unknown as Record<string, unknown>;
  return "__TAURI_INTERNALS__" in runtime || "__TAURI__" in runtime;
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
