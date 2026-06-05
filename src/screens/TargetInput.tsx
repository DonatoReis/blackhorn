import React, { useState, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { DotCircle } from '../components/orbit/DotCircle'
import { useDocumentVisible } from '../hooks/useDocumentVisible'
import { useVisualEffectsEnabled } from '../hooks/useVisualEffectsEnabled'
import type { RecentScan } from '../store/recentScans'
import type { ScanProfile } from '../lib/tauri'
import blackhornLogo from '../assets/brand/deadbolt_white_ui.png'

interface TargetInputProps {
  onAnalyze: (target: string, profile: string, authorizationNote: string) => void | Promise<void>
  coreOnline: boolean
  recentScans?: RecentScan[]
  prefill?: { target: string; profile: ScanProfile; nonce: number } | null
  quickMode?: boolean
}

const PROFILE_IDS = ['passive', 'stealth', 'fast', 'safe_active', 'standard', 'deep', 'aggressive'] as const
const TARGET_TYPE_KEYS = ['DOMAIN', 'IP', 'CIDR', 'REPOSITORY'] as const

function BlackhornLogo() {
  const { t } = useTranslation('common')

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
      <img
        src={blackhornLogo}
        alt="BLACKHORN"
        draggable={false}
        style={{
          width: 76,
          height: 76,
          objectFit: 'contain',
          userSelect: 'none',
          filter: 'drop-shadow(0 0 18px rgba(46, 178, 255, 0.18))',
        }}
      />

      <div style={{ textAlign: 'center', lineHeight: 1 }}>
        <div style={{
          fontSize: 20, fontWeight: 600, letterSpacing: '0.24em',
          color: 'var(--text-primary)', textTransform: 'uppercase',
        }}>
          BLACKHORN
        </div>
        <div style={{
          fontSize: 9, fontWeight: 300, letterSpacing: '0.25em',
          color: 'var(--text-secondary)', marginTop: 4, textTransform: 'uppercase',
        }}>
          {t('core.securityOrchestrator')}
        </div>
      </div>
    </div>
  )
}

