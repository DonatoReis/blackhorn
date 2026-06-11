import React, { Suspense, useState, useEffect } from 'react'
import { CoreBooting } from './components/orbit/CoreBooting'
import { CommandPalette } from './components/orbit/CommandPalette'
import { OnboardingOverlay } from './components/orbit/OnboardingOverlay'
import { AppSidebar } from './app/AppSidebar'
import { AppRoutes } from './app/AppRoutes'
import { QuickTargetApp } from './app/QuickTargetApp'
import { setModuleTimeouts } from './features/tools/moduleSettingsClient'
import { checkToolsFull } from './features/tools/toolsClient'
import { updateFindingStatus } from './features/findings/findingsClient'
import {
  analyzeTarget,
  approveScan,
  cancelScan,
  getScanSnapshot,
  getScanSummary,
  pauseScan,
  previewScanModulePolicy,
  resumeScan,
  retryModule,
  startScan,
} from './features/scans/scanClient'
import { isRetryRunningConflict, rateLimitForProfile } from './app/appRuntime'
import { useAppSettingsState } from './app/useAppSettingsState'
import { useCoreHealth } from './app/useCoreHealth'
import { useGlobalShortcuts } from './app/useGlobalShortcuts'
import { useNoticeState } from './app/useNoticeState'
import { useQuickTargetPlanListener } from './app/useQuickTargetPlanListener'
import { useRecentScansState } from './app/useRecentScansState'
import type { Screen } from './app/navigation'
import { formatTauriError, type FindingStatus, type ScanProfile } from './lib/tauri'
import { exportEvidence, generateReport } from './features/reports/reportClient'
import { useScan } from './hooks/useScan'
import { useScanStore } from './store/scan'
import { fingerprintLogValue, logEvent } from './lib/logger'
import type { RecentScan } from './store/recentScans'
import type { ExportFormat, ReportType } from './app/appTypes'

const SettingsPanel = React.lazy(() => import('./components/orbit/SettingsPanel').then(module => ({ default: module.SettingsPanel })))
const IS_QUICK_TARGET_WINDOW = new URLSearchParams(window.location.search).get('quick') === 'target'

function errorMessage(err: unknown) {
  return formatTauriError(err)
}

// ── App ────────────────────────────────────────────────────────────────────────

