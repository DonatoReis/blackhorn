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
];

for (const contract of contracts) {
  const text = (
    await Promise.all(contract.files.map(file => readFile(new URL(`../${file}`, import.meta.url), "utf8")))
  ).join("\n");
  for (const needle of contract.needles) {
    assert.ok(text.includes(needle), `${contract.name} missing UI contract token: ${needle}`);
  }
}

const tauriApi = await readFile(new URL("../src/lib/tauri.ts", import.meta.url), "utf8");
const tauriLib = await readFile(new URL("../src-tauri/src/lib.rs", import.meta.url), "utf8");
const frontendInvokes = [...tauriApi.matchAll(/invoke(?:<[^>]+>)?\("([^"]+)"/g)].map((match) => match[1]);
const registeredCommands = new Set(
  [...tauriLib.matchAll(/commands::[a-z_]+::([a-zA-Z0-9_]+)/g)].map((match) => match[1])
);
const missingCommands = [...new Set(frontendInvokes)].filter((command) => !registeredCommands.has(command));
assert.deepEqual(missingCommands, [], `frontend invoke commands missing from Tauri handler: ${missingCommands.join(", ")}`);

console.log("UI contracts OK");
