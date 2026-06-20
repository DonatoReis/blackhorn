import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const REPO_ONLY = process.argv.includes("--repo-only") || process.env.BLACKHORN_AUDIT_REPO_ONLY === "1";
const GUIDES_DIR = process.env.BLACKHORN_GUIDES_DIR || join(homedir(), "Downloads", "Guias_praticos");
const AUDIT_REPORT = "docs/auditoria-por-arquivo-2026-06-03.md";
const REQUIRED_GUIDES = [
  "dicas.md",
  "guia-go-1.26-chi-v5.md",
  "guia-tauri-v2-react-ts.md",
];

function git(args) {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();
}

function normalizePath(path) {
  return path.split("\\").join("/");
}

async function readJSON(path) {
  return JSON.parse(await readFile(join(ROOT, path), "utf8"));
}

async function readText(path) {
  return readFile(join(ROOT, path), "utf8");
}

async function* walk(dir, skip = new Set()) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = join(dir, entry.name);
    const rel = normalizePath(relative(ROOT, full));
    if (entry.isDirectory()) {
      if ([...skip].some((item) => rel === item || rel.startsWith(`${item}/`))) continue;
      yield* walk(full, skip);
      continue;
    }
    yield { full, rel };
  }
}

function parseCargoPackageVersion(cargoToml) {
  let inPackage = false;
  for (const line of cargoToml.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === "[package]") {
      inPackage = true;
      continue;
    }
    if (inPackage && trimmed.startsWith("[") && trimmed !== "[package]") break;
    if (!inPackage) continue;
    const match = line.match(/^version\s*=\s*"(?<version>[^"]+)"/);
    if (match?.groups?.version) return match.groups.version;
  }
  throw new Error("Cargo.toml [package] version not found");
}

async function assertGuidesPresent() {
  for (const guide of REQUIRED_GUIDES) {
    const path = join(GUIDES_DIR, guide);
    const info = await stat(path);
    assert.ok(info.size > 0, `${guide} must not be empty`);
  }
}

async function assertAuditCoverage() {
  const report = await readText(AUDIT_REPORT);
  const rows = [...report.matchAll(/^\| ([^|]+) \| ([^|]+) \| ([^|]*) \|$/gm)]
    .filter((match) => match[1] !== "Arquivo" && match[1] !== "---")
    .map((match) => ({
      file: match[1].trim(),
      status: match[2].trim(),
      evidence: match[3].trim(),
    }));
  const rowFiles = new Set(rows.map((row) => row.file));
  const worktreeFiles = git(["ls-files", "--cached", "--others", "--exclude-standard"])
    .split(/\r?\n/)
    .filter(Boolean)
    .filter((file) => !file.startsWith("src-tauri/target/") && !file.startsWith("dist/"));

  const missing = worktreeFiles.filter((file) => !rowFiles.has(file));
  const extras = rows.map((row) => row.file).filter((file) => !worktreeFiles.includes(file));
  assert.deepEqual(missing, [], "audit report must cover every tracked/untracked versionable file");
  assert.deepEqual(extras, [], "audit report must not contain files absent from the worktree index");

  const unsupported = rows.filter((row) => row.status !== "Conforme" && row.status !== "N/A");
  assert.deepEqual(unsupported, [], "audit report must have only Conforme or N/A statuses");

  const counts = rows.reduce((acc, row) => {
    acc[row.status] = (acc[row.status] || 0) + 1;
    return acc;
  }, {});
  assert.ok(report.includes(`- Conforme: ${counts.Conforme || 0}`), "Conforme count must match table");
  assert.ok(report.includes("- Parcial: 0"), "Parcial count must remain zero");
  assert.ok(report.includes(`- N/A: ${counts["N/A"] || 0}`), "N/A count must match table");
}

