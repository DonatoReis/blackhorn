import { useTranslation } from 'react-i18next'
import type { AppSettings } from '@/store/settings'
import { SectionLabel, TextSettingInput } from './SettingsControls'

interface IntegrationsSettingsSectionProps {
  settings: AppSettings
  onChange: (settings: AppSettings) => void
}

function TogglePill({
  checked,
  onToggle,
}: {
  checked: boolean
  onToggle: () => void
}) {
  const { t } = useTranslation('settings')

  return (
    <button
      type="button"
      onClick={onToggle}
      style={{
        padding: '3px 10px',
        borderRadius: 100,
        cursor: 'pointer',
        fontFamily: 'inherit',
        fontSize: 8,
        letterSpacing: '0.1em',
        textTransform: 'uppercase',
        background: checked ? 'rgba(0,200,204,0.1)' : 'transparent',
        border: `1px solid ${checked ? 'var(--accent-teal)' : 'var(--border)'}`,
        color: checked ? 'var(--accent-teal)' : 'var(--text-muted)',
      }}
    >
      {checked ? t('toggleOn') : t('toggleOff')}
    </button>
  )
}

export function IntegrationsSettingsSection({ settings, onChange }: IntegrationsSettingsSectionProps) {
  const { t } = useTranslation('settings')

  function patchIntegrations(nextIntegrations: Partial<AppSettings['integrations']>) {
    onChange({
      ...settings,
      integrations: {
        ...settings.integrations,
        ...nextIntegrations,
      },
    })
  }

  function patchBranding(nextBranding: Partial<AppSettings['branding']>) {
    onChange({
      ...settings,
      branding: {
        ...settings.branding,
        ...nextBranding,
      },
    })
  }

  return (
    <div>
      <SectionLabel>{t('integrations.webhook')}</SectionLabel>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <span style={{ fontSize: 9, color: 'var(--text-secondary)', flex: 1 }}>{t('integrations.webhookDesc')}</span>
        <TogglePill
          checked={settings.integrations.webhookEnabled}
          onToggle={() => patchIntegrations({ webhookEnabled: !settings.integrations.webhookEnabled })}
        />
      </div>
      <input
        type="url"
        placeholder="https://hooks.example.com/blackhorn"
        value={settings.integrations.webhookUrl}
        onChange={e => patchIntegrations({ webhookUrl: e.currentTarget.value })}
        style={{
          width: '100%',
          padding: '7px 10px',
          borderRadius: 6,
          boxSizing: 'border-box',
          background: 'var(--app-bg-elevated, var(--bg-elevated))',
          border: '1px solid var(--border)',
          color: 'var(--text-secondary)',
          fontFamily: 'inherit',
          fontSize: 9,
          outline: 'none',
        }}
      />

      <SectionLabel>{t('integrations.httpProxy')}</SectionLabel>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <span style={{ fontSize: 9, color: 'var(--text-secondary)', flex: 1 }}>{t('integrations.proxyDesc')}</span>
        <TogglePill
          checked={settings.integrations.proxyEnabled}
          onToggle={() => patchIntegrations({ proxyEnabled: !settings.integrations.proxyEnabled })}
        />
      </div>
      <input
        type="text"
        placeholder="http://127.0.0.1:8080"
        value={settings.integrations.proxyUrl}
        onChange={e => patchIntegrations({ proxyUrl: e.currentTarget.value })}
        style={{
          width: '100%',
          padding: '7px 10px',
          borderRadius: 6,
          boxSizing: 'border-box',
          background: 'var(--app-bg-elevated, var(--bg-elevated))',
          border: '1px solid var(--border)',
          color: 'var(--text-secondary)',
          fontFamily: 'inherit',
          fontSize: 9,
          outline: 'none',
        }}
      />

      <SectionLabel>{t('integrations.notifications')}</SectionLabel>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ fontSize: 9, color: 'var(--text-secondary)', flex: 1 }}>{t('integrations.notificationsDesc')}</span>
        <TogglePill
          checked={settings.integrations.notificationsEnabled}
          onToggle={() => patchIntegrations({ notificationsEnabled: !settings.integrations.notificationsEnabled })}
        />
      </div>

      <SectionLabel>{t('branding.title')}</SectionLabel>
      <TextSettingInput
        label={t('branding.companyName')}
        value={settings.branding.companyName}
        onChange={(companyName) => patchBranding({ companyName })}
        placeholder={t('branding.companyPlaceholder')}
      />
      <TextSettingInput
        label={t('branding.analystName')}
        value={settings.branding.analystName}
        onChange={(analystName) => patchBranding({ analystName })}
        placeholder={t('branding.analystPlaceholder')}
      />
      <TextSettingInput
        label={t('branding.reportFooter')}
        value={settings.branding.reportFooter}
        onChange={(reportFooter) => patchBranding({ reportFooter })}
        placeholder={t('branding.footerPlaceholder')}
      />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 7, padding: '9px 0' }}>
        <span style={{ fontSize: 9, letterSpacing: '0.14em', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
          {t('branding.primaryColor')}
        </span>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input
            type="color"
            value={settings.branding.primaryColor}
            onChange={e => patchBranding({ primaryColor: e.currentTarget.value })}
            style={{ width: 32, height: 28, border: '1px solid var(--border)', borderRadius: 4, cursor: 'pointer', background: 'none' }}
          />
          <span style={{ fontSize: 9, color: 'var(--text-muted)', fontFamily: 'var(--app-mono-font-family)' }}>
            {settings.branding.primaryColor}
          </span>
        </div>
      </div>
    </div>
  )
}
