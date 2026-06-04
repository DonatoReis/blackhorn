import assert from "node:assert/strict";
import { access, readFile, stat } from "node:fs/promises";

const strict = process.argv.includes("--strict") || process.env.BLACKHORN_UPDATER_STRICT === "1";
const allowInsecureUpdate = process.env.BLACKHORN_ALLOW_INSECURE_UPDATE === "1";
const rootUrl = new URL("../", import.meta.url);

const paths = {
  pkg: new URL("package.json", rootUrl),
  tauriConfig: new URL("src-tauri/tauri.conf.json", rootUrl),
  defaultCapability: new URL("src-tauri/capabilities/default.json", rootUrl),
  quickTargetCapability: new URL("src-tauri/capabilities/quick-target.json", rootUrl),
  manifestExample: new URL("release-notes/update-manifest.example.json", rootUrl),
  latestManifest: new URL("release-notes/latest.json", rootUrl),
  updateManifestScript: new URL("scripts/update-manifest.mjs", rootUrl),
  tauriBuildScript: new URL("scripts/tauri-build.mjs", rootUrl),
  updaterSignature: new URL("src-tauri/target/release/bundle/macos/BLACKHORN.app.tar.gz.sig", rootUrl),
  updaterArchive: new URL("src-tauri/target/release/bundle/macos/BLACKHORN.app.tar.gz", rootUrl),
};

async function readJSON(url) {
  return JSON.parse(await readFile(url, "utf8"));
}

function assertHttpsTemplate(value, label) {
  const url = parseURL(value, label);
  assert.equal(url.protocol, "https:", `${label} must use HTTPS`);
  assert.ok(!url.hostname.includes("localhost"), `${label} must not use localhost`);
  assert.notEqual(url.hostname, "127.0.0.1", `${label} must not use loopback`);
}

function parseURL(value, label) {
  assert.equal(typeof value, "string", `${label} must be a string`);
  let parsed;
  try {
    parsed = new URL(value);
  } catch (err) {
    throw new Error(`${label} must be a valid URL: ${err.message}`);
  }
  return parsed;
}

function assertEndpointTemplate(value) {
  assertHttpsTemplate(value, "updater endpoint");
  for (const token of ["{{target}}", "{{arch}}", "{{current_version}}"]) {
    assert.ok(value.includes(token), `updater endpoint must include ${token}`);
  }
}

function assertNoLegacyOrbit(value, label) {
  assert.ok(!String(value).toLowerCase().includes("orbit"), `${label} must not reference ORBIT`);
}

async function assertReadableNonEmpty(url, label) {
  await access(url);
  const info = await stat(url);
  assert.ok(info.size > 0, `${label} must not be empty`);
}

const pkg = await readJSON(paths.pkg);
const tauriConfig = await readJSON(paths.tauriConfig);
const defaultCapability = await readJSON(paths.defaultCapability);
const quickTargetCapability = await readJSON(paths.quickTargetCapability);
const manifestExample = await readJSON(paths.manifestExample);
const latestManifest = await readJSON(paths.latestManifest);
const updateManifestScript = await readFile(paths.updateManifestScript, "utf8");
const tauriBuildScript = await readFile(paths.tauriBuildScript, "utf8");

const updater = tauriConfig.plugins?.updater;
const endpoints = updater?.endpoints ?? [];
assert.ok(updater?.pubkey, "updater public key must be embedded");
assert.ok(Array.isArray(endpoints) && endpoints.length > 0, "updater endpoints must be configured");
endpoints.forEach(assertEndpointTemplate);
assert.notEqual(updater?.dangerousInsecureTransportProtocol, true, "insecure updater transport must be disabled by default");
assert.equal(tauriConfig.bundle?.createUpdaterArtifacts, true, "base Tauri config must request updater artifacts");
assert.equal(tauriConfig.productName, "BLACKHORN", "product name must be BLACKHORN");

assert.ok(defaultCapability.permissions.includes("updater:allow-check"), "main window must allow update checks");
assert.ok(defaultCapability.permissions.includes("updater:allow-download-and-install"), "main window must allow verified update install");
assert.ok(defaultCapability.permissions.includes("process:allow-restart"), "main window must allow relaunch after install");
assert.ok(!quickTargetCapability.permissions.some((permission) => permission.startsWith("updater:")), "quick-target window must not expose updater permissions");
assert.ok(!quickTargetCapability.permissions.some((permission) => permission.startsWith("process:")), "quick-target window must not expose process permissions");

