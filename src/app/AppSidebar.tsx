import React from 'react'
import { useTranslation } from 'react-i18next'
import type { Screen } from './navigation'
import blackhornLogo from '../assets/brand/deadbolt_white_ui.png'

function IconTarget() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
      <circle cx="9" cy="9" r="7.5" stroke="currentColor" strokeWidth="1"/>
      <circle cx="9" cy="9" r="4"   stroke="currentColor" strokeWidth="1"/>
      <circle cx="9" cy="9" r="1.5" fill="currentColor"/>
      <line x1="9" y1="1" x2="9" y2="4" stroke="currentColor" strokeWidth="1"/>
      <line x1="9" y1="14" x2="9" y2="17" stroke="currentColor" strokeWidth="1"/>
      <line x1="1" y1="9" x2="4" y2="9" stroke="currentColor" strokeWidth="1"/>
      <line x1="14" y1="9" x2="17" y2="9" stroke="currentColor" strokeWidth="1"/>
    </svg>
  )
}

function IconScan() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
      <path d="M3 9h12" stroke="currentColor" strokeWidth="1" strokeDasharray="2,1.5"/>
      <circle cx="9" cy="9" r="7" stroke="currentColor" strokeWidth="1"/>
      <path d="M9 3 A6 6 0 0 1 15 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
    </svg>
  )
}

function IconFindings() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
      <path d="M9 2L16 14H2L9 2Z" stroke="currentColor" strokeWidth="1" strokeLinejoin="round"/>
      <line x1="9" y1="7" x2="9" y2="10.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/>
      <circle cx="9" cy="12.5" r="0.8" fill="currentColor"/>
    </svg>
  )
}

function IconReport() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
      <rect x="3" y="2" width="12" height="14" rx="1.5" stroke="currentColor" strokeWidth="1"/>
      <line x1="6" y1="6" x2="12" y2="6"  stroke="currentColor" strokeWidth="1" strokeLinecap="round"/>
      <line x1="6" y1="9" x2="12" y2="9"  stroke="currentColor" strokeWidth="1" strokeLinecap="round"/>
      <line x1="6" y1="12" x2="9" y2="12" stroke="currentColor" strokeWidth="1" strokeLinecap="round"/>
    </svg>
  )
}

function IconTools() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
      <path d="M12.5 2a3 3 0 0 1 0 5.5L5 15a1.5 1.5 0 0 1-2-2L10.5 5.5A3 3 0 0 1 12.5 2Z"
        stroke="currentColor" strokeWidth="1" strokeLinejoin="round"/>
      <circle cx="13" cy="3.5" r="0.8" fill="currentColor"/>
    </svg>
  )
}

function IconDNS() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
      <circle cx="9" cy="9" r="6.5" stroke="currentColor" strokeWidth="1"/>
      <path d="M3.5 7h13M3.5 11h13" stroke="currentColor" strokeWidth="1" strokeLinecap="round" opacity={0.55}/>
      <path d="M9 2.5c1.5 1.5 2.2 3.7 2.2 6.5S10.5 14 9 15.5C7.5 14 6.8 11.8 6.8 9S7.5 4 9 2.5Z"
        stroke="currentColor" strokeWidth="1"/>
      <circle cx="9" cy="9" r="1.2" fill="currentColor"/>
    </svg>
  )
}

function IconRecent() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
      <path d="M4 3.5h8.5A2.5 2.5 0 0 1 15 6v7a2 2 0 0 1-2 2H5.5A2.5 2.5 0 0 1 3 12.5V5"
        stroke="currentColor" strokeWidth="1" strokeLinejoin="round"/>
      <path d="M3 5.5h9.5A2.5 2.5 0 0 1 15 8" stroke="currentColor" strokeWidth="1" opacity={0.45}/>
      <path d="M8 8h4M8 11h3" stroke="currentColor" strokeWidth="1" strokeLinecap="round"/>
      <circle cx="5.6" cy="8" r="0.7" fill="currentColor"/>
      <circle cx="5.6" cy="11" r="0.7" fill="currentColor"/>
    </svg>
  )
}

function IconSettings() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
      <circle cx="9" cy="9" r="2.4" stroke="currentColor" strokeWidth="1.2"/>
      <path
        d="M9 1.8v2M9 14.2v2M14.1 3.9l-1.4 1.4M5.3 12.7l-1.4 1.4M16.2 9h-2M4 9H1.8M14.1 14.1l-1.4-1.4M5.3 5.3L3.9 3.9"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <circle cx="9" cy="9" r="6.2" stroke="currentColor" strokeWidth="0.8" opacity={0.45}/>
    </svg>
  )
}

const NAV_SCREENS: Array<{ screen: Screen; Icon: React.FC; tooltipKey: string }> = [
  { screen: 'target',   Icon: IconTarget,   tooltipKey: 'target' },
  { screen: 'progress', Icon: IconScan,     tooltipKey: 'progress' },
  { screen: 'findings', Icon: IconFindings, tooltipKey: 'findings' },
  { screen: 'report',   Icon: IconReport,   tooltipKey: 'report' },
  { screen: 'tools',    Icon: IconTools,    tooltipKey: 'tools' },
  { screen: 'dns',      Icon: IconDNS,      tooltipKey: 'dns' },
  { screen: 'recent',   Icon: IconRecent,   tooltipKey: 'recent' },
]

interface AppSidebarProps {
  current: Screen
  onNav: (s: Screen) => void
  onSettings: () => void
  settingsOpen: boolean
  hasActiveScan: boolean
  coreOnline: boolean
}

