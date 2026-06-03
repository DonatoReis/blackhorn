import { useTranslation } from 'react-i18next'
import {
  FONT_OPTIONS,
  type AppSettings,
} from '@/store/settings'
import { NumberSlider, SectionLabel } from './SettingsControls'

interface FontSettingsSectionProps {
  font: AppSettings['font']
  onPatchFont: (nextFont: Partial<AppSettings['font']>) => void
}

export function FontSettingsSection({ font, onPatchFont }: FontSettingsSectionProps) {
  const { t } = useTranslation('settings')

  return (
    <div>
      <SectionLabel>{t('font.family')}</SectionLabel>
      <select
        value={font.family}
        onChange={(e) => onPatchFont({ family: e.currentTarget.value })}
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

      <SectionLabel>{t('font.monoFamily')}</SectionLabel>
      <select
        value={font.monoFamily}
        onChange={(e) => onPatchFont({ monoFamily: e.currentTarget.value })}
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

      <SectionLabel>{t('font.metrics')}</SectionLabel>
      <NumberSlider
        label={t('font.baseSize')}
        value={font.baseSize}
        min={10}
        max={16}
        step={1}
        suffix="px"
        onChange={(baseSize) => onPatchFont({ baseSize })}
      />
      <NumberSlider
        label={t('font.lineHeight')}
        value={font.lineHeight}
        min={1.15}
        max={1.8}
        step={0.05}
        onChange={(lineHeight) => onPatchFont({ lineHeight })}
      />

      <SectionLabel>{t('font.preview')}</SectionLabel>
      <div style={{
        border: '1px solid var(--border)',
        borderRadius: 6,
        padding: 14,
        background: 'var(--app-bg-base, var(--bg-base))',
        color: 'var(--text-secondary)',
        fontFamily: font.family,
        fontSize: font.baseSize,
        lineHeight: font.lineHeight,
      }}>
        <div style={{ color: 'var(--accent-teal)', letterSpacing: '0.18em', marginBottom: 6 }}>
          {t('font.previewTitle')}
        </div>
        <div>{t('font.previewTelemetry')}</div>
        <div style={{ marginTop: 8, fontFamily: font.monoFamily, color: 'var(--text-muted)' }}>
          {t('font.previewCommand')}
        </div>
      </div>
    </div>
  )
}
