# BLACKHORN v0.1.3

Date: 2026-06-04

## Summary

BLACKHORN 0.1.3 is a signed patch release focused on version consistency, updater verification in private GitHub Releases, DNS Analyzer polish and final app hardening.

## Install

Download `BLACKHORN_0.1.3_aarch64.dmg` from this GitHub Release, open it and drag BLACKHORN to Applications.

This build targets Apple Silicon macOS (`darwin-aarch64`). GitHub source archives are for developers and are not end-user installers.

## Changelog

- Synchronized displayed app version across package metadata, Tauri config, Cargo metadata, frontend footer and Core Health.
- Injected the BLACKHORN app version into the frontend at build time instead of hardcoding locale footer text.
- Injected the orbit-core version through the centralized Go build script so Core Health reports the shipped app version.
- Added authenticated GitHub Release manifest verification for private repositories while keeping the production updater HTTPS-only.
- Preserved the signed updater flow with `latest.json`, `BLACKHORN.app.tar.gz`, `.sig`, DMG and checksums.
- Refined DNS Analyzer visuals to reduce forced glow/shadow treatment and keep controls aligned with app appearance tokens.
- Kept DNS i18n coverage across pt-BR, en, es, ru and zh, including validation, alerts, notes, tables and errors.

## Bugs Fixed

- Fixed stale `blackhorn v0.1.0` footer text in the target input screen.
- Fixed stale `0.1.0` Core Health version caused by an unversioned sidecar build.
- Fixed release CI sidecar builds to use the same versioned core build path as local builds.
- Fixed updater release checks for private GitHub Releases by validating assets through the GitHub API when configured.
- Fixed macOS release builds by applying the Tauri command-pruning compatible Cargo panic override in the Tauri build wrapper.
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

- `BLACKHORN_0.1.3_aarch64.dmg` - macOS installer disk image.
- `BLACKHORN.app.tar.gz` - updater/app archive.
- `BLACKHORN.app.tar.gz.sig` - updater signature, present only for signed releases.
- `latest.json` - Tauri updater manifest generated from the signed artifact.
- `sha256.txt` - checksum manifest for release assets.

## Updater Status

Automatic production updates are signed with the configured Tauri updater key and use the GitHub Release `latest.json` manifest endpoint. If the repository is private, release CI can verify assets with GitHub authentication, but end-user auto-updates still require a publicly reachable HTTPS manifest and artifact URL.

## Known Risks

- macOS Apple Silicon artifact only.
- Developer ID notarization is wired in CI but depends on Apple signing/notary credentials outside this repository.
- GitHub-generated source archives are not installable app builds.
- Existing builds signed with a different updater public key cannot update to this release automatically; they need one manual install before future signed updates work.
- Private GitHub Release assets are not a public updater channel until the repository or a separate release bucket is made publicly reachable.
