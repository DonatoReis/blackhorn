import React, { Suspense, useState, useEffect, useRef } from 'react'
import { TargetInput } from './screens/TargetInput'
import { CoreBooting } from './components/orbit/CoreBooting'
import { CommandPalette } from './components/orbit/CommandPalette'
import { OnboardingOverlay } from './components/orbit/OnboardingOverlay'
import { AppSidebar } from './app/AppSidebar'
import type { Screen } from './app/navigation'
import { formatTauriError, orbit, onScanEvent, type FindingStatus, type ScanProfile } from './lib/tauri'
import { useScan } from './hooks/useScan'
import { useScanStore } from './store/scan'
import { logEvent } from './lib/logger'
import { matchesShortcut } from './lib/shortcuts'
import { loadRecentScans, loadRecentScansFromStore, saveRecentScans, upsertRecentScan, type RecentScan } from './store/recentScans'
import {
  applyAppSettings,
  applyNativeWindowBackground,
  loadAppSettings,
  loadAppSettingsFromStore,
  saveAppSettings,
  type AppSettings,
} from './store/settings'
import { changeLanguage } from './i18n'

type Notice = { kind: 'success' | 'error'; message: string } | null
type ExportFormat = 'html' | 'pdf' | 'json' | 'zip' | 'csv' | 'sarif' | 'markdown'
type ReportType = 'technical' | 'executive'
type ReportExportHandler = (fmt: ExportFormat, reportType?: ReportType) => Promise<void>

const ScanPlan = React.lazy(() => import('./screens/ScanPlan').then(module => ({ default: module.ScanPlan })))
const ScanProgress = React.lazy(() => import('./screens/ScanProgress').then(module => ({ default: module.ScanProgress })))
const Findings = React.lazy(() => import('./screens/Findings').then(module => ({ default: module.Findings })))
const Report = React.lazy(() => import('./screens/Report').then(module => ({ default: module.Report })))
const Tools = React.lazy(() => import('./screens/Tools').then(module => ({ default: module.Tools })))
const RecentScans = React.lazy(() => import('./screens/RecentScans').then(module => ({ default: module.RecentScans })))
const SettingsPanel = React.lazy(() => import('./components/orbit/SettingsPanel').then(module => ({ default: module.SettingsPanel })))

function errorMessage(err: unknown) {
  return formatTauriError(err)
}

