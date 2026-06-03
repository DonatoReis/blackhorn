import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);

async function readJSON(path) {
  return JSON.parse(await readFile(new URL(path, root), "utf8"));
}

function readCargoPackageVersion(cargoToml) {
  let inPackage = false;
  for (const line of cargoToml.split(/\r?\n/)) {
    if (line.trim() === "[package]") {
      inPackage = true;
      continue;
    }
    if (inPackage && line.startsWith("[") && line.trim() !== "[package]") break;
    if (!inPackage) continue;
    const version = line.match(/^version\s*=\s*"(?<version>[^"]+)"/);
    if (version?.groups?.version) return version.groups.version;
  }
  throw new Error("Cargo.toml [package] must contain version");
}

const pkg = await readJSON("package.json");
const tauriConfig = await readJSON("src-tauri/tauri.conf.json");
const cargoToml = await readFile(new URL("src-tauri/Cargo.toml", root), "utf8");

const versions = {
  "package.json": pkg.version,
  "src-tauri/tauri.conf.json": tauriConfig.version,
  "src-tauri/Cargo.toml": readCargoPackageVersion(cargoToml),
};

const uniqueVersions = new Set(Object.values(versions));
assert.equal(uniqueVersions.size, 1, `release versions must match: ${JSON.stringify(versions)}`);

const version = pkg.version;
const tag = process.env.BLACKHORN_RELEASE_TAG || process.env.GITHUB_REF_NAME;
if (tag) {
  assert.equal(tag, `v${version}`, `release tag ${tag} must match v${version}`);
}

console.log(JSON.stringify({ version, tag: tag || null, files: versions }, null, 2));
