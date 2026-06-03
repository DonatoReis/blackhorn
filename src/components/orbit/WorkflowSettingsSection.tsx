import { useTranslation } from 'react-i18next'
import type { AppSettings } from '@/store/settings'
import { NumberSlider, SectionLabel, TextSettingInput } from './SettingsControls'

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

interface WorkflowSettingsSectionProps {
  settings: AppSettings
  onChange: (settings: AppSettings) => void
  onPatchPath: (key: keyof AppSettings['paths'], value: string) => void
  onPatchCustomProfile: (index: number, nextProfile: Partial<AppSettings['scan']['customProfiles'][number]>) => void
  onToggleDefaultDisabledModule: (moduleId: string) => void
}

export function WorkflowSettingsSection({
  settings,
  onChange: update,
  onPatchPath: patchPath,
  onPatchCustomProfile: patchCustomProfile,
  onToggleDefaultDisabledModule: toggleDefaultDisabledModule,
}: WorkflowSettingsSectionProps) {
  const { t } = useTranslation('settings')

  return (
            <div>
              <SectionLabel>{t('workflow.directories')}</SectionLabel>
              <TextSettingInput
                label={t('workflow.toolsDir')}
                value={settings.paths.toolsDir}
                onChange={(value) => patchPath('toolsDir', value)}
              />
              <TextSettingInput
                label={t('workflow.evidenceDir')}
                value={settings.paths.evidenceDir}
                onChange={(value) => patchPath('evidenceDir', value)}
              />
              <TextSettingInput
                label={t('workflow.reportsDir')}
                value={settings.paths.reportsDir}
                onChange={(value) => patchPath('reportsDir', value)}
              />

              <SectionLabel>{t('workflow.rateLimit')}</SectionLabel>
              <NumberSlider
                label={t('workflow.globalRequestsSec')}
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

              <SectionLabel>{t('workflow.customProfiles')}</SectionLabel>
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
                      title={t('workflow.enableProfile')}
                      checked={profile.enabled}
                      onChange={(e) => patchCustomProfile(index, { enabled: e.currentTarget.checked })}
                      style={{ width: 18, height: 18, accentColor: 'var(--accent-teal)' }}
                    />
                  </div>
                ))}
              </div>
              <SectionLabel>{t('workflow.disabledByDefault')}</SectionLabel>
              <div style={{ fontSize: 9, color: 'var(--text-muted)', marginBottom: 8 }}>
                {t('workflow.disabledByDefaultDesc')}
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
                      }}>{checked ? t('workflow.disabled') : moduleId}</span>
                    </button>
                  )
                })}
              </div>
              <SectionLabel>{t('workflow.moduleTimeouts')}</SectionLabel>
              <div style={{ fontSize: 9, color: 'var(--text-muted)', marginBottom: 8 }}>
                {t('workflow.moduleTimeoutsDesc')}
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
                  <span style={{ fontSize: 8, color: 'var(--text-muted)', width: 16 }}>{t('workflow.secondsShort')}</span>
                </div>
              ))}
            </div>

  )
}
