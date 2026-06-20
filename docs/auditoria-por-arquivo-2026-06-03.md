# AUDITORIA — GUIAS PRÁTICOS
Gerada em: 2026-06-03T22:47:26.608Z
Atualizada em: 2026-06-20 / publicação open source
Escopo: BLACKHORN (app + orbit-core + configuração Tauri)

## Resumo
- Conforme: 467
- Parcial: 0
- N/A: 29

## Arquivo por arquivo
| Arquivo | Status | Evidência |
| --- | --- | --- |
| .github/ISSUE_TEMPLATE/bug_report.yml | Conforme | template público exige reprodução sanitizada e proíbe credenciais, alvos privados e bancos de scan |
| .github/ISSUE_TEMPLATE/config.yml | Conforme | desabilita issue vazia e direciona vulnerabilidades para reporte privado |
| .github/ISSUE_TEMPLATE/feature_request.yml | Conforme | template público exige problema, impacto e proposta com considerações de segurança e compatibilidade |
| .github/dependabot.yml | Conforme | atualizações semanais limitadas para npm, Go, Cargo e GitHub Actions |
| .github/pull_request_template.md | Conforme | checklist obrigatório de segurança, precisão, validação, i18n e ausência de dados sensíveis |
| .github/workflows/ci.yml | Conforme | inclui audit:repo, gitleaks histórico, secret scan repo-only, i18n consistency, geração reproduzível dos adapters nativos, contratos executáveis, formato, contratos UI, IPC bench, version/updater static, Go quality/bench, go test/govulncheck, checks frontend e build Tauri |
| .github/workflows/release.yml | Conforme | release assinado exige audit:repo, secret scan repo-only, i18n consistency, contratos executáveis de module outcomes, formato, contratos UI, IPC bench, Go quality/bench, secrets via GitHub Secrets, upload R2 publico, strict updater check, artefatos instaláveis e sha256 via script versionado |
| .gitignore | Conforme | — |
| .gitmodules | Conforme | — |
| CODE_OF_CONDUCT.md | Conforme | define conduta, privacidade, autorização e canal de enforcement para colaboração pública |
| CONTRIBUTING.md | Conforme | documenta setup, gates, práticas técnicas, i18n e proibição de dados sensíveis |
| LICENSE | Conforme | licença MIT permite uso, modificação, distribuição e contribuição open source |
| SECURITY.md | Conforme | política pública de suporte, reporte privado e uso autorizado |
| docs/BLACKHORN.svg | N/A | não aplicável ao guia de implementação |
| docs/auditoria-por-arquivo-2026-06-03.md | Conforme | artefato de auditoria com cobertura do repositório principal e evidências de validação |
| docs/audits/AUDIT-00-INVENTARIO-BLACKHORN.md | Conforme | inventário técnico obrigatório antes de alterações, com stack, riscos iniciais e plano de ciclos |
| docs/audits/blackhorn-audit.md | Conforme | tabela incremental de achados com severidade, evidência, decisão e status |
| docs/audits/blackhorn-icon-state-audit-2026-06-05.md | Conforme | auditoria técnica da lógica de ícones Dock/tray no macOS, documentando causa raiz, limitações de runtime e solução por fonte única/template dedicado |
| docs/audits/blackhorn-improvements-log.md | Conforme | log cronológico das melhorias por ciclo com motivo, validação e risco |
| docs/patches-ciclos-a-ax.md | Conforme | consolida todos os patches e correções dos ciclos A-AX com fonte, validações e riscos restantes |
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
| orbit-core/internal/api/handlers_test.go | Conforme | cobre lifecycle de execução cancelável, paginação de scans/jobs/audit/reports, validação de route IDs em scans/findings, exports GitHub/Jira, evidence response sem path local/preview cru, updater manifest/download, validação de projects/findings/tools/settings/reports e validação de timeouts de módulos; fixtures de URL credenciada não mantêm literal sensível no repo |
| orbit-core/internal/api/dns_handlers.go | Conforme | handlers pequenos expõem DNS Analyzer no core local sem endpoint remoto externo |
| orbit-core/internal/api/handlers.go | Conforme | handlers usam contexto/cancelamento para scans/retries, erros 5xx opacos, Content-Type JSON validado nos decoders, validação de update manifest/download, route IDs em scans/findings, jobs/audit/findings/assets paginados, exports GitHub/Jira, evidence response com DTO seguro sem file_path, projects/findings/settings/reports, IDs de tools e timeouts registrados/limitados |
| orbit-core/internal/api/server.go | Conforme | adiciona rotas /api/v1/dns, helpers de lifecycle para execução cancelável e panic recovery com erro 500 JSON opaco |
| orbit-core/internal/api/smoke_test.go | Conforme | cobre rotas principais, CORS local, headers de segurança/request ID, health sem data_dir, Content-Type JSON nos decoders e contrato JSON opaco de crash recovery |
| orbit-core/internal/api/sse.go | Conforme | emissor SSE sanitiza payloads via privacy.SanitizeEventValue antes de serializar e entregar à UI; caminho sem Flusher usa erro JSON opaco antes de headers/registro de cliente |
| orbit-core/internal/api/sse_test.go | Conforme | cobre redaction de payload SSE antes da entrega ao cliente e contrato JSON opaco quando ResponseWriter não suporta Flusher |
| orbit-core/internal/classifier/classifier_test.go | Conforme | — |
| orbit-core/internal/classifier/classifier.go | Conforme | — |
| orbit-core/internal/confidence/confidence_test.go | Conforme | — |
| orbit-core/internal/confidence/confidence.go | Conforme | — |
| orbit-core/internal/dns/client.go | Conforme | executa consultas DNS reais via UDP e DoT local, com timeout, erro TLS, erro de rede e parse separados |
| orbit-core/internal/dns/resolvers.go | Conforme | lista 20 resolvers públicos configurados com metadados UDP/DoT |
| orbit-core/internal/dns/scan.go | Conforme | implementa Scan UDP, benchmark e comparação UDP x DoT com resumo, ranking e divergências por maioria; fan-out de resolvers usa helper compartilhado com limite explícito e contexto |
| orbit-core/internal/dns/scan_test.go | Conforme | cobre limite de concorrência e cancelamento do fan-out DNS sem depender de rede externa |
| orbit-core/internal/dns/types.go | Conforme | DTOs pequenos e nota metodológica evitando prova definitiva de censura |
| orbit-core/internal/dns/validate.go | Conforme | normaliza URL/domínio, remove path/query/porta, rejeita IP/domínios inválidos e retorna códigos validation.* traduzíveis no frontend |
| orbit-core/internal/dns/validate_test.go | Conforme | cobre normalização e rejeições de domínio/IP |
| orbit-core/internal/dns/wire.go | Conforme | encoder/parser DNS RFC 1035 mínimo para A/AAAA/CNAME sem dependência nova |
| orbit-core/internal/dns/wire_test.go | Conforme | cobre parsing de resposta A sintética com flags |
| orbit-core/internal/db/compare.go | Conforme | — |
| orbit-core/internal/db/db.go | Conforme | — |
| orbit-core/internal/db/evidence.go | Conforme | — |
| orbit-core/internal/db/extra.go | Conforme | queries auxiliares de jobs e audit log usam GetScanJobsPage/GetAuditLogPage com limit/offset bounded |
| orbit-core/internal/db/migrate.go | Conforme | — |
| orbit-core/internal/db/models.go | Conforme | — |
| orbit-core/internal/db/audit_log_test.go | Conforme | cobre redaction persistida de detalhes sensíveis no audit log e paginação de GetAuditLogPage |
| orbit-core/internal/db/queries_test.go | Conforme | cobre persistência de duração de job e paginação de GetScanJobsPage |
| orbit-core/internal/db/queries.go | Conforme | AuditLog sanitiza details via privacy.SanitizeAuditValue antes de persistir JSON |
| orbit-core/internal/evidence/benchmark_test.go | Conforme | — |
| orbit-core/internal/evidence/store_test.go | Conforme | cobre preview de evidência redigido com arquivo bruto/hash preservados e manifest ZIP sem path local/preview cru |
| orbit-core/internal/evidence/store.go | Conforme | previews de evidência são sanitizados antes de persistir no banco/UI; conteúdo bruto 0600 e hash SHA-256 são preservados; manifest ZIP usa DTO seguro com archive_path relativo |
| orbit-core/internal/executor/executor_test.go | Conforme | cobre audit log persistente de retry de módulo com módulo passivo sem ferramenta externa e política de fan-out limitado/cancelável por stage |
| orbit-core/internal/executor/executor.go | Conforme | executor registra decisões de retry no audit log persistente com erro sanitizado, propaga contexto de execução para módulos Go puros, preserva exit_code real também em falhas com result do runner e limita fan-out de módulos por stage com semáforo cancelável |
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
| orbit-core/internal/modules/graphql.go | Conforme | helpers HTTP usam NewRequestWithContext/scanContext para honrar cancelamento do scan |
| orbit-core/internal/modules/http_context_test.go | Conforme | cobre que helpers HTTP de módulos puros respeitam contexto cancelado sem atingir servidor local |
| orbit-core/internal/modules/http_client.go | Conforme | helper local cria clients HTTP de módulos com transport compartilhado, limites de idle connection, dial timeout, TLS timeout e comportamento no-redirect reutilizável |
| orbit-core/internal/modules/http_client_test.go | Conforme | cobre reuso de transport/timeouts e preservação de redirects sem seguir Location |
| orbit-core/internal/modules/httpx_validate.go | Conforme | — |
| orbit-core/internal/modules/httpx.go | Conforme | — |
| orbit-core/internal/modules/jwtaudit.go | Conforme | — |
| orbit-core/internal/modules/katana.go | Conforme | helpers HTTP usam NewRequestWithContext/scanContext para honrar cancelamento do scan |
| orbit-core/internal/modules/kxss.go | Conforme | — |
| orbit-core/internal/modules/blackhorn/adapter.go | Conforme | adapter genérico converte registry.Module em modules.Module, aplica gates/opções, preserva contexto/cancelamento e normaliza findings/assets |
| orbit-core/internal/modules/blackhorn/adapter_test.go | Conforme | cobre catálogo completo, contrato nativo, gates, opções, mapeamento de contexto e deduplicação |
| orbit-core/internal/modules/blackhorn/addresssearch.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/alterx.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/anatel.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/apiaudit.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/apkosint.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/asnmap.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/bgpinfo.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/brandmon.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/brazilinfo.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/bypass403.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/cacheprobe.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/catalog_generated.go | Conforme | registro gerado inclui todos os módulos nativos e fornece registry composto sem ciclo de imports |
| orbit-core/internal/modules/blackhorn/cdncheck.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/certs.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/clickjacking.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/cloudlist.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/cloudosint.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/cmd/generate/main.go | Conforme | gerador determinístico mantém um wrapper por módulo e stageAssignment sincronizado ao catálogo |
| orbit-core/internal/modules/blackhorn/cmdi.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/companyosint.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/cors2.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/corsaudit.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/cpflookup.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/crawler.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/credleak.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/credstuffing.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/crlf.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/darkweb.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/dehashed.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/deserial.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/dnsaudit.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/dnsprobe.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/dnsrecon.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/emailosint.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/emailspoof.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/emailverify.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/ffuf.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/fingerprint.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/gau.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/gitdorker.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/githistory.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/googledork.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/govbr.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/graphql.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/headeraudit.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/hibp.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/hostinjection.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/httpxpro.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/idor.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/interactsh.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/ipgeolocation.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/ipintel.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/jwt.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/jwtaudit.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/katana.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/leakosint.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/lfi.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/mapcidr.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/metadata.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/namesearch.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/netmon.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/nosqli.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/notify.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/oauth2.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/oauthprobe.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/openredirect.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/osintbr.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/osintleak.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/paramdisc.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/paramspider.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/pastebin.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/pathprobe.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/phonelookup.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/portscanner.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/prototype.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/proxify.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/ratelimit.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/recon.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/registroempresas.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/repochecker.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/s3enum.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/secretscan.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/sherlock.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/shodanwatch.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/shuffledns.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/smuggler.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/smuggling.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/socialmedia.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/socialscan.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/soft404.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/sqli.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/sslcheck.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/ssrfprobe.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/ssti.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/sstiprobe.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/subdiscovery.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/swaggerfuzz.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/takeover.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/telegramosint.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/threatintel.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/tlsaudit.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/tlsfinder.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/tribunais.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/truffler.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/udpprobe.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/uncover.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/urldedup.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/urlfinder.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/urlparse.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/userlookup.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/verbtamper.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/vulndb.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/vulnscan.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/vulnx.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/wafscan.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/wayback.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/webdav.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/webprobe.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/whatsapp.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/whois.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/wifite2.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/xssreflect.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/xssscan.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/modules/blackhorn/xxeprobe.go | Conforme | wrapper gerado delega o módulo bh.* ao adapter nativo sem binário externo |
| orbit-core/internal/planner/blackhorn_stages_generated.go | Conforme | stageAssignment e categorias gerados para todo o catálogo nativo |
| orbit-core/internal/modules/module.go | Conforme | Registry suporta registro explícito para extensão/testes e ScanContext carrega context.Context com fallback scanContext para módulos Go puros |
| orbit-core/internal/modules/naabu_test.go | Conforme | — |
| orbit-core/internal/modules/naabu.go | Conforme | — |
| orbit-core/internal/modules/noise_round3_test.go | Conforme | — |
| orbit-core/internal/modules/nuclei.go | Conforme | — |
| orbit-core/internal/modules/openredirect.go | Conforme | helpers HTTP usam NewRequestWithContext/scanContext para honrar cancelamento do scan |
| orbit-core/internal/modules/openssl.go | Conforme | — |
| orbit-core/internal/modules/paramspider_test.go | Conforme | — |
| orbit-core/internal/modules/paramspider.go | Conforme | — |
| orbit-core/internal/modules/passive_modules_test.go | Conforme | — |
| orbit-core/internal/modules/recon_noise_test.go | Conforme | cobre heurísticas de ruído e helpers HTTP agora chamados com contexto explícito |
| orbit-core/internal/modules/sensitive.go | Conforme | helpers HTTP usam NewRequestWithContext/scanContext para honrar cancelamento do scan |
| orbit-core/internal/modules/settings_test.go | Conforme | — |
| orbit-core/internal/modules/settings.go | Conforme | — |
| orbit-core/internal/modules/simplerecon_test.go | Conforme | — |
| orbit-core/internal/modules/simplerecon.go | Conforme | — |
| orbit-core/internal/modules/soft404_test.go | Conforme | — |
| orbit-core/internal/modules/soft404.go | Conforme | helper/prober HTTP usa NewRequestWithContext e fallback de contexto para honrar cancelamento do scan |
| orbit-core/internal/modules/ssti.go | Conforme | helpers HTTP usam NewRequestWithContext/scanContext para honrar cancelamento do scan |
| orbit-core/internal/modules/subfinder.go | Conforme | — |
| orbit-core/internal/modules/takeover.go | Conforme | helpers HTTP usam NewRequestWithContext/scanContext para honrar cancelamento do scan |
| orbit-core/internal/modules/testssl_test.go | Conforme | — |
| orbit-core/internal/modules/testssl.go | Conforme | — |
| orbit-core/internal/modules/trufflehog.go | Conforme | — |
| orbit-core/internal/modules/unfurl.go | Conforme | — |
| orbit-core/internal/modules/uro.go | Conforme | — |
| orbit-core/internal/modules/verbtamper.go | Conforme | helpers HTTP usam NewRequestWithContext/scanContext para honrar cancelamento do scan |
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
| orbit-core/internal/privacy/privacy_test.go | Conforme | cobre redaction de texto, chaves sensíveis, strings aninhadas, limite de strings em eventos e preservação de tamanho no audit log |
| orbit-core/internal/privacy/privacy.go | Conforme | sanitização compartilhada para previews, eventos SSE e detalhes de audit log com redaction de tokens, bearer, query secrets e URL credentials; eventos transitórios têm limite explícito de string |
| orbit-core/internal/process/runner_test.go | Conforme | cobre redaction de previews sensíveis, limite explícito de command_preview e execução do runner |
| orbit-core/internal/process/runner.go | Conforme | previews de processos delegam para privacy.SanitizeText; command_preview é sanitizado e truncado antes de persistência/eventos |
| orbit-core/internal/pyenv/python_test.go | Conforme | — |
| orbit-core/internal/pyenv/python.go | Conforme | — |
| orbit-core/internal/quality/quality_test.go | Conforme | — |
| orbit-core/internal/reports/generate_test.go | Conforme | — |
| orbit-core/internal/reports/generate.go | Conforme | — |
| orbit-core/internal/reports/pdf.go | Conforme | — |
| orbit-core/internal/reports/sarif.go | Conforme | — |
| orbit-core/internal/risk/scorer_test.go | Conforme | — |
| orbit-core/internal/risk/scorer.go | Conforme | — |
| orbit-core/internal/tools/manager_test.go | Conforme | cobre mapeamentos, shims, sanitização de logs e normalização de tool_ids |
| orbit-core/internal/tools/manager.go | Conforme | errors.AsType usado para checagem type-safe em Go 1.26+; normaliza/deduplica tool_ids antes de instaladores |
| orbit-core/internal/updater/updater_test.go | Conforme | — |
| orbit-core/internal/updater/updater.go | Conforme | — |
| orbit-core/src-tauri/icons/128x128.png | N/A | não aplicável ao guia de implementação |
| orbit-core/src-tauri/icons/128x128@2x.png | N/A | não aplicável ao guia de implementação |
| orbit-core/src-tauri/icons/32x32.png | N/A | não aplicável ao guia de implementação |
| orbit-core/src-tauri/icons/icon.icns | N/A | não aplicável ao guia de implementação |
| orbit-core/src-tauri/icons/icon.ico | N/A | não aplicável ao guia de implementação |
| package-lock.json | Conforme | — |
| package.json | Conforme | scripts de check, build, PGO, auditoria de guias local/CI, i18n consistency, contratos de module outcomes, secret scan, release, upload R2 e checksums versionados |
| README.es.md | Conforme | documenta que releases públicas atuais publicam somente macOS Apple Silicon/darwin-aarch64 e que Intel/Linux exigem build from source |
| README.md | Conforme | documenta PGO, gates de qualidade, release assinado, manifest remoto obrigatório, updater HTTPS em R2 publico, checksums, GitHub Releases e artefatos atuais somente macOS Apple Silicon/darwin-aarch64 |
| README.pt-BR.md | Conforme | documenta que releases públicas atuais publicam somente macOS Apple Silicon/darwin-aarch64 e que Intel/Linux exigem build from source |
| README.ru.md | Conforme | documenta que releases públicas atuais publicam somente macOS Apple Silicon/darwin-aarch64 e que Intel/Linux exigem build from source |
| README.zh.md | Conforme | documenta que releases públicas atuais publicam somente macOS Apple Silicon/darwin-aarch64 e que Intel/Linux exigem build from source |
| release-notes/BLACKHORN-0.1.0.md | N/A | não aplicável ao guia de implementação |
| release-notes/BLACKHORN-0.1.1.md | N/A | não aplicável ao guia de implementação |
| release-notes/BLACKHORN-0.1.2.md | N/A | nota de release assinada; não aplicável ao guia de implementação |
| release-notes/BLACKHORN-0.1.3.md | N/A | nota de release assinada; não aplicável ao guia de implementação |
| release-notes/BLACKHORN-0.1.4.md | N/A | nota de release assinada; não aplicável ao guia de implementação |
| release-notes/BLACKHORN-0.1.6.md | N/A | nota de release assinada; não aplicável ao guia de implementação |
| release-notes/BLACKHORN-0.1.7.md | N/A | nota de release assinada; não aplicável ao guia de implementação |
| release-notes/latest.json | Conforme | — |
| release-notes/update-manifest.example.json | Conforme | — |
| results/tetraquimicametal.com.br.txt | Conforme | — |
| scripts/audit-guides.mjs | Conforme | gate automatizado valida cobertura arquivo por arquivo, invariantes dos guias práticos, i18n do DNS/timeline/boot/target input/settings diagnostics/finding detail/tools status/outcomes de módulo e consistência de placeholders, contratos executáveis de module outcomes incluindo sem entrada e timeout de alto volume, wrappers IPC declarados incluindo reports/tools/system/findings, telemetria/timeline/core health/useScan sem polling oculto, health sem data_dir user-facing, Content-Type JSON nos decoders Go, SSE sem http.Error/text/plain no caminho sem Flusher, preservação de exit_code em falhas de módulo, fan-out de stages do executor com semáforo/contexto/testes, DNS Tauri boundary com validação de domínio/timeout/queries, CSP com diretivas negativas, reports sem open via PATH no macOS, top findings agrupados e com geração/branding validados, core com update manifest/download, route IDs em scans/findings, jobs/audit paginados ponta a ponta no DB/API/Tauri/TS, command_preview sanitizado/truncado, strings de eventos bounded, evidence response e exports GitHub/Jira validados, tools com IDs normalizados, projects normalizados/limitados, findings com status/notas/tags limitados, settings com schema/bounds, timeouts de módulos validados, fan-out DNS com limite/cancelamento testados, helpers HTTP de módulos Go com NewRequestWithContext/context propagation e clients via transport compartilhado com limites/reuso, classificação explícita de outcomes de módulos, detalhes técnicos de módulos em disclosure i18n, wrappers paramspider/testssl compatíveis com macOS, timeouts de arjun/naabu configuráveis, contagem única de assets/findings na observabilidade, validação de URLs de export e IDs de scan/findings/assets/tools/projects no boundary Tauri, redaction de paths locais, allowlist de docs na tela Tools, allowlist de artefatos de release para checksum/upload R2, secret scan repo-only em CI/release, mensagens de erro frontend, normalizadores de eventos/snapshots/evidências, payloads SSE, previews/manifest ZIP de evidência e detalhes de audit log sanitizados, READMEs alinhados ao canal Apple Silicon atual, cleanup de frames/object URL no Data Matrix, inventário de recon com renderização incremental e i18n nos cinco common.json, quick target compacto embaixo sem card retangular nativo, tray menu estável, canal R2 publico, manifest remoto obrigatório e presença dos checks críticos no CI/release, com modo repo-only para CI |
| scripts/check-format.mjs | Conforme | — |
| scripts/core-build.mjs | Conforme | build Go centralizado injeta a versão do app no orbit-core via ldflags |
| scripts/core-pgo.mjs | Conforme | regenera default.pgo e remove binário temporário de benchmark |
| scripts/e2e-main-flow.mjs | Conforme | — |
| scripts/i18n-consistency.mjs | Conforme | compara namespaces, chaves aninhadas e placeholders de interpolação dos cinco idiomas contra en, falhando em chaves/placeholders ausentes ou extras |
| scripts/ipc-payload-bench.mjs | Conforme | — |
| scripts/module-outcome-contracts.mjs | Conforme | executa o classifier real de module outcomes com fixtures para sem achado válido, não aplicável, sem entrada, wrapper incompatível, dependência ausente, timeout, timeout de alto volume, parser gap e redaction de paths |
| scripts/release-artifact-policy.mjs | Conforme | política compartilhada limita artefatos publicáveis a DMG Apple Silicon versionado, app tarball, assinatura, latest.json e sha256.txt, com content-types explícitos |
| scripts/release-checksums.mjs | Conforme | gera sha256.txt determinístico somente para artefatos de release permitidos pela allowlist compartilhada |
| scripts/release-notes.mjs | Conforme | — |
| scripts/release-version-check.mjs | Conforme | — |
| scripts/r2-upload.mjs | Conforme | uploader S3 SigV4 publica somente artefatos permitidos pela allowlist compartilhada no Cloudflare R2, com content-types explícitos e sem dependencia externa de AWS CLI |
| scripts/secret-scan.mjs | Conforme | scanner repo-only usa git ls-files -z, ignora artefatos não versionáveis, detecta tokens/chaves/URLs com credenciais e redige snippets antes de falhar |
| scripts/smoke-tauri.mjs | Conforme | valida updater, capabilities e invariantes do tray/menu compacto |
| scripts/tauri-build.mjs | Conforme | — |
| scripts/ui-contracts.mjs | Conforme | contratos cobrem launcher quick target acima do Dock sem sombra nativa retangular, DAG responsivo, glass shell, telas críticas e comandos invoke declarados contra handlers Tauri |
| scripts/update-manifest.mjs | Conforme | — |
| scripts/updater-release-check.mjs | Conforme | modo strict exige chave, artefatos assinados, URLs HTTPS e manifest remoto alcançável que bate com latest.json |
| src-tauri/build.rs | Conforme | — |
| src-tauri/capabilities/default.json | Conforme | — |
| src-tauri/capabilities/quick-target.json | Conforme | — |
| src-tauri/Cargo.lock | Conforme | cargo update aplicado para versões compatíveis; serde_with/serde_with_macros em 3.21.0; check/clippy Tauri validado |
| src-tauri/Cargo.toml | Conforme | profile.release otimizado; dependências diretas mantidas na última versão compatível com Tauri atual |
| src-tauri/Info.plist | Conforme | sobrescreve CFBundleDisplayName para Blackhorn sem alterar productName/release artifacts |
| src-tauri/gen/schemas/acl-manifests.json | Conforme | — |
| src-tauri/gen/schemas/capabilities.json | Conforme | — |
| src-tauri/gen/schemas/desktop-schema 2.json | Conforme | — |
| src-tauri/gen/schemas/desktop-schema.json | Conforme | — |
| src-tauri/gen/schemas/macOS-schema.json | Conforme | — |
| src-tauri/icons/128x128.png | N/A | asset binário do ícone bundle macOS gerado a partir da fonte grafite/logo branco |
| src-tauri/icons/128x128@2x.png | N/A | asset binário retina do ícone bundle macOS gerado a partir da fonte grafite/logo branco |
| src-tauri/icons/32x32.png | N/A | asset binário pequeno do ícone bundle macOS gerado a partir da fonte grafite/logo branco |
| src-tauri/icons/dock-dark.png | N/A | asset binário 1024px do ícone Dock com logo branco ampliado em fundo grafite estilo macOS para aparência escura |
| src-tauri/icons/dock-light.png | N/A | asset binário 1024px do ícone Dock com logo preto ampliado em fundo branco puro para aparência clara |
| src-tauri/icons/icon.icns | N/A | ícone macOS do bundle gerado a partir da fonte grafite/logo branco para manter Dock aberto/fechado consistente |
| src-tauri/icons/icon.ico | N/A | não aplicável ao guia de implementação |
| src-tauri/icons/tray-template.png | N/A | asset transparente monocromático dedicado ao menu bar/tray, usado como template icon no macOS |
| src-tauri/src/commands/assets.rs | Conforme | comandos de assets validam scan_id antes de proxyar e paginam coleções com limites/offsets bounded |
| src-tauri/src/commands/dns.rs | Conforme | comandos Tauri pequenos fazem ponte IPC para endpoints DNS do orbit-core e validam payload antes do proxy com limites para domínio, record type, timeout e queries, cobertos por testes Rust |
| src-tauri/src/commands/findings.rs | Conforme | comandos de findings validam scan_id/finding_id, status/notas/tags antes de proxyar, paginam listas e validam URLs HTTPS/project key antes de criar deep-links GitHub/Jira; fixtures de URL credenciada não mantêm literal sensível no repo |
| src-tauri/src/commands/health.rs | Conforme | DTO de health não expõe data_dir/path local user-facing |
| src-tauri/src/commands/mod.rs | Conforme | registra módulo de comandos DNS |
| src-tauri/src/commands/network.rs | Conforme | — |
| src-tauri/src/commands/projects.rs | Conforme | comandos de projects validam project_id e normalizam textos de criação antes de proxyar ao core |
| src-tauri/src/commands/reports.rs | Conforme | valida paths de reports/exports por canonicalize, roots e extensão; valida IDs, formato, tipo e branding de geração; open/reveal usa /usr/bin/open no macOS para evitar resolução via PATH |
| src-tauri/src/commands/scan.rs | Conforme | comandos de scan validam scan_id/module_id antes de proxyar, paginam snapshot/listagens/jobs/audit com teste de bounds e agrupam snapshot em chamadas concorrentes limitadas |
| src-tauri/src/commands/tools.rs | Conforme | comandos de tools validam tool_id/tool_ids/module_id e normalizam settings no boundary Tauri antes de proxyar ao core |
| src-tauri/src/commands/window.rs | Conforme | quick target 640x124, transparente, posicionado acima do Dock, sem shadow/vibrancy de janela retangular e criado invisível até a posição final para evitar flash central |
| src-tauri/src/core.rs | Conforme | — |
| src-tauri/src/error.rs | Conforme | — |
| src-tauri/src/http_client.rs | Conforme | — |
| src-tauri/src/lib.rs | Conforme | registra comandos DNS, mantém tray filtrando Left+Up para evitar toggle duplo/flash, usa template dedicado no menu bar e deixa o Dock usar o ícone único do bundle |
| src-tauri/src/main.rs | Conforme | — |
| src-tauri/src/proxy.rs | Conforme | — |
| src-tauri/src/url_encoding.rs | Conforme | — |
| src-tauri/tauri.conf.json | Conforme | removeUnusedCommands, withGlobalTauri=false, CSP sem CDN remoto e com object-src/base-uri/frame-ancestors/form-action restritos; updater HTTPS/R2 configurado; notarização Apple segue dependência externa |
| src/App.tsx | Conforme | — |
| src/app/AppRoutes.tsx | Conforme | adiciona rota lazy para DNS Analyzer sem alterar shell global |
| src/app/appRuntime.ts | Conforme | — |
| src/app/AppSidebar.tsx | Conforme | adiciona item DNS no menu lateral com o mesmo contrato visual dos ícones existentes |
| src/app/appTypes.ts | Conforme | — |
| src/app/navigation.ts | Conforme | inclui screen interna dns |
| src/app/QuickTargetApp.tsx | Conforme | — |
| src/app/useAppSettingsState.ts | Conforme | — |
| src/app/useCoreHealth.ts | Conforme | health check usa backoff quando visível, pausa polling ao ocultar a janela, limpa timer por visibilitychange e reconcilia imediatamente ao voltar para foreground |
| src/app/useGlobalShortcuts.ts | Conforme | — |
| src/app/useNoticeState.ts | Conforme | — |
| src/app/useQuickTargetPlanListener.ts | Conforme | — |
| src/app/useRecentScansState.ts | Conforme | — |
| src/assets/brand/deadbolt_dark.png | N/A | não aplicável ao guia de implementação |
| src/assets/brand/deadbolt_white_ui.png | N/A | não aplicável ao guia de implementação |
| src/assets/brand/deadbolt_white.png | N/A | não aplicável ao guia de implementação |
| src/components/orbit/AppearanceColorGrid.tsx | Conforme | — |
| src/components/orbit/AppearanceThemeExchange.tsx | Conforme | — |
| src/components/orbit/AppErrorBoundary.tsx | Conforme | fallback de erro React registra e exibe mensagem sanitizada antes de renderizar estado de falha |
| src/components/orbit/ArcGauge.tsx | Conforme | — |
| src/components/orbit/AssetRadar.tsx | Conforme | — |
| src/components/orbit/CommandPalette.tsx | Conforme | adiciona comando DNS mantendo navegação interna |
| src/components/orbit/CoreBooting.tsx | Conforme | tela de boot usa i18n common para subtítulo e linhas de status, mantendo animação pausada por visibilidade/efeitos |
| src/components/orbit/DataMatrixFeed.tsx | Conforme | feed visual limita filas/linhas, pausa trabalho em documento oculto, cancela timers/animation frames e revoga object URL do export |
| src/components/orbit/DiagnosticsSettingsSection.tsx | Conforme | — |
| src/components/orbit/DotCircle.tsx | Conforme | — |
| src/components/orbit/EmptyFindingsState.tsx | Conforme | — |
| src/components/orbit/EvidencePanel.tsx | Conforme | — |
| src/components/orbit/FindingDetailPanel.tsx | Conforme | detalhe e Markdown copiado usam findings i18n para labels de asset/evidência/decisão de risco/CVEs/fator e erro de clipboard |
| src/components/orbit/FindingMiniGauge.tsx | Conforme | — |
| src/components/orbit/FontSettingsSection.tsx | Conforme | — |
| src/components/orbit/GlassSettingsSection.tsx | Conforme | — |
| src/components/orbit/HexIcon.tsx | Conforme | — |
| src/components/orbit/IntegrationsSettingsSection.tsx | Conforme | — |
| src/components/orbit/ModuleConfigPanel.tsx | Conforme | — |
| src/components/orbit/ModuleDetailPanel.tsx | Conforme | usa classificador central de outcomes, não sugere retry para vazio válido e mantém binário/processo/stdin/stdout/stderr atrás de disclosure técnico com redaction |
| src/components/orbit/observabilityModel.ts | Conforme | — |
| src/components/orbit/ObservabilityPanel.tsx | Conforme | — |
| src/components/orbit/ObservabilityPrimitives.tsx | Conforme | — |
| src/components/orbit/OnboardingOverlay.tsx | Conforme | — |
| src/components/orbit/OrbitalMap.tsx | Conforme | — |
| src/components/orbit/ReconInventoryPanel.tsx | Conforme | inventário de recon usa i18n common/recon, renderiza assets em lote inicial limitado e carrega mais sob demanda para evitar DOM massivo em scans grandes |
| src/components/orbit/RiskCoverageNotice.tsx | Conforme | — |
| src/components/orbit/ScanDAGWireframe.tsx | Conforme | — |
| src/components/orbit/ScanPercentDial.tsx | Conforme | — |
| src/components/orbit/ScanPlanStageFlow.tsx | Conforme | — |
| src/components/orbit/ScanTimeline.tsx | Conforme | audit timeline pausa polling quando a janela está oculta, retoma por visibilitychange e usa i18n para estados loading/empty |
| src/components/orbit/SettingsControls.tsx | Conforme | — |
| src/components/orbit/SettingsDiagnostics.tsx | Conforme | diagnósticos de crash/core usam settings i18n; Core Health não hardcoda labels/formatos de rows, memória, cache ou status |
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
| src/features/dns/dnsClient.ts | Conforme | client DNS centraliza wrappers IPC da feature e normaliza payload antes da UI, sem espalhar invoke em telas/hooks |
| src/features/dns/hooks/useDnsScan.ts | Conforme | hook local controla validação, loading, erro, sucesso e evita submits simultâneos |
| src/features/dns/types.ts | Conforme | tipos TypeScript explícitos para resolvers, resultados, resumo, benchmark e comparação |
| src/features/dns/utils.ts | Conforme | normaliza domínio/URL, rejeita IP, formata métricas e normaliza DTOs |
| src/features/findings/findingsClient.ts | Conforme | client de feature centraliza IPC de achados, mutações e exports externos, mantendo esses contratos fora do wrapper global orbit |
| src/features/reports/reportClient.ts | Conforme | client de feature centraliza IPC de relatórios/evidências, mantém payloads bounded para histórico e evita comandos de relatório no wrapper global orbit |
| src/features/scans/scanClient.ts | Conforme | client de feature centraliza IPC de análise, execução, snapshot, jobs, audit log, retry, comparação e quick target, preservando limites bounded e mantendo scan fora do wrapper global orbit |
| src/features/system/systemClient.ts | Conforme | client de feature centraliza IPC de diagnóstico do core, crash log, telemetria de rede, updater e background nativo da janela, mantendo esses contratos fora do wrapper global orbit |
| src/features/tools/moduleSettingsClient.ts | Conforme | client de feature centraliza IPC de schema/settings/timeouts de módulos, preservando cache TTL e deduplicação de requests de schema em andamento |
| src/features/tools/toolsClient.ts | Conforme | client de feature centraliza IPC do Registro de Ferramentas e mantém check/download/update/repair/diagnostic fora do wrapper global orbit |
| src/features/tools/toolUi.tsx | Conforme | STATUS_CONFIG mantém apenas cores/dot/labelKey; labels de status são renderizadas via i18n em Tools.tsx |
| src/hooks/useDocumentVisible.ts | Conforme | — |
| src/hooks/useNetworkTelemetry.ts | Conforme | coleta telemetria com polling apenas visível, cancela timer em background e retoma por visibilitychange |
| src/hooks/useScan.ts | Conforme | usa eventos Tauri com cleanup/unlisten, batching de outputs/findings/assets, snapshot reconciliation paginado e fallback sem polling quando o documento está oculto |
| src/hooks/useTools.ts | Conforme | — |
| src/hooks/useVisualEffectsEnabled.ts | Conforme | — |
| src/i18n/index.ts | Conforme | — |
| src/i18n/locales/en/common.json | Conforme | inclui namespace recon e chaves core.securityOrchestrator/core.boot/core onlineShort/offlineShort |
| src/i18n/locales/en/dns.json | Conforme | namespace DNS Analyzer com textos, validações, alertas e notas metodológicas traduzíveis |
| src/i18n/locales/en/findings.json | Conforme | inclui chaves de detail/erro usadas pelo Markdown copiado e bloco de decisão de risco |
| src/i18n/locales/en/report.json | Conforme | — |
| src/i18n/locales/en/scan.json | Conforme | inclui progress.timeline.loading/empty, outcomes de módulo, ação de timeout de alto volume e disclosure de detalhes técnicos |
| src/i18n/locales/en/settings.json | Conforme | inclui diagnostics.coreRows, memoryUsage, planCacheStats e cacheOpsStats para Core Health |
| src/i18n/locales/es/common.json | Conforme | incluye namespace recon y claves core.securityOrchestrator/core.boot/core onlineShort/offlineShort |
| src/i18n/locales/es/dns.json | Conforme | namespace DNS Analyzer com textos, validações, alertas e notas metodológicas traduzíveis |
| src/i18n/locales/es/findings.json | Conforme | inclui chaves de detail/erro usadas pelo Markdown copiado e bloco de decisão de risco |
| src/i18n/locales/es/report.json | Conforme | — |
| src/i18n/locales/es/scan.json | Conforme | inclui progress.timeline.loading/empty, outcomes de módulo, ação de timeout de alto volume e disclosure de detalhes técnicos |
| src/i18n/locales/es/settings.json | Conforme | inclui diagnostics.coreRows, memoryUsage, planCacheStats e cacheOpsStats para Core Health |
| src/i18n/locales/pt-BR/common.json | Conforme | inclui namespace recon e chaves core.securityOrchestrator/core.boot/core onlineShort/offlineShort |
| src/i18n/locales/pt-BR/dns.json | Conforme | namespace DNS Analyzer com textos, validações, alertas e notas metodológicas traduzíveis |
| src/i18n/locales/pt-BR/findings.json | Conforme | inclui chaves de detail/erro usadas pelo Markdown copiado e bloco de decisão de risco |
| src/i18n/locales/pt-BR/report.json | Conforme | — |
| src/i18n/locales/pt-BR/scan.json | Conforme | inclui progress.timeline.loading/empty, outcomes de módulo, ação de timeout de alto volume e disclosure de detalhes técnicos |
| src/i18n/locales/pt-BR/settings.json | Conforme | inclui diagnostics.coreRows, memoryUsage, planCacheStats e cacheOpsStats para Core Health |
| src/i18n/locales/ru/common.json | Conforme | inclui namespace recon e chaves core.securityOrchestrator/core.boot/core onlineShort/offlineShort |
| src/i18n/locales/ru/dns.json | Conforme | namespace DNS Analyzer com textos, validações, alertas e notas metodológicas traduzíveis |
| src/i18n/locales/ru/findings.json | Conforme | inclui chaves de detail/erro usadas pelo Markdown copiado e bloco de decisão de risco |
| src/i18n/locales/ru/report.json | Conforme | — |
| src/i18n/locales/ru/scan.json | Conforme | inclui progress.timeline.loading/empty, outcomes de módulo, ação de timeout de alto volume e disclosure de detalhes técnicos |
| src/i18n/locales/ru/settings.json | Conforme | inclui diagnostics.coreRows, memoryUsage, planCacheStats e cacheOpsStats para Core Health |
| src/i18n/locales/zh/common.json | Conforme | inclui namespace recon e chaves core.securityOrchestrator/core.boot/core onlineShort/offlineShort |
| src/i18n/locales/zh/dns.json | Conforme | namespace DNS Analyzer com textos, validações, alertas e notas metodológicas traduzíveis |
| src/i18n/locales/zh/findings.json | Conforme | inclui chaves de detail/erro usadas pelo Markdown copiado e bloco de decisão de risco |
| src/i18n/locales/zh/report.json | Conforme | — |
| src/i18n/locales/zh/scan.json | Conforme | inclui progress.timeline.loading/empty, outcomes de módulo, ação de timeout de alto volume e disclosure de detalhes técnicos |
| src/i18n/locales/zh/settings.json | Conforme | inclui diagnostics.coreRows, memoryUsage, planCacheStats e cacheOpsStats para Core Health |
| src/index.css | Conforme | placeholder/scrollbar específicos do quick target mantêm cápsula limpa sem ruído visual |
| src/lib/logger.ts | Conforme | sanitiza logs frontend e expõe sanitizador compartilhado para mensagens user-facing |
| src/lib/moduleOutcome.ts | Conforme | classifica resultados de módulos com estados distintos para sem achado, não aplicável, sem entrada, parser gap, timeout de alto volume, dependência ausente e wrapper incompatível; reduz ruído e mantém decisão explicável |
| src/lib/shortcuts.ts | Conforme | — |
| src/lib/tauri-event-normalizers.ts | Conforme | normaliza eventos SSE e sanitiza textos operacionais antes de atualizar estado da UI |
| src/lib/tauri-normalizer-utils.ts | Conforme | — |
| src/lib/tauri-normalizers.ts | Conforme | normalizer de health ignora data_dir e sanitiza campos operacionais de jobs/audit timeline/evidências antes da UI |
| src/lib/tauri-types.ts | Conforme | contrato CoreHealth não expõe data_dir/path local user-facing |
| src/lib/tauri.ts | Conforme | mantém tipos reexportados, tratamento de erros sanitizado e listeners de eventos; comandos invoke foram removidos para clients por feature e o objeto global orbit foi eliminado |
| src/main.tsx | Conforme | — |
| src/screens/Findings.tsx | Conforme | — |
| src/screens/findingsModel.ts | Conforme | — |
| src/screens/RecentScans.tsx | Conforme | — |
| src/screens/Report.tsx | Conforme | — |
| src/screens/ScanPlan.tsx | Conforme | — |
| src/screens/scanPlanModel.ts | Conforme | — |
| src/screens/ScanProgress.tsx | Conforme | usa total único de assets/findings no header e na observabilidade para evitar divergência visual entre painéis |
| src/screens/scanProgressModel.ts | Conforme | — |
| src/screens/TargetInput.tsx | Conforme | quickMode renderiza launcher single-surface em cápsula glass, sem sombra externa recortada, com input dominante, perfis compactos, cores por tokens e labels de core/logo via i18n common |
| src/screens/Tools.tsx | Conforme | diagnósticos redigem paths locais user-facing, links de docs usam allowlist HTTPS/noopener e badges de status usam tools.status via i18n |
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

- Cobertura da auditoria: 359 entradas esperadas, 359 entradas auditadas, nenhum arquivo faltando.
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
