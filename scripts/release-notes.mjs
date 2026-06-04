import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const outputUrl = new URL(`../release-notes/BLACKHORN-${pkg.version}.md`, import.meta.url);
const manifestExampleUrl = new URL(`../release-notes/update-manifest.example.json`, import.meta.url);
const latestManifestUrl = new URL(`../release-notes/latest.json`, import.meta.url);

function localDate(timeZone = "America/Sao_Paulo") {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  const get = (type) => parts.find((part) => part.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

const date = localDate();

const notes = `# BLACKHORN v${pkg.version}

Date: ${date}

## Summary

BLACKHORN ${pkg.version} is a signed patch release focused on the DNS Analyzer module, full i18n coverage, updater readiness and final app hardening.

## Install

Download \`BLACKHORN_${pkg.version}_aarch64.dmg\` from this GitHub Release, open it and drag BLACKHORN to Applications.

This build targets Apple Silicon macOS (\`darwin-aarch64\`). GitHub source archives are for developers and are not end-user installers.

## Changelog

- Added the DNS Analyzer module with Scan UDP, Performance and UDP x DoT modes.
- Added DNS i18n across pt-BR, en, es, ru and zh, including validation, alerts, notes, tables and errors.
- Converted DNS backend user-facing errors into stable translation codes consumed by the frontend.
- Added bounded DNS resolver fan-out to avoid unbounded goroutines during scans and benchmarks.
- Updated the updater endpoint to GitHub Release \`latest.json\`, generated with signed Tauri artifacts.
- Added release publication checks for signed archive, signature, remote manifest and checksums.
- Refined tray/quick target behavior, app title treatment, DNS layout and appearance consistency.

## Bugs Fixed

- Fixed DNS hardcoded Portuguese strings by moving copy into the app i18n system.
- Fixed DNS validation drift between frontend and backend.
- Fixed updater release flow so strict manifest verification runs after the manifest is published.
- Fixed stale UI contract checks that expected text inside JSX instead of locale resources.
- Preserved methodologically correct DNS language: divergence, anomaly and indication, not definitive censorship claims.

## Verification

- npm run release:version-check
- npm run audit:guides
- npm run audit:repo
- npm run format:check
- npm run test:ui
- npm run build
- npm run core:test
- cd orbit-core && go vet ./...
- cd orbit-core && go test -race ./...
- cargo check --manifest-path src-tauri/Cargo.toml
- cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings
- TAURI_SIGNING_PRIVATE_KEY="..." BLACKHORN_UPDATE_ENDPOINT="https://github.com/DonatoReis/blackhorn/releases/latest/download/latest.json?target={{target}}&arch={{arch}}&current_version={{current_version}}" npm run app:build:signed

## Release Assets

- \`BLACKHORN_${pkg.version}_aarch64.dmg\` - macOS installer disk image.
- \`BLACKHORN.app.tar.gz\` - updater/app archive.
- \`BLACKHORN.app.tar.gz.sig\` - updater signature, present only for signed releases.
- \`latest.json\` - Tauri updater manifest generated from the signed artifact.
- \`sha256.txt\` - checksum manifest for release assets.

## Updater Status

Automatic production updates are now signed with the configured Tauri updater key and use the GitHub Release \`latest.json\` manifest endpoint.

## Known Risks

- macOS Apple Silicon artifact only.
- Developer ID notarization is wired in CI but depends on Apple signing/notary credentials outside this repository.
- GitHub-generated source archives are not installable app builds.
- Existing builds signed with a different updater public key cannot update to this release automatically; they need one manual install before future signed updates work.
`;

await mkdir(dirname(outputUrl.pathname), { recursive: true });
await writeFile(outputUrl, notes);
const manifestTemplate = {
  version: pkg.version,
  notes: `BLACKHORN ${pkg.version}`,
  pub_date: `${date}T00:00:00Z`,
  platforms: {
    "darwin-aarch64": {
      url: `https://github.com/DonatoReis/blackhorn/releases/download/v${pkg.version}/BLACKHORN.app.tar.gz`,
      signature: "BASE64_MINISIGN_SIGNATURE"
    }
  }
};
await writeFile(manifestExampleUrl, `${JSON.stringify(manifestTemplate, null, 2)}\n`);
await writeFile(latestManifestUrl, `${JSON.stringify(manifestTemplate, null, 2)}\n`);
console.log(outputUrl.pathname);
