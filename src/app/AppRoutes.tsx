import React, { Suspense } from 'react'
import { TargetInput } from '../screens/TargetInput'
import type { Screen } from './navigation'
import type { FindingStatus, ScanProfile } from '../lib/tauri'
import type { AppSettings } from '../store/settings'
import { useScanStore } from '../store/scan'
import type { RecentScan } from '../store/recentScans'
import type {
  AnalyzeHandler,
  AsyncAction,
  FindingStatusHandler,
  ReportExportHandler,
  RetryModuleHandler,
  ScanStartHandler,
} from './appTypes'

const ScanPlan = React.lazy(() => import('../screens/ScanPlan').then(module => ({ default: module.ScanPlan })))
const ScanProgress = React.lazy(() => import('../screens/ScanProgress').then(module => ({ default: module.ScanProgress })))
const Findings = React.lazy(() => import('../screens/Findings').then(module => ({ default: module.Findings })))
const Report = React.lazy(() => import('../screens/Report').then(module => ({ default: module.Report })))
const Tools = React.lazy(() => import('../screens/Tools').then(module => ({ default: module.Tools })))
const DnsPage = React.lazy(() => import('../features/dns/DnsPage').then(module => ({ default: module.DnsPage })))
const RecentScans = React.lazy(() => import('../screens/RecentScans').then(module => ({ default: module.RecentScans })))

interface AppRoutesProps {
  screen: Screen
  target: string
  profile: ScanProfile
  settings: AppSettings
  focusMode: boolean
  coreOnline: boolean
  recentScans: RecentScan[]
  prefill: { target: string; profile: ScanProfile; nonce: number } | null
  onAnalyze: AnalyzeHandler
  onSettingsChange: React.Dispatch<React.SetStateAction<AppSettings>>
  onStartScan: ScanStartHandler
  onBackToTarget: () => void
  onViewFindings: () => void
  onCancel: AsyncAction
  onPause: AsyncAction
  onResume: AsyncAction
  onRetryModule: RetryModuleHandler
  onToggleFocus: AsyncAction
  onFindingStatusChange: FindingStatusHandler
  onViewProgress: () => void
  onViewReport: () => void
  onExport: ReportExportHandler
  onUseRecent: (recent: RecentScan) => Promise<void>
  onClearRecentScans: () => void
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

function ScanPlanRoute({
  target,
  profile,
  settings,
  onSettingsChange,
  onStart,
  onBack,
}: {
  target: string
  profile: ScanProfile
  settings: AppSettings
  onSettingsChange: React.Dispatch<React.SetStateAction<AppSettings>>
  onStart: ScanStartHandler
  onBack: () => void
}) {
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

function ScanProgressRoute({
  target,
  focusMode,
  onViewFindings,
  onCancel,
  onPause,
  onResume,
  onRetryModule,
  onToggleFocus,
}: {
  target: string
  focusMode: boolean
  onViewFindings: () => void
  onCancel: AsyncAction
  onPause: AsyncAction
  onResume: AsyncAction
  onRetryModule: RetryModuleHandler
  onToggleFocus: AsyncAction
}) {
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
  profile,
  onStatusChange,
  onViewProgress,
  onViewReport,
}: {
  profile: ScanProfile
  onStatusChange: FindingStatusHandler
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
      profile={profile}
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

export function AppRoutes({
  screen,
  target,
  profile,
  settings,
  focusMode,
  coreOnline,
  recentScans,
  prefill,
  onAnalyze,
  onSettingsChange,
  onStartScan,
  onBackToTarget,
  onViewFindings,
  onCancel,
  onPause,
  onResume,
  onRetryModule,
  onToggleFocus,
  onFindingStatusChange,
  onViewProgress,
  onViewReport,
  onExport,
  onUseRecent,
  onClearRecentScans,
}: AppRoutesProps) {
  return (
    <Suspense fallback={<ScreenLoading />}>
      {screen === 'target' && (
        <TargetInput
          onAnalyze={onAnalyze}
          coreOnline={coreOnline}
          recentScans={recentScans}
          prefill={prefill}
        />
      )}

      {screen === 'plan' && (
        <ScanPlanRoute
          target={target}
          profile={profile}
          settings={settings}
          onSettingsChange={onSettingsChange}
          onStart={onStartScan}
          onBack={onBackToTarget}
        />
      )}

      {screen === 'progress' && (
        <ScanProgressRoute
          target={target}
          onViewFindings={onViewFindings}
          onCancel={onCancel}
          onPause={onPause}
          onResume={onResume}
          onRetryModule={onRetryModule}
          focusMode={focusMode}
          onToggleFocus={onToggleFocus}
        />
      )}

      {screen === 'findings' && (
        <FindingsRoute
          profile={profile}
          onStatusChange={onFindingStatusChange}
          onViewProgress={onViewProgress}
          onViewReport={onViewReport}
        />
      )}

      {screen === 'report' && (
        <ReportRoute
          target={target}
          profile={profile}
          branding={settings.branding}
          onExport={onExport}
        />
      )}

      {screen === 'tools' && (
        <Tools />
      )}

      {screen === 'dns' && (
        <DnsPage />
      )}

      {screen === 'recent' && (
        <RecentScans
          scans={recentScans}
          onUse={onUseRecent}
          onClear={onClearRecentScans}
        />
      )}
    </Suspense>
  )
}
