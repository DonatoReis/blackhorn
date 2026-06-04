import { useEffect, useRef, useState } from 'react'
import { changeLanguage } from '../i18n'
import { logEvent } from '../lib/logger'
import { formatTauriError } from '../lib/tauri'
import {
  applyAppSettings,
  applyNativeWindowBackground,
  loadAppSettingsFromStore,
  saveAppSettings,
  type AppSettings,
} from '../store/settings'
import { loadInitialSettings } from './appRuntime'

function errorMessage(err: unknown) {
  return formatTauriError(err)
}

export function useAppSettingsState() {
  const [appSettings, setAppSettings] = useState<AppSettings>(() => loadInitialSettings())
  const [settingsSavedAt, setSettingsSavedAt] = useState<number | null>(null)
  const settingsCanPersistRef = useRef(false)
  const skipNextSettingsSaveRef = useRef(false)

  useEffect(() => {
    applyAppSettings(appSettings)
    if (!settingsCanPersistRef.current) return
    if (skipNextSettingsSaveRef.current) {
      skipNextSettingsSaveRef.current = false
      return
    }
    void saveAppSettings(appSettings)
      .then(() => {
        setSettingsSavedAt(Date.now())
        logEvent('info', 'settings.saved')
      })
      .catch(err => logEvent('warn', 'settings.save_failed', { error: errorMessage(err) }))
  }, [appSettings])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void applyNativeWindowBackground(appSettings)
        .catch(err => logEvent('warn', 'window.background_failed', { error: errorMessage(err) }))
    }, 50)
    return () => window.clearTimeout(timer)
  }, [
    appSettings.appearance.colors.bgBase,
    appSettings.appearance.colors.textPrimary,
    appSettings.appearance.glassEnabled,
    appSettings.appearance.shellBackgroundMode,
    appSettings.appearance.glassOpacity,
    appSettings.general.reduceEffects,
  ])

  useEffect(() => {
    let active = true
    void loadAppSettingsFromStore()
      .then(settings => {
        if (!active) return
        applyAppSettings(settings)
        skipNextSettingsSaveRef.current = true
        settingsCanPersistRef.current = true
        setAppSettings(settings)
        if (settings.general.language && settings.general.language !== 'auto') {
          void changeLanguage(settings.general.language as Parameters<typeof changeLanguage>[0])
        }
      })
      .catch(err => {
        if (!active) return
        settingsCanPersistRef.current = true
        logEvent('warn', 'settings.load_failed', { error: errorMessage(err) })
      })
    return () => { active = false }
  }, [])

  return { appSettings, setAppSettings, settingsSavedAt }
}
