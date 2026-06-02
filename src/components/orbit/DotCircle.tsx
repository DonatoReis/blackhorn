import React, { useEffect, useState } from 'react'
import { useVisualEffectsEnabled } from '../../hooks/useVisualEffectsEnabled'

interface DotCircleProps {
  size?: number
  dotCount?: number
  color?: string
}

export function DotCircle({ size = 80, dotCount = 32, color = '#f0f0f0' }: DotCircleProps) {
  const visualEffectsEnabled = useVisualEffectsEnabled()
  const [active, setActive] = useState(0)

  useEffect(() => {
    if (!visualEffectsEnabled) return
    const id = setInterval(() => {
      setActive(p => (p + 1) % dotCount)
    }, 60)
    return () => clearInterval(id)
  }, [visualEffectsEnabled, dotCount])

  const cx = size / 2
  const cy = size / 2
  const r = size / 2 - 8

  return (
    <svg width={size} height={size}>
      {Array.from({ length: dotCount }, (_, i) => {
        const angle = (i / dotCount) * 2 * Math.PI - Math.PI / 2
        const x = cx + r * Math.cos(angle)
        const y = cy + r * Math.sin(angle)

        // distância do ponto ativo — define brilho
        const dist = Math.min(Math.abs(i - active), dotCount - Math.abs(i - active))
        const maxDist = Math.floor(dotCount / 4)
        const brightness = dist === 0 ? 1 : Math.max(0, 1 - dist / maxDist)
        const dotSize = 1 + brightness * 3.5

        return (
          <circle
            key={i}
            cx={x} cy={y}
            r={dotSize / 2}
            fill={color}
            opacity={0.15 + brightness * 0.85}
            style={dist < 3 ? { filter: `drop-shadow(0 0 ${3 * brightness}px ${color})` } : undefined}
          />
        )
      })}
    </svg>
  )
}
