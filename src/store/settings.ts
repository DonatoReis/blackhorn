import type { Store } from "@tauri-apps/plugin-store";
import {
  applyAppSettingsToDocument,
  applyNativeWindowBackgroundToCurrentWindow,
} from "./settingsAppearance";
import { mergeAppSettings } from "./settingsMerge";
import { createThemePresets } from "./settingsThemePresets";
import {
  importSettingsOrThemeDocument,
  settingsToYamlDocument,
  themeToYaml as themeToYamlDocument,
} from "./settingsYaml";

export interface AppearanceColors {
  bgBase: string;
  bgSurface: string;
  bgElevated: string;
  bgMuted: string;
  border: string;
  borderActive: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accentOrange: string;
  accentOrangeGlow: string;
  accentTeal: string;
  accentTealDim: string;
  critical: string;
  high: string;
  medium: string;
  low: string;
  info: string;
}

export interface AppSettings {
  general: {
    bootAnimation: boolean;
    reduceMotion: boolean;
    reduceEffects: boolean;
    showNotifications: boolean;
    compactMode: boolean;
    uiScale: number;
    firstRunComplete: boolean;
    /** Código de idioma ('pt-BR' | 'en' | 'es' | 'zh' | 'ru') ou 'auto' para detectar pelo SO. */
    language: string;
  };
  appearance: {
    colors: AppearanceColors;
    glassEnabled: boolean;
    glassOpacity: number;
    glassBlurIntensity: "subtle" | "medium" | "strong";
    shellBackgroundMode: "glass" | "solid";
  };
  font: {
    family: string;
    monoFamily: string;
    baseSize: number;
    lineHeight: number;
  };
  shortcuts: {
    commandPalette: string;
    settings: string;
    target: string;
    progress: string;
    findings: string;
    report: string;
    tools: string;
    recent: string;
  };
  paths: {
    toolsDir: string;
    evidenceDir: string;
    reportsDir: string;
  };
  scan: {
    globalRateLimit: number;
    disabledModules: string[];
    customProfiles: Array<{
      id: string;
      label: string;
      rateLimit: number;
      enabled: boolean;
    }>;
  };
  integrations: {
    webhookUrl: string;
    webhookEnabled: boolean;
    proxyUrl: string;
    proxyEnabled: boolean;
    notificationsEnabled: boolean;
  };
  moduleTimeouts: Record<string, number>;
  branding: {
    companyName: string;
    analystName: string;
    reportFooter: string;
    primaryColor: string;
  };
}

const STORE_PATH = "settings.json";
const STORE_SETTINGS_KEY = "appSettings";
export const GLASS_OPACITY_MIN = 0.35;
export const GLASS_OPACITY_MAX = 1;

let settingsStorePromise: Promise<Store> | null = null;

function isTauriRuntime() {
  if (typeof window === "undefined") return false;
  const runtime = window as unknown as Record<string, unknown>;
  return "__TAURI_INTERNALS__" in runtime || "__TAURI__" in runtime;
}

async function settingsStore() {
  if (!isTauriRuntime()) return null;
  settingsStorePromise ??= import("@tauri-apps/plugin-store")
    .then(({ Store }) => Store.load(STORE_PATH, {
      defaults: { [STORE_SETTINGS_KEY]: cloneSettings(DEFAULT_APP_SETTINGS) },
      autoSave: 250,
      overrideDefaults: true,
    }));
  return settingsStorePromise;
}

export type ColorKey = keyof AppearanceColors;
export type ThemePresetMode = "dark" | "light";

export interface ThemePreset {
  id: string;
  label: string;
  mode: ThemePresetMode;
  colors: AppearanceColors;
}

