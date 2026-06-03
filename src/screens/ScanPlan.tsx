import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ScanDAGWireframe } from '../components/orbit/ScanDAGWireframe'
import { ModuleConfigPanel, type ModuleConfig } from '../components/orbit/ModuleConfigPanel'
import { ModuleCard, StageFlowMap } from '../components/orbit/ScanPlanStageFlow'
import {
  formatTauriError,
  orbit,
  type BlockedModulePreview,
  type ModulePolicyPreview,
  type ModuleRuntimeSettings,
  type ModuleSettingsSchema,
  type ScanPlanPreview,
} from '../lib/tauri'
import {
  DEFAULT_INTENSITY_COLORS,
  INTENSITY_COLORS,
  intensityLabel,
  isModule,
  moveModuleInStageIds,
  normalizePlanStageIds,
  sameStageIds,
  signalColor,
  targetContext,
  type DragState,
  type Module,
} from './scanPlanModel'
import { logEvent } from '../lib/logger'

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

function compactHash(value?: string) {
  if (!value) return '—'
  return value.length > 12 ? value.slice(0, 12) : value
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
  const { t } = useTranslation('scan')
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
  const [settingsSchemas, setSettingsSchemas] = useState<Record<string, ModuleSettingsSchema>>({})
  const [runtimeSettings, setRuntimeSettings] = useState<Record<string, ModuleRuntimeSettings>>({})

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

  useEffect(() => {
    if (!plan?.scan_id) {
      setSettingsSchemas({})
      setRuntimeSettings({})
      return
    }
    let cancelled = false
    Promise.all([orbit.getModuleSettingsSchema(), orbit.getModuleSettings()])
      .then(([schemas, settings]) => {
        if (cancelled) return
        setSettingsSchemas(Object.fromEntries(schemas.map(schema => [schema.module_id, schema])))
        setRuntimeSettings(settings)
      })
      .catch(err => {
        if (!cancelled) {
          logEvent('warn', 'scan_plan.module_settings_unavailable', {
            error: formatTauriError(err),
            scanId: plan.scan_id,
          })
        }
      })
    return () => { cancelled = true }
  }, [plan?.scan_id])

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
  const planTrace = plan?.trace
  const showPlanTrace = Boolean(planTrace?.plan_hash || planTrace?.decision_reason || planTrace?.planner_version)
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

  function handleRuntimeSettingsUpdate(moduleId: string, nextSettings: ModuleRuntimeSettings) {
    setRuntimeSettings(prev => ({ ...prev, [moduleId]: nextSettings }))
    orbit.setModuleSettings(moduleId, nextSettings).catch(err => {
      logEvent('warn', 'scan_plan.module_settings_save_failed', {
        error: formatTauriError(err),
        moduleId,
        scanId: plan?.scan_id,
      })
    })
  }

  const configForModule = useCallback((id: string): ModuleConfig => ({
    timeoutSec: localTimeouts[id] ?? null,
    disabled: disabledModules.has(id),
  }), [localTimeouts, disabledModules])

  // ── render ─────────────────────────────────────────────────────────────────

  return (
    <div className="app-screen-surface" style={{
      flex: 1, display: 'flex', flexDirection: 'column',
      overflow: 'hidden',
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
        }}>← {t('plan.back')}</button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flex: '1 1 460px', minWidth: 0, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 9, letterSpacing: '0.3em', fontWeight: 500, color: 'var(--accent-teal)', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>
            {t('plan.title')}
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
          }}>{t('plan.mode', { profile: profile.toUpperCase() })}</span>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end', flex: '0 1 auto', alignItems: 'center' }}>
          {[
            { icon: '⏱', val: t('plan.summaryMinutes', { minutes: estimatedMins }) },
            { icon: '◈', val: t('plan.summaryActive', { active: runnableCount, total: totalModules }) },
            { icon: '⊘', val: t('plan.summarySkipped', { count: disabledCount + blockedById.size }) },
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
              <span style={{ fontSize: 8, color: 'var(--text-muted)', letterSpacing: '0.15em', textTransform: 'uppercase' }}>{t('plan.policyLoading')}</span>
            </div>
          )}

          {/* view mode toggle */}
          <div style={{ display: 'flex', borderRadius: 6, border: '1px solid var(--border)', overflow: 'hidden' }}>
            {([{ mode: 'list', label: t('plan.viewList') }, { mode: 'wireframe', label: t('plan.viewDag') }] as const).map(({ mode, label }) => (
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
                {t('plan.decisionGate')}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-primary)', lineHeight: 1.45 }}>
                {t('plan.decisionGateDesc')}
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
                { label: t('plan.signals.effective'), value: `${runnableCount}/${totalModules}`, sub: t('plan.signals.modules'), color: signalColor(plannerSignals.dependencyHealth) },
                { label: t('plan.signals.avoided'), value: plannerSignals.avoided, sub: t('plan.signals.skippedBlocked'), color: plannerSignals.avoided > 0 ? 'var(--accent-orange)' : 'var(--text-primary)' },
                { label: t('plan.signals.dependency'), value: `${plannerSignals.dependencyHealth}%`, sub: t('plan.signals.health'), color: signalColor(plannerSignals.dependencyHealth) },
                { label: t('plan.signals.cost'), value: estimatedMins ? `~${estimatedMins}m` : '—', sub: plannerSignals.costProfile, color: plannerSignals.aggressiveCount > 0 ? 'var(--accent-orange)' : 'var(--text-primary)' },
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
                <div style={{ fontSize: 7, color: 'var(--text-muted)', letterSpacing: '0.16em', textTransform: 'uppercase', marginBottom: 5 }}>{t('plan.expectedOutput')}</div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  {(plannerSignals.outputTypes.length ? plannerSignals.outputTypes : [t('plan.noDeclaredOutputs')]).map(item => (
                    <span key={item} style={{
                      padding: '3px 7px', borderRadius: 100, background: 'var(--app-bg-surface, var(--bg-surface))',
                      border: '1px solid var(--border)', color: 'var(--text-secondary)', fontSize: 7, letterSpacing: '0.08em',
                    }}>{item}</span>
                  ))}
                </div>
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 7, color: 'var(--text-muted)', letterSpacing: '0.16em', textTransform: 'uppercase', marginBottom: 5 }}>{t('plan.preflightRoute')}</div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  {(plannerSignals.preconditions.length ? plannerSignals.preconditions : [t('plan.targetContextOnly')]).map(item => (
                    <span key={item} style={{
                      padding: '3px 7px', borderRadius: 100, background: 'var(--app-bg-surface, var(--bg-surface))',
                      border: '1px solid var(--border)', color: 'var(--text-secondary)', fontSize: 7, letterSpacing: '0.08em',
                    }}>{item}</span>
                  ))}
                </div>
              </div>
              {showPlanTrace && (
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 7, color: 'var(--text-muted)', letterSpacing: '0.16em', textTransform: 'uppercase', marginBottom: 5 }}>PLAN TRACE</div>
                  <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                    {[
                      planTrace?.planner_version || 'planner n/a',
                      planTrace?.policy_version || 'policy n/a',
                      planTrace?.cache_hit ? 'cache hit' : 'cache miss',
                      `hash ${compactHash(planTrace?.plan_hash)}`,
                      planTrace?.confidence ? `${planTrace.confidence}% conf` : 'conf n/a',
                    ].map(item => (
                      <span key={item} style={{
                        padding: '3px 7px', borderRadius: 100, background: 'var(--app-bg-surface, var(--bg-surface))',
                        border: '1px solid var(--border)', color: 'var(--text-secondary)', fontSize: 7, letterSpacing: '0.08em',
                      }}>{item}</span>
                    ))}
                  </div>
                  {planTrace?.decision_reason && (
                    <div style={{
                      marginTop: 6, color: 'var(--text-secondary)', fontSize: 8, lineHeight: 1.45,
                      overflow: 'hidden', textOverflow: 'ellipsis',
                    }}>
                      {planTrace.decision_reason}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* DAG wireframe */}
        {viewMode === 'wireframe' && (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 8, letterSpacing: '0.2em', color: 'var(--text-muted)', textTransform: 'uppercase', paddingLeft: 4 }}>
              {t('plan.executionGraph', { stages: stages.length, modules: totalModules })}
            </div>
            <div style={{
              border: '1px solid rgba(0,200,204,0.1)',
              borderRadius: 6,
              background: 'rgba(0,200,204,0.02)',
              overflow: 'hidden',
              padding: 8,
              width: '100%',
              height: 'clamp(380px, calc(100vh - 300px), 680px)',
              minHeight: 360,
            }}>
              <ScanDAGWireframe
                modules={orderedModules.map(m => ({
                  ...m,
                  stage: stages.findIndex(s => s.some(sm => sm.id === m.id)),
                  status: disabledModules.has(m.id) || blockedById.has(m.id) ? 'skipped' : 'pending',
                }))}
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
                {t('plan.stageNumber', { stage: si + 1 })}
              </span>
              <div style={{ height: 1, flex: 1, minWidth: 24, background: 'var(--border)' }} />
              <span style={{ fontSize: 8, letterSpacing: '0.14em', color: 'var(--text-muted)', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>
                {t('plan.moduleCount', { count: stage.length })}
              </span>
              {customStages && (
                <span style={{ fontSize: 7, color: 'rgba(0,200,204,0.5)', letterSpacing: '0.1em', whiteSpace: 'nowrap' }}>
                  ✦ {t('plan.custom')}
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
                const statusReason = isUserDisabled ? t('plan.disabledByUser') : block?.reason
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
            >↺ {t('plan.resetDefaultOrder')}</button>
          </div>
        )}

        {viewMode === 'list' && (policyError || blockedById.size > 0) && (
          <div style={{ marginTop: 2, paddingTop: 18, borderTop: '1px solid var(--border)' }}>
            <div style={{ fontSize: 8, letterSpacing: '0.2em', color: policyError ? 'var(--critical)' : 'var(--medium)', textTransform: 'uppercase', marginBottom: 10 }}>
              {policyError ? t('plan.policyPreviewFailed') : t('plan.dependencyBlocks')}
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
              {t('plan.disabledByPolicy')}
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
        }}>{t('plan.editPlan')}</button>
        {onSaveDefaultDisabledModules && (
          <button type="button" onClick={() => onSaveDefaultDisabledModules(selectedDisabledModules)} style={{
            padding: '10px 20px', borderRadius: 100, background: 'transparent',
            border: '1px solid rgba(0,200,204,0.28)', cursor: 'pointer', fontFamily: 'inherit',
            fontSize: 10, letterSpacing: '0.18em', color: 'var(--accent-teal)', textTransform: 'uppercase',
            transition: 'all 0.15s',
          }}>{t('plan.saveDefault')}</button>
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
        >{t('plan.initiateScan')}</button>
      </div>

      {/* module config panel (lego config window) */}
      <ModuleConfigPanel
        module={configTarget}
        config={configTarget ? configForModule(configTarget.id) : { timeoutSec: null, disabled: false }}
        settingsSchema={configTarget ? settingsSchemas[configTarget.id] : undefined}
        runtimeSettings={configTarget ? runtimeSettings[configTarget.id] : undefined}
        onUpdate={handleConfigUpdate}
        onUpdateRuntimeSettings={configTarget ? next => handleRuntimeSettingsUpdate(configTarget.id, next) : undefined}
        onClose={() => setConfigTarget(null)}
      />
    </div>
  )
}
