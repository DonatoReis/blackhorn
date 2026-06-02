import type { ScanProfile, ScanStatus } from "@/lib/tauri";
import type { Store } from "@tauri-apps/plugin-store";

export interface RecentScan {
  scanId: string;
  target: string;
  profile: ScanProfile;
  status: ScanStatus | "planned" | "idle";
  assetsFound: number;
  findingsCount: number;
  updatedAt: string;
}

const STORAGE_KEY = "orbit.recent_scans.v1";
const STORE_PATH = "recent-scans.json";
const STORE_RECENTS_KEY = "recentScans";
const MAX_RECENTS = 12;
const VALID_PROFILES: ScanProfile[] = ["passive", "safe_active", "fast", "stealth", "standard", "deep", "aggressive"];
const VALID_STATUSES: RecentScan["status"][] = ["planning", "awaiting_approval", "running", "paused", "completed", "failed", "cancelled", "planned", "idle"];

let recentStorePromise: Promise<Store> | null = null;

function isTauriRuntime() {
  if (typeof window === "undefined") return false;
  const runtime = window as unknown as Record<string, unknown>;
  return "__TAURI_INTERNALS__" in runtime || "__TAURI__" in runtime;
}

async function recentStore() {
  if (!isTauriRuntime()) return null;
  recentStorePromise ??= import("@tauri-apps/plugin-store")
    .then(({ Store }) => Store.load(STORE_PATH, {
      defaults: { [STORE_RECENTS_KEY]: [] },
      autoSave: 250,
      overrideDefaults: true,
    }));
  return recentStorePromise;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function cleanRecent(value: unknown): RecentScan | null {
  if (!isObject(value)) return null;
  if (typeof value.scanId !== "string" || typeof value.target !== "string") return null;
  const profile = VALID_PROFILES.includes(value.profile as ScanProfile)
    ? value.profile as ScanProfile
    : "standard";
  const status = VALID_STATUSES.includes(value.status as RecentScan["status"])
    ? value.status as RecentScan["status"]
    : "idle";
  return {
    scanId: value.scanId,
    target: value.target,
    profile,
    status,
    assetsFound: Number.isFinite(Number(value.assetsFound)) ? Number(value.assetsFound) : 0,
    findingsCount: Number.isFinite(Number(value.findingsCount)) ? Number(value.findingsCount) : 0,
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : new Date().toISOString(),
  };
}

function cleanRecentList(raw: unknown) {
  return Array.isArray(raw)
    ? raw.map(cleanRecent).filter((scan): scan is RecentScan => !!scan).slice(0, MAX_RECENTS)
    : [];
}

function loadRecentScansFallback(): RecentScan[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return cleanRecentList(raw);
  } catch {
    return [];
  }
}

function saveRecentScansFallback(scans: RecentScan[]) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(scans.slice(0, MAX_RECENTS)));
  } catch {
    // Ignore storage quota/security failures; recent scans are a convenience cache.
  }
}

function clearRecentScansFallback() {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Store-backed persistence remains authoritative in desktop runtime.
  }
}

export function loadRecentScans(): RecentScan[] {
  return isTauriRuntime() ? [] : loadRecentScansFallback();
}

export async function loadRecentScansFromStore(): Promise<RecentScan[]> {
  const store = await recentStore();
  if (!store) return loadRecentScansFallback();

  try {
    let raw = await store.get<unknown>(STORE_RECENTS_KEY);
    if (raw == null) {
      raw = typeof localStorage === "undefined"
        ? []
        : JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      const migrated = cleanRecentList(raw);
      await store.set(STORE_RECENTS_KEY, migrated);
      await store.save();
      clearRecentScansFallback();
      return migrated;
    }
    const recent = cleanRecentList(raw);
    clearRecentScansFallback();
    return recent;
  } catch {
    return [];
  }
}

export async function saveRecentScans(scans: RecentScan[]) {
  const safeScans = cleanRecentList(scans);
  const store = await recentStore();
  if (!store) {
    saveRecentScansFallback(safeScans);
    return;
  }
  await store.set(STORE_RECENTS_KEY, safeScans);
  await store.save();
  clearRecentScansFallback();
}

export function upsertRecentScan(scans: RecentScan[], next: RecentScan) {
  const timestamp = (value: string) => {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : 0;
  };
  const merged = [
    next,
    ...scans.filter(scan => scan.scanId !== next.scanId && scan.target !== next.target),
  ].sort((a, b) => timestamp(b.updatedAt) - timestamp(a.updatedAt));
  return merged.slice(0, MAX_RECENTS);
}
