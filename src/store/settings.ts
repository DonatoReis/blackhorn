import type { Store } from "@tauri-apps/plugin-store";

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
    toolsDir: "~/.orbit/tools",
    evidenceDir: "~/.orbit/evidence",
    reportsDir: "~/.orbit/reports",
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
    companyName: "ORBIT Security",
    analystName: "",
    reportFooter: "Confidential — For authorized use only",
    primaryColor: "#00c8cc",
  },
};

export const THEME_PRESETS: ThemePreset[] = [
  { id: "orbit", label: "Orbit", mode: "dark", colors: DEFAULT_APP_SETTINGS.appearance.colors },
  {
    id: "photon-dark",
    label: "Photon Dark",
    mode: "dark",
    colors: {
      ...DEFAULT_APP_SETTINGS.appearance.colors,
      bgBase: "#191919",
      bgSurface: "#121212",
      bgElevated: "#202020",
      bgMuted: "#2a2a2a",
      border: "#303030",
      borderActive: "#4a4a4a",
      textPrimary: "#f1f1f1",
      textSecondary: "#9a9a9a",
      textMuted: "#666666",
      accentOrange: "#7129ff",
      accentOrangeGlow: "#905aff",
      accentTeal: "#28b9ff",
      accentTealDim: "#2883ff",
      critical: "#ba5aff",
      high: "#a52aff",
      medium: "#3d2aff",
      low: "#2b4fff",
      info: "#657b83",
    },
  },
  {
    id: "photon-light",
    label: "Photon Light",
    mode: "light",
    colors: {
      ...DEFAULT_APP_SETTINGS.appearance.colors,
      bgBase: "#efefef",
      bgSurface: "#edeff1",
      bgElevated: "#ffffff",
      bgMuted: "#dedfe2",
      border: "#d0d3d8",
      borderActive: "#aeb4bf",
      textPrimary: "#2b2c32",
      textSecondary: "#70727a",
      textMuted: "#a0a1a5",
      accentOrange: "#7129ff",
      accentOrangeGlow: "#905aff",
      accentTeal: "#28b9ff",
      accentTealDim: "#2883ff",
      critical: "#ba5aff",
      high: "#a52aff",
      medium: "#3d2aff",
      low: "#2b4fff",
      info: "#657b83",
    },
  },
  {
    id: "arctic",
    label: "Arctic",
    mode: "dark",
    colors: {
      ...DEFAULT_APP_SETTINGS.appearance.colors,
      bgBase: "#071013",
      bgSurface: "#0f1a1d",
      bgElevated: "#18272b",
      bgMuted: "#21353a",
      border: "#28454b",
      borderActive: "#3f6b73",
      textPrimary: "#eef8fa",
      textSecondary: "#7fa1a8",
      textMuted: "#46636a",
      accentOrange: "#ff8a3d",
      accentOrangeGlow: "#ffab70",
      accentTeal: "#61f2ff",
      accentTealDim: "#1ca7b4",
    },
  },
  {
    id: "ember",
    label: "Ember",
    mode: "dark",
    colors: {
      ...DEFAULT_APP_SETTINGS.appearance.colors,
      bgBase: "#0d0908",
      bgSurface: "#17110f",
      bgElevated: "#211916",
      bgMuted: "#30231f",
      border: "#3c2b25",
      borderActive: "#654235",
      textPrimary: "#f5f0ed",
      textSecondary: "#9a8075",
      textMuted: "#5a443c",
      accentOrange: "#ff6a22",
      accentOrangeGlow: "#ff8c4f",
      accentTeal: "#4ed6c4",
      accentTealDim: "#278a7d",
    },
  },
  {
    id: "mono",
    label: "Mono",
    mode: "dark",
    colors: {
      ...DEFAULT_APP_SETTINGS.appearance.colors,
      bgBase: "#090a0c",
      bgSurface: "#121419",
      bgElevated: "#1b1f27",
      bgMuted: "#262b35",
      border: "#303744",
      borderActive: "#4a5568",
      textPrimary: "#f5f7fa",
      textSecondary: "#8f9aad",
      textMuted: "#4c5666",
      accentOrange: "#b8c2d6",
      accentOrangeGlow: "#d6deeb",
      accentTeal: "#ffffff",
      accentTealDim: "#9aa4b5",
    },
  },
  {
    id: "aether",
    label: "Aether",
    mode: "dark",
    colors: {
      ...DEFAULT_APP_SETTINGS.appearance.colors,
      bgBase: "#07111f",
      bgSurface: "#0d1828",
      bgElevated: "#142438",
      bgMuted: "#1d3148",
      border: "#263d58",
      borderActive: "#426b93",
      textPrimary: "#f0f7ff",
      textSecondary: "#86a4bd",
      textMuted: "#4f6b82",
      accentOrange: "#ff7a59",
      accentOrangeGlow: "#ff9f7f",
      accentTeal: "#36d9ff",
      accentTealDim: "#1687c7",
      critical: "#ff5c93",
      high: "#ff7a59",
      medium: "#ffd166",
      low: "#5c7cfa",
      info: "#86a4bd",
    },
  },
  {
    id: "onyx-gold",
    label: "Onyx Gold",
    mode: "dark",
    colors: {
      ...DEFAULT_APP_SETTINGS.appearance.colors,
      bgBase: "#0d0d0b",
      bgSurface: "#151511",
      bgElevated: "#202016",
      bgMuted: "#2b2a1d",
      border: "#3b3826",
      borderActive: "#766b36",
      textPrimary: "#f4f0df",
      textSecondary: "#a89f78",
      textMuted: "#5f5941",
      accentOrange: "#ffb84d",
      accentOrangeGlow: "#ffd27a",
      accentTeal: "#3ce7c4",
      accentTealDim: "#159c86",
      critical: "#ff4d6d",
      high: "#ff8d4d",
      medium: "#ffcb5c",
      low: "#5ea2ff",
      info: "#8b8d80",
    },
  },
  {
    id: "plasma",
    label: "Plasma",
    mode: "dark",
    colors: {
      ...DEFAULT_APP_SETTINGS.appearance.colors,
      bgBase: "#100b18",
      bgSurface: "#181023",
      bgElevated: "#241733",
      bgMuted: "#302043",
      border: "#3f2a58",
      borderActive: "#7d56a6",
      textPrimary: "#f7f1ff",
      textSecondary: "#a892bd",
      textMuted: "#615071",
      accentOrange: "#ff4fd8",
      accentOrangeGlow: "#ff82e6",
      accentTeal: "#41f0d0",
      accentTealDim: "#20a993",
      critical: "#ff4d6d",
      high: "#ff4fd8",
      medium: "#ffd166",
      low: "#6c8cff",
      info: "#a892bd",
    },
  },
  {
    id: "graphite",
    label: "Graphite",
    mode: "dark",
    colors: {
      ...DEFAULT_APP_SETTINGS.appearance.colors,
      bgBase: "#111417",
      bgSurface: "#171b20",
      bgElevated: "#20262d",
      bgMuted: "#2b333d",
      border: "#36414d",
      borderActive: "#526173",
      textPrimary: "#eef2f6",
      textSecondary: "#93a1b1",
      textMuted: "#5b6875",
      accentOrange: "#ffb86b",
      accentOrangeGlow: "#ffd19b",
      accentTeal: "#4aa3ff",
      accentTealDim: "#2a6db4",
      critical: "#ff6b81",
      high: "#ff9f43",
      medium: "#ffd166",
      low: "#4aa3ff",
      info: "#93a1b1",
    },
  },
  {
    id: "ivory-neon",
    label: "Ivory Neon",
    mode: "light",
    colors: {
      ...DEFAULT_APP_SETTINGS.appearance.colors,
      bgBase: "#f7f7f2",
      bgSurface: "#ffffff",
      bgElevated: "#f0f2f5",
      bgMuted: "#e4e7ec",
      border: "#d5dae1",
      borderActive: "#aeb8c5",
      textPrimary: "#20242b",
      textSecondary: "#69727f",
      textMuted: "#9aa3ad",
      accentOrange: "#ff4d6d",
      accentOrangeGlow: "#ff7a91",
      accentTeal: "#006cff",
      accentTealDim: "#004bd1",
      critical: "#d72657",
      high: "#ff4d6d",
      medium: "#b67900",
      low: "#006cff",
      info: "#69727f",
    },
  },
  {
    id: "mint-lab",
    label: "Mint Lab",
    mode: "light",
    colors: {
      ...DEFAULT_APP_SETTINGS.appearance.colors,
      bgBase: "#eef7f4",
      bgSurface: "#f8fffc",
      bgElevated: "#e4f1ed",
      bgMuted: "#d5e7e1",
      border: "#c2d8d0",
      borderActive: "#8fb7aa",
      textPrimary: "#1d2d2a",
      textSecondary: "#5f7770",
      textMuted: "#91aaa2",
      accentOrange: "#ff6b4a",
      accentOrangeGlow: "#ff947d",
      accentTeal: "#009f8f",
      accentTealDim: "#00766c",
      critical: "#d9485f",
      high: "#ff6b4a",
      medium: "#ad7f00",
      low: "#2374e1",
      info: "#5f7770",
    },
  },
  {
    id: "porcelain",
    label: "Porcelain",
    mode: "light",
    colors: {
      ...DEFAULT_APP_SETTINGS.appearance.colors,
      bgBase: "#f3f5f8",
      bgSurface: "#ffffff",
      bgElevated: "#e9edf3",
      bgMuted: "#dfe5ee",
      border: "#cbd3df",
      borderActive: "#9eabbd",
      textPrimary: "#18202b",
      textSecondary: "#637083",
      textMuted: "#9aa5b5",
      accentOrange: "#8f4cff",
      accentOrangeGlow: "#a875ff",
      accentTeal: "#007aff",
      accentTealDim: "#005dbf",
      critical: "#d92d59",
      high: "#f97316",
      medium: "#b7791f",
      low: "#2563eb",
      info: "#637083",
    },
  },
];

