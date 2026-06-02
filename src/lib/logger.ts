type LogLevel = "debug" | "info" | "warn" | "error";

export interface FrontendLogEntry {
  ts: string;
  level: LogLevel;
  event: string;
  fields?: Record<string, unknown>;
}

const MAX_LOGS = 500;
const logs: FrontendLogEntry[] = [];

export function logEvent(level: LogLevel, event: string, fields?: Record<string, unknown>) {
  const entry: FrontendLogEntry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...(fields === undefined ? {} : { fields }),
  };
  logs.push(entry);
  if (logs.length > MAX_LOGS) logs.shift();

  const writer = level === "error" ? console.error : level === "warn" ? console.warn : console.info;
  writer("[orbit]", entry);
  window.dispatchEvent(new CustomEvent("orbit:frontend-log", { detail: entry }));
}

export function getFrontendLogs() {
  return logs.slice();
}

export function setupGlobalErrorLogging() {
  window.addEventListener("error", (event) => {
    logEvent("error", "window.error", {
      message: event.message,
      filename: event.filename,
      lineno: event.lineno,
      colno: event.colno,
      stack: event.error instanceof Error ? event.error.stack : undefined,
    });
  });

  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason;
    logEvent("error", "window.unhandled_rejection", {
      message: reason instanceof Error ? reason.message : String(reason),
      stack: reason instanceof Error ? reason.stack : undefined,
    });
  });
}
