# AUDIT-00-INVENTARIO-BLACKHORN

Data: 2026-06-04
Escopo: inventario inicial, sem implementacao funcional.
Guias normativos lidos integralmente:
- `/Users/creisbarreto/Downloads/Guias_praticos/dicas.md` (543 linhas)
- `/Users/creisbarreto/Downloads/Guias_praticos/guia-go-1.26-chi-v5.md` (379 linhas)
- `/Users/creisbarreto/Downloads/Guias_praticos/guia-tauri-v2-react-ts.md` (669 linhas)

## 1. Stack real detectada

| Area | Evidencia | Estado |
|---|---|---|
| Desktop | `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` | Tauri v2 |
| Frontend | `src/`, `vite.config.ts`, `package.json` | React 19 + TypeScript + Vite/Rolldown |
| React Compiler | `vite.config.ts`, `babel-plugin-react-compiler` | Ativo |
| Estado | `src/store/scan.ts`, `src/store/settings.ts` | Zustand + local state |
| i18n | `src/i18n/index.ts` | i18next lazy-load, namespaces `common`, `scan`, `findings`, `settings`, `report`, `dns` |
| Backend local | `orbit-core/` | Go 1.26.4 + chi v5.3.0 |
| Rust shell | `src-tauri/src/` | Commands Tauri finos fazendo proxy para o core |
| Banco | `orbit-core/internal/db` | SQLite via `github.com/mattn/go-sqlite3` |
| Release/updater | `scripts/*release*`, `.github/workflows/release.yml` | GitHub Release + Cloudflare R2 + Tauri updater |
| Package manager | `package-lock.json`, `npm` scripts | npm |

## 2. Mapa do projeto

| Caminho | Papel |
|---|---|
| `src/app` | Shell, rotas internas, sidebar, runtime e listeners globais |
| `src/screens` | Telas principais de scan, achados, relatorios, ferramentas e alvo |
| `src/features/dns` | DNS Analyzer por feature, com client, hook, tipos, utils e componentes |
| `src/components/orbit` | Componentes visuais compartilhados do produto |
| `src/lib/tauri.ts` | Wrapper central de IPC Tauri |
| `src/store` | Stores e sanitizadores de configuracao |
| `src/i18n/locales/*` | Traducoes em 5 idiomas |
| `src-tauri/src/commands` | Commands Tauri por area |
| `src-tauri/src/proxy.rs` | Proxy Rust -> orbit-core com limite de resposta e sanitizacao parcial |
| `src-tauri/capabilities` | Capabilities separadas para janela principal e quick target |
| `orbit-core/cmd/orbit-core` | Composition root do servidor Go sidecar |
| `orbit-core/internal/api` | Router chi e handlers HTTP |
| `orbit-core/internal/dns` | Dominio DNS Analyzer |
| `orbit-core/internal/executor` | Orquestracao de modulos de scan |
| `orbit-core/internal/process` | Runner de processos externos |
| `orbit-core/internal/tools` | Registro, diagnostico, download/update de ferramentas |
| `scripts` | Gates de release, build, auditoria, checksums, R2, benchmarks |
| `.github/workflows` | CI e release |
| `docs` | Auditorias, patches de release, screenshots e branding |

## 3. Scripts e comandos encontrados

Node/Tauri:
- `npm run check`
- `npm run typecheck`
- `npm run lint`
- `npm run build`
- `npm run audit:guides`
- `npm run audit:repo`
- `npm run format:check`
- `npm run test:ui`
- `npm run test:e2e`
- `npm run test:smoke`
- `npm run ipc:bench`
- `npm run app:build`
- `npm run app:build:signed`
- `npm run release:version-check`
- `npm run release:updater-check`
- `npm run release:updater-check:strict`
- `npm run release:notes`
- `npm run release:update-manifest`
- `npm run release:checksums`
- `npm run release:r2-upload`

Go:
- `npm run core:build`
- `npm run core:test`
- `npm run core:quality`
- `npm run core:bench`
- `npm run core:pgo`
- `go test ./...`
- `go test -race ./...`
- `go vet ./...`
- `govulncheck ./...`

Rust/Tauri:
- `cargo check`
- `cargo clippy -- -D warnings`
- `cargo fmt --check` (nao vi script npm dedicado, mas e comando real aplicavel em `src-tauri`)

Comando ja executado nesta etapa:
- `npm run release:version-check`: passou; `package.json`, `src-tauri/tauri.conf.json` e `src-tauri/Cargo.toml` estao em `0.1.4`.