export function sameAppearanceColors(a: AppearanceColors, b: AppearanceColors) {
  return COLOR_FIELDS.every((field) => a[field.key].toLowerCase() === b[field.key].toLowerCase());
}

const STORAGE_KEY = "orbit.app.settings.v1";

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function cleanHex(value: unknown, fallback: string) {
  if (typeof value !== "string") return fallback;
  return /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
}

function cleanNumber(value: unknown, fallback: number, min: number, max: number) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(max, Math.max(min, numeric));
}

function cleanBool(value: unknown, fallback: boolean) {
  return typeof value === "boolean" ? value : fallback;
}

function cleanStringList(value: unknown, fallback: string[] = []) {
  if (!Array.isArray(value)) return [...fallback];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const clean = item.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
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
  if (!isObject(raw)) return cloneSettings(DEFAULT_APP_SETTINGS);
  const general = isObject(raw.general) ? raw.general : {};
  const appearance = isObject(raw.appearance) ? raw.appearance : {};
  const colors = isObject(appearance.colors) ? appearance.colors : {};
  const font = isObject(raw.font) ? raw.font : {};
  const shortcuts = isObject(raw.shortcuts) ? raw.shortcuts : {};
  const paths = isObject(raw.paths) ? raw.paths : {};
  const scan = isObject(raw.scan) ? raw.scan : {};
  const integrations = isObject(raw.integrations) ? raw.integrations : {};
  const branding = isObject(raw.branding) ? raw.branding : {};
  const moduleTimeouts = isObject(raw.moduleTimeouts)
    ? raw.moduleTimeouts
    : typeof raw.moduleTimeoutsJson === "string"
      ? (() => {
          try {
            const parsedTimeouts = JSON.parse(raw.moduleTimeoutsJson);
            return isObject(parsedTimeouts) ? parsedTimeouts : {};
          } catch {
            return {};
          }
        })()
      : {};

  const next = cloneSettings(DEFAULT_APP_SETTINGS);
  next.general.bootAnimation = cleanBool(general.bootAnimation, next.general.bootAnimation);
  next.general.reduceMotion = cleanBool(general.reduceMotion, next.general.reduceMotion);
  next.general.reduceEffects = cleanBool(general.reduceEffects, next.general.reduceEffects);
  next.general.showNotifications = cleanBool(general.showNotifications, next.general.showNotifications);
  next.general.compactMode = cleanBool(general.compactMode, next.general.compactMode);
  next.general.firstRunComplete = cleanBool(general.firstRunComplete, next.general.firstRunComplete);
  next.general.uiScale = cleanNumber(general.uiScale, next.general.uiScale, 0.85, 1.25);
  const VALID_LANGS = ['pt-BR', 'en', 'es', 'zh', 'ru', 'auto']
  if (typeof general.language === 'string' && VALID_LANGS.includes(general.language)) {
    next.general.language = general.language
  }
  for (const field of COLOR_FIELDS) {
    next.appearance.colors[field.key] = cleanHex(colors[field.key], next.appearance.colors[field.key]);
  }
  next.appearance.glassEnabled = cleanBool(appearance.glassEnabled, next.appearance.glassEnabled);
  next.appearance.glassOpacity = cleanNumber(
    appearance.glassOpacity,
    next.appearance.glassOpacity,
    GLASS_OPACITY_MIN,
    GLASS_OPACITY_MAX,
  );
  if (
    appearance.glassBlurIntensity === "subtle" ||
    appearance.glassBlurIntensity === "medium" ||
    appearance.glassBlurIntensity === "strong"
  ) {
    next.appearance.glassBlurIntensity = appearance.glassBlurIntensity;
  }
  next.font.family = typeof font.family === "string" && font.family.trim() ? font.family : next.font.family;
  next.font.monoFamily = typeof font.monoFamily === "string" && font.monoFamily.trim() ? font.monoFamily : next.font.monoFamily;
  next.font.baseSize = cleanNumber(font.baseSize, next.font.baseSize, 10, 16);
  next.font.lineHeight = cleanNumber(font.lineHeight, next.font.lineHeight, 1.15, 1.8);
  for (const key of Object.keys(next.shortcuts) as Array<keyof AppSettings["shortcuts"]>) {
    next.shortcuts[key] = typeof shortcuts[key] === "string" && String(shortcuts[key]).trim()
      ? String(shortcuts[key]).trim()
      : next.shortcuts[key];
  }
  for (const key of Object.keys(next.paths) as Array<keyof AppSettings["paths"]>) {
    next.paths[key] = typeof paths[key] === "string" && String(paths[key]).trim()
      ? String(paths[key]).trim()
      : next.paths[key];
  }
  next.scan.globalRateLimit = cleanNumber(scan.globalRateLimit, next.scan.globalRateLimit, 1, 100);
  const rawDisabledModules = Array.isArray(scan.disabledModules)
    ? scan.disabledModules
    : typeof scan.disabledModulesJson === "string"
      ? (() => {
          try {
            const parsedDisabled = JSON.parse(scan.disabledModulesJson);
            return Array.isArray(parsedDisabled) ? parsedDisabled : undefined;
          } catch {
            return undefined;
          }
        })()
      : undefined;
  next.scan.disabledModules = cleanStringList(rawDisabledModules, next.scan.disabledModules);
  const rawCustomProfiles = Array.isArray(scan.customProfiles)
    ? scan.customProfiles
    : typeof scan.customProfilesJson === "string"
      ? (() => {
          try {
            const parsedProfiles = JSON.parse(scan.customProfilesJson);
            return Array.isArray(parsedProfiles) ? parsedProfiles : undefined;
          } catch {
            return undefined;
          }
        })()
      : undefined;
  if (rawCustomProfiles) {
    next.scan.customProfiles = rawCustomProfiles
      .filter(isObject)
      .slice(0, 8)
      .map((profile, idx) => ({
        id: typeof profile.id === "string" && profile.id.trim() ? profile.id.trim() : `custom-${idx + 1}`,
        label: typeof profile.label === "string" && profile.label.trim() ? profile.label.trim().slice(0, 24) : `CUSTOM ${idx + 1}`,
        rateLimit: cleanNumber(profile.rateLimit, 10, 1, 100),
        enabled: cleanBool(profile.enabled, false),
      }));
  }
  next.integrations.webhookUrl = typeof integrations.webhookUrl === "string" ? integrations.webhookUrl : next.integrations.webhookUrl;
  next.integrations.webhookEnabled = cleanBool(integrations.webhookEnabled, next.integrations.webhookEnabled);
  next.integrations.proxyUrl = typeof integrations.proxyUrl === "string" ? integrations.proxyUrl : next.integrations.proxyUrl;
  next.integrations.proxyEnabled = cleanBool(integrations.proxyEnabled, next.integrations.proxyEnabled);
  next.integrations.notificationsEnabled = cleanBool(integrations.notificationsEnabled, next.integrations.notificationsEnabled);
  for (const [key, value] of Object.entries(moduleTimeouts)) {
    const timeout = cleanNumber(value, NaN, 1, 7200);
    if (Number.isFinite(timeout)) next.moduleTimeouts[key] = timeout;
  }
  if (typeof branding.companyName === "string" && branding.companyName.trim()) next.branding.companyName = branding.companyName.trim();
  if (typeof branding.analystName === "string") next.branding.analystName = branding.analystName;
  if (typeof branding.reportFooter === "string") next.branding.reportFooter = branding.reportFooter;
  if (typeof branding.primaryColor === "string" && /^#[0-9a-fA-F]{6}$/.test(branding.primaryColor)) next.branding.primaryColor = branding.primaryColor;
  return next;
}

function loadAppSettingsFallback(): AppSettings {
  if (typeof localStorage === "undefined") return cloneSettings(DEFAULT_APP_SETTINGS);
  try {
    return mergeSettings(JSON.parse(localStorage.getItem(STORAGE_KEY) || "null"));
  } catch {
    return cloneSettings(DEFAULT_APP_SETTINGS);
  }
}

function saveAppSettingsFallback(settings: AppSettings) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Settings remain applied in-memory even if local persistence is unavailable.
  }
}