async function assertReactTauriPractices() {
  const pkg = await readJSON("package.json");
  const vite = await readText("vite.config.ts");
  assert.ok(pkg.dependencies.react.startsWith("^19."), "React 19 must be used");
  assert.ok(pkg.devDependencies["babel-plugin-react-compiler"], "React Compiler package must be installed");
  assert.ok(vite.includes("reactCompilerPreset"), "Vite must enable React Compiler");
  assert.ok(vite.includes("@rolldown/plugin-babel"), "React Compiler must run through Rolldown Babel plugin");

  const memoHits = [];
  const invokeHits = [];
  const allowedInvokeFiles = new Set([
    "src/features/dns/dnsClient.ts",
    "src/features/findings/findingsClient.ts",
    "src/features/tools/moduleSettingsClient.ts",
    "src/features/reports/reportClient.ts",
    "src/features/scans/scanClient.ts",
    "src/features/system/systemClient.ts",
    "src/features/tools/toolsClient.ts",
  ]);
  for await (const file of walk(join(ROOT, "src"), new Set())) {
    if (!/\.(ts|tsx)$/.test(file.rel)) continue;
    const text = await readFile(file.full, "utf8");
    if (/\b(useMemo|useCallback)\b|\bmemo\s*\(/.test(text)) memoHits.push(file.rel);
    if (/\binvoke(?:<[^>]+>)?\s*\(/.test(text) && !allowedInvokeFiles.has(file.rel)) invokeHits.push(file.rel);
  }
  assert.deepEqual(memoHits, [], "React Compiler rule: no manual memoization in src");
  assert.deepEqual(invokeHits, [], "Tauri invoke calls must stay in declared IPC wrapper files");

  const tauriApi = await readText("src/lib/tauri.ts");
  assert.ok(!tauriApi.includes("export const orbit"), "global orbit command object must stay removed");
  assert.ok(!tauriApi.includes('from "@tauri-apps/api/core"'), "shared tauri lib must not import invoke directly");
  const tauriEventNormalizers = await readText("src/lib/tauri-event-normalizers.ts");
  const tauriNormalizers = await readText("src/lib/tauri-normalizers.ts");
  const frontendLogger = await readText("src/lib/logger.ts");
  const appErrorBoundary = await readText("src/components/orbit/AppErrorBoundary.tsx");
  const moduleOutcomeContracts = await readText("scripts/module-outcome-contracts.mjs");
  const quickTarget = await readText("src/screens/TargetInput.tsx");
  const quickWindow = await readText("src-tauri/src/commands/window.rs");
  const networkTelemetry = await readText("src/hooks/useNetworkTelemetry.ts");
  const scanTimeline = await readText("src/components/orbit/ScanTimeline.tsx");
  const coreHealth = await readText("src/app/useCoreHealth.ts");
  const useScanHook = await readText("src/hooks/useScan.ts");
  const scanClient = await readText("src/features/scans/scanClient.ts");
  const scanLocales = await Promise.all([
    "src/i18n/locales/en/scan.json",
    "src/i18n/locales/es/scan.json",
    "src/i18n/locales/pt-BR/scan.json",
    "src/i18n/locales/ru/scan.json",
    "src/i18n/locales/zh/scan.json",
  ].map(async (path) => ({ path, json: await readJSON(path) })));
  assert.ok(scanClient.includes("DEFAULT_SCAN_SNAPSHOT_FINDINGS_LIMIT"), "scan snapshot must have bounded defaults");
  assert.ok(scanClient.includes("DEFAULT_SCAN_JOBS_LIMIT"), "scan jobs IPC wrapper must have bounded defaults");
  assert.ok(scanClient.includes("DEFAULT_SCAN_AUDIT_LIMIT"), "scan audit IPC wrapper must have bounded defaults");
  assert.ok(scanClient.includes('invoke<unknown>("get_scan_jobs"') && scanClient.includes("...optionalProp(\"offset\", options?.offset)"), "scan jobs IPC wrapper must support limit/offset");
  assert.ok(scanClient.includes('invoke<unknown>("get_scan_audit_log"') && scanClient.includes("...optionalProp(\"offset\", options?.offset)"), "scan audit IPC wrapper must support limit/offset");
  assert.ok(scanClient.includes("limit") && scanClient.includes("offset"), "large scan list commands must be paginated");
  assert.ok(frontendLogger.includes("export function sanitizeLogMessage"), "frontend logger must expose sanitized user-facing log messages");
  assert.ok(tauriApi.includes("sanitizeLogMessage(err.message)"), "formatTauriError must sanitize runtime error messages before UI display");
  assert.ok(tauriApi.includes("sanitizeLogMessage(String(err))"), "formatTauriError must sanitize unknown errors before UI display");
  assert.ok(tauriEventNormalizers.includes('import { sanitizeLogMessage } from "./logger"'), "event normalizers must reuse frontend log sanitization");
  assert.ok(tauriEventNormalizers.includes("stderr_preview: optionalOperationalText(raw?.stderr_preview)"), "event normalizers must sanitize stderr previews before state updates");
  assert.ok(tauriEventNormalizers.includes("stdout_preview: optionalOperationalText(raw?.stdout_preview)"), "event normalizers must sanitize stdout previews before state updates");
  assert.ok(tauriEventNormalizers.includes("preview: sanitizeOperationalText(raw?.preview)"), "event normalizers must sanitize output previews before state updates");
  assert.ok(tauriEventNormalizers.includes("error: sanitizeOperationalText(raw?.error, \"scan failed\")"), "event normalizers must sanitize scan failure messages before state updates");
  assert.ok(tauriNormalizers.includes('import { sanitizeLogMessage } from "./logger"'), "snapshot normalizers must reuse frontend log sanitization");
  assert.ok(tauriNormalizers.includes('optionalProp("stderr_preview", optionalOperationalText(raw?.stderr_preview))'), "snapshot normalizers must sanitize stderr previews");
  assert.ok(tauriNormalizers.includes('optionalProp("stdout_preview", optionalOperationalText(raw?.stdout_preview))'), "snapshot normalizers must sanitize stdout previews");
  assert.ok(tauriNormalizers.includes('optionalProp("error_message", optionalOperationalText(raw?.error_message))'), "snapshot normalizers must sanitize module error messages");
  assert.ok(tauriNormalizers.includes("details: sanitizeOperationalText("), "audit event normalizer must sanitize details before rendering");
  assert.ok(tauriNormalizers.includes("preview: sanitizeOperationalText(raw?.preview)"), "evidence normalizer must sanitize previews before rendering");
  assert.ok(appErrorBoundary.includes("sanitizeLogMessage(this.state.error.message)"), "React error boundary must not display raw error messages");
  assert.ok(quickTarget.includes("quick-target-input"), "quick target launcher must keep a dedicated input contract");
  assert.ok(quickTarget.includes("quick-profile-row"), "quick target launcher must keep scan profiles compact and single-surface");
  assert.ok(quickTarget.includes("useTranslation('common')"), "target input core labels must use common i18n");
  assert.ok(quickTarget.includes("tCommon('core.onlineShort')"), "target input compact online label must use common i18n");
  assert.ok(quickTarget.includes("tCommon('core.offlineShort')"), "target input compact offline label must use common i18n");
  assert.ok(quickTarget.includes("tCommon(coreOnline ? 'core.online' : 'core.offline')"), "target input full core badge must use common i18n");
  assert.ok(!quickTarget.includes("Security Orchestrator"), "target input logo subtitle must not be hardcoded");
  assert.ok(!quickTarget.includes("'CORE ONLINE'") && !quickTarget.includes("'CORE OFFLINE'"), "target input core badge must not hardcode full status labels");
  assert.ok(quickWindow.includes("transparent(true)"), "quick target window must remain transparent/glass for tray launcher UX");
  assert.ok(quickWindow.includes("position_above_dock"), "quick target window must open above the Dock");
  assert.ok(quickWindow.includes(".shadow(false)"), "quick target window must not render a native rectangular card behind the capsule");
  assert.ok(!quickWindow.includes("apply_window_glass(&window);\n            show_bottom_launcher"), "quick target window must not apply full-window vibrancy");
  assert.ok(quickWindow.includes(".visible(false)"), "quick target window must be positioned before first show to avoid center flash");
  assert.ok(quickWindow.includes("QUICK_HEIGHT: f64 = 124.0"), "quick target window must stay compact instead of opening as a large panel");
  assert.ok(networkTelemetry.includes("document.addEventListener('visibilitychange', handleVisibilityChange)"), "network telemetry must resume through visibilitychange");
  assert.ok(networkTelemetry.includes("clearTimer()"), "network telemetry must clear timers while hidden or disabled");
  assert.ok(!networkTelemetry.includes("schedule(8_000)"), "network telemetry must not poll while the document is hidden");
  assert.ok(scanTimeline.includes("document.addEventListener('visibilitychange', handleVisibilityChange)"), "scan timeline must resume through visibilitychange");
  assert.ok(scanTimeline.includes("if (document.hidden)") && scanTimeline.includes("timer = undefined"), "scan timeline must clear timers while hidden");
  assert.ok(!scanTimeline.includes("60_000"), "scan timeline must not poll audit log while the document is hidden");
  assert.ok(scanTimeline.includes("useTranslation('scan')"), "scan timeline user-facing copy must use scan i18n");
  assert.ok(!scanTimeline.includes("No audit events yet."), "scan timeline empty state must not be hardcoded");
  assert.ok(coreHealth.includes("document.addEventListener('visibilitychange', handleVisibilityChange)"), "core health must resume through visibilitychange");
  assert.ok(coreHealth.includes("clearHealthTimer()") && coreHealth.includes("if (document.hidden) return"), "core health must clear timers and avoid scheduling while hidden");
  assert.ok(!coreHealth.includes("CORE_HEALTH_HIDDEN_MS") && !coreHealth.includes("return CORE_HEALTH_HIDDEN_MS"), "core health must not poll periodically while the document is hidden");
  assert.ok(useScanHook.includes("document.addEventListener(\"visibilitychange\", handleVisibilityChange)"), "scan reconciliation must resume through visibilitychange");
  assert.ok(useScanHook.includes("if (document.hidden)") && useScanHook.includes("clearFallback();"), "scan reconciliation fallback must clear timers while hidden");
  assert.ok(!useScanHook.includes("FALLBACK_RECONCILE_HIDDEN_MS"), "scan reconciliation must not poll snapshots while the document is hidden");
  for (const locale of scanLocales) {
    assert.ok(locale.json.progress?.timeline?.loading, `${locale.path} must include progress.timeline.loading`);
    assert.ok(locale.json.progress?.timeline?.empty, `${locale.path} must include progress.timeline.empty`);
  }

  const dnsPage = await readText("src/features/dns/DnsPage.tsx");
  const dnsClient = await readText("src/features/dns/dnsClient.ts");
  const dnsUtils = await readText("src/features/dns/utils.ts");
  const dnsLocale = await readText("src/i18n/locales/pt-BR/dns.json");
  const dnsValidate = await readText("orbit-core/internal/dns/validate.go");
  const dnsTypes = await readText("orbit-core/internal/dns/types.go");
  const appNavigation = await readText("src/app/navigation.ts");
  const appRoutes = await readText("src/app/AppRoutes.tsx");
  const toolsScreen = await readText("src/screens/Tools.tsx");
  const systemClient = await readText("src/features/system/systemClient.ts");
  const moduleSettingsClient = await readText("src/features/tools/moduleSettingsClient.ts");
  const toolsClient = await readText("src/features/tools/toolsClient.ts");
  const toolUi = await readText("src/features/tools/toolUi.tsx");
  const coreBooting = await readText("src/components/orbit/CoreBooting.tsx");
  const dataMatrixFeed = await readText("src/components/orbit/DataMatrixFeed.tsx");
  const reconInventory = await readText("src/components/orbit/ReconInventoryPanel.tsx");
  const settingsDiagnostics = await readText("src/components/orbit/SettingsDiagnostics.tsx");
  const findingDetailPanel = await readText("src/components/orbit/FindingDetailPanel.tsx");
  const moduleOutcome = await readText("src/lib/moduleOutcome.ts");
  const moduleDetailPanel = await readText("src/components/orbit/ModuleDetailPanel.tsx");
  const scanProgressScreen = await readText("src/screens/ScanProgress.tsx");
  const scanProgressModel = await readText("src/screens/scanProgressModel.ts");
  const observabilityModel = await readText("src/components/orbit/observabilityModel.ts");
  const reportScreen = await readText("src/screens/Report.tsx");
  const reportClient = await readText("src/features/reports/reportClient.ts");
  const findingsClient = await readText("src/features/findings/findingsClient.ts");
  const reportLocales = await Promise.all([
    "src/i18n/locales/en/report.json",
    "src/i18n/locales/es/report.json",
    "src/i18n/locales/pt-BR/report.json",
    "src/i18n/locales/ru/report.json",
    "src/i18n/locales/zh/report.json",
  ].map(async (path) => ({ path, json: await readJSON(path) })));
  const commonLocales = await Promise.all([
    "src/i18n/locales/en/common.json",
    "src/i18n/locales/es/common.json",
    "src/i18n/locales/pt-BR/common.json",
    "src/i18n/locales/ru/common.json",
    "src/i18n/locales/zh/common.json",
  ].map(async (path) => {
    const text = await readText(path);
    return { path, text, json: JSON.parse(text) };
  }));
  assert.ok(appNavigation.includes("'dns'"), "DNS Analyzer must be part of internal app navigation");
  assert.ok(appRoutes.includes("features/dns/DnsPage"), "DNS Analyzer screen must lazy-load through AppRoutes");
  assert.ok(dnsPage.includes('useTranslation("dns")'), "DNS Analyzer screen must use the dns i18n namespace");
  assert.ok(dnsLocale.includes("DNS Analyzer"), "DNS Analyzer screen must have module header through i18n");
  assert.ok(dnsClient.includes('invoke<unknown>("dns_scan_udp"') && dnsClient.includes('invoke<unknown>("dns_compare_udp_dot"'), "DNS client must own DNS IPC wrappers by feature");
  assert.ok(!dnsClient.includes("orbit."), "DNS feature must not depend on the global orbit command object");
  assert.ok(!dnsUtils.includes("1.1.1.1"), "DNS quick chips must not include IPs while reverse lookup is unsupported");
  assert.ok(dnsValidate.includes("ValidationIPUnsupported"), "DNS backend validation must return stable translation codes");
  assert.ok(!dnsValidate.includes("domínio"), "DNS backend validation must not return user-facing localized copy");
  assert.ok(dnsTypes.includes("TechnicalNoteDoTHandshake"), "DNS core must return a translatable technical note code");
  assert.ok(dnsLocale.includes("não prova definitiva de censura"), "DNS DoT copy must avoid definitive censorship claims");
  assert.ok(reportClient.includes('invoke<string>("generate_report"'), "report feature client must own generate_report IPC");
  assert.ok(reportClient.includes('invoke<unknown>("get_report_history"'), "report feature client must own get_report_history IPC");
  assert.ok(reportClient.includes('invoke<unknown>("get_finding_evidence"'), "report feature client must own evidence IPC");
  assert.ok(reportClient.includes("DEFAULT_REPORT_HISTORY_LIMIT"), "report history IPC wrapper must keep bounded defaults");
  assert.ok(findingsClient.includes('invoke<unknown>("get_findings"'), "findings feature client must own get_findings IPC");
  assert.ok(findingsClient.includes('invoke<void>("update_finding_status"'), "findings feature client must own status mutation IPC");
  assert.ok(findingsClient.includes('invoke<void>("update_finding_notes"'), "findings feature client must own notes mutation IPC");
  assert.ok(findingsClient.includes('invoke<void>("update_finding_tags"'), "findings feature client must own tags mutation IPC");
  assert.ok(findingsClient.includes('invoke<string>("export_finding_github"'), "findings feature client must own GitHub export IPC");
  assert.ok(findingsClient.includes('invoke<string>("export_finding_jira"'), "findings feature client must own Jira export IPC");
  assert.ok(!findingsClient.includes("orbit."), "findings feature client must not depend on the global orbit command object");
  assert.ok(scanClient.includes('invoke<unknown>("analyze_target"'), "scan feature client must own target analysis IPC");
  assert.ok(scanClient.includes('invoke<void>("start_scan"'), "scan feature client must own start_scan IPC");
  assert.ok(scanClient.includes('invoke<unknown>("preview_scan_module_policy"'), "scan feature client must own module policy preview IPC");
  assert.ok(scanClient.includes('invoke<unknown>("get_scan_snapshot"'), "scan feature client must own scan snapshot IPC");
  assert.ok(scanClient.includes("DEFAULT_SCAN_SNAPSHOT_FINDINGS_LIMIT"), "scan snapshot IPC wrapper must keep bounded finding defaults");
  assert.ok(scanClient.includes("DEFAULT_SCAN_JOBS_LIMIT"), "scan jobs IPC wrapper must keep bounded defaults");
  assert.ok(scanClient.includes("DEFAULT_SCAN_AUDIT_LIMIT"), "scan audit IPC wrapper must keep bounded defaults");
  assert.ok(scanClient.includes('invoke<unknown>("get_scan_audit_log"'), "scan feature client must own scan audit log IPC");
  assert.ok(scanClient.includes('invoke<void>("complete_quick_target"'), "scan feature client must own quick target completion IPC");
  assert.ok(!scanClient.includes("orbit."), "scan feature client must not depend on the global orbit command object");
  assert.ok(systemClient.includes('invoke<unknown>("core_health"'), "system feature client must own core health IPC");
  assert.ok(systemClient.includes('invoke<unknown>("get_crash_log"'), "system feature client must own crash log IPC");
  assert.ok(systemClient.includes('invoke<unknown>("get_network_telemetry"'), "system feature client must own network telemetry IPC");
  assert.ok(systemClient.includes("setCurrentWindowBackgroundColor"), "system feature client must own native window background updates");
  assert.ok(systemClient.includes('@tauri-apps/plugin-updater'), "system feature client must own updater plugin access");
  assert.ok(systemClient.includes('@tauri-apps/plugin-process'), "system feature client must own relaunch plugin access for updater");
  assert.ok(!systemClient.includes("orbit."), "system feature client must not depend on the global orbit command object");
  assert.ok(!tauriApi.includes("invoke<"), "global tauri lib must not own command IPC");
  assert.ok(!tauriApi.includes('invoke<string>("generate_report"'), "global orbit wrapper must not own report generation IPC");
  assert.ok(!tauriApi.includes('invoke<unknown>("get_report_history"'), "global orbit wrapper must not own report history IPC");
  assert.ok(!tauriApi.includes('invoke<unknown>("get_finding_evidence"'), "global orbit wrapper must not own evidence IPC");
  assert.ok(!tauriApi.includes('invoke<unknown>("core_health"'), "global orbit wrapper must not own core health IPC");
  assert.ok(!tauriApi.includes('invoke<unknown>("get_crash_log"'), "global orbit wrapper must not own crash log IPC");
  assert.ok(!tauriApi.includes('invoke<unknown>("get_network_telemetry"'), "global orbit wrapper must not own network telemetry IPC");
  assert.ok(!tauriApi.includes("setCurrentWindowBackgroundColor"), "global orbit wrapper must not own native window background updates");
  assert.ok(!tauriApi.includes('@tauri-apps/plugin-updater'), "global orbit wrapper must not own updater plugin access");
  assert.ok(!tauriApi.includes('invoke<unknown>("get_findings"'), "global orbit wrapper must not own findings list IPC");
  assert.ok(!tauriApi.includes('invoke<void>("update_finding_status"'), "global orbit wrapper must not own finding status mutation IPC");
  assert.ok(!tauriApi.includes('invoke<void>("update_finding_notes"'), "global orbit wrapper must not own finding notes mutation IPC");
  assert.ok(!tauriApi.includes('invoke<void>("update_finding_tags"'), "global orbit wrapper must not own finding tags mutation IPC");
  assert.ok(!tauriApi.includes('invoke<string>("export_finding_github"'), "global orbit wrapper must not own GitHub finding export IPC");
  assert.ok(!tauriApi.includes('invoke<string>("export_finding_jira"'), "global orbit wrapper must not own Jira finding export IPC");
  assert.ok(!tauriApi.includes('invoke<unknown>("analyze_target"'), "global orbit wrapper must not own target analysis IPC");
  assert.ok(!tauriApi.includes('invoke<void>("start_scan"'), "global orbit wrapper must not own start_scan IPC");
  assert.ok(!tauriApi.includes('invoke<unknown>("preview_scan_module_policy"'), "global orbit wrapper must not own module policy preview IPC");
  assert.ok(!tauriApi.includes('invoke<unknown>("get_scan_snapshot"'), "global orbit wrapper must not own scan snapshot IPC");
  assert.ok(!tauriApi.includes('invoke<unknown>("get_scan_audit_log"'), "global orbit wrapper must not own scan audit log IPC");
  assert.ok(!tauriApi.includes('invoke<void>("complete_quick_target"'), "global orbit wrapper must not own quick target completion IPC");
  assert.ok(toolsClient.includes('invoke<unknown>("check_tools"'), "tools feature client must own check_tools IPC");
  assert.ok(toolsClient.includes('invoke<void>("download_tools"'), "tools feature client must own download_tools IPC");
  assert.ok(toolsClient.includes('invoke<void>("update_tool"'), "tools feature client must own update_tool IPC");
  assert.ok(toolsClient.includes('invoke<void>("repair_tools"'), "tools feature client must own repair_tools IPC");
  assert.ok(toolsClient.includes('invoke<unknown>("tool_diagnostic"'), "tools feature client must own tool_diagnostic IPC");
  assert.ok(!toolsClient.includes("orbit."), "tools feature client must not depend on the global orbit command object");
  assert.ok(moduleSettingsClient.includes('invoke<unknown>("get_module_settings_schema"'), "module settings feature client must own schema IPC");
  assert.ok(moduleSettingsClient.includes("MODULE_SETTINGS_SCHEMA_CACHE_MS"), "module settings schema IPC must keep bounded cache");
  assert.ok(moduleSettingsClient.includes("moduleSettingsSchemaInflight"), "module settings schema IPC must deduplicate inflight requests");
  assert.ok(moduleSettingsClient.includes('invoke<unknown>("get_module_settings"'), "module settings feature client must own runtime settings IPC");
  assert.ok(moduleSettingsClient.includes('invoke<void>("set_module_settings"'), "module settings feature client must own runtime settings mutation IPC");
  assert.ok(moduleSettingsClient.includes('invoke<void>("set_module_timeouts"'), "module settings feature client must own timeout mutation IPC");
  assert.ok(!moduleSettingsClient.includes("orbit."), "module settings feature client must not depend on the global orbit command object");
  assert.ok(!tauriApi.includes('invoke<unknown>("check_tools"'), "global orbit wrapper must not own tools check IPC");
  assert.ok(!tauriApi.includes('invoke<void>("download_tools"'), "global orbit wrapper must not own tools download IPC");
  assert.ok(!tauriApi.includes('invoke<void>("update_tool"'), "global orbit wrapper must not own tool update IPC");
  assert.ok(!tauriApi.includes('invoke<unknown>("tool_diagnostic"'), "global orbit wrapper must not own tool diagnostic IPC");
  assert.ok(!tauriApi.includes('invoke<unknown>("get_module_settings_schema"'), "global orbit wrapper must not own module settings schema IPC");
  assert.ok(!tauriApi.includes('invoke<unknown>("get_module_settings"'), "global orbit wrapper must not own module settings IPC");
  assert.ok(!tauriApi.includes('invoke<void>("set_module_settings"'), "global orbit wrapper must not own module settings mutation IPC");
  assert.ok(!tauriApi.includes('invoke<void>("set_module_timeouts"'), "global orbit wrapper must not own module timeout mutation IPC");
  assert.ok(toolsScreen.includes("redactDiagnosticPath"), "tools diagnostics must redact local user paths before rendering");
  assert.ok(toolsScreen.includes("redactDiagnosticPath(diagnostic.tools_dir)"), "tools diagnostics must redact tools_dir in UI");
  assert.ok(toolsScreen.includes("redactDiagnosticPath(resolvedPath)"), "tools diagnostics must redact resolved PATH in UI");
  assert.ok(toolsScreen.includes("redactDiagnosticPath(t.path)"), "tools diagnostics must redact external tool paths in UI");
  assert.ok(toolsScreen.includes("redactDiagnosticPath(issue)"), "tools diagnostics must redact permission issue paths in UI");
  assert.ok(toolsScreen.includes("ALLOWED_TOOL_DOC_HOSTS"), "tools docs links must use an explicit host allowlist");
  assert.ok(toolsScreen.includes("isAllowedToolDocsUrl"), "tools docs links must validate URL before opening");
  assert.ok(toolsScreen.includes("window.open(value, '_blank', 'noopener,noreferrer')"), "tools docs links must use noopener/noreferrer");
  assert.ok(toolsScreen.includes("opened.opener = null"), "tools docs links must clear opener defensively");
  assert.ok(!toolsScreen.includes("window.open(tool.docs_url, '_blank')"), "tools docs links must not open raw backend URLs");
  assert.ok(toolUi.includes("labelKey: 'installed'"), "tools status config must keep i18n label keys");
  assert.ok(!toolUi.includes("label: 'INSTALLED'") && !toolUi.includes("label: 'MISSING'"), "tools status config must not keep hardcoded user-facing labels");
  assert.ok(toolsScreen.includes("t(`tools.status.${sc.labelKey}`)"), "tools status badges must render through i18n");
  assert.ok(coreBooting.includes("useTranslation('common')"), "core boot screen must use common i18n");
  assert.ok(coreBooting.includes("BOOT_LINE_KEYS"), "core boot lines must be translation keys");
  assert.ok(!coreBooting.includes("'SYNCING ORBIT CORE'"), "core boot screen must not hardcode boot copy");
  assert.ok(!coreBooting.includes("Security Orchestrator"), "core boot subtitle must not be hardcoded");
  assert.ok(dataMatrixFeed.includes("autoScrollFrameRef"), "data matrix auto-scroll animation frames must be tracked");
  assert.ok(dataMatrixFeed.includes("followScrollFrameRef"), "data matrix follow-scroll animation frames must be tracked");
  assert.ok(dataMatrixFeed.includes("window.cancelAnimationFrame(autoScrollFrameRef.current)"), "data matrix auto-scroll frame must be cancelled during cleanup");
  assert.ok(dataMatrixFeed.includes("window.cancelAnimationFrame(followScrollFrameRef.current)"), "data matrix follow-scroll frame must be cancelled during cleanup");
  assert.ok(dataMatrixFeed.includes("document.body.appendChild(link)"), "data matrix export link must be attached before click for reliable download");
  assert.ok(dataMatrixFeed.includes("link.remove()"), "data matrix export link must be removed after click");
  assert.ok(dataMatrixFeed.includes("URL.revokeObjectURL(url)"), "data matrix export object URL must be revoked");
  assert.ok(!dataMatrixFeed.includes("setTimeout(() => URL.revokeObjectURL(url)"), "data matrix export must not leave object URL cleanup behind an unmanaged timer");
  assert.ok(reconInventory.includes("RECON_ASSET_INITIAL_LIMIT"), "recon inventory must keep a bounded initial asset render");
  assert.ok(reconInventory.includes("visibleAssets = orderedAssets.slice(0, assetVisibleLimit)"), "recon inventory must not render every asset row at once");
  assert.ok(!reconInventory.includes("orderedAssets.map(asset"), "recon inventory must render only the visible asset slice");
  assert.ok(reconInventory.includes("useTranslation('common')"), "recon inventory must use i18n for user-facing labels");
  assert.ok(reconInventory.includes("t('recon."), "recon inventory must use the recon common namespace");
  assert.ok(settingsDiagnostics.includes("t('diagnostics.coreRows.core')"), "settings core health labels must use settings i18n");
  assert.ok(settingsDiagnostics.includes("t('diagnostics.memoryUsage'"), "settings core health memory format must use settings i18n");
  assert.ok(settingsDiagnostics.includes("t('diagnostics.planCacheStats'"), "settings core health cache stats must use settings i18n");
  assert.ok(settingsDiagnostics.includes("t('diagnostics.cacheOpsStats'"), "settings core health cache ops must use settings i18n");
  assert.ok(!settingsDiagnostics.includes("['CORE', health.version]"), "settings core health must not hardcode CORE row label");
  assert.ok(!settingsDiagnostics.includes("health.status.toUpperCase()"), "settings core health status label must not bypass i18n");
  assert.ok(findingDetailPanel.includes("i18nT('detail.asset')"), "finding detail Markdown must use i18n for asset label");
  assert.ok(findingDetailPanel.includes("i18nT('detail.evidenceCount'"), "finding detail Markdown must use i18n for evidence count");
  assert.ok(findingDetailPanel.includes("i18nT('detail.riskDecision')"), "finding detail risk explanation header must use i18n");
  assert.ok(findingDetailPanel.includes("i18nT('errors.clipboardUnavailable')"), "finding detail clipboard error must use i18n");
  assert.ok(!findingDetailPanel.includes("**Asset:**"), "finding detail Markdown must not hardcode Asset label");
  assert.ok(!findingDetailPanel.includes("Risk decision"), "finding detail UI must not hardcode risk decision label");
  assert.ok(!findingDetailPanel.includes("Clipboard API unavailable"), "finding detail must not hardcode clipboard errors");
  assert.ok(!findingDetailPanel.includes("item(s)"), "finding detail Markdown must not hardcode evidence count suffix");
  assert.ok(moduleOutcome.includes("export function classifyModuleOutcome"), "module outcomes must have a central classifier");
  assert.ok(pkg.scripts["test:module-outcomes"], "module outcome executable contract test script must exist");
  assert.ok(moduleOutcomeContracts.includes("classifyModuleOutcome"), "module outcome contracts must execute the real classifier");
  assert.ok(moduleOutcomeContracts.includes("wrapperMismatch"), "module outcome contracts must cover wrapper mismatch classification");
  assert.ok(moduleOutcomeContracts.includes("dependencyMissing"), "module outcome contracts must cover missing dependency classification");
  assert.ok(moduleOutcomeContracts.includes("validEmpty"), "module outcome contracts must cover valid empty classification");
  assert.ok(moduleOutcomeContracts.includes("notApplicable"), "module outcome contracts must cover not applicable classification");
  assert.ok(moduleOutcomeContracts.includes("zero-input completed module is no input"), "module outcome contracts must cover zero-input classification");
  assert.ok(moduleOutcomeContracts.includes("narrowTimeoutScope"), "module outcome contracts must cover high-volume timeout guidance");
  assert.ok(moduleOutcomeContracts.includes("parserGap"), "module outcome contracts must cover parser gap classification");
  for (const outcomeCode of ["validEmpty", "notApplicable", "noInput", "parserGap", "dependencyMissing", "wrapperMismatch"]) {
    assert.ok(moduleOutcome.includes(`"${outcomeCode}"`), `module outcome classifier must distinguish ${outcomeCode}`);
  }
  assert.ok(moduleOutcome.includes('actionKey: highVolumeTimeout ? "narrowTimeoutScope" : "increaseTimeout"'), "high-volume timeouts must suggest narrowing scope before increasing timeout");
  assert.ok(moduleOutcome.includes("redactOperationalText"), "module detail operational text must support local path redaction");
  assert.ok(moduleDetailPanel.includes("classifyModuleOutcome(mod)"), "module detail panel must render status/action from the central classifier");
  assert.ok(moduleDetailPanel.includes("outcome.retryable"), "module detail retry action must use the classified outcome");
  assert.ok(moduleDetailPanel.includes("hasTechnicalDetails"), "module detail panel must keep sensitive process/output fields behind a technical details disclosure");
  assert.ok(moduleDetailPanel.includes("t('progress.detail.technicalDetails')"), "module detail technical disclosure must use scan i18n");
  assert.ok(!moduleDetailPanel.includes("|| noFindings"), "module detail must not offer retry solely because a completed module has no findings");
  assert.ok(scanProgressScreen.includes("const assetsFound = Math.max(assets.length, summary?.assets_found ?? 0)"), "scan progress must calculate a single displayed asset total");
  assert.ok(scanProgressScreen.includes("assets_found: assetsFound"), "observability must use the same displayed asset total as the progress header");
  assert.ok(scanProgressScreen.includes("findings_found: findingsFound"), "observability must use the same displayed finding total as the progress header");
  assert.ok(scanProgressModel.includes("classifyModuleOutcome(state)"), "derived scan metrics must use classified module outcomes");
  assert.ok(scanProgressModel.includes("Math.max(summary?.assets_found ?? 0, assetsCount)"), "derived scan metrics must reconcile stale summary asset counts with live assets");
  assert.ok(observabilityModel.includes("isParserGapDecisionReason(decision.reason)"), "observability parser gap must not be inferred from outputs === 0");
  assert.ok(!observabilityModel.includes("decision.outputs === 0).length"), "observability must not count every empty executed module as parser gap");
  assert.ok(reportScreen.includes("function buildTopFindingRows"), "report top findings must be grouped before rendering");
  assert.ok(reportScreen.includes("topFindingKey(finding)"), "report top findings grouping must use a stable finding key");
  assert.ok(reportScreen.includes("duplicateEvidence"), "report top findings must expose duplicate evidence count through i18n");
  for (const locale of scanLocales) {
    assert.ok(locale.json.progress?.detail?.outcomes?.validEmpty, `${locale.path} must translate valid empty module outcome`);
    assert.ok(locale.json.progress?.detail?.technicalDetails, `${locale.path} must translate technical details disclosure`);
    assert.ok(locale.json.progress?.detail?.outcomes?.parserGap, `${locale.path} must translate parser gap outcome`);
    assert.ok(locale.json.progress?.detail?.reasons?.wrapperMismatch, `${locale.path} must translate wrapper mismatch reason`);
    assert.ok(locale.json.progress?.detail?.actions?.installCoreutils, `${locale.path} must translate testssl/coreutils remediation`);
  }
  for (const locale of reportLocales) {
    assert.ok(locale.json.summary?.duplicateEvidence, `${locale.path} must translate grouped evidence count`);
  }
  for (const locale of commonLocales) {
    assert.ok(locale.json.core?.securityOrchestrator, `${locale.path} must include core.securityOrchestrator`);
    assert.ok(locale.json.core?.onlineShort, `${locale.path} must include core.onlineShort`);
    assert.ok(locale.json.core?.offlineShort, `${locale.path} must include core.offlineShort`);
    assert.ok(locale.json.core?.boot?.syncingCore, `${locale.path} must include core.boot.syncingCore`);
    assert.ok(locale.json.core?.boot?.loadingToolRegistry, `${locale.path} must include core.boot.loadingToolRegistry`);
    assert.ok(locale.json.core?.boot?.verifyingAuthorization, `${locale.path} must include core.boot.verifyingAuthorization`);
    assert.ok(locale.json.core?.boot?.secureChannelReady, `${locale.path} must include core.boot.secureChannelReady`);
    assert.ok(locale.text.includes('"recon"'), `${locale.path} must include recon translations`);
  }
  const settingsLocales = await Promise.all([
    "src/i18n/locales/en/settings.json",
    "src/i18n/locales/es/settings.json",
    "src/i18n/locales/pt-BR/settings.json",
    "src/i18n/locales/ru/settings.json",
    "src/i18n/locales/zh/settings.json",
  ].map(async (path) => ({ path, json: await readJSON(path) })));
  for (const locale of settingsLocales) {
    assert.ok(locale.json.diagnostics?.coreRows?.core, `${locale.path} must include diagnostics.coreRows.core`);
    assert.ok(locale.json.diagnostics?.coreRows?.toolsDir, `${locale.path} must include diagnostics.coreRows.toolsDir`);
    assert.ok(locale.json.diagnostics?.memoryUsage, `${locale.path} must include diagnostics.memoryUsage`);
    assert.ok(locale.json.diagnostics?.planCacheStats, `${locale.path} must include diagnostics.planCacheStats`);
    assert.ok(locale.json.diagnostics?.cacheOpsStats, `${locale.path} must include diagnostics.cacheOpsStats`);
  }
  const findingsLocales = await Promise.all([
    "src/i18n/locales/en/findings.json",
    "src/i18n/locales/es/findings.json",
    "src/i18n/locales/pt-BR/findings.json",
    "src/i18n/locales/ru/findings.json",
    "src/i18n/locales/zh/findings.json",
  ].map(async (path) => ({ path, json: await readJSON(path) })));
  for (const locale of findingsLocales) {
    assert.ok(locale.json.detail?.asset, `${locale.path} must include detail.asset`);
    assert.ok(locale.json.detail?.evidenceCount, `${locale.path} must include detail.evidenceCount`);
    assert.ok(locale.json.detail?.riskDecision, `${locale.path} must include detail.riskDecision`);
    assert.ok(locale.json.detail?.factor, `${locale.path} must include detail.factor`);
    assert.ok(locale.json.errors?.clipboardUnavailable, `${locale.path} must include errors.clipboardUnavailable`);
  }
}

async function assertSecurityAndReleasePractices() {
  const pkg = await readJSON("package.json");
  const tauri = await readJSON("src-tauri/tauri.conf.json");
  const tauriLib = await readText("src-tauri/src/lib.rs");
  const iconStateAudit = await readText("docs/audits/blackhorn-icon-state-audit-2026-06-05.md");
  const defaultCapability = await readJSON("src-tauri/capabilities/default.json");
  const quickTargetCapability = await readJSON("src-tauri/capabilities/quick-target.json");
  const cargoToml = await readText("src-tauri/Cargo.toml");
  const ciWorkflow = await readText(".github/workflows/ci.yml");
  const releaseWorkflow = await readText(".github/workflows/release.yml");
  const releaseArtifactPolicy = await readText("scripts/release-artifact-policy.mjs");
  const releaseChecksums = await readText("scripts/release-checksums.mjs");
  const r2Upload = await readText("scripts/r2-upload.mjs");
  const secretScan = await readText("scripts/secret-scan.mjs");
  const i18nConsistency = await readText("scripts/i18n-consistency.mjs");
  const updaterCheck = await readText("scripts/updater-release-check.mjs");
  const releaseReadmes = await Promise.all([
    "README.md",
    "README.pt-BR.md",
    "README.es.md",
    "README.ru.md",
    "README.zh.md",
  ].map(async (path) => ({ path, text: await readText(path) })));
  const apiHandlers = await readText("orbit-core/internal/api/handlers.go");
  const apiHandlerTests = await readText("orbit-core/internal/api/handlers_test.go");
  const apiServer = await readText("orbit-core/internal/api/server.go");
  const apiSmokeTests = await readText("orbit-core/internal/api/smoke_test.go");
  const coreHealthCommand = await readText("src-tauri/src/commands/health.rs");
  const coreHealthTypes = await readText("src/lib/tauri-types.ts");
  const coreHealthNormalizers = await readText("src/lib/tauri-normalizers.ts");
  const reportCommands = await readText("src-tauri/src/commands/reports.rs");
  const findingCommands = await readText("src-tauri/src/commands/findings.rs");
  const scanCommands = await readText("src-tauri/src/commands/scan.rs");
  const assetCommands = await readText("src-tauri/src/commands/assets.rs");
  const toolCommands = await readText("src-tauri/src/commands/tools.rs");
  const projectCommands = await readText("src-tauri/src/commands/projects.rs");
  const dnsCommands = await readText("src-tauri/src/commands/dns.rs");

  assert.equal(tauri.productName, "BLACKHORN", "Tauri product name must be BLACKHORN");
  assert.equal(tauri.version, pkg.version, "Tauri version must match package version");
  assert.equal(parseCargoPackageVersion(cargoToml), pkg.version, "Cargo version must match package version");
  assert.equal(tauri.build?.removeUnusedCommands, true, "Tauri must remove unused commands");
  assert.equal(tauri.app?.withGlobalTauri, false, "withGlobalTauri must remain false");
  assert.ok(!tauri.app?.security?.csp?.includes("https://"), "production CSP must not allow remote script/style origins");
  for (const directive of ["object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'", "form-action 'none'"]) {
    assert.ok(tauri.app?.security?.csp?.includes(directive), `production CSP must include ${directive}`);
    assert.ok(tauri.app?.security?.devCsp?.includes(directive), `development CSP must include ${directive}`);
  }
  assert.equal(tauri.bundle?.createUpdaterArtifacts, true, "base Tauri config must request updater artifacts");
  assert.ok(tauri.plugins?.updater?.pubkey, "updater public key must be configured");
  assert.ok(tauri.plugins?.updater?.endpoints?.every((endpoint) => endpoint.startsWith("https://")), "updater endpoints must use HTTPS");
  assert.ok(!apiHandlers.includes('"data_dir"'), "health endpoint must not expose local data_dir");
  assert.ok(!coreHealthCommand.includes("data_dir"), "Tauri health DTO must not expose local data_dir");
  assert.ok(!coreHealthTypes.includes("data_dir"), "TypeScript health contract must not expose local data_dir");
  assert.ok(!coreHealthNormalizers.includes("data_dir"), "health normalizer must not preserve local data_dir");
  assert.ok(apiHandlers.includes("normalizeUpdateManifestParams"), "core update manifest route must validate target/arch/current_version");
  assert.ok(apiServer.includes('writeError(w, http.StatusInternalServerError, "panic recovered")'), "crash recovery must return the same opaque JSON error contract as other 5xx paths");
  assert.ok(apiSmokeTests.includes("TestCrashRecoveryReturnsOpaqueJSONError"), "crash recovery JSON error contract must be covered by tests");
  assert.ok(apiHandlers.includes("func validateJSONContentType"), "core JSON decoders must validate request Content-Type");
  assert.ok(apiHandlers.includes("mime.ParseMediaType"), "core JSON content-type validation must parse media types safely");
  assert.equal((apiHandlers.match(/validateJSONContentType\(r\)/g) ?? []).length, 2, "both required and optional JSON decoders must validate Content-Type");
  assert.ok(apiSmokeTests.includes("TestDecodeJSONBodyValidatesContentType"), "JSON content-type validation must be covered by tests");
  assert.ok(apiHandlers.includes("normalizeUpdateFileName"), "core update download route must validate file names before serving files");
  assert.ok(apiHandlers.includes("update file extension is not allowed"), "core update downloads must allow only known release artifact extensions");
  assert.ok(apiHandlerTests.includes("TestUpdateManifestRouteValidatesParamsAndServesManifest"), "core update manifest route validation must be covered by HTTP tests");
  assert.ok(apiHandlerTests.includes("TestUpdateDownloadRouteValidatesAndServesAllowedFiles"), "core update download route validation must be covered by HTTP tests");
  assert.ok(reportCommands.includes('const SYSTEM_OPEN_COMMAND: &str = "/usr/bin/open"'), "macOS report open command must use the system open binary");
  assert.ok(!reportCommands.includes('Command::new("open")'), "report open/reveal commands must not resolve open through PATH on macOS");
  assert.ok(reportCommands.includes("report_path_component"), "report commands must validate scan/finding IDs before proxying to the core");
  assert.ok(reportCommands.includes("normalize_report_format"), "report generation must validate output format before proxying to the core");
  assert.ok(reportCommands.includes("normalize_report_type"), "report generation must validate report_type before proxying to the core");
  assert.ok(reportCommands.includes("normalize_report_color"), "report generation must validate branding color before proxying to the core");
  assert.ok(apiHandlers.includes("normalizeReportRequest"), "core report generation must normalize request fields before rendering");
  assert.ok(apiHandlers.includes("normalizeReportType"), "core report generation must validate report_type before rendering");
  assert.ok(apiHandlers.includes("normalizeReportColor"), "core report generation must validate branding color before rendering");
  assert.ok(apiHandlers.includes("normalizeScanID"), "core scan handlers must validate scan_id at the API boundary");
  assert.ok(apiHandlers.includes("scan_id must not contain control characters"), "core scan_id validation must reject control characters");
  assert.ok(apiHandlers.includes("finding_id must not contain control characters"), "core finding_id validation must reject control characters");
  assert.ok(apiHandlerTests.includes("TestScanRouteIDsRejectInvalidInput"), "core scan route ID validation must be covered by HTTP tests");
  assert.ok(apiHandlerTests.includes("TestFindingRouteIDsRejectInvalidInput"), "core finding route ID validation must be covered by HTTP tests");
  assert.ok(apiHandlers.includes("normalizeHTTPSBaseURL"), "core finding export URLs must be validated at the API boundary");
  assert.ok(apiHandlers.includes("normalizeJiraProjectKey"), "core Jira project keys must be normalized at the API boundary");
  assert.ok(apiHandlers.includes("must not include credentials"), "core export URL validation must reject embedded credentials");
  assert.ok(apiHandlerTests.includes("TestFindingExportRejectsInvalidExternalFields"), "core finding export URL validation must be covered by HTTP tests");
  assert.ok(apiHandlerTests.includes("TestFindingExportNormalizesExternalFields"), "core finding export normalization must be covered by HTTP tests");
  assert.ok(findingCommands.includes("normalize_https_base_url"), "finding export URLs must be validated in the Tauri command boundary");
  assert.ok(findingCommands.includes('url.scheme() != "https"'), "finding export URLs must require HTTPS");
  assert.ok(findingCommands.includes("url.host_str().is_none()"), "finding export URLs must require a host");
  assert.ok(findingCommands.includes("url.username().is_empty()"), "finding export URLs must reject embedded credentials");
  assert.ok(findingCommands.includes("normalize_jira_project_key"), "Jira project keys must be normalized and validated before export");
  assert.ok(findingCommands.includes("scan_path_component"), "finding list command must validate scan_id before proxying to the core");
  assert.ok(findingCommands.includes("finding_path_component"), "finding commands must validate finding_id before proxying to the core");
  assert.ok(findingCommands.includes("MAX_FINDING_ID_LEN"), "finding_id validation must bound input size");
  assert.ok(findingCommands.includes("normalize_finding_status"), "finding status command must validate status before proxying to the core");
  assert.ok(findingCommands.includes("normalize_finding_notes"), "finding notes command must bound notes before proxying to the core");
  assert.ok(findingCommands.includes("normalize_finding_tags"), "finding tags command must normalize and bound tags before proxying to the core");
  assert.ok(scanCommands.includes("scan_path_component"), "scan commands must validate scan_id before proxying to the core");
  assert.ok(scanCommands.includes("MAX_SCAN_ID_LEN"), "scan_id validation must bound input size");
  assert.ok(scanCommands.includes("DEFAULT_SCAN_JOBS_LIMIT"), "scan jobs Tauri command must use a bounded default limit");
  assert.ok(scanCommands.includes("DEFAULT_SCAN_AUDIT_LIMIT"), "scan audit Tauri command must use a bounded default limit");
  assert.ok(scanCommands.includes("MAX_SCAN_SMALL_COLLECTION_LIMIT"), "scan small collection Tauri commands must cap limit");
  assert.ok(scanCommands.includes("MAX_SCAN_COLLECTION_OFFSET"), "scan small collection Tauri commands must cap offset");
  assert.ok(scanCommands.includes("limited_scan_small_collection_path"), "scan jobs/audit commands must build paginated paths");
  assert.ok(scanCommands.includes("limited_scan_small_collection_path_applies_defaults_and_bounds"), "scan jobs/audit Tauri pagination bounds must be covered by unit tests");
  assert.ok(scanCommands.includes('"{field} is required"'), "scan string validation must reject empty IDs");
  assert.ok(scanCommands.includes("normalize_required_scan_string(&module_id"), "retry_module must validate module_id before proxying to the core");
  assert.ok(assetCommands.includes("scan_path_component"), "asset commands must validate scan_id before proxying to the core");
  assert.ok(assetCommands.includes("MAX_SCAN_ID_LEN"), "asset scan_id validation must bound input size");
  assert.ok(toolCommands.includes("normalize_tool_ids"), "tool download commands must validate tool_ids before proxying to the core");
  assert.ok(toolCommands.includes("tool_path_component"), "tool update command must validate tool_id before proxying to the core");
  assert.ok(toolCommands.includes("normalize_module_id"), "module settings commands must validate module_id before proxying to the core");
  assert.ok(toolCommands.includes("normalize_module_settings_payload"), "module settings command must normalize and bound options/secrets before proxying to the core");
  assert.ok(toolCommands.includes("normalize_module_timeouts"), "module timeout batch command must validate timeout map keys before proxying to the core");
  assert.ok(projectCommands.includes("project_path_component"), "project delete command must validate project_id before proxying to the core");
  assert.ok(projectCommands.includes("normalize_required_project_string"), "project create command must validate required text fields before proxying to the core");
  assert.ok(projectCommands.includes("normalize_optional_project_string"), "project create command must normalize optional text fields before proxying to the core");
  assert.ok(dnsCommands.includes("fn normalize_dns_request"), "DNS Tauri commands must validate request payloads before proxying");
  assert.ok(dnsCommands.includes("MAX_DNS_DOMAIN_LEN") && dnsCommands.includes("MAX_DNS_TIMEOUT_MS") && dnsCommands.includes("MAX_DNS_QUERIES"), "DNS Tauri boundary must bound domain, timeout and query counts");
  assert.ok(dnsCommands.includes("normalize_dns_request(input)?"), "DNS Tauri commands must normalize inputs before proxy_post");
  assert.ok(dnsCommands.includes("normalize_dns_request_rejects_invalid_input"), "DNS Tauri input validation must be covered by unit tests");

  assert.ok(defaultCapability.permissions.includes("updater:allow-check"), "main capability must allow updater check");
  assert.ok(defaultCapability.permissions.includes("updater:allow-download-and-install"), "main capability must allow verified updater install");
  assert.ok(!quickTargetCapability.permissions.some((permission) => permission.startsWith("updater:")), "quick target must not expose updater permissions");
  assert.ok(!quickTargetCapability.permissions.some((permission) => permission.startsWith("process:")), "quick target must not expose process permissions");
  assert.ok(tauriLib.includes("TRAY_QUICK_TARGET_ID"), "tray menu must expose a quick target item");
  assert.ok(tauriLib.includes("MouseButton::Left"), "tray quick target toggle must be limited to left clicks");
  assert.ok(tauriLib.includes("MouseButtonState::Up"), "tray quick target toggle must run only once per click release");
  assert.ok(tauriLib.includes(".show_menu_on_left_click(false)"), "left click must stay reserved for compact target input");
  assert.ok(tauriLib.includes("show_quick_target_window(app)"), "tray menu quick target item must open the compact input");
  assert.ok(tauriLib.includes("../icons/tray-template.png"), "macOS tray must use a dedicated transparent template asset");
  assert.ok(tauriLib.includes(".icon_as_template(true)"), "macOS tray icon must remain a template icon");
  assert.ok(!tauriLib.includes("default_window_icon().cloned()"), "macOS tray must not reuse the filled app icon as a template mask");
  assert.ok(!tauriLib.includes("dock_icon::"), "Dock icon must use the bundle icon as the single source of truth");
  assert.ok(!tauriLib.includes("setApplicationIconImage"), "runtime Dock icon overrides must stay disabled");
  assert.ok(iconStateAudit.includes("CFBundleIconFile = icon.icns"), "icon state audit must document the bundle icon source");
  assert.ok(iconStateAudit.includes("tray-template.png"), "icon state audit must document the dedicated tray template asset");

  for (const line of ["codegen-units = 1", "lto = true", "opt-level = \"s\"", "panic = \"abort\"", "strip = true"]) {
    assert.ok(cargoToml.includes(line), `release profile must include ${line}`);
  }

  assert.ok(pkg.scripts["app:build:signed"], "signed app build script must exist");
  assert.ok(pkg.scripts["security:secrets"], "repo secret scan script must exist");
  assert.ok(pkg.scripts["i18n:check"], "i18n consistency check script must exist");
  assert.ok(pkg.scripts["release:updater-check:strict"], "strict updater check script must exist");
  assert.ok(i18nConsistency.includes("flattenKeys"), "i18n check must compare nested translation keys");
  assert.ok(i18nConsistency.includes("flattenValues"), "i18n check must inspect translation values by nested key");
  assert.ok(i18nConsistency.includes("interpolationPlaceholders"), "i18n check must compare interpolation placeholders");
  assert.ok(i18nConsistency.includes("REFERENCE_LOCALE = \"en\""), "i18n check must use a stable reference locale");
  assert.ok(i18nConsistency.includes("missing i18n keys"), "i18n check must fail on missing keys");
  assert.ok(i18nConsistency.includes("extra i18n keys"), "i18n check must fail on extra keys");
  assert.ok(i18nConsistency.includes("missing interpolation placeholders"), "i18n check must fail on missing placeholders");
  assert.ok(i18nConsistency.includes("extra interpolation placeholders"), "i18n check must fail on extra placeholders");
  for (const gate of [
    "npm run audit:repo",
    "npm run i18n:check",
    "npm run format:check",
    "npm run test:module-outcomes",
    "npm run test:ui",
    "npm run ipc:bench",
    "npm run release:version-check",
    "npm run release:updater-check",
  ]) {
    assert.ok(ciWorkflow.includes(gate), `CI workflow must run ${gate}`);
    assert.ok(releaseWorkflow.includes(gate), `release workflow must run ${gate}`);
  }
  assert.ok(ciWorkflow.includes("go test -run TestPlannerQualityLatencyMemoryAndRecall"), "CI workflow must run planner quality test explicitly");
  assert.ok(ciWorkflow.includes("go test -bench=. -benchmem ./internal/planner ./internal/evidence"), "CI workflow must run Go benchmarks");
  assert.ok(releaseWorkflow.includes("npm run core:quality"), "release workflow must run planner quality gate");
  assert.ok(releaseWorkflow.includes("npm run core:bench"), "release workflow must run Go benchmark gate");
  assert.ok(releaseWorkflow.includes("npm run app:build:signed"), "release workflow must build signed app");
  assert.ok(releaseWorkflow.includes("npm run release:r2-upload"), "release workflow must publish artifacts to R2");
  assert.ok(releaseWorkflow.includes("npm run release:updater-check:strict"), "release workflow must enforce strict updater checks");
  assert.ok(releaseWorkflow.includes("npm run release:checksums"), "release workflow must generate checksums");
  assert.ok(releaseWorkflow.includes('BLACKHORN_${version}_aarch64.dmg'), "release workflow must collect the versioned Apple Silicon DMG");
  assert.ok(releaseWorkflow.includes("BLACKHORN.app.tar.gz"), "release workflow must collect the updater app archive");
  assert.ok(releaseWorkflow.includes("BLACKHORN.app.tar.gz.sig"), "release workflow must collect the updater signature");
  assert.ok(releaseWorkflow.includes("release-notes/latest.json"), "release workflow must collect the updater manifest");
  assert.ok(releaseWorkflow.includes("R2_ACCESS_KEY_ID"), "release workflow must read R2 access credentials from secrets");
  assert.ok(releaseWorkflow.includes("BLACKHORN_R2_PUBLIC_BASE_URL"), "release workflow must expose the public R2 updater base URL");
  assert.ok(ciWorkflow.includes("npm run security:secrets"), "CI workflow must run repo secret scanning");
  assert.ok(releaseWorkflow.includes("npm run security:secrets"), "release workflow must run repo secret scanning");
  assert.ok(secretScan.includes("git\", [\"ls-files\""), "secret scanner must inspect versionable git files");
  assert.ok(secretScan.includes("\"-z\""), "secret scanner must handle paths with spaces through NUL-separated git output");
  assert.ok(secretScan.includes("cfat_"), "secret scanner must detect Cloudflare API tokens");
  assert.ok(secretScan.includes("PRIVATE KEY"), "secret scanner must detect private key material");
  assert.ok(secretScan.includes("url-credentials"), "secret scanner must detect URLs with embedded credentials");
  assert.ok(secretScan.includes("redactLine"), "secret scanner must redact snippets before printing findings");
  assert.ok(releaseArtifactPolicy.includes("isAllowedReleaseArtifactName"), "release artifact policy must expose an artifact allowlist predicate");
  assert.ok(releaseArtifactPolicy.includes("BLACKHORN.app.tar.gz"), "release artifact policy must allow the updater app archive");
  assert.ok(releaseArtifactPolicy.includes("BLACKHORN.app.tar.gz.sig"), "release artifact policy must allow the updater signature");
  assert.ok(releaseArtifactPolicy.includes("latest.json"), "release artifact policy must allow the updater manifest");
  assert.ok(releaseArtifactPolicy.includes("sha256.txt"), "release artifact policy must allow checksum publication");
  assert.ok(releaseArtifactPolicy.includes("_aarch64\\.dmg"), "release artifact policy must allow the Apple Silicon DMG naming pattern");
  assert.ok(releaseChecksums.includes("assertAllowedReleaseArtifactName"), "release checksum generation must reject unexpected release artifacts");
  assert.ok(r2Upload.includes("assertAllowedReleaseArtifactName"), "R2 upload must reject unexpected release artifacts");
  assert.ok(r2Upload.includes("releaseArtifactContentType"), "R2 upload content types must come from the shared release artifact policy");
  assert.ok(!r2Upload.includes("application/octet-stream"), "R2 upload must not silently publish unknown artifact types");
  for (const readme of releaseReadmes) {
    assert.ok(readme.text.includes("darwin-aarch64"), `${readme.path} must document the current Apple Silicon release target`);
    assert.ok(readme.text.includes("BLACKHORN.app.tar.gz.sig"), `${readme.path} must document signed updater artifacts`);
    assert.ok(!readme.text.includes("BLACKHORN_0.x.x_x64.dmg"), `${readme.path} must not advertise unpublished Intel DMG artifacts`);
    assert.ok(!readme.text.includes("blackhorn_0.x.x_amd64.AppImage"), `${readme.path} must not advertise unpublished Linux AppImage artifacts`);
  }
  assert.ok(tauri.plugins?.updater?.endpoints?.every((endpoint) => endpoint.includes(".r2.dev/")), "updater endpoints must use the public R2 release channel");
  assert.ok(updaterCheck.includes("TAURI_SIGNING_PRIVATE_KEY"), "updater strict check must require signing key");
  assert.ok(updaterCheck.includes("strict updater check requires BLACKHORN_UPDATE_MANIFEST_URL"), "updater strict check must require remote manifest URL");
  assert.ok(updaterCheck.includes("BLACKHORN_UPDATE_MANIFEST_URL"), "updater strict check must support remote manifest proof");
  assert.ok(updaterCheck.includes("release manifest signature must match generated latest manifest"), "updater strict check must compare remote and generated signatures");
}

async function assertGoPractices() {
  const goMod = await readText("orbit-core/go.mod");
  const manager = await readText("orbit-core/internal/tools/manager.go");
  const moduleContract = await readText("orbit-core/internal/modules/module.go");
  const moduleHTTPClient = await readText("orbit-core/internal/modules/http_client.go");
  const moduleHTTPClientTests = await readText("orbit-core/internal/modules/http_client_test.go");
  const moduleHTTPContextTests = await readText("orbit-core/internal/modules/http_context_test.go");
  const dnsServer = await readText("orbit-core/internal/api/server.go");
  const dnsCore = await readText("orbit-core/internal/dns/scan.go");
  const dnsCoreTests = await readText("orbit-core/internal/dns/scan_test.go");
  const dbExtra = await readText("orbit-core/internal/db/extra.go");
  const dbQueries = await readText("orbit-core/internal/db/queries.go");
  const dbAuditLogTests = await readText("orbit-core/internal/db/audit_log_test.go");
  const privacyCore = await readText("orbit-core/internal/privacy/privacy.go");
  const privacyTests = await readText("orbit-core/internal/privacy/privacy_test.go");
  const processRunner = await readText("orbit-core/internal/process/runner.go");
  const sseEmitter = await readText("orbit-core/internal/api/sse.go");
  const sseTests = await readText("orbit-core/internal/api/sse_test.go");
  const apiHandlerTests = await readText("orbit-core/internal/api/handlers_test.go");
  const evidenceStore = await readText("orbit-core/internal/evidence/store.go");
  const evidenceTests = await readText("orbit-core/internal/evidence/store_test.go");
  const arjunModule = await readText("orbit-core/internal/modules/arjun.go");
  const naabuModule = await readText("orbit-core/internal/modules/naabu.go");
  const paramspiderModule = await readText("orbit-core/internal/modules/paramspider.go");
  const paramspiderTests = await readText("orbit-core/internal/modules/paramspider_test.go");
  const testsslModule = await readText("orbit-core/internal/modules/testssl.go");
  const testsslTests = await readText("orbit-core/internal/modules/testssl_test.go");
  const moduleSettings = await readText("orbit-core/internal/modules/settings.go");
  await stat(join(ROOT, "orbit-core/cmd/orbit-core/default.pgo"));

  assert.ok(/^go 1\.26\.4$/m.test(goMod), "orbit-core must target Go 1.26.4");
  assert.ok(/github\.com\/go-chi\/chi\/v5 v5\.3\.0/.test(goMod), "orbit-core must use current chi v5.3.0");
  assert.ok(manager.includes("errors.AsType"), "Go 1.26 errors.AsType must be used where applicable");
  assert.ok(manager.includes("NormalizeToolIDs"), "tool downloads must normalize, deduplicate and validate tool IDs before scheduling installers");
  assert.ok(manager.includes("IsKnownToolID"), "tool downloads must reject unknown tool IDs");
  const apiHandlers = await readText("orbit-core/internal/api/handlers.go");
  assert.ok(apiHandlers.includes("tools.NormalizeToolIDs"), "tool HTTP handlers must validate tool IDs before scheduling installers");
  assert.ok(apiHandlers.includes("http.StatusServiceUnavailable") && apiHandlers.includes("tool manager unavailable"), "tool mutation handlers must reject unavailable tool manager without panic");
  assert.ok(apiHandlers.includes("normalizeModuleTimeout"), "module timeout handlers must share validation");
  assert.ok(apiHandlers.includes("module_id is not registered"), "module timeout handlers must reject unregistered modules");
  assert.ok(apiHandlers.includes("timeout_sec must be between 0 and 7200"), "module timeout handlers must bound timeout_sec");
  assert.ok(apiHandlers.includes("sanitizeModuleSettings"), "module settings handler must sanitize settings against module schema");
  assert.ok(apiHandlers.includes("normalizeModuleSettingsKey"), "module settings handler must validate setting keys");
  assert.ok(apiHandlers.includes("maxModuleSettingsStringValueLen"), "module settings handler must bound string/secret values");
  assert.ok(apiHandlers.includes("math.Trunc"), "integer module settings must reject fractional JSON numbers");
  assert.ok(apiHandlers.includes("normalizeProjectCreateRequest"), "project create handler must normalize and validate input before persistence");
  assert.ok(apiHandlers.includes("normalizeProjectID"), "project delete handler must validate project_id before persistence");
  assert.ok(apiHandlers.includes("normalizeFindingStatusRequest"), "finding status handler must validate status/reason before persistence");
  assert.ok(apiHandlers.includes("normalizeFindingNotes"), "finding notes handler must bound notes before persistence");
  assert.ok(apiHandlers.includes("normalizeFindingTags"), "finding tags handler must normalize and bound tags before persistence");
  assert.ok(apiHandlers.includes("type evidenceResponseItem"), "finding evidence endpoint must use a user-facing DTO");
  assert.ok(apiHandlers.includes("writeJSON(w, http.StatusOK, evidenceResponse(evs))"), "finding evidence endpoint must not write raw db evidence rows");
  assert.ok(apiHandlers.includes("Preview:     privacy.SanitizeText(ev.Preview)"), "finding evidence endpoint must sanitize previews before response");
  const rawGetEvidenceHandler = apiHandlers.slice(apiHandlers.indexOf("func (s *Server) handleGetEvidence"), apiHandlers.indexOf("func (s *Server) handleExportEvidence"));
  assert.ok(!rawGetEvidenceHandler.includes("file_path"), "finding evidence endpoint response path must not expose local file_path");
  assert.ok(apiHandlerTests.includes("TestGetFindingEvidenceDoesNotExposeLocalPathOrRawPreview"), "finding evidence endpoint must test local path and preview redaction");
  assert.ok(dbExtra.includes("func (db *DB) GetScanJobsPage"), "scan jobs database query must support limit/offset pagination");
  assert.ok(dbExtra.includes("func (db *DB) GetAuditLogPage"), "audit log database query must support limit/offset pagination");
  assert.ok(apiHandlers.includes("s.cfg.DB.GetScanJobsPage"), "scan jobs endpoint must use paginated database access");
  assert.ok(apiHandlers.includes("s.cfg.DB.GetAuditLogPage"), "scan audit endpoint must use paginated database access");
  assert.ok(apiHandlerTests.includes("TestScanJobsEndpointPaginates"), "scan jobs endpoint pagination must be covered by HTTP tests");
  assert.ok(apiHandlerTests.includes("TestScanAuditEndpointPaginates"), "scan audit endpoint pagination must be covered by HTTP tests");
  assert.ok(privacyCore.includes("func SanitizeText"), "privacy package must expose shared text sanitization");
  assert.ok(privacyCore.includes("func SanitizeAuditValue"), "privacy package must expose recursive audit detail sanitization");
  assert.ok(privacyCore.includes("func SanitizeEventValue"), "privacy package must expose recursive event payload sanitization");
  assert.ok(privacyCore.includes("maxEventStringBytes"), "transient event payload strings must have an explicit byte bound");
  assert.ok(privacyCore.includes("return sanitizeValue(value, 0, maxEventStringBytes)"), "SanitizeEventValue must apply event string bounds");
  assert.ok(privacyCore.includes("urlCredentialRe"), "privacy sanitization must redact URL credentials");
  assert.ok(dbQueries.includes("privacy.SanitizeAuditValue(details)"), "AuditLog must sanitize details before persistence");
  assert.ok(processRunner.includes("return privacy.SanitizeText(value)"), "process previews must use the shared privacy sanitizer");
  assert.ok(processRunner.includes("const maxCommandPreviewBytes"), "process command previews must have an explicit byte bound");
  assert.ok(processRunner.includes("return truncate(SanitizePreview(strings.Join(parts, \" \")), maxCommandPreviewBytes)"), "process command previews must be sanitized and truncated before persistence/events");
  const processRunnerTests = await readText("orbit-core/internal/process/runner_test.go");
  assert.ok(processRunnerTests.includes("TestCommandPreviewIsBounded"), "process command preview bound must be covered by tests");
  assert.ok(sseEmitter.includes("privacy.SanitizeEventValue(payload)"), "SSE emitter must sanitize payloads before delivery");
  assert.ok(!sseEmitter.includes("http.Error("), "SSE endpoint must use the shared opaque JSON error writer instead of http.Error");
  assert.ok(sseEmitter.includes('writeError(w, http.StatusInternalServerError, "SSE not supported")'), "SSE non-flusher path must use the shared error contract");
  assert.ok(evidenceStore.includes("privacy.SanitizeText(text)"), "evidence previews must be sanitized before database/UI storage");
  assert.ok(evidenceStore.includes("type exportManifestEvidence"), "evidence exports must use a dedicated manifest DTO");
  assert.ok(evidenceStore.includes("ArchivePath string"), "evidence export manifest must expose archive_path instead of local file_path");
  assert.ok(evidenceStore.includes("exportManifestEntry(ev, archivePath)"), "evidence export manifest must map DB rows through a safe DTO");
  assert.ok(!evidenceStore.includes('"evidence":    evs'), "evidence export manifest must not serialize raw db.Evidence rows");
  assert.ok(privacyTests.includes("TestSanitizeAuditValueRedactsSensitiveKeysAndNestedStrings"), "privacy sanitizer must cover nested audit details");
  assert.ok(privacyTests.includes("TestSanitizeEventValueBoundsLargeStrings"), "event sanitizer must test bounded strings");
  assert.ok(privacyTests.includes("TestSanitizeAuditValueDoesNotApplyEventStringLimit"), "audit sanitizer must preserve non-event string size");
  assert.ok(dbAuditLogTests.includes("TestAuditLogSanitizesSensitiveDetails"), "database audit log must test persisted detail redaction");
  assert.ok(sseTests.includes("TestSSEEmitterSanitizesPayloadBeforeDelivery"), "SSE emitter must test event payload redaction");
  assert.ok(sseTests.includes("TestHandleSSEWithoutFlusherReturnsOpaqueJSONError"), "SSE non-flusher error contract must be covered by tests");
  assert.ok(evidenceTests.includes("TestEvidencePreviewRedactsSensitiveValuesAndPreservesRawHash"), "evidence store must test redacted previews while preserving raw evidence hashes");
  assert.ok(evidenceTests.includes("manifest leaked local path metadata"), "evidence export tests must reject local file paths in manifest metadata");
  assert.ok(evidenceTests.includes("export manifest leaked"), "evidence export tests must reject sensitive values in manifest metadata");
  assert.ok(moduleContract.includes("Context         context.Context"), "module ScanContext must carry cancellation context for pure Go HTTP modules");
  assert.ok(moduleContract.includes("func scanContext(ctx *ScanContext) context.Context"), "module ScanContext must expose a safe context fallback helper");
  assert.ok(moduleHTTPClient.includes("var moduleHTTPTransport = &http.Transport"), "pure Go HTTP modules must share a bounded HTTP transport");
  assert.ok(moduleHTTPClient.includes("MaxIdleConns") && moduleHTTPClient.includes("MaxIdleConnsPerHost"), "module HTTP transport must bound idle connection pools");
  assert.ok(moduleHTTPClient.includes("IdleConnTimeout") && moduleHTTPClient.includes("TLSHandshakeTimeout"), "module HTTP transport must set idle/TLS timeouts");
  assert.ok(moduleHTTPClient.includes("DialContext"), "module HTTP transport must use a bounded dialer");
  assert.ok(moduleHTTPClient.includes("func newModuleNoRedirectHTTPClient"), "module HTTP helper must preserve no-redirect probing behavior");
  assert.ok(moduleHTTPClientTests.includes("TestNewModuleHTTPClientUsesSharedTransportAndTimeout"), "module HTTP client must test transport reuse and timeout");
  assert.ok(moduleHTTPClientTests.includes("TestNewModuleNoRedirectHTTPClientStopsRedirects"), "module HTTP client must test no-redirect behavior");
  assert.ok(moduleHTTPContextTests.includes("TestHTTPHelpersHonorCanceledContext"), "pure Go HTTP helpers must test canceled context behavior");
  assert.ok(paramspiderModule.includes('optionString(ctx, moduleID, "exclude_sources", "")'), "paramspider exclude_sources must be opt-in for CLI compatibility");
  assert.ok(paramspiderTests.includes("TestParamSpiderBuildCommandAddsExplicitExcludeSources"), "paramspider opt-in exclude_sources behavior must be covered by tests");
  assert.ok(paramspiderTests.includes("--exclude-sources should be opt-in"), "paramspider default args must test that exclude_sources is absent");
  assert.ok(testsslModule.includes("func testsslTimeoutConfig()"), "testssl wrapper must detect timeout support before using internal timeout flags");
  assert.ok(testsslModule.includes("testsslArgs(ctx, includeInternalTimeouts, target)"), "testssl BuildCommand must pass detected timeout support into arg generation");
  assert.ok(testsslModule.includes("/opt/homebrew/opt/coreutils/libexec/gnubin"), "testssl timeout detection must account for Homebrew coreutils on Apple Silicon");
  assert.ok(testsslTests.includes("TestTestsslArgsOmitInternalTimeoutsWhenUnsupported"), "testssl must test omitting internal timeout flags when timeout support is absent");
  assert.ok(testsslTests.includes("TestTestsslArgsIncludeInternalTimeoutsWhenSupported"), "testssl must test internal timeout flags when timeout support is present");
  assert.ok(arjunModule.includes('"command_timeout", 120'), "arjun default command timeout must avoid multi-minute stalls");
  assert.ok(naabuModule.includes('"command_timeout", 180'), "naabu default command timeout must avoid multi-minute stalls");
  assert.ok(moduleSettings.includes('ModuleID: "web.arjun"') && moduleSettings.includes('"Command timeout"'), "arjun command timeout must be user-configurable");
  assert.ok(moduleSettings.includes('ModuleID: "scan.naabu"') && moduleSettings.includes('"Maximum Naabu runtime in seconds."'), "naabu command timeout must be user-configurable");
  const moduleHTTPFiles = [];
  const directModuleHTTPClients = [];
  for await (const file of walk(join(ROOT, "orbit-core/internal/modules"), new Set())) {
    if (!file.rel.endsWith(".go") || file.rel.endsWith("_test.go")) continue;
    const text = await readFile(file.full, "utf8");
    if (text.includes("http.NewRequest(")) moduleHTTPFiles.push(file.rel);
    if (file.rel !== "orbit-core/internal/modules/http_client.go" && text.includes("&http.Client")) {
      directModuleHTTPClients.push(file.rel);
    }
  }
  assert.deepEqual(moduleHTTPFiles, [], "pure Go HTTP modules must use http.NewRequestWithContext");
  assert.deepEqual(directModuleHTTPClients, [], "pure Go HTTP modules must construct clients through the shared module HTTP helper");
  const executorSource = await readText("orbit-core/internal/executor/executor.go");
  assert.ok(executorSource.includes("scanCtx.Context = ctx"), "executor must propagate scan context into module ScanContext");
  assert.ok(executorSource.includes("ec := result.ExitCode\n\t\texitCodePtr = &ec"), "executor must preserve runner exit codes for completed and failed module results");
  assert.ok(!executorSource.includes("if result != nil {\n\t\t\tec := result.ExitCode\n\t\t\texitCodePtr = &ec\n\t\t\tif result.TimedOut"), "executor exit code propagation must not be limited to the success branch");
  assert.ok(executorSource.includes("const maxConcurrentStageModules"), "executor stage fan-out must have an explicit concurrency limit");
  assert.ok(executorSource.includes("stageSlots := make(chan struct{}, stageConcurrencyLimit(len(moduleIDs)))"), "executor stage fan-out must be bounded by a semaphore");
  assert.ok(executorSource.includes("func acquireStageSlot(ctx context.Context, slots chan struct{}) bool"), "executor stage semaphore acquisition must honor context cancellation");
  const executorTests = await readText("orbit-core/internal/executor/executor_test.go");
  assert.ok(executorTests.includes("TestStageConcurrencyLimitBoundsFanout"), "executor stage concurrency limit must be covered by tests");
  assert.ok(executorTests.includes("TestAcquireStageSlotHonorsCanceledContext"), "executor stage semaphore cancellation must be covered by tests");

  const legacyErrorsAs = [];
  for await (const file of walk(join(ROOT, "orbit-core/internal"), new Set())) {
    if (!file.rel.endsWith(".go")) continue;
    const text = await readFile(file.full, "utf8");
    if (text.includes("errors.As(")) legacyErrorsAs.push(file.rel);
  }
  assert.deepEqual(legacyErrorsAs, [], "orbit-core/internal must not use legacy errors.As");
  assert.ok(dnsServer.includes("/dns/scan-udp"), "orbit-core must expose DNS Analyzer UDP endpoint");
  assert.ok(dnsServer.includes("/dns/compare-udp-dot"), "orbit-core must expose DNS Analyzer UDP x DoT endpoint");
  assert.ok(dnsCore.includes("CompareUDPDoT"), "orbit-core must implement real UDP x DoT comparison");
  assert.ok(dnsCore.includes("const maxConcurrentResolverQueries = 8"), "DNS Analyzer fan-out must have an explicit resolver concurrency limit");
  assert.ok(dnsCore.includes("func runResolverFanout"), "DNS Analyzer resolver fan-out must use a shared bounded helper");
  assert.ok(dnsCore.includes("if ctx.Err() != nil"), "DNS Analyzer fan-out must reject new resolver slots after context cancellation");
  assert.ok(dnsCoreTests.includes("TestRunResolverFanoutLimitsConcurrency"), "DNS Analyzer concurrency limit must be covered by tests");
  assert.ok(dnsCoreTests.includes("TestRunResolverFanoutStopsSchedulingAfterContextCancel"), "DNS Analyzer cancellation scheduling must be covered by tests");
}

if (!REPO_ONLY) await assertGuidesPresent();
await assertAuditCoverage();
await assertReactTauriPractices();
await assertSecurityAndReleasePractices();
await assertGoPractices();

console.log(`Guide audit OK (${REPO_ONLY ? "repo-only" : "full"})`);
