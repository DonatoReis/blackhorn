import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import {
  THEME_PRESETS,
  sameAppearanceColors,
  type AppSettings,
} from '@/store/settings'
import { SectionLabel } from './SettingsControls'

interface AppearanceThemeExchangeProps {
  settings: AppSettings
  importText: string
  importError: string | null
  importOk: boolean
  contrastWarnings: string[]
  onApplyPreset: (colors: AppSettings['appearance']['colors']) => void
  onCopyTheme: () => void
  onCopySettings: () => void
  onImportTextChange: (value: string) => void
  onImport: () => void
}

export function AppearanceThemeExchange({
  settings,
  importText,
  importError,
  importOk,
  contrastWarnings,
  onApplyPreset,
  onCopyTheme,
  onCopySettings,
  onImportTextChange,
  onImport,
}: AppearanceThemeExchangeProps) {
  const { t } = useTranslation('settings')
  const activePresetId = useMemo(() => {
    return THEME_PRESETS.find(preset => sameAppearanceColors(preset.colors, settings.appearance.colors))?.id
  }, [settings.appearance.colors])

  return (
    <>
      <SectionLabel>{t('appearance.themePresets')}</SectionLabel>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(132px, 1fr))', gap: 8 }}>
        {THEME_PRESETS.map(preset => {
          const active = activePresetId === preset.id
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={active}
              onClick={() => onApplyPreset(preset.colors)}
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

      <SectionLabel>{t('appearance.themeExchange')}</SectionLabel>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
        <button
          type="button"
          onClick={onCopyTheme}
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
          {t('appearance.copyTerminalTheme')}
        </button>
        <button
          type="button"
          onClick={onCopySettings}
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
          {t('appearance.backupSettingsYaml')}
        </button>
      </div>
      <textarea
        value={importText}
        onChange={(e) => onImportTextChange(e.currentTarget.value)}
        placeholder={t('appearance.importPlaceholder')}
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
          onClick={onImport}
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
          {t('appearance.importTheme')}
        </button>
        <span style={{
          fontSize: 8,
          color: importError ? 'var(--critical)' : importOk ? 'var(--accent-teal)' : 'var(--text-muted)',
          letterSpacing: '0.08em',
        }}>
          {importError ?? (importOk ? t('appearance.ready') : t('appearance.yamlJson'))}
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
          {t('appearance.lowContrast', { fields: contrastWarnings.join(', ') })}
        </div>
      )}
    </>
  )
}
