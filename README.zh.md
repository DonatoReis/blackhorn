<div align="center">

<br/>

<img src="docs/BLACKHORN.svg" alt="BLACKHORN" width="520"/>

<br/><br/>

[English](README.md) · [Português (BR)](README.pt-BR.md) · [Español](README.es.md) · [Русский](README.ru.md) · **中文**

<br/>

</div>

---

## 概述

BLACKHORN 是一款**桌面安全编排平台**，将行业标准的攻击性工具串联成单一连贯的流水线——从被动侦察到深度漏洞扫描——无需任何手动集成代码。

您只需选择目标和扫描配置文件，BLACKHORN 即可完成其余工作：构建执行计划、按正确顺序运行每个工具、关联发现、评估风险并生成专业的渗透测试报告。全部在本地运行，对速率限制和扫描范围拥有完全控制权。

> **仅限授权使用。** BLACKHORN 在执行任何主动扫描之前，要求明确确认授权。对您不拥有或未获得书面许可的目标进行攻击性扫描，在大多数司法管辖区是违法的。

---

## 截图

<div align="center">
<table>
<tr>
<td align="center"><b>目标输入 & 扫描配置文件</b></td>
<td align="center"><b>执行计划 — 模块 DAG</b></td>
</tr>
<tr>
<td align="center"><img src="docs/screenshots/home.png" width="420" alt="Target Input"/></td>
<td align="center"><img src="docs/screenshots/target.png" width="420" alt="Scan Plan"/></td>
</tr>
</table>
</div>

---

## 功能特性

### 扫描配置文件

| 配置文件 | 强度 | 描述 |
|----------|------|------|
| `passive` | ◼ 被动 | DNS、WHOIS、证书、Wayback——无主动请求 |
| `stealth` | ◼ 被动 | 与被动相同，更低的痕迹 |
| `fast` | ◼◼ 安全主动 | 快速 HTTP 探测 + 端口扫描 |
| `safe_active` | ◼◼ 安全主动 | 无侵入性探针的完整侦察 |
| `standard` | ◼◼◼ 标准 | 完整流水线：侦察 → 爬取 → 漏洞扫描 |
| `deep` | ◼◼◼◼ 激进 | 所有模块，最大深度 |
| `aggressive` | ◼◼◼◼ 激进 | Deep + 无速率限制上限——需要审批 |

### 模块流水线

BLACKHORN 在 5 个阶段中编排 **29+ 外部安全工具**和 **122 个内置 Go 模块**。每个模块声明其消耗和产生的数据；规划器自动构建依赖关系 DAG。

```
阶段 0 — 被动侦察
  subfinder · simplerecon · whois · dig · openssl · trufflehog · gitleaks

阶段 1 — 主动探测
  dnsx · naabu · httpx · waybackurls · paramspider · takeover

阶段 2 — 指纹识别与信息丰富
  whatweb · uro · unfurl · testssl · corsy · arjun · sensitive · graphql

阶段 3 — 爬取 + URL 验证
  katana → httpx-validate（anti-soft-404 过滤器）

阶段 4 — 漏洞扫描
  nuclei · kxss · dalfox · wpscan · ssti · openredirect · verbtamper · jwtaudit
```