function clearAppSettingsFallback() {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.removeItem(STORAGE_KEY);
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
    let raw = await store.get<unknown>(STORE_SETTINGS_KEY);
    if (raw == null) {
      raw = typeof localStorage === "undefined"
        ? null
        : JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      const migrated = mergeSettings(raw);
      await store.set(STORE_SETTINGS_KEY, migrated);
      await store.save();
      clearAppSettingsFallback();
      return migrated;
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
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  for (const field of COLOR_FIELDS) {
    root.style.setProperty(field.cssVar, settings.appearance.colors[field.key]);
  }
  root.style.setProperty("--app-font-family", settings.font.family);
  root.style.setProperty("--app-mono-font-family", settings.font.monoFamily);
  root.style.setProperty("--app-font-size", `${settings.font.baseSize * settings.general.uiScale}px`);
  root.style.setProperty("--app-line-height", String(settings.font.lineHeight));
  const glassActive = settings.appearance.glassEnabled;
  const shellOpacity = glassActive ? effectiveGlassOpacity(settings) : 1;
  const baseOpacity = glassActive ? clampOpacity(shellOpacity * 0.22, 0.08, 0.32) : 1;
  const surfaceOpacity = glassActive ? clampOpacity(shellOpacity * 0.62, 0.28, 0.76) : 1;
  const elevatedOpacity = glassActive ? clampOpacity(shellOpacity * 0.72, 0.34, 0.84) : 1;
  const mutedOpacity = glassActive ? clampOpacity(shellOpacity * 0.82, 0.42, 0.9) : 1;
  root.style.setProperty("--app-glass-opacity", String(shellOpacity));
  root.style.setProperty("--app-bg-base", hexToRgba(settings.appearance.colors.bgBase, baseOpacity));
  root.style.setProperty("--app-bg-surface", hexToRgba(settings.appearance.colors.bgSurface, surfaceOpacity));
  root.style.setProperty("--app-bg-elevated", hexToRgba(settings.appearance.colors.bgElevated, elevatedOpacity));
  root.style.setProperty("--app-bg-muted", hexToRgba(settings.appearance.colors.bgMuted, mutedOpacity));
  root.style.setProperty("--app-window-background", hexToRgba(settings.appearance.colors.bgBase, shellOpacity));
  root.dataset.glassEnabled = settings.appearance.glassEnabled ? "true" : "false";
  root.dataset.glassIntensity = settings.appearance.glassBlurIntensity;
  root.dataset.reduceMotion = settings.general.reduceMotion ? "true" : "false";
  root.dataset.reduceEffects = settings.general.reduceEffects ? "true" : "false";
  root.dataset.compactMode = settings.general.compactMode ? "true" : "false";

}

export async function applyNativeWindowBackground(settings: AppSettings) {
  if (!isTauriRuntime()) return;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  const color = rgbaChannels(settings.appearance.colors.bgBase, settings.appearance.glassEnabled ? effectiveGlassOpacity(settings) : 1);
  await getCurrentWindow().setBackgroundColor(color);
}

function effectiveGlassOpacity(settings: AppSettings) {
  const opacity = cleanNumber(settings.appearance.glassOpacity, DEFAULT_APP_SETTINGS.appearance.glassOpacity, GLASS_OPACITY_MIN, GLASS_OPACITY_MAX);
  return settings.general.reduceEffects ? Math.max(opacity, 0.9) : opacity;
}

function rgbaChannels(hex: string, alpha: number): [number, number, number, number] {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex.slice(1) : "0a0a0a";
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
    Math.round(clampOpacity(alpha, 0, 1) * 255),
  ];
}

