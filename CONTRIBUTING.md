# Contributing to BLACKHORN

Issues and pull requests are welcome.

## Requirements

- Node.js 20.19 or newer.
- Go 1.26.4 or a newer compatible patch release.
- The stable Rust toolchain and the Tauri v2 prerequisites for your platform.
- Security testing must use systems you own or are explicitly authorized to
  assess.

## Local setup

```bash
git clone --recurse-submodules https://github.com/DonatoReis/blackhorn.git
cd blackhorn
npm ci
npm run core:build
npm run tauri dev
```

## Required checks

```bash
npm run audit:repo
npm run security:secrets
npm run i18n:check
npm run format:check
npm run check
npm run test:module-outcomes
npm run test:ui
npm run ipc:bench
npm run build

cd orbit-core
go vet ./...
go test -race ./...
go build ./...
```

Run `cargo fmt --check`, `cargo check`, and `cargo clippy -- -D warnings` for
changes that affect Tauri or release packaging.

## Engineering expectations

- Preserve scope and authorization checks.
- Keep IPC wrappers centralized by feature.
- Use typed errors and avoid exposing internal errors or sensitive values.
- Bound network and concurrent work with context, timeouts, fan-out limits,
  response limits, and result limits.
- Distinguish candidates from confirmed evidence. Document confidence,
  validation state, source, limitations, and context-promotion behavior.
- Add deterministic tests. Do not use real public targets in automated tests.
- Update all five README translations when changing user-facing setup,
  security, contribution, or licensing instructions.

Never commit credentials, scan databases, target data, signing keys, build
artifacts, or personal information.

By contributing, you agree that your contribution is licensed under the MIT
License.
