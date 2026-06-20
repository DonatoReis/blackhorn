import React, { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { HexIcon } from './HexIcon'
import { CAT_ICONS, type Module } from '../../screens/scanPlanModel'

// ── sub-components ─────────────────────────────────────────────────────────────

interface ModuleCardProps {
  mod: Module
  si: number
  mi: number
  colors: { bg: string; text: string; border: string }
  isInactive: boolean
  isUserDisabled: boolean
  isDependencyBlocked: boolean
  statusReason?: string
  hasCustomTimeout: boolean
  onDragStart: (moduleId: string, stageIdx: number, index: number, e: React.DragEvent) => void
  onDragOverCard: (stageIdx: number, index: number, e: React.DragEvent) => void
  onDragEnd: () => void
  onToggle: (id: string) => void
  onOpenConfig: (mod: Module) => void
}

export function ModuleCard({
  mod, si, mi, colors, isInactive, isUserDisabled, isDependencyBlocked,
  statusReason, hasCustomTimeout, onDragStart, onDragOverCard, onDragEnd, onToggle, onOpenConfig,
}: ModuleCardProps) {
  const { t } = useTranslation('scan')
  const [dragging, setDragging] = useState(false)
  const nativeTooltip = mod.isNative
    ? [
        mod.description,
        t('plan.nativeTooltip.inputs', { values: mod.inputTypes.join(', ') || t('plan.nativeTooltip.none') }),
        t('plan.nativeTooltip.outputs', { values: mod.outputTypes.join(', ') || t('plan.nativeTooltip.none') }),
        t('plan.nativeTooltip.gates', { values: mod.gates.join(', ') || t('plan.nativeTooltip.none') }),
      ].filter(Boolean).join('\n')
    : undefined

  return (
    <div
      data-module-card="true"
      draggable
      onDragStart={e => { setDragging(true); onDragStart(mod.id, si, mi, e) }}
      onDragOver={e => onDragOverCard(si, mi, e)}
      onDragEnd={() => { setDragging(false); onDragEnd() }}
      className="animate-fade-in-up"
      style={{
        display: 'grid',
        gridTemplateColumns: '28px 26px minmax(0, 1fr) auto',
        alignItems: 'center', columnGap: 10,
        minHeight: 62, minWidth: 0,
        padding: '10px 12px',
        background: isInactive ? 'var(--app-bg-muted, var(--bg-muted))' : 'var(--app-bg-surface, var(--bg-surface))',
        border: isInactive
          ? '1px solid var(--border)'
          : mod.requiresApproval
          ? '1px dashed rgba(230,92,0,0.5)'
          : '1px solid var(--border)',
        borderRadius: 8,
        opacity: dragging ? 0.4 : isInactive ? 0.58 : 1,
        animationDelay: `${si * 100 + mi * 60}ms`,
        overflow: 'hidden',
        cursor: 'grab',
        transition: 'opacity 0.15s, box-shadow 0.15s',
        boxShadow: dragging ? '0 0 0 1px var(--accent-teal)' : 'none',
      }}
    >
      {/* stage number */}
      <span style={{ fontSize: 9, fontWeight: 500, color: 'var(--accent-orange)', letterSpacing: '0.05em', width: 28, textAlign: 'center' }}>
        {String(si + 1).padStart(2, '0')}
      </span>

      {/* hex icon — click opens config */}
      <div
        title={t('plan.configureModule')}
        onClick={() => onOpenConfig(mod)}
        style={{ cursor: 'pointer' }}
      >
        <HexIcon size={22} borderColor={colors.border}>
          <span style={{ fontSize: 9, color: colors.text }}>
            {CAT_ICONS[mod.category] || '◉'}
          </span>
        </HexIcon>
      </div>

      {/* info — click opens config */}
      <div
        onClick={() => onOpenConfig(mod)}
        style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, cursor: 'pointer' }}
      >
        <span title={mod.name} style={{
          fontSize: 12, fontWeight: 500, color: 'var(--text-primary)',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>{mod.name}</span>
        <span title={mod.category} style={{
          fontSize: 8, letterSpacing: '0.15em', color: 'var(--text-secondary)',
          textTransform: 'uppercase', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>{mod.category}</span>
        {statusReason && (
          <span title={statusReason} style={{
            fontSize: 7, color: isDependencyBlocked ? 'var(--medium)' : 'var(--text-muted)',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>{statusReason}</span>
        )}
      </div>

      {/* right: badges + skip */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
        {mod.isNative && (
          <span title={nativeTooltip} style={{
            padding: '3px 8px', borderRadius: 100,
            background: 'color-mix(in srgb, var(--accent-indigo, #6366f1) 12%, transparent)',
            border: '1px solid color-mix(in srgb, var(--accent-indigo, #6366f1) 42%, transparent)',
            fontSize: 7, letterSpacing: '0.15em', color: 'var(--accent-indigo, #818cf8)',
            textTransform: 'uppercase', fontWeight: 500, whiteSpace: 'nowrap', flexShrink: 0,
            cursor: 'help',
          }}>{t('plan.native')}</span>
        )}
        {mod.requiresApproval && (
          <span style={{ fontSize: 10, color: 'var(--accent-orange)', flexShrink: 0 }}>⚿</span>
        )}
        {hasCustomTimeout && (
          <span title={t('plan.customTimeout')} style={{ fontSize: 8, color: 'rgba(0,200,204,0.6)', flexShrink: 0 }}>⏱</span>
        )}

        <span style={{
          padding: '3px 8px', borderRadius: 100,
          background: colors.bg, border: `1px solid ${colors.border}`,
          fontSize: 7, letterSpacing: '0.15em', color: colors.text,
          textTransform: 'uppercase', fontWeight: 500, whiteSpace: 'nowrap', flexShrink: 0,
        }}>{mod.intensity}</span>

        <button
          type="button"
          title={isDependencyBlocked ? t('plan.blockedByDependency') : isUserDisabled ? t('plan.enableModule') : t('plan.disableModule')}
          disabled={isDependencyBlocked}
          onClick={e => { e.stopPropagation(); onToggle(mod.id) }}
          style={{
            padding: '3px 8px', borderRadius: 100, flexShrink: 0,
            background: isInactive ? 'rgba(139,152,168,0.1)' : 'transparent',
            border: `1px solid ${isInactive ? 'var(--border)' : 'rgba(139,152,168,0.3)'}`,
            cursor: isDependencyBlocked ? 'not-allowed' : 'pointer', fontFamily: 'inherit',
            fontSize: 7, letterSpacing: '0.1em',
            color: isDependencyBlocked ? 'var(--medium)' : isUserDisabled ? 'var(--text-muted)' : 'var(--text-secondary)',
            textTransform: 'uppercase',
          }}
        >{isDependencyBlocked ? t('plan.blocked') : isUserDisabled ? t('plan.disabled') : t('plan.skip')}</button>
      </div>
    </div>
  )
}

interface StageFlowMapProps {
  count: number
  activeSlot: number | null
  onDragOver: (e: React.DragEvent) => void
  onDrop: (e: React.DragEvent) => void
  children: React.ReactNode
}

export function StageFlowMap({ count, activeSlot, onDragOver, onDrop, children }: StageFlowMapProps) {
  const ref = useRef<HTMLDivElement | null>(null)
  const [columns, setColumns] = useState(1)

  useEffect(() => {
    const node = ref.current
    if (!node) return

    const updateColumns = () => {
      const nextColumns = node.clientWidth >= 980 && count > 1 ? 2 : 1
      setColumns(current => current === nextColumns ? current : nextColumns)
    }

    updateColumns()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateColumns)
      return () => window.removeEventListener('resize', updateColumns)
    }

    const observer = new ResizeObserver(updateColumns)
    observer.observe(node)
    return () => observer.disconnect()
  }, [count])

  return (
    <div
      ref={ref}
      onDragOver={onDragOver}
      onDrop={onDrop}
      style={{
        position: 'relative',
        width: '100%',
        minWidth: 0,
        padding: '12px',
        borderRadius: 10,
        border: activeSlot != null ? '1px solid rgba(0,200,204,0.2)' : '1px solid transparent',
        background: activeSlot != null ? 'rgba(0,200,204,0.025)' : 'transparent',
        transition: 'background 0.12s ease, border-color 0.12s ease',
      }}
    >
      <StageConnectorLines count={count} columns={columns} />
      <div style={{
        position: 'relative',
        zIndex: 1,
        display: 'grid',
        gridTemplateColumns: columns > 1 ? 'repeat(2, minmax(280px, 1fr))' : 'minmax(0, 1fr)',
        gap: columns > 1 ? '12px 44px' : '12px',
        alignItems: 'stretch',
        width: '100%',
        minWidth: 0,
      }}>
        {children}
      </div>
    </div>
  )
}

function StageConnectorLines({ count, columns }: { count: number; columns: number }) {
  if (count < 2) return null

  const rows = Math.max(1, Math.ceil(count / columns))
  const point = (idx: number) => {
    const col = idx % columns
    const row = Math.floor(idx / columns)
    return {
      x: columns === 1 ? 50 : ((col + 0.5) / columns) * 100,
      y: rows === 1 ? 50 : ((row + 0.5) / rows) * 100,
    }
  }

  const paths = Array.from({ length: count - 1 }, (_, idx) => {
    const from = point(idx)
    const to = point(idx + 1)
    const midX = (from.x + to.x) / 2
    const d = columns === 1
      ? `M ${from.x} ${from.y} L ${to.x} ${to.y}`
      : `M ${from.x} ${from.y} C ${midX} ${from.y}, ${midX} ${to.y}, ${to.x} ${to.y}`

    return <path key={`path-${idx}`} d={d} />
  })

  const dots = Array.from({ length: count }, (_, idx) => {
    const p = point(idx)
    return <circle key={`dot-${idx}`} cx={p.x} cy={p.y} r="0.7" />
  })

  return (
    <svg
      aria-hidden
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        overflow: 'visible',
        zIndex: 0,
      }}
    >
      <g
        fill="none"
        stroke="rgba(0,200,204,0.26)"
        strokeWidth="0.22"
        strokeLinecap="round"
        strokeDasharray="1.8 2.8"
      >
        {paths}
      </g>
      <g fill="rgba(0,200,204,0.34)">
        {dots}
      </g>
    </svg>
  )
}
