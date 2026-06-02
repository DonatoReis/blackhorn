import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatTauriError, orbit } from '@/lib/tauri'
import { changeLanguage, SUPPORTED_LANGUAGES } from '@/i18n'
import {
  COLOR_FIELDS,
  DEFAULT_APP_SETTINGS,
  FONT_OPTIONS,
  GLASS_OPACITY_MAX,
  GLASS_OPACITY_MIN,
  THEME_PRESETS,
  applyAppSettings,
  cloneSettings,
  importSettingsOrTheme,
  sameAppearanceColors,
  settingsToYaml,
  themeToYaml,
  type AppSettings,
  type ColorKey,
} from '@/store/settings'
import { getFrontendLogs } from '@/lib/logger'
import { checkForAppUpdate } from '@/lib/updater'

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

const SCAN_MODULE_OPTIONS = [
  ['recon.simplerecon', 'SimpleReconSubdomain'],
  ['recon.subfinder', 'Subfinder'],
  ['recon.whois', 'whois'],
  ['recon.dig', 'dig'],
  ['recon.openssl', 'openssl'],
  ['web.waybackurls', 'waybackurls'],
  ['web.paramspider', 'paramspider'],
  ['recon.dnsx', 'dnsx'],
  ['scan.naabu', 'naabu'],
  ['web.httpx', 'httpx'],
  ['web.whatweb', 'whatweb'],
  ['web.uro', 'uro'],
  ['web.unfurl', 'unfurl'],
  ['web.testssl', 'testssl.sh'],
  ['web.corsy', 'corsy'],
  ['web.arjun', 'arjun'],
  ['web.katana', 'katana'],
  ['web.nuclei', 'nuclei'],
  ['web.kxss', 'kxss'],
  ['web.dalfox', 'dalfox'],
  ['web.wpscan', 'wpscan'],
  ['secret.trufflehog', 'trufflehog'],
  ['secret.gitleaks', 'gitleaks'],
] as const

function formatError(err: unknown) {
  return formatTauriError(err)
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div style={{
      fontSize: 8,
      letterSpacing: '0.22em',
      color: 'var(--text-muted)',
      textTransform: 'uppercase',
      margin: '10px 0 8px',
    }}>
      {children}
    </div>
  )
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 16,
      padding: '12px 0',
      borderBottom: '1px solid var(--border)',
      cursor: 'pointer',
    }}>
      <span style={{
        fontSize: 10,
        letterSpacing: '0.12em',
        color: 'var(--text-secondary)',
        textTransform: 'uppercase',
      }}>
        {label}
      </span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.currentTarget.checked)}
        style={{
          width: 36,
          height: 18,
          accentColor: 'var(--accent-teal)',
          cursor: 'pointer',
        }}
      />
    </label>
  )
}

function NumberSlider({
  label,
  value,
  min,
  max,
  step,
  suffix,
  displayValue,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  suffix?: string
  displayValue?: string
  onChange: (value: number) => void
}) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '10px 0' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
        <span style={{ fontSize: 9, letterSpacing: '0.16em', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
          {label}
        </span>
        <span style={{ fontSize: 9, color: 'var(--accent-teal)', fontVariantNumeric: 'tabular-nums' }}>
          {displayValue ?? `${value}${suffix ?? ''}`}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
        style={{ width: '100%', accentColor: 'var(--accent-teal)' }}
      />
    </label>
  )
}

function TextSettingInput({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
}) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 7, padding: '9px 0' }}>
      <span style={{ fontSize: 9, letterSpacing: '0.14em', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
        {label}
      </span>
      <input
        value={value}
        placeholder={placeholder}
        spellCheck={false}
        onChange={(e) => onChange(e.currentTarget.value)}
        style={{
          width: '100%',
          height: 32,
          borderRadius: 6,
          border: '1px solid var(--border)',
          background: 'var(--app-bg-base, var(--bg-base))',
          color: 'var(--text-primary)',
          fontFamily: 'inherit',
          fontSize: 10,
          padding: '0 10px',
          outline: 'none',
        }}
      />
    </label>
  )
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

function ColorTextInput({ value, onCommit }: { value: string; onCommit: (value: string) => void }) {
  const [draft, setDraft] = useState(value)
  const valid = isHex(draft)

  useEffect(() => {
    setDraft(value)
  }, [value])

  function commit() {
    if (valid) {
      onCommit(draft)
    } else {
      setDraft(value)
    }
  }

  return (
    <input
      value={draft}
      spellCheck={false}
      onChange={(e) => setDraft(e.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          commit()
          e.currentTarget.blur()
        }
        if (e.key === 'Escape') {
          e.stopPropagation()
          setDraft(value)
          e.currentTarget.blur()
        }
      }}
      style={{
        width: '100%',
        height: 26,
        borderRadius: 4,
        border: `1px solid ${valid ? 'var(--border)' : 'var(--critical)'}`,
        background: 'var(--app-bg-base, var(--bg-base))',
        color: valid ? 'var(--text-secondary)' : 'var(--critical)',
        fontFamily: 'inherit',
        fontSize: 9,
        padding: '0 7px',
        textTransform: 'uppercase',
      }}
    />
  )
}