function rateLimitForProfile(profile: ScanProfile, globalRateLimit: number) {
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

function isRetryRunningConflict(message: string) {
  return message.toLowerCase().includes('scan is already running')
}

function loadInitialSettings() {
  const settings = loadAppSettings()
  applyAppSettings(settings)
  return settings
}

function ScreenLoading() {
  return (
    <div style={{
      flex: 1,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      color: 'var(--text-muted)',
      fontSize: 10,
      letterSpacing: '0.16em',
      textTransform: 'uppercase',
    }}>
      Loading module…
    </div>
  )
}

interface ScanPlanRouteProps {
  target: string
  profile: ScanProfile
  settings: AppSettings
  onSettingsChange: React.Dispatch<React.SetStateAction<AppSettings>>
  onStart: (disabledModules?: string[], moduleStages?: string[][]) => Promise<void>
  onBack: () => void
}

function ScanPlanRoute({ target, profile, settings, onSettingsChange, onStart, onBack }: ScanPlanRouteProps) {
  const plan = useScanStore(state => state.plan)

  return (
    <ScanPlan
      target={target}
      profile={profile}
      plan={plan}
      defaultDisabledModules={settings.scan.disabledModules}
      moduleTimeouts={settings.moduleTimeouts}
      onSaveDefaultDisabledModules={(disabledModules) => onSettingsChange(current => ({
        ...current,
        scan: { ...current.scan, disabledModules },
      }))}
      onUpdateModuleTimeouts={(timeouts) => onSettingsChange(current => ({
        ...current,
        moduleTimeouts: timeouts,
      }))}
      onStart={onStart}
      onBack={onBack}
    />
  )
}

interface ScanProgressRouteProps {
  target: string
  focusMode: boolean
  onViewFindings: () => void
  onCancel: () => Promise<void>
  onPause: () => Promise<void>
  onResume: () => Promise<void>
  onRetryModule: (moduleId: string) => Promise<void>
  onToggleFocus: () => Promise<void>
}

function ScanProgressRoute({
  target,
  focusMode,
  onViewFindings,
  onCancel,
  onPause,
  onResume,
  onRetryModule,
  onToggleFocus,
}: ScanProgressRouteProps) {
  const activeScanId = useScanStore(state => state.activeScanId)
  const plan = useScanStore(state => state.plan)
  const status = useScanStore(state => state.status)
  const moduleStates = useScanStore(state => state.moduleStates)
  const recentOutputs = useScanStore(state => state.recentOutputs)
  const findings = useScanStore(state => state.findings)
  const assets = useScanStore(state => state.assets)
  const summary = useScanStore(state => state.summary)
  const metrics = useScanStore(state => state.metrics)
  const decisions = useScanStore(state => state.decisions)

  return (
    <ScanProgress
      target={target || plan?.target_value || ''}
      scanId={activeScanId}
      plan={plan}
      status={status}
      moduleStates={moduleStates}
      recentOutputs={recentOutputs}
      findings={findings}
      assets={assets}
      summary={summary}
      metrics={metrics}
      decisions={decisions}
      onViewFindings={onViewFindings}
      onCancel={onCancel}
      onPause={onPause}
      onResume={onResume}
      onRetryModule={onRetryModule}
      focusMode={focusMode}
      onToggleFocus={onToggleFocus}
    />
  )
}

function FindingsRoute({
  onStatusChange,
  onViewProgress,
  onViewReport,
}: {
  onStatusChange: (id: string, status: FindingStatus) => Promise<void>
  onViewProgress: () => void
  onViewReport: () => void
}) {
  const findings = useScanStore(state => state.findings)
  const assets = useScanStore(state => state.assets)
  const summary = useScanStore(state => state.summary)
  const moduleStates = useScanStore(state => state.moduleStates)

  return (
    <Findings
      findings={findings}
      assets={assets}
      summary={summary}
      moduleStates={moduleStates}
      onStatusChange={onStatusChange}
      onViewProgress={onViewProgress}
      onViewReport={onViewReport}
    />
  )
}

function ReportRoute({
  target,
  profile,
  branding,
  onExport,
}: {
  target: string
  profile: ScanProfile
  branding: AppSettings["branding"]
  onExport: ReportExportHandler
}) {
  const activeScanId = useScanStore(state => state.activeScanId)
  const summary = useScanStore(state => state.summary)
  const findings = useScanStore(state => state.findings)
  const assets = useScanStore(state => state.assets)

  return (
    <Report
      target={target}
      scanId={activeScanId}
      profile={profile}
      summary={summary}
      findings={findings}
      assets={assets}
      branding={branding}
      onExport={onExport}
    />
  )
}

// ── App ────────────────────────────────────────────────────────────────────────

export default function App() {
  const [screen, setScreen] = useState<Screen>('target')
  const [target, setTarget] = useState('')
  const [profile, setProfile] = useState<ScanProfile>('standard')
  const [notice, setNotice] = useState<Notice>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [commandOpen, setCommandOpen] = useState(false)
  const [appSettings, setAppSettings] = useState<AppSettings>(() => loadInitialSettings())
  const [settingsSavedAt, setSettingsSavedAt] = useState<number | null>(null)
  const [recentScans, setRecentScans] = useState<RecentScan[]>(() => loadRecentScans())
  const [prefill, setPrefill] = useState<{ target: string; profile: ScanProfile; nonce: number } | null>(null)
  const [coreOnline, setCoreOnline] = useState(false)
  const [booting, setBooting] = useState(true)
  const [focusMode, setFocusMode] = useState(false)
  const settingsCanPersistRef = useRef(false)
  const skipNextSettingsSaveRef = useRef(false)
  const activeScanId = useScanStore(state => state.activeScanId)
  const activePlan = useScanStore(state => state.plan)
  const latestSummary = useScanStore(state => state.summary)
  useScan(activeScanId)
  const hasActiveScan = !!activeScanId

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
    appSettings.appearance.glassEnabled,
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
        // Sincronizar idioma salvo nas settings com o i18n ao carregar o app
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

  useEffect(() => {
    let active = true
    void loadRecentScansFromStore()
      .then(scans => {
        if (active) setRecentScans(scans)
      })
      .catch(err => logEvent('warn', 'recent_scans.load_failed', { error: errorMessage(err) }))
    return () => { active = false }
  }, [])

  useEffect(() => {
    function handleGlobalShortcuts(event: KeyboardEvent) {
      if (matchesShortcut(event, appSettings.shortcuts.commandPalette)) {
        event.preventDefault()
        setCommandOpen(open => !open)
        setSettingsOpen(false)
        return
      }
      if (matchesShortcut(event, appSettings.shortcuts.settings)) {
        event.preventDefault()
        setSettingsOpen(open => !open)
        setCommandOpen(false)
        return
      }
      const navShortcuts: Array<[Screen, string]> = [
        ['target', appSettings.shortcuts.target],
        ['progress', appSettings.shortcuts.progress],
        ['findings', appSettings.shortcuts.findings],
        ['report', appSettings.shortcuts.report],
        ['tools', appSettings.shortcuts.tools],
        ['recent', appSettings.shortcuts.recent],
      ]
      for (const [nextScreen, shortcut] of navShortcuts) {
        if (matchesShortcut(event, shortcut)) {
          event.preventDefault()
          if (nextScreen === 'target' || nextScreen === 'tools' || nextScreen === 'recent' || hasActiveScan) {
            handleNav(nextScreen)
          }
          return
        }
      }
    }
    window.addEventListener('keydown', handleGlobalShortcuts)
    return () => window.removeEventListener('keydown', handleGlobalShortcuts)
  }, [appSettings.shortcuts, hasActiveScan])

  useEffect(() => {
    let mounted = true
    let healthTimer: ReturnType<typeof setTimeout> | undefined
    let inFlight = false
    let lastOnline = false

    function clearHealthTimer() {
      if (!healthTimer) return
      clearTimeout(healthTimer)
      healthTimer = undefined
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
        if (mounted) {
          setCoreOnline(true)
          setBooting(false)
        }
      } catch {
        lastOnline = false
        if (mounted) setCoreOnline(false)
      } finally {
        inFlight = false
        if (mounted) {
          scheduleCoreHealth(document.hidden ? 60_000 : lastOnline ? 30_000 : 5_000)
        }
      }
    }

    function handleVisibilityChange() {
      if (!document.hidden) {
        clearHealthTimer()
        void checkCoreHealth()
      }
    }

    // mostra o boot screen por pelo menos 3.2s para dar tempo da animação
    const minBootTimer = setTimeout(() => {
      if (mounted) setBooting(false)
    }, 3200)

    void checkCoreHealth()
    document.addEventListener('visibilitychange', handleVisibilityChange)

    const unlistenReady = onScanEvent("core:ready", () => {
      if (mounted) {
        lastOnline = true
        setCoreOnline(true)
        setBooting(false)
        scheduleCoreHealth(30_000)
      }
    })
    const unlistenError = onScanEvent("core:error", () => {
      if (mounted) {
        lastOnline = false
        setCoreOnline(false)
        scheduleCoreHealth(5_000)
      }
    })

    return () => {
      mounted = false
      clearTimeout(minBootTimer)
      clearHealthTimer()
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      void unlistenReady.then((fn) => fn())
      void unlistenError.then((fn) => fn())
    }
  }, [])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 4800)
    return () => clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (!appSettings.general.showNotifications) {
      setNotice(null)
    }
  }, [appSettings.general.showNotifications])

  useEffect(() => {
    function syncFullscreenState() {
      if (!document.fullscreenElement) setFocusMode(false)
    }
    document.addEventListener('fullscreenchange', syncFullscreenState)
    return () => document.removeEventListener('fullscreenchange', syncFullscreenState)
  }, [])

  function pushNotice(next: Exclude<Notice, null>) {
    if (appSettings.general.showNotifications) {
      setNotice(next)
    }
  }

  function rememberScan(next: RecentScan) {
    setRecentScans(current => {
      const updated = upsertRecentScan(current, next)
      void saveRecentScans(updated)
        .catch(err => logEvent('warn', 'recent_scans.save_failed', { error: errorMessage(err) }))
      return updated
    })
  }

  useEffect(() => {
    if (!latestSummary || !activeScanId) return
    rememberScan({
      scanId: activeScanId,
      target: latestSummary.target_value || target || activePlan?.target_value || '',
      profile,
      status: latestSummary.status,
      assetsFound: latestSummary.assets_found,
      findingsCount: latestSummary.findings_count,
      updatedAt: new Date().toISOString(),
    })
  }, [activePlan?.target_value, activeScanId, latestSummary, profile, target])

  async function handleAnalyze(t: string, p: string, authorizationNote: string) {
    const selectedProfile = p as ScanProfile
    setTarget(t)
    setProfile(selectedProfile)
    useScanStore.getState().reset()
    try {
      const plan = await orbit.analyzeTarget({
        raw_input: t,
        project_id: "",
        profile: selectedProfile,
        authorization_note: authorizationNote || "authorized desktop scan",
      })
      useScanStore.getState().setActiveScan(plan.scan_id)
      useScanStore.getState().setPlan(plan)
      rememberScan({
        scanId: plan.scan_id,
        target: plan.target_value || t,
        profile: selectedProfile,
        status: 'planned',
        assetsFound: 0,
        findingsCount: 0,
        updatedAt: new Date().toISOString(),
      })
      logEvent('info', 'scan.plan_created', { scanId: plan.scan_id, target: plan.target_value || t, profile: selectedProfile })
      setScreen('plan')
    } catch (err) {
      const message = errorMessage(err)
      useScanStore.getState().setError(message)
      logEvent('error', 'scan.analyze_failed', { target: t, message })
      pushNotice({ kind: 'error', message: `Falha ao analisar target: ${message}` })
    }
  }

  async function handleStartScan(disabledModules?: string[], moduleStages?: string[][]) {
    const plan = useScanStore.getState().plan
    if (!plan) return
    try {
      const selectedDisabledModules = disabledModules ?? []
      const modulePolicy = await orbit.previewScanModulePolicy(plan.scan_id, selectedDisabledModules, moduleStages)
      const requiredModules = new Set(modulePolicy.effective_modules)
      const toolState = await orbit.checkToolsFull()
      const missingTools = toolState.tools.filter(tool =>
        tool.status === 'missing' && tool.required_for.some(moduleId => requiredModules.has(moduleId))
      )
      if (missingTools.length > 0) {
        const names = missingTools.map(tool => tool.name).slice(0, 4).join(', ')
        logEvent('warn', 'scan.preflight_blocked', {
          scanId: plan.scan_id,
          missing: missingTools.map(tool => tool.id),
        })
        pushNotice({
          kind: 'error',
          message: `Preflight bloqueou o scan: instale ${names}${missingTools.length > 4 ? '…' : ''}.`,
        })
        setScreen('tools')
        return
      }

      await orbit.setModuleTimeouts(appSettings.moduleTimeouts)

      const startOptions = {
        disabledModules: selectedDisabledModules,
        rateLimitPerSec: rateLimitForProfile(profile, appSettings.scan.globalRateLimit),
        ...(moduleStages ? { moduleStages } : {}),
      }
      if (plan.requires_approval) {
        await orbit.approveScan(plan.scan_id, startOptions)
      } else {
        await orbit.startScan(plan.scan_id, startOptions)
      }
      useScanStore.getState().setStatus('running')
      rememberScan({
        scanId: plan.scan_id,
        target: plan.target_value || target,
        profile,
        status: 'running',
        assetsFound: 0,
        findingsCount: 0,
        updatedAt: new Date().toISOString(),
      })
      logEvent('info', 'scan.started', {
        scanId: plan.scan_id,
        disabledModules: modulePolicy.disabled_modules,
        blockedModules: modulePolicy.blocked_modules.map(mod => mod.module_id),
        customStageOrder: Boolean(moduleStages?.length),
      })
      setScreen('progress')
    } catch (err) {
      const message = errorMessage(err)
      useScanStore.getState().setError(message)
      logEvent('error', 'scan.start_failed', { scanId: plan.scan_id, message })
      pushNotice({ kind: 'error', message: `Falha ao iniciar scan: ${message}` })
    }
  }

  function handleViewFindings() {
    setScreen('findings')
  }

  async function handleCancel() {
    const scanId = useScanStore.getState().activeScanId
    if (scanId) {
      try {
        await orbit.cancelScan(scanId)
        const summary = await orbit.getScanSummary(scanId)
        useScanStore.getState().setSummary(summary)
        if (summary.status === 'cancelled') {
          logEvent('warn', 'scan.cancelled', { scanId })
        } else {
          logEvent('info', 'scan.cancel_noop', { scanId, status: summary.status })
        }
      } catch (err) {
        const message = errorMessage(err)
        pushNotice({ kind: 'error', message: `Falha ao cancelar scan: ${message}` })
        logEvent('error', 'scan.cancel_failed', { scanId, message })
        return
      }
    }
    setScreen('target')
  }

  async function handlePause() {
    const scanId = useScanStore.getState().activeScanId
    if (scanId) {
      try {
        await orbit.pauseScan(scanId)
        useScanStore.getState().setStatus('paused')
        logEvent('info', 'scan.pause_requested', { scanId })
      } catch (err) {
        const message = errorMessage(err)
        logEvent('error', 'scan.pause_failed', { scanId, message })
        pushNotice({ kind: 'error', message: `Falha ao pausar scan: ${message}` })
      }
    }
  }

  async function handleResume() {
    const scanId = useScanStore.getState().activeScanId
    if (scanId) {
      try {
        await orbit.resumeScan(scanId)
        useScanStore.getState().setStatus('running')
        logEvent('info', 'scan.resume_requested', { scanId })
      } catch (err) {
        const message = errorMessage(err)
        logEvent('error', 'scan.resume_failed', { scanId, message })
        pushNotice({ kind: 'error', message: `Falha ao retomar scan: ${message}` })
      }
    }
  }

  async function handleRetryModule(moduleId: string) {
    const scanState = useScanStore.getState()
    const scanId = scanState.activeScanId
    if (!scanId) {
      pushNotice({ kind: 'error', message: 'Nenhum scan ativo para repetir módulo.' })
      return
    }
    if (scanState.status === 'running' || scanState.status === 'paused' || scanState.status === 'planning' || scanState.status === 'awaiting_approval') {
      pushNotice({ kind: 'error', message: 'Retry de módulo fica disponível quando o scan atual terminar.' })
      logEvent('info', 'scan.module_retry_deferred', { scanId, moduleId, status: scanState.status })
      return
    }
    try {
      const moduleName = scanState.moduleStates[moduleId]?.name ?? moduleId
      await orbit.retryModule(scanId, moduleId)
      useScanStore.getState().setModuleStarted(moduleId, moduleName, useScanStore.getState().moduleStates[moduleId]?.stage)
      logEvent('info', 'scan.module_retry_requested', { scanId, moduleId })
      pushNotice({ kind: 'success', message: `Retry iniciado: ${moduleName}` })
    } catch (err) {
      const message = errorMessage(err)
      if (isRetryRunningConflict(message)) {
        try {
          const summary = await orbit.getScanSummary(scanId)
          useScanStore.getState().setSummary(summary)
        } catch {
          useScanStore.getState().setStatus('running')
        }
        handleNav('progress')
        pushNotice({ kind: 'error', message: 'O scan ainda está em execução. Retry fica disponível após concluir.' })
        logEvent('info', 'scan.module_retry_conflict_resynced', { scanId, moduleId })
        return
      }
      logEvent('error', 'scan.module_retry_failed', { scanId, moduleId, message })
      pushNotice({ kind: 'error', message: `Falha ao repetir módulo: ${message}` })
    }
  }

  async function handleExport(fmt: ExportFormat, reportType?: ReportType) {
    const scanState = useScanStore.getState()
    if (!scanState.activeScanId) {
      pushNotice({ kind: 'error', message: 'Nenhum scan ativo para exportar.' })
      return
    }
    try {
      let path: string
      if (fmt === 'zip') {
        const firstFinding = scanState.findings[0]
        if (!firstFinding) {
          pushNotice({ kind: 'error', message: 'Nenhuma evidência disponível para exportar em ZIP.' })
          return
        }
        path = await orbit.exportEvidence(firstFinding.id)
      } else {
        path = await orbit.generateReport(scanState.activeScanId, fmt, reportType ?? 'technical')
      }
      logEvent('info', 'report.exported', { scanId: scanState.activeScanId, format: fmt, path })
      pushNotice({ kind: 'success', message: `Exportado: ${path}` })
    } catch (err) {
      logEvent('error', 'report.export_failed', { scanId: useScanStore.getState().activeScanId, format: fmt, message: errorMessage(err) })
      pushNotice({ kind: 'error', message: `Falha ao exportar ${fmt}: ${errorMessage(err)}` })
    }
  }

  async function handleFindingStatusChange(id: string, status: FindingStatus) {
    try {
      await orbit.updateFindingStatus(id, status)
      useScanStore.getState().updateFindingStatus(id, status)
    } catch (err) {
      pushNotice({ kind: 'error', message: `Falha ao atualizar finding: ${errorMessage(err)}` })
      throw err
    }
  }

  function handleNav(nextScreen: Screen) {
    setScreen(nextScreen)
    setSettingsOpen(false)
    setCommandOpen(false)
    if (nextScreen !== 'progress') setFocusMode(false)
  }

  async function handleToggleFocus() {
    const next = !focusMode
    setFocusMode(next)
    try {
      if (next && document.fullscreenEnabled && !document.fullscreenElement) {
        await document.documentElement.requestFullscreen()
      } else if (!next && document.fullscreenElement) {
        await document.exitFullscreen()
      }
    } catch {
      // Visual focus mode still works if the OS/browser denies fullscreen.
    }
  }

  async function handleUseRecent(recent: RecentScan) {
    setTarget(recent.target)
    setProfile(recent.profile)
    useScanStore.getState().reset()
    useScanStore.getState().setActiveScan(recent.scanId)
    try {
      const snapshot = await orbit.getScanSnapshot(recent.scanId)
      if (!snapshot.summary) throw new Error(snapshot.errors.summary ?? 'Resumo do scan indisponível')
      useScanStore.getState().setSummary(snapshot.summary)
      snapshot.jobs?.forEach(job => useScanStore.getState().setModuleFromJob(job))
      snapshot.findings?.forEach(finding => useScanStore.getState().addFinding(finding))
      snapshot.assets?.forEach(asset => useScanStore.getState().addAsset(asset))
      logEvent('info', 'recent_scan.reopened', { scanId: recent.scanId })
      handleNav(snapshot.summary.status === 'completed' ? 'report' : 'progress')
    } catch (err) {
      setPrefill({ target: recent.target, profile: recent.profile, nonce: Date.now() })
      handleNav('target')
      pushNotice({ kind: 'error', message: `Falha ao reabrir scan; target carregado para repetir: ${errorMessage(err)}` })
    }
  }

  function handleClearRecentScans() {
    setRecentScans([])
    void saveRecentScans([])
      .catch(err => logEvent('warn', 'recent_scans.save_failed', { error: errorMessage(err) }))
    logEvent('info', 'recent_scans.cleared')
  }

  return (
    <div style={{
      width: '100vw', height: '100vh',
      display: 'flex', overflow: 'hidden',
      background: 'var(--app-window-background, var(--app-bg-base, var(--bg-base)))',
      fontFamily: 'var(--app-font-family)',
    }}>
      <CoreBooting visible={booting && appSettings.general.bootAnimation} />
      {!(focusMode && screen === 'progress') && (
        <AppSidebar
          current={screen}
          onNav={handleNav}
          onSettings={() => setSettingsOpen(open => !open)}
          settingsOpen={settingsOpen}
          hasActiveScan={hasActiveScan}
          coreOnline={coreOnline}
        />
      )}

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <Suspense fallback={<ScreenLoading />}>
        {screen === 'target' && (
          <TargetInput
            onAnalyze={handleAnalyze}
            coreOnline={coreOnline}
            recentScans={recentScans}
            prefill={prefill}
          />
        )}

        {screen === 'plan' && (
          <ScanPlanRoute
            target={target}
            profile={profile}
            settings={appSettings}
            onSettingsChange={setAppSettings}
            onStart={handleStartScan}
            onBack={() => setScreen('target')}
          />
        )}

        {screen === 'progress' && (
          <ScanProgressRoute
            target={target}
            onViewFindings={handleViewFindings}
            onCancel={handleCancel}
            onPause={handlePause}
            onResume={handleResume}
            onRetryModule={handleRetryModule}
            focusMode={focusMode}
            onToggleFocus={handleToggleFocus}
          />
        )}

        {screen === 'findings' && (
          <FindingsRoute
            onStatusChange={handleFindingStatusChange}
            onViewProgress={() => handleNav('progress')}
            onViewReport={() => handleNav('report')}
          />
        )}

        {screen === 'report' && (
          <ReportRoute
            target={target}
            profile={profile}
            branding={appSettings.branding}
            onExport={handleExport}
          />
        )}

        {screen === 'tools' && (
          <Tools />
        )}

        {screen === 'recent' && (
          <RecentScans
            scans={recentScans}
            onUse={handleUseRecent}
            onClear={handleClearRecentScans}
          />
        )}
        </Suspense>
      </div>

      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsPanel
            open={settingsOpen}
            settings={appSettings}
            savedAt={settingsSavedAt}
            onChange={setAppSettings}
            onClose={() => setSettingsOpen(false)}
          />
        </Suspense>
      )}

      <CommandPalette
        open={commandOpen}
        currentScreen={screen}
        hasActiveScan={hasActiveScan}
        recentScans={recentScans}
        shortcuts={appSettings.shortcuts}
        onClose={() => setCommandOpen(false)}
        onNavigate={handleNav}
        onSettings={() => {
          setSettingsOpen(true)
          setCommandOpen(false)
        }}
        onCancelScan={handleCancel}
        onUseRecent={handleUseRecent}
      />

      {!appSettings.general.firstRunComplete && (
        <OnboardingOverlay
          onDone={() => setAppSettings(current => ({
            ...current,
            general: { ...current.general, firstRunComplete: true },
          }))}
        />
      )}

      {notice && (
        <div
          role={notice.kind === 'error' ? 'alert' : 'status'}
          style={{
            position: 'fixed',
            right: 24,
            bottom: 24,
            maxWidth: 520,
            padding: '12px 14px 12px 16px',
            borderRadius: 6,
            border: `1px solid ${notice.kind === 'error' ? 'rgba(255,59,48,0.45)' : 'rgba(0,229,229,0.45)'}`,
            background: 'var(--app-bg-surface, var(--bg-surface))',
            color: notice.kind === 'error' ? 'var(--critical)' : 'var(--accent-teal)',
            boxShadow: '0 16px 36px rgba(0,0,0,0.35)',
            fontSize: 11,
            lineHeight: 1.5,
            letterSpacing: '0.08em',
            zIndex: 50,
            whiteSpace: 'normal',
            wordBreak: 'break-word',
            display: 'flex',
            alignItems: 'flex-start',
            gap: 12,
          }}
        >
          <span style={{ flex: 1 }}>{notice.message}</span>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setNotice(null)}
            style={{
              border: 'none',
              background: 'transparent',
              color: 'inherit',
              cursor: 'pointer',
              fontFamily: 'inherit',
              fontSize: 12,
              lineHeight: 1,
              padding: 2,
            }}
          >
            ×
          </button>
        </div>
      )}
    </div>
  )
}
