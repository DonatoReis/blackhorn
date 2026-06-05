import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const contracts = [
  {
    name: "SettingsPanel",
    files: ["src/components/orbit/SettingsPanel.tsx", "src/i18n/locales/en/settings.json"],
    needles: ["Theme exchange", "Global shortcuts", "Custom profiles", "Low contrast"],
  },
  {
    name: "Findings",
    files: ["src/screens/Findings.tsx", "src/i18n/locales/en/findings.json"],
    needles: ["severity", "status", "CLEAR"],
  },
  {
    name: "Tools",
    files: ["src/screens/Tools.tsx", "src/features/tools/toolUi.tsx", "src/i18n/locales/en/common.json"],
    needles: ["Install", "Retry", "MISSING"],
  },
  {
    name: "RecentScans",
    files: ["src/screens/RecentScans.tsx", "src/i18n/locales/en/scan.json"],
    needles: ["Recent scans", "Search target", "All status"],
  },
  {
    name: "DAG responsiveness",
    files: ["src/components/orbit/ScanDAGWireframe.tsx", "src/components/orbit/ScanPlanStageFlow.tsx"],
    needles: ["ResizeObserver", "scrollbarGutter", "minmax(280px, 1fr)", "data-module-card"],
  },
  {
    name: "Glass shell modes",
    files: ["src/components/orbit/GlassSettingsSection.tsx", "src/store/settings.ts", "src/i18n/locales/en/settings.json"],
    needles: ["shellBackgroundMode", "More glass", "Professional"],
  },
  {
    name: "Quick target launcher",
    files: ["src/screens/TargetInput.tsx", "src/index.css", "src-tauri/src/commands/window.rs"],
    needles: ["quick-target-input", "quick-profile-row", "QUICK_HEIGHT: f64 = 124.0", "position_above_dock", ".shadow(false)"],
  },
  {
    name: "DNS Analyzer",
    files: [
      "src/features/dns/DnsPage.tsx",
      "src/features/dns/components/DnsTabs.tsx",
      "src/features/dns/components/DnsQueryCard.tsx",
      "src/features/dns/components/DnsResultsTable.tsx",
      "src/i18n/locales/pt-BR/dns.json",
      "src/app/AppSidebar.tsx",
      "src/app/AppRoutes.tsx",
      "src/features/dns/dnsClient.ts",
      "src-tauri/src/lib.rs",
      "orbit-core/internal/api/server.go",
    ],
    needles: ["DNS Analyzer", "Scan UDP", "Desempenho", "UDP × DoT", "dns_scan_udp", "dns_compare_udp_dot", "/dns/scan-udp"],
  },
];

for (const contract of contracts) {
  const text = (
    await Promise.all(contract.files.map(file => readFile(new URL(`../${file}`, import.meta.url), "utf8")))
  ).join("\n");
  for (const needle of contract.needles) {
    assert.ok(text.includes(needle), `${contract.name} missing UI contract token: ${needle}`);
  }
}

const invokeSourceFiles = ["src/lib/tauri.ts", "src/features/dns/dnsClient.ts"];
const tauriApi = (
  await Promise.all(invokeSourceFiles.map(file => readFile(new URL(`../${file}`, import.meta.url), "utf8")))
).join("\n");
const tauriLib = await readFile(new URL("../src-tauri/src/lib.rs", import.meta.url), "utf8");
const frontendInvokes = [...tauriApi.matchAll(/invoke(?:<[^>]+>)?\("([^"]+)"/g)].map((match) => match[1]);
const registeredCommands = new Set(
  [...tauriLib.matchAll(/commands::[a-z_]+::([a-zA-Z0-9_]+)/g)].map((match) => match[1])
);
const missingCommands = [...new Set(frontendInvokes)].filter((command) => !registeredCommands.has(command));
assert.deepEqual(missingCommands, [], `frontend invoke commands missing from Tauri handler: ${missingCommands.join(", ")}`);

console.log("UI contracts OK");
