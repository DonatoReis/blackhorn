<div align="center">

<br/>

<img src="docs/BLACKHORN.svg" alt="BLACKHORN" width="520"/>

<br/><br/>

[English](README.md) · [Português (BR)](README.pt-BR.md) · **Español** · [Русский](README.ru.md) · [中文](README.zh.md)

<br/>

</div>

---

## Descripción General

BLACKHORN es un **orquestador de seguridad de escritorio** que encadena herramientas ofensivas estándar de la industria en un único pipeline coherente — desde el reconocimiento pasivo hasta el escaneo profundo de vulnerabilidades — sin ningún código de integración manual.

Tú eliges un objetivo, un perfil de escaneo, y BLACKHORN hace el resto: construye un plan de ejecución, ejecuta cada herramienta en el orden correcto, correlaciona los hallazgos, puntúa el riesgo y genera un informe profesional de pentest. Todo localmente, con control total sobre límites de tasa y alcance.

> **Solo para uso autorizado.** BLACKHORN requiere confirmación explícita de autorización antes de ejecutar cualquier escaneo activo. El escaneo ofensivo contra objetivos que no posees o para los que no tienes permiso escrito es ilegal en la mayoría de las jurisdicciones.

---

## Capturas de Pantalla

<div align="center">
<table>
<tr>
<td align="center"><b>Entrada de Objetivo & Perfiles de Escaneo</b></td>
<td align="center"><b>Plan de Ejecución — DAG de Módulos</b></td>
</tr>
<tr>
<td align="center"><img src="docs/screenshots/home.png" width="420" alt="Target Input"/></td>
<td align="center"><img src="docs/screenshots/target.png" width="420" alt="Scan Plan"/></td>
</tr>
</table>
</div>

---

## Funcionalidades

### Perfiles de Escaneo

| Perfil | Intensidad | Descripción |
|--------|------------|-------------|
| `passive` | ◼ Pasivo | DNS, WHOIS, certificados, Wayback — sin solicitudes activas |
| `stealth` | ◼ Pasivo | Igual al pasivo, menor huella |
| `fast` | ◼◼ Activo Seguro | Sondeo HTTP rápido + escaneo de puertos |
| `safe_active` | ◼◼ Activo Seguro | Reconocimiento completo sin sondas intrusivas |
| `standard` | ◼◼◼ Estándar | Pipeline completo: recon → crawl → escaneo de vulnerabilidades |
| `deep` | ◼◼◼◼ Agresivo | Todos los módulos, profundidad máxima |
| `aggressive` | ◼◼◼◼ Agresivo | Deep + sin límites de tasa — requiere aprobación |

### Pipeline de Módulos

BLACKHORN orquesta **29+ herramientas de seguridad externas** y **122 módulos Go integrados** en 5 etapas. Cada módulo declara qué consume y produce; el planificador construye un DAG de dependencias automáticamente.

```
Etapa 0 — Reconocimiento Pasivo
  subfinder · simplerecon · whois · dig · openssl · trufflehog · gitleaks

Etapa 1 — Sondeo Activo
  dnsx · naabu · httpx · waybackurls · paramspider · takeover

Etapa 2 — Fingerprinting y Enriquecimiento
  whatweb · uro · unfurl · testssl · corsy · arjun · sensitive · graphql

Etapa 3 — Crawling + Validación de URL
  katana → httpx-validate (filtro anti-soft-404)

Etapa 4 — Escaneo de Vulnerabilidades
  nuclei · kxss · dalfox · wpscan · ssti · openredirect · verbtamper · jwtaudit
```

