import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";

const appPath = new URL("../src-tauri/target/release/bundle/macos/BLACKHORN.app", import.meta.url).pathname;
const binaryPath = new URL("../src-tauri/binaries/orbit-core-aarch64-apple-darwin", import.meta.url).pathname;
const tauriConfigPath = new URL("../src-tauri/tauri.conf.json", import.meta.url).pathname;
const defaultCapabilityPath = new URL("../src-tauri/capabilities/default.json", import.meta.url).pathname;
const quickTargetCapabilityPath = new URL("../src-tauri/capabilities/quick-target.json", import.meta.url).pathname;

await access(binaryPath);
const tauriConfig = JSON.parse(await readFile(tauriConfigPath, "utf8"));
const defaultCapability = JSON.parse(await readFile(defaultCapabilityPath, "utf8"));
const quickTargetCapability = JSON.parse(await readFile(quickTargetCapabilityPath, "utf8"));
const updaterEndpoints = tauriConfig.plugins?.updater?.endpoints ?? [];

assert.ok(tauriConfig.plugins?.updater?.pubkey, "updater pubkey must be configured");
assert.ok(updaterEndpoints.length, "updater endpoints must be configured");
for (const endpoint of updaterEndpoints) {
  assert.ok(endpoint.startsWith("https://"), `updater endpoint must use HTTPS: ${endpoint}`);
  assert.ok(!endpoint.includes("localhost"), `updater endpoint must not use localhost: ${endpoint}`);
  assert.ok(!endpoint.includes("127.0.0.1"), `updater endpoint must not use loopback: ${endpoint}`);
}
assert.notEqual(
  tauriConfig.plugins?.updater?.dangerousInsecureTransportProtocol,
  true,
  "updater must not allow insecure transport by default"
);
assert.equal(tauriConfig.bundle?.createUpdaterArtifacts, true, "updater artifacts must be enabled");
assert.ok(
  defaultCapability.permissions.includes("updater:allow-download-and-install"),
  "main window must be allowed to install verified updates"
);
assert.ok(
  defaultCapability.permissions.includes("process:allow-restart"),
  "main window must be allowed to relaunch after installing verified updates"
);
assert.ok(
  !quickTargetCapability.permissions.some((permission) => permission.startsWith("updater:")),
  "quick-target window must not expose updater permissions"
);
assert.ok(
  !quickTargetCapability.permissions.some((permission) => permission.startsWith("process:")),
  "quick-target window must not expose process permissions"
);

try {
  await access(appPath);
  console.log("Tauri smoke OK: bundle and sidecar present");
} catch {
  console.log("Tauri smoke OK: sidecar present; bundle not built in this job");
}

const healthUrl = process.env.ORBIT_CORE_URL;
if (healthUrl) {
  const response = await fetch(`${healthUrl.replace(/\/$/, "")}/health`);
  assert.ok(response.ok, "core health endpoint should respond");
  const json = await response.json();
  assert.equal(json.status, "ok");
  console.log("Core health smoke OK");
}
