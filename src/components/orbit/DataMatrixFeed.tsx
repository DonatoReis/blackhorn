import { useDeferredValue, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useDocumentVisible } from '../../hooks/useDocumentVisible'
import { useVisualEffectsEnabled } from '../../hooks/useVisualEffectsEnabled'

interface MatrixEvent {
  module_id: string
  preview: string
  ts: number
}

interface DataCell {
  id: number
  value: string
  highlight: boolean
  type: 'normal' | 'alert' | 'finding' | 'dim'
  tooltip?: string
}

interface MatrixRow {
  id: string
  cells: DataCell[]
  timestamp: string
  module: string
  preview: string
}

interface DataMatrixFeedProps {
  events: MatrixEvent[]
  active: boolean
}

const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789@#$%&*'
const COLS = 18
const MAX_ROWS = 1500
const MAX_SEEN_EVENTS = MAX_ROWS * 2
const MAX_QUEUE_ROWS = MAX_ROWS
const ANIMATED_ROWS = 36
const ROW_HEIGHT = 19
const ROW_OVERSCAN = 10
const DRAIN_BATCH_ACTIVE = 3
const DRAIN_BATCH_IDLE = 8

function randomChar() {
  return CHARS[Math.floor(Math.random() * CHARS.length)] ?? 'X'
}

