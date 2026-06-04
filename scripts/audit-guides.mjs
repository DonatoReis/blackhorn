import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const REPO_ONLY = process.argv.includes("--repo-only") || process.env.BLACKHORN_AUDIT_REPO_ONLY === "1";
const GUIDES_DIR = process.env.BLACKHORN_GUIDES_DIR || "/Users/creisbarreto/Downloads/Guias_praticos";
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
  for await (const file of walk(join(ROOT, "src"), new Set())) {
    if (!/\.(ts|tsx)$/.test(file.rel)) continue;
    const text = await readFile(file.full, "utf8");
    if (/\b(useMemo|useCallback)\b|\bmemo\s*\(/.test(text)) memoHits.push(file.rel);
    if (/\binvoke\s*\(/.test(text) && file.rel !== "src/lib/tauri.ts") invokeHits.push(file.rel);
  }
  assert.deepEqual(memoHits, [], "React Compiler rule: no manual memoization in src");
  assert.deepEqual(invokeHits, [], "Tauri invoke calls must stay centralized in src/lib/tauri.ts");

  const tauriApi = await readText("src/lib/tauri.ts");
  const quickTarget = await readText("src/screens/TargetInput.tsx");
  const quickWindow = await readText("src-tauri/src/commands/window.rs");
  assert.ok(tauriApi.includes("DEFAULT_SCAN_SNAPSHOT_FINDINGS_LIMIT"), "scan snapshot must have bounded defaults");
  assert.ok(tauriApi.includes("limit") && tauriApi.includes("offset"), "large list commands must be paginated");
  assert.ok(quickTarget.includes("quick-target-input"), "quick target launcher must keep a dedicated input contract");
  assert.ok(quickTarget.includes("quick-profile-row"), "quick target launcher must keep scan profiles compact and single-surface");
  assert.ok(quickWindow.includes("transparent(true)"), "quick target window must remain transparent/glass for tray launcher UX");
  assert.ok(quickWindow.includes("position_above_dock"), "quick target window must open above the Dock");
  assert.ok(quickWindow.includes(".shadow(false)"), "quick target window must not render a native rectangular card behind the capsule");
  assert.ok(!quickWindow.includes("apply_window_glass(&window);\n            show_bottom_launcher"), "quick target window must not apply full-window vibrancy");
  assert.ok(quickWindow.includes(".visible(false)"), "quick target window must be positioned before first show to avoid center flash");
  assert.ok(quickWindow.includes("QUICK_HEIGHT: f64 = 124.0"), "quick target window must stay compact instead of opening as a large panel");

  const dnsPage = await readText("src/features/dns/DnsPage.tsx");
  const dnsClient = await readText("src/features/dns/dnsClient.ts");
  const dnsUtils = await readText("src/features/dns/utils.ts");
  const dnsLocale = await readText("src/i18n/locales/pt-BR/dns.json");
  const dnsValidate = await readText("orbit-core/internal/dns/validate.go");
  const dnsTypes = await readText("orbit-core/internal/dns/types.go");
  const appNavigation = await readText("src/app/navigation.ts");
  const appRoutes = await readText("src/app/AppRoutes.tsx");
  assert.ok(appNavigation.includes("'dns'"), "DNS Analyzer must be part of internal app navigation");
  assert.ok(appRoutes.includes("features/dns/DnsPage"), "DNS Analyzer screen must lazy-load through AppRoutes");
  assert.ok(dnsPage.includes('useTranslation("dns")'), "DNS Analyzer screen must use the dns i18n namespace");
  assert.ok(dnsLocale.includes("DNS Analyzer"), "DNS Analyzer screen must have module header through i18n");
  assert.ok(dnsClient.includes("orbit.dnsScanUdp") && dnsClient.includes("orbit.dnsCompareUdpDot"), "DNS client must use centralized Tauri wrapper");
  assert.ok(!dnsClient.includes("invoke("), "DNS feature must not call invoke directly");
  assert.ok(!dnsUtils.includes("1.1.1.1"), "DNS quick chips must not include IPs while reverse lookup is unsupported");
  assert.ok(dnsValidate.includes("ValidationIPUnsupported"), "DNS backend validation must return stable translation codes");
  assert.ok(!dnsValidate.includes("domínio"), "DNS backend validation must not return user-facing localized copy");
  assert.ok(dnsTypes.includes("TechnicalNoteDoTHandshake"), "DNS core must return a translatable technical note code");
  assert.ok(dnsLocale.includes("não prova definitiva de censura"), "DNS DoT copy must avoid definitive censorship claims");
}

async function assertSecurityAndReleasePractices() {
  const pkg = await readJSON("package.json");
  const tauri = await readJSON("src-tauri/tauri.conf.json");
  const tauriLib = await readText("src-tauri/src/lib.rs");
  const defaultCapability = await readJSON("src-tauri/capabilities/default.json");
  const quickTargetCapability = await readJSON("src-tauri/capabilities/quick-target.json");
  const cargoToml = await readText("src-tauri/Cargo.toml");
  const ciWorkflow = await readText(".github/workflows/ci.yml");
  const releaseWorkflow = await readText(".github/workflows/release.yml");
  const updaterCheck = await readText("scripts/updater-release-check.mjs");

  assert.equal(tauri.productName, "BLACKHORN", "Tauri product name must be BLACKHORN");
  assert.equal(tauri.version, pkg.version, "Tauri version must match package version");
  assert.equal(parseCargoPackageVersion(cargoToml), pkg.version, "Cargo version must match package version");
  assert.equal(tauri.build?.removeUnusedCommands, true, "Tauri must remove unused commands");
  assert.equal(tauri.app?.withGlobalTauri, false, "withGlobalTauri must remain false");
  assert.ok(!tauri.app?.security?.csp?.includes("https://"), "production CSP must not allow remote script/style origins");
  assert.equal(tauri.bundle?.createUpdaterArtifacts, true, "base Tauri config must request updater artifacts");
  assert.ok(tauri.plugins?.updater?.pubkey, "updater public key must be configured");
  assert.ok(tauri.plugins?.updater?.endpoints?.every((endpoint) => endpoint.startsWith("https://")), "updater endpoints must use HTTPS");

  assert.ok(defaultCapability.permissions.includes("updater:allow-check"), "main capability must allow updater check");
  assert.ok(defaultCapability.permissions.includes("updater:allow-download-and-install"), "main capability must allow verified updater install");
  assert.ok(!quickTargetCapability.permissions.some((permission) => permission.startsWith("updater:")), "quick target must not expose updater permissions");
  assert.ok(!quickTargetCapability.permissions.some((permission) => permission.startsWith("process:")), "quick target must not expose process permissions");
  assert.ok(tauriLib.includes("TRAY_QUICK_TARGET_ID"), "tray menu must expose a quick target item");
  assert.ok(tauriLib.includes("MouseButton::Left"), "tray quick target toggle must be limited to left clicks");
  assert.ok(tauriLib.includes("MouseButtonState::Up"), "tray quick target toggle must run only once per click release");
  assert.ok(tauriLib.includes(".show_menu_on_left_click(false)"), "left click must stay reserved for compact target input");
  assert.ok(tauriLib.includes("show_quick_target_window(app)"), "tray menu quick target item must open the compact input");

  for (const line of ["codegen-units = 1", "lto = true", "opt-level = \"s\"", "panic = \"abort\"", "strip = true"]) {
    assert.ok(cargoToml.includes(line), `release profile must include ${line}`);
  }

  assert.ok(pkg.scripts["app:build:signed"], "signed app build script must exist");
  assert.ok(pkg.scripts["release:updater-check:strict"], "strict updater check script must exist");
  for (const gate of [
    "npm run audit:repo",
    "npm run format:check",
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
  assert.ok(releaseWorkflow.includes("R2_ACCESS_KEY_ID"), "release workflow must read R2 access credentials from secrets");
  assert.ok(releaseWorkflow.includes("BLACKHORN_R2_PUBLIC_BASE_URL"), "release workflow must expose the public R2 updater base URL");
  assert.ok(tauri.plugins?.updater?.endpoints?.every((endpoint) => endpoint.includes(".r2.dev/")), "updater endpoints must use the public R2 release channel");
  assert.ok(updaterCheck.includes("TAURI_SIGNING_PRIVATE_KEY"), "updater strict check must require signing key");
  assert.ok(updaterCheck.includes("strict updater check requires BLACKHORN_UPDATE_MANIFEST_URL"), "updater strict check must require remote manifest URL");
  assert.ok(updaterCheck.includes("BLACKHORN_UPDATE_MANIFEST_URL"), "updater strict check must support remote manifest proof");
  assert.ok(updaterCheck.includes("release manifest signature must match generated latest manifest"), "updater strict check must compare remote and generated signatures");
}

async function assertGoPractices() {
  const goMod = await readText("orbit-core/go.mod");
  const manager = await readText("orbit-core/internal/tools/manager.go");
  const dnsServer = await readText("orbit-core/internal/api/server.go");
  const dnsCore = await readText("orbit-core/internal/dns/scan.go");
  await stat(join(ROOT, "orbit-core/cmd/orbit-core/default.pgo"));

  assert.ok(/^go 1\.26\.4$/m.test(goMod), "orbit-core must target Go 1.26.4");
  assert.ok(/github\.com\/go-chi\/chi\/v5 v5\.3\.0/.test(goMod), "orbit-core must use current chi v5.3.0");
  assert.ok(manager.includes("errors.AsType"), "Go 1.26 errors.AsType must be used where applicable");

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
}

if (!REPO_ONLY) await assertGuidesPresent();
await assertAuditCoverage();
await assertReactTauriPractices();
await assertSecurityAndReleasePractices();
await assertGoPractices();

console.log(`Guide audit OK (${REPO_ONLY ? "repo-only" : "full"})`);
