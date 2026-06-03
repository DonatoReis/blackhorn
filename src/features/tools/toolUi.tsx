import type { ToolInfo } from '@/lib/tauri'
import { useTranslation } from 'react-i18next'

export const STATUS_CONFIG = {
  installed: { color: 'var(--accent-teal)',   label: 'INSTALLED', labelKey: 'installed', dot: 'var(--accent-teal)' },
  missing:   { color: 'var(--critical)',       label: 'MISSING',   labelKey: 'missing',   dot: 'var(--critical)' },
  outdated:  { color: 'var(--medium)',         label: 'OUTDATED',  labelKey: 'outdated',  dot: 'var(--medium)' },
  checking:  { color: 'var(--text-secondary)', label: 'CHECKING',  labelKey: 'checking',  dot: 'var(--text-secondary)' },
}

export const TOOL_GROUPS: Record<string, string> = {
  whois: 'passiveRecon',
  dig: 'passiveRecon',
  openssl: 'passiveRecon',
  python3: 'runtime',
  simplerecon: 'subdomainDiscovery',
  subfinder: 'subdomainDiscovery',
  waybackurls: 'urlDiscovery',
  paramspider: 'urlDiscovery',
  dnsx: 'dnsNetwork',
  naabu: 'dnsNetwork',
  httpx: 'webProbing',
  whatweb: 'webProbing',
  uro: 'urlProcessing',
  unfurl: 'urlProcessing',
  nuclei: 'vulnScanning',
  katana: 'vulnScanning',
  testssl: 'vulnScanning',
  'testssl.sh': 'vulnScanning',
  corsy: 'vulnScanning',
  arjun: 'vulnScanning',
  kxss: 'xss',
  dalfox: 'xss',
  wpscan: 'cms',
  trufflehog: 'secrets',
  gitleaks: 'secrets',
}

export function ProgressBar({ value }: { value: number }) {
  return (
    <div style={{ width: 100, height: 3, background: 'var(--app-bg-muted, var(--bg-muted))', borderRadius: 2, overflow: 'hidden', flexShrink: 0 }}>
      <div style={{
        height: '100%',
        width: `${Math.min(100, value)}%`,
        background: 'var(--accent-orange)',
        boxShadow: '0 0 6px var(--accent-orange)',
        borderRadius: 2,
        transition: 'width 0.25s ease-out',
      }} />
    </div>
  )
}

export function InstallButton({ tool, progress, onInstall, disabled = false }: {
  tool: ToolInfo
  progress?: number
  onInstall: () => void
  disabled?: boolean
}) {
  const { t } = useTranslation('common')
  if (tool.status === 'installed') return null
  const isInstalling = progress !== undefined
  const isUpdate = tool.status === 'outdated'
  const color = isUpdate ? 'var(--medium)' : 'var(--accent-orange)'
  const bg = isUpdate ? 'rgba(245,166,35,0.1)' : 'rgba(230,92,0,0.15)'
  const border = isUpdate ? 'rgba(245,166,35,0.35)' : 'rgba(230,92,0,0.4)'

  if (isInstalling) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
        <ProgressBar value={progress} />
        <span style={{
          fontSize: 8,
          letterSpacing: '0.12em',
          color: 'var(--accent-orange)',
          textTransform: 'uppercase',
          width: 30,
          textAlign: 'right',
          animation: 'pulse-orange 1.5s ease-in-out infinite',
        }}>
          {progress < 100 ? `${Math.round(progress)}%` : t('tools.installDone')}
        </span>
      </div>
    )
  }

  return (
    <button
      type="button"
      onClick={onInstall}
      disabled={disabled}
      className="tool-install-btn"
      style={{
        padding: '5px 14px',
        borderRadius: 100,
        background: bg,
        border: `1px solid ${border}`,
        cursor: disabled ? 'default' : 'pointer',
        fontFamily: 'inherit',
        fontSize: 8,
        letterSpacing: '0.12em',
        color: disabled ? 'var(--text-muted)' : color,
        opacity: disabled ? 0.58 : 1,
        textTransform: 'uppercase',
        flexShrink: 0,
        transition: 'background 0.15s',
      }}
    >
      {isUpdate ? t('tools.update') : t('tools.install')}
    </button>
  )
}
