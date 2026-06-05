# BLACKHORN - Patches e Correcoes dos Ciclos A-AX

Atualizado em: 2026-06-05 10:44:53 -03

Fonte primaria: `docs/audits/blackhorn-improvements-log.md` e `docs/audits/blackhorn-audit.md`.

Este documento consolida os patches e correcoes implementados nos ciclos A ate AX. Ele foi escrito para servir como base de commit, descricao de tag/release e rastreabilidade tecnica. O ciclo `AUDIT-00` aparece como baseline porque foi a etapa obrigatoria de inventario antes do primeiro patch.

## Resumo executivo

- Segurança: erros 5xx opacos, remocao de paths locais em health/evidence/export, CSP reforcada, sanitizacao centralizada de logs/SSE/UI/evidence, scanner de secrets repo-only e validacao forte de inputs nos boundaries Tauri e Go.
- Arquitetura: IPC DNS separado por feature, normalizadores TS mais defensivos, lifecycle de scan/retry cancelavel, wrappers paginados e politicas de release compartilhadas.
- Performance: polling pausado quando a janela esta oculta, renderizacao fatiada no inventario recon, fan-out DNS limitado, clients HTTP reutilizaveis, payloads paginados e truncamento de strings transitórias.
- Qualidade/DX: gates em `scripts/audit-guides.mjs`, testes Go/Rust/TS ampliados, CI/release com checks de secrets, formatos, auditoria, UI contracts, IPC bench, govulncheck e build.
- i18n: hardcodes removidos progressivamente de timeline, boot, target input, diagnostics, detalhe de achado e status de ferramentas, com chaves nos cinco idiomas.
- Release: artefatos permitidos por allowlist, checksums/upload R2 alinhados ao contrato do updater e READMEs corrigidos para anunciar apenas artefatos realmente publicados.

## Baseline

### AUDIT-00 - Inventario tecnico

- Criado `docs/audits/AUDIT-00-INVENTARIO-BLACKHORN.md`.
- Mapeados stack real, scripts, frontend, Tauri/Rust, Go/orbit-core, IPC, capabilities, CSP, testes, CI, logs e riscos iniciais.
- Definida a ordem de ciclos pequenos e rastreaveis antes de alterar codigo.

## Patches por ciclo

### Ciclo A - Segurança e erros HTTP

- `orbit-core/internal/api/server.go`: respostas 5xx passaram a retornar mensagem generica, mantendo detalhes sanitizados apenas em log.
- `orbit-core/internal/api/handlers.go`: removido `data_dir` do payload de `/health`.
- `orbit-core/internal/api/smoke_test.go`: adicionados testes para erro opaco 5xx, preservacao de erro 4xx e ausencia de `data_dir`.
- Criados `docs/audits/blackhorn-audit.md` e `docs/audits/blackhorn-improvements-log.md`.

### Ciclo B - IPC por feature no DNS

- `src/features/dns/dnsClient.ts`: DNS Analyzer passou a ter wrappers IPC proprios.
- `src/lib/tauri.ts`: removidos comandos DNS do objeto global `orbit`.
- `scripts/audit-guides.mjs` e `scripts/ui-contracts.mjs`: gates passaram a validar wrappers IPC por feature e bloquear `invoke()` espalhado em telas/hooks.

### Ciclo C - Telemetria sem polling oculto

- `src/hooks/useNetworkTelemetry.ts`: timer de telemetria cancela quando `document.hidden` e retoma por `visibilitychange`.
- `scripts/audit-guides.mjs`: gate contra regressao de polling oculto.

### Ciclo D - Lifecycle cancelavel de scan/retry

- `orbit-core/internal/api/server.go`: criados helpers `beginScanExecution` e `endScanExecution`.
- `orbit-core/internal/api/handlers.go`: start/retry passam pelo lifecycle central; pause rejeita execucao do tipo retry.
- `orbit-core/internal/api/handlers_test.go`: testes de duplicidade, cancelamento, liberacao de registro e rejeicao de pause em retry.

### Ciclo E - Rastreabilidade de retry

- `orbit-core/internal/executor/executor.go`: retry grava eventos persistentes no audit log.
- `orbit-core/internal/modules/module.go`: `Registry.Register` adicionado para extensao/testes.
- `orbit-core/internal/executor/executor_test.go`: teste de retry com modulo passivo e audit log persistente.