function clampOpacity(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function hexToRgba(hex: string, alpha: number) {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex.slice(1) : "0a0a0a";
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${clampOpacity(alpha, 0, 1).toFixed(3)})`;
}

function quoteYaml(value: string) {
  return `'${value.replace(/'/g, "''")}'`;
}

function scalarFromYaml(value: string): unknown {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if ((trimmed.startsWith("'") && trimmed.endsWith("'")) || (trimmed.startsWith('"') && trimmed.endsWith('"'))) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  const numeric = Number(trimmed);
  return Number.isFinite(numeric) && /^-?\d+(\.\d+)?$/.test(trimmed) ? numeric : trimmed;
}

export function settingsToYaml(settings: AppSettings) {
  const lines = [
    "---",
    "general:",
    `  bootAnimation: ${settings.general.bootAnimation}`,
    `  reduceMotion: ${settings.general.reduceMotion}`,
    `  reduceEffects: ${settings.general.reduceEffects}`,
    `  showNotifications: ${settings.general.showNotifications}`,
    `  compactMode: ${settings.general.compactMode}`,
    `  uiScale: ${settings.general.uiScale}`,
    `  language: ${quoteYaml(settings.general.language)}`,
    "appearance:",
    `  glassEnabled: ${settings.appearance.glassEnabled}`,
    `  glassOpacity: ${settings.appearance.glassOpacity}`,
    `  glassBlurIntensity: ${quoteYaml(settings.appearance.glassBlurIntensity)}`,
    "  colors:",
    ...COLOR_FIELDS.map((field) => `    ${field.key}: ${quoteYaml(settings.appearance.colors[field.key])}`),
    "font:",
    `  family: ${quoteYaml(settings.font.family)}`,
    `  monoFamily: ${quoteYaml(settings.font.monoFamily)}`,
    `  baseSize: ${settings.font.baseSize}`,
    `  lineHeight: ${settings.font.lineHeight}`,
    "shortcuts:",
    ...Object.entries(settings.shortcuts).map(([key, value]) => `  ${key}: ${quoteYaml(value)}`),
    "paths:",
    ...Object.entries(settings.paths).map(([key, value]) => `  ${key}: ${quoteYaml(value)}`),
    "scan:",
    `  globalRateLimit: ${settings.scan.globalRateLimit}`,
    `  disabledModulesJson: ${quoteYaml(JSON.stringify(settings.scan.disabledModules))}`,
    `  customProfilesJson: ${quoteYaml(JSON.stringify(settings.scan.customProfiles))}`,
    "integrations:",
    `  webhookUrl: ${quoteYaml(settings.integrations.webhookUrl)}`,
    `  webhookEnabled: ${settings.integrations.webhookEnabled}`,
    `  proxyUrl: ${quoteYaml(settings.integrations.proxyUrl)}`,
    `  proxyEnabled: ${settings.integrations.proxyEnabled}`,
    `  notificationsEnabled: ${settings.integrations.notificationsEnabled}`,
    `moduleTimeoutsJson: ${quoteYaml(JSON.stringify(settings.moduleTimeouts))}`,
  ];
  return `${lines.join("\n")}\n`;
}