## 4. Pontos de entrada

Frontend:
- `src/main.tsx`
- `src/App.tsx`
- `src/app/AppRoutes.tsx`
- `src/app/QuickTargetApp.tsx`

Tauri/Rust:
- `src-tauri/src/main.rs`
- `src-tauri/src/lib.rs`
- `src-tauri/src/commands/*.rs`

Go:
- `orbit-core/cmd/orbit-core/main.go`
- `orbit-core/internal/api/server.go`

HTTP local:
- Core escuta em `127.0.0.1:52834`.
- Router usa chi em `orbit-core/internal/api/server.go`.
- API principal fica sob `/api/v1`.
- SSE em `/events`.
- Health em `/health`.

## 5. Comandos Tauri mapeados

Categorias detectadas em `src-tauri/src/commands`:
- `scan`: analise, start, approve, pause/resume/cancel, snapshot, audit, retry, compare.
- `findings`: listagem, status, notas, tags, evidencia, export GitHub/Jira.
- `assets`: assets e relacoes.
- `projects`: projetos.
- `tools`: check/download/update/repair, schema/settings/timeouts.
- `reports`: geracao, historico, evidencia zip, abrir/revelar/download.
- `dns`: resolvers, scan UDP, benchmark, comparacao UDP x DoT.
- `health`: core health e crash log.
- `network`: telemetria local.
- `window`: janela principal e quick target.

## 6. Handlers HTTP mapeados

Principais grupos em `orbit-core/internal/api/server.go`:
- `/health`, `/crash-log`
- `/updates/{target}/{arch}/{current_version}`, `/updates/download/{file}`
- `/events`
- `/api/v1/projects`
- `/api/v1/scans`
- `/api/v1/findings`
- `/api/v1/modules/settings*`
- `/api/v1/modules/timeouts*`
- `/api/v1/tools*`
- `/api/v1/dns/*`

Conformidades iniciais:
- `http.Server` tem `ReadHeaderTimeout`, `ReadTimeout`, `WriteTimeout`, `IdleTimeout`, `MaxHeaderBytes`.
- Usa `middleware.ClientIPFromRemoteAddr`, nao `middleware.RealIP`.
- Usa `http.MaxBytesReader` para JSON.
- Tem headers de seguranca.
- Tem throttle/backlog no chi.
- CORS e restrito a `localhost:1420` e `127.0.0.1:1420`.

## 7. IPC e estado

Conformidades iniciais:
- `invoke()` esta centralizado em `src/lib/tauri.ts`.
- DNS usa `src/features/dns/dnsClient.ts` e nao chama `invoke()` diretamente.
- Rotas principais usam `React.lazy`.
- `src/store/scan.ts` limita achados, assets, outputs e decisoes em memoria.
- `useScan` e `useTools` fazem cleanup de listeners/timers.

Areas de atencao:
- `src/lib/tauri.ts` e um wrapper central grande; bom para controle de IPC, mas tende a virar gargalo de ownership por feature.
- Alguns DTOs grandes continuam trafegando JSON, embora ja existam limites/paginacao.
- Listas principais precisam continuar sendo avaliadas para volume real.

## 8. Armazenamento, permissoes e CSP

Tauri:
- `withGlobalTauri: false`.
- `removeUnusedCommands: true`.
- CSP de producao restringe scripts/styles a `self`; `connect-src` limita IPC e core local.
- Capabilities separadas:
  - `default`: eventos, window theme/background, store, updater, process restart.
  - `quick-target`: eventos e store read-only; sem updater/process.

Release:
- Updater com pubkey configurada.
- Endpoint HTTPS em R2 publico.
- `profile.release` Rust usa `codegen-units = 1`, `lto = true`, `opt-level = "s"`, `panic = "abort"`, `strip = true`.
- Script de build assinado exige `TAURI_SIGNING_PRIVATE_KEY` e endpoint HTTPS.

## 9. Arquivos grandes ou criticos