export const COLOR_FIELDS: Array<{ key: ColorKey; label: string; cssVar: string; group: "SURFACE" | "TEXT" | "ACCENT" | "SEVERITY" }> = [
  { key: "bgBase", label: "Base", cssVar: "--bg-base", group: "SURFACE" },
  { key: "bgSurface", label: "Surface", cssVar: "--bg-surface", group: "SURFACE" },
  { key: "bgElevated", label: "Elevated", cssVar: "--bg-elevated", group: "SURFACE" },
  { key: "bgMuted", label: "Muted", cssVar: "--bg-muted", group: "SURFACE" },
  { key: "border", label: "Border", cssVar: "--border", group: "SURFACE" },
  { key: "borderActive", label: "Border Active", cssVar: "--border-active", group: "SURFACE" },
  { key: "textPrimary", label: "Primary", cssVar: "--text-primary", group: "TEXT" },
  { key: "textSecondary", label: "Secondary", cssVar: "--text-secondary", group: "TEXT" },
  { key: "textMuted", label: "Muted", cssVar: "--text-muted", group: "TEXT" },
  { key: "accentOrange", label: "Orange", cssVar: "--accent-orange", group: "ACCENT" },
  { key: "accentOrangeGlow", label: "Orange Glow", cssVar: "--accent-orange-glow", group: "ACCENT" },
  { key: "accentTeal", label: "Teal", cssVar: "--accent-teal", group: "ACCENT" },
  { key: "accentTealDim", label: "Teal Dim", cssVar: "--accent-teal-dim", group: "ACCENT" },
  { key: "critical", label: "Critical", cssVar: "--critical", group: "SEVERITY" },
  { key: "high", label: "High", cssVar: "--high", group: "SEVERITY" },
  { key: "medium", label: "Medium", cssVar: "--medium", group: "SEVERITY" },
  { key: "low", label: "Low", cssVar: "--low", group: "SEVERITY" },
  { key: "info", label: "Info", cssVar: "--info", group: "SEVERITY" },
];

export const FONT_OPTIONS = [
  { label: "IBM Plex Mono", value: "'IBM Plex Mono', 'JetBrains Mono', 'Azeret Mono', monospace" },
  { label: "JetBrains Mono", value: "'JetBrains Mono', 'IBM Plex Mono', monospace" },
  { label: "Azeret Mono", value: "'Azeret Mono', 'IBM Plex Mono', monospace" },
  { label: "System Mono", value: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace" },
  { label: "System Sans", value: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" },
];

export const DEFAULT_APP_SETTINGS: AppSettings = {
  general: {
    bootAnimation: true,
    reduceMotion: false,
    reduceEffects: false,
    showNotifications: true,
    compactMode: false,
    uiScale: 1,
    firstRunComplete: false,
    language: 'auto', // 'auto' = detectar pelo locale do SO via navigator.language
  },
  appearance: {
    glassEnabled: true,
    glassOpacity: 0.82,
    glassBlurIntensity: "subtle",
    shellBackgroundMode: "solid",
    colors: {
      bgBase: "#0a0a0a",
      bgSurface: "#111316",
      bgElevated: "#1a1d22",
      bgMuted: "#252830",
      border: "#2a2d33",
      borderActive: "#3d4047",
      textPrimary: "#f0f0f0",
      textSecondary: "#6b7080",
      textMuted: "#3d4047",
      accentOrange: "#e65c00",
      accentOrangeGlow: "#ff6b1a",
      accentTeal: "#00c8cc",
      accentTealDim: "#00888a",
      critical: "#ff3b30",
      high: "#e65c00",
      medium: "#f5a623",
      low: "#4a90d9",
      info: "#6b7080",
    },
  },
  font: {
    family: FONT_OPTIONS[0]?.value ?? "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
    monoFamily: FONT_OPTIONS[3]?.value ?? "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
    baseSize: 12,
    lineHeight: 1.45,
  },
  shortcuts: {
    commandPalette: "Meta+K",
    settings: "Meta+,",
    target: "Meta+1",
    progress: "Meta+2",
    findings: "Meta+3",
    report: "Meta+4",
    tools: "Meta+5",
    recent: "Meta+6",
  },
  paths: {
    toolsDir: "~/.blackhorn/tools",
    evidenceDir: "~/.blackhorn/evidence",
    reportsDir: "~/.blackhorn/reports",
  },
  scan: {
    globalRateLimit: 10,
    disabledModules: [],
    customProfiles: [
      { id: "stealth", label: "STEALTH", rateLimit: 1, enabled: false },
      { id: "burst", label: "BURST", rateLimit: 25, enabled: false },
    ],
  },
  integrations: {
    webhookUrl: "",
    webhookEnabled: false,
    proxyUrl: "",
    proxyEnabled: false,
    notificationsEnabled: true,
  },
  moduleTimeouts: {},
  branding: {
    companyName: "BLACKHORN Security",
    analystName: "",
    reportFooter: "Confidential — For authorized use only",
    primaryColor: "#00c8cc",
  },
};

export const THEME_PRESETS: ThemePreset[] = createThemePresets(DEFAULT_APP_SETTINGS);

export function sameAppearanceColors(a: AppearanceColors, b: AppearanceColors) {
  return COLOR_FIELDS.every((field) => a[field.key].toLowerCase() === b[field.key].toLowerCase());
}

const STORAGE_KEY = "blackhorn.app.settings.v1";
const LEGACY_STORAGE_KEY = "orbit.app.settings.v1";

function settingsForWebStorage(settings: AppSettings): AppSettings {
  const safe = cloneSettings(settings);
  safe.integrations.webhookUrl = "";
  safe.integrations.webhookEnabled = false;
  safe.integrations.proxyUrl = "";
  safe.integrations.proxyEnabled = false;
  return safe;
}

export function cloneSettings(settings: AppSettings): AppSettings {
  return {
    general: { ...settings.general },
    appearance: { ...settings.appearance, colors: { ...settings.appearance.colors } },
    font: { ...settings.font },
    shortcuts: { ...settings.shortcuts },
    paths: { ...settings.paths },
    scan: {
      ...settings.scan,
      disabledModules: [...settings.scan.disabledModules],
      customProfiles: settings.scan.customProfiles.map((profile) => ({ ...profile })),
    },
    integrations: { ...settings.integrations },
    moduleTimeouts: { ...settings.moduleTimeouts },
    branding: { ...settings.branding },
  };
}

export function mergeSettings(raw: unknown): AppSettings {
  return mergeAppSettings(raw, DEFAULT_APP_SETTINGS, COLOR_FIELDS, cloneSettings, {
    glassOpacityMin: GLASS_OPACITY_MIN,
    glassOpacityMax: GLASS_OPACITY_MAX,
  });
}

function loadAppSettingsFallback(): AppSettings {
  if (typeof localStorage === "undefined") return cloneSettings(DEFAULT_APP_SETTINGS);
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    const legacyStored = stored == null ? localStorage.getItem(LEGACY_STORAGE_KEY) : null;
    const merged = mergeSettings(JSON.parse(stored ?? legacyStored ?? "null"));
    const safe = settingsForWebStorage(merged);
    if (
      legacyStored != null ||
      merged.integrations.webhookUrl ||
      merged.integrations.webhookEnabled ||
      merged.integrations.proxyUrl ||
      merged.integrations.proxyEnabled
    ) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(safe));
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    }
    return safe;
  } catch {
    return cloneSettings(DEFAULT_APP_SETTINGS);
  }
}