export function themeToYaml(settings: AppSettings) {
  const colors = settings.appearance.colors;
  return [
    "---",
    `accent: ${quoteYaml(colors.accentTeal)}`,
    `background: ${quoteYaml(colors.bgBase)}`,
    `details: ${colors.bgBase.toLowerCase() === "#efefef" ? "lighter" : "darker"}`,
    `foreground: ${quoteYaml(colors.textPrimary)}`,
    "terminal_colors:",
    "  bright:",
    `    black: ${quoteYaml(colors.textMuted)}`,
    `    blue: ${quoteYaml(colors.low)}`,
    `    cyan: ${quoteYaml(colors.accentTeal)}`,
    `    green: ${quoteYaml(colors.accentOrangeGlow)}`,
    `    magenta: ${quoteYaml(colors.high)}`,
    `    red: ${quoteYaml(colors.critical)}`,
    `    white: ${quoteYaml(colors.textPrimary)}`,
    `    yellow: ${quoteYaml(colors.medium)}`,
    "  normal:",
    `    black: ${quoteYaml(colors.bgSurface)}`,
    `    blue: ${quoteYaml(colors.low)}`,
    `    cyan: ${quoteYaml(colors.accentTeal)}`,
    `    green: ${quoteYaml(colors.accentOrange)}`,
    `    magenta: ${quoteYaml(colors.accentTealDim)}`,
    `    red: ${quoteYaml(colors.high)}`,
    `    white: ${quoteYaml(colors.textPrimary)}`,
    `    yellow: ${quoteYaml(colors.medium)}`,
    "",
  ].join("\n");
}

