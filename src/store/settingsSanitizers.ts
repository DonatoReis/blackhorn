export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function cleanHex(value: unknown, fallback: string) {
  if (typeof value !== 'string') return fallback
  return /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback
}

export function cleanNumber(value: unknown, fallback: number, min: number, max: number) {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return fallback
  return Math.min(max, Math.max(min, numeric))
}

export function cleanBool(value: unknown, fallback: boolean) {
  return typeof value === 'boolean' ? value : fallback
}

export function cleanStringList(value: unknown, fallback: string[] = []) {
  if (!Array.isArray(value)) return [...fallback]
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const clean = item.trim()
    if (!clean || seen.has(clean)) continue
    seen.add(clean)
    out.push(clean)
  }
  return out
}