function saveAppSettingsFallback(settings: AppSettings) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settingsForWebStorage(settings)));
    localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // Settings remain applied in-memory even if local persistence is unavailable.
  }
}

function clearAppSettingsFallback() {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // Ignore storage failures; Tauri Store remains the source of truth in desktop runtime.
  }
}

export function loadAppSettings(): AppSettings {
  return isTauriRuntime()
    ? cloneSettings(DEFAULT_APP_SETTINGS)
    : loadAppSettingsFallback();
}

export async function loadAppSettingsFromStore(): Promise<AppSettings> {
  const store = await settingsStore();
  if (!store) return loadAppSettingsFallback();

  try {
    const raw = await store.get<unknown>(STORE_SETTINGS_KEY);
    if (raw == null) {
      clearAppSettingsFallback();
      return cloneSettings(DEFAULT_APP_SETTINGS);
    }
    const merged = mergeSettings(raw);
    clearAppSettingsFallback();
    return merged;
  } catch {
    return cloneSettings(DEFAULT_APP_SETTINGS);
  }
}

export async function saveAppSettings(settings: AppSettings) {
  const store = await settingsStore();
  if (!store) {
    saveAppSettingsFallback(settings);
    return;
  }
  await store.set(STORE_SETTINGS_KEY, settings);
  await store.save();
  clearAppSettingsFallback();
}

export function applyAppSettings(settings: AppSettings) {
  applyAppSettingsToDocument(settings, COLOR_FIELDS, {
    defaultOpacity: DEFAULT_APP_SETTINGS.appearance.glassOpacity,
    min: GLASS_OPACITY_MIN,
    max: GLASS_OPACITY_MAX,
  });
}

export async function applyNativeWindowBackground(settings: AppSettings) {
  await applyNativeWindowBackgroundToCurrentWindow(settings, {
    defaultOpacity: DEFAULT_APP_SETTINGS.appearance.glassOpacity,
    min: GLASS_OPACITY_MIN,
    max: GLASS_OPACITY_MAX,
  });
}

export function settingsToYaml(settings: AppSettings) {
  return settingsToYamlDocument(settings, COLOR_FIELDS);
}

export function themeToYaml(settings: AppSettings) {
  return themeToYamlDocument(settings);
}

export function importSettingsOrTheme(text: string, current: AppSettings): AppSettings {
  return importSettingsOrThemeDocument(text, current, mergeSettings);
}
