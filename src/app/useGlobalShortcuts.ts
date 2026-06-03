import { useEffect, useRef } from 'react'
import { matchesShortcut } from '../lib/shortcuts'
import type { AppSettings } from '../store/settings'
import type { Screen } from './navigation'

interface GlobalShortcutsConfig {
  shortcuts: AppSettings['shortcuts']
  hasActiveScan: boolean
  onNavigate: (screen: Screen) => void
  onToggleCommandPalette: () => void
  onToggleSettings: () => void
}

export function useGlobalShortcuts(config: GlobalShortcutsConfig) {
  const configRef = useRef(config)

  useEffect(() => {
    configRef.current = config
  }, [config])

  useEffect(() => {
    function handleGlobalShortcuts(event: KeyboardEvent) {
      const {
        shortcuts,
        hasActiveScan,
        onNavigate,
        onToggleCommandPalette,
        onToggleSettings,
      } = configRef.current

      if (matchesShortcut(event, shortcuts.commandPalette)) {
        event.preventDefault()
        onToggleCommandPalette()
        return
      }
      if (matchesShortcut(event, shortcuts.settings)) {
        event.preventDefault()
        onToggleSettings()
        return
      }
      const navShortcuts: Array<[Screen, string]> = [
        ['target', shortcuts.target],
        ['progress', shortcuts.progress],
        ['findings', shortcuts.findings],
        ['report', shortcuts.report],
        ['tools', shortcuts.tools],
        ['recent', shortcuts.recent],
      ]
      for (const [nextScreen, shortcut] of navShortcuts) {
        if (matchesShortcut(event, shortcut)) {
          event.preventDefault()
          if (nextScreen === 'target' || nextScreen === 'tools' || nextScreen === 'recent' || hasActiveScan) {
            onNavigate(nextScreen)
          }
          return
        }
      }
    }

    window.addEventListener('keydown', handleGlobalShortcuts)
    return () => window.removeEventListener('keydown', handleGlobalShortcuts)
  }, [])
}
