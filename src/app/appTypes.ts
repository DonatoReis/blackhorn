import type { FindingStatus, ScanProfile } from '../lib/tauri'

export type Notice = { kind: 'success' | 'error'; message: string } | null
export type ExportFormat = 'html' | 'pdf' | 'json' | 'zip' | 'csv' | 'sarif' | 'markdown'
export type ReportType = 'technical' | 'executive'
export type ReportExportHandler = (fmt: ExportFormat, reportType?: ReportType) => Promise<void>
export type FindingStatusHandler = (id: string, status: FindingStatus) => Promise<void>
export type ScanStartHandler = (disabledModules?: string[], moduleStages?: string[][]) => Promise<void>
export type AnalyzeHandler = (target: string, profile: string, authorizationNote: string) => Promise<void>
export type RetryModuleHandler = (moduleId: string) => Promise<void>
export type AsyncAction = () => Promise<void>
export type ScanProfileValue = ScanProfile
