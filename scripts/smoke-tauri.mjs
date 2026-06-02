import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";

const appPath = new URL("../src-tauri/target/release/bundle/macos/ORBIT.app", import.meta.url).pathname;
const binaryPath = new URL("../src-tauri/binaries/orbit-core-aarch64-apple-darwin", import.meta.url).pathname;
const tauriConfigPath = new URL("../src-tauri/tauri.conf.json", import.meta.url).pathname;

await access(binaryPath);
const tauriConfig = JSON.parse(await readFile(tauriConfigPath, "utf8"));
assert.ok(tauriConfig.plugins?.updater?.pubkey, "updater pubkey must be configured");
assert.ok(tauriConfig.plugins?.updater?.endpoints?.length, "updater endpoints must be configured");
assert.equal(tauriConfig.bundle?.createUpdaterArtifacts, true, "updater artifacts must be enabled");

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
