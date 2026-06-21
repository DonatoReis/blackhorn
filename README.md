<div align="center">

<br/>

<img src="docs/BLACKHORN.svg" alt="BLACKHORN" width="520"/>

<br/><br/>

**English** · [Português (BR)](README.pt-BR.md) · [Español](README.es.md) · [Русский](README.ru.md) · [中文](README.zh.md)

<br/>

</div>

---

## Overview

BLACKHORN is a **desktop security orchestrator** that chains industry-standard offensive tools into a single coherent pipeline — from passive recon to deep vulnerability scanning — with zero manual glue code.

You pick a target, a scan profile, and BLACKHORN does the rest: it builds an execution plan, runs each tool in the right order, correlates findings, scores risk, and generates a professional pentest report. All locally, with full control over rate limits and scope.

> **Authorized use only.** BLACKHORN requires explicit acknowledgment of authorization before executing any active scan. Offensive scanning against targets you don't own or have written permission to test is illegal in most jurisdictions.

---

## Screenshots

<div align="center">
<table>
<tr>
<td align="center"><b>Target Input & Scan Profiles</b></td>
<td align="center"><b>Execution Plan — Module DAG</b></td>
</tr>
<tr>
<td align="center"><img src="docs/screenshots/home.png" width="420" alt="Target Input"/></td>
<td align="center"><img src="docs/screenshots/target.png" width="420" alt="Scan Plan"/></td>
</tr>
</table>
</div>

---

## Features

### Scan Profiles

| Profile | Intensity | Description |
|---------|-----------|-------------|
| `passive` | ◼ Passive | DNS, WHOIS, certificates, Wayback — no active requests |
| `stealth` | ◼ Passive | Same as passive, lower footprint |
| `fast` | ◼◼ Safe Active | Quick HTTP probing + port scan |
| `safe_active` | ◼◼ Safe Active | Full recon without intrusive probes |
| `standard` | ◼◼◼ Standard | Complete pipeline: recon → crawl → vuln scan |
| `deep` | ◼◼◼◼ Aggressive | All modules, maximum depth |
| `aggressive` | ◼◼◼◼ Aggressive | Deep + no rate-limit caps — requires approval |

### Module Pipeline

BLACKHORN orchestrates **29+ external security tools** and **122 built-in Go modules** across 5 stages. Each module declares what it consumes and produces; the planner builds a dependency DAG automatically.

```
Stage 0 — Passive Recon
  subfinder · simplerecon · whois · dig · openssl · trufflehog · gitleaks

Stage 1 — Active Probing
  dnsx · naabu · httpx · waybackurls · paramspider · takeover

Stage 2 — Fingerprinting & Enrichment
  whatweb · uro · unfurl · testssl · corsy · arjun · sensitive · graphql

Stage 3 — Crawling + URL Validation
  katana → httpx-validate (anti-soft-404 filter)

Stage 4 — Vulnerability Scanning
  nuclei · kxss · dalfox · wpscan · ssti · openredirect · verbtamper · jwtaudit
```