### Ciclo F - Health sem path local no contrato Tauri/TS

- `src-tauri/src/commands/health.rs`, `src/lib/tauri-types.ts`, `src/lib/tauri-normalizers.ts`: removido `data_dir` do contrato de health.
- `scripts/audit-guides.mjs`: gate bloqueia `data_dir` em endpoint, DTO, tipo e normalizer.

### Ciclo G - CSP reforcada

- `src-tauri/tauri.conf.json`: adicionadas diretivas `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'none'` e `form-action 'none'` em `csp` e `devCsp`.
- `scripts/audit-guides.mjs`: gate exige as diretivas negativas.

### Ciclo H - Abertura de reports sem PATH hijack no macOS

- `src-tauri/src/commands/reports.rs`: comandos de abrir/revelar relatorio usam `/usr/bin/open` no macOS.
- `scripts/audit-guides.mjs`: gate bloqueia `Command::new("open")` nesse caminho.

### Ciclo I - Validacao de ferramentas no core

- `orbit-core/internal/tools/manager.go`: normalizacao de IDs de ferramentas com trim, rejeicao de vazios/desconhecidos, deduplicacao e limite pelo registry.
- `orbit-core/internal/api/handlers.go`: download/update/repair validam IDs antes de goroutine e retornam 503 se o manager estiver indisponivel.
- Testes em `orbit-core/internal/tools/manager_test.go` e `orbit-core/internal/api/handlers_test.go`.

### Ciclo J - Timeouts de modulos

- `orbit-core/internal/api/handlers.go`: timeouts passam por `normalizeModuleTimeout`, com modulo registrado e valor `0..7200`.
- `orbit-core/internal/api/handlers_test.go`: testes de rejeicao/aceitacao.
- `scripts/audit-guides.mjs`: gate para timeouts por modulo.

### Ciclo K - Privacidade na tela Tools

- `src/screens/Tools.tsx`: paths locais em diagnosticos sao redigidos para `~` antes da renderizacao.
- `scripts/audit-guides.mjs`: gate de redaction.

### Ciclo L - Links externos de Tools

- `src/screens/Tools.tsx`: links de documentacao passam por allowlist HTTPS e abrem com `noopener,noreferrer`.
- `scripts/audit-guides.mjs`: gate bloqueia abertura crua de `tool.docs_url`.

### Ciclo M - Cleanup de animacao/export no Data Matrix

- `src/components/orbit/DataMatrixFeed.tsx`: animation frames sao rastreados/cancelados; object URLs do export JSON sao revogadas em `finally`.
- `scripts/audit-guides.mjs`: gate de cleanup.

### Ciclo N - Export GitHub/Jira no boundary Tauri

- `src-tauri/src/commands/findings.rs`: URLs GitHub/Jira exigem HTTPS, rejeitam credenciais/query/fragment e normalizam project key Jira.
- `scripts/audit-guides.mjs`: gate de validacao de URLs/project key.

### Ciclo O - IDs de scan no Tauri

- `src-tauri/src/commands/scan.rs`: comandos validam `scan_id`; `retry_module` tambem valida `module_id`.
- `scripts/audit-guides.mjs`: gate de validacao em comandos de scan.

### Ciclo P - IDs de findings no Tauri

- `src-tauri/src/commands/findings.rs`: comandos validam `scan_id` e `finding_id`.
- `scripts/audit-guides.mjs`: gate de validacao de IDs em findings.

### Ciclo Q - IDs de assets/tools no Tauri

- `src-tauri/src/commands/assets.rs`: assets validam `scan_id`.
- `src-tauri/src/commands/tools.rs`: tools validam lotes de `tool_ids`, `tool_id`, `module_id` e chaves de timeout.
- `scripts/audit-guides.mjs`: gate de validacao.

### Ciclo R - Projetos

- `src-tauri/src/commands/projects.rs`: validacao de `project_id`, `name`, `client` e `description`, com opcionais vazios omitidos.
- `orbit-core/internal/api/handlers.go`: normalizacao equivalente no core.
- Testes e gates em `orbit-core/internal/api/handlers_test.go` e `scripts/audit-guides.mjs`.

### Ciclo S - Mutations de achados

