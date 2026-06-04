# AUDITORIA — GUIAS PRÁTICOS
Gerada em: 2026-06-03T22:47:26.608Z
Atualizada em: 2026-06-04 15:56:00 -03
Escopo: BLACKHORN (app + orbit-core + configuração Tauri)

## Resumo
- Conforme: 309
- Parcial: 0
- N/A: 24

## Arquivo por arquivo
| Arquivo | Status | Evidência |
| --- | --- | --- |
| .github/workflows/ci.yml | Conforme | inclui audit:repo, formato, contratos UI, IPC bench, version/updater static, Go quality/bench, go test/govulncheck, checks frontend e build Tauri |
| .github/workflows/release.yml | Conforme | release assinado exige audit:repo, formato, contratos UI, IPC bench, Go quality/bench, secrets, upload R2 publico, strict updater check, artefatos instaláveis e sha256 via script versionado |
| .gitignore | Conforme | — |
| .gitmodules | Conforme | — |
| docs/BLACKHORN.svg | N/A | não aplicável ao guia de implementação |
| docs/auditoria-por-arquivo-2026-06-03.md | Conforme | artefato de auditoria com cobertura do repositório principal e evidências de validação |
| docs/patches-proximo-commit-tag-v0.1.2.md | Conforme | documento base para o commit final e descrição da tag v0.1.2 |
| docs/patches-proximo-commit-tag-v0.1.3.md | Conforme | documento base para o commit final e descrição da tag v0.1.3 |
| docs/patches-proximo-commit-tag-v0.1.4.md | Conforme | documento base para o commit final e descrição da tag v0.1.4 com canal R2 publico |
| docs/screenshots/home.png | N/A | não aplicável ao guia de implementação |
| docs/screenshots/target.png | N/A | não aplicável ao guia de implementação |
| eslint.config.js | Conforme | — |
| index.html | Conforme | — |
| orbit-core/cmd/orbit-core/default.pgo | Conforme | PGO ativo para o main; regenerado por npm run core:pgo e validado com go build |
| orbit-core/cmd/orbit-core/main_test.go | Conforme | — |
| orbit-core/cmd/orbit-core/main.go | Conforme | build validado com default.pgo ativo |
| orbit-core/go.mod | Conforme | Go 1.26.4, chi v5.3.0 e govulncheck local sem vulnerabilidades |
| orbit-core/go.sum | Conforme | — |
| orbit-core/internal/api/handlers_test.go | Conforme | — |
| orbit-core/internal/api/dns_handlers.go | Conforme | handlers pequenos expõem DNS Analyzer no core local sem endpoint remoto externo |
| orbit-core/internal/api/handlers.go | Conforme | — |
| orbit-core/internal/api/server.go | Conforme | adiciona rotas /api/v1/dns para resolvers, Scan UDP, benchmark e UDP x DoT |
| orbit-core/internal/api/smoke_test.go | Conforme | — |
| orbit-core/internal/api/sse.go | Conforme | — |
| orbit-core/internal/classifier/classifier_test.go | Conforme | — |
| orbit-core/internal/classifier/classifier.go | Conforme | — |
| orbit-core/internal/confidence/confidence_test.go | Conforme | — |
| orbit-core/internal/confidence/confidence.go | Conforme | — |
| orbit-core/internal/dns/client.go | Conforme | executa consultas DNS reais via UDP e DoT local, com timeout, erro TLS, erro de rede e parse separados |
| orbit-core/internal/dns/resolvers.go | Conforme | lista 20 resolvers públicos configurados com metadados UDP/DoT |
| orbit-core/internal/dns/scan.go | Conforme | implementa Scan UDP, benchmark e comparação UDP x DoT com resumo, ranking e divergências por maioria |
| orbit-core/internal/dns/types.go | Conforme | DTOs pequenos e nota metodológica evitando prova definitiva de censura |
| orbit-core/internal/dns/validate.go | Conforme | normaliza URL/domínio, remove path/query/porta, rejeita IP/domínios inválidos e retorna códigos validation.* traduzíveis no frontend |
| orbit-core/internal/dns/validate_test.go | Conforme | cobre normalização e rejeições de domínio/IP |
| orbit-core/internal/dns/wire.go | Conforme | encoder/parser DNS RFC 1035 mínimo para A/AAAA/CNAME sem dependência nova |
| orbit-core/internal/dns/wire_test.go | Conforme | cobre parsing de resposta A sintética com flags |
| orbit-core/internal/db/compare.go | Conforme | — |
| orbit-core/internal/db/db.go | Conforme | — |
| orbit-core/internal/db/evidence.go | Conforme | — |
| orbit-core/internal/db/extra.go | Conforme | — |
| orbit-core/internal/db/migrate.go | Conforme | — |
| orbit-core/internal/db/models.go | Conforme | — |
| orbit-core/internal/db/queries_test.go | Conforme | — |
| orbit-core/internal/db/queries.go | Conforme | — |
| orbit-core/internal/evidence/benchmark_test.go | Conforme | — |
| orbit-core/internal/evidence/store_test.go | Conforme | — |
| orbit-core/internal/evidence/store.go | Conforme | — |
| orbit-core/internal/executor/executor_test.go | Conforme | — |
| orbit-core/internal/executor/executor.go | Conforme | — |
| orbit-core/internal/executor/scope_test.go | Conforme | — |
| orbit-core/internal/metrics/metrics_test.go | Conforme | — |
| orbit-core/internal/metrics/metrics.go | Conforme | — |
| orbit-core/internal/modules/arjun.go | Conforme | — |
| orbit-core/internal/modules/cli_compat_test.go | Conforme | — |
| orbit-core/internal/modules/corsy.go | Conforme | — |
| orbit-core/internal/modules/dalfox.go | Conforme | — |
| orbit-core/internal/modules/dig_test.go | Conforme | — |
| orbit-core/internal/modules/dig.go | Conforme | — |
| orbit-core/internal/modules/dnsx_test.go | Conforme | — |
| orbit-core/internal/modules/dnsx.go | Conforme | — |
| orbit-core/internal/modules/gitleaks.go | Conforme | — |
| orbit-core/internal/modules/graphql.go | Conforme | — |
| orbit-core/internal/modules/httpx_validate.go | Conforme | — |
| orbit-core/internal/modules/httpx.go | Conforme | — |
| orbit-core/internal/modules/jwtaudit.go | Conforme | — |
| orbit-core/internal/modules/katana.go | Conforme | — |
| orbit-core/internal/modules/kxss.go | Conforme | — |
| orbit-core/internal/modules/module.go | Conforme | — |
| orbit-core/internal/modules/naabu_test.go | Conforme | — |
| orbit-core/internal/modules/naabu.go | Conforme | — |
| orbit-core/internal/modules/noise_round3_test.go | Conforme | — |
| orbit-core/internal/modules/nuclei.go | Conforme | — |
| orbit-core/internal/modules/openredirect.go | Conforme | — |
| orbit-core/internal/modules/openssl.go | Conforme | — |
| orbit-core/internal/modules/paramspider_test.go | Conforme | — |
| orbit-core/internal/modules/paramspider.go | Conforme | — |
| orbit-core/internal/modules/passive_modules_test.go | Conforme | — |
| orbit-core/internal/modules/recon_noise_test.go | Conforme | — |
| orbit-core/internal/modules/sensitive.go | Conforme | — |
| orbit-core/internal/modules/settings_test.go | Conforme | — |
| orbit-core/internal/modules/settings.go | Conforme | — |
| orbit-core/internal/modules/simplerecon_test.go | Conforme | — |
| orbit-core/internal/modules/simplerecon.go | Conforme | — |
| orbit-core/internal/modules/soft404_test.go | Conforme | — |
| orbit-core/internal/modules/soft404.go | Conforme | — |
| orbit-core/internal/modules/ssti.go | Conforme | — |
| orbit-core/internal/modules/subfinder.go | Conforme | — |
| orbit-core/internal/modules/takeover.go | Conforme | — |
| orbit-core/internal/modules/testssl_test.go | Conforme | — |
| orbit-core/internal/modules/testssl.go | Conforme | — |
| orbit-core/internal/modules/trufflehog.go | Conforme | — |
| orbit-core/internal/modules/unfurl.go | Conforme | — |
| orbit-core/internal/modules/uro.go | Conforme | — |
| orbit-core/internal/modules/verbtamper.go | Conforme | — |
| orbit-core/internal/modules/waybackurls_test.go | Conforme | — |
| orbit-core/internal/modules/waybackurls.go | Conforme | — |
| orbit-core/internal/modules/whatweb.go | Conforme | — |
| orbit-core/internal/modules/whois_test.go | Conforme | — |
| orbit-core/internal/modules/whois.go | Conforme | — |
| orbit-core/internal/modules/wpscan.go | Conforme | — |
| orbit-core/internal/planner/benchmark_test.go | Conforme | — |
| orbit-core/internal/planner/cache_test.go | Conforme | — |
| orbit-core/internal/planner/cache.go | Conforme | — |
| orbit-core/internal/planner/planner_test.go | Conforme | — |
| orbit-core/internal/planner/planner.go | Conforme | — |
| orbit-core/internal/planner/policy_test.go | Conforme | — |
| orbit-core/internal/planner/policy.go | Conforme | — |
| orbit-core/internal/privacy/privacy_test.go | Conforme | — |
| orbit-core/internal/privacy/privacy.go | Conforme | — |
| orbit-core/internal/process/runner_test.go | Conforme | — |
| orbit-core/internal/process/runner.go | Conforme | — |
| orbit-core/internal/pyenv/python_test.go | Conforme | — |
| orbit-core/internal/pyenv/python.go | Conforme | — |
| orbit-core/internal/quality/quality_test.go | Conforme | — |
| orbit-core/internal/reports/generate_test.go | Conforme | — |
| orbit-core/internal/reports/generate.go | Conforme | — |
| orbit-core/internal/reports/pdf.go | Conforme | — |
| orbit-core/internal/reports/sarif.go | Conforme | — |
| orbit-core/internal/risk/scorer_test.go | Conforme | — |
| orbit-core/internal/risk/scorer.go | Conforme | — |
| orbit-core/internal/tools/manager_test.go | Conforme | — |
| orbit-core/internal/tools/manager.go | Conforme | errors.AsType usado para checagem type-safe em Go 1.26+ |
| orbit-core/internal/updater/updater_test.go | Conforme | — |
| orbit-core/internal/updater/updater.go | Conforme | — |
| orbit-core/src-tauri/icons/128x128.png | N/A | não aplicável ao guia de implementação |
| orbit-core/src-tauri/icons/128x128@2x.png | N/A | não aplicável ao guia de implementação |
| orbit-core/src-tauri/icons/32x32.png | N/A | não aplicável ao guia de implementação |
| orbit-core/src-tauri/icons/icon.icns | N/A | não aplicável ao guia de implementação |
| orbit-core/src-tauri/icons/icon.ico | N/A | não aplicável ao guia de implementação |
| package-lock.json | Conforme | — |
| package.json | Conforme | scripts de check, build, PGO, auditoria de guias local/CI, release, upload R2 e checksums versionados |
| README.es.md | Conforme | — |
| README.md | Conforme | documenta PGO, gates de qualidade, release assinado, manifest remoto obrigatório, updater HTTPS em R2 publico, checksums e GitHub Releases |
| README.pt-BR.md | Conforme | — |
| README.ru.md | Conforme | — |
| README.zh.md | Conforme | — |
| release-notes/BLACKHORN-0.1.0.md | N/A | não aplicável ao guia de implementação |
| release-notes/BLACKHORN-0.1.1.md | N/A | não aplicável ao guia de implementação |
| release-notes/BLACKHORN-0.1.2.md | N/A | nota de release assinada; não aplicável ao guia de implementação |
| release-notes/BLACKHORN-0.1.3.md | N/A | nota de release assinada; não aplicável ao guia de implementação |
| release-notes/BLACKHORN-0.1.4.md | N/A | nota de release assinada; não aplicável ao guia de implementação |
| release-notes/latest.json | Conforme | — |
| release-notes/update-manifest.example.json | Conforme | — |
| results/tetraquimicametal.com.br.txt | Conforme | — |
| scripts/audit-guides.mjs | Conforme | gate automatizado valida cobertura arquivo por arquivo, invariantes dos guias práticos, i18n do DNS, quick target compacto embaixo sem card retangular nativo, tray menu estável, canal R2 publico, manifest remoto obrigatório e presença dos checks críticos no CI/release, com modo repo-only para CI |
| scripts/check-format.mjs | Conforme | — |
| scripts/core-build.mjs | Conforme | build Go centralizado injeta a versão do app no orbit-core via ldflags |
| scripts/core-pgo.mjs | Conforme | regenera default.pgo e remove binário temporário de benchmark |
| scripts/e2e-main-flow.mjs | Conforme | — |
| scripts/ipc-payload-bench.mjs | Conforme | — |
| scripts/release-checksums.mjs | Conforme | gera sha256.txt determinístico para artefatos de release |
| scripts/release-notes.mjs | Conforme | — |
| scripts/release-version-check.mjs | Conforme | — |
| scripts/r2-upload.mjs | Conforme | uploader S3 SigV4 publica artifacts assinados no Cloudflare R2 sem dependencia externa de AWS CLI |
| scripts/smoke-tauri.mjs | Conforme | valida updater, capabilities e invariantes do tray/menu compacto |
| scripts/tauri-build.mjs | Conforme | — |
| scripts/ui-contracts.mjs | Conforme | contratos cobrem launcher quick target acima do Dock sem sombra nativa retangular, DAG responsivo, glass shell e telas críticas |
| scripts/update-manifest.mjs | Conforme | — |
| scripts/updater-release-check.mjs | Conforme | modo strict exige chave, artefatos assinados, URLs HTTPS e manifest remoto alcançável que bate com latest.json |
| src-tauri/build.rs | Conforme | — |
| src-tauri/capabilities/default.json | Conforme | — |
| src-tauri/capabilities/quick-target.json | Conforme | — |
| src-tauri/Cargo.lock | Conforme | cargo update aplicado para versões compatíveis; build release Tauri validado |
| src-tauri/Cargo.toml | Conforme | profile.release otimizado; dependências diretas mantidas na última versão compatível com Tauri atual |
| src-tauri/Info.plist | Conforme | sobrescreve CFBundleDisplayName para Blackhorn sem alterar productName/release artifacts |
| src-tauri/gen/schemas/acl-manifests.json | Conforme | — |
| src-tauri/gen/schemas/capabilities.json | Conforme | — |
| src-tauri/gen/schemas/desktop-schema 2.json | Conforme | — |
| src-tauri/gen/schemas/desktop-schema.json | Conforme | — |
| src-tauri/gen/schemas/macOS-schema.json | Conforme | — |
| src-tauri/icons/128x128.png | N/A | não aplicável ao guia de implementação |
| src-tauri/icons/128x128@2x.png | N/A | não aplicável ao guia de implementação |
| src-tauri/icons/32x32.png | N/A | não aplicável ao guia de implementação |
| src-tauri/icons/icon.icns | N/A | não aplicável ao guia de implementação |
| src-tauri/icons/icon.ico | N/A | não aplicável ao guia de implementação |
| src-tauri/src/commands/assets.rs | Conforme | — |
| src-tauri/src/commands/dns.rs | Conforme | comandos Tauri pequenos fazem ponte IPC para endpoints DNS do orbit-core |
| src-tauri/src/commands/findings.rs | Conforme | — |
| src-tauri/src/commands/health.rs | Conforme | — |
| src-tauri/src/commands/mod.rs | Conforme | registra módulo de comandos DNS |
| src-tauri/src/commands/network.rs | Conforme | — |
| src-tauri/src/commands/projects.rs | Conforme | — |
| src-tauri/src/commands/reports.rs | Conforme | — |
| src-tauri/src/commands/scan.rs | Conforme | — |
| src-tauri/src/commands/tools.rs | Conforme | — |
| src-tauri/src/commands/window.rs | Conforme | quick target 640x124, transparente, posicionado acima do Dock, sem shadow/vibrancy de janela retangular e criado invisível até a posição final para evitar flash central |
| src-tauri/src/core.rs | Conforme | — |
| src-tauri/src/error.rs | Conforme | — |
| src-tauri/src/http_client.rs | Conforme | — |
| src-tauri/src/lib.rs | Conforme | registra comandos DNS e mantém tray filtrando Left+Up para evitar toggle duplo/flash |
| src-tauri/src/main.rs | Conforme | — |
| src-tauri/src/proxy.rs | Conforme | — |
| src-tauri/src/url_encoding.rs | Conforme | — |
| src-tauri/tauri.conf.json | Conforme | removeUnusedCommands/CSP/updater HTTPS configurados; ambiente real de assinatura/manifest remoto segue fora do repositório |
| src/App.tsx | Conforme | — |
| src/app/AppRoutes.tsx | Conforme | adiciona rota lazy para DNS Analyzer sem alterar shell global |
| src/app/appRuntime.ts | Conforme | — |
| src/app/AppSidebar.tsx | Conforme | adiciona item DNS no menu lateral com o mesmo contrato visual dos ícones existentes |
| src/app/appTypes.ts | Conforme | — |
| src/app/navigation.ts | Conforme | inclui screen interna dns |
| src/app/QuickTargetApp.tsx | Conforme | — |
| src/app/useAppSettingsState.ts | Conforme | — |
| src/app/useCoreHealth.ts | Conforme | — |
| src/app/useGlobalShortcuts.ts | Conforme | — |
| src/app/useNoticeState.ts | Conforme | — |
| src/app/useQuickTargetPlanListener.ts | Conforme | — |
| src/app/useRecentScansState.ts | Conforme | — |
| src/assets/brand/deadbolt_dark.png | N/A | não aplicável ao guia de implementação |
| src/assets/brand/deadbolt_white_ui.png | N/A | não aplicável ao guia de implementação |
| src/assets/brand/deadbolt_white.png | N/A | não aplicável ao guia de implementação |
| src/components/orbit/AppearanceColorGrid.tsx | Conforme | — |
| src/components/orbit/AppearanceThemeExchange.tsx | Conforme | — |
| src/components/orbit/AppErrorBoundary.tsx | Conforme | — |
| src/components/orbit/ArcGauge.tsx | Conforme | — |
| src/components/orbit/AssetRadar.tsx | Conforme | — |
| src/components/orbit/CommandPalette.tsx | Conforme | adiciona comando DNS mantendo navegação interna |
| src/components/orbit/CoreBooting.tsx | Conforme | — |
| src/components/orbit/DataMatrixFeed.tsx | Conforme | — |
| src/components/orbit/DiagnosticsSettingsSection.tsx | Conforme | — |
| src/components/orbit/DotCircle.tsx | Conforme | — |
| src/components/orbit/EmptyFindingsState.tsx | Conforme | — |
| src/components/orbit/EvidencePanel.tsx | Conforme | — |
| src/components/orbit/FindingDetailPanel.tsx | Conforme | — |
| src/components/orbit/FindingMiniGauge.tsx | Conforme | — |
| src/components/orbit/FontSettingsSection.tsx | Conforme | — |
| src/components/orbit/GlassSettingsSection.tsx | Conforme | — |
| src/components/orbit/HexIcon.tsx | Conforme | — |
| src/components/orbit/IntegrationsSettingsSection.tsx | Conforme | — |
| src/components/orbit/ModuleConfigPanel.tsx | Conforme | — |
| src/components/orbit/ModuleDetailPanel.tsx | Conforme | — |
| src/components/orbit/observabilityModel.ts | Conforme | — |
| src/components/orbit/ObservabilityPanel.tsx | Conforme | — |
| src/components/orbit/ObservabilityPrimitives.tsx | Conforme | — |
| src/components/orbit/OnboardingOverlay.tsx | Conforme | — |
| src/components/orbit/OrbitalMap.tsx | Conforme | — |
| src/components/orbit/ReconInventoryPanel.tsx | Conforme | — |
| src/components/orbit/RiskCoverageNotice.tsx | Conforme | — |
| src/components/orbit/ScanDAGWireframe.tsx | Conforme | — |
| src/components/orbit/ScanPercentDial.tsx | Conforme | — |
| src/components/orbit/ScanPlanStageFlow.tsx | Conforme | — |
| src/components/orbit/ScanTimeline.tsx | Conforme | — |
| src/components/orbit/SettingsControls.tsx | Conforme | — |
| src/components/orbit/SettingsDiagnostics.tsx | Conforme | — |
| src/components/orbit/SettingsPanel.tsx | Conforme | — |
| src/components/orbit/ShortcutsSettingsSection.tsx | Conforme | — |
| src/components/orbit/Waveform.tsx | Conforme | — |
| src/components/orbit/WorkflowSettingsSection.tsx | Conforme | — |
| src/features/dns/DnsPage.tsx | Conforme | tela DNS Analyzer dedicada com header, card principal, estados e resultado no shell existente |
| src/features/dns/components/DnsEmptyState.tsx | Conforme | estado vazio/loading com mensagem metodológica sem deslocar layout |
| src/features/dns/components/DnsErrorState.tsx | Conforme | estado de erro técnico compreensível |
| src/features/dns/components/DnsLatencyBar.tsx | Conforme | barras CSS leves para desempenho sem biblioteca pesada |
| src/features/dns/components/DnsQueryCard.tsx | Conforme | tabs, input, chips rápidos, repetições e botão Executar com loading/disabled |
| src/features/dns/components/DnsQuickChips.tsx | Conforme | chips rápidos de domínios sem IP enquanto reverse lookup não existe |
| src/features/dns/components/DnsResultsTable.tsx | Conforme | tabelas responsivas para Scan UDP, Desempenho e UDP x DoT com linguagem de divergência/anomalia |
| src/features/dns/components/DnsSummary.tsx | Conforme | resumo estatístico antes da tabela |
| src/features/dns/components/DnsTabs.tsx | Conforme | tabs internas acessíveis com ativo, hover/foco global e disabled |
| src/features/dns/dnsClient.ts | Conforme | camada client única usa wrapper central orbit sem invoke direto |
| src/features/dns/hooks/useDnsScan.ts | Conforme | hook local controla validação, loading, erro, sucesso e evita submits simultâneos |
| src/features/dns/types.ts | Conforme | tipos TypeScript explícitos para resolvers, resultados, resumo, benchmark e comparação |
| src/features/dns/utils.ts | Conforme | normaliza domínio/URL, rejeita IP, formata métricas e normaliza DTOs |
| src/features/tools/toolUi.tsx | Conforme | — |
| src/hooks/useDocumentVisible.ts | Conforme | — |
| src/hooks/useNetworkTelemetry.ts | Conforme | — |
| src/hooks/useScan.ts | Conforme | — |
| src/hooks/useTools.ts | Conforme | — |
| src/hooks/useVisualEffectsEnabled.ts | Conforme | — |
| src/i18n/index.ts | Conforme | — |
| src/i18n/locales/en/common.json | Conforme | — |
| src/i18n/locales/en/dns.json | Conforme | namespace DNS Analyzer com textos, validações, alertas e notas metodológicas traduzíveis |
| src/i18n/locales/en/findings.json | Conforme | — |
| src/i18n/locales/en/report.json | Conforme | — |
| src/i18n/locales/en/scan.json | Conforme | — |
| src/i18n/locales/en/settings.json | Conforme | — |
| src/i18n/locales/es/common.json | Conforme | — |
| src/i18n/locales/es/dns.json | Conforme | namespace DNS Analyzer com textos, validações, alertas e notas metodológicas traduzíveis |
| src/i18n/locales/es/findings.json | Conforme | — |
| src/i18n/locales/es/report.json | Conforme | — |
| src/i18n/locales/es/scan.json | Conforme | — |
| src/i18n/locales/es/settings.json | Conforme | — |
| src/i18n/locales/pt-BR/common.json | Conforme | — |
| src/i18n/locales/pt-BR/dns.json | Conforme | namespace DNS Analyzer com textos, validações, alertas e notas metodológicas traduzíveis |
| src/i18n/locales/pt-BR/findings.json | Conforme | — |
| src/i18n/locales/pt-BR/report.json | Conforme | — |
| src/i18n/locales/pt-BR/scan.json | Conforme | — |
| src/i18n/locales/pt-BR/settings.json | Conforme | — |
| src/i18n/locales/ru/common.json | Conforme | — |
| src/i18n/locales/ru/dns.json | Conforme | namespace DNS Analyzer com textos, validações, alertas e notas metodológicas traduzíveis |
| src/i18n/locales/ru/findings.json | Conforme | — |
| src/i18n/locales/ru/report.json | Conforme | — |
| src/i18n/locales/ru/scan.json | Conforme | — |
| src/i18n/locales/ru/settings.json | Conforme | — |
| src/i18n/locales/zh/common.json | Conforme | — |
| src/i18n/locales/zh/dns.json | Conforme | namespace DNS Analyzer com textos, validações, alertas e notas metodológicas traduzíveis |
| src/i18n/locales/zh/findings.json | Conforme | — |
| src/i18n/locales/zh/report.json | Conforme | — |
| src/i18n/locales/zh/scan.json | Conforme | — |
| src/i18n/locales/zh/settings.json | Conforme | — |
| src/index.css | Conforme | placeholder/scrollbar específicos do quick target mantêm cápsula limpa sem ruído visual |
| src/lib/logger.ts | Conforme | — |
| src/lib/shortcuts.ts | Conforme | — |
| src/lib/tauri-event-normalizers.ts | Conforme | — |
| src/lib/tauri-normalizer-utils.ts | Conforme | — |
| src/lib/tauri-normalizers.ts | Conforme | — |
| src/lib/tauri-types.ts | Conforme | — |
| src/lib/tauri.ts | Conforme | centraliza wrappers invoke do DNS Analyzer junto com os demais comandos Tauri |
| src/main.tsx | Conforme | — |
| src/screens/Findings.tsx | Conforme | — |
| src/screens/findingsModel.ts | Conforme | — |
| src/screens/RecentScans.tsx | Conforme | — |
| src/screens/Report.tsx | Conforme | — |
| src/screens/ScanPlan.tsx | Conforme | — |
| src/screens/scanPlanModel.ts | Conforme | — |
| src/screens/ScanProgress.tsx | Conforme | — |
| src/screens/scanProgressModel.ts | Conforme | — |
| src/screens/TargetInput.tsx | Conforme | quickMode renderiza launcher single-surface em cápsula glass, sem sombra externa recortada, com input dominante, perfis mais compactos para evitar corte visual e cores baseadas em tokens dark/light |
| src/screens/Tools.tsx | Conforme | — |
| src/store/recentScans.ts | Conforme | — |
| src/store/scan.ts | Conforme | — |
| src/store/settings.ts | Conforme | — |
| src/store/settingsAppearance.ts | Conforme | — |
| src/store/settingsMerge.ts | Conforme | — |
| src/store/settingsSanitizers.ts | Conforme | — |
| src/store/settingsThemePresets.ts | Conforme | — |
| src/store/settingsYaml.ts | Conforme | — |
| src/vite-env.d.ts | Conforme | — |
| tests/fixtures/main-flow.scan.json | Conforme | — |
| tsconfig.json | Conforme | — |
| tsconfig.node.json | Conforme | — |
| tsconfig.node.tsbuildinfo | Conforme | — |
| vite.config.ts | Conforme | — |
| tools/corsy | N/A | submódulo git; não aplicável ao escopo do código em auditoria interna |
| tools/simplerecon | N/A | submódulo git; não aplicável ao escopo do código em auditoria interna |
| tools/waybackurls | N/A | submódulo git; não aplicável ao escopo do código em auditoria interna |

