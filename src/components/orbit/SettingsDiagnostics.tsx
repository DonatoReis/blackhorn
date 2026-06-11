import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { coreHealth, getCrashLog } from '@/features/system/systemClient'
import { formatTauriError } from '@/lib/tauri'

export function CrashLogViewer() {
  const { t } = useTranslation('settings')
  const [entries, setEntries] = useState<string[]>([])
  const [sizeBytes, setSizeBytes] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const data = await getCrashLog()
      if (!mountedRef.current) return
      setEntries(data.entries)
      setSizeBytes(data.size_bytes)
    } catch (err) {
      if (!mountedRef.current) return
      setEntries([])
      setSizeBytes(0)
      setError(t('errors.crashLogFailed', { error: formatTauriError(err) }))
    } finally {
      if (mountedRef.current) setLoading(false)
    }
  }

  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 8, background: 'var(--app-bg-base, var(--bg-base))', padding: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <span style={{ fontSize: 9, color: 'var(--text-secondary)', flex: 1 }}>
          {sizeBytes > 0
            ? t('diagnostics.crashLogSize', { lines: entries.length, kb: (sizeBytes / 1024).toFixed(1) })
            : t('diagnostics.noCrashes')}
        </span>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          style={{
            padding: '3px 10px', borderRadius: 4, cursor: loading ? 'default' : 'pointer',
            border: '1px solid var(--border)', background: 'transparent',
            fontFamily: 'inherit', fontSize: 7, color: 'var(--text-muted)',
            letterSpacing: '0.1em', textTransform: 'uppercase',
          }}
        >
          {loading ? '…' : `↻ ${t('diagnostics.load')}`}
        </button>
      </div>
      {entries.length > 0 && (
        <pre style={{
          margin: 0, padding: '8px 10px', borderRadius: 4,
          background: 'var(--app-bg-elevated, var(--bg-elevated))', border: '1px solid var(--border)',
          fontSize: 8, color: 'var(--critical)', fontFamily: 'var(--app-mono-font-family)',
          lineHeight: 1.5, whiteSpace: 'pre-wrap', wordBreak: 'break-all',
          maxHeight: 140, overflowY: 'auto',
        }}>{entries.slice(-30).join('\n')}</pre>
      )}
      {error && (
        <div style={{
          padding: '7px 9px',
          borderRadius: 4,
          background: 'rgba(255,59,48,0.07)',
          border: '1px solid rgba(255,59,48,0.22)',
          color: 'var(--critical)',
          fontSize: 8,
          letterSpacing: '0.04em',
          wordBreak: 'break-word',
        }}>⚑ {error}</div>
      )}
    </div>
  )
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function CoreHealthViewer() {
  const { t } = useTranslation('settings')
  const [health, setHealth] = useState<Awaited<ReturnType<typeof coreHealth>> | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const nextHealth = await coreHealth()
      if (!mountedRef.current) return
      setHealth(nextHealth)
    } catch (err) {
      if (!mountedRef.current) return
      setHealth(null)
      setError(t('errors.coreHealthFailed', { error: formatTauriError(err) }))
    } finally {
      if (mountedRef.current) setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const rows = health ? [
    [t('diagnostics.coreRows.core'), health.version],
    [t('diagnostics.coreRows.schema'), health.schema_version ?? '—'],
    [t('diagnostics.coreRows.db'), health.db_ok ? t('diagnostics.ok') : t('diagnostics.degraded')],
    [t('diagnostics.coreRows.modules'), String(health.modules ?? '—')],
    [t('diagnostics.coreRows.platform'), health.platform ? `${health.platform.os}/${health.platform.arch}` : '—'],
    [
      t('diagnostics.coreRows.memory'),
      health.memory
        ? t('diagnostics.memoryUsage', {
            heap: formatBytes(health.memory.heap_alloc_bytes),
            sys: formatBytes(health.memory.sys_bytes),
          })
        : '—',
    ],
    [t('diagnostics.coreRows.gc'), health.memory ? String(health.memory.num_gc) : '—'],
    [
      t('diagnostics.coreRows.planCache'),
      health.planner_cache
        ? t('diagnostics.planCacheStats', {
            entries: health.planner_cache.entries,
            maxEntries: health.planner_cache.max_entries,
            hitRate: Math.round(health.planner_cache.hit_rate * 100),
          })
        : '—',
    ],
    [
      t('diagnostics.coreRows.cacheOps'),
      health.planner_cache
        ? t('diagnostics.cacheOpsStats', {
            hits: health.planner_cache.hits,
            misses: health.planner_cache.misses,
          })
        : '—',
    ],
    [t('diagnostics.coreRows.toolsDir'), health.tools_dir_ok ? t('diagnostics.writable') : t('diagnostics.check')],
  ] : []
  const statusLabel = health
    ? health.status === 'ok'
      ? t('diagnostics.ok')
      : t('diagnostics.degraded')
    : t('diagnostics.coreHealthUnavailable')

  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 8, background: 'var(--app-bg-base, var(--bg-base))', padding: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <span style={{
          width: 6, height: 6, borderRadius: '50%',
          background: health?.status === 'ok' ? 'var(--accent-teal)' : 'var(--critical)',
          boxShadow: health?.status === 'ok' ? '0 0 6px var(--accent-teal)' : 'none',
        }} />
        <span style={{ fontSize: 9, color: 'var(--text-secondary)', flex: 1 }}>
          {statusLabel}
        </span>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          style={{
            padding: '3px 10px', borderRadius: 4, cursor: loading ? 'default' : 'pointer',
            border: '1px solid var(--border)', background: 'transparent',
            fontFamily: 'inherit', fontSize: 7, color: 'var(--text-muted)',
            letterSpacing: '0.1em', textTransform: 'uppercase',
          }}
        >
          {loading ? '…' : `↻ ${t('diagnostics.check')}`}
        </button>
      </div>
      {rows.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6 }}>
          {rows.map(([label, value]) => (
            <div key={label} style={{ border: '1px solid var(--border)', borderRadius: 4, padding: '6px 8px' }}>
              <div style={{ fontSize: 7, color: 'var(--text-muted)', letterSpacing: '0.12em' }}>{label}</div>
              <div style={{ marginTop: 3, fontSize: 9, color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>{value}</div>
            </div>
          ))}
        </div>
      )}
      {error && (
        <div style={{
          marginTop: rows.length > 0 ? 8 : 0,
          padding: '7px 9px',
          borderRadius: 4,
          background: 'rgba(255,59,48,0.07)',
          border: '1px solid rgba(255,59,48,0.22)',
          color: 'var(--critical)',
          fontSize: 8,
          letterSpacing: '0.04em',
          wordBreak: 'break-word',
        }}>⚑ {error}</div>
      )}
    </div>
  )
}
