# BLACKHORN v0.1.3 - Patches para Commit e Tag

Documento base para o commit de release e para a descricao da tag anotada `v0.1.3`.

## Comandos de Publicacao

```bash
git commit -m "release: publish BLACKHORN v0.1.3"
git tag -a v0.1.3 -F docs/patches-proximo-commit-tag-v0.1.3.md
git push origin main
git push origin v0.1.3
```

## Resumo

BLACKHORN `v0.1.3` e uma release assinada de patch que inclui a correcao de versao exibida no app e no Core Health, sincroniza metadata do app, melhora a verificacao de GitHub Release privada no CI e regenera os artefatos assinados do updater.

## Patches Incluidos

### Versao e metadata

- `package.json` e `package-lock.json` atualizados para `0.1.3`.
- `src-tauri/tauri.conf.json` atualizado para `0.1.3`.
- `src-tauri/Cargo.toml` e `src-tauri/Cargo.lock` atualizados para `0.1.3`.
- Footer do app passa a usar a versao injetada no build em vez de texto fixo.
- Core Health passa a reportar a versao real do sidecar compilado.

### Core e build

- `orbit-core` recebe a versao do app via `-ldflags` no build centralizado.
- CI de release usa o mesmo build versionado do core usado localmente.
- Sidecar empacotado em `/Applications/BLACKHORN.app` passa a reportar a mesma versao do app.
- Build Tauri macOS usa override `CARGO_PROFILE_RELEASE_PANIC=unwind` no wrapper para manter `removeUnusedCommands` funcionando no empacotamento de release.

### Updater e GitHub Release

- Release `v0.1.3` publica:
  - `BLACKHORN_0.1.3_aarch64.dmg`
  - `BLACKHORN.app.tar.gz`
  - `BLACKHORN.app.tar.gz.sig`
  - `latest.json`
  - `sha256.txt`
- Verificacao strict do updater continua exigindo chave, assinatura, URL HTTPS, manifest e artifact.
- Para repositorio privado, a verificacao strict pode validar o asset `latest.json` pela GitHub API usando `GITHUB_TOKEN`.
- O canal de auto-update para usuario final ainda precisa de manifest e artifact publicamente acessiveis por HTTPS.

### Documentacao

- Cinco READMEs atualizados para `v0.1.3`.
- Nota sobre repositorio privado adicionada para evitar confusao entre verificacao autenticada de CI e endpoint publico de updater.
- `release-notes/BLACKHORN-0.1.3.md` e `release-notes/latest.json` regenerados para a nova versao.

## Validacao Esperada

- `npm run release:version-check`
- `npm run release:updater-check`
- `npm run format:check`
- `npm run check`
- `npm run test:ui`
- `npm run build`
- `npm run core:test`
- `npm run core:quality`
- `cd orbit-core && go vet ./...`
- `cd orbit-core && go test -race ./...`
- `cargo check --manifest-path src-tauri/Cargo.toml`
- `cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings`
- `npm run app:build:signed`
- `npm run release:update-manifest`
- `npm run release:checksums -- release-artifacts`

## Limitacoes Conhecidas

- Artefatos macOS sao Apple Silicon.
- Notarizacao Apple Developer ID depende dos secrets Apple no GitHub.
- Se o repositorio permanecer privado, o updater nao sera consumivel por usuarios finais sem um host HTTPS publico para `latest.json` e `BLACKHORN.app.tar.gz`.
- Builds assinados com uma pubkey antiga precisam de uma instalacao manual para entrar na cadeia de updates atual.