function CrashLogViewer() {
  const [entries, setEntries] = useState<string[]>([])
  const [sizeBytes, setSizeBytes] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await orbit.getCrashLog()
      setEntries(data.entries.filter(Boolean))
      setSizeBytes(data.size_bytes)
    } catch (err) {
      setEntries([])
      setSizeBytes(0)
      setError(`Failed to load crash log: ${formatError(err)}`)
    } finally {
      setLoading(false)
    }
  }, [])

  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 8, background: 'var(--app-bg-base, var(--bg-base))', padding: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <span style={{ fontSize: 9, color: 'var(--text-secondary)', flex: 1 }}>
          {sizeBytes > 0 ? `${entries.length} lines · ${(sizeBytes / 1024).toFixed(1)} KB` : 'No crashes recorded'}
        </span>
        <button type="button" onClick={load} disabled={loading}
          style={{
            padding: '3px 10px', borderRadius: 4, cursor: loading ? 'default' : 'pointer',
            border: '1px solid var(--border)', background: 'transparent',
            fontFamily: 'inherit', fontSize: 7, color: 'var(--text-muted)',
            letterSpacing: '0.1em', textTransform: 'uppercase',
          }}
        >{loading ? '…' : '↻ LOAD'}</button>
      </div>
      {entries.length > 0 && (
        <pre style={{
          margin: 0, padding: '8px 10px', borderRadius: 4,
          background: 'var(--app-bg-elevated, var(--bg-elevated))', border: '1px solid var(--border)',
          fontSize: 8, color: 'var(--critical)', fontFamily: 'var(--app-mono-font-family)',
          lineHeight: 1.5, whiteSpace: 'pre-wrap', wordBreak: 'break-all',
          maxHeight: 140, overflowY: 'auto',
        }}>{entries.slice(-30).join('\n')}</pre>
      )}
      {error && (
        <div style={{
          padding: '7px 9px',
          borderRadius: 4,
          background: 'rgba(255,59,48,0.07)',
          border: '1px solid rgba(255,59,48,0.22)',
          color: 'var(--critical)',
          fontSize: 8,
          letterSpacing: '0.04em',
          wordBreak: 'break-word',
        }}>⚑ {error}</div>
      )}
    </div>
  )
}

function CoreHealthViewer() {
  const [health, setHealth] = useState<Awaited<ReturnType<typeof orbit.coreHealth>> | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setHealth(await orbit.coreHealth())
    } catch (err) {
      setHealth(null)
      setError(`Failed to check core health: ${formatError(err)}`)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const rows = health ? [
    ['CORE', health.version],
    ['SCHEMA', health.schema_version ?? '—'],
    ['DB', health.db_ok ? 'OK' : 'DEGRADED'],
    ['MODULES', String(health.modules ?? '—')],
    ['PLATFORM', health.platform ? `${health.platform.os}/${health.platform.arch}` : '—'],
    ['TOOLS DIR', health.tools_dir_ok ? 'WRITABLE' : 'CHECK'],
  ] : []

  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 8, background: 'var(--app-bg-base, var(--bg-base))', padding: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <span style={{
          width: 6, height: 6, borderRadius: '50%',
          background: health?.status === 'ok' ? 'var(--accent-teal)' : 'var(--critical)',
          boxShadow: health?.status === 'ok' ? '0 0 6px var(--accent-teal)' : 'none',
        }} />
        <span style={{ fontSize: 9, color: 'var(--text-secondary)', flex: 1 }}>
          {health ? health.status.toUpperCase() : 'CORE HEALTH UNAVAILABLE'}
        </span>
        <button type="button" onClick={load} disabled={loading}
          style={{
            padding: '3px 10px', borderRadius: 4, cursor: loading ? 'default' : 'pointer',
            border: '1px solid var(--border)', background: 'transparent',
            fontFamily: 'inherit', fontSize: 7, color: 'var(--text-muted)',
            letterSpacing: '0.1em', textTransform: 'uppercase',
          }}
        >{loading ? '…' : '↻ CHECK'}</button>
      </div>
      {rows.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6 }}>
          {rows.map(([label, value]) => (
            <div key={label} style={{ border: '1px solid var(--border)', borderRadius: 4, padding: '6px 8px' }}>
              <div style={{ fontSize: 7, color: 'var(--text-muted)', letterSpacing: '0.12em' }}>{label}</div>
              <div style={{ marginTop: 3, fontSize: 9, color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>{value}</div>
            </div>
          ))}
        </div>
      )}
      {error && (
        <div style={{
          marginTop: rows.length > 0 ? 8 : 0,
          padding: '7px 9px',
          borderRadius: 4,
          background: 'rgba(255,59,48,0.07)',
          border: '1px solid rgba(255,59,48,0.22)',
          color: 'var(--critical)',
          fontSize: 8,
          letterSpacing: '0.04em',
          wordBreak: 'break-word',
        }}>⚑ {error}</div>
      )}
    </div>
  )
}

