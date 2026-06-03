# BLACKHORN v0.1.0

Date: 2026-06-03

## Summary

BLACKHORN is a macOS desktop security orchestrator for authorized recon, scan planning, findings review, tool management and report export. This is the first public GitHub release for the DonatoReis/blackhorn repository.

## Install

Download `BLACKHORN_0.1.0_aarch64.dmg` from this GitHub Release, open it and drag BLACKHORN to Applications.

This build targets Apple Silicon macOS (`darwin-aarch64`). The GitHub generated source archives are for developers and are not end-user installers.

## What Is Included

- Tauri v2 desktop app branded as BLACKHORN.
- Bundled `orbit-core` sidecar for local orchestration.
- Target analysis, scan planning, active/passive profiles and module execution flow.
- Findings and Reports views with organized recon inventory similar to exported HTML reports.
- Tool Registry diagnostics, batch checks, update/repair plumbing and install state display.
- DAG execution graph, Data Matrix, Orbital Map, Asset Radar and Observability panels.
- Compact target input window from the macOS menu bar icon.
- Glass/professional shell background modes and themeable appearance settings.
- BLACKHORN app icon, sidebar logo and simplified boot animation.
- Risk scorer explanations and coverage notices for passive scans.
- Release/update readiness scripts for signed updater builds.

## Verification

- npm run build
- npm run core:test
- cargo check --manifest-path src-tauri/Cargo.toml
- npm run app:build
- codesign --verify --deep --strict /Applications/BLACKHORN.app

## Release Assets

- `BLACKHORN_0.1.0_aarch64.dmg` — macOS installer disk image.
- `BLACKHORN.app.tar.gz` — app archive for release automation/manual inspection.
- `sha256.txt` — checksum manifest for release assets.

## Updater Status

The updater integration and release checks are present, but automatic production updates require a real Tauri signing private key, a signed `.app.tar.gz.sig`, an HTTPS update manifest and a tested upgrade path from an older installed build.

This release does not publish a production updater signature.

## Known Limitations

- macOS Apple Silicon artifact only.
- Release is ad-hoc signed locally, not Developer ID notarized.
- Auto-update production channel is not enabled until signing and manifest infrastructure are finalized.
- Security tools still depend on local permissions, network availability and target authorization.

## Checksums

See `sha256.txt` attached to the release.
