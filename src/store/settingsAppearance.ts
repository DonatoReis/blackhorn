import { setCurrentWindowBackgroundColor } from '../features/system/systemClient'
import type { AppSettings } from './settings'
import { cleanNumber } from './settingsSanitizers'

type ColorField = {
  key: keyof AppSettings['appearance']['colors']
  cssVar: string
}

interface GlassOpacityConfig {
  defaultOpacity: number
  min: number
  max: number
}

export function applyAppSettingsToDocument(
  settings: AppSettings,
  colorFields: ColorField[],
  opacityConfig: GlassOpacityConfig,
) {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  for (const field of colorFields) {
    root.style.setProperty(field.cssVar, settings.appearance.colors[field.key])
  }
  root.style.setProperty('--app-font-family', settings.font.family)
  root.style.setProperty('--app-mono-font-family', settings.font.monoFamily)
  root.style.setProperty('--app-font-size', `${settings.font.baseSize * settings.general.uiScale}px`)
  root.style.setProperty('--app-line-height', String(settings.font.lineHeight))

  const glassActive = settings.appearance.glassEnabled
  const shellGlassActive = glassActive && settings.appearance.shellBackgroundMode === 'glass' && !settings.general.reduceEffects
  const shellOpacity = glassActive ? effectiveGlassOpacity(settings, opacityConfig) : 1
  const glassVisuals = glassIntensityVisuals(settings)
  const baseOpacity = glassActive ? clampOpacity(shellOpacity + glassVisuals.baseOffset, opacityConfig.min, 0.98) : 1
  const surfaceOpacity = glassActive ? clampOpacity(shellOpacity + glassVisuals.surfaceOffset, opacityConfig.min, 0.98) : 1
  const elevatedOpacity = glassActive ? clampOpacity(shellOpacity + glassVisuals.elevatedOffset, opacityConfig.min, 0.99) : 1
  const mutedOpacity = glassActive ? clampOpacity(shellOpacity + glassVisuals.mutedOffset, opacityConfig.min, 1) : 1

  root.style.setProperty('--app-glass-opacity', String(shellOpacity))
  root.style.setProperty('--app-glass-saturate', String(glassVisuals.saturate))
  root.style.setProperty('--app-glass-shadow-opacity', String(glassVisuals.shadowOpacity))
  root.style.setProperty('--app-bg-base', hexToRgba(settings.appearance.colors.bgBase, baseOpacity))
  root.style.setProperty('--app-bg-surface', hexToRgba(settings.appearance.colors.bgSurface, surfaceOpacity))
  root.style.setProperty('--app-bg-elevated', hexToRgba(settings.appearance.colors.bgElevated, elevatedOpacity))
  root.style.setProperty('--app-bg-muted', hexToRgba(settings.appearance.colors.bgMuted, mutedOpacity))
  root.style.setProperty('--app-window-background', hexToRgba(settings.appearance.colors.bgBase, shellOpacity))
  root.style.setProperty(
    '--app-screen-background',
    shellGlassActive
      ? hexToRgba(settings.appearance.colors.bgBase, clampOpacity(shellOpacity * 0.42, 0.16, 0.46))
      : `var(--app-bg-base)`,
  )
  root.style.setProperty(
    '--app-shell-background',
    shellGlassActive
      ? hexToRgba(settings.appearance.colors.bgBase, clampOpacity(shellOpacity * 0.18, 0.08, 0.24))
      : `var(--app-bg-base)`,
  )
  root.style.setProperty(
    '--app-shell-backdrop-filter',
    shellGlassActive
      ? `blur(var(--app-glass-blur)) saturate(var(--app-glass-saturate))`
      : 'none',
  )
  root.style.setProperty(
    '--app-screen-backdrop-filter',
    shellGlassActive
      ? `blur(calc(var(--app-glass-blur) * 0.72)) saturate(var(--app-glass-saturate))`
      : 'none',
  )
  root.dataset.glassEnabled = settings.appearance.glassEnabled ? 'true' : 'false'
  root.dataset.glassIntensity = settings.appearance.glassBlurIntensity
  root.dataset.shellBackgroundMode = settings.appearance.shellBackgroundMode
  root.dataset.reduceMotion = settings.general.reduceMotion ? 'true' : 'false'
  root.dataset.reduceEffects = settings.general.reduceEffects ? 'true' : 'false'
  root.dataset.compactMode = settings.general.compactMode ? 'true' : 'false'
}

