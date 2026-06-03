import { useTranslation } from 'react-i18next'
import type { AppSettings } from '@/store/settings'
import { SectionLabel, TextSettingInput } from './SettingsControls'

interface ShortcutsSettingsSectionProps {
  shortcuts: AppSettings['shortcuts']
  onPatchShortcut: (key: keyof AppSettings['shortcuts'], value: string) => void
}

export function ShortcutsSettingsSection({ shortcuts, onPatchShortcut }: ShortcutsSettingsSectionProps) {
  const { t } = useTranslation('settings')
  const shortcutFields: Array<[keyof AppSettings['shortcuts'], string]> = [
    ['commandPalette', t('shortcuts.commandPalette')],
    ['settings', t('shortcuts.settings')],
    ['target', t('shortcuts.target')],
    ['progress', t('shortcuts.progress')],
    ['findings', t('shortcuts.findings')],
    ['report', t('shortcuts.report')],
    ['tools', t('shortcuts.tools')],
    ['recent', t('shortcuts.recent')],
  ]

  return (
    <div>
      <SectionLabel>{t('shortcuts.globalShortcuts')}</SectionLabel>
      {shortcutFields.map(([key, label]) => (
        <TextSettingInput
          key={key}
          label={label}
          value={shortcuts[key]}
          onChange={(value) => onPatchShortcut(key, value)}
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
        {t('shortcuts.hint')}
      </div>
    </div>
  )
}