- `src-tauri/src/commands/findings.rs`: status, motivo, notas e tags sao validados antes do proxy.
- `orbit-core/internal/api/handlers.go`: enum, limites e normalizacao antes da persistencia.
- Testes/gates cobrem Tauri e core.

### Ciclo T - Settings de modulos

- `src-tauri/src/commands/tools.rs`: `set_module_settings` limita opcoes, segredos e `clear_secrets`.
- `orbit-core/internal/api/handlers.go`: schema/bounds no core, segredos redigidos e rejeicao de inteiros fracionarios.
- Testes/gates de settings.

### Ciclo U - Relatorios

- `src-tauri/src/commands/reports.rs`: `generate_report`, `export_evidence_zip` e `get_report_history` normalizam IDs, formato, tipo, branding e cor.
- `orbit-core/internal/api/handlers.go`: validacao equivalente em `handleGenerateReport` e `handleGetReportHistory`.
- Testes/gates cobrem contratos de reports.

### Ciclo V - Route IDs no core

- `orbit-core/internal/api/handlers.go`: rotas de scans, assets, findings, audit log, retry e evidence exports validam IDs antes de DB/exec/export.
- `orbit-core/internal/api/handlers_test.go`: testes HTTP para IDs invalidos.
- `scripts/audit-guides.mjs`: gate de route IDs.

### Ciclo W - Export GitHub/Jira no core

- `orbit-core/internal/api/handlers.go`: core normaliza URL base HTTPS e project key antes de gerar deep-links.
- Testes/gate cobrem URLs inseguras, credenciais, query/fragment e normalizacao.

### Ciclo X - Updater local

- `orbit-core/internal/api/handlers.go`: rotas `/updates/{target}/{arch}/{current_version}` e `/updates/download/{file}` validam tokens, filename e extensoes permitidas.
- Testes/gate cobrem manifesto, parametros invalidos e download permitido.

### Ciclo Y - Politica de artefatos de release

- `scripts/release-artifact-policy.mjs`: politica compartilhada de nomes e content-types permitidos.
- `scripts/release-checksums.mjs` e `scripts/r2-upload.mjs`: rejeicao de artefatos fora da allowlist.
- `scripts/audit-guides.mjs`: gate para politica, workflow e content-type.

### Ciclo Z - READMEs alinhados aos artefatos reais

- `README.md`, `README.pt-BR.md`, `README.es.md`, `README.ru.md`, `README.zh.md`: downloads anunciam apenas o DMG Apple Silicon publicado; Intel/Linux ficam como build from source.
- `scripts/audit-guides.mjs`: gate bloqueia anuncios de artefatos nao publicados.

### Ciclo AA - Lockfile Rust atualizado

- `src-tauri/Cargo.lock`: atualizacao compativel de `serde_with`, `serde_with_macros` e resolucao `windows-sys`.
- Validado com `cargo update --dry-run --verbose`, `cargo check` e `cargo clippy -- -D warnings`.

### Ciclo AB - Scanner de secrets

- `scripts/secret-scan.mjs` e `package.json`: criado `npm run security:secrets` repo-only via `git ls-files -z`, com snippets redigidos.
- `.github/workflows/ci.yml` e `.github/workflows/release.yml`: CI/release passam a executar o scanner.
- Fixtures de teste ajustadas para nao manter literais parecidos com secrets.

### Ciclo AC - Sanitizacao de erros no frontend

- `src/lib/logger.ts` e `src/lib/tauri.ts`: `formatTauriError` reutiliza sanitizador do logger.
- `src/components/orbit/AppErrorBoundary.tsx`: fallback visual renderiza erro sanitizado.
- `scripts/audit-guides.mjs`: gate de sanitizacao user-facing.

### Ciclo AD - Sanitizacao central no core

- `orbit-core/internal/privacy/privacy.go`: pacote compartilhado de privacidade.
- `orbit-core/internal/process/runner.go`: previews de processo delegam ao sanitizador.
- `orbit-core/internal/db/queries.go`: `AuditLog` sanitiza `details` recursivamente antes de persistir.
- Testes de privacidade/audit log e gate.

### Ciclo AE - SSE sanitizado

- `orbit-core/internal/api/sse.go`: payloads SSE passam por `privacy.SanitizeEventValue` antes do `json.Marshal`.
- `orbit-core/internal/api/sse_test.go`: teste garante entrega sem token, bearer, query secret ou credencial em URL.
- `scripts/audit-guides.mjs`: gate de SSE sanitizado.