function setNested(target: Record<string, unknown>, path: string[], key: string, value: unknown) {
  let cursor = target;
  for (const segment of path) {
    const next = cursor[segment];
    if (!isObject(next)) {
      cursor[segment] = {};
    }
    cursor = cursor[segment] as Record<string, unknown>;
  }
  cursor[key] = value;
}

export function parseSimpleYaml(text: string): Record<string, unknown> {
  const root: Record<string, unknown> = {};
  const stack: Array<{ indent: number; key: string; value: Record<string, unknown> }> = [{ indent: -1, key: "", value: root }];
  const lines = text.split(/\r?\n/);

  for (const rawLine of lines) {
    if (!rawLine.trim() || rawLine.trim() === "---" || rawLine.trim().startsWith("#")) continue;
    const indent = rawLine.match(/^\s*/)?.[0].length ?? 0;
    const line = rawLine.trim();
    if (line.startsWith("- ")) continue;
    const sep = line.indexOf(":");
    if (sep === -1) continue;
    const key = line.slice(0, sep).trim();
    const rawValue = line.slice(sep + 1).trim();

    while (stack.length > 1 && indent <= (stack[stack.length - 1]?.indent ?? -1)) stack.pop();
    const parent = stack[stack.length - 1]?.value ?? root;
    if (!rawValue) {
      const child: Record<string, unknown> = {};
      parent[key] = child;
      stack.push({ indent, key, value: child });
    } else {
      parent[key] = scalarFromYaml(rawValue);
    }
  }

  return root;
}

