export interface Module {
  id: string
  name: string
  category: string
  intensity: 'PASSIVE' | 'SAFE' | 'STANDARD' | 'AGGRESSIVE'
  dependsOn: string[]
  produces: string[]
  preconditions: string[]
  description: string
  inputTypes: string[]
  outputTypes: string[]
  gates: string[]
  isNative: boolean
  requiresApproval: boolean
}

export interface DragState {
  moduleId: string
}

export function isModule(value: Module | undefined): value is Module {
  return value !== undefined
}

export function intensityLabel(value: string): Module['intensity'] {
  const v = value.toUpperCase()
  if (v === 'PASSIVE' || v === 'SAFE' || v === 'STANDARD' || v === 'AGGRESSIVE') return v
  if (value === 'safe_active') return 'SAFE'
  return 'STANDARD'
}

export const INTENSITY_COLORS: Record<string, { bg: string; text: string; border: string }> = {
  PASSIVE:    { bg: 'rgba(0,200,204,0.08)',  text: 'var(--accent-teal)',   border: 'rgba(0,200,204,0.3)' },
  SAFE:       { bg: 'rgba(0,200,204,0.08)',  text: 'var(--accent-teal)',   border: 'rgba(0,200,204,0.3)' },
  STANDARD:   { bg: 'rgba(245,166,35,0.08)', text: 'var(--medium)',        border: 'rgba(245,166,35,0.3)' },
  AGGRESSIVE: { bg: 'rgba(230,92,0,0.1)',    text: 'var(--accent-orange)', border: 'rgba(230,92,0,0.4)' },
}

export const DEFAULT_INTENSITY_COLORS = INTENSITY_COLORS.STANDARD ?? {
  bg: 'rgba(245,166,35,0.08)',
  text: 'var(--medium)',
  border: 'rgba(245,166,35,0.3)',
}

export const CAT_ICONS: Record<string, string> = {
  'SUBDOMAIN DISCOVERY': '◉',
  'DNS RESOLUTION':      '◈',
  'PORT SCANNING':       '▣',
  'WEB PROBING':         '⬡',
  'VULN DETECTION':      '⚑',
  'WEB CRAWLING':        '⌖',
}

export function signalColor(score: number) {
  if (score >= 75) return 'var(--accent-teal)'
  if (score >= 45) return 'var(--medium)'
  return 'var(--critical)'
}

export function targetContext(type?: string) {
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

const CANONICAL_MIN_STAGE_INDEX: Record<string, number> = {
  'web.waybackurls': 1,
  'web.paramspider': 1,
}

export function normalizePlanStageIds(stages: string[][], moduleById: Map<string, Module>): string[][] {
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

export function moveModuleInStageIds(stageIds: string[][], moduleId: string, toStage: number, toIndex: number): string[][] {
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

export function sameStageIds(a: string[][], b: string[][]) {
  if (a.length !== b.length) return false
  return a.every((stage, si) =>
    stage.length === (b[si]?.length ?? -1) && stage.every((id, mi) => id === b[si]?.[mi])
  )
}
