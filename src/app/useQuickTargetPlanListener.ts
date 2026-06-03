import { useEffect, type Dispatch, type SetStateAction } from 'react'
import { fingerprintLogValue, logEvent } from '../lib/logger'
import { onAppEvent, type ScanProfile } from '../lib/tauri'
import { useScanStore } from '../store/scan'
import type { RecentScan } from '../store/recentScans'
import type { Screen } from './navigation'

interface UseQuickTargetPlanListenerOptions {
  rememberScan: (scan: RecentScan) => void
  clearBooting: () => void
  setCommandOpen: Dispatch<SetStateAction<boolean>>
  setFocusMode: Dispatch<SetStateAction<boolean>>
  setProfile: Dispatch<SetStateAction<ScanProfile>>
  setScreen: Dispatch<SetStateAction<Screen>>
  setSettingsOpen: Dispatch<SetStateAction<boolean>>
  setTarget: Dispatch<SetStateAction<string>>
}

export function useQuickTargetPlanListener({
  rememberScan,
  clearBooting,
  setCommandOpen,
  setFocusMode,
  setProfile,
  setScreen,
  setSettingsOpen,
  setTarget,
}: UseQuickTargetPlanListenerOptions) {
  useEffect(() => {
    let active = true
    const unlisten: Array<() => void> = []

    void onAppEvent('app:quick-target-plan', ({ plan, target: nextTarget, profile: nextProfile }) => {
      if (!active) return
      setTarget(nextTarget)
      setProfile(nextProfile)
      useScanStore.getState().reset()
      useScanStore.getState().setActiveScan(plan.scan_id)
      useScanStore.getState().setPlan(plan)
      rememberScan({
        scanId: plan.scan_id,
        target: plan.target_value || nextTarget,
        profile: nextProfile,
        status: 'planned',
        assetsFound: 0,
        findingsCount: 0,
        updatedAt: new Date().toISOString(),
      })
      logEvent('info', 'scan.plan_created', {
        scanId: plan.scan_id,
        targetHash: fingerprintLogValue(plan.target_value || nextTarget),
        profile: nextProfile,
      })
      setScreen('plan')
      setSettingsOpen(false)
      setCommandOpen(false)
      setFocusMode(false)
      clearBooting()
    }).then((fn) => {
      if (active) unlisten.push(fn)
      else fn()
    }).catch(err => {
      logEvent('warn', 'quick_target.listener_unavailable', { error: String(err) })
    })

    return () => {
      active = false
      unlisten.forEach((fn) => fn())
    }
  }, [
    clearBooting,
    rememberScan,
    setCommandOpen,
    setFocusMode,
    setProfile,
    setScreen,
    setSettingsOpen,
    setTarget,
  ])
}
