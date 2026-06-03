import { useCallback, useEffect, useState } from 'react'
import { logEvent } from '../lib/logger'
import { formatTauriError } from '../lib/tauri'
import {
  loadRecentScans,
  loadRecentScansFromStore,
  saveRecentScans,
  upsertRecentScan,
  type RecentScan,
} from '../store/recentScans'

function errorMessage(err: unknown) {
  return formatTauriError(err)
}

export function useRecentScansState() {
  const [recentScans, setRecentScans] = useState<RecentScan[]>(() => loadRecentScans())

  useEffect(() => {
    let active = true
    void loadRecentScansFromStore()
      .then(scans => {
        if (active) setRecentScans(scans)
      })
      .catch(err => logEvent('warn', 'recent_scans.load_failed', { error: errorMessage(err) }))
    return () => { active = false }
  }, [])

  const rememberScan = useCallback((next: RecentScan) => {
    setRecentScans(current => {
      const updated = upsertRecentScan(current, next)
      void saveRecentScans(updated)
        .catch(err => logEvent('warn', 'recent_scans.save_failed', { error: errorMessage(err) }))
      return updated
    })
  }, [])

  const clearRecentScans = useCallback(() => {
    setRecentScans([])
    void saveRecentScans([])
      .catch(err => logEvent('warn', 'recent_scans.save_failed', { error: errorMessage(err) }))
    logEvent('info', 'recent_scans.cleared')
  }, [])

  return { clearRecentScans, recentScans, rememberScan }
}