export async function applyNativeWindowBackgroundToCurrentWindow(
  settings: AppSettings,
  opacityConfig: GlassOpacityConfig,
) {
  const color = rgbaChannels(
    settings.appearance.colors.bgBase,
    nativeWindowOpacity(settings, opacityConfig),
  )
  await setCurrentWindowBackgroundColor(color, nativeWindowTheme(settings))
}

function nativeWindowOpacity(settings: AppSettings, opacityConfig: GlassOpacityConfig) {
  if (!settings.appearance.glassEnabled) return 1
  const opacity = effectiveGlassOpacity(settings, opacityConfig)
  if (settings.general.reduceEffects || settings.appearance.shellBackgroundMode === 'solid') return opacity
  return clampOpacity(opacity * 0.22, 0.08, 0.28)
}

function nativeWindowTheme(settings: AppSettings): 'light' | 'dark' {
  const [baseR, baseG, baseB] = rgbaChannels(settings.appearance.colors.bgBase, 1)
  const [textR, textG, textB] = rgbaChannels(settings.appearance.colors.textPrimary, 1)
  const baseLuminance = relativeLuminance(baseR, baseG, baseB)
  const textLuminance = relativeLuminance(textR, textG, textB)
  return textLuminance > baseLuminance ? 'dark' : 'light'
}

function relativeLuminance(r: number, g: number, b: number) {
  return 0.2126 * channelToLinear(r) + 0.7152 * channelToLinear(g) + 0.0722 * channelToLinear(b)
}

function glassIntensityVisuals(settings: AppSettings) {
  if (settings.general.reduceEffects) {
    return {
      baseOffset: 0.08,
      surfaceOffset: 0.12,
      elevatedOffset: 0.15,
      mutedOffset: 0.18,
      saturate: 1,
      shadowOpacity: 0.18,
    }
  }
  switch (settings.appearance.glassBlurIntensity) {
    case 'strong':
      return {
        baseOffset: -0.12,
        surfaceOffset: -0.06,
        elevatedOffset: 0.02,
        mutedOffset: 0.08,
        saturate: 1.35,
        shadowOpacity: 0.38,
      }
    case 'medium':
      return {
        baseOffset: -0.04,
        surfaceOffset: 0.04,
        elevatedOffset: 0.09,
        mutedOffset: 0.14,
        saturate: 1.18,
        shadowOpacity: 0.28,
      }
    case 'subtle':
    default:
      return {
        baseOffset: 0.04,
        surfaceOffset: 0.10,
        elevatedOffset: 0.15,
        mutedOffset: 0.20,
        saturate: 1.06,
        shadowOpacity: 0.20,
      }
  }
}

function effectiveGlassOpacity(settings: AppSettings, opacityConfig: GlassOpacityConfig) {
  const opacity = cleanNumber(
    settings.appearance.glassOpacity,
    opacityConfig.defaultOpacity,
    opacityConfig.min,
    opacityConfig.max,
  )
  return settings.general.reduceEffects ? Math.max(opacity, 0.9) : opacity
}

function rgbaChannels(hex: string, alpha: number): [number, number, number, number] {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex.slice(1) : '0a0a0a'
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
    Math.round(clampOpacity(alpha, 0, 1) * 255),
  ]
}

function clampOpacity(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

function channelToLinear(value: number) {
  const normalized = value / 255
  return normalized <= 0.03928
    ? normalized / 12.92
    : ((normalized + 0.055) / 1.055) ** 2.4
}

function hexToRgba(hex: string, alpha: number) {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex.slice(1) : '0a0a0a'
  const r = Number.parseInt(clean.slice(0, 2), 16)
  const g = Number.parseInt(clean.slice(2, 4), 16)
  const b = Number.parseInt(clean.slice(4, 6), 16)
  return `rgba(${r}, ${g}, ${b}, ${clampOpacity(alpha, 0, 1).toFixed(3)})`
}