内置模块使用公开的 [`blackhorn-modules`](https://github.com/DonatoReis/blackhorn-modules) 包（`v0.1.0`）。它们在进程内运行，无需独立二进制文件，在界面中显示为**原生模块**，并与外部工具共享同一个可拖拽 DAG、依赖策略、gates 和上下文流。

### Anti-Soft-404 引擎

BLACKHORN 为历史 URL 提供三层误报减少系统：

1. **阶段 1 过滤器** — `httpx` 在进入上下文之前丢弃具有 soft-404 标题或几乎为空的正文的端点
2. **阶段 3 过滤器** — `katana` 从内联爬取结果中丢弃非 200 响应和 soft-404 正文
3. **`httpx-validate` 模块** — 专用的第二次 httpx 扫描，在攻击模块运行之前验证所有历史/爬取的 URL

### 报告

直接从界面导出 7 种格式：

| 格式 | 用途 |
|------|------|
| **HTML** | 带嵌入样式的完整交互式报告 |
| **PDF** | 面向管理层的可打印版本 |
| **JSON** | 可机器读取的发现，用于集成 |
| **CSV** | 用于跟踪的电子表格导入 |
| **Markdown** | 与 Git 兼容的可差异化报告 |
| **SARIF** | GitHub Code Scanning / IDE 集成 |
| **证据 ZIP** | 原始请求/响应证据包 |

支持**技术**和**执行**两种报告类型。

### 其他亮点

- **自动更新** — 签名更新清单（ed25519），应用内下载和安装
- **置信度评分** — 每个发现在显示前都会获得机器置信度评分
- **决策日志** — 流水线发出的每个跳过/丢弃决策都被记录并可实时查看
- **可观测性层** — 每个模块的指标、资产计数、发现率
- **风险评分** — 每次扫描的聚合 CVSS 风格风险评分（0–10）
- **范围策略** — 定义允许的域名和封锁的 CIDR；所有模块都遵守
- **速率限制** — 全局和每配置文件速率上限防止意外 DoS
- **通配符 DNS 检测** — 当 `*.domain` 解析为任何内容时，置换模块变得保守
- **命令面板** — 以键盘为中心的导航（默认 `⌘K`）
- **专注模式** — 最小 Chrome 的全屏扫描视图
- **自定义键盘快捷键** — 通过设置完全可重新绑定

---

## 架构

### 技术栈

| 层级 | 技术 |
|------|------|
| 桌面外壳 | Tauri v2 (Rust) |
| 前端 | React 19, TypeScript, Vite 8, Zustand |
| 后端核心 | Go 1.26 |
| HTTP 路由器 | chi v5 |
| 数据库 | SQLite (via `mattn/go-sqlite3`) |
| IPC | Tauri 命令 + Server-Sent Events |
| 更新 | Tauri Updater v2 + ed25519 签名 |
| 构建 | Cargo + Go 工具链 + Vite |

---

## 系统要求

### 运行时工具

| 工具 | 用途 |
|------|------|
| [subfinder](https://github.com/projectdiscovery/subfinder) | 子域名发现 |
| [dnsx](https://github.com/projectdiscovery/dnsx) | DNS 解析与探测 |
| [httpx](https://github.com/projectdiscovery/httpx) | Web 探测与验证 |
| [naabu](https://github.com/projectdiscovery/naabu) | 端口扫描 |
| [nuclei](https://github.com/projectdiscovery/nuclei) | 漏洞检测 |
| [katana](https://github.com/projectdiscovery/katana) | Web 爬取 |
| [waybackurls](https://github.com/tomnomnom/waybackurls) | 历史 URL 发现 |
| [dalfox](https://github.com/hahwul/dalfox) | XSS 扫描 |
| [kxss](https://github.com/tomnomnom/hacks/tree/master/kxss) | 反射型 XSS 检测 |
| [wpscan](https://github.com/wpscanteam/wpscan) | WordPress 审计 |
| [testssl.sh](https://github.com/drwetter/testssl.sh) | TLS 审计 |
| [whatweb](https://github.com/urbanadventurer/WhatWeb) | Web 指纹识别 |
| [trufflehog](https://github.com/trufflesecurity/trufflehog) | 密钥检测 |
| [gitleaks](https://github.com/gitleaks/gitleaks) | Git 密钥扫描 |
| [corsy](https://github.com/s0md3v/Corsy) | CORS 错误配置 |
| [arjun](https://github.com/s0md3v/Arjun) | HTTP 参数发现 |
| [uro](https://github.com/s0md3v/uro) | URL 去重 |
| [unfurl](https://github.com/tomnomnom/unfurl) | URL 解析 |
| [simplerecon](https://github.com/storenth/simplerecon) | 侦察框架 |
| [paramspider](https://github.com/devanshbatham/ParamSpider) | 参数发现 |

BLACKHORN 的**工具**界面显示已安装的工具，并允许一键安装缺少的工具。

### 构建依赖

- [Go 1.26.4+](https://golang.org/dl/)
- [Node.js 20.19+](https://nodejs.org)
- [Rust + Cargo](https://rustup.rs/) (stable)
- [Tauri CLI v2](https://tauri.app/start/prerequisites/) (`npm install -g @tauri-apps/cli`)

---

## 安装

### 下载（推荐）

预构建安装程序可在 [Releases](https://github.com/DonatoReis/blackhorn/releases) 页面获取。

最新发布的安装程序是 **BLACKHORN v0.1.7**。当前 `main` 分支包含更新的开源治理和原生模块集成工作，这些内容将在下一个应用版本中发布。

| 平台 | 文件 |
|------|------|
| macOS (Apple Silicon) | `BLACKHORN_0.x.x_aarch64.dmg` |

当前公开 release 只发布 macOS Apple Silicon (`darwin-aarch64`) 工件：DMG 安装器、`BLACKHORN.app.tar.gz`、`BLACKHORN.app.tar.gz.sig`、`latest.json` 和 `sha256.txt`。macOS Intel 和 Linux 包尚未由 release workflow 发布；如需这些目标，请从源代码构建。

### 从源代码构建

```bash
# 1. 克隆仓库
git clone https://github.com/DonatoReis/blackhorn.git
cd blackhorn

# 2. 安装 Node.js 依赖
npm install

# 3. 构建 Go core 二进制文件
npm run core:build          # macOS Apple Silicon
npm run core:build:linux    # Linux x86_64

# 4. 在本地构建并打包桌面应用
npm run app:build

# 安装程序将位于: src-tauri/target/release/bundle/
```

### 开发模式

```bash
# 构建 core + 启动带热重载的 Tauri dev
npm run dev:full

# 或分别执行:
npm run core:build    # 构建一次 Go 二进制文件
npm run tauri dev     # 启动 Tauri 开发服务器
```

---

## 更新

BLACKHORN 包含已签名的自动更新器。当前版本 `v0.1.7` 通过 GitHub Releases 发布 `latest.json`、`BLACKHORN.app.tar.gz`、`BLACKHORN.app.tar.gz.sig`、Apple Silicon DMG 和 `sha256.txt`，并将 updater 通道镜像到公开的 Cloudflare R2。

如果旧版本使用了不同的更新公钥签名，仍需先手动安装一次 `v0.1.4` DMG，之后才能进入当前签名更新链。

源代码仓库现已公开。面向最终用户的自动更新仍与 GitHub 可见性解耦，因为它使用公开的 R2 HTTPS manifest 和 artifact。

### 未发布 — 当前 `main`

- 项目以 MIT 许可证公开，并提供贡献、安全和行为规范。
- [`blackhorn-modules`](https://github.com/DonatoReis/blackhorn-modules) 作为独立的公开 Go 模块发布。
- 122 个原生模块已集成到规划器、依赖策略、工具注册表和可拖拽 Scan Plan。
- CI 会验证生成的 wrappers 和仓库 secrets。

### v0.1.7

- package metadata、Tauri、Cargo、frontend 和 orbit-core 的版本已同步。
- 签名 updater 继续通过公开 Cloudflare R2 分发。
- 优化 DNS Analyzer 视觉效果，并保持五种语言的 i18n。
- 加固 release builds 和带版本的 sidecar 构建。

完整详情请参阅 [release-notes/BLACKHORN-0.1.7.md](release-notes/BLACKHORN-0.1.7.md)。

### v0.1.4

- 生产 updater endpoint 已迁移到公开 Cloudflare R2 `latest.json`。
- Release workflow 会将签名 assets、DMG 和 checksums 发布到 R2 bucket。
- 最终用户可通过公开 HTTPS 获取更新，无需公开仓库。
- 文档、checks 和审计现在会验证 R2 通道。

### v0.1.3

- 页脚、Tauri、Cargo 和 Core Health 中显示的版本已同步。
- orbit-core 通过集中构建脚本注入应用版本。
- GitHub Actions 可通过 `GITHUB_TOKEN` 验证私有 Release assets。
- 已为 `v0.1.3` 重新生成签名 artifacts 和 updater manifest。

---

## 安全性

BLACKHORN 是一款安全工具——其自身的安全性同样重要。

- **范围执行**：所有模块在发送请求之前检查 `ScopePolicy`；超出范围的目标在执行器级别被阻止
- **更新签名**：每个更新工件都针对嵌入的 ed25519 公钥进行验证；篡改或未签名的更新被拒绝
- **无遥测**：BLACKHORN 不向外部服务器发送任何扫描数据、发现或使用指标
- **本地优先**：所有数据存储在本地 SQLite 数据库中；除非您明确导出，否则没有任何内容离开您的机器

如需报告漏洞，请开启 [GitHub Security Advisory](https://github.com/DonatoReis/blackhorn/security/advisories/new)——不要开启公开 issue。

---

## 贡献

欢迎提交 Pull Request。对于重大更改，请先开启 issue 讨论方案。

### 指南

- 保持模块自包含：每个工具包装器一个 Go 文件
- 每个新模块至少需要在 `_test.go` 中有一个测试
- 提交前运行 `npm run typecheck` 和 `npm run core:test`
- 遵循现有代码风格
- 提交信息：祈使语气，现在时态（`Add katana timeout option`）

---

## 许可证

BLACKHORN 是基于 [MIT 许可证](LICENSE) 的开源软件。

第三方工具和库仍受各自许可证约束。贡献前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 和 [SECURITY.md](SECURITY.md)。

---

<div align="center">

为授权安全专业人员构建。

**[Releases](https://github.com/DonatoReis/blackhorn/releases) · [Issues](https://github.com/DonatoReis/blackhorn/issues) · [安全](https://github.com/DonatoReis/blackhorn/security)**

</div>
