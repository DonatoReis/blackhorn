import React, { useEffect, useRef, useState } from 'react'
import { useDocumentVisible } from '../../hooks/useDocumentVisible'
import { useVisualEffectsEnabled } from '../../hooks/useVisualEffectsEnabled'

interface WaveformTelemetry {
  activity: number
  frequency: number
  signalQuality: number
  rxBps: number
  txBps: number
}

interface WaveformProps {
  width?: number
  height?: number
  bars?: number
  color?: string
  active?: boolean
  telemetry?: WaveformTelemetry
}

function clamp(value: number, min = 0, max = 1) {
  return Math.max(min, Math.min(max, value))
}

export function Waveform({ width, height = 32, bars = 60, color = 'var(--accent-teal)', active = true, telemetry }: WaveformProps) {
  const documentVisible = useDocumentVisible()
  const visualEffectsEnabled = useVisualEffectsEnabled()
  const wrapperRef = useRef<HTMLDivElement>(null)
  const heightsRef = useRef<number[]>(
    Array.from({ length: bars }, () => 0.08)
  )
  const frameRef = useRef<number>(0)
  const phaseRef = useRef(0)
  const telemetryRef = useRef<WaveformTelemetry | undefined>(telemetry)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [measuredWidth, setMeasuredWidth] = useState(width ?? 200)
  const drawWidth = width ?? measuredWidth

  useEffect(() => {
    telemetryRef.current = telemetry
  }, [telemetry])

  useEffect(() => {
    if (width) {
      setMeasuredWidth(width)
      return
    }
    const wrapper = wrapperRef.current
    if (!wrapper) return
    const update = () => setMeasuredWidth(Math.max(80, Math.round(wrapper.clientWidth)))
    update()
    const observer = new ResizeObserver(update)
    observer.observe(wrapper)
    return () => observer.disconnect()
  }, [width])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const dpr = Math.max(1, window.devicePixelRatio || 1)
    canvas.width = Math.round(drawWidth * dpr)
    canvas.height = Math.round(height * dpr)
    canvas.style.width = `${drawWidth}px`
    canvas.style.height = `${height}px`
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    const barW = drawWidth / bars
    const gap = drawWidth < 160 ? 1 : 1.4

    function draw() {
      if (!ctx || !canvas) return
      ctx.clearRect(0, 0, drawWidth, height)

      if (heightsRef.current.length !== bars) {
        heightsRef.current = Array.from({ length: bars }, () => 0.08)
      }

      const t = telemetryRef.current
      const isAnimating = active && visualEffectsEnabled && documentVisible
      const activity = isAnimating ? clamp(t?.activity ?? 0.05, 0.03, 1) : 0.025
      const frequency = clamp(t?.frequency ?? 0.16, 0.08, 1)
      const signalQuality = isAnimating ? clamp(t?.signalQuality ?? 0.55, 0.12, 1) : 0.25
      const totalBps = Math.max(1, (t?.rxBps ?? 0) + (t?.txBps ?? 0))
      const rxShare = clamp((t?.rxBps ?? 0) / totalBps, 0.15, 0.85)
      const strengthFloor = isAnimating ? 0.08 + signalQuality * 0.34 : 0.08
      const trafficLift = activity * (0.22 + signalQuality * 0.24)

      if (isAnimating) {
        phaseRef.current += 0.012 + frequency * 0.055
      }

      heightsRef.current = heightsRef.current.map((prev, i) => {
        const pos = i / Math.max(1, bars - 1)
        const inbound = (Math.sin(phaseRef.current * (0.8 + frequency * 1.3) + i * (0.28 + frequency * 0.34)) + 1) / 2
        const outbound = (Math.sin(phaseRef.current * (1.05 + frequency * 1.7) - i * (0.18 + frequency * 0.28)) + 1) / 2
        const trafficShape = inbound * rxShare + outbound * (1 - rxShare)
        const centerBias = 1 - Math.abs(pos - 0.5) * 0.42
        const subtleNoise = Math.sin(i * 1.7 + phaseRef.current * 0.65) * 0.035
        const target = clamp(
          strengthFloor * centerBias + trafficLift * (0.24 + trafficShape * 0.72) + subtleNoise,
          isAnimating ? 0.08 : 0.04,
          0.96
        )
        return prev * 0.76 + target * 0.24
      })

      heightsRef.current.forEach((h, i) => {
        const bh = h * (height - 4)
        const x = i * barW
        const y = (height - bh) / 2
        ctx.fillStyle = color
        ctx.globalAlpha = clamp(0.18 + signalQuality * 0.32 + activity * 0.32 + h * 0.22, 0.22, 0.95)
        ctx.fillRect(x, y, barW - gap, bh)
      })

      if (isAnimating) {
        frameRef.current = requestAnimationFrame(draw)
      }
    }
    draw()
    return () => cancelAnimationFrame(frameRef.current)
  }, [active, visualEffectsEnabled, documentVisible, drawWidth, height, bars, color])

  return (
    <div ref={wrapperRef} style={{ width: width ? `${width}px` : '100%' }}>
      <canvas
        ref={canvasRef}
        width={drawWidth}
        height={height}
        aria-hidden="true"
        style={{ display: 'block', width: width ? `${width}px` : '100%', height, imageRendering: 'pixelated' }}
      />
    </div>
  )
}
