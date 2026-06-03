import { isObject } from './settingsSanitizers'
import type { AppSettings } from './settings'

type SettingsColorField = {
  key: keyof AppSettings['appearance']['colors']
}

type MergeSettings = (raw: unknown) => AppSettings

function quoteYaml(value: string) {
  return `'${value.replace(/'/g, "''")}'`
}

function scalarFromYaml(value: string): unknown {
  const trimmed = value.trim()
  if (!trimmed) return ''
  if ((trimmed.startsWith("'") && trimmed.endsWith("'")) || (trimmed.startsWith('"') && trimmed.endsWith('"'))) {
    return trimmed.slice(1, -1).replace(/''/g, "'")
  }
  if (trimmed === 'true') return true
  if (trimmed === 'false') return false
  const numeric = Number(trimmed)
  return Number.isFinite(numeric) && /^-?\d+(\.\d+)?$/.test(trimmed) ? numeric : trimmed
}

export function settingsToYamlDocument(settings: AppSettings, colorFields: SettingsColorField[]) {
  const lines = [
    '---',
    'general:',
    `  bootAnimation: ${settings.general.bootAnimation}`,
    `  reduceMotion: ${settings.general.reduceMotion}`,
    `  reduceEffects: ${settings.general.reduceEffects}`,
    `  showNotifications: ${settings.general.showNotifications}`,
    `  compactMode: ${settings.general.compactMode}`,
    `  uiScale: ${settings.general.uiScale}`,
    `  language: ${quoteYaml(settings.general.language)}`,
    'appearance:',
    `  glassEnabled: ${settings.appearance.glassEnabled}`,
    `  glassOpacity: ${settings.appearance.glassOpacity}`,
    `  glassBlurIntensity: ${quoteYaml(settings.appearance.glassBlurIntensity)}`,
    `  shellBackgroundMode: ${quoteYaml(settings.appearance.shellBackgroundMode)}`,
    '  colors:',
    ...colorFields.map((field) => `    ${field.key}: ${quoteYaml(settings.appearance.colors[field.key])}`),
    'font:',
    `  family: ${quoteYaml(settings.font.family)}`,
    `  monoFamily: ${quoteYaml(settings.font.monoFamily)}`,
    `  baseSize: ${settings.font.baseSize}`,
    `  lineHeight: ${settings.font.lineHeight}`,
    'shortcuts:',
    ...Object.entries(settings.shortcuts).map(([key, value]) => `  ${key}: ${quoteYaml(value)}`),
    'paths:',
    ...Object.entries(settings.paths).map(([key, value]) => `  ${key}: ${quoteYaml(value)}`),
    'scan:',
    `  globalRateLimit: ${settings.scan.globalRateLimit}`,
    `  disabledModulesJson: ${quoteYaml(JSON.stringify(settings.scan.disabledModules))}`,
    `  customProfilesJson: ${quoteYaml(JSON.stringify(settings.scan.customProfiles))}`,
    'integrations:',
    `  webhookUrl: ${quoteYaml('')}`,
    `  webhookEnabled: false`,
    `  proxyUrl: ${quoteYaml('')}`,
    `  proxyEnabled: false`,
    `  notificationsEnabled: ${settings.integrations.notificationsEnabled}`,
    `moduleTimeoutsJson: ${quoteYaml(JSON.stringify(settings.moduleTimeouts))}`,
  ]
  return `${lines.join('\n')}\n`
}

export function themeToYaml(settings: AppSettings) {
  const colors = settings.appearance.colors
  return [
    '---',
    `accent: ${quoteYaml(colors.accentTeal)}`,
    `background: ${quoteYaml(colors.bgBase)}`,
    `details: ${colors.bgBase.toLowerCase() === '#efefef' ? 'lighter' : 'darker'}`,
    `foreground: ${quoteYaml(colors.textPrimary)}`,
    'terminal_colors:',
    '  bright:',
    `    black: ${quoteYaml(colors.textMuted)}`,
    `    blue: ${quoteYaml(colors.low)}`,
    `    cyan: ${quoteYaml(colors.accentTeal)}`,
    `    green: ${quoteYaml(colors.accentOrangeGlow)}`,
    `    magenta: ${quoteYaml(colors.high)}`,
    `    red: ${quoteYaml(colors.critical)}`,
    `    white: ${quoteYaml(colors.textPrimary)}`,
    `    yellow: ${quoteYaml(colors.medium)}`,
    '  normal:',
    `    black: ${quoteYaml(colors.bgSurface)}`,
    `    blue: ${quoteYaml(colors.low)}`,
    `    cyan: ${quoteYaml(colors.accentTeal)}`,
    `    green: ${quoteYaml(colors.accentOrange)}`,
    `    magenta: ${quoteYaml(colors.accentTealDim)}`,
    `    red: ${quoteYaml(colors.high)}`,
    `    white: ${quoteYaml(colors.textPrimary)}`,
    `    yellow: ${quoteYaml(colors.medium)}`,
    '',
  ].join('\n')
}

export function parseSimpleYaml(text: string): Record<string, unknown> {
  const root: Record<string, unknown> = {}
  const stack: Array<{ indent: number; value: Record<string, unknown> }> = [{ indent: -1, value: root }]
  const lines = text.split(/\r?\n/)

  for (const rawLine of lines) {
    if (!rawLine.trim() || rawLine.trim() === '---' || rawLine.trim().startsWith('#')) continue
    const indent = rawLine.match(/^\s*/)?.[0].length ?? 0
    const line = rawLine.trim()
    if (line.startsWith('- ')) continue
    const sep = line.indexOf(':')
    if (sep === -1) continue
    const key = line.slice(0, sep).trim()
    const rawValue = line.slice(sep + 1).trim()

    while (stack.length > 1 && indent <= (stack[stack.length - 1]?.indent ?? -1)) stack.pop()
    const parent = stack[stack.length - 1]?.value ?? root
    if (!rawValue) {
      const child: Record<string, unknown> = {}
      parent[key] = child
      stack.push({ indent, value: child })
    } else {
      parent[key] = scalarFromYaml(rawValue)
    }
  }

  return root
}

function stringValue(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

export function importSettingsOrThemeDocument(text: string, current: AppSettings, mergeSettings: MergeSettings): AppSettings {
  const trimmed = text.trim()
  if (!trimmed) return current
  const parsed: Record<string, unknown> = trimmed.startsWith('{')
    ? JSON.parse(trimmed)
    : parseSimpleYaml(trimmed)

  if (isObject(parsed.general) || isObject(parsed.appearance) || isObject(parsed.font)) {
    return mergeSettings({ ...current, ...parsed })
  }

  const terminalColors = isObject(parsed.terminal_colors) ? parsed.terminal_colors : {}
  const normal = isObject(terminalColors.normal) ? terminalColors.normal : {}
  const bright = isObject(terminalColors.bright) ? terminalColors.bright : {}
  const accent = stringValue(parsed.accent) ?? stringValue(normal.cyan) ?? current.appearance.colors.accentTeal
  const background = stringValue(parsed.background) ?? stringValue(normal.black) ?? current.appearance.colors.bgBase
  const foreground = stringValue(parsed.foreground) ?? stringValue(normal.white) ?? current.appearance.colors.textPrimary
  const elevated = stringValue(normal.black) ?? current.appearance.colors.bgSurface
  const muted = stringValue(bright.black) ?? current.appearance.colors.textMuted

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
  })
}
