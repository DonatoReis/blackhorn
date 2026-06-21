<div align="center">

<br/>

<img src="docs/BLACKHORN.svg" alt="BLACKHORN" width="520"/>

<br/><br/>

[English](README.md) · **Português (BR)** · [Español](README.es.md) · [Русский](README.ru.md) · [中文](README.zh.md)

<br/>

</div>

---

## Visão Geral

BLACKHORN é um **orquestrador de segurança desktop** que encadeia ferramentas ofensivas consolidadas em um único pipeline coerente — do reconhecimento passivo à varredura profunda de vulnerabilidades — sem nenhum código de integração manual.

Você escolhe um alvo, um perfil de escaneamento, e o BLACKHORN faz o resto: constrói um plano de execução, roda cada ferramenta na ordem correta, correlaciona os achados, pontua o risco e gera um relatório profissional de pentest. Tudo localmente, com controle total sobre limites de taxa e escopo.

> **Uso autorizado apenas.** O BLACKHORN exige confirmação explícita de autorização antes de executar qualquer varredura ativa. Escaneamento ofensivo em alvos que você não possui ou para os quais não tem permissão escrita é ilegal na maioria das jurisdições.

---

## Screenshots

<div align="center">
<table>
<tr>
<td align="center"><b>Entrada de Alvo & Perfis de Escaneamento</b></td>
<td align="center"><b>Plano de Execução — DAG de Módulos</b></td>
</tr>
<tr>
<td align="center"><img src="docs/screenshots/home.png" width="420" alt="Target Input"/></td>
<td align="center"><img src="docs/screenshots/target.png" width="420" alt="Scan Plan"/></td>
</tr>
</table>
</div>

---

## Funcionalidades

### Perfis de Escaneamento

| Perfil | Intensidade | Descrição |
|--------|-------------|-----------|
| `passive` | ◼ Passivo | DNS, WHOIS, certificados, Wayback — sem requisições ativas |
| `stealth` | ◼ Passivo | Igual ao passivo, pegada menor |
| `fast` | ◼◼ Ativo Seguro | Sondagem HTTP rápida + varredura de portas |
| `safe_active` | ◼◼ Ativo Seguro | Reconhecimento completo sem sondas intrusivas |
| `standard` | ◼◼◼ Padrão | Pipeline completo: recon → crawl → varredura de vulnerabilidades |
| `deep` | ◼◼◼◼ Agressivo | Todos os módulos, profundidade máxima |
| `aggressive` | ◼◼◼◼ Agressivo | Deep + sem limites de taxa — requer aprovação |

### Pipeline de Módulos

O BLACKHORN orquestra **29+ ferramentas de segurança externas** e **122 módulos Go nativos** em 5 estágios. Cada módulo declara o que consome e produz; o planejador constrói um DAG de dependências automaticamente.

```
Estágio 0 — Reconhecimento Passivo
  subfinder · simplerecon · whois · dig · openssl · trufflehog · gitleaks

Estágio 1 — Sondagem Ativa
  dnsx · naabu · httpx · waybackurls · paramspider · takeover

Estágio 2 — Fingerprinting e Enriquecimento
  whatweb · uro · unfurl · testssl · corsy · arjun · sensitive · graphql

Estágio 3 — Crawling + Validação de URL
  katana → httpx-validate (filtro anti-soft-404)

Estágio 4 — Varredura de Vulnerabilidades
  nuclei · kxss · dalfox · wpscan · ssti · openredirect · verbtamper · jwtaudit
```

