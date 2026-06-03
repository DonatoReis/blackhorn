import React, { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatTauriError, orbit } from '@/lib/tauri'
import { changeLanguage, SUPPORTED_LANGUAGES } from '@/i18n'
import {
  DEFAULT_APP_SETTINGS,
  applyAppSettings,
  cloneSettings,
  importSettingsOrTheme,
  settingsToYaml,
  themeToYaml,
  type AppSettings,
  type ColorKey,
} from '@/store/settings'
import { getFrontendLogs } from '@/lib/logger'
import { AppearanceColorGrid } from './AppearanceColorGrid'
import { AppearanceThemeExchange } from './AppearanceThemeExchange'
import { FontSettingsSection } from './FontSettingsSection'
import { GlassSettingsSection } from './GlassSettingsSection'
import { DiagnosticsSettingsSection } from './DiagnosticsSettingsSection'
import { IntegrationsSettingsSection } from './IntegrationsSettingsSection'
import { NumberSlider, SectionLabel, Toggle } from './SettingsControls'
import { ShortcutsSettingsSection } from './ShortcutsSettingsSection'
import { WorkflowSettingsSection } from './WorkflowSettingsSection'

type SettingsTab = 'general' | 'appearance' | 'font' | 'workflow' | 'integrations' | 'shortcuts' | 'diagnostics'

interface SettingsPanelProps {
  open: boolean
  settings: AppSettings
  savedAt?: number | null
  onChange: (settings: AppSettings) => void
  onClose: () => void
}

// Labels traduzidos via useTranslation dentro do componente
const TABS: Array<{ id: SettingsTab; labelKey: string }> = [
  { id: 'general',      labelKey: 'general' },
  { id: 'appearance',   labelKey: 'appearance' },
  { id: 'font',         labelKey: 'font' },
  { id: 'workflow',     labelKey: 'workflow' },
  { id: 'integrations', labelKey: 'integrations' },
  { id: 'shortcuts',    labelKey: 'shortcuts' },
  { id: 'diagnostics',  labelKey: 'diagnostics' },
]

function formatError(err: unknown) {
  return formatTauriError(err)
}

function isHex(value: string) {
  return /^#[0-9a-fA-F]{6}$/.test(value)
}

function hexToRgb(value: string) {
  if (!isHex(value)) return null
  const raw = value.slice(1)
  return {
    r: parseInt(raw.slice(0, 2), 16) / 255,
    g: parseInt(raw.slice(2, 4), 16) / 255,
    b: parseInt(raw.slice(4, 6), 16) / 255,
  }
}

