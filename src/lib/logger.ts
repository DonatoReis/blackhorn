type LogLevel = "debug" | "info" | "warn" | "error";

export interface FrontendLogEntry {
  ts: string;
  level: LogLevel;
  event: string;
  fields?: Record<string, unknown>;
}

const MAX_LOGS = 500;
const MAX_FIELD_DEPTH = 4;
const MAX_ARRAY_ITEMS = 24;
const MAX_STRING_LENGTH = 640;
const REDACTED = "[redacted]";
const logs: FrontendLogEntry[] = [];
let globalErrorCleanup: (() => void) | null = null;

export function logEvent(level: LogLevel, event: string, fields?: Record<string, unknown>) {
  const safeFields = fields === undefined ? undefined : sanitizeLogValue(fields);
  const entry: FrontendLogEntry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...(safeFields === undefined ? {} : { fields: safeFields as Record<string, unknown> }),
  };
  logs.push(entry);
  if (logs.length > MAX_LOGS) logs.shift();

  const writer = level === "error" ? console.error : level === "warn" ? console.warn : console.info;
  writer("[blackhorn]", entry);
  window.dispatchEvent(new CustomEvent("orbit:frontend-log", { detail: entry }));
}

export function getFrontendLogs() {
  return logs.slice();
}

export function fingerprintLogValue(value: string) {
  const normalized = value.trim().toLowerCase();
  if (!normalized) return "empty";
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i += 1) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv1a:${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

export function sanitizeLogMessage(value: string) {
  return sanitizeLogString(value);
}

function sanitizeLogValue(value: unknown, key = "", depth = 0): unknown {
  if (isSensitiveKey(key)) return REDACTED;
  if (value == null || typeof value === "boolean" || typeof value === "number") return value;
  if (typeof value === "string") return sanitizeLogString(value);
  if (depth >= MAX_FIELD_DEPTH) return "[max-depth]";
  if (Array.isArray(value)) {
    return value
      .slice(0, MAX_ARRAY_ITEMS)
      .map((item) => sanitizeLogValue(item, key, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [childKey, childValue] of Object.entries(value)) {
      out[childKey] = sanitizeLogValue(childValue, childKey, depth + 1);
    }
    return out;
  }
  return String(value);
}

function isSensitiveKey(key: string) {
  return /token|secret|password|passwd|credential|authorization|api[_-]?key|private[_-]?key|bearer|session|cookie/i.test(key);
}

function sanitizeLogString(value: string) {
  const compact = value.length > MAX_STRING_LENGTH
    ? `${value.slice(0, MAX_STRING_LENGTH)}…`
    : value;
  return compact
    .replace(/(bearer\s+)[a-z0-9._~+/=-]+/gi, `$1${REDACTED}`)
    .replace(/(basic\s+)[a-z0-9+/=._-]+/gi, `$1${REDACTED}`)
    .replace(/(https?:\/\/)[^/?#\s:@]+:[^/?#\s@]+@/gi, `$1${REDACTED}@`)
    .replace(/([?&](?:token|api[_-]?key|secret|password|access_token|refresh_token)=)[^&\s]+/gi, `$1${REDACTED}`)
    .replace(/\b(?:ghp[_-]|github_pat[_-]|glpat-|xox[baprs]?[-_])[a-z0-9_/-]{12,}\b/gi, REDACTED);
}

export function setupGlobalErrorLogging() {
  if (globalErrorCleanup) return globalErrorCleanup;

  const handleError = (event: ErrorEvent) => {
    logEvent("error", "window.error", {
      message: event.message,
      filename: event.filename,
      lineno: event.lineno,
      colno: event.colno,
      stack: event.error instanceof Error ? event.error.stack : undefined,
    });
  };

  const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
    const reason = event.reason;
    logEvent("error", "window.unhandled_rejection", {
      message: reason instanceof Error ? reason.message : String(reason),
      stack: reason instanceof Error ? reason.stack : undefined,
    });
  };

  window.addEventListener("error", handleError);
  window.addEventListener("unhandledrejection", handleUnhandledRejection);

  globalErrorCleanup = () => {
    window.removeEventListener("error", handleError);
    window.removeEventListener("unhandledrejection", handleUnhandledRejection);
    globalErrorCleanup = null;
  };

  return globalErrorCleanup;
}
