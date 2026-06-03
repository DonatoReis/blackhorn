import type { ScanProfile } from '../lib/tauri'
import {
  applyAppSettings,
  loadAppSettings,
} from '../store/settings'

export function rateLimitForProfile(profile: ScanProfile, globalRateLimit: number) {
  const base = Number.isFinite(globalRateLimit) && globalRateLimit > 0 ? globalRateLimit : 10
  const caps: Partial<Record<ScanProfile, number>> = {
    passive: 1,
    stealth: 1,
    fast: 5,
    safe_active: 2,
    deep: 10,
    aggressive: 50,
  }
  const cap = caps[profile]
  return cap ? Math.min(base, cap) : base
}

export function isRetryRunningConflict(message: string) {
  return message.toLowerCase().includes('scan is already running')
}

export function loadInitialSettings() {
  const settings = loadAppSettings()
  applyAppSettings(settings)
  return settings
}