assert.equal(manifestExample.version, pkg.version, "example manifest version must match package version");
assertNoLegacyOrbit(manifestExample.notes, "example manifest notes");
const exampleDarwin = manifestExample.platforms?.["darwin-aarch64"];
assert.ok(exampleDarwin, "example manifest must include darwin-aarch64 platform");
assertHttpsTemplate(exampleDarwin.url, "example manifest artifact URL");
assertNoLegacyOrbit(exampleDarwin.url, "example manifest artifact URL");
assert.ok(String(exampleDarwin.signature || "").length > 12, "example manifest signature placeholder must be present");

assert.equal(latestManifest.version, pkg.version, "latest manifest version must match package version");
assertNoLegacyOrbit(latestManifest.notes, "latest manifest notes");
const latestDarwin = latestManifest.platforms?.["darwin-aarch64"];
assert.ok(latestDarwin, "latest manifest must include darwin-aarch64 platform");
assertHttpsTemplate(latestDarwin.url, "latest manifest artifact URL");
assertNoLegacyOrbit(latestDarwin.url, "latest manifest artifact URL");
assert.ok(String(latestDarwin.signature || "").length > 12, "latest manifest signature must be present");

assert.ok(updateManifestScript.includes("BLACKHORN_UPDATE_ARTIFACT_URL"), "manifest generator must require artifact URL env");
assert.ok(updateManifestScript.includes("BLACKHORN_ALLOW_INSECURE_UPDATE"), "manifest generator must gate insecure local tests");
assert.ok(tauriBuildScript.includes("TAURI_SIGNING_PRIVATE_KEY"), "signed build must require updater signing key");
assert.ok(tauriBuildScript.includes("BLACKHORN_UPDATE_ENDPOINT"), "signed build must require updater endpoint");
assert.ok(tauriBuildScript.includes("--signed"), "build script must support signed release mode");

const strictEvidence = {
  static_config: true,
  release_env: false,
  signed_artifacts: false,
  remote_manifest: false,
};

if (strict) {
  assert.ok(process.env.TAURI_SIGNING_PRIVATE_KEY, "strict updater check requires TAURI_SIGNING_PRIVATE_KEY");
  const releaseEndpoint = process.env.BLACKHORN_UPDATE_ENDPOINT?.trim();
  const artifactUrl = process.env.BLACKHORN_UPDATE_ARTIFACT_URL?.trim();
  const manifestUrl = process.env.BLACKHORN_UPDATE_MANIFEST_URL?.trim();
  assert.ok(releaseEndpoint, "strict updater check requires BLACKHORN_UPDATE_ENDPOINT");
  assert.ok(artifactUrl, "strict updater check requires BLACKHORN_UPDATE_ARTIFACT_URL");
  assert.ok(manifestUrl, "strict updater check requires BLACKHORN_UPDATE_MANIFEST_URL");
  if (!allowInsecureUpdate) {
    assertEndpointTemplate(releaseEndpoint);
    assertHttpsTemplate(artifactUrl, "release artifact URL");
    assertHttpsTemplate(manifestUrl, "release manifest URL");
  }
  assert.equal(latestDarwin.url, artifactUrl, "strict latest manifest URL must match BLACKHORN_UPDATE_ARTIFACT_URL");
  assert.notEqual(latestDarwin.signature, "BASE64_MINISIGN_SIGNATURE", "strict latest manifest must contain a real signature");
  strictEvidence.release_env = true;

  await assertReadableNonEmpty(paths.updaterArchive, "signed updater archive");
  await assertReadableNonEmpty(paths.updaterSignature, "signed updater signature");
  strictEvidence.signed_artifacts = true;

  const response = await fetch(manifestUrl);
  assert.ok(response.ok, `release manifest must be reachable: HTTP ${response.status}`);
  const manifest = await response.json();
  assert.equal(manifest.version, pkg.version, "release manifest version must match package version");
  assert.equal(manifest.notes, latestManifest.notes, "release manifest notes must match generated latest manifest");
  const platform = manifest.platforms?.["darwin-aarch64"];
  assert.ok(platform?.url, "release manifest must include darwin-aarch64 URL");
  assert.ok(platform?.signature, "release manifest must include darwin-aarch64 signature");
  if (!allowInsecureUpdate) assertHttpsTemplate(platform.url, "release manifest artifact URL");
  assert.equal(platform.url, latestDarwin.url, "release manifest artifact URL must match generated latest manifest");
  assert.equal(platform.signature, latestDarwin.signature, "release manifest signature must match generated latest manifest");
  strictEvidence.remote_manifest = true;
}

console.log(JSON.stringify({
  mode: strict ? "strict" : "static",
  version: pkg.version,
  updater_endpoint_templates: endpoints,
  evidence: strictEvidence,
}, null, 2));