Built-in modules use the public [`blackhorn-modules`](https://github.com/DonatoReis/blackhorn-modules) package (`v0.1.0`). They run in-process without a separate executable, appear in the **Native Modules** section, and participate in the same draggable DAG, dependency policy, gates, and context flow as external tools.

### Anti-Soft-404 Engine

BLACKHORN ships a three-layer false-positive reduction system for historical URLs:

1. **Stage 1 filter** — `httpx` discards endpoints with soft-404 titles or near-empty bodies before they enter the context
2. **Stage 3 filter** — `katana` discards non-200 responses and soft-404 bodies from inline crawl results
3. **`httpx-validate` module** — a dedicated second httpx pass that validates all historical/crawled URLs before attack modules run

### Reporting

Export in 7 formats directly from the UI:

| Format | Use case |
|--------|----------|
| **HTML** | Full interactive report with embedded styles |
| **PDF** | Executive-ready printable version |
| **JSON** | Machine-readable findings for integrations |
| **CSV** | Spreadsheet import for tracking |
| **Markdown** | Git-friendly, diff-able reports |
| **SARIF** | GitHub Code Scanning / IDE integration |
| **Evidence ZIP** | Raw request/response evidence bundle |

Both **Technical** and **Executive** report types are supported.

### Other Highlights

- **Auto-updater** — signed update manifests (ed25519), in-app download and install
- **Confidence scoring** — each finding gets a machine-confidence score before display
- **Decision log** — every skip/discard decision emitted by the pipeline is recorded and viewable live
- **Observability layer** — per-module metrics, asset counts, finding rates
- **Risk scoring** — aggregated CVSS-style risk score (0–10) per scan
- **Scope policy** — define allowed domains and blocked CIDRs; all modules respect it
- **Rate limiting** — global and per-profile rate caps prevent accidental DoS
- **Wildcard DNS detection** — permutation modules become conservative when `*.domain` resolves to anything
- **Command palette** — keyboard-first navigation (`⌘K` by default)
- **Focus mode** — fullscreen scan view with minimal chrome
- **Custom keyboard shortcuts** — fully rebindable via settings

---

## Architecture

```
┌─────────────────────────────────────────────────────────┐
│                   BLACKHORN Desktop App                  │
│                                                         │
│  ┌──────────────┐    IPC/SSE     ┌──────────────────┐  │
│  │  React 19 UI │◄──────────────►│   Tauri v2 Shell │  │
│  │  (TypeScript)│                │     (Rust)       │  │
│  └──────────────┘                └────────┬─────────┘  │
│                                           │ spawn       │
└───────────────────────────────────────────┼─────────────┘
                                            │
                          ┌─────────────────▼──────────────┐
                          │         orbit-core (Go)         │
                          │                                 │
                          │  HTTP API (chi router)          │
                          │  ┌─────────────────────────┐   │
                          │  │        Planner           │   │
                          │  │  Builds module DAG from  │   │
                          │  │  target type + profile   │   │
                          │  └───────────┬─────────────┘   │
                          │              │                  │
                          │  ┌───────────▼─────────────┐   │
                          │  │        Executor          │   │
                          │  │  Runs stages in order,   │   │
                          │  │  feeds context between   │   │
                          │  │  modules via ContextKey  │   │
                          │  └───────────┬─────────────┘   │
                          │              │                  │
                          │  ┌───────────▼─────────────┐   │
                          │  │  Modules (29+ wrappers)  │   │
                          │  │  subfinder, httpx,       │   │
                          │  │  nuclei, katana ...      │   │
                          │  └───────────┬─────────────┘   │
                          │              │                  │
                          │  ┌───────────▼─────────────┐   │
                          │  │  Risk · Confidence ·     │   │
                          │  │  Reports · Evidence ·    │   │
                          │  │  SQLite DB              │   │
                          │  └─────────────────────────┘   │
                          └─────────────────────────────────┘
```

### Tech Stack

| Layer | Technology |
|-------|-----------|
| Desktop shell | Tauri v2 (Rust) |
| Frontend | React 19, TypeScript, Vite 8, Zustand |
| Backend core | Go 1.26 |
| HTTP router | chi v5 |
| Database | SQLite (via `mattn/go-sqlite3`) |
| IPC | Tauri commands + Server-Sent Events |
| Updates | Tauri Updater v2 + ed25519 signatures |
| Build | Cargo + Go toolchain + Vite |

---

## Requirements

### Runtime

| Tool | Required by |
|------|------------|
| [subfinder](https://github.com/projectdiscovery/subfinder) | Subdomain discovery |
| [dnsx](https://github.com/projectdiscovery/dnsx) | DNS resolution & probing |
| [httpx](https://github.com/projectdiscovery/httpx) | Web probing & validation |
| [naabu](https://github.com/projectdiscovery/naabu) | Port scanning |
| [nuclei](https://github.com/projectdiscovery/nuclei) | Vulnerability detection |
| [katana](https://github.com/projectdiscovery/katana) | Web crawling |
| [waybackurls](https://github.com/tomnomnom/waybackurls) | Historical URL discovery |
| [dalfox](https://github.com/hahwul/dalfox) | XSS scanning |
| [kxss](https://github.com/tomnomnom/hacks/tree/master/kxss) | Reflected XSS detection |
| [wpscan](https://github.com/wpscanteam/wpscan) | WordPress audit |
| [testssl.sh](https://github.com/drwetter/testssl.sh) | TLS audit |
| [whatweb](https://github.com/urbanadventurer/WhatWeb) | Web fingerprinting |
| [trufflehog](https://github.com/trufflesecurity/trufflehog) | Secret detection |
| [gitleaks](https://github.com/gitleaks/gitleaks) | Git secret scanning |
| [corsy](https://github.com/s0md3v/Corsy) | CORS misconfiguration |
| [arjun](https://github.com/s0md3v/Arjun) | HTTP parameter discovery |
| [uro](https://github.com/s0md3v/uro) | URL deduplication |
| [unfurl](https://github.com/tomnomnom/unfurl) | URL parsing |
| [simplerecon](https://github.com/storenth/simplerecon) | Recon framework |
| [paramspider](https://github.com/devanshbatham/ParamSpider) | Parameter discovery |

BLACKHORN's **Tools** screen shows which tools are installed and lets you install missing ones with one click.

### Build Dependencies

- [Go 1.26.4+](https://golang.org/dl/)
- [Node.js 20.19+](https://nodejs.org)
- [Rust + Cargo](https://rustup.rs/) (stable)
- [Tauri CLI v2](https://tauri.app/start/prerequisites/) (`npm install -g @tauri-apps/cli`)

---

## Installation

### Download (Recommended)

Pre-built installers are available on the [Releases](https://github.com/DonatoReis/blackhorn/releases) page.

The latest published installer is **BLACKHORN v0.1.7**. The current `main` branch contains newer open-source and native-module integration work that will ship in the next app release.

| Platform | File |
|----------|------|
| macOS (Apple Silicon) | `BLACKHORN_0.x.x_aarch64.dmg` |

Current public releases publish Apple Silicon macOS artifacts only (`darwin-aarch64`): the DMG installer, `BLACKHORN.app.tar.gz`, `BLACKHORN.app.tar.gz.sig`, `latest.json` and `sha256.txt`. Intel macOS and Linux packages are not published by the release workflow yet; build them from source if you need those targets.

### Build from Source

```bash
# 1. Clone the repository
git clone https://github.com/DonatoReis/blackhorn.git
cd blackhorn

# 2. Install Node.js dependencies
npm install

# 3. Build the Go core binary
npm run core:build          # macOS Apple Silicon
npm run core:build:linux    # Linux x86_64

# 4. Build and package the desktop app locally
npm run app:build

# The installer will be at: src-tauri/target/release/bundle/
```

Signed updater artifacts are produced only by release builds:

```bash
TAURI_SIGNING_PRIVATE_KEY="..." \
BLACKHORN_UPDATE_ENDPOINT="https://pub-622c8eb747c74a08abb82c46f2b7ea61.r2.dev/latest.json?target={{target}}&arch={{arch}}&current_version={{current_version}}" \
npm run app:build:signed
```

### Development Mode

```bash
# Build core + start Tauri dev with hot-reload
npm run dev:full

# Or separately:
npm run core:build          # build Go binary once
npm run tauri dev            # start Tauri dev server
```

---

## Updates

BLACKHORN ships a signed auto-updater. When a new version is available, the Diagnostics screen can check the manifest and **Install Update** downloads the verified package, applies it and restarts BLACKHORN.

Updates are signed with **ed25519** keys. The public key is embedded at build time; the binary refuses to apply any update that fails signature verification.

### Update Server

The production update endpoint is the public Cloudflare R2 `latest.json` object:

```
https://pub-622c8eb747c74a08abb82c46f2b7ea61.r2.dev/latest.json?target={{target}}&arch={{arch}}&current_version={{current_version}}
```

The manifest follows the Tauri Updater v2 format:

```
Response (JSON):
{
  "version": "0.1.7",
  "notes": "Release notes...",
  "pub_date": "2026-06-15T00:00:00Z",
  "platforms": {
    "darwin-aarch64": {
      "url": "https://pub-622c8eb747c74a08abb82c46f2b7ea61.r2.dev/BLACKHORN.app.tar.gz",
      "signature": "<base64-minisign-signature>"
    }
  }
}
```

### Generating a Signed Release

```bash
# 1. Generate release notes
npm run release:notes

# 2. Build signed updater artifacts
TAURI_SIGNING_PRIVATE_KEY="..." \
BLACKHORN_UPDATE_ENDPOINT="https://pub-622c8eb747c74a08abb82c46f2b7ea61.r2.dev/latest.json?target={{target}}&arch={{arch}}&current_version={{current_version}}" \
npm run app:build:signed

# 3. Generate the public update manifest
BLACKHORN_UPDATE_ARTIFACT_URL="https://pub-622c8eb747c74a08abb82c46f2b7ea61.r2.dev/BLACKHORN.app.tar.gz" \
npm run release:update-manifest

# 4. Generate release checksums after collecting artifacts
npm run release:checksums -- release-artifacts

# 5. Upload release artifacts to Cloudflare R2
npm run release:r2-upload -- release-artifacts

# 6. Verify release updater readiness
TAURI_SIGNING_PRIVATE_KEY="..." \
BLACKHORN_UPDATE_ENDPOINT="https://pub-622c8eb747c74a08abb82c46f2b7ea61.r2.dev/latest.json?target={{target}}&arch={{arch}}&current_version={{current_version}}" \
BLACKHORN_UPDATE_ARTIFACT_URL="https://pub-622c8eb747c74a08abb82c46f2b7ea61.r2.dev/BLACKHORN.app.tar.gz" \
BLACKHORN_UPDATE_MANIFEST_URL="https://pub-622c8eb747c74a08abb82c46f2b7ea61.r2.dev/latest.json" \
npm run release:updater-check:strict

# 7. Tag and push
git tag -a v0.1.7 -m "v0.1.7"
git push origin v0.1.7
```

For local upgrade tests only, set `BLACKHORN_ALLOW_INSECURE_UPDATE=1` and point `BLACKHORN_UPDATE_ENDPOINT` / `BLACKHORN_UPDATE_ARTIFACT_URL` to a local server. Release builds must keep the default HTTPS-only behavior.

Run `npm run release:updater-check` in development to validate the static updater configuration, capabilities and manifest example without requiring private signing material. The strict check is the release gate: it requires the signing key, signed `.app.tar.gz` artifacts, HTTPS release URLs and a reachable HTTPS manifest that matches the generated `release-notes/latest.json`.

Publish installable builds through GitHub Releases and mirror the updater channel to Cloudflare R2, not through the source tree. The current release workflow attaches the Apple Silicon macOS DMG, the updater `.app.tar.gz`, its `.sig`, `latest.json` and a `sha256.txt` checksum manifest. GitHub automatically provides source archives for developers.

Builds signed with an older updater public key cannot automatically install `v0.1.4`; install the `v0.1.4` DMG once to bootstrap future signed updates.

The source repository is public. End-user auto-updates remain decoupled from GitHub visibility because they use the public R2 HTTPS manifest and updater artifact. GitHub Releases remain the source of installable release assets and audit history.

Developer ID notarization is enabled in the release workflow when these GitHub Secrets are present: `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `KEYCHAIN_PASSWORD`, `APPLE_ID`, `APPLE_PASSWORD` and `APPLE_TEAM_ID`. Without them, macOS artifacts remain signed for Tauri updater verification but are not Apple Developer ID notarized.

---

## Quality Gates

```bash
npm run core:quality  # planner recall + p95/p99 latency + allocations/memory
npm run ipc:bench     # JSON IPC payload budget; raw IPC only if this proves a bottleneck
npm run core:bench    # Go microbenchmarks for planner/evidence hot paths
npm run core:pgo      # refresh orbit-core/cmd/orbit-core/default.pgo
BLACKHORN_GUIDES_DIR=/path/to/Guias_praticos npm run audit:guides
npm run audit:repo    # CI-safe guide invariant audit, without local guide files
npm run format:check  # whitespace/newline contract for source docs and configs
npm run test:ui       # static UI contracts for responsive/empty/error/loading states
npm run release:version-check
npm run release:updater-check
npm run check         # TypeScript strict + ESLint
```

The default IPC benchmark currently keeps normal `get_scan_snapshot` and paged `get_findings` payloads under budget. Stress-size pages are intentionally treated as an advisory so the app keeps pagination as the primary control and only moves to raw bytes if real traces show repeated large-payload pressure.

---

## Project Structure

```
blackhorn/
├── src/                          # React frontend
│   ├── screens/                  # Main app screens
│   │   ├── TargetInput.tsx       # Target + profile selection
│   │   ├── ScanPlan.tsx          # Module DAG visualization
│   │   ├── ScanProgress.tsx      # Live scan monitoring
│   │   ├── Findings.tsx          # Finding triage & review
│   │   ├── Report.tsx            # Security assessment report
│   │   ├── Tools.tsx             # Tool installation manager
│   │   └── RecentScans.tsx       # Scan history
│   ├── components/orbit/         # Shared UI components
│   ├── store/                    # Zustand state (scan, settings)
│   ├── hooks/                    # useScan, ...
│   ├── lib/
│   │   ├── tauri.ts              # Typed Tauri IPC bridge
│   │   └── shortcuts.ts          # Keyboard shortcut engine
│   └── App.tsx                   # Root with routing
│
├── orbit-core/                   # Go security engine
│   ├── cmd/orbit-core/           # CLI entrypoint
│   └── internal/
│       ├── modules/              # 29+ tool wrappers
│       │   ├── module.go         # Module interface + registry
│       │   ├── soft404.go        # Anti-soft-404 helpers
│       │   ├── httpx.go          # Web probing module
│       │   ├── httpx_validate.go # Post-crawl URL validation
│       │   ├── katana.go         # Web crawler
│       │   ├── nuclei.go         # Vuln scanner
│       │   └── ...               # All other modules
│       ├── planner/              # DAG planner
│       ├── executor/             # Stage executor + rate limiting
│       ├── api/                  # HTTP API handlers (chi)
│       ├── db/                   # SQLite persistence
│       ├── risk/                 # Risk scoring engine
│       ├── confidence/           # Finding confidence scoring
│       ├── metrics/              # Per-module observability
│       ├── reports/              # HTML/PDF/SARIF generation
│       ├── evidence/             # Request/response capture
│       ├── classifier/           # Finding dedup & classification
│       ├── updater/              # ed25519 update verification
│       └── tools/                # Tool detection utilities
│
├── src-tauri/                    # Tauri shell (Rust)
│   ├── src/                      # Tauri commands + IPC
│   └── tauri.conf.json           # App configuration
│
├── scripts/                      # Dev + release scripts
│   ├── e2e-main-flow.mjs         # End-to-end tests
│   ├── ui-contracts.mjs          # UI contract tests
│   ├── smoke-tauri.mjs           # Smoke tests
│   ├── release-notes.mjs         # Release note generator
│   ├── r2-upload.mjs             # Cloudflare R2 release artifact uploader
│   └── update-manifest.mjs       # Signed manifest generator
│
└── release-notes/                # Changelogs by version
    ├── BLACKHORN-0.1.0.md
    ├── BLACKHORN-0.1.2.md
    ├── BLACKHORN-0.1.3.md
    ├── BLACKHORN-0.1.4.md
    └── latest.json
```

---

## Development

### Running Tests

```bash
# Go unit tests (36+ tests)
npm run core:test

# TypeScript type checking
npm run typecheck

# UI contract tests
npm run test:ui

# End-to-end flow tests
npm run test:e2e

# Smoke tests (requires built binary)
npm run test:smoke
```

### Adding a New Module

1. Create `orbit-core/internal/modules/mymodule.go`:

```go
package modules

type MyModule struct{}

func (m *MyModule) ID() string           { return "web.mymodule" }
func (m *MyModule) Name() string         { return "mymodule" }
func (m *MyModule) BinaryName() string   { return "mymodule" }
func (m *MyModule) Intensity() Intensity { return IntensityStandard }

func (m *MyModule) Preconditions() []ContextKey { return []ContextKey{KeyWebEndpoints} }
func (m *MyModule) Produces() []ContextKey      { return []ContextKey{KeyFindings} }

func (m *MyModule) BuildCommand(ctx *ScanContext) (*Command, error) { ... }
func (m *MyModule) ParseLine(line string) (*Output, error)          { ... }
func (m *MyModule) OnComplete(ctx *ScanContext, outputs []Output) []Output { return nil }
```

2. Register in `allModules()` in `module.go`
3. Add to relevant `relevantModuleIDs` switch cases in `module.go`
4. Assign a stage in `stageAssignment` in `planner/planner.go`
5. Add a category label in `stageCategory` in `planner/planner.go`

### Context Key Flow

Modules communicate through typed context keys. The executor feeds each module's output into the shared `ScanContext`, making it available to downstream modules via `Preconditions()`.

```
KeySubdomains  →  httpx         →  KeyWebEndpoints
KeyWebEndpoints →  katana        →  KeyURLs
KeyURLs         →  httpx_validate →  KeyWebEndpoints (validated)
KeyWebEndpoints →  nuclei        →  KeyFindings
```

---

## Changelog

### Unreleased — current `main`

- Published the project under the MIT License with contribution, security and conduct policies
- Published [`blackhorn-modules`](https://github.com/DonatoReis/blackhorn-modules) as a separate public Go module
- Integrated 122 built-in modules into the planner, dependency policy, Tools registry and draggable Scan Plan
- Added generated-wrapper and repository secret-scan gates to CI

### v0.1.7 — 2026-06-11

- Synchronized displayed version across package metadata, Tauri, Cargo, frontend and orbit-core
- Kept signed updater distribution through public Cloudflare R2
- Refined DNS Analyzer visuals and preserved i18n across all five languages
- Hardened release builds and versioned sidecar compilation

See [release-notes/BLACKHORN-0.1.7.md](release-notes/BLACKHORN-0.1.7.md) for full details.

### v0.1.4 — 2026-06-04

**Public R2 updater distribution patch.**

- Production updater endpoint now uses public Cloudflare R2 `latest.json`
- Release workflow uploads signed updater assets, DMG and checksums to the R2 bucket
- GitHub repository can stay private while end users receive updater artifacts over public HTTPS
- Release docs, checks and audit gates now validate the R2 channel

See [release-notes/BLACKHORN-0.1.4.md](release-notes/BLACKHORN-0.1.4.md) for full details.

### v0.1.3 — 2026-06-04

**Version sync and private release verification patch.**

- Displayed app version now follows package/Tauri/Cargo metadata in the footer and Core Health
- orbit-core builds receive the app version through centralized Go ldflags
- GitHub Release updater checks can verify private release assets with `GITHUB_TOKEN`
- Signed release artifacts and updater manifest are regenerated for `v0.1.3`

See [release-notes/BLACKHORN-0.1.3.md](release-notes/BLACKHORN-0.1.3.md) for full details.

### v0.1.2 — 2026-06-04

**Signed DNS/i18n release.**

- DNS Analyzer with Scan UDP, Performance and UDP x DoT modes
- DNS i18n across pt-BR, en, es, ru and zh
- Backend DNS validation and alerts moved to stable translation codes
- Signed Tauri updater artifacts published through GitHub Releases
- Tray/quick target, app title, appearance and DNS visual refinements
- Release gates for signed manifest, checksums, UI contracts and guide audit

See [release-notes/BLACKHORN-0.1.2.md](release-notes/BLACKHORN-0.1.2.md) for full details.

### v0.1.0 — 2026-06-01

**Initial release.**

- Full scan pipeline: passive recon → active probing → fingerprinting → crawling → vuln scanning
- 29 security modules integrated
- Anti-soft-404 three-layer false-positive reduction
- HTML, PDF, JSON, CSV, Markdown, SARIF, Evidence ZIP export
- Technical and Executive report types
- Risk scoring, confidence scoring, decision log, observability metrics
- Auto-updater with ed25519 signature verification
- Tool installation manager
- Command palette, Focus mode, custom shortcuts
- Scan Plan with draggable DAG visualization
- Recent scans history with snapshot restore

See [release-notes/BLACKHORN-0.1.0.md](release-notes/BLACKHORN-0.1.0.md) for full details.

---

## Security

BLACKHORN is a security tool — its own security matters.

- **Scope enforcement**: all modules check `ScopePolicy` before sending requests; out-of-scope targets are blocked at the executor level
- **Update signing**: every update artifact is verified against an embedded ed25519 public key; tampered or unsigned updates are rejected
- **No telemetry**: BLACKHORN does not send any scan data, findings, or usage metrics to external servers
- **Local-first**: all data is stored in a local SQLite database; nothing leaves your machine unless you explicitly export

To report a vulnerability, open a [GitHub Security Advisory](https://github.com/DonatoReis/blackhorn/security/advisories/new) — do not open a public issue.

---

## Contributing

Pull requests are welcome. For significant changes, open an issue first to discuss the approach.

### Guidelines

- Keep modules self-contained: one Go file per tool wrapper
- Every new module needs at least one test in `_test.go`
- Run `npm run typecheck` and `npm run core:test` before submitting
- Follow the existing code style — no external formatters required
- Commit messages: imperative mood, present tense (`Add katana timeout option`)

### Local Setup

```bash
git clone https://github.com/DonatoReis/blackhorn.git
cd blackhorn
npm install
npm run core:build
npm run tauri dev
```

---

## License

BLACKHORN is open-source software licensed under the [MIT License](LICENSE).

Third-party tools and libraries remain subject to their respective licenses. See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md) before contributing.

---

<div align="center">

Built for authorized security professionals.

**[Releases](https://github.com/DonatoReis/blackhorn/releases) · [Issues](https://github.com/DonatoReis/blackhorn/issues) · [Security](https://github.com/DonatoReis/blackhorn/security)**

</div>