### Ciclo AF - Normalizadores frontend defensivos

- `src/lib/tauri-event-normalizers.ts`: eventos de scan/output/retry/fail/metricas sanitizam previews, motivos e erros.
- `src/lib/tauri-normalizers.ts`: snapshots de jobs/timeline sanitizam `skip_reason`, previews, comando, erro e `details`.
- `scripts/audit-guides.mjs`: gate para normalizadores.

### Ciclo AG - Preview de evidencia redigido

- `orbit-core/internal/evidence/store.go`: preview de evidencia e sanitizado antes de persistir no banco/UI, preservando arquivo bruto e hash original.
- `orbit-core/internal/evidence/store_test.go`: teste de preview redigido, raw preservado e SHA-256 do conteudo original.
- `scripts/audit-guides.mjs`: gate de evidence preview.

### Ciclo AH - Manifest ZIP de evidencia sem path local

- `orbit-core/internal/evidence/store.go`: `manifest.json` usa DTO seguro com `archive_path`, hash, tamanho, preview sanitizado e timestamp, sem `file_path`.
- `orbit-core/internal/evidence/store_test.go`: teste garante ausencia de path local e preview cru.
- `scripts/audit-guides.mjs`: gate de manifest seguro.

### Ciclo AI - API de evidencia sem `file_path`

- `orbit-core/internal/api/handlers.go`: `handleGetEvidence` retorna DTO sem `file_path` e sanitiza `preview`.
- `orbit-core/internal/api/handlers_test.go`: teste HTTP para ausencia de path local/segredos.
- `src/lib/tauri-normalizers.ts`: defesa em profundidade sanitizando `Evidence.preview`.

### Ciclo AJ - Recon Inventory performatico e i18n

- `src/components/orbit/ReconInventoryPanel.tsx`: render inicial de ate 80 assets, com carregar mais sob demanda.
- `src/i18n/locales/*/common.json`: namespace `recon` nos cinco idiomas.
- `scripts/audit-guides.mjs`: gate contra renderizacao massiva e hardcodes.

### Ciclo AK - Fan-out DNS limitado

- `orbit-core/internal/dns/scan.go`: fan-out consolidado em `runResolverFanout`, com limite explicito de 8 consultas concorrentes e cancelamento por contexto.
- `orbit-core/internal/dns/scan_test.go`: testes sem rede para limite e cancelamento.
- `scripts/audit-guides.mjs`: gate de concorrencia DNS.

### Ciclo AL - Contexto nos modulos HTTP

- `orbit-core/internal/modules/module.go` e `orbit-core/internal/executor/executor.go`: `ScanContext` carrega `context.Context`.
- Modulos `sensitive`, `soft404`, `katana`, `openredirect`, `ssti`, `takeover`, `graphql` e `verbtamper` usam `http.NewRequestWithContext`.
- Testes cobrem contexto cancelado sem atingir servidor local.

### Ciclo AM - HTTP client reutilizavel em modulos

- `orbit-core/internal/modules/http_client.go`: helper com `http.Transport` compartilhado, timeouts e limites de conexoes idle.
- Modulos HTTP puros passam a usar `newModuleNoRedirectHTTPClient(...)`.
- Testes/gate cobrem reuso de transport, timeouts e no-redirect.

### Ciclo AN - Paginacao de jobs/audit

- `orbit-core/internal/db/extra.go` e `orbit-core/internal/api/handlers.go`: queries/handlers paginados com `limit` e `offset` bounded.
- `src-tauri/src/commands/scan.rs` e `src/lib/tauri.ts`: wrappers aceitam `limit/offset`.
- Testes/gate cobrem paginação DB/API/IPC.

### Ciclo AO - `commandPreview` limitado

- `orbit-core/internal/process/runner.go`: `commandPreview` sanitizado e truncado por `maxCommandPreviewBytes`.
- `orbit-core/internal/process/runner_test.go`: teste de limite.
- `scripts/audit-guides.mjs`: gate.

### Ciclo AP - Eventos transitórios limitados

- `orbit-core/internal/privacy/privacy.go`: `SanitizeEventValue` aplica `maxEventStringBytes`; `SanitizeAuditValue` preserva tamanho para audit persistente.
- `orbit-core/internal/privacy/privacy_test.go`: testes de limite em eventos e preservacao no audit.
- `scripts/audit-guides.mjs`: gate.