| Arquivo | Linhas aproximadas | Motivo de risco |
|---|---:|---|
| `orbit-core/internal/api/handlers.go` | 1361 | Muitos handlers e mapeamento de erro espalhado |
| `orbit-core/internal/executor/executor.go` | 1278 | Orquestracao central, concorrencia e estado de scan |
| `orbit-core/internal/tools/manager.go` | 1098 | Download/update/execucao de ferramentas externas |
| `src/screens/ScanProgress.tsx` | 817 | UI quente durante execucao de scan |
| `src/components/orbit/DataMatrixFeed.tsx` | 729 | Animacao/lista incremental; risco de CPU/memoria |
| `src/screens/TargetInput.tsx` | 688 | Tela principal + modo compacto |
| `src/lib/tauri-normalizers.ts` | 644 | Normalizacao de muitos DTOs |
| `src/lib/tauri.ts` | 330+ | Wrapper IPC centralizado e crescente |
| `orbit-core/internal/dns/scan.go` | 557 | Fan-out DNS e comparacao UDP/DoT |

Observacao: tamanho nao e defeito por si so. Estes arquivos entram como candidatos para ciclos especificos, nao para refatoracao cega.

## 10. Riscos iniciais

| ID | Severidade | Area | Arquivo | Problema | Evidencia | Regra violada | Proposta | Risco da mudanca | Validacao | Decisao |
|---|---|---|---|---|---|---|---|---|---|---|
| AUDIT-00-001 | P1_ALTO | Backend/API | `orbit-core/internal/api/handlers.go`, `orbit-core/internal/api/dns_handlers.go` | Muitos handlers retornam `err.Error()` diretamente para cliente | `writeError(w, ..., err.Error())` aparece em varias rotas | Go: erros opacos para cliente; centralizar erro -> status | Criar mapeador seguro de erros e trocar primeiro rotas de alto risco/baixo impacto | Pode alterar texto exibido no frontend | `go test ./...`, `npm run check` | Implementar no Ciclo A em lote pequeno |
| AUDIT-00-002 | P1_ALTO | Release/Distribuicao | `.github/workflows/release.yml`, `scripts/tauri-build.mjs` | Release publica DMG sem garantia de Developer ID/notarizacao; macOS bloqueia para usuarios externos | Teste manual mostrou "app danificado" no DMG baixado | Tauri/release: assinatura/publicacao deve ser validavel | Documentar canal como dev/private enquanto nao houver Apple Developer ID; avaliar gate ou nota explicita no release | Pode bloquear releases publicas se gate for forte demais | `npm run release:updater-check`, teste de download | Bloqueado por ausencia de Apple Developer Program; documentar no Ciclo A |
| AUDIT-00-003 | P2_MEDIO | Privacidade/diagnostico | `orbit-core/internal/api/handlers.go`, `src-tauri/src/commands/health.rs` | `/health` retorna `data_dir`, caminho local potencialmente sensivel | Campo `data_dir` e enviado no health DTO | dicas.md: privacidade parte da arquitetura | Remover do DTO user-facing ou trocar por flags/caminho redigido | Pode afetar painel diagnostico se algum texto depender do caminho | `npm run check`, `go test ./...` | Avaliar para Ciclo A |
| AUDIT-00-004 | P2_MEDIO | Concorrencia Go | `orbit-core/internal/api/handlers.go` | `handleRetryModule` cria goroutine com `context.Background()` sem registro no mapa de execucao | `go func() { s.exec.RetryModule(context.Background(), ...) }()` | Go: goroutine com contexto, limite e ciclo de vida | Amarrar retry a contexto/lifecycle controlado como scans | Pode mudar cancelamento de retry | `go test -race ./...` | Adiar para Ciclo D |
| AUDIT-00-005 | P2_MEDIO | Arquitetura Frontend | `src/lib/tauri.ts` | Wrapper IPC centralizado esta correto, mas crescendo como ownership unico | Muitos comandos em um arquivo | Tauri/React: wrappers por feature quando crescer | Migrar por feature gradualmente, sem quebrar API publica | Risco de imports quebrados | `npm run check`, `npm run test:ui` | Adiar para Ciclo B |
| AUDIT-00-006 | P2_MEDIO | Arquitetura Go | `orbit-core/internal/api/handlers.go` | Arquivo concentra muitos dominos HTTP | 1361 linhas, varios grupos de rota | Go: organizar por dominio; handler fino | Extrair apenas grupos coesos quando houver mudanca funcional relacionada | Refactor amplo pode gerar regressao | `go test ./...` | Adiar; sem refatoracao cega |
| AUDIT-00-007 | P3_BAIXO | DX/Auditoria | `docs/auditoria-por-arquivo-2026-06-03.md`, `scripts/audit-guides.mjs` | Auditoria existente e monolitica e antiga; novo processo precisa trilha incremental | Relatorio antigo unico | dicas.md: rastreabilidade por decisao | Criar `docs/audits/blackhorn-audit.md` e `blackhorn-improvements-log.md` nos proximos ciclos | Baixo | `npm run audit:repo` apos atualizar cobertura | Implementar no Ciclo A |

