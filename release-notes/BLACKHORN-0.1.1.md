# BLACKHORN v0.1.1

Date: 2026-06-03

## Summary

BLACKHORN 0.1.1 is a patch release focused on production release hygiene, dependency freshness and backend hardening.

## Install

Download `BLACKHORN_0.1.1_aarch64.dmg` from this GitHub Release, open it and drag BLACKHORN to Applications.

This build targets Apple Silicon macOS (`darwin-aarch64`). GitHub source archives are for developers and are not end-user installers.

## Changelog

- Updated app/package metadata for the next immutable SemVer release tag.
- Updated frontend, Rust and Go dependencies to current compatible releases.
- Hardened the Go sidecar HTTP server with production timeouts, request IDs, security headers and bounded middleware.
- Added release version checks so `package.json`, `tauri.conf.json`, `Cargo.toml` and `vX.Y.Z` tags cannot drift.
- Added a tag-based GitHub Release path with installable macOS artifacts, checksums and updater artifacts when signing secrets are configured.

## Bugs Fixed

- Prevented silent version drift across npm, Tauri and Cargo release metadata.
- Improved backend request traceability and response hardening for local API calls.
- Tightened CI/release checks around vulnerable Go dependencies and frontend production builds.

## Verification

- npm run release:version-check
- npm run build
- npm run core:test
- cd orbit-core && go test -race ./...
- cargo check --manifest-path src-tauri/Cargo.toml
- npm audit --omit=dev
- TAURI_SIGNING_PRIVATE_KEY="..." BLACKHORN_UPDATE_ENDPOINT="https://updates.blackhorn.app/{{target}}/{{arch}}/{{current_version}}" npm run app:build:signed

## Release Assets

- `BLACKHORN_0.1.1_aarch64.dmg` - macOS installer disk image.
- `BLACKHORN.app.tar.gz` - updater/app archive.
- `BLACKHORN.app.tar.gz.sig` - updater signature, present only for signed releases.
- `latest.json` - Tauri updater manifest generated from the signed artifact.
- `sha256.txt` - checksum manifest for release assets.

## Updater Status

Automatic production updates require:

- `TAURI_SIGNING_PRIVATE_KEY` and optional `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` configured as GitHub secrets.
- A public HTTPS update manifest endpoint.
- A public HTTPS artifact URL matching `BLACKHORN_UPDATE_ARTIFACT_URL`.
- A real upgrade test from an older installed version to this version.

## Known Risks

- macOS Apple Silicon artifact only.
- Developer ID notarization depends on Apple signing credentials outside this repository.
- GitHub-generated source archives are not installable app builds.
- Auto-update remains disabled in practice until signed artifacts and hosted manifests are published and tested.