export function SettingsPanel({ open, settings, savedAt, onChange, onClose }: SettingsPanelProps) {
  const { t } = useTranslation('settings')
  const [tab, setTab] = useState<SettingsTab>('general')
  const [importText, setImportText] = useState('')
  const [importError, setImportError] = useState<string | null>(null)
  const [importOk, setImportOk] = useState(false)
  const [diagnosticsStatus, setDiagnosticsStatus] = useState('READY')
  const [updateStatus, setUpdateStatus] = useState('NOT CHECKED')
  const groupedColors = useMemo(() => {
    return COLOR_FIELDS.reduce<Record<string, typeof COLOR_FIELDS>>((acc, field) => {
      const group = acc[field.group] ?? []
      group.push(field)
      acc[field.group] = group
      return acc
    }, {})
  }, [])
  const activePresetId = useMemo(() => {
    return THEME_PRESETS.find(preset => sameAppearanceColors(preset.colors, settings.appearance.colors))?.id
  }, [settings.appearance.colors])
  const contrastWarnings = useMemo(() => {
    const colors = settings.appearance.colors
    const warnings: string[] = []
    if (contrastRatio(colors.bgBase, colors.textPrimary) < 4.5) warnings.push('Base / primary text')
    if (contrastRatio(colors.bgSurface, colors.textSecondary) < 3) warnings.push('Surface / secondary text')
    if (contrastRatio(colors.bgElevated, colors.accentTeal) < 3) warnings.push('Elevated / accent teal')
    return warnings
  }, [settings.appearance.colors])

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
    update({
      ...settings,
      appearance: {
        ...settings.appearance,
        ...nextAppearance,
      },
    })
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
      throw new Error('Clipboard API unavailable')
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
      setImportError(`Copy failed: ${formatError(err)}`)
    }
  }

  async function handleCopyTheme() {
    try {
      await copyToClipboard(themeToYaml(settings))
      setImportError(null)
      setImportOk(true)
    } catch (err) {
      setImportOk(false)
      setImportError(`Copy failed: ${formatError(err)}`)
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
      setDiagnosticsStatus('COPIED')
    } catch (err) {
      setDiagnosticsStatus(`COPY FAILED: ${formatError(err)}`)
    }
  }

  async function handleCheckUpdate() {
    setUpdateStatus('CHECKING')
    try {
      setUpdateStatus(await checkForAppUpdate())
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
        aria-label="Close settings"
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
        aria-label="App settings"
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
              SETTINGS
            </span>
            <span style={{
              fontSize: 8,
              color: 'var(--text-muted)',
              letterSpacing: '0.16em',
              textTransform: 'uppercase',
            }}>
              {savedAt ? `SAVED ${new Date(savedAt).toLocaleTimeString('pt-BR', { hour12: false })}` : 'ORBIT CONTROL'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="Close"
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

        <nav role="tablist" aria-label="Settings sections" style={{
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

              <SectionLabel>Runtime</SectionLabel>
              <Toggle
                label="Boot animation"
                checked={settings.general.bootAnimation}
                onChange={(checked) => patchGeneral('bootAnimation', checked)}
              />
              <Toggle
                label="Reduce motion"
                checked={settings.general.reduceMotion}
                onChange={(checked) => patchGeneral('reduceMotion', checked)}
              />
              <Toggle
                label="Reduce heavy effects"
                checked={settings.general.reduceEffects}
                onChange={(checked) => patchGeneral('reduceEffects', checked)}
              />
              <Toggle
                label="Notifications"
                checked={settings.general.showNotifications}
                onChange={(checked) => patchGeneral('showNotifications', checked)}
              />
              <Toggle
                label="Compact mode"
                checked={settings.general.compactMode}
                onChange={(checked) => patchGeneral('compactMode', checked)}
              />

              <SectionLabel>Scale</SectionLabel>
              <NumberSlider
                label="UI size"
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
                Show onboarding again
              </button>

              <SectionLabel>Reset</SectionLabel>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6, marginBottom: 8 }}>
                {[
                  { label: 'Colors', run: () => update({ ...settings, appearance: cloneSettings(DEFAULT_APP_SETTINGS).appearance }) },
                  { label: 'Font', run: () => update({ ...settings, font: cloneSettings(DEFAULT_APP_SETTINGS).font }) },
                  { label: 'General', run: () => update({ ...settings, general: cloneSettings(DEFAULT_APP_SETTINGS).general }) },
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
                Reset all settings
              </button>
            </div>
          )}

          {tab === 'appearance' && (
            <div>
              <SectionLabel>Window Glass</SectionLabel>
              <Toggle
                label="Enable glass effect"
                checked={settings.appearance.glassEnabled}
                onChange={(glassEnabled) => patchAppearance({ glassEnabled })}
              />
              <NumberSlider
                label="Glass opacity"
                value={settings.appearance.glassOpacity}
                min={GLASS_OPACITY_MIN}
                max={GLASS_OPACITY_MAX}
                step={0.01}
                displayValue={`${Math.round(settings.appearance.glassOpacity * 100)}%`}
                onChange={(glassOpacity) => patchAppearance({ glassOpacity })}
              />
              <div
                aria-hidden="true"
                style={{
                  height: 54,
                  borderRadius: 8,
                  border: '1px solid var(--border)',
                  overflow: 'hidden',
                  background:
                    'linear-gradient(135deg, rgba(0,200,204,0.28), rgba(230,92,0,0.18)), repeating-linear-gradient(45deg, rgba(255,255,255,0.12) 0 8px, rgba(0,0,0,0.12) 8px 16px)',
                  padding: 8,
                  margin: '2px 0 10px',
                }}
              >
                <div
                  style={{
                    height: '100%',
                    borderRadius: 6,
                    border: '1px solid rgba(255,255,255,0.08)',
                    background: 'var(--app-bg-surface, var(--bg-surface))',
                    backdropFilter: 'blur(var(--app-glass-blur, 12px)) saturate(1.15)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '0 12px',
                  }}
                >
                  <span style={{ fontSize: 9, letterSpacing: '0.14em', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                    Preview
                  </span>
                  <span style={{ fontSize: 10, color: 'var(--accent-teal)', fontVariantNumeric: 'tabular-nums' }}>
                    {Math.round(settings.appearance.glassOpacity * 100)}%
                  </span>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6, marginTop: 8 }}>
                {(['subtle', 'medium', 'strong'] as const).map(intensity => {
                  const active = settings.appearance.glassBlurIntensity === intensity
                  return (
                    <button
                      key={intensity}
                      type="button"
                      aria-pressed={active}
                      onClick={() => patchAppearance({ glassBlurIntensity: intensity })}
                      style={{
                        height: 32,
                        borderRadius: 6,
                        border: `1px solid ${active ? 'var(--accent-teal)' : 'var(--border)'}`,
                        background: active ? 'rgba(0,200,204,0.08)' : 'var(--app-bg-elevated, var(--bg-elevated))',
                        color: active ? 'var(--accent-teal)' : 'var(--text-secondary)',
                        cursor: 'pointer',
                        fontFamily: 'inherit',
                        fontSize: 8,
                        letterSpacing: '0.12em',
                        textTransform: 'uppercase',
                      }}
                    >
                      {intensity}
                    </button>
                  )
                })}
              </div>
              {settings.general.reduceEffects && (
                <div style={{
                  marginTop: 10,
                  border: '1px solid rgba(245,166,35,0.34)',
                  borderRadius: 6,
                  padding: 9,
                  background: 'rgba(245,166,35,0.06)',
                  color: 'var(--medium)',
                  fontSize: 8,
                  letterSpacing: '0.1em',
                  lineHeight: 1.5,
                  textTransform: 'uppercase',
                }}>
                  Reduce heavy effects is active; glass uses an opaque UI layer for readability.
                </div>
              )}

              <SectionLabel>Presets</SectionLabel>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(132px, 1fr))', gap: 8 }}>
                {THEME_PRESETS.map(preset => {
                  const active = activePresetId === preset.id
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => applyPreset(preset.colors)}
                      style={{
                        minHeight: 56,
                        borderRadius: 6,
                        border: `1px solid ${active ? 'var(--accent-teal)' : 'var(--border)'}`,
                        background: active ? 'rgba(0,200,204,0.08)' : 'var(--app-bg-elevated, var(--bg-elevated))',
                        boxShadow: active ? 'inset 0 0 0 1px rgba(0,200,204,0.28), 0 0 18px rgba(0,200,204,0.14)' : 'none',
                        cursor: 'pointer',
                        fontFamily: 'inherit',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'center',
                        gap: 8,
                        padding: '9px 10px',
                      }}
                    >
                      <span style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}>
                        <span style={{
                          minWidth: 0,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          fontSize: 8,
                          letterSpacing: '0.15em',
                          color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                          textAlign: 'left',
                          textTransform: 'uppercase',
                        }}>
                          {preset.label}
                        </span>
                        <span style={{
                          flexShrink: 0,
                          border: `1px solid ${preset.mode === 'light' ? 'rgba(230,92,0,0.36)' : 'rgba(0,200,204,0.36)'}`,
                          borderRadius: 4,
                          padding: '2px 4px',
                          color: preset.mode === 'light' ? 'var(--accent-orange)' : 'var(--accent-teal)',
                          fontSize: 7,
                          letterSpacing: '0.12em',
                          textTransform: 'uppercase',
                        }}>
                          {preset.mode}
                        </span>
                      </span>
                      <span style={{ display: 'flex', gap: 4 }}>
                        {[
                          preset.colors.bgBase,
                          preset.colors.bgSurface,
                          preset.colors.accentTeal,
                          preset.colors.accentOrange,
                          preset.colors.critical,
                        ].map(color => (
                          <span key={color} style={{
                            width: 18,
                            height: 10,
                            borderRadius: 2,
                            background: color,
                            border: '1px solid var(--border)',
                          }} />
                        ))}
                      </span>
                    </button>
                  )
                })}
              </div>

              <SectionLabel>Theme exchange</SectionLabel>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                <button
                  type="button"
                  onClick={handleCopyTheme}
                  style={{
                    height: 34,
                    borderRadius: 6,
                    border: '1px solid var(--border)',
                    background: 'var(--app-bg-elevated, var(--bg-elevated))',
                    color: 'var(--text-secondary)',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    fontSize: 8,
                    letterSpacing: '0.12em',
                    textTransform: 'uppercase',
                  }}
                >
                  Copy terminal theme
                </button>
                <button
                  type="button"
                  onClick={handleCopySettings}
                  style={{
                    height: 34,
                    borderRadius: 6,
                    border: '1px solid var(--border)',
                    background: 'var(--app-bg-elevated, var(--bg-elevated))',
                    color: 'var(--text-secondary)',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    fontSize: 8,
                    letterSpacing: '0.12em',
                    textTransform: 'uppercase',
                  }}
                >
                  Backup settings YAML
                </button>
              </div>
              <textarea
                value={importText}
                onChange={(e) => {
                  setImportText(e.currentTarget.value)
                  setImportError(null)
                  setImportOk(false)
                }}
                placeholder="paste settings YAML, JSON, or terminal theme YAML..."
                spellCheck={false}
                style={{
                  width: '100%',
                  minHeight: 82,
                  marginTop: 8,
                  borderRadius: 6,
                  border: `1px solid ${importError ? 'var(--critical)' : 'var(--border)'}`,
                  background: 'var(--app-bg-base, var(--bg-base))',
                  color: 'var(--text-primary)',
                  fontFamily: 'inherit',
                  fontSize: 9,
                  padding: 10,
                  resize: 'vertical',
                  outline: 'none',
                }}
              />
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
                <button
                  type="button"
                  disabled={!importText.trim()}
                  onClick={handleImport}
                  style={{
                    height: 32,
                    padding: '0 12px',
                    borderRadius: 6,
                    border: '1px solid rgba(0,200,204,0.34)',
                    background: importText.trim() ? 'rgba(0,200,204,0.08)' : 'transparent',
                    color: importText.trim() ? 'var(--accent-teal)' : 'var(--text-muted)',
                    cursor: importText.trim() ? 'pointer' : 'not-allowed',
                    fontFamily: 'inherit',
                    fontSize: 8,
                    letterSpacing: '0.12em',
                    textTransform: 'uppercase',
                  }}
                >
                  Import
                </button>
                <span style={{
                  fontSize: 8,
                  color: importError ? 'var(--critical)' : importOk ? 'var(--accent-teal)' : 'var(--text-muted)',
                  letterSpacing: '0.08em',
                }}>
                  {importError ?? (importOk ? 'READY' : 'YAML / JSON')}
                </span>
              </div>

              {contrastWarnings.length > 0 && (
                <div style={{
                  marginTop: 12,
                  border: '1px solid rgba(245,166,35,0.34)',
                  borderRadius: 6,
                  padding: 10,
                  background: 'rgba(245,166,35,0.06)',
                  color: 'var(--medium)',
                  fontSize: 8,
                  letterSpacing: '0.1em',
                  lineHeight: 1.6,
                  textTransform: 'uppercase',
                }}>
                  Low contrast: {contrastWarnings.join(', ')}
                </div>
              )}

              {Object.entries(groupedColors).map(([group, fields]) => (
                <div key={group}>
                  <SectionLabel>{group}</SectionLabel>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    {fields.map(field => {
                      const value = settings.appearance.colors[field.key]
                      return (
                        <label
                          key={field.key}
                          style={{
                            display: 'grid',
                            gridTemplateColumns: 'minmax(96px, 1fr) 34px 96px',
                            alignItems: 'center',
                            gap: 10,
                            minHeight: 38,
                            borderBottom: '1px solid var(--border)',
                          }}
                        >
                          <span style={{
                            fontSize: 9,
                            letterSpacing: '0.1em',
                            color: 'var(--text-secondary)',
                            textTransform: 'uppercase',
                          }}>
                            {field.label}
                          </span>
                          <input
                            type="color"
                            value={value}
                            onChange={(e) => patchColor(field.key, e.currentTarget.value)}
                            style={{
                              width: 30,
                              height: 26,
                              border: '1px solid var(--border)',
                              background: 'transparent',
                              cursor: 'pointer',
                              padding: 0,
                            }}
                          />
                          <ColorTextInput
                            value={value}
                            onCommit={(nextValue) => patchColor(field.key, nextValue)}
                          />
                        </label>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === 'font' && (
            <div>
              <SectionLabel>UI Family</SectionLabel>
              <select
                value={settings.font.family}
                onChange={(e) => patchFont({ family: e.currentTarget.value })}
                style={{
                  width: '100%',
                  height: 36,
                  borderRadius: 6,
                  border: '1px solid var(--border)',
                  background: 'var(--app-bg-base, var(--bg-base))',
                  color: 'var(--text-primary)',
                  fontFamily: 'inherit',
                  fontSize: 10,
                  padding: '0 10px',
                  outline: 'none',
                }}
              >
                {FONT_OPTIONS.map(option => (
                  <option key={option.label} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>

              <SectionLabel>Mono Family</SectionLabel>
              <select
                value={settings.font.monoFamily}
                onChange={(e) => patchFont({ monoFamily: e.currentTarget.value })}
                style={{
                  width: '100%',
                  height: 36,
                  borderRadius: 6,
                  border: '1px solid var(--border)',
                  background: 'var(--app-bg-base, var(--bg-base))',
                  color: 'var(--text-primary)',
                  fontFamily: 'inherit',
                  fontSize: 10,
                  padding: '0 10px',
                  outline: 'none',
                }}
              >
                {FONT_OPTIONS.map(option => (
                  <option key={option.label} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>

              <SectionLabel>Metrics</SectionLabel>
              <NumberSlider
                label="Base size"
                value={settings.font.baseSize}
                min={10}
                max={16}
                step={1}
                suffix="px"
                onChange={(baseSize) => patchFont({ baseSize })}
              />
              <NumberSlider
                label="Line height"
                value={settings.font.lineHeight}
                min={1.15}
                max={1.8}
                step={0.05}
                onChange={(lineHeight) => patchFont({ lineHeight })}
              />

              <SectionLabel>Preview</SectionLabel>
              <div style={{
                border: '1px solid var(--border)',
                borderRadius: 6,
                padding: 14,
                background: 'var(--app-bg-base, var(--bg-base))',
                color: 'var(--text-secondary)',
                fontFamily: settings.font.family,
                fontSize: settings.font.baseSize,
                lineHeight: settings.font.lineHeight,
              }}>
                <div style={{ color: 'var(--accent-teal)', letterSpacing: '0.18em', marginBottom: 6 }}>
                  ORBIT SECURITY ORCHESTRATOR
                </div>
                <div>scan.module_completed · assets=489 · status=completed</div>
                <div style={{ marginTop: 8, fontFamily: settings.font.monoFamily, color: 'var(--text-muted)' }}>
                  $ orbit run --profile stealth --rate-limit 1
                </div>
              </div>
            </div>
          )}

          {tab === 'workflow' && (
            <div>
              <SectionLabel>Directories</SectionLabel>
              <TextSettingInput
                label="Tools directory"
                value={settings.paths.toolsDir}
                onChange={(value) => patchPath('toolsDir', value)}
              />
              <TextSettingInput
                label="Evidence directory"
                value={settings.paths.evidenceDir}
                onChange={(value) => patchPath('evidenceDir', value)}
              />
              <TextSettingInput
                label="Reports directory"
                value={settings.paths.reportsDir}
                onChange={(value) => patchPath('reportsDir', value)}
              />

              <SectionLabel>Rate limit</SectionLabel>
              <NumberSlider
                label="Global requests/sec"
                value={settings.scan.globalRateLimit}
                min={1}
                max={100}
                step={1}
                suffix="/s"
                onChange={(globalRateLimit) => update({
                  ...settings,
                  scan: { ...settings.scan, globalRateLimit },
                })}
              />

              <SectionLabel>Custom profiles</SectionLabel>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {settings.scan.customProfiles.map((profile, index) => (
                  <div
                    key={profile.id}
                    style={{
                      border: '1px solid var(--border)',
                      borderRadius: 8,
                      padding: 10,
                      background: 'var(--app-bg-base, var(--bg-base))',
                      display: 'grid',
                      gridTemplateColumns: 'minmax(0, 1fr) 92px auto',
                      gap: 8,
                      alignItems: 'center',
                    }}
                  >
                    <input
                      value={profile.label}
                      spellCheck={false}
                      onChange={(e) => patchCustomProfile(index, { label: e.currentTarget.value })}
                      style={{
                        minWidth: 0,
                        height: 30,
                        borderRadius: 6,
                        border: '1px solid var(--border)',
                        background: 'var(--app-bg-surface, var(--bg-surface))',
                        color: 'var(--text-primary)',
                        fontFamily: 'inherit',
                        fontSize: 9,
                        padding: '0 9px',
                      }}
                    />
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={profile.rateLimit}
                      onChange={(e) => patchCustomProfile(index, { rateLimit: Number(e.currentTarget.value) })}
                      style={{
                        width: '100%',
                        height: 30,
                        borderRadius: 6,
                        border: '1px solid var(--border)',
                        background: 'var(--app-bg-surface, var(--bg-surface))',
                        color: 'var(--text-primary)',
                        fontFamily: 'inherit',
                        fontSize: 9,
                        padding: '0 9px',
                      }}
                    />
                    <input
                      type="checkbox"
                      title="Enable profile"
                      checked={profile.enabled}
                      onChange={(e) => patchCustomProfile(index, { enabled: e.currentTarget.checked })}
                      style={{ width: 18, height: 18, accentColor: 'var(--accent-teal)' }}
                    />
                  </div>
                ))}
              </div>
              <SectionLabel>Disabled by default</SectionLabel>
              <div style={{ fontSize: 9, color: 'var(--text-muted)', marginBottom: 8 }}>
                These tools start disabled in new recon plans. Dependency impact is recalculated by the core before execution.
              </div>
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))',
                gap: 8,
              }}>
                {SCAN_MODULE_OPTIONS.map(([moduleId, label]) => {
                  const checked = settings.scan.disabledModules.includes(moduleId)
                  return (
                    <button
                      key={moduleId}
                      type="button"
                      aria-pressed={checked}
                      onClick={() => toggleDefaultDisabledModule(moduleId)}
                      style={{
                        minWidth: 0,
                        minHeight: 38,
                        padding: '7px 9px',
                        borderRadius: 7,
                        border: `1px solid ${checked ? 'rgba(230,92,0,0.45)' : 'var(--border)'}`,
                        background: checked ? 'rgba(230,92,0,0.1)' : 'var(--app-bg-base, var(--bg-base))',
                        color: checked ? 'var(--accent-orange)' : 'var(--text-secondary)',
                        cursor: 'pointer',
                        fontFamily: 'inherit',
                        textAlign: 'left',
                      }}
                    >
                      <span style={{
                        display: 'block',
                        fontSize: 9,
                        color: checked ? 'var(--accent-orange)' : 'var(--text-primary)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}>{label}</span>
                      <span style={{
                        display: 'block',
                        marginTop: 2,
                        fontSize: 7,
                        letterSpacing: '0.12em',
                        textTransform: 'uppercase',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}>{checked ? 'disabled' : moduleId}</span>
                    </button>
                  )
                })}
              </div>
              <SectionLabel>Module Timeouts</SectionLabel>
              <div style={{ fontSize: 9, color: 'var(--text-muted)', marginBottom: 8 }}>
                Override default 300s timeout per module. 0 = use default.
              </div>
              {[
                'recon.simplerecon', 'recon.subfinder', 'recon.dnsx',
                'web.httpx', 'scan.naabu', 'web.katana',
                'web.nuclei', 'web.dalfox', 'web.kxss',
              ].map(moduleId => (
                <div key={moduleId} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0' }}>
                  <span style={{
                    fontSize: 8, color: 'var(--text-secondary)', flex: 1,
                    fontFamily: 'var(--app-mono-font-family)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  }}>{moduleId}</span>
                  <input type="number" min={0} max={7200} step={30}
                    value={settings.moduleTimeouts[moduleId] ?? 0}
                    onChange={e => {
                      const val = Number(e.target.value)
                      const timeouts = { ...settings.moduleTimeouts }
                      if (val > 0) timeouts[moduleId] = val
                      else delete timeouts[moduleId]
                      update({ ...settings, moduleTimeouts: timeouts })
                    }}
                    style={{
                      width: 70, padding: '3px 6px', borderRadius: 4,
                      background: 'var(--app-bg-elevated, var(--bg-elevated))', border: '1px solid var(--border)',
                      color: 'var(--text-secondary)', fontFamily: 'inherit', fontSize: 9, outline: 'none',
                      textAlign: 'right',
                    }}
                  />
                  <span style={{ fontSize: 8, color: 'var(--text-muted)', width: 16 }}>s</span>
                </div>
              ))}
            </div>
          )}

          {tab === 'integrations' && (
            <div>
              <SectionLabel>Webhook</SectionLabel>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <span style={{ fontSize: 9, color: 'var(--text-secondary)', flex: 1 }}>Send events on finding, scan complete</span>
                <button type="button"
                  onClick={() => update({ ...settings, integrations: { ...settings.integrations, webhookEnabled: !settings.integrations.webhookEnabled } })}
                  style={{
                    padding: '3px 10px', borderRadius: 100, cursor: 'pointer', fontFamily: 'inherit',
                    fontSize: 8, letterSpacing: '0.1em', textTransform: 'uppercase',
                    background: settings.integrations.webhookEnabled ? 'rgba(0,200,204,0.1)' : 'transparent',
                    border: `1px solid ${settings.integrations.webhookEnabled ? 'var(--accent-teal)' : 'var(--border)'}`,
                    color: settings.integrations.webhookEnabled ? 'var(--accent-teal)' : 'var(--text-muted)',
                  }}
                >{settings.integrations.webhookEnabled ? 'ON' : 'OFF'}</button>
              </div>
              <input type="url" placeholder="https://hooks.example.com/orbit"
                value={settings.integrations.webhookUrl}
                onChange={e => update({ ...settings, integrations: { ...settings.integrations, webhookUrl: e.target.value } })}
                style={{
                  width: '100%', padding: '7px 10px', borderRadius: 6, boxSizing: 'border-box',
                  background: 'var(--app-bg-elevated, var(--bg-elevated))', border: '1px solid var(--border)',
                  color: 'var(--text-secondary)', fontFamily: 'inherit', fontSize: 9, outline: 'none',
                }}
              />

              <SectionLabel>HTTP Proxy</SectionLabel>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <span style={{ fontSize: 9, color: 'var(--text-secondary)', flex: 1 }}>Route scan traffic through proxy</span>
                <button type="button"
                  onClick={() => update({ ...settings, integrations: { ...settings.integrations, proxyEnabled: !settings.integrations.proxyEnabled } })}
                  style={{
                    padding: '3px 10px', borderRadius: 100, cursor: 'pointer', fontFamily: 'inherit',
                    fontSize: 8, letterSpacing: '0.1em', textTransform: 'uppercase',
                    background: settings.integrations.proxyEnabled ? 'rgba(0,200,204,0.1)' : 'transparent',
                    border: `1px solid ${settings.integrations.proxyEnabled ? 'var(--accent-teal)' : 'var(--border)'}`,
                    color: settings.integrations.proxyEnabled ? 'var(--accent-teal)' : 'var(--text-muted)',
                  }}
                >{settings.integrations.proxyEnabled ? 'ON' : 'OFF'}</button>
              </div>
              <input type="text" placeholder="http://127.0.0.1:8080"
                value={settings.integrations.proxyUrl}
                onChange={e => update({ ...settings, integrations: { ...settings.integrations, proxyUrl: e.target.value } })}
                style={{
                  width: '100%', padding: '7px 10px', borderRadius: 6, boxSizing: 'border-box',
                  background: 'var(--app-bg-elevated, var(--bg-elevated))', border: '1px solid var(--border)',
                  color: 'var(--text-secondary)', fontFamily: 'inherit', fontSize: 9, outline: 'none',
                }}
              />

              <SectionLabel>Notifications</SectionLabel>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 9, color: 'var(--text-secondary)', flex: 1 }}>Critical/High findings alert</span>
                <button type="button"
                  onClick={() => update({ ...settings, integrations: { ...settings.integrations, notificationsEnabled: !settings.integrations.notificationsEnabled } })}
                  style={{
                    padding: '3px 10px', borderRadius: 100, cursor: 'pointer', fontFamily: 'inherit',
                    fontSize: 8, letterSpacing: '0.1em', textTransform: 'uppercase',
                    background: settings.integrations.notificationsEnabled ? 'rgba(0,200,204,0.1)' : 'transparent',
                    border: `1px solid ${settings.integrations.notificationsEnabled ? 'var(--accent-teal)' : 'var(--border)'}`,
                    color: settings.integrations.notificationsEnabled ? 'var(--accent-teal)' : 'var(--text-muted)',
                  }}
                >{settings.integrations.notificationsEnabled ? 'ON' : 'OFF'}</button>
              </div>

              <SectionLabel>Report Branding</SectionLabel>
              <TextSettingInput
                label="Company / Org name"
                value={settings.branding.companyName}
                onChange={(v) => update({ ...settings, branding: { ...settings.branding, companyName: v } })}
                placeholder="ORBIT Security"
              />
              <TextSettingInput
                label="Analyst name"
                value={settings.branding.analystName}
                onChange={(v) => update({ ...settings, branding: { ...settings.branding, analystName: v } })}
                placeholder="Your name"
              />
              <TextSettingInput
                label="Report footer"
                value={settings.branding.reportFooter}
                onChange={(v) => update({ ...settings, branding: { ...settings.branding, reportFooter: v } })}
                placeholder="Confidential — For authorized use only"
              />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7, padding: '9px 0' }}>
                <span style={{ fontSize: 9, letterSpacing: '0.14em', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                  Primary Color
                </span>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input type="color" value={settings.branding.primaryColor}
                    onChange={e => update({ ...settings, branding: { ...settings.branding, primaryColor: e.target.value } })}
                    style={{ width: 32, height: 28, border: '1px solid var(--border)', borderRadius: 4, cursor: 'pointer', background: 'none' }}
                  />
                  <span style={{ fontSize: 9, color: 'var(--text-muted)', fontFamily: 'var(--app-mono-font-family)' }}>{settings.branding.primaryColor}</span>
                </div>
              </div>
            </div>
          )}

          {tab === 'shortcuts' && (
            <div>
              <SectionLabel>Global shortcuts</SectionLabel>
              {([
                ['commandPalette', 'Command palette'],
                ['settings', 'Settings'],
                ['target', 'Target input'],
                ['progress', 'Scan progress'],
                ['findings', 'Findings'],
                ['report', 'Report'],
                ['tools', 'Tools'],
                ['recent', 'Recent scans'],
              ] as Array<[keyof AppSettings['shortcuts'], string]>).map(([key, label]) => (
                <TextSettingInput
                  key={key}
                  label={label}
                  value={settings.shortcuts[key]}
                  onChange={(value) => patchShortcut(key, value)}
                  placeholder="Meta+K"
                />
              ))}
              <div style={{
                marginTop: 12,
                border: '1px solid var(--border)',
                borderRadius: 6,
                padding: 10,
                color: 'var(--text-muted)',
                fontSize: 8,
                lineHeight: 1.6,
                letterSpacing: '0.08em',
              }}>
                Use Meta, Control, Alt and Shift separated by +. Example: Meta+K.
              </div>
            </div>
          )}

          {tab === 'diagnostics' && (
            <div>
              <SectionLabel>Core health</SectionLabel>
              <CoreHealthViewer />

              <SectionLabel>Crash diagnostics</SectionLabel>
              <div style={{
                border: '1px solid var(--border)',
                borderRadius: 8,
                background: 'var(--app-bg-base, var(--bg-base))',
                padding: 12,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}>
                <div style={{ color: 'var(--text-secondary)', fontSize: 9, lineHeight: 1.6, letterSpacing: '0.06em' }}>
                  Diagnostics include frontend logs, runtime flags and non-secret app settings.
                </div>
                <button
                  type="button"
                  onClick={handleCopyDiagnostics}
                  style={{
                    height: 34,
                    borderRadius: 6,
                    border: '1px solid rgba(0,200,204,0.34)',
                    background: 'rgba(0,200,204,0.08)',
                    color: 'var(--accent-teal)',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    fontSize: 8,
                    letterSpacing: '0.12em',
                    textTransform: 'uppercase',
                  }}
                >
                  Copy diagnostics JSON
                </button>
                <div style={{ color: diagnosticsStatus === 'COPIED' ? 'var(--accent-teal)' : 'var(--text-muted)', fontSize: 8, letterSpacing: '0.12em' }}>
                  {diagnosticsStatus}
                </div>
              </div>

              <SectionLabel>Core Crash Log</SectionLabel>
              <CrashLogViewer />

              <SectionLabel>Updates</SectionLabel>
              <div style={{
                border: '1px solid var(--border)',
                borderRadius: 8,
                background: 'var(--app-bg-base, var(--bg-base))',
                padding: 12,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}>
                <div style={{ color: 'var(--text-secondary)', fontSize: 9, lineHeight: 1.6, letterSpacing: '0.06em' }}>
                  Update checks use the local ORBIT endpoint. Download and install permissions are intentionally disabled in this build.
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8 }}>
                  <button
                    type="button"
                    onClick={handleCheckUpdate}
                    style={{
                      height: 34,
                      borderRadius: 6,
                      border: '1px solid var(--border)',
                      background: 'var(--app-bg-elevated, var(--bg-elevated))',
                      color: 'var(--text-secondary)',
                      cursor: 'pointer',
                      fontFamily: 'inherit',
                      fontSize: 8,
                      letterSpacing: '0.12em',
                      textTransform: 'uppercase',
                    }}
                  >
                    Check updates
                  </button>
                </div>
                <div style={{
                  color: updateStatus.includes('available') ? 'var(--accent-teal)' : updateStatus.includes('No update') ? 'var(--text-secondary)' : 'var(--text-muted)',
                  fontSize: 8,
                  lineHeight: 1.5,
                  letterSpacing: '0.08em',
                  overflowWrap: 'anywhere',
                }}>
                  {updateStatus}
                </div>
              </div>

              <SectionLabel>Changelog</SectionLabel>
              <div style={{
                border: '1px solid var(--border)',
                borderRadius: 8,
                background: 'var(--app-bg-base, var(--bg-base))',
                padding: 12,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}>
                {[
                  ['2026.06.01', 'Real scan telemetry, Markdown reports, module stdout/command/PID diagnostics, focus mode and profile rate-limit sync.'],
                  ['2026.05.31', 'Settings hub, premium theme presets, report branding and richer tools diagnostics.'],
                  ['2026.05.30', 'Live Data Matrix, asset radar, observability panel and improved scan plan layout.'],
                ].map(([version, text]) => (
                  <div key={version} style={{ display: 'grid', gridTemplateColumns: '86px 1fr', gap: 10 }}>
                    <div style={{ fontSize: 8, letterSpacing: '0.12em', color: 'var(--accent-teal)', fontVariantNumeric: 'tabular-nums' }}>
                      {version}
                    </div>
                    <div style={{ fontSize: 8, lineHeight: 1.55, color: 'var(--text-secondary)', letterSpacing: '0.06em' }}>
                      {text}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

        </div>
      </aside>
    </>
  )
}
