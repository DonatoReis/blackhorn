import React, { useEffect, useRef, useState } from 'react'

export interface ModuleConfig {
  timeoutSec: number | null
  disabled: boolean
}

interface Module {
  id: string
  name: string
  category: string
  intensity: string
  produces: string[]
  preconditions: string[]
}

interface Props {
  module: Module | null
  config: ModuleConfig
  onUpdate: (config: Partial<ModuleConfig>) => void
  onClose: () => void
}

const INTENSITY_DESC: Record<string, string> = {
  PASSIVE:    'Consulta apenas fontes externas. Sem contato direto com o alvo.',
  SAFE:       'Sondas HTTP seguras. Não modifica estado nem envia payloads destrutivos.',
  STANDARD:   'Técnicas ativas padrão de pentest. Pode gerar ruído em logs.',
  AGGRESSIVE: 'Alta intensidade. Pode travar sistemas frágeis. Requer aprovação explícita.',
}

const DEFAULT_TIMEOUTS: Record<string, number> = {
  'web.nuclei':        1200,
  'web.katana':        600,
  'web.dalfox':        600,
  'web.wpscan':        480,
  'recon.simplerecon': 480,
  'scan.naabu':        480,
  'web.arjun':         480,
  'web.corsy':         300,
  'web.testssl':       300,
  'web.paramspider':   180,
  'web.waybackurls':   180,
  'recon.dnsx':        180,
  'web.httpx':         240,
}

function getDefaultTimeout(moduleId: string): number {
  return DEFAULT_TIMEOUTS[moduleId] ?? 180
}