export default function App() {
  if (IS_QUICK_TARGET_WINDOW) return <QuickTargetApp />

  const [screen, setScreen] = useState<Screen>('target')
  const [target, setTarget] = useState('')
  const [profile, setProfile] = useState<ScanProfile>('standard')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [commandOpen, setCommandOpen] = useState(false)
  const { appSettings, setAppSettings, settingsSavedAt } = useAppSettingsState()
  const { clearRecentScans, recentScans, rememberScan } = useRecentScansState()
  const [prefill, setPrefill] = useState<{ target: string; profile: ScanProfile; nonce: number } | null>(null)
  const [focusMode, setFocusMode] = useState(false)
  const { notice, pushNotice, setNotice } = useNoticeState(appSettings.general.showNotifications)
  const { booting, clearBooting, coreOnline } = useCoreHealth()
  const activeScanId = useScanStore(state => state.activeScanId)
  const activePlan = useScanStore(state => state.plan)
  const latestSummary = useScanStore(state => state.summary)
  useScan(activeScanId)
  const hasActiveScan = !!activeScanId
  const showNavigationRail = !(focusMode && screen === 'progress')

  useGlobalShortcuts({
    shortcuts: appSettings.shortcuts,
    hasActiveScan,
    onNavigate: handleNav,
    onToggleCommandPalette: () => {
      setCommandOpen(open => !open)
      setSettingsOpen(false)
    },
    onToggleSettings: () => {
      setSettingsOpen(open => !open)
      setCommandOpen(false)
    },
  })

  useQuickTargetPlanListener({
    rememberScan,
    clearBooting,
    setCommandOpen,
    setFocusMode,
    setProfile,
    setScreen,
    setSettingsOpen,
    setTarget,
  })

  useEffect(() => {
    function syncFullscreenState() {
      if (!document.fullscreenElement) setFocusMode(false)
    }
    document.addEventListener('fullscreenchange', syncFullscreenState)
    return () => document.removeEventListener('fullscreenchange', syncFullscreenState)
  }, [])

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
      const plan = await analyzeTarget({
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
      logEvent('info', 'scan.plan_created', { scanId: plan.scan_id, targetHash: fingerprintLogValue(plan.target_value || t), profile: selectedProfile })
      setScreen('plan')
    } catch (err) {
      const message = errorMessage(err)
      useScanStore.getState().setError(message)
      logEvent('error', 'scan.analyze_failed', { targetHash: fingerprintLogValue(t), message })
      pushNotice({ kind: 'error', message: `Falha ao analisar target: ${message}` })
    }
  }

  async function handleStartScan(disabledModules?: string[], moduleStages?: string[][]) {
    const plan = useScanStore.getState().plan
    if (!plan) return
    try {
      const selectedDisabledModules = disabledModules ?? []
      const modulePolicy = await previewScanModulePolicy(plan.scan_id, selectedDisabledModules, moduleStages)
      const requiredModules = new Set(modulePolicy.effective_modules)
      const toolState = await checkToolsFull()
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

      await setModuleTimeouts(appSettings.moduleTimeouts)

      const startOptions = {
        disabledModules: selectedDisabledModules,
        rateLimitPerSec: rateLimitForProfile(profile, appSettings.scan.globalRateLimit),
        ...(moduleStages ? { moduleStages } : {}),
      }
      if (plan.requires_approval) {
        await approveScan(plan.scan_id, startOptions)
      } else {
        await startScan(plan.scan_id, startOptions)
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
        await cancelScan(scanId)
        const summary = await getScanSummary(scanId)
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
        await pauseScan(scanId)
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
        await resumeScan(scanId)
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
      await retryModule(scanId, moduleId)
      useScanStore.getState().setModuleStarted(moduleId, moduleName, useScanStore.getState().moduleStates[moduleId]?.stage)
      logEvent('info', 'scan.module_retry_requested', { scanId, moduleId })
      pushNotice({ kind: 'success', message: `Retry iniciado: ${moduleName}` })
    } catch (err) {
      const message = errorMessage(err)
      if (isRetryRunningConflict(message)) {
        try {
          const summary = await getScanSummary(scanId)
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
        path = await exportEvidence(firstFinding.id)
      } else {
        path = await generateReport(scanState.activeScanId, fmt, reportType ?? 'technical')
      }
      logEvent('info', 'report.exported', { scanId: scanState.activeScanId, format: fmt, pathHash: fingerprintLogValue(path) })
      pushNotice({ kind: 'success', message: `Exportado: ${path}` })
    } catch (err) {
      logEvent('error', 'report.export_failed', { scanId: useScanStore.getState().activeScanId, format: fmt, message: errorMessage(err) })
      pushNotice({ kind: 'error', message: `Falha ao exportar ${fmt}: ${errorMessage(err)}` })
    }
  }

  async function handleFindingStatusChange(id: string, status: FindingStatus) {
    try {
      await updateFindingStatus(id, status)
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
      const snapshot = await getScanSnapshot(recent.scanId)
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
    clearRecentScans()
  }

  return (
    <div style={{
      width: '100vw', height: '100vh',
      display: 'flex', overflow: 'hidden',
      background: 'var(--app-shell-background, var(--app-window-background, var(--app-bg-base, var(--bg-base))))',
      backdropFilter: 'var(--app-shell-backdrop-filter, none)',
      WebkitBackdropFilter: 'var(--app-shell-backdrop-filter, none)',
      fontFamily: 'var(--app-font-family)',
    }}>
      <CoreBooting visible={booting && appSettings.general.bootAnimation} />
      {showNavigationRail && (
        <AppSidebar
          current={screen}
          onNav={handleNav}
          onSettings={() => setSettingsOpen(open => !open)}
          settingsOpen={settingsOpen}
          hasActiveScan={hasActiveScan}
          coreOnline={coreOnline}
        />
      )}

      <div style={{
        flex: 1,
        minWidth: 0,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        paddingLeft: showNavigationRail ? 'var(--app-nav-rail-offset, 88px)' : 0,
      }}>
        <AppRoutes
          screen={screen}
          target={target}
          profile={profile}
          settings={appSettings}
          focusMode={focusMode}
          coreOnline={coreOnline}
          recentScans={recentScans}
          prefill={prefill}
          onAnalyze={handleAnalyze}
          onSettingsChange={setAppSettings}
          onStartScan={handleStartScan}
          onBackToTarget={() => setScreen('target')}
          onViewFindings={handleViewFindings}
          onCancel={handleCancel}
          onPause={handlePause}
          onResume={handleResume}
          onRetryModule={handleRetryModule}
          onToggleFocus={handleToggleFocus}
          onFindingStatusChange={handleFindingStatusChange}
          onViewProgress={() => handleNav('progress')}
          onViewReport={() => handleNav('report')}
          onExport={handleExport}
          onUseRecent={handleUseRecent}
          onClearRecentScans={handleClearRecentScans}
        />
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