function seedFromString(value: string) {
  let hash = 2166136261
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function mulberry32(seed: number) {
  return () => {
    let t = seed += 0x6D2B79F5
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function seededRandom(seed: string, salt: number) {
  return mulberry32(seedFromString(`${seed}:${salt}`))()
}

function shuffledRevealSlots(rowId: string) {
  const order = Array.from({ length: COLS }, (_, i) => i)
  const rand = mulberry32(seedFromString(rowId))
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    const current = order[i]
    const swap = order[j]
    if (current == null || swap == null) continue
    order[i] = swap
    order[j] = current
  }

  const slots = Array.from({ length: COLS }, () => 0)
  order.forEach((colIdx, slot) => {
    slots[colIdx] = slot
  })
  return slots
}

function stableCipher(rowId: string, colIdx: number) {
  let hash = colIdx * 17
  for (let i = 0; i < rowId.length; i++) {
    hash = (hash + rowId.charCodeAt(i) * (i + 3)) % CHARS.length
  }
  return CHARS[hash % CHARS.length]
}

function eventKey(event: MatrixEvent) {
  return `${event.ts}:${event.module_id}:${event.preview}`
}

function formatMatrixTime(ts: number) {
  if (!Number.isFinite(ts)) return '--:--:--'
  return new Date(ts).toLocaleTimeString('pt-BR', { hour12: false })
}

function encodedPayload(value: string) {
  const cleaned = value
    .replace(/^https?:\/\//i, '')
    .toUpperCase()
    .replace(/[^A-Z0-9@#$%&*]/g, '')

  if (cleaned.length > 0) return cleaned
  return Array.from({ length: COLS }).map(randomChar).join('')
}

function makeMatrixRow(event: MatrixEvent): MatrixRow {
  const value = event.preview || 'SIGNAL'
  const lower = value.toLowerCase()
  const isAlert = value.includes('[critical]') || value.includes('[CRITICAL]') || lower.includes('vuln')
  const isFinding = value.startsWith('[') || lower.includes('finding')
  const encoded = encodedPayload(value)

  const cells: DataCell[] = Array.from({ length: COLS }).map((_, i) => {
    const type: DataCell['type'] = isAlert
      ? 'alert'
      : isFinding
        ? 'finding'
        : i >= encoded.length
          ? 'dim'
          : 'normal'

    return {
      id: i,
      value: encoded[i % encoded.length] ?? randomChar(),
      highlight: isAlert || isFinding,
      type,
      ...(i === 0 ? { tooltip: value } : {}),
    }
  })

  return {
    id: eventKey(event),
    cells,
    timestamp: formatMatrixTime(event.ts),
    module: event.module_id.split('.').pop()?.toUpperCase().slice(0, 10) ?? 'SYS',
    preview: value,
  }
}

function pruneSeenEvents(seen: Set<string>) {
  while (seen.size > MAX_SEEN_EVENTS) {
    const oldest = seen.values().next().value
    if (!oldest) break
    seen.delete(oldest)
  }
}

function appendBoundedQueue(queue: MatrixRow[], incoming: MatrixRow[]) {
  if (incoming.length === 0) return queue
  queue.push(...incoming)
  if (queue.length > MAX_QUEUE_ROWS) {
    queue.splice(0, queue.length - MAX_QUEUE_ROWS)
  }
  return queue
}

const CELL_COLORS: Record<DataCell['type'], string> = {
  normal:  'rgba(0,200,204,0.48)',
  alert:   'var(--critical)',
  finding: 'var(--accent-orange)',
  dim:     'rgba(0,200,204,0.12)',
}

const HIGHLIGHT_COLORS: Record<DataCell['type'], string> = {
  normal:  'rgba(0,200,204,0.9)',
  alert:   'var(--critical)',
  finding: 'var(--accent-orange)',
  dim:     'rgba(0,200,204,0.25)',
}

function MatrixLine({ row, active, paused, animate, cipherTick }: {
  row: MatrixRow
  active: boolean
  paused: boolean
  animate: boolean
  cipherTick: number
}) {
  const revealSlots = shuffledRevealSlots(row.id)
  const [progress, setProgress] = useState(() => animate ? 0 : COLS)

  useEffect(() => {
    setProgress(animate ? 0 : COLS)
  }, [animate, row.id])

  useEffect(() => {
    if (!animate || paused || progress >= COLS) return
    const delay = Math.round((active ? 70 : 130) + seededRandom(row.id, progress) * 120)
    const reveal = window.setTimeout(() => {
      setProgress(v => Math.min(COLS, v + 1))
    }, delay)
    return () => window.clearTimeout(reveal)
  }, [active, animate, paused, progress, row.id])

  return (
    <div
      className={animate ? "animate-fade-in-up" : undefined}
      style={{
        padding: '2.5px 16px',
        display: 'grid',
        gridTemplateColumns: `64px 72px repeat(${COLS}, 1fr)`,
        gap: 2,
        alignItems: 'center',
        background: row.cells.some(c => c.type === 'alert')
          ? 'rgba(255,59,48,0.04)'
          : row.cells.some(c => c.type === 'finding')
            ? 'rgba(230,92,0,0.04)'
            : 'transparent',
        borderLeft: row.cells.some(c => c.type === 'alert')
          ? '2px solid rgba(255,59,48,0.5)'
          : row.cells.some(c => c.type === 'finding')
            ? '2px solid rgba(230,92,0,0.4)'
            : '2px solid transparent',
      }}
    >
      <span style={{ fontSize: 7.5, color: 'rgba(0,200,204,0.3)', fontVariantNumeric: 'tabular-nums' }}>
        {row.timestamp}
      </span>
      <span
        title={row.preview}
        style={{
          fontSize: 7, color: 'rgba(0,200,204,0.5)',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          letterSpacing: '0.05em',
        }}
      >
        {row.module}
      </span>

      {row.cells.map((cell, colIdx) => {
        const revealSlot = revealSlots[colIdx] ?? colIdx
        const isRevealed = !animate || revealSlot < progress
        const isCursor = animate && !isRevealed && revealSlot === progress
        const isNearCursor = animate && !isRevealed && revealSlot - progress <= 3 && revealSlot - progress >= 0
        const color = cell.highlight
          ? HIGHLIGHT_COLORS[cell.type]
          : CELL_COLORS[cell.type]
        const shouldFlicker = isCursor || (isNearCursor && seededRandom(row.id, colIdx + cipherTick) > 0.45)
        const displayedValue = isRevealed
          ? cell.value
          : shouldFlicker
            ? CHARS[Math.floor(seededRandom(row.id, colIdx * 97 + cipherTick) * CHARS.length) % CHARS.length]
            : stableCipher(row.id, colIdx)

        return (
          <span
            key={cell.id}
            title={cell.tooltip}
            style={{
              fontSize: 8, textAlign: 'center',
              color: isCursor
                ? 'var(--text-primary)'
                : isRevealed
                  ? color
                  : 'rgba(0,200,204,0.12)',
              background: cell.highlight && isRevealed
                ? cell.type === 'alert'
                  ? 'rgba(255,59,48,0.18)'
                  : cell.type === 'finding'
                    ? 'rgba(230,92,0,0.18)'
                    : 'rgba(0,200,204,0.08)'
                : isCursor ? 'var(--app-bg-elevated, var(--bg-elevated))' : 'transparent',
              borderRadius: 1,
              transition: 'color 0.16s, background 0.16s',
              cursor: cell.tooltip ? 'help' : 'default',
              fontWeight: cell.highlight && isRevealed ? 700 : 400,
              letterSpacing: 0,
              lineHeight: '14px',
            }}
          >
            {displayedValue}
          </span>
        )
      })}
    </div>
  )
}

export function DataMatrixFeed({ events, active }: DataMatrixFeedProps) {
  const { t } = useTranslation('scan')
  const documentVisible = useDocumentVisible()
  const visualEffectsEnabled = useVisualEffectsEnabled()
  const [rows, setRows] = useState<MatrixRow[]>([])
  const [follow, setFollow] = useState(true)
  const [paused, setPaused] = useState(false)
  const [query, setQuery] = useState('')
  const [moduleFilter, setModuleFilter] = useState('all')
  const [kindFilter, setKindFilter] = useState<'all' | 'normal' | 'finding' | 'alert'>('all')
  const [cipherTick, setCipherTick] = useState(0)
  const deferredQuery = useDeferredValue(query)
  const containerRef = useRef<HTMLDivElement>(null)
  const seenEvents = useRef<Set<string>>(new Set())
  const queueRef = useRef<MatrixRow[]>([])
  const drainTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const scrollFrameRef = useRef<number | null>(null)
  const autoScrollFrameRef = useRef<number | null>(null)
  const followScrollFrameRef = useRef<number | null>(null)
  const pausedRef = useRef(false)
  const autoScrollRef = useRef(false)
  const [viewport, setViewport] = useState({ scrollTop: 0, height: 320 })

  useEffect(() => {
    pausedRef.current = paused
  }, [paused])

  const matrixAnimating = active && !paused && follow && documentVisible && visualEffectsEnabled && rows.length > 0

  useEffect(() => {
    if (!matrixAnimating) return
    const id = setInterval(() => {
      setCipherTick(t => (t + 1) % 10_000)
    }, 260)
    return () => clearInterval(id)
  }, [matrixAnimating])

  function clearDrainTimer() {
    if (!drainTimer.current) return
    clearTimeout(drainTimer.current)
    drainTimer.current = null
  }

  function startDrainTimer() {
    if (drainTimer.current != null || !documentVisible) return
    const scheduleNext = () => {
      drainTimer.current = setTimeout(drainQueue, active ? 145 : 260)
    }
    const drainQueue = () => {
      drainTimer.current = null
      if (!documentVisible || pausedRef.current) return
      if (queueRef.current.length === 0) {
        return
      }
      const batchSize = active ? DRAIN_BATCH_ACTIVE : DRAIN_BATCH_IDLE
      const nextRows = queueRef.current.splice(0, batchSize)
      setRows(prev => [...prev, ...nextRows].slice(-MAX_ROWS))
      if (queueRef.current.length > 0) scheduleNext()
    }
    scheduleNext()
  }

  const standbyRows: MatrixRow[] = Array.from({ length: 10 }).map((_, i) => ({
    id: `standby-${i}`,
    cells: Array.from({ length: COLS }).map((_, j) => ({
      id: j,
      value: randomChar(),
      highlight: false,
      type: 'dim' as const,
    })),
    timestamp: '--:--:--',
    module: t('progress.matrix.standby'),
    preview: t('progress.matrix.waitingEvents'),
  }))

  useEffect(() => {
    const boundedEvents = events.length > MAX_SEEN_EVENTS ? events.slice(-MAX_SEEN_EVENTS) : events
    const incoming = boundedEvents
      .slice()
      .sort((a, b) => a.ts - b.ts)
      .map(makeMatrixRow)
      .filter(row => {
        if (seenEvents.current.has(row.id)) return false
        seenEvents.current.add(row.id)
        return true
      })

    if (incoming.length === 0) return
    pruneSeenEvents(seenEvents.current)
    appendBoundedQueue(queueRef.current, incoming)
    startDrainTimer()
  }, [events])

  useEffect(() => {
    if (!documentVisible) {
      clearDrainTimer()
      return
    }
    if (!paused && queueRef.current.length > 0) startDrainTimer()
  }, [documentVisible, paused])

  useEffect(() => () => {
    clearDrainTimer()
  }, [])

  function scrollToBottom() {
    const el = containerRef.current
    if (!el) return
    if (autoScrollFrameRef.current != null) {
      window.cancelAnimationFrame(autoScrollFrameRef.current)
      autoScrollFrameRef.current = null
    }
    autoScrollRef.current = true
    el.scrollTop = el.scrollHeight
    autoScrollFrameRef.current = window.requestAnimationFrame(() => {
      autoScrollFrameRef.current = null
      autoScrollRef.current = false
    })
  }

  function scheduleScrollToBottom() {
    if (followScrollFrameRef.current != null) {
      window.cancelAnimationFrame(followScrollFrameRef.current)
    }
    followScrollFrameRef.current = window.requestAnimationFrame(() => {
      followScrollFrameRef.current = null
      scrollToBottom()
    })
  }

  useEffect(() => {
    if (!follow) return
    scheduleScrollToBottom()
    return () => {
      if (followScrollFrameRef.current != null) {
        window.cancelAnimationFrame(followScrollFrameRef.current)
        followScrollFrameRef.current = null
      }
    }
  }, [follow, rows.length])

  function handleMatrixScroll() {
    if (autoScrollRef.current) return
    const el = containerRef.current
    if (!el) return
    if (scrollFrameRef.current == null) {
      scrollFrameRef.current = window.requestAnimationFrame(() => {
        scrollFrameRef.current = null
        const current = containerRef.current
        if (!current) return
        setViewport(prev => {
          if (Math.abs(prev.scrollTop - current.scrollTop) < ROW_HEIGHT && prev.height === current.clientHeight) return prev
          return { scrollTop: current.scrollTop, height: current.clientHeight }
        })
      })
    }
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    if (distanceFromBottom > 28 && follow) setFollow(false)
    if (distanceFromBottom <= 8 && !follow) setFollow(true)
  }

  useEffect(() => () => {
    if (scrollFrameRef.current != null) window.cancelAnimationFrame(scrollFrameRef.current)
    if (autoScrollFrameRef.current != null) window.cancelAnimationFrame(autoScrollFrameRef.current)
    if (followScrollFrameRef.current != null) window.cancelAnimationFrame(followScrollFrameRef.current)
  }, [])

  const modules = Array.from(new Set(rows.map(row => row.module))).sort()
  const needle = deferredQuery.trim().toLowerCase()
  const filteredRows = rows.filter(row => {
    const kind = row.cells.some(c => c.type === 'alert')
      ? 'alert'
      : row.cells.some(c => c.type === 'finding')
        ? 'finding'
        : 'normal'
    if (moduleFilter !== 'all' && row.module !== moduleFilter) return false
    if (kindFilter !== 'all' && kind !== kindFilter) return false
    if (needle && !`${row.module} ${row.preview} ${row.timestamp}`.toLowerCase().includes(needle)) return false
    return true
  })
  const displayRows = rows.length > 0 ? filteredRows : standbyRows
  const virtualStart = Math.max(0, Math.floor(viewport.scrollTop / ROW_HEIGHT) - ROW_OVERSCAN)
  const virtualVisible = Math.ceil(viewport.height / ROW_HEIGHT) + ROW_OVERSCAN * 2
  const virtualEnd = Math.min(displayRows.length, virtualStart + virtualVisible)
  const virtualRows = {
    start: virtualStart,
    end: virtualEnd,
    topPad: virtualStart * ROW_HEIGHT,
    bottomPad: Math.max(0, (displayRows.length - virtualEnd) * ROW_HEIGHT),
    rows: displayRows.slice(virtualStart, virtualEnd),
  }

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    setViewport({ scrollTop: el.scrollTop, height: el.clientHeight })
  }, [displayRows.length])

  function exportVisibleRows() {
    const payload = JSON.stringify(filteredRows.map(row => ({
      timestamp: row.timestamp,
      module: row.module,
      preview: row.preview,
      cells: row.cells.map(cell => cell.value).join(''),
    })), null, 2)
    const blob = new Blob([payload], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    try {
      link.href = url
      link.download = `blackhorn-data-matrix-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
      link.style.display = 'none'
      document.body.appendChild(link)
      link.click()
    } finally {
      link.remove()
      URL.revokeObjectURL(url)
    }
  }

  return (
    <div style={{
      display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden',
    }}>
      {/* header */}
      <div style={{
        padding: '10px 16px 8px',
        borderBottom: '1px solid rgba(0,200,204,0.12)',
        display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0, flexWrap: 'wrap',
      }}>
        <span style={{
          width: 5, height: 5, borderRadius: '50%', flexShrink: 0,
          background: active ? 'var(--accent-teal)' : '#333',
          boxShadow: active ? '0 0 6px var(--accent-teal)' : 'none',
          transition: 'all 0.3s',
          animation: active && visualEffectsEnabled ? 'pulse-dot 2s ease-in-out infinite' : 'none',
        }} />
        <span style={{
          fontSize: 8, letterSpacing: '0.25em',
          color: 'var(--accent-teal)', textTransform: 'uppercase',
        }}>{t('progress.matrix.title')}</span>
        <div style={{ flex: 1 }} />
        <input
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          placeholder={t('progress.matrix.search')}
          spellCheck={false}
          style={{
            width: 92,
            height: 22,
            border: '1px solid var(--border)',
            borderRadius: 4,
            background: 'var(--app-bg-base, var(--bg-base))',
            color: 'var(--accent-teal)',
            fontFamily: 'inherit',
            fontSize: 7,
            letterSpacing: '0.1em',
            padding: '0 6px',
            outline: 'none',
          }}
        />
        <select
          value={moduleFilter}
          onChange={(e) => setModuleFilter(e.currentTarget.value)}
          style={{
            maxWidth: 92,
            height: 22,
            border: '1px solid var(--border)',
            borderRadius: 4,
            background: 'var(--app-bg-base, var(--bg-base))',
            color: 'var(--text-secondary)',
            fontFamily: 'inherit',
            fontSize: 7,
          }}
        >
          <option value="all">{t('progress.matrix.allModules')}</option>
          {modules.map(module => (
            <option key={module} value={module}>{module}</option>
          ))}
        </select>
        <select
          value={kindFilter}
          onChange={(e) => setKindFilter(e.currentTarget.value as typeof kindFilter)}
          style={{
            width: 76,
            height: 22,
            border: '1px solid var(--border)',
            borderRadius: 4,
            background: 'var(--app-bg-base, var(--bg-base))',
            color: 'var(--text-secondary)',
            fontFamily: 'inherit',
            fontSize: 7,
          }}
        >
          <option value="all">{t('progress.matrix.allKinds')}</option>
          <option value="normal">{t('progress.matrix.normal')}</option>
          <option value="finding">{t('progress.matrix.finding')}</option>
          <option value="alert">{t('progress.matrix.alert')}</option>
        </select>
        <button
          type="button"
          aria-pressed={paused}
          onClick={() => setPaused(value => !value)}
          style={{
            border: '1px solid rgba(0,200,204,0.18)',
            background: paused ? 'rgba(230,92,0,0.10)' : 'transparent',
            color: paused ? 'var(--accent-orange)' : 'var(--text-muted)',
            borderRadius: 4,
            padding: '3px 6px',
            fontSize: 7,
            letterSpacing: '0.12em',
            textTransform: 'uppercase',
            cursor: 'pointer',
          }}
        >
          {paused ? t('progress.resume') : t('progress.pause')}
        </button>
        <button
          type="button"
          aria-pressed={follow}
          onClick={() => {
            setFollow(value => {
              const next = !value
              if (next) scheduleScrollToBottom()
              return next
            })
          }}
          style={{
            border: '1px solid rgba(0,200,204,0.18)',
            background: follow ? 'rgba(0,200,204,0.08)' : 'transparent',
            color: follow ? 'var(--accent-teal)' : 'var(--text-muted)',
            borderRadius: 4,
            padding: '3px 6px',
            fontSize: 7,
            letterSpacing: '0.12em',
            textTransform: 'uppercase',
            cursor: 'pointer',
          }}
        >
          {t('progress.matrix.follow')}
        </button>
        <button
          type="button"
          onClick={exportVisibleRows}
          disabled={filteredRows.length === 0}
          style={{
            border: '1px solid var(--border)',
            background: 'transparent',
            color: filteredRows.length === 0 ? 'var(--text-muted)' : 'var(--text-secondary)',
            borderRadius: 4,
            padding: '3px 6px',
            fontSize: 7,
            letterSpacing: '0.12em',
            textTransform: 'uppercase',
            cursor: filteredRows.length === 0 ? 'not-allowed' : 'pointer',
          }}
        >
          {t('progress.matrix.export')}
        </button>
        <button
          type="button"
          onClick={() => {
            queueRef.current = []
            setRows([])
          }}
          disabled={rows.length === 0}
          style={{
            border: '1px solid var(--border)',
            background: 'transparent',
            color: rows.length === 0 ? 'var(--text-muted)' : 'var(--text-secondary)',
            borderRadius: 4,
            padding: '3px 6px',
            fontSize: 7,
            letterSpacing: '0.12em',
            textTransform: 'uppercase',
            cursor: rows.length === 0 ? 'not-allowed' : 'pointer',
          }}
        >
          {t('progress.matrix.clear')}
        </button>
        <span style={{ fontSize: 7, color: 'rgba(0,200,204,0.3)', letterSpacing: '0.1em' }}>
          {rows.length
            ? t('progress.matrix.frames', { visible: filteredRows.length, total: rows.length })
            : t('progress.matrix.standby')}
        </span>
      </div>

      {/* column headers */}
      <div style={{
        padding: '4px 16px',
        display: 'grid',
        gridTemplateColumns: `64px 72px repeat(${COLS}, 1fr)`,
        gap: 2,
        borderBottom: '1px solid rgba(0,200,204,0.06)',
        flexShrink: 0,
      }}>
        <span style={{ fontSize: 6.5, color: 'rgba(0,200,204,0.25)', letterSpacing: '0.1em' }}>{t('progress.matrix.time')}</span>
        <span style={{ fontSize: 6.5, color: 'rgba(0,200,204,0.25)', letterSpacing: '0.1em' }}>{t('progress.matrix.module')}</span>
        {Array.from({ length: COLS }).map((_, i) => (
          <span key={i} style={{
            fontSize: 6, color: 'rgba(0,200,204,0.15)',
            textAlign: 'center', letterSpacing: 0,
          }}>{String(i).padStart(2, '0')}</span>
        ))}
      </div>

      {/* matrix rows */}
      <div
        ref={containerRef}
        onScroll={handleMatrixScroll}
        onWheel={(event) => {
          if (event.deltaY < 0 && follow) setFollow(false)
        }}
        onPointerDown={() => {
          const el = containerRef.current
          if (!el) return
          const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
          if (distanceFromBottom > 8 && follow) setFollow(false)
        }}
        style={{ flex: 1, overflowY: 'auto', padding: '2px 0', overscrollBehavior: 'contain' }}
      >
        {displayRows.length === 0 ? (
          <div style={{
            padding: 18,
            color: 'var(--text-muted)',
            fontSize: 8,
            letterSpacing: '0.14em',
            textTransform: 'uppercase',
          }}>
            {t('progress.matrix.noFrames')}
          </div>
        ) : (
          <>
            {virtualRows.topPad > 0 && <div style={{ height: virtualRows.topPad, flexShrink: 0 }} />}
            {virtualRows.rows.map((row, offset) => {
              const index = virtualRows.start + offset
              const animate = matrixAnimating && index >= displayRows.length - ANIMATED_ROWS
              return (
                <MatrixLine
                  key={row.id}
                  row={row}
                  active={matrixAnimating}
                  paused={!matrixAnimating}
                  animate={animate}
                  cipherTick={animate ? cipherTick : 0}
                />
              )
            })}
            {virtualRows.bottomPad > 0 && <div style={{ height: virtualRows.bottomPad, flexShrink: 0 }} />}
          </>
        )}
      </div>

      {/* alert tooltip strip */}
      {rows.some(r => r.cells.some(c => c.type === 'alert')) && (
        <div style={{
          padding: '6px 16px',
          borderTop: '1px solid rgba(255,59,48,0.2)',
          display: 'flex', alignItems: 'center', gap: 8,
          flexShrink: 0,
          background: 'rgba(255,59,48,0.04)',
        }}>
          <span style={{
            fontSize: 7.5, letterSpacing: '0.2em',
            color: 'var(--critical)', textTransform: 'uppercase',
            animation: visualEffectsEnabled ? 'pulse-orange 1s ease-in-out infinite' : 'none',
          }}>⚑ {t('progress.matrix.criticalFrameDetected')}</span>
        </div>
      )}
    </div>
  )
}
