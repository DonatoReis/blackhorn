import { useCallback, useEffect, useState } from 'react'
import { orbit, onScanEvent } from '../lib/tauri'

const CORE_HEALTH_ONLINE_MS = 30_000
const CORE_HEALTH_OFFLINE_INITIAL_MS = 5_000
const CORE_HEALTH_OFFLINE_MAX_MS = 30_000
const CORE_HEALTH_HIDDEN_MS = 60_000

export function useCoreHealth() {
  const [coreOnline, setCoreOnline] = useState(false)
  const [booting, setBooting] = useState(true)

  const clearBooting = useCallback(() => {
    setBooting(false)
  }, [])

  useEffect(() => {
    let mounted = true
    let healthTimer: ReturnType<typeof setTimeout> | undefined
    let inFlight = false
    let lastOnline = false
    let offlineFailures = 0
    const unlisten: Array<() => void> = []

    function keepUnlisten(fn: () => void) {
      if (!mounted) {
        fn()
        return
      }
      unlisten.push(fn)
    }

    function clearHealthTimer() {
      if (!healthTimer) return
      clearTimeout(healthTimer)
      healthTimer = undefined
    }

    function nextHealthDelay() {
      if (document.hidden) return CORE_HEALTH_HIDDEN_MS
      if (lastOnline) return CORE_HEALTH_ONLINE_MS
      const backoff = CORE_HEALTH_OFFLINE_INITIAL_MS * 2 ** Math.min(offlineFailures, 3)
      return Math.min(backoff, CORE_HEALTH_OFFLINE_MAX_MS)
    }

    function scheduleCoreHealth(delayMs: number) {
      if (!mounted) return
      clearHealthTimer()
      healthTimer = setTimeout(() => { void checkCoreHealth() }, delayMs)
    }

    async function checkCoreHealth() {
      if (inFlight) return
      inFlight = true
      try {
        await orbit.coreHealth()
        lastOnline = true
        offlineFailures = 0
        if (mounted) {
          setCoreOnline(true)
          setBooting(false)
        }
      } catch {
        lastOnline = false
        offlineFailures += 1
        if (mounted) setCoreOnline(false)
      } finally {
        inFlight = false
        if (mounted) {
          scheduleCoreHealth(nextHealthDelay())
        }
      }
    }

    function handleVisibilityChange() {
      if (!document.hidden) {
        clearHealthTimer()
        void checkCoreHealth()
      }
    }

    const minBootTimer = setTimeout(() => {
      if (mounted) setBooting(false)
    }, 3200)

    void checkCoreHealth()
    document.addEventListener('visibilitychange', handleVisibilityChange)

    void onScanEvent('core:ready', () => {
      if (!mounted) return
      lastOnline = true
      offlineFailures = 0
      setCoreOnline(true)
      setBooting(false)
      scheduleCoreHealth(CORE_HEALTH_ONLINE_MS)
    }).then(keepUnlisten).catch(() => {})

    void onScanEvent('core:error', () => {
      if (!mounted) return
      lastOnline = false
      offlineFailures += 1
      setCoreOnline(false)
      scheduleCoreHealth(nextHealthDelay())
    }).then(keepUnlisten).catch(() => {})

    return () => {
      mounted = false
      clearTimeout(minBootTimer)
      clearHealthTimer()
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      unlisten.forEach((fn) => fn())
    }
  }, [])

  return { booting, clearBooting, coreOnline }
}
