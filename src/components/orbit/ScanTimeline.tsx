import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getScanAuditLog } from '../../features/scans/scanClient'
import { formatTauriError, type AuditEvent } from '../../lib/tauri'

const ACTION_ICONS: Record<string, string> = {
  'scan.started':          '▶',
  'scan.completed':        '✓',
  'scan.paused':           '⏸',
  'scan.resumed':          '▶',
  'scan.cancelled':        '×',
  'scan.failed':           '!',
  'scan.analyzed':         '◎',
  'finding.status_changed':'◆',
  'project.created':       '⊕',
}

const ACTION_COLORS: Record<string, string> = {
  'scan.started':          'var(--accent-teal)',
  'scan.completed':        'var(--accent-teal)',
  'scan.paused':           'var(--accent-orange)',
  'scan.resumed':          'var(--accent-teal)',
  'scan.cancelled':        'var(--critical)',
  'scan.failed':           'var(--critical)',
  'scan.analyzed':         'var(--text-secondary)',
  'finding.status_changed':'var(--medium)',
  'project.created':       'var(--text-muted)',
}

const TERMINAL_SCAN_ACTIONS = new Set(['scan.completed', 'scan.cancelled', 'scan.failed'])

function fmtTime(ts: string): string {
  const ms = Date.parse(ts)
  if (!Number.isFinite(ms)) return '--:--:--'
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function parseDetails(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw)
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

function formatDetailValue(value: unknown): string {
  if (value == null) return ''
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value)
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

interface Props {
  scanId: string
}

export function ScanTimeline({ scanId }: Props) {
  const { t } = useTranslation('scan')
  const [events, setEvents] = useState<AuditEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let inFlight = false

    async function loadTimeline() {
      try {
        const data = await getScanAuditLog(scanId)
        if (!cancelled) {
          setEvents(data)
          setError(null)
        }
        return data
      } catch (e) {
        if (!cancelled) setError(formatTauriError(e))
        return null
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    function schedule(delayMs: number) {
      if (cancelled) return
      if (document.hidden) {
        if (timer) clearTimeout(timer)
        timer = undefined
        return
      }
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => { void tick() }, delayMs)
    }

    async function tick() {
      if (inFlight || cancelled) return
      inFlight = true
      const data = await loadTimeline()
      inFlight = false
      if (cancelled) return
      if (data?.some(ev => TERMINAL_SCAN_ACTIONS.has(ev.action))) return
      schedule(12_000)
    }

    function handleVisibilityChange() {
      if (!document.hidden) {
        if (timer) clearTimeout(timer)
        void tick()
      } else if (timer) {
        clearTimeout(timer)
        timer = undefined
      }
    }

    setLoading(true)
    void tick()
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [scanId])

  if (loading) {
    return (
      <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 10, letterSpacing: '0.1em' }}>
        {t('progress.timeline.loading')}
      </div>
    )
  }

  if (error) {
    return (
      <div style={{ padding: 16, color: 'var(--critical)', fontSize: 9 }}>{error}</div>
    )
  }

  if (events.length === 0) {
    return (
      <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 9 }}>
        {t('progress.timeline.empty')}
      </div>
    )
  }

  return (
    <div style={{ overflowY: 'auto', padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 0 }}>
      {events.map((ev, idx) => {
        const color = ACTION_COLORS[ev.action] ?? 'var(--text-muted)'
        const icon = ACTION_ICONS[ev.action] ?? '·'
        const details = parseDetails(ev.details)
        const isLast = idx === events.length - 1

        return (
          <div key={idx} style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
            {/* linha vertical + ícone */}
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flexShrink: 0 }}>
              <div style={{
                width: 22, height: 22, borderRadius: '50%',
                background: `${color}18`, border: `1px solid ${color}40`,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 9, color, flexShrink: 0,
              }}>{icon}</div>
              {!isLast && (
                <div style={{ width: 1, flex: 1, minHeight: 16, background: 'var(--border)', margin: '2px 0' }} />
              )}
            </div>

            {/* conteúdo */}
            <div style={{ flex: 1, paddingBottom: isLast ? 0 : 12, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                <span style={{
                  fontSize: 9, letterSpacing: '0.1em', textTransform: 'uppercase',
                  color, fontWeight: 600,
                }}>{ev.action}</span>
                <span style={{ fontSize: 8, color: 'var(--text-muted)' }}>{fmtTime(ev.timestamp)}</span>
              </div>

              {/* detalhes inline */}
              {Object.keys(details).length > 0 && (
                <div style={{
                  marginTop: 4, display: 'flex', flexWrap: 'wrap', gap: '3px 8px',
                }}>
                  {Object.entries(details).map(([k, v]) => (
                    <span key={k} style={{ fontSize: 8, color: 'var(--text-secondary)' }}>
                      <span style={{ color: 'var(--text-muted)' }}>{k}:</span>{' '}
                      {formatDetailValue(v)}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