export function ModuleConfigPanel({ module: mod, config, onUpdate, onClose }: Props) {
  const panelRef = useRef<HTMLDivElement>(null)
  const revealFrameRef = useRef<number | null>(null)
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [timeoutInput, setTimeoutInput] = useState('')
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (revealFrameRef.current != null) {
      cancelAnimationFrame(revealFrameRef.current)
      revealFrameRef.current = null
    }
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    if (mod) {
      setTimeoutInput(config.timeoutSec != null ? String(config.timeoutSec) : '')
      revealFrameRef.current = requestAnimationFrame(() => {
        revealFrameRef.current = null
        setVisible(true)
      })
    } else {
      setVisible(false)
    }
    return () => {
      if (revealFrameRef.current != null) {
        cancelAnimationFrame(revealFrameRef.current)
        revealFrameRef.current = null
      }
    }
  }, [mod?.id])

  useEffect(() => {
    if (!mod) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') handleClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mod])

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current)
        closeTimerRef.current = null
      }
    }
  }, [])

  function handleClose() {
    setVisible(false)
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current)
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null
      onClose()
    }, 220)
  }

  function commitTimeout() {
    const val = parseInt(timeoutInput, 10)
    if (timeoutInput === '') {
      onUpdate({ timeoutSec: null })
    } else if (Number.isFinite(val) && val > 0) {
      onUpdate({ timeoutSec: Math.min(val, 7200) })
    }
  }

  if (!mod) return null

  const defaultTimeout = getDefaultTimeout(mod.id)
  const effectiveTimeout = config.timeoutSec ?? defaultTimeout
  const intensityDesc = INTENSITY_DESC[mod.intensity] ?? ''

  return (
    <>
      {/* overlay */}
      <div
        onClick={handleClose}
        style={{
          position: 'fixed', inset: 0, zIndex: 49,
          background: 'rgba(0,0,0,0.35)',
          opacity: visible ? 1 : 0,
          transition: 'opacity 0.2s ease',
          backdropFilter: visible ? 'blur(2px)' : 'none',
        }}
      />

      {/* panel */}
      <div
        ref={panelRef}
        style={{
          position: 'fixed', top: 0, right: 0, bottom: 0,
          width: 340, zIndex: 50,
          background: 'var(--app-bg-surface, var(--bg-surface))',
          borderLeft: '1px solid var(--border)',
          display: 'flex', flexDirection: 'column',
          transform: visible ? 'translateX(0)' : 'translateX(100%)',
          transition: 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)',
          willChange: 'transform',
        }}
      >
        {/* header */}
        <div style={{
          padding: '14px 16px 12px',
          borderBottom: '1px solid var(--border)',
          display: 'flex', alignItems: 'flex-start', gap: 10,
        }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <span style={{
                fontSize: 7, letterSpacing: '0.2em', textTransform: 'uppercase',
                color: config.disabled ? 'var(--text-muted)' : 'var(--accent-teal)',
                padding: '2px 7px', borderRadius: 100,
                border: `1px solid ${config.disabled ? 'var(--border)' : 'rgba(0,200,204,0.3)'}`,
                background: config.disabled ? 'transparent' : 'rgba(0,200,204,0.07)',
              }}>
                {config.disabled ? 'DISABLED' : mod.intensity}
              </span>
            </div>
            <div style={{
              fontSize: 13, fontWeight: 500, color: 'var(--text-primary)',
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}>{mod.name}</div>
            <div style={{ fontSize: 8, color: 'var(--text-muted)', marginTop: 1, letterSpacing: '0.1em' }}>
              {mod.id}
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            style={{
              width: 24, height: 24, borderRadius: 4,
              border: '1px solid var(--border)',
              background: 'transparent', cursor: 'pointer',
              color: 'var(--text-muted)', fontSize: 14,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              flexShrink: 0,
            }}
          >×</button>
        </div>

        {/* body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 16 }}>

          {/* intensity info */}
          <div style={{
            padding: '10px 12px', borderRadius: 6,
            background: 'rgba(0,200,204,0.03)',
            border: '1px solid rgba(0,200,204,0.12)',
          }}>
            <div style={{ fontSize: 7, letterSpacing: '0.18em', color: 'var(--accent-teal)', textTransform: 'uppercase', marginBottom: 5 }}>
              INTENSITY · {mod.intensity}
            </div>
            <div style={{ fontSize: 9, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              {intensityDesc}
            </div>
          </div>

          {/* enable / disable */}
          <div>
            <div style={{ fontSize: 7, letterSpacing: '0.18em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 8 }}>
              MODULE STATE
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              {([
                { label: 'ENABLED',  value: false },
                { label: 'DISABLED', value: true  },
              ] as const).map(opt => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => onUpdate({ disabled: opt.value })}
                  style={{
                    flex: 1, padding: '8px 4px', borderRadius: 6, cursor: 'pointer',
                    fontFamily: 'inherit', fontSize: 8, letterSpacing: '0.14em',
                    textTransform: 'uppercase',
                    background: config.disabled === opt.value
                      ? (opt.value ? 'rgba(139,152,168,0.15)' : 'rgba(0,200,204,0.1)')
                      : 'transparent',
                    border: config.disabled === opt.value
                      ? (opt.value ? '1px solid rgba(139,152,168,0.4)' : '1px solid rgba(0,200,204,0.4)')
                      : '1px solid var(--border)',
                    color: config.disabled === opt.value
                      ? (opt.value ? 'var(--text-secondary)' : 'var(--accent-teal)')
                      : 'var(--text-muted)',
                    transition: 'all 0.13s',
                  }}
                >{opt.label}</button>
              ))}
            </div>
          </div>

          {/* timeout */}
          <div>
            <div style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              marginBottom: 8,
            }}>
              <span style={{ fontSize: 7, letterSpacing: '0.18em', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                TIMEOUT
              </span>
              <span style={{ fontSize: 8, color: 'var(--text-secondary)' }}>
                ~{Math.round(effectiveTimeout / 60)}m · default {Math.round(defaultTimeout / 60)}m
              </span>
            </div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input
                type="number"
                min={10}
                max={7200}
                placeholder={String(defaultTimeout)}
                value={timeoutInput}
                onChange={e => setTimeoutInput(e.target.value)}
                onBlur={commitTimeout}
                onKeyDown={e => e.key === 'Enter' && commitTimeout()}
                style={{
                  flex: 1, padding: '7px 10px', borderRadius: 6,
                  background: 'var(--app-bg-base, var(--bg-base))',
                  border: '1px solid var(--border)',
                  color: 'var(--text-primary)',
                  fontFamily: 'inherit', fontSize: 11,
                  outline: 'none',
                }}
              />
              <span style={{ fontSize: 9, color: 'var(--text-muted)', flexShrink: 0 }}>sec</span>
              {config.timeoutSec != null && (
                <button
                  type="button"
                  title="Reset para o padrão"
                  onClick={() => { setTimeoutInput(''); onUpdate({ timeoutSec: null }) }}
                  style={{
                    padding: '6px 8px', borderRadius: 6, cursor: 'pointer',
                    background: 'transparent', border: '1px solid var(--border)',
                    color: 'var(--text-muted)', fontSize: 9, fontFamily: 'inherit',
                  }}
                >↺</button>
              )}
            </div>
            {/* presets */}
            <div style={{ display: 'flex', gap: 5, marginTop: 7, flexWrap: 'wrap' }}>
              {[60, 120, 300, 600, 1200].map(sec => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => { setTimeoutInput(String(sec)); onUpdate({ timeoutSec: sec }) }}
                  style={{
                    padding: '3px 8px', borderRadius: 100, cursor: 'pointer',
                    background: config.timeoutSec === sec ? 'rgba(230,92,0,0.12)' : 'transparent',
                    border: `1px solid ${config.timeoutSec === sec ? 'rgba(230,92,0,0.4)' : 'var(--border)'}`,
                    color: config.timeoutSec === sec ? 'var(--accent-orange)' : 'var(--text-muted)',
                    fontFamily: 'inherit', fontSize: 7, letterSpacing: '0.1em',
                    transition: 'all 0.12s',
                  }}
                >{sec < 60 ? `${sec}s` : `${sec / 60}m`}</button>
              ))}
            </div>
          </div>

          {/* produces / preconditions */}
          {(mod.produces.length > 0 || mod.preconditions.length > 0) && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {mod.produces.length > 0 && (
                <div>
                  <div style={{ fontSize: 7, letterSpacing: '0.18em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 5 }}>
                    PRODUCES
                  </div>
                  <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                    {mod.produces.map(p => (
                      <span key={p} style={{
                        padding: '3px 7px', borderRadius: 100,
                        background: 'rgba(0,200,204,0.06)',
                        border: '1px solid rgba(0,200,204,0.2)',
                        fontSize: 7, color: 'var(--accent-teal)', letterSpacing: '0.08em',
                      }}>{p}</span>
                    ))}
                  </div>
                </div>
              )}
              {mod.preconditions.length > 0 && (
                <div>
                  <div style={{ fontSize: 7, letterSpacing: '0.18em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 5 }}>
                    REQUIRES
                  </div>
                  <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                    {mod.preconditions.map(p => (
                      <span key={p} style={{
                        padding: '3px 7px', borderRadius: 100,
                        background: 'var(--app-bg-base, var(--bg-base))',
                        border: '1px solid var(--border)',
                        fontSize: 7, color: 'var(--text-secondary)', letterSpacing: '0.08em',
                      }}>{p}</span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* category */}
          <div style={{
            padding: '8px 10px', borderRadius: 6,
            background: 'var(--app-bg-base, var(--bg-base))', border: '1px solid var(--border)',
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          }}>
            <span style={{ fontSize: 7, letterSpacing: '0.14em', color: 'var(--text-muted)', textTransform: 'uppercase' }}>CATEGORY</span>
            <span style={{ fontSize: 8, color: 'var(--text-secondary)', letterSpacing: '0.08em' }}>{mod.category}</span>
          </div>
        </div>

        {/* footer */}
        <div style={{
          padding: '12px 16px',
          borderTop: '1px solid var(--border)',
          background: 'var(--app-bg-surface, var(--bg-surface))',
        }}>
          <button
            type="button"
            onClick={handleClose}
            style={{
              width: '100%', padding: '8px', borderRadius: 6,
              background: 'transparent',
              border: '1px solid var(--border-active)',
              cursor: 'pointer', fontFamily: 'inherit',
              fontSize: 8, letterSpacing: '0.18em',
              color: 'var(--text-secondary)', textTransform: 'uppercase',
              transition: 'all 0.13s',
            }}
          >DONE</button>
        </div>
      </div>
    </>
  )
}
