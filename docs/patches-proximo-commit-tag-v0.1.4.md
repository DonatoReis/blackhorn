# BLACKHORN v0.1.4 - patch para commit/tag

Data: 2026-06-04

## Resumo

BLACKHORN `v0.1.4` e uma release assinada de patch focada em distribuicao privada do codigo-fonte com atualizacoes publicas via Cloudflare R2. O repositorio pode continuar privado, enquanto usuarios finais recebem `latest.json` e o artifact do updater por HTTPS publico.

## Alteracoes principais

- Versao sincronizada para `0.1.4` em `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json` e `src-tauri/Cargo.toml`.
- Endpoint Tauri updater movido para `https://pub-622c8eb747c74a08abb82c46f2b7ea61.r2.dev/latest.json`.
- Workflow de release passa a publicar `BLACKHORN.app.tar.gz`, `.sig`, DMG, `latest.json` e `sha256.txt` no bucket R2.
- Adicionado uploader S3 SigV4 proprio em `scripts/r2-upload.mjs`, sem dependencia de AWS CLI.
- Adicionado script `npm run release:r2-upload`.
- Release notes e manifest de exemplo regenerados para `0.1.4` com URL publica R2.
- Auditoria automatizada passa a exigir canal R2 publico no updater e no workflow de release.
- Cinco READMEs raiz atualizados para documentar `v0.1.4`, R2 publico e repositorio privado.

## GitHub/R2

- Secrets configurados no GitHub:
  - `R2_ACCESS_KEY_ID`
  - `R2_SECRET_ACCESS_KEY`
  - `TAURI_SIGNING_PRIVATE_KEY`
  - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`
- Variables configuradas no GitHub:
  - `CLOUDFLARE_ACCOUNT_ID`
  - `R2_BUCKET`
  - `R2_ENDPOINT`
  - `BLACKHORN_R2_PUBLIC_BASE_URL`
  - `BLACKHORN_UPDATE_ENDPOINT`
  - `BLACKHORN_UPDATE_ARTIFACT_URL`
  - `BLACKHORN_UPDATE_MANIFEST_URL`

## Artefatos esperados na release

- `BLACKHORN_0.1.4_aarch64.dmg`
- `BLACKHORN.app.tar.gz`
- `BLACKHORN.app.tar.gz.sig`
- `latest.json`
- `sha256.txt`

## Comandos da release

```bash
git add .
git commit -m "release: publish BLACKHORN v0.1.4"
git tag -a v0.1.4 -F docs/patches-proximo-commit-tag-v0.1.4.md
git push origin main
git push origin v0.1.4
```

## Validacao esperada

- `npm run release:version-check`
- `npm run release:updater-check`
- `npm run audit:repo`
- `npm run format:check`
- `npm run check`
- `cargo check --manifest-path src-tauri/Cargo.toml`
- GitHub Actions release workflow publicado com sucesso
- `latest.json` acessivel em Cloudflare R2 publico

## Pendencias conhecidas

- Rotacionar o token R2 depois de validar a pipeline, porque as credenciais foram compartilhadas no chat operacional.
- Configurar dominio proprio de download antes de uma distribuicao ampla.
- Configurar Apple Developer ID/notarizacao para remover friccao do Gatekeeper.
- Testar upgrade real de uma build instalada anterior para `0.1.4` depois que a release estiver publicada no R2.