function channelLum(value: number) {
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

function contrastRatio(a: string, b: string) {
  const ca = hexToRgb(a)
  const cb = hexToRgb(b)
  if (!ca || !cb) return 21
  const la = 0.2126 * channelLum(ca.r) + 0.7152 * channelLum(ca.g) + 0.0722 * channelLum(ca.b)
  const lb = 0.2126 * channelLum(cb.r) + 0.7152 * channelLum(cb.g) + 0.0722 * channelLum(cb.b)
  const lighter = Math.max(la, lb)
  const darker = Math.min(la, lb)
  return (lighter + 0.05) / (darker + 0.05)
}

export function SettingsPanel({ open, settings, savedAt, onChange, onClose }: SettingsPanelProps) {
  const { t, i18n } = useTranslation('settings')
  const locale = i18n.language || undefined
  const [tab, setTab] = useState<SettingsTab>('general')
  const [importText, setImportText] = useState('')
  const [importError, setImportError] = useState<string | null>(null)
  const [importOk, setImportOk] = useState(false)
  const [diagnosticsStatus, setDiagnosticsStatus] = useState(() => t('diagnostics.ready'))
  const [updateStatus, setUpdateStatus] = useState(() => t('diagnostics.notChecked'))
  const contrastWarnings = useMemo(() => {
    const colors = settings.appearance.colors
    const warnings: string[] = []
    if (contrastRatio(colors.bgBase, colors.textPrimary) < 4.5) warnings.push(t('appearance.contrastBasePrimary'))
    if (contrastRatio(colors.bgSurface, colors.textSecondary) < 3) warnings.push(t('appearance.contrastSurfaceSecondary'))
    if (contrastRatio(colors.bgElevated, colors.accentTeal) < 3) warnings.push(t('appearance.contrastElevatedAccent'))
    return warnings
  }, [settings.appearance.colors, t])

  useEffect(() => {
    if (!open) return
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose])

  if (!open) return null

  function update(next: AppSettings) {
    onChange(next)
  }

  function patchGeneral<K extends keyof AppSettings['general']>(key: K, value: AppSettings['general'][K]) {
    update({ ...settings, general: { ...settings.general, [key]: value } })
  }

  function patchColor(key: ColorKey, value: string) {
    if (!isHex(value)) return
    update({
      ...settings,
      appearance: {
        ...settings.appearance,
        colors: {
          ...settings.appearance.colors,
          [key]: value,
        },
      },
    })
  }

  function patchAppearance(nextAppearance: Partial<Omit<AppSettings['appearance'], 'colors'>>) {
    const next = {
      ...settings,
      appearance: {
        ...settings.appearance,
        ...nextAppearance,
      },
    }
    applyAppSettings(next)
    update(next)
  }

  function patchFont(nextFont: Partial<AppSettings['font']>) {
    const next = { ...settings, font: { ...settings.font, ...nextFont } }
    applyAppSettings(next)
    update(next)
  }

  function patchShortcut(key: keyof AppSettings['shortcuts'], value: string) {
    update({ ...settings, shortcuts: { ...settings.shortcuts, [key]: value } })
  }

  function patchPath(key: keyof AppSettings['paths'], value: string) {
    update({ ...settings, paths: { ...settings.paths, [key]: value } })
  }

  function patchCustomProfile(index: number, nextProfile: Partial<AppSettings['scan']['customProfiles'][number]>) {
    update({
      ...settings,
      scan: {
        ...settings.scan,
        customProfiles: settings.scan.customProfiles.map((profile, i) =>
          i === index ? { ...profile, ...nextProfile } : profile
        ),
      },
    })
  }

  function toggleDefaultDisabledModule(moduleId: string) {
    const disabled = new Set(settings.scan.disabledModules)
    if (disabled.has(moduleId)) disabled.delete(moduleId)
    else disabled.add(moduleId)
    update({
      ...settings,
      scan: {
        ...settings.scan,
        disabledModules: Array.from(disabled).sort(),
      },
    })
  }

  function applyPreset(colors: AppSettings['appearance']['colors']) {
    update({ ...settings, appearance: { ...settings.appearance, colors: { ...colors } } })
  }

  async function copyToClipboard(text: string) {
    if (!navigator.clipboard?.writeText) {
      throw new Error(t('errors.clipboardUnavailable'))
    }
    await navigator.clipboard.writeText(text)
  }

  async function handleCopySettings() {
    try {
      await copyToClipboard(settingsToYaml(settings))
      setImportError(null)
      setImportOk(true)
    } catch (err) {
      setImportOk(false)
      setImportError(t('errors.copyFailed', { error: formatError(err) }))
    }
  }

  async function handleCopyTheme() {
    try {
      await copyToClipboard(themeToYaml(settings))
      setImportError(null)
      setImportOk(true)
    } catch (err) {
      setImportOk(false)
      setImportError(t('errors.copyFailed', { error: formatError(err) }))
    }
  }

  async function handleCopyDiagnostics() {
    const payload = {
      generated_at: new Date().toISOString(),
      user_agent: navigator.userAgent,
      settings: {
        general: settings.general,
        font: settings.font,
        paths: settings.paths,
        scan: settings.scan,
      },
      logs: getFrontendLogs(),
    }
    try {
      await copyToClipboard(JSON.stringify(payload, null, 2))
      setDiagnosticsStatus(t('diagnostics.copied'))
    } catch (err) {
      setDiagnosticsStatus(t('errors.copyFailed', { error: formatError(err) }))
    }
  }

  async function handleCheckUpdate() {
    setUpdateStatus(t('diagnostics.checking'))
    try {
      setUpdateStatus(await orbit.checkForAppUpdate())
    } catch (err) {
      setUpdateStatus(formatTauriError(err))
    }
  }

  async function handleInstallUpdate() {
    setUpdateStatus(t('diagnostics.installingUpdate'))
    try {
      setUpdateStatus(await orbit.installAppUpdate())
    } catch (err) {
      setUpdateStatus(formatTauriError(err))
    }
  }

  function handleImport() {
    try {
      const next = importSettingsOrTheme(importText, settings)
      update(next)
      setImportError(null)
      setImportOk(true)
      setImportText('')
    } catch (err) {
      setImportOk(false)
      setImportError(formatError(err))
    }
  }

  return (
    <>
      <button
        type="button"
        aria-label={t('closeSettings')}
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 58,
          background: 'rgba(0,0,0,0.28)',
          border: 'none',
          cursor: 'default',
        }}
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-label={t('appSettings')}
        className="glass-surface animate-slide-right"
        style={{
          position: 'fixed',
          top: 0,
          right: 0,
          bottom: 0,
          width: 'min(460px, calc(100vw - 48px))',
          zIndex: 59,
          background: 'var(--app-bg-surface, var(--bg-surface))',
          borderLeft: '1px solid var(--border)',
          boxShadow: '-24px 0 60px rgba(0,0,0,0.42)',
          display: 'flex',
          flexDirection: 'column',
          fontFamily: 'var(--app-font-family)',
        }}
      >
        <header style={{
          height: 58,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
          padding: '0 18px',
          borderBottom: '1px solid var(--border)',
          flexShrink: 0,
        }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <span style={{
              fontSize: 11,
              color: 'var(--text-primary)',
              letterSpacing: '0.22em',
              textTransform: 'uppercase',
            }}>
              {t('title')}
            </span>
            <span style={{
              fontSize: 8,
              color: 'var(--text-muted)',
              letterSpacing: '0.16em',
              textTransform: 'uppercase',
            }}>
              {savedAt ? t('savedAt', { time: new Date(savedAt).toLocaleTimeString(locale, { hour12: false }) }) : t('control')}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            title={t('close')}
            style={{
              width: 32,
              height: 32,
              borderRadius: 6,
              border: '1px solid var(--border)',
              background: 'transparent',
              color: 'var(--text-secondary)',
              cursor: 'pointer',
              fontFamily: 'inherit',
              fontSize: 14,
            }}
          >
            ×
          </button>
        </header>

        <nav role="tablist" aria-label={t('sections')} style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${TABS.length}, minmax(0, 1fr))`,
          borderBottom: '1px solid var(--border)',
          flexShrink: 0,
        }}>
          {TABS.map(item => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              style={{
                height: 42,
                border: 'none',
                borderBottom: tab === item.id ? '2px solid var(--accent-teal)' : '2px solid transparent',
                background: tab === item.id ? 'rgba(0,200,204,0.08)' : 'transparent',
                color: tab === item.id ? 'var(--accent-teal)' : 'var(--text-muted)',
                cursor: 'pointer',
                fontFamily: 'inherit',
                fontSize: 8,
                letterSpacing: '0.16em',
                textTransform: 'uppercase',
              }}
            >
              {t(`tabs.${item.labelKey}`)}
            </button>
          ))}
        </nav>

        <div style={{ flex: 1, overflowY: 'auto', padding: '18px 22px 24px' }}>
          {tab === 'general' && (
            <div>
              <SectionLabel>{t('general.language')}</SectionLabel>
              <label style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                gap: 16, padding: '10px 0', borderBottom: '1px solid var(--border)',
              }}>
                <span style={{ fontSize: 10, letterSpacing: '0.12em', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                  {t('general.language')}
                </span>
                <select
                  value={settings.general.language}
                  onChange={async (e) => {
                    const lang = e.currentTarget.value
                    patchGeneral('language', lang)
                    await changeLanguage(lang as 'auto' | 'pt-BR' | 'en' | 'es' | 'zh' | 'ru')
                  }}
                  style={{
                    padding: '4px 8px', borderRadius: 6,
                    background: 'var(--app-bg-elevated, var(--bg-elevated))',
                    border: '1px solid var(--border)', color: 'var(--text-primary)',
                    fontFamily: 'inherit', fontSize: 9, cursor: 'pointer', outline: 'none',
                    minWidth: 160,
                  }}
                >
                  <option value="auto">{t('general.languageAuto')}</option>
                  {SUPPORTED_LANGUAGES.map(lang => (
                    <option key={lang.code} value={lang.code}>{lang.nativeLabel}</option>
                  ))}
                </select>
              </label>

              <SectionLabel>{t('general.runtime')}</SectionLabel>
              <Toggle
                label={t('general.bootAnimation')}
                checked={settings.general.bootAnimation}
                onChange={(checked) => patchGeneral('bootAnimation', checked)}
              />
              <Toggle
                label={t('general.reduceMotion')}
                checked={settings.general.reduceMotion}
                onChange={(checked) => patchGeneral('reduceMotion', checked)}
              />
              <Toggle
                label={t('general.reduceEffects')}
                checked={settings.general.reduceEffects}
                onChange={(checked) => patchGeneral('reduceEffects', checked)}
              />
              <Toggle
                label={t('general.showNotifications')}
                checked={settings.general.showNotifications}
                onChange={(checked) => patchGeneral('showNotifications', checked)}
              />
              <Toggle
                label={t('general.compactMode')}
                checked={settings.general.compactMode}
                onChange={(checked) => patchGeneral('compactMode', checked)}
              />

              <SectionLabel>{t('general.scale')}</SectionLabel>
              <NumberSlider
                label={t('general.uiScale')}
                value={settings.general.uiScale}
                min={0.85}
                max={1.25}
                step={0.05}
                suffix="x"
                onChange={(uiScale) => patchGeneral('uiScale', uiScale)}
              />
              <button
                type="button"
                onClick={() => patchGeneral('firstRunComplete', false)}
                style={{
                  width: '100%',
                  height: 32,
                  borderRadius: 6,
                  border: '1px solid var(--border)',
                  background: 'transparent',
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  fontSize: 8,
                  letterSpacing: '0.14em',
                  textTransform: 'uppercase',
                }}
              >
                {t('general.showOnboardingAgain')}
              </button>

              <SectionLabel>{t('general.reset')}</SectionLabel>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6, marginBottom: 8 }}>
                {[
                  { label: t('general.resetColors'), run: () => update({ ...settings, appearance: cloneSettings(DEFAULT_APP_SETTINGS).appearance }) },
                  { label: t('general.resetFont'), run: () => update({ ...settings, font: cloneSettings(DEFAULT_APP_SETTINGS).font }) },
                  { label: t('general.resetGeneral'), run: () => update({ ...settings, general: cloneSettings(DEFAULT_APP_SETTINGS).general }) },
                ].map(action => (
                  <button
                    key={action.label}
                    type="button"
                    onClick={action.run}
                    style={{
                      height: 32,
                      borderRadius: 6,
                      border: '1px solid var(--border)',
                      background: 'var(--app-bg-elevated, var(--bg-elevated))',
                      color: 'var(--text-secondary)',
                      cursor: 'pointer',
                      fontFamily: 'inherit',
                      fontSize: 8,
                      letterSpacing: '0.1em',
                      textTransform: 'uppercase',
                    }}
                  >
                    {action.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => update(cloneSettings(DEFAULT_APP_SETTINGS))}
                style={{
                  width: '100%',
                  height: 36,
                  borderRadius: 6,
                  border: '1px solid rgba(255,59,48,0.35)',
                  background: 'transparent',
                  color: 'var(--critical)',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  fontSize: 9,
                  letterSpacing: '0.16em',
                  textTransform: 'uppercase',
                }}
              >
                {t('general.resetSettings')}
              </button>
            </div>
          )}

          {tab === 'appearance' && (
            <div>
              <GlassSettingsSection
                settings={settings}
                onPatchAppearance={patchAppearance}
              />

              <AppearanceThemeExchange
                settings={settings}
                importText={importText}
                importError={importError}
                importOk={importOk}
                contrastWarnings={contrastWarnings}
                onApplyPreset={applyPreset}
                onCopyTheme={handleCopyTheme}
                onCopySettings={handleCopySettings}
                onImportTextChange={(value) => {
                  setImportText(value)
                  setImportError(null)
                  setImportOk(false)
                }}
                onImport={handleImport}
              />

              <AppearanceColorGrid
                colors={settings.appearance.colors}
                onColorChange={patchColor}
              />
            </div>
          )}

          {tab === 'font' && (
            <FontSettingsSection
              font={settings.font}
              onPatchFont={patchFont}
            />
          )}

          {tab === 'workflow' && (
            <WorkflowSettingsSection
              settings={settings}
              onChange={update}
              onPatchPath={patchPath}
              onPatchCustomProfile={patchCustomProfile}
              onToggleDefaultDisabledModule={toggleDefaultDisabledModule}
            />
          )}

          {tab === 'integrations' && (
            <IntegrationsSettingsSection settings={settings} onChange={update} />
          )}

          {tab === 'shortcuts' && (
            <ShortcutsSettingsSection
              shortcuts={settings.shortcuts}
              onPatchShortcut={patchShortcut}
            />
          )}

          {tab === 'diagnostics' && (
            <DiagnosticsSettingsSection
              diagnosticsStatus={diagnosticsStatus}
              updateStatus={updateStatus}
              onCopyDiagnostics={handleCopyDiagnostics}
              onCheckUpdate={handleCheckUpdate}
              onInstallUpdate={handleInstallUpdate}
            />
          )}

        </div>
      </aside>
    </>
  )
}