## 11. Areas que nao serao tocadas ainda

- Reestruturacao ampla de `src/screens` e `src/components/orbit`.
- Troca de banco ou plugin SQL.
- Introducao de TanStack Query/Virtual ou qualquer dependencia nova.
- Mudanca de paleta/identidade visual.
- Reescrita de executor, planner ou manager de ferramentas.
- Mudanca de regras de scan/recon.
- Assinatura Apple Developer ID/notarizacao sem credenciais e programa Apple.
- Push, tags ou releases.
- Secrets, tokens, certificados, `.env` reais.

## 12. Comandos de validacao pretendidos

Baseline geral:
- `npm run release:version-check`
- `npm run audit:repo`
- `npm run format:check`
- `npm run lint`
- `npm run typecheck`
- `npm run check`
- `npm run test:ui`
- `npm run ipc:bench`

Go:
- `cd orbit-core && go test ./...`
- `cd orbit-core && go test -race ./...`
- `cd orbit-core && go vet ./...`
- `cd orbit-core && govulncheck ./...` se disponivel
- `npm run core:quality`
- `npm run core:bench`

Rust/Tauri:
- `cd src-tauri && cargo fmt --check`
- `cd src-tauri && cargo check`
- `cd src-tauri && cargo clippy -- -D warnings`

Release:
- `npm run release:updater-check`
- `npm run release:updater-check:strict` somente com ambiente real de release configurado.

## 13. Plano dos proximos ciclos

### Ciclo A - Seguranca e Build
- Revisar secrets sem imprimir valores.
- Criar/atualizar `docs/audits/blackhorn-audit.md`.
- Criar/atualizar `docs/audits/blackhorn-improvements-log.md`.
- Corrigir ou documentar erros internos expostos.
- Avaliar `data_dir` em health.
- Registrar limitacao de DMG sem notarizacao.
- Rodar validacoes minimas.

### Ciclo B - Arquitetura de baixo risco
- Melhorar boundaries sem mover codigo em massa.
- Extrair wrappers por feature apenas onde ja houver dominio claro.
- Reduzir duplicacao pequena.
- Manter comportamento existente.

### Ciclo C - Performance real
- Medir IPC com `npm run ipc:bench`.
- Procurar polling/listeners/timers com risco real.
- Avaliar listas grandes e payloads JSON.
- Otimizar somente com evidencia antes/depois.

### Ciclo D - Backend/API
- Revisar lifecycle de goroutines.
- Revisar download/update de ferramentas, paths e execucao.
- Revisar erros, context propagation e limites.
- Rodar `go test -race`, `go vet`, `govulncheck`.

### Ciclo E - Observabilidade e explicabilidade
- Revisar logs, request id, audit log, hash/evidencia e razoes de score.
- Documentar limitacoes de score, recon e DNS.
- Melhorar rastreabilidade sem adicionar arquitetura pesada.

## 14. Riscos de mexer no projeto inteiro

- Regressao em release/updater, que ja depende de GitHub, R2 e assinatura Tauri.
- Quebra de i18n em 5 idiomas se textos forem movidos sem atualizar namespaces.
- Quebra do modo compacto/tray, que depende de comportamento especifico do macOS.
- Regressao de scan/recon se executor, runner ou tools manager forem refatorados sem testes amplos.
- Aumento de complexidade sem ganho mensurado, contrariando `dicas.md`.
- Falsos positivos de seguranca se riscos locais forem tratados como exposicao remota sem considerar `127.0.0.1`.

## 15. Primeiros arquivos candidatos a alteracao

Somente apos autorizacao do Ciclo A:
- `docs/audits/blackhorn-audit.md`
- `docs/audits/blackhorn-improvements-log.md`
- `orbit-core/internal/api/server.go`
- `orbit-core/internal/api/handlers.go`
- `orbit-core/internal/api/dns_handlers.go`
- `src-tauri/src/commands/health.rs`
- `src/lib/tauri-types.ts`
- `src/lib/tauri-normalizers.ts`
- documentacao de release aplicavel, se a decisao for documentar build nao notarizado.

## 16. Status da etapa

Inventario inicial concluido.
Nenhum codigo funcional foi alterado.
Arquivo criado: `docs/audits/AUDIT-00-INVENTARIO-BLACKHORN.md`.