Los módulos integrados usan el paquete público [`blackhorn-modules`](https://github.com/DonatoReis/blackhorn-modules) (`v0.1.0`). Se ejecutan dentro del proceso, sin binario separado, aparecen como **Módulos Nativos** y participan en el mismo DAG arrastrable, política de dependencias, gates y flujo de contexto que las herramientas externas.

### Motor Anti-Soft-404

BLACKHORN incluye un sistema de reducción de falsos positivos en tres capas para URLs históricas:

1. **Filtro Etapa 1** — `httpx` descarta endpoints con títulos de soft-404 o cuerpos casi vacíos antes de que entren al contexto
2. **Filtro Etapa 3** — `katana` descarta respuestas no-200 y cuerpos soft-404 de los resultados de crawling inline
3. **Módulo `httpx-validate`** — un segundo pase dedicado de httpx que valida todas las URLs históricas/rastreadas antes de que se ejecuten los módulos de ataque

### Informes

Exporta en 7 formatos directamente desde la interfaz:

| Formato | Uso |
|---------|-----|
| **HTML** | Informe interactivo completo con estilos integrados |
| **PDF** | Versión imprimible para ejecutivos |
| **JSON** | Hallazgos legibles por máquina para integraciones |
| **CSV** | Importación en hojas de cálculo para seguimiento |
| **Markdown** | Informes compatibles con Git |
| **SARIF** | GitHub Code Scanning / integración con IDEs |
| **ZIP de Evidencias** | Paquete bruto de evidencias de solicitud/respuesta |

Se admiten tipos de informe **Técnico** y **Ejecutivo**.

### Otros Aspectos Destacados

- **Actualizador automático** — manifiestos de actualización firmados (ed25519), descarga e instalación en la app
- **Puntuación de confianza** — cada hallazgo recibe una puntuación de confianza de la máquina antes de mostrarse
- **Registro de decisiones** — cada decisión de omitir/descartar emitida por el pipeline se registra y es visualizable en vivo
- **Capa de observabilidad** — métricas por módulo, conteos de activos, tasas de hallazgos
- **Puntuación de riesgo** — puntuación de riesgo estilo CVSS agregada (0–10) por escaneo
- **Política de alcance** — define dominios permitidos y CIDRs bloqueados; todos los módulos lo respetan
- **Limitación de tasa** — límites de tasa globales y por perfil previenen DoS accidental
- **Detección de DNS comodín** — los módulos de permutación se vuelven conservadores cuando `*.dominio` resuelve cualquier cosa
- **Paleta de comandos** — navegación centrada en teclado (`⌘K` por defecto)
- **Modo enfoque** — vista de escaneo a pantalla completa con interfaz mínima
- **Atajos de teclado personalizados** — totalmente reasignables desde la configuración

---

## Arquitectura

### Stack Tecnológico

| Capa | Tecnología |
|------|-----------|
| Shell de escritorio | Tauri v2 (Rust) |
| Frontend | React 19, TypeScript, Vite 8, Zustand |
| Core backend | Go 1.26 |
| Enrutador HTTP | chi v5 |
| Base de datos | SQLite (via `mattn/go-sqlite3`) |
| IPC | Comandos Tauri + Server-Sent Events |
| Actualizaciones | Tauri Updater v2 + firmas ed25519 |
| Build | Cargo + toolchain Go + Vite |

---

## Requisitos

### Herramientas de Ejecución

| Herramienta | Usada por |
|-------------|-----------|
| [subfinder](https://github.com/projectdiscovery/subfinder) | Descubrimiento de subdominios |
| [dnsx](https://github.com/projectdiscovery/dnsx) | Resolución y sondeo DNS |
| [httpx](https://github.com/projectdiscovery/httpx) | Sondeo web y validación |
| [naabu](https://github.com/projectdiscovery/naabu) | Escaneo de puertos |
| [nuclei](https://github.com/projectdiscovery/nuclei) | Detección de vulnerabilidades |
| [katana](https://github.com/projectdiscovery/katana) | Rastreo web |
| [waybackurls](https://github.com/tomnomnom/waybackurls) | Descubrimiento de URLs históricas |
| [dalfox](https://github.com/hahwul/dalfox) | Escaneo XSS |
| [kxss](https://github.com/tomnomnom/hacks/tree/master/kxss) | Detección de XSS reflejado |
| [wpscan](https://github.com/wpscanteam/wpscan) | Auditoría WordPress |
| [testssl.sh](https://github.com/drwetter/testssl.sh) | Auditoría TLS |
| [whatweb](https://github.com/urbanadventurer/WhatWeb) | Fingerprinting web |
| [trufflehog](https://github.com/trufflesecurity/trufflehog) | Detección de secretos |
| [gitleaks](https://github.com/gitleaks/gitleaks) | Escaneo de secretos Git |
| [corsy](https://github.com/s0md3v/Corsy) | Configuraciones incorrectas de CORS |
| [arjun](https://github.com/s0md3v/Arjun) | Descubrimiento de parámetros HTTP |
| [uro](https://github.com/s0md3v/uro) | Deduplicación de URLs |
| [unfurl](https://github.com/tomnomnom/unfurl) | Análisis de URLs |
| [simplerecon](https://github.com/storenth/simplerecon) | Framework de reconocimiento |
| [paramspider](https://github.com/devanshbatham/ParamSpider) | Descubrimiento de parámetros |

La pantalla **Herramientas** de BLACKHORN muestra qué herramientas están instaladas y permite instalar las faltantes con un clic.

### Dependencias de Build

- [Go 1.26.4+](https://golang.org/dl/)
- [Node.js 20.19+](https://nodejs.org)
- [Rust + Cargo](https://rustup.rs/) (stable)
- [Tauri CLI v2](https://tauri.app/start/prerequisites/) (`npm install -g @tauri-apps/cli`)

---

## Instalación

### Descarga (Recomendado)

Los instaladores precompilados están disponibles en la página de [Releases](https://github.com/DonatoReis/blackhorn/releases).

El último instalador publicado es **BLACKHORN v0.1.7**. La rama `main` actual contiene trabajo más reciente de código abierto e integración de módulos nativos que se publicará en la próxima versión de la app.

| Plataforma | Archivo |
|------------|---------|
| macOS (Apple Silicon) | `BLACKHORN_0.x.x_aarch64.dmg` |

Las releases públicas actuales publican solo artefactos macOS Apple Silicon (`darwin-aarch64`): instalador DMG, `BLACKHORN.app.tar.gz`, `BLACKHORN.app.tar.gz.sig`, `latest.json` y `sha256.txt`. Los paquetes macOS Intel y Linux todavía no se publican en el workflow de release; compílalos desde el código fuente si necesitas esos targets.

### Compilar desde el Código Fuente

```bash
# 1. Clona el repositorio
git clone https://github.com/DonatoReis/blackhorn.git
cd blackhorn

# 2. Instala las dependencias de Node.js
npm install

# 3. Compila el binario Go core
npm run core:build          # macOS Apple Silicon
npm run core:build:linux    # Linux x86_64

# 4. Compila y empaqueta la app de escritorio localmente
npm run app:build

# El instalador estará en: src-tauri/target/release/bundle/
```

### Modo de Desarrollo

```bash
# Compila el core + inicia Tauri dev con hot-reload
npm run dev:full

# O por separado:
npm run core:build    # compila el binario Go una vez
npm run tauri dev     # inicia el servidor de desarrollo Tauri
```

---

## Actualizaciones

BLACKHORN incluye un actualizador automático firmado. La versión actual `v0.1.7` publica `latest.json`, `BLACKHORN.app.tar.gz`, `BLACKHORN.app.tar.gz.sig`, DMG Apple Silicon y `sha256.txt` mediante GitHub Releases y replica el canal del updater en Cloudflare R2 público.

Las compilaciones antiguas firmadas con otra clave pública aún deben instalar el DMG `v0.1.4` una vez para iniciar la cadena actual de actualizaciones firmadas.

El repositorio de código fuente es público. Las actualizaciones automáticas siguen desacopladas de la visibilidad de GitHub porque usan el manifest y el artefacto públicos de R2 por HTTPS.

### No publicado — `main` actual

- Proyecto publicado bajo licencia MIT con políticas de contribución, seguridad y conducta.
- [`blackhorn-modules`](https://github.com/DonatoReis/blackhorn-modules) publicado como módulo Go público independiente.
- 122 módulos nativos integrados en el planificador, política de dependencias, registro de herramientas y Scan Plan arrastrable.
- CI valida wrappers generados y secrets del repositorio.

### v0.1.7

- Versión sincronizada entre package metadata, Tauri, Cargo, frontend y orbit-core.
- Distribución firmada del updater mantenida mediante Cloudflare R2 público.
- Visual del DNS Analyzer refinado e i18n preservado en los cinco idiomas.
- Builds de release y compilación versionada del sidecar reforzados.

Consulta [release-notes/BLACKHORN-0.1.7.md](release-notes/BLACKHORN-0.1.7.md) para todos los detalles.

### v0.1.4

- Endpoint de producción del updater movido al `latest.json` público de Cloudflare R2.
- Workflow de release publica assets firmados, DMG y checksums en el bucket R2.
- Los usuarios finales reciben actualizaciones por HTTPS público sin abrir el repositorio.
- Documentación, checks y auditoría validan el canal R2.

### v0.1.3

- Versión mostrada sincronizada en footer, Tauri, Cargo y Core Health.
- orbit-core compilado con la versión de la app mediante build centralizado.
- Verificación de releases privadas en GitHub Actions usando `GITHUB_TOKEN`.
- Artefactos firmados y manifest del updater regenerados para `v0.1.3`.

---

## Seguridad

BLACKHORN es una herramienta de seguridad — su propia seguridad importa.

- **Aplicación de alcance**: todos los módulos verifican la `ScopePolicy` antes de enviar solicitudes; los objetivos fuera de alcance son bloqueados a nivel del executor
- **Firma de actualizaciones**: cada artefacto de actualización se verifica contra una clave pública ed25519 integrada; las actualizaciones adulteradas o no firmadas son rechazadas
- **Sin telemetría**: BLACKHORN no envía datos de escaneo, hallazgos ni métricas de uso a servidores externos
- **Local primero**: todos los datos se almacenan en una base de datos SQLite local; nada sale de tu máquina a menos que lo exportes explícitamente

Para reportar una vulnerabilidad, abre un [GitHub Security Advisory](https://github.com/DonatoReis/blackhorn/security/advisories/new) — no abras un issue público.

---

## Contribuir

Los pull requests son bienvenidos. Para cambios significativos, abre un issue primero para discutir el enfoque.

### Directrices

- Mantén los módulos autocontenidos: un archivo Go por wrapper de herramienta
- Cada nuevo módulo necesita al menos un test en `_test.go`
- Ejecuta `npm run typecheck` y `npm run core:test` antes de enviar
- Sigue el estilo de código existente
- Mensajes de commit: modo imperativo, tiempo presente (`Add katana timeout option`)

---

## Licencia

BLACKHORN es software de código abierto bajo la [Licencia MIT](LICENSE).

Las herramientas y bibliotecas de terceros permanecen sujetas a sus respectivas licencias. Consulta [CONTRIBUTING.md](CONTRIBUTING.md) y [SECURITY.md](SECURITY.md) antes de contribuir.

---

<div align="center">

Construido para profesionales de seguridad autorizados.

**[Releases](https://github.com/DonatoReis/blackhorn/releases) · [Issues](https://github.com/DonatoReis/blackhorn/issues) · [Seguridad](https://github.com/DonatoReis/blackhorn/security)**

</div>
