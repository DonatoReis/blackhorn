# BLACKHORN v0.1.2 - Patches para Commit e Tag

Documento base para o commit final e para a descricao da tag anotada `v0.1.2`.

## Commit

```bash
git commit -m "release: publish BLACKHORN v0.1.2"
```

## Tag

```bash
git tag -a v0.1.2 -F docs/patches-proximo-commit-tag-v0.1.2.md
```

## Descricao da Tag

BLACKHORN `v0.1.2` consolida as melhorias acumuladas do app e publica uma release assinada com foco em DNS Analyzer, i18n completo do modulo DNS, updater Tauri real, manifest `latest.json` em GitHub Releases, hardening final e gates automatizados.

## DNS Analyzer

- Adicionado modulo interno `DNS` no menu lateral.
- Criada tela `DNS Analyzer` com tabs `Scan UDP`, `Desempenho` e `UDP x DoT`.
- Implementados estados vazio, loading, erro e sucesso.
- Adicionados resumo estatistico, tabelas responsivas, barras de latencia e linguagem metodologicamente correta.
- Backend local executa consultas UDP e DoT reais, benchmark por resolver e comparacao UDP x DoT.
- Fan-out de resolvers limitado para evitar goroutines sem controle.

## i18n

- Criado namespace `dns` em `pt-BR`, `en`, `es`, `ru` e `zh`.
- Movidos textos da UI DNS para i18n: header, tabs, formulario, estados, tabelas, alertas, notas tecnicas e validacoes.
- Menu lateral passou a usar `nav.dns` e `nav_tooltip.dns`.
- Backend DNS passou a retornar codigos estaveis `validation.*`, `alerts.*` e notas tecnicas traduziveis pelo frontend.

## Updater e Release

- Gerada chave Tauri updater real.
- Substituida a pubkey em `src-tauri/tauri.conf.json`.
- Secrets configurados no GitHub:
  - `TAURI_SIGNING_PRIVATE_KEY`
  - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`
- Configuradas variaveis GitHub:
  - `BLACKHORN_UPDATE_ENDPOINT`
  - `BLACKHORN_UPDATE_MANIFEST_URL`
- Endpoint de update alterado para `latest.json` publicado em GitHub Releases.
- Gerados artefatos assinados:
  - `BLACKHORN_0.1.2_aarch64.dmg`
  - `BLACKHORN.app.tar.gz`
  - `BLACKHORN.app.tar.gz.sig`
  - `latest.json`
  - `sha256.txt`
- Workflow de release ajustado para publicar artefatos antes do strict check remoto do manifest.

## Apple Developer ID / Notarizacao

- Workflow preparado para importar certificado Developer ID e notarizar quando estes secrets existirem:
  - `APPLE_CERTIFICATE`
  - `APPLE_CERTIFICATE_PASSWORD`
  - `KEYCHAIN_PASSWORD`
  - `APPLE_ID`
  - `APPLE_PASSWORD`
  - `APPLE_TEAM_ID`
- A release `v0.1.2` ainda nao e notarizada por Apple Developer ID porque esses secrets Apple nao estao configurados no repositorio.

## UI/UX e App

- Mantido branding `BLACKHORN` e assets visuais.
- Ajustado titulo da janela e tratamento de titulo no macOS.
- Polidos tray/quick target, glass/profissional, DAG, Achados, Relatorios e Registro de Ferramentas.
- Adicionados contratos de UI para DNS, quick target, glass shell e DAG responsivo.

## Performance e Hardening

- React Compiler ativo e chamadas `invoke` centralizadas.
- Payloads grandes mantidos com paginacao/limites.
- `[profile.release]` Rust otimizado com `lto`, `strip`, `panic = "abort"`, `opt-level = "s"` e `codegen-units = 1`.
- Go `orbit-core` validado com Go 1.26.4, chi v5.3.0, PGO, `errors.AsType`, quality gate, benchmarks, race test e govulncheck.
- Auditoria arquivo por arquivo atualizada para cobrir os guias praticos.

## Validacoes Executadas

- `npm run release:version-check`
- `npm run release:updater-check`
- `npm run audit:guides`
- `npm run audit:repo`
- `npm run format:check`
- `npm run test:ui`
- `npm run check`
- `npm run build`
- `npm run app:build:signed`
- `npm run ipc:bench`
- `npm run core:quality`
- `npm run core:bench`
- `npm audit --omit=dev`
- `go test ./...`
- `go test -race ./...`
- `go vet ./...`
- `go run golang.org/x/vuln/cmd/govulncheck@latest ./...`
- `cargo check --manifest-path src-tauri/Cargo.toml`
- `cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings`

## Observacao Sobre Upgrade 0.1.1 -> 0.1.2

O app instalado localmente em `/Applications/BLACKHORN.app` esta em `0.1.1`, mas embute a pubkey antiga. Por seguranca, ele nao pode aceitar automaticamente o `0.1.2` assinado com a nova chave. A instalacao manual do DMG `v0.1.2` faz o bootstrap da nova cadeia; o teste real correto de auto-update sera `0.1.2 -> 0.1.3`.