function stringValue(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function importSettingsOrTheme(text: string, current: AppSettings): AppSettings {
  const trimmed = text.trim();
  if (!trimmed) return current;
  let parsed: Record<string, unknown>;
  if (trimmed.startsWith("{")) {
    parsed = JSON.parse(trimmed);
  } else {
    parsed = parseSimpleYaml(trimmed);
  }

  if (isObject(parsed.general) || isObject(parsed.appearance) || isObject(parsed.font)) {
    return mergeSettings({ ...current, ...parsed });
  }

  const terminalColors = isObject(parsed.terminal_colors) ? parsed.terminal_colors : {};
  const normal = isObject(terminalColors.normal) ? terminalColors.normal : {};
  const bright = isObject(terminalColors.bright) ? terminalColors.bright : {};
  const accent = stringValue(parsed.accent) ?? stringValue(normal.cyan) ?? current.appearance.colors.accentTeal;
  const background = stringValue(parsed.background) ?? stringValue(normal.black) ?? current.appearance.colors.bgBase;
  const foreground = stringValue(parsed.foreground) ?? stringValue(normal.white) ?? current.appearance.colors.textPrimary;
  const elevated = stringValue(normal.black) ?? current.appearance.colors.bgSurface;
  const muted = stringValue(bright.black) ?? current.appearance.colors.textMuted;

  return mergeSettings({
    ...current,
    appearance: {
      ...current.appearance,
      colors: {
        ...current.appearance.colors,
        bgBase: background,
        bgSurface: elevated,
        bgElevated: elevated,
        bgMuted: muted,
        border: muted,
        borderActive: stringValue(bright.white) ?? current.appearance.colors.borderActive,
        textPrimary: foreground,
        textSecondary: stringValue(parsed.foreground) ?? current.appearance.colors.textSecondary,
        textMuted: muted,
        accentTeal: accent,
        accentTealDim: stringValue(normal.magenta) ?? accent,
        accentOrange: stringValue(normal.green) ?? accent,
        accentOrangeGlow: stringValue(bright.green) ?? accent,
        critical: stringValue(normal.red) ?? current.appearance.colors.critical,
        high: stringValue(bright.red) ?? current.appearance.colors.high,
        medium: stringValue(normal.yellow) ?? current.appearance.colors.medium,
        low: stringValue(normal.blue) ?? current.appearance.colors.low,
        info: stringValue(bright.yellow) ?? current.appearance.colors.info,
      },
    },
  });
}
