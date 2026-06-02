import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { HexIcon } from '../components/orbit/HexIcon'
import { ScanDAGWireframe } from '../components/orbit/ScanDAGWireframe'
import { ModuleConfigPanel, type ModuleConfig } from '../components/orbit/ModuleConfigPanel'
import { formatTauriError, orbit, type BlockedModulePreview, type ModulePolicyPreview, type ScanPlanPreview } from '../lib/tauri'

interface Module {
  id: string
  name: string
  category: string
  intensity: 'PASSIVE' | 'SAFE' | 'STANDARD' | 'AGGRESSIVE'
  dependsOn: string[]
  produces: string[]
  preconditions: string[]
  requiresApproval: boolean
}

function isModule(value: Module | undefined): value is Module {
  return value !== undefined
}

interface ScanPlanProps {
  target: string
  profile: string
  plan?: ScanPlanPreview | null
  defaultDisabledModules?: string[]
  moduleTimeouts?: Record<string, number>
  onSaveDefaultDisabledModules?: (disabledModules: string[]) => void
  onUpdateModuleTimeouts?: (timeouts: Record<string, number>) => void
  onStart: (disabledModules?: string[], moduleStages?: string[][]) => void
  onBack: () => void
}

function intensityLabel(value: string): Module['intensity'] {
  const v = value.toUpperCase()
  if (v === 'PASSIVE' || v === 'SAFE' || v === 'STANDARD' || v === 'AGGRESSIVE') return v
  if (value === 'safe_active') return 'SAFE'
  return 'STANDARD'
}

const INTENSITY_COLORS: Record<string, { bg: string; text: string; border: string }> = {
  PASSIVE:    { bg: 'rgba(0,200,204,0.08)',  text: 'var(--accent-teal)',   border: 'rgba(0,200,204,0.3)' },
  SAFE:       { bg: 'rgba(0,200,204,0.08)',  text: 'var(--accent-teal)',   border: 'rgba(0,200,204,0.3)' },
  STANDARD:   { bg: 'rgba(245,166,35,0.08)', text: 'var(--medium)',        border: 'rgba(245,166,35,0.3)' },
  AGGRESSIVE: { bg: 'rgba(230,92,0,0.1)',    text: 'var(--accent-orange)', border: 'rgba(230,92,0,0.4)' },
}
const DEFAULT_INTENSITY_COLORS = INTENSITY_COLORS.STANDARD ?? {
  bg: 'rgba(245,166,35,0.08)',
  text: 'var(--medium)',
  border: 'rgba(245,166,35,0.3)',
}

const CAT_ICONS: Record<string, string> = {
  'SUBDOMAIN DISCOVERY': '◉',
  'DNS RESOLUTION':      '◈',
  'PORT SCANNING':       '▣',
  'WEB PROBING':         '⬡',
  'VULN DETECTION':      '⚑',
  'WEB CRAWLING':        '⌖',
}

function signalColor(score: number) {
  if (score >= 75) return 'var(--accent-teal)'
  if (score >= 45) return 'var(--medium)'
  return 'var(--critical)'
}

function targetContext(type?: string) {
  switch (type) {
    case 'url':        return ['root_domain', 'web_endpoints']
    case 'ip':
    case 'ip_range':   return ['ips']
    case 'domain':
    case 'subdomain':  return ['root_domain']
    case 'repository': return ['repository']
    case 'cloud':      return ['cloud_scope']
    case 'organization': return ['organization']
    default:           return ['target']
  }
}

// drag state (module id + source stage index)
interface DragState {
  moduleId: string
}

const CANONICAL_MIN_STAGE_INDEX: Record<string, number> = {
  'web.waybackurls': 1,
  'web.paramspider': 1,
}

function normalizePlanStageIds(stages: string[][], moduleById: Map<string, Module>): string[][] {
  const highestRequiredStage = Math.max(0, ...Object.values(CANONICAL_MIN_STAGE_INDEX), stages.length - 1)
  const next = Array.from({ length: highestRequiredStage + 1 }, () => [] as string[])
  const seen = new Set<string>()

  stages.forEach((stage, stageIdx) => {
    stage.forEach(id => {
      if (seen.has(id) || !moduleById.has(id)) return
      seen.add(id)
      const minStage = CANONICAL_MIN_STAGE_INDEX[id]
      const targetStage = minStage != null && stageIdx < minStage ? minStage : stageIdx
      while (next.length <= targetStage) next.push([])
      next[targetStage]?.push(id)
    })
  })

  return next.filter(stage => stage.length > 0)
}