- Arquivos em N/A foram excluídos por não serem artefatos do contrato de implementação coberto pelos guias.
- Não há arquivos classificados como Parcial nesta atualização.

## Validações executadas em 2026-06-04

- Cobertura da auditoria: 327 entradas esperadas, 327 entradas auditadas, nenhum arquivo faltando.
- Gate dos guias: `npm run audit:guides` e `npm run audit:repo`.
- Frontend/Tauri React: `npm run check`, `npm run format:check`, `npm run test:ui`, `npm run build`.
- IPC/performance: `npm run ipc:bench`; caminhos padrão abaixo do orçamento, stress máximo mantido como advisory.
- Release/updater estático: `npm run release:version-check`, `npm run release:updater-check`.
- Bundle Tauri: `npm run app:build` com PATH da toolchain Rust estável; gerou `BLACKHORN.app` e `BLACKHORN_0.1.1_aarch64.dmg`.
- Smoke Tauri: `npm run test:smoke`.
- Go core: `go test ./...`, `go test -race ./...`, `go vet ./...`, `npm run core:quality`, `npm run core:bench`, `npm run core:pgo`.
- Segurança Go: `go run golang.org/x/vuln/cmd/govulncheck@latest ./...`; nenhuma vulnerabilidade encontrada.
- Rust/Tauri: `cargo check` e `cargo clippy -- -D warnings`.
- Dependências: `npm outdated --long`, `npm audit --omit=dev`, `go list -m -u all`, `cargo update --dry-run --verbose`.

## Limitação externa

- O código e a configuração do updater estão conformes em modo estático, e o modo strict agora exige manifest HTTPS remoto publicado e consistente com `release-notes/latest.json`. A validação de upgrade real ainda exige ambiente de release fora do repositório: `TAURI_SIGNING_PRIVATE_KEY`, artefatos assinados, manifest HTTPS publicado e teste de atualização de uma versão antiga para `0.1.1`.
- `window-vibrancy 0.7.1` existe, mas não foi adotado porque conflita com a versão transitiva usada pelo Tauri atual; `0.6.x` é a versão compatível validada por build release.