### Ciclo AQ - Timeline sem polling oculto

- `src/components/orbit/ScanTimeline.tsx`: timer cancela quando oculto e retoma `getScanAuditLog` ao voltar para foreground.
- `scripts/audit-guides.mjs`: gate contra polling periodico em background.

### Ciclo AR - Timeline com i18n

- `src/components/orbit/ScanTimeline.tsx`: estados loading/empty usam `useTranslation('scan')`.
- `src/i18n/locales/*/scan.json`: chaves `progress.timeline.*` nos cinco idiomas.
- `scripts/audit-guides.mjs`: gate de chaves e hardcodes.

### Ciclo AS - Boot com i18n

- `src/components/orbit/CoreBooting.tsx`: tela de boot usa `useTranslation('common')`; linhas viram `BOOT_LINE_KEYS`.
- `src/i18n/locales/*/common.json`: chaves `core.securityOrchestrator` e `core.boot.*`.
- `scripts/audit-guides.mjs`: gate contra hardcodes de boot.

### Ciclo AT - Target input com i18n

- `src/screens/TargetInput.tsx`: logo e badges de core usam `useTranslation('common')`.
- `src/i18n/locales/*/common.json`: chaves `core.onlineShort` e `core.offlineShort`.
- `scripts/audit-guides.mjs`: gate contra hardcodes no input principal e modo compacto.

### Ciclo AU - Core Health sem polling oculto

- `src/app/useCoreHealth.ts`: health check nao reagenda polling com documento oculto; faz check imediato ao voltar.
- `scripts/audit-guides.mjs`: gate de `visibilitychange`, cleanup de timer e ausencia de polling oculto.

### Ciclo AV - Diagnostics com i18n

- `src/components/orbit/SettingsDiagnostics.tsx`: labels e formatos do Core Health usam `settings.diagnostics.*`.
- `src/i18n/locales/*/settings.json`: chaves de diagnostico nos cinco idiomas.
- `scripts/audit-guides.mjs`: gate contra labels hardcoded.

### Ciclo AW - Detalhe de achado com i18n

- `src/components/orbit/FindingDetailPanel.tsx`: Markdown copiado e decisao de risco usam `findings` i18n.
- `src/i18n/locales/*/findings.json`: chaves `detail.asset`, `detail.evidenceCount`, `detail.riskDecision`, `detail.factor` e `errors.clipboardUnavailable`.
- `scripts/audit-guides.mjs`: gate contra hardcodes no detalhe/Markdown.

### Ciclo AX - Status de ferramentas via i18n

- `src/features/tools/toolUi.tsx`: `STATUS_CONFIG` remove labels hardcoded e mantem apenas `labelKey`.
- `scripts/audit-guides.mjs`: gate exige status via `labelKey`/i18n.

## Validacoes recorrentes usadas nos ciclos

- Frontend/TypeScript: `npm run check`, `npm run test:ui`, `npm run build`, `npm run format:check`, `npm run audit:guides`, `npm run audit:repo`, `npm run ipc:bench`.
- Rust/Tauri: `cargo check`, `cargo clippy -- -D warnings`, `cargo test`, `rustup run stable cargo test --manifest-path src-tauri/Cargo.toml`.
- Go/orbit-core: `go test ./...`, `go test -race ./internal/modules`, `go vet ./...`, `govulncheck` quando disponivel, testes direcionados por pacote.
- Release/security: `npm run security:secrets`, `npm run release:version-check`, `npm run release:updater-check`, `npm run release:updater-check:strict`, checks de allowlist de artefatos.

## Riscos restantes conhecidos

- Updater real ainda depende de canal publicado, artefatos assinados e teste de upgrade completo em ambiente de release.
- Apple Developer ID/notarizacao continua sendo o caminho correto para distribuir sem alerta/quarantine do macOS.
- O app ficou mais protegido contra payloads grandes e dados sensiveis, mas scans reais ainda precisam de benchmarks de latencia/recall para quantificar ganho de performance e precisao.
- Reestruturacoes grandes continuam adiadas por decisao tecnica; os ciclos aplicaram mudancas de baixo risco, com gates e testes, sem reescrever o projeto.
