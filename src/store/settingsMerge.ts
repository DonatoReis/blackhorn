import type { AppSettings } from './settings'
import {
  cleanBool,
  cleanHex,
  cleanNumber,
  cleanStringList,
  isObject,
} from './settingsSanitizers'

type SettingsColorField = {
  key: keyof AppSettings['appearance']['colors']
}

interface MergeSettingsConfig {
  glassOpacityMin: number
  glassOpacityMax: number
}

export function mergeAppSettings(
  raw: unknown,
  defaultSettings: AppSettings,
  colorFields: SettingsColorField[],
  cloneSettings: (settings: AppSettings) => AppSettings,
  config: MergeSettingsConfig,
): AppSettings {
  if (!isObject(raw)) return cloneSettings(defaultSettings)
  const general = isObject(raw.general) ? raw.general : {}
  const appearance = isObject(raw.appearance) ? raw.appearance : {}
  const colors = isObject(appearance.colors) ? appearance.colors : {}
  const font = isObject(raw.font) ? raw.font : {}
  const shortcuts = isObject(raw.shortcuts) ? raw.shortcuts : {}
  const paths = isObject(raw.paths) ? raw.paths : {}
  const scan = isObject(raw.scan) ? raw.scan : {}
  const integrations = isObject(raw.integrations) ? raw.integrations : {}
  const branding = isObject(raw.branding) ? raw.branding : {}
  const moduleTimeouts = isObject(raw.moduleTimeouts)
    ? raw.moduleTimeouts
    : typeof raw.moduleTimeoutsJson === 'string'
      ? parseObjectJson(raw.moduleTimeoutsJson)
      : {}

  const next = cloneSettings(defaultSettings)
  next.general.bootAnimation = cleanBool(general.bootAnimation, next.general.bootAnimation)
  next.general.reduceMotion = cleanBool(general.reduceMotion, next.general.reduceMotion)
  next.general.reduceEffects = cleanBool(general.reduceEffects, next.general.reduceEffects)
  next.general.showNotifications = cleanBool(general.showNotifications, next.general.showNotifications)
  next.general.compactMode = cleanBool(general.compactMode, next.general.compactMode)
  next.general.firstRunComplete = cleanBool(general.firstRunComplete, next.general.firstRunComplete)
  next.general.uiScale = cleanNumber(general.uiScale, next.general.uiScale, 0.85, 1.25)
  if (typeof general.language === 'string' && ['pt-BR', 'en', 'es', 'zh', 'ru', 'auto'].includes(general.language)) {
    next.general.language = general.language
  }

  for (const field of colorFields) {
    next.appearance.colors[field.key] = cleanHex(colors[field.key], next.appearance.colors[field.key])
  }
  next.appearance.glassEnabled = cleanBool(appearance.glassEnabled, next.appearance.glassEnabled)
  next.appearance.glassOpacity = cleanNumber(
    appearance.glassOpacity,
    next.appearance.glassOpacity,
    config.glassOpacityMin,
    config.glassOpacityMax,
  )
  if (
    appearance.glassBlurIntensity === 'subtle' ||
    appearance.glassBlurIntensity === 'medium' ||
    appearance.glassBlurIntensity === 'strong'
  ) {
    next.appearance.glassBlurIntensity = appearance.glassBlurIntensity
  }
  if (appearance.shellBackgroundMode === 'glass' || appearance.shellBackgroundMode === 'solid') {
    next.appearance.shellBackgroundMode = appearance.shellBackgroundMode
  }

  next.font.family = typeof font.family === 'string' && font.family.trim() ? font.family : next.font.family
  next.font.monoFamily = typeof font.monoFamily === 'string' && font.monoFamily.trim() ? font.monoFamily : next.font.monoFamily
  next.font.baseSize = cleanNumber(font.baseSize, next.font.baseSize, 10, 16)
  next.font.lineHeight = cleanNumber(font.lineHeight, next.font.lineHeight, 1.15, 1.8)

  for (const key of Object.keys(next.shortcuts) as Array<keyof AppSettings['shortcuts']>) {
    next.shortcuts[key] = typeof shortcuts[key] === 'string' && String(shortcuts[key]).trim()
      ? String(shortcuts[key]).trim()
      : next.shortcuts[key]
  }
  for (const key of Object.keys(next.paths) as Array<keyof AppSettings['paths']>) {
    next.paths[key] = typeof paths[key] === 'string' && String(paths[key]).trim()
      ? String(paths[key]).trim()
      : next.paths[key]
  }

  next.scan.globalRateLimit = cleanNumber(scan.globalRateLimit, next.scan.globalRateLimit, 1, 100)
  const rawDisabledModules = Array.isArray(scan.disabledModules)
    ? scan.disabledModules
    : typeof scan.disabledModulesJson === 'string'
      ? parseArrayJson(scan.disabledModulesJson)
      : undefined
  next.scan.disabledModules = cleanStringList(rawDisabledModules, next.scan.disabledModules)
  const rawCustomProfiles = Array.isArray(scan.customProfiles)
    ? scan.customProfiles
    : typeof scan.customProfilesJson === 'string'
      ? parseArrayJson(scan.customProfilesJson)
      : undefined
  if (rawCustomProfiles) {
    next.scan.customProfiles = rawCustomProfiles
      .filter(isObject)
      .slice(0, 8)
      .map((profile, idx) => ({
        id: typeof profile.id === 'string' && profile.id.trim() ? profile.id.trim() : `custom-${idx + 1}`,
        label: typeof profile.label === 'string' && profile.label.trim() ? profile.label.trim().slice(0, 24) : `CUSTOM ${idx + 1}`,
        rateLimit: cleanNumber(profile.rateLimit, 10, 1, 100),
        enabled: cleanBool(profile.enabled, false),
      }))
  }

  next.integrations.webhookUrl = typeof integrations.webhookUrl === 'string' ? integrations.webhookUrl : next.integrations.webhookUrl
  next.integrations.webhookEnabled = cleanBool(integrations.webhookEnabled, next.integrations.webhookEnabled)
  next.integrations.proxyUrl = typeof integrations.proxyUrl === 'string' ? integrations.proxyUrl : next.integrations.proxyUrl
  next.integrations.proxyEnabled = cleanBool(integrations.proxyEnabled, next.integrations.proxyEnabled)
  next.integrations.notificationsEnabled = cleanBool(integrations.notificationsEnabled, next.integrations.notificationsEnabled)

  for (const [key, value] of Object.entries(moduleTimeouts)) {
    const timeout = cleanNumber(value, NaN, 1, 7200)
    if (Number.isFinite(timeout)) next.moduleTimeouts[key] = timeout
  }

  if (typeof branding.companyName === 'string' && branding.companyName.trim()) next.branding.companyName = branding.companyName.trim()
  if (typeof branding.analystName === 'string') next.branding.analystName = branding.analystName
  if (typeof branding.reportFooter === 'string') next.branding.reportFooter = branding.reportFooter
  if (typeof branding.primaryColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(branding.primaryColor)) next.branding.primaryColor = branding.primaryColor
  return next
}

function parseObjectJson(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value)
    return isObject(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

function parseArrayJson(value: string): unknown[] | undefined {
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}