export function TargetInput({ onAnalyze, coreOnline, recentScans = [], prefill, quickMode = false }: TargetInputProps) {
  const { t } = useTranslation('scan')
  const { t: tCommon } = useTranslation('common')
  const documentVisible = useDocumentVisible()
  const visualEffectsEnabled = useVisualEffectsEnabled()
  const [target, setTarget] = useState('')
  const [profile, setProfile] = useState('standard')
  const [authNote, setAuthNote] = useState('')
  const [focused, setFocused] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [dots, setDots] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const canAnalyze = coreOnline && !!target.trim() && !scanning

  useEffect(() => {
    if (!prefill) return
    setTarget(prefill.target)
    setProfile(prefill.profile)
    inputRef.current?.focus()
  }, [prefill?.nonce])

  useEffect(() => {
    if (!quickMode) return
    const timer = window.setTimeout(() => inputRef.current?.focus(), 80)
    return () => window.clearTimeout(timer)
  }, [quickMode])

  // animação "ANALYZING..."
  useEffect(() => {
    if (!scanning || !visualEffectsEnabled || !documentVisible) return
    const id = setInterval(() => {
      setDots(d => d.length >= 3 ? '' : d + '.')
    }, 400)
    return () => clearInterval(id)
  }, [documentVisible, visualEffectsEnabled, scanning])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!canAnalyze) return
    setScanning(true)
    try {
      await onAnalyze(target.trim(), profile, authNote.trim())
    } finally {
      setScanning(false)
    }
  }

  if (quickMode) {
    return (
      <div
        className="app-screen-surface"
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          position: 'relative',
          overflow: 'hidden',
          padding: 4,
          background: 'transparent',
          backdropFilter: 'none',
        }}
      >
        <form
          onSubmit={handleSubmit}
          aria-busy={scanning}
          style={{
            width: '100%',
            height: '100%',
            display: 'grid',
            gridTemplateRows: 'minmax(50px, 1fr) 32px',
            gap: 6,
            padding: '12px 16px 10px',
            borderRadius: 36,
            border: focused
              ? '1px solid color-mix(in srgb, var(--text-primary) 32%, transparent)'
              : '1px solid color-mix(in srgb, var(--text-primary) 18%, transparent)',
            background: 'color-mix(in srgb, var(--app-bg-base, var(--bg-base)) 78%, transparent)',
            backdropFilter: 'blur(var(--app-glass-blur, 18px)) saturate(var(--app-glass-saturate, 1.08))',
            WebkitBackdropFilter: 'blur(var(--app-glass-blur, 18px)) saturate(var(--app-glass-saturate, 1.08))',
            boxShadow: focused
              ? '0 0 0 1px rgba(0,200,204,0.16), inset 0 1px 0 rgba(255,255,255,0.08)'
              : 'inset 0 1px 0 rgba(255,255,255,0.07)',
            transition: 'border-color 0.18s ease, box-shadow 0.18s ease',
          }}
        >
          <div style={{
            position: 'relative',
            minWidth: 0,
            display: 'flex',
            alignItems: 'center',
          }}>
            <div aria-hidden="true" style={{
              position: 'absolute',
              left: 0,
              top: '50%',
              width: 2,
              height: 31,
              transform: 'translateY(-50%)',
              borderRadius: 2,
              background: focused ? 'var(--accent-teal)' : 'rgba(124,92,255,0.86)',
              boxShadow: focused ? '0 0 14px rgba(0,200,204,0.35)' : '0 0 12px rgba(124,92,255,0.26)',
            }} />

            <input
              ref={inputRef}
              className="quick-target-input"
              type="text"
              aria-label={t('target.ariaLabel')}
              value={target}
              onChange={e => setTarget(e.target.value)}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              placeholder={t('target.placeholder')}
              autoFocus
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              style={{
                width: '100%',
                minWidth: 0,
                padding: '4px 72px 4px 17px',
                background: 'transparent',
                border: 'none',
                outline: 'none',
                fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", sans-serif',
                fontSize: 24,
                lineHeight: 1.18,
                fontWeight: 520,
                letterSpacing: 0,
                color: 'var(--text-primary)',
              }}
            />

            <button
              type="submit"
              disabled={!canAnalyze}
              aria-label={coreOnline ? t('target.analyzeButton') : t('target.coreOfflineButton')}
              title={coreOnline ? t('target.analyzeButton') : t('target.coreOfflineButton')}
              style={{
                position: 'absolute',
                right: 0,
                top: '50%',
                transform: 'translateY(-50%)',
                width: 52,
                height: 52,
                borderRadius: '50%',
                border: 'none',
                background: canAnalyze
                  ? 'color-mix(in srgb, var(--text-primary) 92%, transparent)'
                  : 'color-mix(in srgb, var(--text-primary) 11%, transparent)',
                color: canAnalyze
                  ? 'var(--app-bg-base, #0a0a0a)'
                  : 'color-mix(in srgb, var(--text-primary) 44%, transparent)',
                cursor: canAnalyze ? 'pointer' : 'not-allowed',
                fontSize: 31,
                fontWeight: 700,
                lineHeight: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: canAnalyze ? '0 8px 22px rgba(0,0,0,0.24)' : 'none',
                transition: 'background 0.16s ease, color 0.16s ease, transform 0.16s ease',
              }}
            >
              ↑
            </button>
          </div>

          <div
            className="quick-profile-row"
            style={{
              minWidth: 0,
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              overflowX: 'auto',
              scrollbarWidth: 'none',
            }}
          >
            <div
              aria-hidden="true"
              style={{
                width: 30,
                height: 30,
                flex: '0 0 auto',
                borderRadius: '50%',
                border: 'none',
                background: 'transparent',
                color: 'color-mix(in srgb, var(--text-primary) 76%, transparent)',
                fontSize: 27,
                lineHeight: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              +
            </div>

            {PROFILE_IDS.map(id => {
              const label = t(`profiles.${id}.label`)
              const desc = t(`profiles.${id}.desc`)
              const active = profile === id
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  title={`${label} · ${desc}`}
                  onClick={() => setProfile(id)}
                  style={{
                    flex: '0 0 auto',
                    minWidth: 0,
                    height: 28,
                    padding: '0 7px',
                    borderRadius: 999,
                    border: active
                      ? '1px solid color-mix(in srgb, var(--text-primary) 24%, transparent)'
                      : '1px solid transparent',
                    background: active ? 'color-mix(in srgb, var(--text-primary) 11%, transparent)' : 'transparent',
                    cursor: 'pointer',
                    fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", sans-serif',
                    fontSize: 11.5,
                    lineHeight: 1,
                    fontWeight: active ? 700 : 620,
                    letterSpacing: 0,
                    color: active ? 'var(--text-primary)' : 'color-mix(in srgb, var(--text-primary) 68%, transparent)',
                    transition: 'background 0.16s ease, border-color 0.16s ease, color 0.16s ease',
                  }}
                >
                  {label}
                </button>
              )
            })}

            <div style={{
              marginLeft: 'auto',
              flex: '0 0 auto',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              minWidth: 58,
              justifyContent: 'flex-end',
              color: coreOnline
                ? 'color-mix(in srgb, var(--text-primary) 74%, transparent)'
                : 'color-mix(in srgb, var(--accent-orange) 88%, transparent)',
              fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", sans-serif',
              fontSize: 10,
              fontWeight: 650,
              letterSpacing: 0,
            }}>
              <span style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: coreOnline ? 'var(--accent-teal)' : 'var(--accent-orange)',
                boxShadow: coreOnline ? '0 0 10px rgba(0,200,204,0.55)' : '0 0 10px rgba(230,92,0,0.5)',
              }} />
              {scanning ? t('target.analyzing') : coreOnline ? tCommon('core.onlineShort') : tCommon('core.offlineShort')}
            </div>
          </div>
        </form>
      </div>
    )
  }

  return (
    <div
      className={quickMode ? 'app-screen-surface' : 'dot-grid app-screen-surface'}
      style={{
        flex: 1, display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: quickMode ? 'stretch' : 'center',
        position: 'relative', overflow: 'hidden',
        background: quickMode ? 'transparent' : undefined,
        backdropFilter: quickMode ? 'none' : undefined,
      }}
    >
      {/* linha decorativa horizontal */}
      {!quickMode && (
        <>
          <div style={{
            position: 'absolute', top: '25%', left: 0, right: 0,
            height: 1, background: 'linear-gradient(90deg, transparent, var(--border), transparent)', opacity: 0.55,
          }} />
          <div style={{
            position: 'absolute', bottom: '25%', left: 0, right: 0,
            height: 1, background: 'linear-gradient(90deg, transparent, var(--border), transparent)', opacity: 0.55,
          }} />
        </>
      )}

      {/* scanning overlay */}
      {scanning && (
        <div role="status" aria-live="polite" style={{
          position: 'absolute', inset: 0, zIndex: 10,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'color-mix(in srgb, var(--app-bg-base, var(--bg-base)) 82%, transparent)',
          backdropFilter: 'blur(2px)',
        }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 24 }}>
            <DotCircle size={100} color="var(--accent-teal)" dotCount={32} />
            <div style={{
              fontSize: 11, letterSpacing: '0.3em', color: 'var(--accent-teal)',
              textTransform: 'uppercase',
            }}>
              ANALYZING{dots}
            </div>
          </div>
        </div>
      )}

      <div style={{
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        justifyContent: quickMode ? 'center' : undefined,
        gap: quickMode ? 10 : 36,
        width: '100%',
        height: quickMode ? '100%' : undefined,
        maxWidth: quickMode ? 'none' : 560,
        padding: quickMode ? '16px 18px 14px' : '0 24px',
        animation: 'fade-in-up 0.5s ease-out',
      }}>
        {!quickMode && <BlackhornLogo />}

        <form
          onSubmit={handleSubmit}
          aria-busy={scanning}
          style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: quickMode ? 10 : 16 }}
        >
          {/* input principal */}
          <div style={{
            position: 'relative',
            borderRadius: quickMode ? 26 : 100, overflow: 'hidden',
            border: `1px solid ${focused ? 'var(--border-active)' : 'var(--border)'}`,
            background: quickMode
              ? 'color-mix(in srgb, var(--app-bg-elevated, var(--bg-elevated)) 78%, transparent)'
              : 'var(--app-bg-elevated, var(--bg-elevated))',
            backdropFilter: quickMode ? 'blur(var(--app-glass-blur, 12px)) saturate(var(--app-glass-saturate, 1.15))' : undefined,
            transition: 'border-color 0.2s, box-shadow 0.2s',
            boxShadow: focused ? '0 0 0 1px rgba(0,200,204,0.15), inset 0 0 20px rgba(0,200,204,0.03)' : 'none',
          }}>
            {/* ícone crosshair */}
            <div style={{
              position: 'absolute', left: 18, top: '50%', transform: 'translateY(-50%)',
              color: focused ? 'var(--accent-teal)' : 'var(--text-muted)',
              transition: 'color 0.2s',
            }}>
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <circle cx="7" cy="7" r="5.5" stroke="currentColor" strokeWidth="1"/>
                <circle cx="7" cy="7" r="1.5" fill="currentColor"/>
                <line x1="7" y1="0" x2="7" y2="3" stroke="currentColor" strokeWidth="1"/>
                <line x1="7" y1="11" x2="7" y2="14" stroke="currentColor" strokeWidth="1"/>
                <line x1="0" y1="7" x2="3" y2="7" stroke="currentColor" strokeWidth="1"/>
                <line x1="11" y1="7" x2="14" y2="7" stroke="currentColor" strokeWidth="1"/>
              </svg>
            </div>

            <input
              ref={inputRef}
              type="text"
              aria-label={t('target.ariaLabel')}
              value={target}
              onChange={e => setTarget(e.target.value)}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              placeholder={t('target.placeholder')}
              autoFocus
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              style={{
                width: '100%', padding: quickMode ? '19px 70px 19px 48px' : '14px 20px 14px 44px',
                background: 'transparent', border: 'none', outline: 'none',
                fontFamily: 'inherit', fontSize: quickMode ? 18 : 13, fontWeight: 400,
                color: 'var(--text-primary)',
              }}
            />

            {quickMode && (
              <button
                type="submit"
                disabled={!canAnalyze}
                aria-label={coreOnline ? t('target.analyzeButton') : t('target.coreOfflineButton')}
                title={coreOnline ? t('target.analyzeButton') : t('target.coreOfflineButton')}
                style={{
                  position: 'absolute',
                  right: 10,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  width: 42,
                  height: 42,
                  borderRadius: '50%',
                  border: 'none',
                  background: canAnalyze ? 'var(--accent-orange)' : 'var(--app-bg-muted, var(--bg-muted))',
                  color: canAnalyze ? '#fff' : 'var(--text-muted)',
                  cursor: canAnalyze ? 'pointer' : 'not-allowed',
                  fontSize: 24,
                  lineHeight: 1,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                ↑
              </button>
            )}

            {target && !quickMode && (
              <button
                type="button"
                aria-label={t('target.clearLabel')}
                title={t('target.clearLabel')}
                onClick={() => setTarget('')}
                style={{
                  position: 'absolute', right: 14, top: '50%', transform: 'translateY(-50%)',
                  background: 'none', border: 'none', cursor: 'pointer',
                  color: 'var(--text-muted)', fontSize: 14, lineHeight: 1,
                  padding: 4,
                }}
              >✕</button>
            )}
          </div>

          {/* tipos aceitos */}
          {!quickMode && <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
            {TARGET_TYPE_KEYS.map(key => (
              <span key={key} style={{
                padding: '4px 12px', borderRadius: 100,
                background: 'var(--app-bg-muted, var(--bg-muted))',
                border: '1px solid var(--border)',
                fontSize: 9, letterSpacing: '0.15em',
                color: 'var(--text-secondary)',
                textTransform: 'uppercase',
              }}>
                {t(`targetTypes.${key}`)}
              </span>
            ))}
          </div>}

          {/* seleção de perfil */}
          <div style={{
            display: quickMode ? 'flex' : 'grid',
            gridTemplateColumns: quickMode ? undefined : 'repeat(auto-fit, minmax(92px, 1fr))',
            gap: 6,
            overflowX: quickMode ? 'auto' : undefined,
            paddingBottom: quickMode ? 2 : undefined,
          }}>
            {PROFILE_IDS.map(id => {
              const label = t(`profiles.${id}.label`)
              const desc = t(`profiles.${id}.desc`)
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={profile === id}
                  title={`${label} · ${desc}`}
                  onClick={() => setProfile(id)}
                  style={{
                    minWidth: quickMode ? 78 : undefined,
                    height: quickMode ? 30 : undefined,
                    padding: quickMode ? '0 10px' : '8px 6px', borderRadius: quickMode ? 100 : 6,
                    border: `1px solid ${profile === id ? 'var(--accent-orange)' : 'var(--border)'}`,
                    background: profile === id ? 'rgba(230,92,0,0.1)' : 'var(--app-bg-elevated, var(--bg-elevated))',
                    cursor: 'pointer', transition: 'all 0.15s',
                    display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3,
                  }}
                >
                  <span style={{
                    fontSize: 9, letterSpacing: '0.12em', fontWeight: 500,
                    color: profile === id ? 'var(--accent-orange)' : 'var(--text-secondary)',
                    textTransform: 'uppercase',
                  }}>{label}</span>
                  {!quickMode && <span style={{ fontSize: 8, color: 'var(--text-muted)' }}>{desc}</span>}
                </button>
              )
            })}
          </div>

          {/* nota de autorização */}
          {!quickMode && <input
            type="text"
            aria-label={t('target.authNoteLabel')}
            value={authNote}
            onChange={e => setAuthNote(e.target.value)}
            placeholder={t('target.authNotePlaceholder')}
            disabled={scanning}
            style={{
              width: '100%', padding: '10px 16px',
              background: 'var(--app-bg-elevated, var(--bg-elevated))',
              border: '1px solid var(--border)',
              borderRadius: 6, outline: 'none',
              fontFamily: 'inherit', fontSize: 11,
              color: 'var(--text-secondary)',
            }}
          />}

          {/* botão analyze */}
          {!quickMode && <button
            type="submit"
            disabled={!canAnalyze}
            className={canAnalyze ? 'analyze-btn' : ''}
            style={{
              padding: '13px 32px', borderRadius: 100,
              background: canAnalyze
                ? 'var(--accent-orange)'
                : 'var(--app-bg-muted, var(--bg-muted))',
              border: 'none', cursor: canAnalyze ? 'pointer' : 'not-allowed',
              fontFamily: 'inherit', fontSize: 11, fontWeight: 500,
              letterSpacing: '0.25em', textTransform: 'uppercase',
              color: canAnalyze ? '#fff' : 'var(--text-muted)',
              transition: 'background 0.2s, box-shadow 0.2s',
            }}
          >
            {scanning ? `${t('target.analyzing')}${dots}` : coreOnline ? t('target.analyzeButton') : t('target.coreOfflineButton')}
          </button>}
        </form>

        {!quickMode && recentScans.length > 0 && (
          <div style={{
            width: '100%',
            borderTop: '1px solid var(--border)',
            paddingTop: 16,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}>
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              fontSize: 8,
              letterSpacing: '0.18em',
              color: 'var(--text-muted)',
              textTransform: 'uppercase',
            }}>
              <span>{t('target.recentScans')}</span>
              <span>{recentScans.length} {t('target.targets')}</span>
            </div>
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
              gap: 8,
            }}>
              {recentScans.slice(0, 4).map(scan => (
                <button
                  key={scan.scanId}
                  type="button"
                  title={`${scan.target} · ${scan.status}`}
                  onClick={() => {
                    setTarget(scan.target)
                    setProfile(scan.profile)
                    inputRef.current?.focus()
                  }}
                  style={{
                    minWidth: 0,
                    minHeight: 58,
                    borderRadius: 8,
                    border: '1px solid var(--border)',
                    background: 'var(--app-bg-elevated, var(--bg-elevated))',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    padding: '10px 11px',
                    textAlign: 'left',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 5,
                  }}
                >
                  <span style={{
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    color: 'var(--text-primary)',
                    fontSize: 9.5,
                  }}>
                    {scan.target}
                  </span>
                  <span style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: 8,
                    color: 'var(--text-muted)',
                    fontSize: 7.5,
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                  }}>
                    <span>{scan.profile}</span>
                    <span>{scan.findingsCount} {t('target.findings')}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* rodapé */}
        {!quickMode && <div style={{
          fontSize: 9, color: 'var(--text-muted)', letterSpacing: '0.1em',
          textAlign: 'center',
        }}>
          {t('target.legalFooter', { version: __APP_VERSION__ })}
        </div>}
      </div>

      {/* status core — canto inferior direito */}
      <div style={{
        position: 'absolute', bottom: quickMode ? 8 : 20, right: quickMode ? 12 : 20,
        display: 'flex', alignItems: 'center', gap: 8,
        padding: quickMode ? '4px 9px' : '6px 14px', borderRadius: 100,
        border: `1px solid ${coreOnline ? 'rgba(0,200,204,0.3)' : 'rgba(230,92,0,0.3)'}`,
        background: coreOnline ? 'rgba(0,200,204,0.05)' : undefined,
        ...(coreOnline ? {} : {
          backgroundImage: 'repeating-linear-gradient(-45deg, transparent, transparent 6px, rgba(230,92,0,0.1) 6px, rgba(230,92,0,0.1) 12px)',
        }),
      }}>
        <div style={{
          width: 6, height: 6, borderRadius: '50%',
          background: coreOnline ? 'var(--accent-teal)' : 'var(--accent-orange)',
          boxShadow: coreOnline ? '0 0 6px var(--accent-teal)' : '0 0 6px var(--accent-orange)',
          flexShrink: 0,
          animation: coreOnline ? 'pulse-dot 2s ease-in-out infinite' : 'pulse-orange 1.5s ease-in-out infinite',
        }} />
        <span style={{
          fontSize: quickMode ? 7 : 9, letterSpacing: '0.15em',
          color: coreOnline ? 'var(--accent-teal)' : 'var(--accent-orange)',
          textTransform: 'uppercase', fontWeight: 500,
        }}>
          {tCommon(coreOnline ? 'core.online' : 'core.offline')}
        </span>
      </div>
    </div>
  )
}