Os módulos nativos usam o pacote público [`blackhorn-modules`](https://github.com/DonatoReis/blackhorn-modules) (`v0.1.0`). Eles executam no mesmo processo, sem binário separado, aparecem na seção **Módulos Nativos** e participam do mesmo DAG arrastável, política de dependências, gates e fluxo de contexto das ferramentas externas.

### Motor Anti-Soft-404

BLACKHORN inclui um sistema de redução de falsos positivos em três camadas para URLs históricas:

1. **Filtro Estágio 1** — `httpx` descarta endpoints com títulos de soft-404 ou corpos quase vazios antes de entrarem no contexto
2. **Filtro Estágio 3** — `katana` descarta respostas não-200 e corpos soft-404 dos resultados de crawling inline
3. **Módulo `httpx-validate`** — uma segunda passagem dedicada do httpx que valida todas as URLs históricas/rastreadas antes que os módulos de ataque sejam executados

### Relatórios

Exporte em 7 formatos diretamente pela interface:

| Formato | Uso |
|---------|-----|
| **HTML** | Relatório interativo completo com estilos embutidos |
| **PDF** | Versão imprimível para executivos |
| **JSON** | Achados legíveis por máquina para integrações |
| **CSV** | Importação em planilhas para rastreamento |
| **Markdown** | Relatórios compatíveis com Git, com diff |
| **SARIF** | GitHub Code Scanning / integração com IDEs |
| **ZIP de Evidências** | Pacote bruto de evidências de requisição/resposta |

Tipos de relatório **Técnico** e **Executivo** são suportados.

### Outros Destaques

- **Atualização automática** — manifestos de atualização assinados (ed25519), download e instalação no app
- **Pontuação de confiança** — cada achado recebe uma pontuação de confiança da máquina antes de ser exibido
- **Log de decisão** — cada decisão de pular/descartar emitida pelo pipeline é registrada e visualizável ao vivo
- **Camada de observabilidade** — métricas por módulo, contagem de ativos, taxas de achados
- **Pontuação de risco** — pontuação de risco no estilo CVSS agregada (0–10) por escaneamento
- **Política de escopo** — defina domínios permitidos e CIDRs bloqueados; todos os módulos respeitam
- **Limitação de taxa** — limites de taxa globais e por perfil previnem DoS acidental
- **Detecção de DNS curinga** — módulos de permutação ficam conservadores quando `*.dominio` resolve qualquer coisa
- **Paleta de comandos** — navegação com foco em teclado (`⌘K` por padrão)
- **Modo foco** — visão de escaneamento em tela cheia com interface mínima
- **Atalhos de teclado personalizados** — totalmente remapeáveis via configurações

---

## Arquitetura

```
┌─────────────────────────────────────────────────────────┐
│                   App Desktop BLACKHORN                  │
│                                                         │
│  ┌──────────────┐    IPC/SSE     ┌──────────────────┐  │
│  │  React 19 UI │◄──────────────►│   Shell Tauri v2 │  │
│  │  (TypeScript)│                │     (Rust)       │  │
│  └──────────────┘                └────────┬─────────┘  │
│                                           │ spawn       │
└───────────────────────────────────────────┼─────────────┘
                                            │
                          ┌─────────────────▼──────────────┐
                          │         orbit-core (Go)         │
                          │                                 │
                          │  API HTTP (roteador chi)        │
                          │  ┌─────────────────────────┐   │
                          │  │        Planejador        │   │
                          │  │  Constrói DAG de módulos │   │
                          │  │  a partir do alvo+perfil │   │
                          │  └───────────┬─────────────┘   │
                          │              │                  │
                          │  ┌───────────▼─────────────┐   │
                          │  │        Executor          │   │
                          │  │  Executa estágios em     │   │
                          │  │  ordem, alimenta contexto│   │
                          │  │  entre módulos           │   │
                          │  └───────────┬─────────────┘   │
                          │              │                  │
                          │  ┌───────────▼─────────────┐   │
                          │  │  Módulos (29+ wrappers)  │   │
                          │  │  subfinder, httpx,       │   │
                          │  │  nuclei, katana ...      │   │
                          │  └───────────┬─────────────┘   │
                          │              │                  │
                          │  ┌───────────▼─────────────┐   │
                          │  │  Risco · Confiança ·     │   │
                          │  │  Relatórios · Evidências │   │
                          │  │  Banco SQLite            │   │
                          │  └─────────────────────────┘   │
                          └─────────────────────────────────┘
```

### Stack Tecnológico

| Camada | Tecnologia |
|--------|-----------|
| Shell desktop | Tauri v2 (Rust) |
| Frontend | React 19, TypeScript, Vite 8, Zustand |
| Core backend | Go 1.26 |
| Roteador HTTP | chi v5 |
| Banco de dados | SQLite (via `mattn/go-sqlite3`) |
| IPC | Comandos Tauri + Server-Sent Events |
| Atualizações | Tauri Updater v2 + assinaturas ed25519 |
| Build | Cargo + toolchain Go + Vite |

---

## Requisitos

### Ferramentas de Execução

| Ferramenta | Usada por |
|------------|-----------|
| [subfinder](https://github.com/projectdiscovery/subfinder) | Descoberta de subdomínios |
| [dnsx](https://github.com/projectdiscovery/dnsx) | Resolução e sondagem DNS |
| [httpx](https://github.com/projectdiscovery/httpx) | Sondagem web e validação |
| [naabu](https://github.com/projectdiscovery/naabu) | Varredura de portas |
| [nuclei](https://github.com/projectdiscovery/nuclei) | Detecção de vulnerabilidades |
| [katana](https://github.com/projectdiscovery/katana) | Rastreamento web |
| [waybackurls](https://github.com/tomnomnom/waybackurls) | Descoberta de URLs históricas |
| [dalfox](https://github.com/hahwul/dalfox) | Varredura XSS |
| [kxss](https://github.com/tomnomnom/hacks/tree/master/kxss) | Detecção de XSS refletido |
| [wpscan](https://github.com/wpscanteam/wpscan) | Auditoria WordPress |
| [testssl.sh](https://github.com/drwetter/testssl.sh) | Auditoria TLS |
| [whatweb](https://github.com/urbanadventurer/WhatWeb) | Fingerprinting web |
| [trufflehog](https://github.com/trufflesecurity/trufflehog) | Detecção de segredos |
| [gitleaks](https://github.com/gitleaks/gitleaks) | Varredura de segredos Git |
| [corsy](https://github.com/s0md3v/Corsy) | Configurações incorretas de CORS |
| [arjun](https://github.com/s0md3v/Arjun) | Descoberta de parâmetros HTTP |
| [uro](https://github.com/s0md3v/uro) | Deduplicação de URLs |
| [unfurl](https://github.com/tomnomnom/unfurl) | Análise de URLs |
| [simplerecon](https://github.com/storenth/simplerecon) | Framework de reconhecimento |
| [paramspider](https://github.com/devanshbatham/ParamSpider) | Descoberta de parâmetros |

A tela **Ferramentas** do BLACKHORN mostra quais ferramentas estão instaladas e permite instalar as ausentes com um clique.

### Dependências de Build

- [Go 1.26.4+](https://golang.org/dl/)
- [Node.js 20.19+](https://nodejs.org)
- [Rust + Cargo](https://rustup.rs/) (stable)
- [Tauri CLI v2](https://tauri.app/start/prerequisites/) (`npm install -g @tauri-apps/cli`)

---

## Instalação

### Download (Recomendado)

Instaladores pré-compilados estão disponíveis na página de [Releases](https://github.com/DonatoReis/blackhorn/releases).

O último instalador publicado é o **BLACKHORN v0.1.7**. O branch `main` atual contém trabalhos mais recentes de abertura do código e integração dos módulos nativos, que entrarão na próxima release do app.

| Plataforma | Arquivo |
|------------|---------|
| macOS (Apple Silicon) | `BLACKHORN_0.x.x_aarch64.dmg` |

As releases públicas atuais publicam somente artefatos macOS Apple Silicon (`darwin-aarch64`): instalador DMG, `BLACKHORN.app.tar.gz`, `BLACKHORN.app.tar.gz.sig`, `latest.json` e `sha256.txt`. Pacotes macOS Intel e Linux ainda não são publicados pelo workflow de release; compile a partir do código-fonte se precisar desses alvos.

### Compilar a Partir do Código-Fonte

```bash
# 1. Clone o repositório
git clone https://github.com/DonatoReis/blackhorn.git
cd blackhorn

# 2. Instale as dependências Node.js
npm install

# 3. Compile o binário Go core
npm run core:build          # macOS Apple Silicon
npm run core:build:linux    # Linux x86_64

# 4. Compile e empacote o app desktop localmente
npm run app:build

# O instalador estará em: src-tauri/target/release/bundle/
```

### Modo de Desenvolvimento

```bash
# Compile o core + inicie o Tauri dev com hot-reload
npm run dev:full

# Ou separadamente:
npm run core:build    # compile o binário Go uma vez
npm run tauri dev     # inicie o servidor de desenvolvimento Tauri
```

---

## Atualizações

O BLACKHORN inclui um atualizador automático assinado. Quando uma nova versão está disponível, a tela de Diagnósticos pode verificar o manifesto e o botão **Instalar Atualização** baixa o pacote verificado, aplica e reinicia o BLACKHORN.

As atualizações são assinadas com chaves **ed25519**. A chave pública está embutida no build; o binário recusa qualquer atualização que falhe na verificação de assinatura.

A release atual `v0.1.7` publica `latest.json`, `BLACKHORN.app.tar.gz`, `BLACKHORN.app.tar.gz.sig`, DMG Apple Silicon e `sha256.txt` via GitHub Releases e espelha o canal de updater no Cloudflare R2 público. Builds antigos assinados com outra chave pública ainda precisam instalar o DMG `v0.1.4` uma vez para iniciar a cadeia atual de updates assinados.

O repositório de código-fonte é público. O auto-update para usuários finais continua desacoplado da visibilidade do GitHub porque usa o manifest e o artefato públicos do R2 por HTTPS.

## Não lançado — `main` atual

- Projeto publicado sob licença MIT com políticas de contribuição, segurança e conduta.
- [`blackhorn-modules`](https://github.com/DonatoReis/blackhorn-modules) publicado como módulo Go público separado.
- 122 módulos nativos integrados ao planejador, política de dependências, Registro de Ferramentas e Scan Plan arrastável.
- CI passou a validar wrappers gerados e secrets no repositório.

## v0.1.7

- Versão sincronizada entre package metadata, Tauri, Cargo, frontend e orbit-core.
- Distribuição assinada do updater mantida pelo Cloudflare R2 público.
- Visual do DNS Analyzer refinado e i18n preservado nos cinco idiomas.
- Builds de release e compilação versionada do sidecar endurecidos.

Consulte [release-notes/BLACKHORN-0.1.7.md](release-notes/BLACKHORN-0.1.7.md) para os detalhes completos.

## v0.1.4

- Endpoint de produção do updater movido para `latest.json` público no Cloudflare R2.
- Workflow de release publica assets assinados, DMG e checksums no bucket R2.
- Usuários finais recebem updates por HTTPS público sem abrir o repositório.
- Documentação, checks e auditoria passam a validar o canal R2.

## v0.1.3

- Versão exibida sincronizada no rodapé, Tauri, Cargo e Core Health.
- orbit-core compilado com a versão do app via build centralizado.
- Verificação de release privada pelo GitHub Actions usando `GITHUB_TOKEN`.
- Artefatos assinados e manifest do updater regenerados para `v0.1.3`.

---

## Gates de Qualidade

```bash
npm run core:quality  # recall do planejador + latência p95/p99 + alocações/memória
npm run ipc:bench     # orçamento de payload IPC JSON
npm run core:bench    # microbenchmarks Go para caminhos quentes
npm run check         # TypeScript strict + ESLint
```

---

## Segurança

O BLACKHORN é uma ferramenta de segurança — sua própria segurança importa.

- **Aplicação de escopo**: todos os módulos verificam a `ScopePolicy` antes de enviar requisições; alvos fora do escopo são bloqueados no nível do executor
- **Assinatura de atualizações**: cada artefato de atualização é verificado contra uma chave pública ed25519 embutida; atualizações adulteradas ou não assinadas são rejeitadas
- **Sem telemetria**: o BLACKHORN não envia dados de escaneamento, achados ou métricas de uso para servidores externos
- **Local primeiro**: todos os dados são armazenados em um banco SQLite local; nada sai da sua máquina a menos que você exporte explicitamente

Para reportar uma vulnerabilidade, abra um [GitHub Security Advisory](https://github.com/DonatoReis/blackhorn/security/advisories/new) — não abra uma issue pública.

---

## Contribuindo

Pull requests são bem-vindos. Para mudanças significativas, abra uma issue primeiro para discutir a abordagem.

### Diretrizes

- Mantenha os módulos autocontidos: um arquivo Go por wrapper de ferramenta
- Todo novo módulo precisa de pelo menos um teste em `_test.go`
- Execute `npm run typecheck` e `npm run core:test` antes de enviar
- Siga o estilo de código existente
- Mensagens de commit: modo imperativo, tempo presente (`Add katana timeout option`)

---

## Licença

BLACKHORN é software open source licenciado sob a [Licença MIT](LICENSE).

Ferramentas e bibliotecas de terceiros permanecem sujeitas às respectivas licenças. Consulte [CONTRIBUTING.md](CONTRIBUTING.md) e [SECURITY.md](SECURITY.md) antes de contribuir.

---

<div align="center">

Construído para profissionais de segurança autorizados.

**[Releases](https://github.com/DonatoReis/blackhorn/releases) · [Issues](https://github.com/DonatoReis/blackhorn/issues) · [Segurança](https://github.com/DonatoReis/blackhorn/security)**

</div>
