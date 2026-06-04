# BLACKHORN v0.1.2

Date: 2026-06-04

## Summary

BLACKHORN 0.1.2 is a signed patch release focused on the DNS Analyzer module, full i18n coverage, updater readiness and final app hardening.

## Install

Download `BLACKHORN_0.1.2_aarch64.dmg` from this GitHub Release, open it and drag BLACKHORN to Applications.

This build targets Apple Silicon macOS (`darwin-aarch64`). GitHub source archives are for developers and are not end-user installers.

## Changelog

- Added the DNS Analyzer module with Scan UDP, Performance and UDP x DoT modes.
- Added DNS i18n across pt-BR, en, es, ru and zh, including validation, alerts, notes, tables and errors.
- Converted DNS backend user-facing errors into stable translation codes consumed by the frontend.
- Added bounded DNS resolver fan-out to avoid unbounded goroutines during scans and benchmarks.
- Updated the updater endpoint to GitHub Release `latest.json`, generated with signed Tauri artifacts.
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

- `BLACKHORN_0.1.2_aarch64.dmg` - macOS installer disk image.
- `BLACKHORN.app.tar.gz` - updater/app archive.
- `BLACKHORN.app.tar.gz.sig` - updater signature, present only for signed releases.
- `latest.json` - Tauri updater manifest generated from the signed artifact.
- `sha256.txt` - checksum manifest for release assets.

## Updater Status

Automatic production updates are now signed with the configured Tauri updater key and use the GitHub Release `latest.json` manifest endpoint.

## Known Risks

- macOS Apple Silicon artifact only.
- Developer ID notarization is wired in CI but depends on Apple signing/notary credentials outside this repository.
- GitHub-generated source archives are not installable app builds.
- Existing builds signed with a different updater public key cannot update to this release automatically; they need one manual install before future signed updates work.
