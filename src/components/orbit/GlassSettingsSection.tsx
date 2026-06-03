import { useTranslation } from 'react-i18next'
import {
  GLASS_OPACITY_MAX,
  GLASS_OPACITY_MIN,
  type AppSettings,
} from '@/store/settings'
import { NumberSlider, SectionLabel, Toggle } from './SettingsControls'

const GLASS_BLUR_LABEL_KEYS = {
  subtle: 'appearance.glassBlurSubtle',
  medium: 'appearance.glassBlurMedium',
  strong: 'appearance.glassBlurStrong',
} as const

const SHELL_BACKGROUND_OPTIONS = [
  {
    value: 'glass',
    labelKey: 'appearance.shellModeGlass',
    fallback: 'Mais glass',
  },
  {
    value: 'solid',
    labelKey: 'appearance.shellModeSolid',
    fallback: 'Profissional',
  },
] as const

interface GlassSettingsSectionProps {
  settings: AppSettings
  onPatchAppearance: (nextAppearance: Partial<Omit<AppSettings['appearance'], 'colors'>>) => void
}

export function GlassSettingsSection({ settings, onPatchAppearance }: GlassSettingsSectionProps) {
  const { t } = useTranslation('settings')

  return (
    <>
      <SectionLabel>{t('appearance.windowGlass')}</SectionLabel>
      <Toggle
        label={t('appearance.glassEffect')}
        checked={settings.appearance.glassEnabled}
        onChange={(glassEnabled) => onPatchAppearance({ glassEnabled })}
      />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6, margin: '8px 0 10px' }}>
        {SHELL_BACKGROUND_OPTIONS.map(option => {
          const active = settings.appearance.shellBackgroundMode === option.value
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={active}
              disabled={!settings.appearance.glassEnabled}
              onClick={() => onPatchAppearance({ shellBackgroundMode: option.value })}
              style={{
                minHeight: 34,
                borderRadius: 6,
                border: `1px solid ${active ? 'var(--accent-teal)' : 'var(--border)'}`,
                background: active ? 'rgba(0,200,204,0.08)' : 'var(--app-bg-elevated, var(--bg-elevated))',
                color: active ? 'var(--accent-teal)' : 'var(--text-secondary)',
                opacity: settings.appearance.glassEnabled ? 1 : 0.42,
                cursor: settings.appearance.glassEnabled ? 'pointer' : 'not-allowed',
                fontFamily: 'inherit',
                fontSize: 8,
                letterSpacing: '0.12em',
                lineHeight: 1.35,
                textTransform: 'uppercase',
              }}
            >
              {t(option.labelKey, { defaultValue: option.fallback })}
            </button>
          )
        })}
      </div>
      <NumberSlider
        label={t('appearance.glassOpacity')}
        value={settings.appearance.glassOpacity}
        min={GLASS_OPACITY_MIN}
        max={GLASS_OPACITY_MAX}
        step={0.01}
        displayValue={`${Math.round(settings.appearance.glassOpacity * 100)}%`}
        onChange={(glassOpacity) => onPatchAppearance({ glassOpacity })}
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
            backdropFilter: 'blur(var(--app-glass-blur, 12px)) saturate(var(--app-glass-saturate, 1.15))',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0 12px',
          }}
        >
          <span style={{ fontSize: 9, letterSpacing: '0.14em', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
            {t('appearance.preview')}
          </span>
          <span style={{ fontSize: 10, color: 'var(--accent-teal)', fontVariantNumeric: 'tabular-nums' }}>
            {Math.round(settings.appearance.glassOpacity * 100)}% · {t(GLASS_BLUR_LABEL_KEYS[settings.appearance.glassBlurIntensity])}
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
              onClick={() => onPatchAppearance({ glassBlurIntensity: intensity })}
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
              {t(GLASS_BLUR_LABEL_KEYS[intensity])}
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
          {t('appearance.reduceEffectsGlassNotice')}
        </div>
      )}
    </>
  )
}
