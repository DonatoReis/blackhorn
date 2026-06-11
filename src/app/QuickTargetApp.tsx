import { useEffect, useState } from 'react'
import { TargetInput } from '../screens/TargetInput'
import { analyzeTarget, completeQuickTarget } from '../features/scans/scanClient'
import { formatTauriError, type ScanProfile } from '../lib/tauri'
import {
  applyAppSettings,
  loadAppSettings,
  loadAppSettingsFromStore,
  type AppSettings,
} from '../store/settings'
import { useCoreHealth } from './useCoreHealth'

function loadInitialSettings() {
  const settings = loadAppSettings()
  applyAppSettings(settings)
  return settings
}

export function QuickTargetApp() {
  const [settings, setSettings] = useState<AppSettings>(() => loadInitialSettings())
  const [error, setError] = useState<string | null>(null)
  const { coreOnline } = useCoreHealth()

  useEffect(() => {
    let active = true
    void loadAppSettingsFromStore()
      .then(next => {
        if (!active) return
        applyAppSettings(next)
        setSettings(next)
      })
      .catch(() => {
        if (active) applyAppSettings(settings)
      })
    return () => { active = false }
  }, [])

  async function handleAnalyze(target: string, profile: string, authorizationNote: string) {
    setError(null)
    const selectedProfile = profile as ScanProfile
    try {
      const plan = await analyzeTarget({
        raw_input: target,
        project_id: '',
        profile: selectedProfile,
        authorization_note: authorizationNote || 'authorized desktop scan',
      })
      await completeQuickTarget({ plan, target: plan.target_value || target, profile: selectedProfile })
    } catch (err) {
      setError(formatTauriError(err))
    }
  }

  return (
    <div style={{
      width: '100vw',
      height: '100vh',
      display: 'flex',
      overflow: 'hidden',
      background: 'transparent',
      fontFamily: 'var(--app-font-family)',
    }}>
      <TargetInput
        onAnalyze={handleAnalyze}
        coreOnline={coreOnline}
        quickMode
      />
      {error && (
        <div
          role="status"
          style={{
            position: 'absolute',
            left: 22,
            right: 118,
            bottom: 10,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            color: 'var(--critical)',
            fontSize: 8,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
          }}
        >
          {error}
        </div>
      )}
    </div>
  )
}
