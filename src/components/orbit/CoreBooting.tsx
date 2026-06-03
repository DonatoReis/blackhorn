import React, { useEffect, useState } from 'react'
import { useDocumentVisible } from '../../hooks/useDocumentVisible'
import { useVisualEffectsEnabled } from '../../hooks/useVisualEffectsEnabled'
import blackhornLogo from '../../assets/brand/deadbolt_white_ui.png'

interface BootingProps {
  visible: boolean
}

const BOOT_LINES = [
  'SYNCING ORBIT CORE',
  'LOADING TOOL REGISTRY',
  'VERIFYING AUTHORIZATION',
  'SECURE CHANNEL READY',
]

export function CoreBooting({ visible }: BootingProps) {
  const documentVisible = useDocumentVisible()
  const visualEffectsEnabled = useVisualEffectsEnabled()
  const [bootLine, setBootLine] = useState(0)

  useEffect(() => {
    if (!visible) return
    if (!documentVisible) return
    if (!visualEffectsEnabled) {
      setBootLine(BOOT_LINES.length - 1)
      return
    }

    setBootLine(0)
    const interval = setInterval(() => {
      setBootLine(current => Math.min(current + 1, BOOT_LINES.length - 1))
    }, 620)

    return () => clearInterval(interval)
  }, [documentVisible, visible, visualEffectsEnabled])

  if (!visible) return null

  const shouldAnimate = visualEffectsEnabled && documentVisible
  const status = BOOT_LINES[bootLine] ?? BOOT_LINES[BOOT_LINES.length - 1]

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 9999,
      background: 'linear-gradient(180deg, var(--app-bg-base, var(--bg-base)) 0%, color-mix(in srgb, var(--app-bg-base, var(--bg-base)) 92%, #000 8%) 100%)',
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      gap: 18,
      fontFamily: 'var(--app-font-family)',
      color: 'var(--text-primary)',
      overflow: 'hidden',
    }}>
      <div style={{
        position: 'absolute',
        inset: '18%',
        borderRadius: '50%',
        background: 'radial-gradient(circle, rgba(0,200,204,0.10), transparent 62%)',
        filter: 'blur(42px)',
        opacity: 0.72,
        pointerEvents: 'none',
      }} />

      <div style={{
        position: 'relative',
        width: 144,
        height: 144,
        display: 'grid',
        placeItems: 'center',
      }}>
        <div style={{
          position: 'absolute',
          inset: 8,
          borderRadius: '50%',
          border: '1px solid rgba(0,200,204,0.28)',
          boxShadow: '0 0 34px rgba(0,200,204,0.12), inset 0 0 28px rgba(0,200,204,0.06)',
          animation: shouldAnimate ? 'boot-ring-breathe 2.6s ease-in-out infinite' : 'none',
        }} />
        <div style={{
          position: 'absolute',
          inset: 24,
          borderRadius: '50%',
          border: '1px solid rgba(230,92,0,0.22)',
        }} />
        <img
          src={blackhornLogo}
          alt=""
          aria-hidden="true"
          draggable={false}
          style={{
            width: 74,
            height: 74,
            objectFit: 'contain',
            filter: 'drop-shadow(0 0 16px rgba(255,255,255,0.16))',
            animation: shouldAnimate ? 'boot-logo-rise 0.7s ease-out both' : 'none',
          }}
        />
      </div>

      <div style={{ textAlign: 'center', position: 'relative' }}>
        <div style={{
          fontSize: 22,
          letterSpacing: '0.34em',
          fontWeight: 700,
          lineHeight: 1,
          textTransform: 'uppercase',
          paddingLeft: '0.34em',
        }}>
          BLACKHORN
        </div>
        <div style={{
          marginTop: 8,
          fontSize: 8,
          letterSpacing: '0.34em',
          color: 'var(--text-secondary)',
          textTransform: 'uppercase',
          paddingLeft: '0.34em',
        }}>
          Security Orchestrator
        </div>
      </div>

      <div style={{
        position: 'relative',
        width: 'min(360px, 68vw)',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        alignItems: 'stretch',
      }}>
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
          color: 'var(--accent-teal)',
          fontSize: 9,
          letterSpacing: '0.18em',
          textTransform: 'uppercase',
        }}>
          <span>{status}</span>
          <span style={{ color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
            {Math.round(((bootLine + 1) / BOOT_LINES.length) * 100)}%
          </span>
        </div>
        <div style={{
          height: 2,
          background: 'color-mix(in srgb, var(--border) 78%, transparent)',
          overflow: 'hidden',
        }}>
          <div style={{
            height: '100%',
            width: shouldAnimate ? '100%' : `${Math.round(((bootLine + 1) / BOOT_LINES.length) * 100)}%`,
            background: 'linear-gradient(90deg, var(--accent-orange), var(--accent-teal))',
            boxShadow: '0 0 14px rgba(0,200,204,0.34)',
            transformOrigin: 'left center',
            animation: shouldAnimate ? 'boot-progress 2.7s ease-out both' : 'none',
          }} />
        </div>
      </div>
    </div>
  )
}
