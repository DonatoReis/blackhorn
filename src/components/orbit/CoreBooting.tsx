import React, { useEffect, useRef, useState } from 'react'
import { useVisualEffectsEnabled } from '../../hooks/useVisualEffectsEnabled'

interface BootingProps {
  visible: boolean
}

const BOOT_LINES = [
  'ORBIT SECURITY PLATFORM v2.1.0',
  'INITIALIZING KERNEL MODULES...',
  'LOADING CRYPTOGRAPHIC ENGINE...',
  'ESTABLISHING SECURE CHANNEL...',
  'VALIDATING AUTHORIZATION TOKENS...',
  'CORE SUBSYSTEM ONLINE',
]

function PulsingDot({ size, delay, x, y }: { size: number; delay: number; x: number; y: number }) {
  return (
    <circle
      cx={x}
      cy={y}
      r={size / 2}
      style={{
        fill: 'var(--accent-teal)',
        opacity: 0.8,
        animation: `orbit-dot-pulse 2.4s ease-in-out ${delay}ms infinite`,
      }}
    />
  )
}

export function CoreBooting({ visible }: BootingProps) {
  const visualEffectsEnabled = useVisualEffectsEnabled()
  const [bootLine, setBootLine] = useState(0)
  const [chars, setChars] = useState('')
  const scanLineRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<number | null>(null)
  const startRef = useRef<number | null>(null)

  useEffect(() => {
    if (!visible || !visualEffectsEnabled) return

    let lineIdx = 0
    let charIdx = 0

    const interval = setInterval(() => {
      const line = BOOT_LINES[lineIdx]
      if (!line) return

      charIdx++
      setChars(line.slice(0, charIdx))

      if (charIdx >= line.length) {
        charIdx = 0
        lineIdx = Math.min(lineIdx + 1, BOOT_LINES.length - 1)
        setBootLine(lineIdx)
      }
    }, 28)

    const scanAnim = (ts: number) => {
      if (!startRef.current) startRef.current = ts
      const pct = ((ts - startRef.current) % 2400) / 2400
      const scanLine = scanLineRef.current
      if (scanLine) {
        scanLine.style.transform = `translate3d(0, ${pct * window.innerHeight}px, 0)`
      }
      frameRef.current = requestAnimationFrame(scanAnim)
    }
    frameRef.current = requestAnimationFrame(scanAnim)

    return () => {
      clearInterval(interval)
      if (frameRef.current) cancelAnimationFrame(frameRef.current)
    }
  }, [visible, visualEffectsEnabled])

  if (!visible) return null

  const W = 480
  const H = 480
  const cx = W / 2
  const cy = H / 2

  const rings = [
    { r: 60,  count: 6,  size: 4.5 },
    { r: 105, count: 9,  size: 3.2 },
    { r: 155, count: 13, size: 2.4 },
    { r: 200, count: 18, size: 2.0 },
    { r: 215, count: 22, size: 1.4 },
  ]

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 9999,
      background: 'var(--app-bg-base, var(--bg-base))',
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      gap: 32,
      fontFamily: 'var(--app-font-family)',
    }}>
      {/* dot grid background */}
      <div style={{
        position: 'absolute', inset: 0,
        backgroundImage: 'radial-gradient(circle, rgba(0,200,204,0.04) 1px, transparent 1px)',
        backgroundSize: '32px 32px',
        pointerEvents: 'none',
      }} />

      {/* scan line */}
      <div style={{
        position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none',
      }}>
        <div ref={scanLineRef} style={{
          position: 'absolute', left: 0, right: 0, height: 2,
          background: 'linear-gradient(90deg, transparent, rgba(0,200,204,0.35), transparent)',
          top: 0,
          filter: 'blur(1px)',
          willChange: 'transform',
        }} />
      </div>

      {/* pulsing dot constellation */}
      <svg width={W} height={H} style={{ flexShrink: 0 }}>
        <defs>
          <radialGradient id="core-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%"   stopColor="var(--accent-teal)" stopOpacity="0.25" />
            <stop offset="100%" stopColor="var(--accent-teal)" stopOpacity="0" />
          </radialGradient>
          <style>{`
            @keyframes orbit-dot-pulse {
              0%, 100% { opacity: 0.15; r: 0; }
              50%       { opacity: 0.9; }
            }
          `}</style>
        </defs>

        {/* ambient glow */}
        <circle cx={cx} cy={cy} r={230} fill="url(#core-glow)" />

        {/* ring circles (faint guides) */}
        {rings.map(({ r }, i) => (
          <circle key={i} cx={cx} cy={cy} r={r}
            fill="none" stroke="var(--accent-teal-dim)" strokeWidth={1} opacity={0.18}
          />
        ))}

        {/* dots */}
        {rings.map(({ r, count, size }) =>
          Array.from({ length: count }).map((_, i) => {
            const angle = (i / count) * Math.PI * 2
            const x = cx + r * Math.cos(angle)
            const y = cy + r * Math.sin(angle)
            const delay = (i / count) * 2400 + (r / 215) * 600
            return (
              <PulsingDot key={`${r}-${i}`} size={size} delay={delay} x={x} y={y} />
            )
          })
        )}

        {/* center core */}
        <circle cx={cx} cy={cy} r={8} fill="var(--accent-teal)" opacity={0.9}
          style={{ animation: 'orbit-dot-pulse 1.2s ease-in-out infinite' }}
        />
        <circle cx={cx} cy={cy} r={14} fill="none" stroke="var(--accent-teal)" strokeWidth={1} opacity={0.35} />
        <circle cx={cx} cy={cy} r={20} fill="none" stroke="var(--accent-teal)" strokeWidth={0.5} opacity={0.15} />
      </svg>

      {/* boot terminal */}
      <div style={{
        position: 'absolute',
        bottom: '10%',
        left: '50%', transform: 'translateX(-50%)',
        width: 420, textAlign: 'center',
      }}>
        {/* boot lines history */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 12 }}>
          {BOOT_LINES.slice(0, bootLine).map((line, i) => (
            <div key={i} style={{
              fontSize: 8, letterSpacing: '0.18em',
              color: 'var(--accent-teal-dim)',
              textTransform: 'uppercase',
            }}>{line}</div>
          ))}
        </div>

        {/* current line with cursor */}
        <div style={{
          fontSize: 9, letterSpacing: '0.2em',
          color: 'var(--accent-teal)',
          textTransform: 'uppercase',
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0,
        }}>
          <span>{chars}</span>
          <span style={{
            width: 7, height: 13, background: 'var(--accent-teal)',
            display: 'inline-block', marginLeft: 2,
            animation: 'blink-cursor 0.8s step-end infinite',
            opacity: 0.9,
          }} />
        </div>

        {/* version / build */}
        <div style={{
          marginTop: 20, fontSize: 7.5, letterSpacing: '0.25em',
          color: 'var(--text-muted)', textTransform: 'uppercase',
        }}>
          BUILD 2025 · AUTHORIZED USE ONLY
        </div>
      </div>
    </div>
  )
}