function moveModuleInStageIds(stageIds: string[][], moduleId: string, toStage: number, toIndex: number): string[][] {
  const next = stageIds.map(stage => [...stage])
  let fromStage = -1
  let fromIndex = -1

  for (let si = 0; si < next.length; si += 1) {
    const stage = next[si]
    if (!stage) continue
    const idx = stage.indexOf(moduleId)
    if (idx >= 0) {
      fromStage = si
      fromIndex = idx
      break
    }
  }

  if (fromStage < 0 || fromIndex < 0) return stageIds

  next[fromStage]?.splice(fromIndex, 1)
  while (next.length <= toStage) next.push([])

  let insertIndex = toIndex
  if (fromStage === toStage && fromIndex < toIndex) insertIndex -= 1
  const target = next[toStage] ?? []
  next[toStage] = target
  insertIndex = Math.max(0, Math.min(insertIndex, target.length))
  if (fromStage === toStage && fromIndex === insertIndex) return stageIds

  target.splice(insertIndex, 0, moduleId)
  return next.filter(stage => stage.length > 0)
}

function sameStageIds(a: string[][], b: string[][]) {
  if (a.length !== b.length) return false
  return a.every((stage, si) =>
    stage.length === (b[si]?.length ?? -1) && stage.every((id, mi) => id === b[si]?.[mi])
  )
}

