import { useTranslation } from 'react-i18next'
import { SectionLabel } from './SettingsControls'
import { CoreHealthViewer, CrashLogViewer } from './SettingsDiagnostics'

interface DiagnosticsSettingsSectionProps {
  diagnosticsStatus: string
  updateStatus: string
  onCopyDiagnostics: () => void | Promise<void>
  onCheckUpdate: () => void | Promise<void>
  onInstallUpdate: () => void | Promise<void>
}

export function DiagnosticsSettingsSection({
  diagnosticsStatus,
  updateStatus,
  onCopyDiagnostics: handleCopyDiagnostics,
  onCheckUpdate: handleCheckUpdate,
  onInstallUpdate: handleInstallUpdate,
}: DiagnosticsSettingsSectionProps) {
  const { t } = useTranslation('settings')

  return (
            <div>
              <SectionLabel>{t('diagnostics.coreHealth')}</SectionLabel>
              <CoreHealthViewer />

              <SectionLabel>{t('diagnostics.crashDiagnostics')}</SectionLabel>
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
                  {t('diagnostics.crashDiagnosticsDesc')}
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
                  {t('diagnostics.copyDiagnosticsJson')}
                </button>
                <div style={{ color: diagnosticsStatus === t('diagnostics.copied') ? 'var(--accent-teal)' : 'var(--text-muted)', fontSize: 8, letterSpacing: '0.12em' }}>
                  {diagnosticsStatus}
                </div>
              </div>

              <SectionLabel>{t('diagnostics.coreCrashLog')}</SectionLabel>
              <CrashLogViewer />

              <SectionLabel>{t('diagnostics.updates')}</SectionLabel>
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
                  {t('diagnostics.updatesDesc')}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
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
                    {t('diagnostics.checkUpdates')}
                  </button>
                  {handleInstallUpdate && updateStatus.includes('available') && (
                    <button
                      type="button"
                      onClick={handleInstallUpdate}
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
                      {t('diagnostics.installUpdate')}
                    </button>
                  )}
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

              <SectionLabel>{t('diagnostics.changelog')}</SectionLabel>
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
                  ['2026.06.01', t('diagnostics.changelogItems.20260601')],
                  ['2026.05.31', t('diagnostics.changelogItems.20260531')],
                  ['2026.05.30', t('diagnostics.changelogItems.20260530')],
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

  )
}