export function AppSidebar({ current, onNav, onSettings, settingsOpen, hasActiveScan, coreOnline }: AppSidebarProps) {
  const { t } = useTranslation('common')
  return (
    <nav
      className="glass-surface floating-nav-rail"
      aria-label={t('nav.main')}
      style={{
        position: 'fixed',
        left: 16,
        top: 16,
        bottom: 16,
        width: 56,
        zIndex: 30,
        background: 'var(--app-bg-surface, var(--bg-surface))',
        border: '1px solid var(--border)',
        borderRadius: 14,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 4,
        padding: '10px 6px',
        boxShadow: '0 18px 42px rgba(0,0,0,0.36)',
      }}
    >
      <button
        type="button"
        aria-label={t('nav.target')}
        title={t('nav_tooltip.target')}
        onClick={() => onNav('target')}
        style={{
          width: 42,
          height: 42,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: 8,
          border: '1px solid transparent',
          borderRadius: 12,
          background: 'transparent',
          cursor: 'pointer',
          boxShadow: 'none',
        }}
      >
        <img
          src={blackhornLogo}
          alt=""
          aria-hidden="true"
          draggable={false}
          style={{
            width: 26,
            height: 26,
            objectFit: 'contain',
            filter: current === 'target'
              ? 'drop-shadow(0 0 9px rgba(230,92,0,0.28))'
              : 'drop-shadow(0 0 6px rgba(255,255,255,0.12))',
            opacity: current === 'target' ? 1 : 0.78,
            userSelect: 'none',
          }}
        />
      </button>

      <div style={{ width: 24, height: 1, background: 'var(--border)', marginBottom: 6, flexShrink: 0 }} />

      {hasActiveScan && (
        <button
          type="button"
          aria-label={t('nav_tooltip.activeScan')}
          title={t('nav_tooltip.activeScan')}
          onClick={() => onNav('progress')}
          style={{
            width: 40,
            height: 28,
            borderRadius: 9,
            border: '1px solid rgba(0,200,204,0.32)',
            background: current === 'progress' || current === 'plan' ? 'rgba(0,200,204,0.12)' : 'transparent',
            color: 'var(--accent-teal)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: 5,
            flexShrink: 0,
          }}
        >
          <span style={{
            width: 7,
            height: 7,
            borderRadius: '50%',
            background: 'var(--accent-teal)',
            boxShadow: '0 0 8px var(--accent-teal)',
            animation: 'pulse-dot 1.6s ease-in-out infinite',
          }} />
        </button>
      )}

      {NAV_SCREENS.map(({ screen, Icon, tooltipKey }) => {
        const isActive = current === screen || (screen === 'progress' && current === 'plan')
        const isDisabled = !hasActiveScan && (screen === 'progress' || screen === 'findings' || screen === 'report')
        const tooltip = t(`nav_tooltip.${tooltipKey}`)

        return (
          <button
            key={screen}
            disabled={isDisabled}
            aria-label={tooltip}
            aria-disabled={isDisabled}
            aria-current={isActive ? 'page' : undefined}
            onClick={() => !isDisabled && onNav(screen)}
            title={tooltip}
            className={!isActive && !isDisabled ? 'sidebar-btn' : ''}
            style={{
              width: 40, height: 40, borderRadius: 10,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: isActive ? 'rgba(230,92,0,0.12)' : 'transparent',
              border: `1px solid ${isActive ? 'rgba(230,92,0,0.38)' : 'transparent'}`,
              cursor: isDisabled ? 'not-allowed' : 'pointer',
              color: isActive ? 'var(--accent-orange)'
                : isDisabled ? 'var(--text-muted)'
                : 'var(--text-secondary)',
              transition: 'background 0.15s, border-color 0.15s, color 0.15s, transform 0.15s',
              flexShrink: 0,
              boxShadow: isActive ? '0 0 18px rgba(230,92,0,0.12)' : 'none',
            }}
          >
            <Icon />
          </button>
        )
      })}

      <div style={{ flex: 1 }} />

      <button
        type="button"
        aria-label={t('nav_tooltip.settings')}
        aria-pressed={settingsOpen}
        onClick={onSettings}
        title={t('nav_tooltip.settings')}
        className={!settingsOpen ? 'sidebar-btn' : ''}
        style={{
          width: 40, height: 40, borderRadius: 10,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: settingsOpen ? 'rgba(0,200,204,0.12)' : 'transparent',
          border: `1px solid ${settingsOpen ? 'rgba(0,200,204,0.35)' : 'transparent'}`,
          cursor: 'pointer',
          color: settingsOpen ? 'var(--accent-teal)' : 'var(--text-secondary)',
          transition: 'background 0.15s, border-color 0.15s, color 0.15s, transform 0.15s',
          marginBottom: 6,
          flexShrink: 0,
          boxShadow: settingsOpen ? '0 0 18px rgba(0,200,204,0.12)' : 'none',
        }}
      >
        <IconSettings />
      </button>

      <div style={{
        width: 7, height: 7, borderRadius: '50%',
        background: coreOnline ? 'var(--accent-teal)' : 'var(--critical)',
        boxShadow: `0 0 6px ${coreOnline ? 'var(--accent-teal)' : 'var(--critical)'}`,
        animation: coreOnline ? 'pulse-dot 2s ease-in-out infinite' : 'pulse-orange 1.5s ease-in-out infinite',
        marginBottom: 8,
        flexShrink: 0,
      }} title={t(coreOnline ? 'core.online' : 'core.offline')} />
    </nav>
  )
}
