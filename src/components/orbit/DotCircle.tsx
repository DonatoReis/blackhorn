import React from 'react'
import { useDocumentVisible } from '../../hooks/useDocumentVisible'
import { useVisualEffectsEnabled } from '../../hooks/useVisualEffectsEnabled'

interface DotCircleProps {
  size?: number
  dotCount?: number
  color?: string
}

export function DotCircle({ size = 80, dotCount = 32, color = '#f0f0f0' }: DotCircleProps) {
  const documentVisible = useDocumentVisible()
  const visualEffectsEnabled = useVisualEffectsEnabled()
  const animate = visualEffectsEnabled && documentVisible

  const cx = size / 2
  const cy = size / 2
  const r = size / 2 - 8
  const baseDotSize = Math.max(1, size / 48)
  const activeDotSize = Math.max(baseDotSize + 1.5, size / 14)
  const duration = Math.max(2200, dotCount * 120)

  return (
    <svg width={size} height={size}>
      {Array.from({ length: dotCount }, (_, i) => {
        const angle = (i / dotCount) * 2 * Math.PI - Math.PI / 2
        const x = cx + r * Math.cos(angle)
        const y = cy + r * Math.sin(angle)
        const delay = (i / dotCount) * duration

        return (
          <circle
            key={i}
            cx={x} cy={y}
            r={animate ? baseDotSize / 2 : activeDotSize / 3}
            fill={color}
            opacity={animate ? 0.22 : 0.5}
          >
            {animate && (
              <>
                <animate
                  attributeName="r"
                  values={`${baseDotSize / 2};${activeDotSize / 2};${baseDotSize / 2}`}
                  dur={`${duration}ms`}
                  begin={`${delay}ms`}
                  repeatCount="indefinite"
                />
                <animate
                  attributeName="opacity"
                  values="0.18;1;0.18"
                  dur={`${duration}ms`}
                  begin={`${delay}ms`}
                  repeatCount="indefinite"
                />
              </>
            )}
          </circle>
        )
      })}
    </svg>
  )
}