export function ScanPlan({
  target,
  profile,
  plan,
  defaultDisabledModules = [],
  moduleTimeouts: externalTimeouts = {},
  onSaveDefaultDisabledModules,
  onUpdateModuleTimeouts,
  onStart,
  onBack,
}: ScanPlanProps) {
  const [viewMode, setViewMode] = useState<'list' | 'wireframe'>('list')
  const [disabledModules, setDisabledModules] = useState<Set<string>>(new Set())
  const [policy, setPolicy] = useState<ModulePolicyPreview | null>(null)
  const [policyError, setPolicyError] = useState<string | null>(null)
  const [policyLoading, setPolicyLoading] = useState(false)

  // lego: custom stage ordering (module ids por stage)
  const [customStages, setCustomStages] = useState<string[][] | null>(null)

  // drag state
  const drag = useRef<DragState | null>(null)
  const [dropTarget, setDropTarget] = useState<{ stage: number; index: number } | null>(null)

  // module config panel
  const [configTarget, setConfigTarget] = useState<Module | null>(null)
  const [localTimeouts, setLocalTimeouts] = useState<Record<string, number>>({})

  const defaultDisabledKey = useMemo(() => defaultDisabledModules.join('\n'), [defaultDisabledModules])

  useEffect(() => {
    const moduleIds = new Set((plan?.modules ?? []).map(m => m.id))
    setDisabledModules(new Set(defaultDisabledModules.filter(id => moduleIds.has(id))))
  }, [plan?.scan_id, defaultDisabledKey, plan?.modules])

  // reset custom order when plan changes
  useEffect(() => {
    setCustomStages(null)
  }, [plan?.scan_id])

  // sync external timeouts in
  useEffect(() => {
    setLocalTimeouts(externalTimeouts)
  }, [plan?.scan_id, externalTimeouts])

  function toggleModule(id: string) {
    setDisabledModules(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  const modules = useMemo<Module[]>(() =>
    (plan?.modules ?? []).map(m => ({
      id: m.id, name: m.name, category: m.category,
      intensity: intensityLabel(m.intensity),
      dependsOn: m.depends_on, produces: m.produces, preconditions: m.preconditions,
      requiresApproval: Boolean(plan?.requires_approval && intensityLabel(m.intensity) === 'AGGRESSIVE'),
    })), [plan])

  const moduleById = useMemo(() => new Map(modules.map(m => [m.id, m])), [modules])

  const baseStageIds = useMemo(
    () => normalizePlanStageIds(plan?.stages ?? [], moduleById),
    [plan?.stages, moduleById],
  )

  const activeStageIds = useMemo(
    () => customStages ?? baseStageIds,
    [customStages, baseStageIds],
  )

  const baseStages = useMemo(() =>
    baseStageIds.map(stage => stage.map(id => moduleById.get(id)).filter(isModule)),
    [baseStageIds, moduleById])

  const stages = useMemo(() => {
    if (!customStages) return baseStages
    return activeStageIds
      .map(ids => ids.map(id => moduleById.get(id)).filter(isModule))
      .filter(s => s.length > 0)
  }, [customStages, activeStageIds, baseStages, moduleById])

  useEffect(() => {
    if (!plan?.scan_id) { setPolicy(null); setPolicyLoading(false); return }
    const disabled = Array.from(disabledModules).sort()
    let cancelled = false
    setPolicyError(null); setPolicy(null); setPolicyLoading(true)
    orbit.previewScanModulePolicy(plan.scan_id, disabled, activeStageIds)
      .then(p => { if (!cancelled) { setPolicy(p); setPolicyLoading(false) } })
      .catch(err => { if (!cancelled) { setPolicy(null); setPolicyError(formatTauriError(err)); setPolicyLoading(false) } })
    return () => { cancelled = true }
  }, [plan?.scan_id, disabledModules, activeStageIds])

  // derive flat list ordered by current stages for DAG view
  const orderedModules = useMemo(() =>
    stages.flatMap(s => s), [stages])

  const totalModules = modules.length
  const disabledCount = disabledModules.size
  const blockedById = useMemo(() => {
    const map = new Map<string, BlockedModulePreview>()
    for (const block of policy?.blocked_modules ?? []) {
      if (block.module_id) map.set(block.module_id, block)
    }
    return map
  }, [policy])
  const runnableCount = policy ? policy.effective_modules.length : Math.max(0, totalModules - disabledCount)
  const estimatedMins = plan?.estimated_duration_mins ?? 0
  const blockedModules = plan?.modules_blocked ?? []
  const visibleTarget = target || plan?.target_value || '—'
  const selectedDisabledModules = useMemo(() => Array.from(disabledModules).sort(), [disabledModules])
  const plannerSignals = useMemo(() => {
    const allProduces = new Set<string>()
    const allPreconditions = new Set<string>()
    let aggressiveCount = 0
    for (const mod of modules) {
      mod.produces.forEach(item => allProduces.add(item))
      mod.preconditions.forEach(item => allPreconditions.add(item))
      if (mod.intensity === 'AGGRESSIVE') aggressiveCount += 1
    }
    const avoided = disabledCount + blockedById.size + blockedModules.length
    const dependencyHealth = totalModules > 0 ? Math.round((runnableCount / totalModules) * 100) : 0
    const costProfile = estimatedMins >= 45 || aggressiveCount > 0
      ? 'high cost path' : estimatedMins >= 15 ? 'standard cost path' : 'low cost path'
    return {
      avoided, dependencyHealth, costProfile,
      context: targetContext(plan?.target_type),
      outputTypes: Array.from(allProduces).sort().slice(0, 7),
      preconditions: Array.from(allPreconditions).sort().slice(0, 7),
      aggressiveCount,
    }
  }, [blockedById.size, blockedModules.length, disabledCount, estimatedMins, modules, plan?.target_type, runnableCount, totalModules])

  // ── drag handlers ──────────────────────────────────────────────────────────

  const onDragStart = useCallback((moduleId: string, stageIdx: number, index: number, e: React.DragEvent) => {
    drag.current = { moduleId }
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', moduleId)
  }, [])

  const moveDraggingModule = useCallback((toStage: number, toIndex: number) => {
    if (!drag.current) return
    setDropTarget(prev => (
      prev?.stage === toStage && prev.index === toIndex ? prev : { stage: toStage, index: toIndex }
    ))
    setCustomStages(prev => {
      const source = prev ?? baseStageIds
      const next = moveModuleInStageIds(source, drag.current!.moduleId, toStage, toIndex)
      return sameStageIds(source, next) ? prev : next
    })
  }, [baseStageIds])

  const onStageDragOver = useCallback((stageIdx: number, e: React.DragEvent) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    const target = e.target as HTMLElement
    if (target.closest('[data-module-card="true"]')) return
    moveDraggingModule(stageIdx, activeStageIds[stageIdx]?.length ?? 0)
  }, [moveDraggingModule, activeStageIds])

  const onCardDragOver = useCallback((stageIdx: number, index: number, e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'move'
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const after = e.clientY > rect.top + rect.height / 2
    moveDraggingModule(stageIdx, index + (after ? 1 : 0))
  }, [moveDraggingModule])

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    drag.current = null
    setDropTarget(null)
  }, [])

  const onDragEnd = useCallback(() => {
    drag.current = null
    setDropTarget(null)
  }, [])

  // ── config panel callbacks ─────────────────────────────────────────────────

  function openConfig(mod: Module) {
    setConfigTarget(mod)
  }

  function handleConfigUpdate(update: Partial<ModuleConfig>) {
    if (!configTarget) return
    const id = configTarget.id

    if (update.disabled !== undefined) {
      setDisabledModules(prev => {
        const next = new Set(prev)
        if (update.disabled) next.add(id); else next.delete(id)
        return next
      })
    }

    if (update.timeoutSec !== undefined) {
      setLocalTimeouts(prev => {
        const next = { ...prev }
        if (update.timeoutSec == null) {
          delete next[id]
        } else {
          next[id] = update.timeoutSec
        }
        onUpdateModuleTimeouts?.(next)
        return next
      })
    }
  }

  const configForModule = useCallback((id: string): ModuleConfig => ({
    timeoutSec: localTimeouts[id] ?? null,
    disabled: disabledModules.has(id),
  }), [localTimeouts, disabledModules])

  // ── render ─────────────────────────────────────────────────────────────────

  return (
    <div style={{
      flex: 1, display: 'flex', flexDirection: 'column',
      background: 'var(--app-bg-base, var(--bg-base))', overflow: 'hidden',
    }}>
      {/* header */}
      <div style={{
        padding: '18px clamp(16px, 3vw, 32px)',
        borderBottom: '1px solid var(--border)',
        display: 'flex', alignItems: 'center', gap: 14,
        flexWrap: 'wrap', flexShrink: 0,
      }}>
        <button type="button" onClick={onBack} style={{
          background: 'none', border: '1px solid var(--border)', borderRadius: 4,
          padding: '4px 10px', cursor: 'pointer', fontFamily: 'inherit',
          fontSize: 10, color: 'var(--text-secondary)', letterSpacing: '0.1em', flexShrink: 0,
        }}>← BACK</button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flex: '1 1 460px', minWidth: 0, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 9, letterSpacing: '0.3em', fontWeight: 500, color: 'var(--accent-teal)', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>
            EXECUTION PLAN
          </div>
          <div style={{ width: 1, height: 16, background: 'var(--border)', flexShrink: 0 }} />
          <div title={visibleTarget} style={{
            fontSize: 11, color: 'var(--accent-orange)', fontWeight: 500, letterSpacing: '0.05em',
            minWidth: 0, maxWidth: 'min(100%, 560px)',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>{visibleTarget}</div>
          <span style={{
            padding: '3px 10px', borderRadius: 100,
            background: 'rgba(0,200,204,0.08)', border: '1px solid rgba(0,200,204,0.25)',
            fontSize: 8, letterSpacing: '0.2em', color: 'var(--accent-teal)', textTransform: 'uppercase',
            whiteSpace: 'nowrap', flexShrink: 0,
          }}>{profile.toUpperCase()} MODE</span>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end', flex: '0 1 auto', alignItems: 'center' }}>
          {[
            { icon: '⏱', val: `~${estimatedMins} MIN` },
            { icon: '◈', val: `${runnableCount}/${totalModules} ACTIVE` },
            { icon: '⊘', val: `${disabledCount + blockedById.size} SKIPPED` },
          ].map(m => (
            <div key={m.val} style={{
              display: 'flex', alignItems: 'center', gap: 6, padding: '5px 14px', borderRadius: 100,
              border: '1px solid rgba(0,200,204,0.25)', background: 'rgba(0,200,204,0.05)',
            }}>
              <span style={{ fontSize: 10, color: 'var(--accent-teal)' }}>{m.icon}</span>
              <span style={{ fontSize: 9, letterSpacing: '0.15em', color: 'var(--accent-teal)', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{m.val}</span>
            </div>
          ))}
          {policyLoading && (
            <div style={{
              display: 'flex', alignItems: 'center', gap: 6, padding: '5px 14px', borderRadius: 100,
              border: '1px solid rgba(139,152,168,0.25)', background: 'rgba(139,152,168,0.05)',
            }}>
              <span style={{ fontSize: 8, color: 'var(--text-muted)', letterSpacing: '0.15em', textTransform: 'uppercase' }}>POLICY…</span>
            </div>
          )}

          {/* view mode toggle */}
          <div style={{ display: 'flex', borderRadius: 6, border: '1px solid var(--border)', overflow: 'hidden' }}>
            {([{ mode: 'list', label: '≡ LIST' }, { mode: 'wireframe', label: '◫ DAG' }] as const).map(({ mode, label }) => (
              <button key={mode} type="button" aria-pressed={viewMode === mode} onClick={() => setViewMode(mode)} style={{
                padding: '5px 10px', border: 'none', cursor: 'pointer', fontFamily: 'inherit',
                fontSize: 8, letterSpacing: '0.12em', textTransform: 'uppercase',
                background: viewMode === mode ? 'rgba(230,92,0,0.15)' : 'transparent',
                color: viewMode === mode ? 'var(--accent-orange)' : 'var(--text-muted)',
                transition: 'all 0.15s',
              }}>{label}</button>
            ))}
          </div>
        </div>
      </div>

      {/* content */}
      <div style={{
        flex: 1, overflowY: 'auto', overflowX: 'hidden',
        padding: viewMode === 'wireframe' ? '16px' : '28px clamp(16px, 3vw, 32px)',
        display: 'flex', flexDirection: 'column', gap: 22,
      }}>
        {/* decision gate card */}
        {viewMode === 'list' && plan && (
          <div style={{
            border: '1px solid rgba(0,200,204,0.14)', background: 'rgba(0,200,204,0.025)',
            borderRadius: 8, padding: '14px 16px',
            display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: 16,
          }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 8, letterSpacing: '0.22em', color: 'var(--accent-teal)', textTransform: 'uppercase', marginBottom: 8 }}>
                DECISION GATE
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-primary)', lineHeight: 1.45 }}>
                O plano foi reduzido para o caminho efetivo antes da execução.
              </div>
              <div style={{ marginTop: 8, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {plannerSignals.context.map(item => (
                  <span key={item} style={{
                    padding: '4px 8px', borderRadius: 100, border: '1px solid rgba(0,200,204,0.22)',
                    color: 'var(--accent-teal)', background: 'rgba(0,200,204,0.06)',
                    fontSize: 7, letterSpacing: '0.12em', textTransform: 'uppercase',
                  }}>{item}</span>
                ))}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(118px, 1fr))', gap: 8, minWidth: 0 }}>
              {[
                { label: 'Effective', value: `${runnableCount}/${totalModules}`, sub: 'modules', color: signalColor(plannerSignals.dependencyHealth) },
                { label: 'Avoided', value: plannerSignals.avoided, sub: 'skipped/blocked', color: plannerSignals.avoided > 0 ? 'var(--accent-orange)' : 'var(--text-primary)' },
                { label: 'Dependency', value: `${plannerSignals.dependencyHealth}%`, sub: 'health', color: signalColor(plannerSignals.dependencyHealth) },
                { label: 'Cost', value: estimatedMins ? `~${estimatedMins}m` : '—', sub: plannerSignals.costProfile, color: plannerSignals.aggressiveCount > 0 ? 'var(--accent-orange)' : 'var(--text-primary)' },
              ].map(item => (
                <div key={item.label} style={{
                  border: '1px solid var(--border)', background: 'var(--app-bg-surface, var(--bg-surface))', borderRadius: 6, padding: '9px 10px', minWidth: 0,
                }}>
                  <div style={{ fontSize: 16, color: item.color, lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>{item.value}</div>
                  <div style={{ marginTop: 5, fontSize: 7, color: 'var(--text-muted)', letterSpacing: '0.16em', textTransform: 'uppercase' }}>{item.label}</div>
                  <div style={{ marginTop: 2, fontSize: 7, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.sub}</div>
                </div>
              ))}
            </div>

            <div style={{
              gridColumn: '1 / -1', borderTop: '1px solid rgba(0,200,204,0.08)', paddingTop: 10,
              display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10,
            }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 7, color: 'var(--text-muted)', letterSpacing: '0.16em', textTransform: 'uppercase', marginBottom: 5 }}>Expected output DNA</div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  {(plannerSignals.outputTypes.length ? plannerSignals.outputTypes : ['no declared outputs']).map(item => (
                    <span key={item} style={{
                      padding: '3px 7px', borderRadius: 100, background: 'var(--app-bg-surface, var(--bg-surface))',
                      border: '1px solid var(--border)', color: 'var(--text-secondary)', fontSize: 7, letterSpacing: '0.08em',
                    }}>{item}</span>
                  ))}
                </div>
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 7, color: 'var(--text-muted)', letterSpacing: '0.16em', textTransform: 'uppercase', marginBottom: 5 }}>Preflight route</div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  {(plannerSignals.preconditions.length ? plannerSignals.preconditions : ['target context only']).map(item => (
                    <span key={item} style={{
                      padding: '3px 7px', borderRadius: 100, background: 'var(--app-bg-surface, var(--bg-surface))',
                      border: '1px solid var(--border)', color: 'var(--text-secondary)', fontSize: 7, letterSpacing: '0.08em',
                    }}>{item}</span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* DAG wireframe */}
        {viewMode === 'wireframe' && (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 8, letterSpacing: '0.2em', color: 'var(--text-muted)', textTransform: 'uppercase', paddingLeft: 4 }}>
              EXECUTION GRAPH — {stages.length} STAGES · {totalModules} MODULES
            </div>
            <div style={{ border: '1px solid rgba(0,200,204,0.1)', borderRadius: 6, background: 'rgba(0,200,204,0.02)', overflow: 'hidden', padding: 8 }}>
              <ScanDAGWireframe
                modules={orderedModules.map(m => ({
                  ...m,
                  stage: stages.findIndex(s => s.some(sm => sm.id === m.id)),
                  status: disabledModules.has(m.id) || blockedById.has(m.id) ? 'skipped' : 'pending',
                }))}
                width={640} height={380}
              />
            </div>
            <div style={{ display: 'flex', gap: 16, paddingLeft: 4 }}>
              {[
                { label: 'PASSIVE',    color: 'var(--accent-teal)' },
                { label: 'SAFE',       color: 'var(--accent-teal)' },
                { label: 'STANDARD',   color: 'var(--medium)' },
                { label: 'AGGRESSIVE', color: 'var(--accent-orange)' },
              ].map(({ label, color }) => (
                <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <div style={{ width: 6, height: 6, borderRadius: '50%', background: color }} />
                  <span style={{ fontSize: 7.5, color: 'var(--text-muted)', letterSpacing: '0.12em' }}>{label}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* LEGO LIST VIEW */}
        {viewMode === 'list' && stages.map((stage, si) => (
          <div key={si} style={{ minWidth: 0 }}>
            {/* stage header */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, minWidth: 0 }}>
              <span style={{
                width: 28, height: 28, borderRadius: 6, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                border: '1px solid rgba(230,92,0,0.3)', background: 'rgba(230,92,0,0.05)',
                color: 'var(--accent-orange)', fontSize: 9, fontWeight: 500, flexShrink: 0,
              }}>{String(si + 1).padStart(2, '0')}</span>
              <span style={{ fontSize: 8, letterSpacing: '0.22em', color: 'var(--text-muted)', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>
                Stage {si + 1}
              </span>
              <div style={{ height: 1, flex: 1, minWidth: 24, background: 'var(--border)' }} />
              <span style={{ fontSize: 8, letterSpacing: '0.14em', color: 'var(--text-muted)', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>
                {stage.length} modules
              </span>
              {customStages && (
                <span style={{ fontSize: 7, color: 'rgba(0,200,204,0.5)', letterSpacing: '0.1em', whiteSpace: 'nowrap' }}>
                  ✦ CUSTOM
                </span>
              )}
            </div>

            <StageFlowMap
              count={stage.length}
              activeSlot={dropTarget?.stage === si ? dropTarget.index : null}
              onDragOver={e => onStageDragOver(si, e)}
              onDrop={onDrop}
            >
              {stage.map((mod, mi) => {
                const colors = INTENSITY_COLORS[mod.intensity] ?? DEFAULT_INTENSITY_COLORS
                const block = blockedById.get(mod.id)
                const isUserDisabled = disabledModules.has(mod.id)
                const isDependencyBlocked = Boolean(block)
                const isInactive = isUserDisabled || isDependencyBlocked
                const hasCustomTimeout = localTimeouts[mod.id] != null
                const statusReason = isUserDisabled ? 'disabled by user' : block?.reason
                return (
                  <ModuleCard
                    key={mod.id}
                    mod={mod}
                    si={si}
                    mi={mi}
                    colors={colors}
                    isInactive={isInactive}
                    isUserDisabled={isUserDisabled}
                    isDependencyBlocked={isDependencyBlocked}
                    {...(statusReason ? { statusReason } : {})}
                    hasCustomTimeout={hasCustomTimeout}
                    onDragStart={onDragStart}
                    onDragOverCard={onCardDragOver}
                    onDragEnd={onDragEnd}
                    onToggle={toggleModule}
                    onOpenConfig={openConfig}
                  />
                )
              })}
            </StageFlowMap>
          </div>
        ))}

        {/* reset custom order */}
        {viewMode === 'list' && customStages && (
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <button
              type="button"
              onClick={() => setCustomStages(null)}
              style={{
                padding: '5px 16px', borderRadius: 100, cursor: 'pointer',
                background: 'transparent', border: '1px solid rgba(0,200,204,0.25)',
                fontFamily: 'inherit', fontSize: 7, letterSpacing: '0.18em',
                color: 'var(--accent-teal)', textTransform: 'uppercase',
              }}
            >↺ RESET TO DEFAULT ORDER</button>
          </div>
        )}

        {viewMode === 'list' && (policyError || blockedById.size > 0) && (
          <div style={{ marginTop: 2, paddingTop: 18, borderTop: '1px solid var(--border)' }}>
            <div style={{ fontSize: 8, letterSpacing: '0.2em', color: policyError ? 'var(--critical)' : 'var(--medium)', textTransform: 'uppercase', marginBottom: 10 }}>
              {policyError ? 'POLICY PREVIEW FAILED' : 'DEPENDENCY BLOCKS'}
            </div>
            {policyError ? (
              <div style={{ fontSize: 9, color: 'var(--critical)' }}>{policyError}</div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: 8 }}>
                {Array.from(blockedById.values()).map(block => (
                  <div key={block.module_id} style={{ border: '1px solid var(--border)', borderRadius: 7, padding: '8px 10px', background: 'var(--app-bg-surface, var(--bg-surface))', minWidth: 0 }}>
                    <div style={{ fontSize: 9, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {moduleById.get(block.module_id)?.name ?? block.module_id}
                    </div>
                    <div style={{ marginTop: 3, fontSize: 8, color: 'var(--medium)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{block.reason}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {viewMode === 'list' && blockedModules.length > 0 && (
          <div style={{ marginTop: 6, paddingTop: 20, borderTop: '1px solid var(--border)' }}>
            <div style={{ fontSize: 8, letterSpacing: '0.2em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 10 }}>
              DISABLED BY POLICY
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {blockedModules.map(m => (
                <span key={m} style={{
                  padding: '4px 12px', borderRadius: 100, background: 'var(--app-bg-muted, var(--bg-muted))',
                  border: '1px solid var(--border)', fontSize: 9, color: 'var(--text-muted)',
                  textDecoration: 'line-through', letterSpacing: '0.05em',
                }}>{m}</span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* footer */}
      <div style={{
        padding: '16px clamp(16px, 3vw, 32px)', borderTop: '1px solid var(--border)',
        display: 'flex', gap: 12, justifyContent: 'flex-end', flexWrap: 'wrap',
        flexShrink: 0, background: 'var(--app-bg-surface, var(--bg-surface))',
      }}>
        <button type="button" onClick={onBack} style={{
          padding: '10px 24px', borderRadius: 100, background: 'none',
          border: '1px solid var(--border-active)', cursor: 'pointer', fontFamily: 'inherit',
          fontSize: 10, letterSpacing: '0.2em', color: 'var(--text-secondary)', textTransform: 'uppercase',
          transition: 'all 0.15s',
        }}>EDIT PLAN</button>
        {onSaveDefaultDisabledModules && (
          <button type="button" onClick={() => onSaveDefaultDisabledModules(selectedDisabledModules)} style={{
            padding: '10px 20px', borderRadius: 100, background: 'transparent',
            border: '1px solid rgba(0,200,204,0.28)', cursor: 'pointer', fontFamily: 'inherit',
            fontSize: 10, letterSpacing: '0.18em', color: 'var(--accent-teal)', textTransform: 'uppercase',
            transition: 'all 0.15s',
          }}>SAVE DEFAULT</button>
        )}
        <button
          type="button"
          disabled={runnableCount === 0}
          className={runnableCount > 0 ? 'analyze-btn' : ''}
          onClick={() => onStart(selectedDisabledModules, activeStageIds)}
          style={{
            padding: '10px 32px', borderRadius: 100,
            background: runnableCount > 0 ? 'var(--accent-orange)' : 'var(--app-bg-muted, var(--bg-muted))',
            border: 'none', cursor: runnableCount > 0 ? 'pointer' : 'not-allowed',
            fontFamily: 'inherit', fontSize: 10, letterSpacing: '0.25em', fontWeight: 500,
            color: runnableCount > 0 ? '#fff' : 'var(--text-muted)', textTransform: 'uppercase',
            transition: 'all 0.2s',
          }}
        >INITIATE SCAN</button>
      </div>

      {/* module config panel (lego config window) */}
      <ModuleConfigPanel
        module={configTarget}
        config={configTarget ? configForModule(configTarget.id) : { timeoutSec: null, disabled: false }}
        onUpdate={handleConfigUpdate}
        onClose={() => setConfigTarget(null)}
      />
    </div>
  )
}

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

function ModuleCard({
  mod, si, mi, colors, isInactive, isUserDisabled, isDependencyBlocked,
  statusReason, hasCustomTimeout, onDragStart, onDragOverCard, onDragEnd, onToggle, onOpenConfig,
}: ModuleCardProps) {
  const [dragging, setDragging] = useState(false)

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
        title="Configurar módulo"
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
        {mod.requiresApproval && (
          <span style={{ fontSize: 10, color: 'var(--accent-orange)', flexShrink: 0 }}>⚿</span>
        )}
        {hasCustomTimeout && (
          <span title="Timeout customizado" style={{ fontSize: 8, color: 'rgba(0,200,204,0.6)', flexShrink: 0 }}>⏱</span>
        )}

        <span style={{
          padding: '3px 8px', borderRadius: 100,
          background: colors.bg, border: `1px solid ${colors.border}`,
          fontSize: 7, letterSpacing: '0.15em', color: colors.text,
          textTransform: 'uppercase', fontWeight: 500, whiteSpace: 'nowrap', flexShrink: 0,
        }}>{mod.intensity}</span>

        <button
          type="button"
          title={isDependencyBlocked ? 'Blocked by dependency' : isUserDisabled ? 'Enable module' : 'Disable module'}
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
        >{isDependencyBlocked ? 'BLOCKED' : isUserDisabled ? 'DISABLED' : 'SKIP'}</button>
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

function StageFlowMap({ count, activeSlot, onDragOver, onDrop, children }: StageFlowMapProps) {
  const ref = useRef<HTMLDivElement | null>(null)
  const [columns, setColumns] = useState(1)

  useEffect(() => {
    const node = ref.current
    if (!node) return

    const updateColumns = () => {
      setColumns(node.clientWidth >= 980 && count > 1 ? 2 : 1)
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
