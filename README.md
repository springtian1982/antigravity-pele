# Pele Diagrams (`pele-diagrams` / `agy-pele`)

[![License: MIT](https://img.shields.io/badge/License-MIT-205ea6.svg)](LICENSE)
[![Version: 1.0.0](https://img.shields.io/badge/Version-1.0.0-0969da.svg)](package.json)
[![Platform: Windows & Linux](https://img.shields.io/badge/Platform-Windows%20%7C%20Linux-24837b.svg)](docs/user-guide/getting-started.md)
[![Engine: Obsidian Pele v1.13.0](https://img.shields.io/badge/Engine-Obsidian%20Pele%201.13.0-5e409d.svg)](https://github.com/obsidianmd/pele)
[![Diagram Types: 33](https://img.shields.io/badge/Diagram%20Types-33%20Supported-bc5215.svg)](docs/user-guide/diagram-types.md)
[![Runtime: Node >=20 / agy-node](https://img.shields.io/badge/Runtime-Node%20%3E%3D20%20%7C%20agy--node-66800b.svg)](docs/user-guide/getting-started.md)

基于 Obsidian 开源零依赖渲染引擎 [**`obsidianmd/pele`**](https://github.com/obsidianmd/pele) 构建的跨平台（**Windows & Linux**）**SEP-1865 MCP Apps** 图表平台、Google Antigravity 插件与命令行工具（`v1.0.0`，向后兼容原 `antigravity-pele` / `agy-pele` 别名）。核心链路 **100% 离线、`<1ms` 同步确定性 SVG、零 Chromium、零外部 CDN、零 API Key**。

[核心特性](#项目背景与核心价值) · [快速安装](#快速安装windows--linux-开箱即用) · [四大交互表面](#基本使用方式四大表面与可选-ai-协同) · [文档中心](docs/README.md) · [致敬 Obsidian Pele](#致敬与鸣谢obsidian-pele) · [开源协议](#开源协议与署名说明) · [商标声明](#商标与非官方声明)

---

## 项目背景与核心价值

Google Antigravity 原生内置的 Markdown Mermaid 预览仅覆盖约 6 种基础图表类型。借助 [**Obsidian Pele**](https://github.com/obsidianmd/pele)，`pele-diagrams` 将完整、高速、可交互且跨宿主的图表工作流引入 Antigravity Desktop、SEP-1865 MCP Apps 客户端、项目仓库、CI 流水线与纯文本终端。

| 能力维度 | Antigravity 原生渲染 | Pele Diagrams (`pele-diagrams v1.0.0`) |
| :--- | :--- | :--- |
| **支持图表类型** | 6 种基础类型（flowchart / sequence / class / state / er / xychart） | **33 种图表**（完整 23 种 Mermaid 12.1 + 10 种 Pele 扩展语法） |
| **渲染性能与依赖** | 依赖浏览器 DOM 测量或外部运行时 | **零 Chromium、零外部 CDN、零 API Key**，纯同步 `<1ms` 确定性 SVG |
| **主题色板** | 固定默认样式 | **5 族 11 变体**作用域 `--pele-*` 主题：`flexoki`、`gov`、`github`、`print-mono`、`host` |
| **MCP Apps 四表面** | 无跨宿主交互 UI | **SEP-1865 `ui://`**：内联卡片（`scrollable: false`，解锁 `10,000px`）、Pele Studio（`aux_pane`/`global`）、`.mmd` 文件编辑器（`file`）、无 UI 终端自动 Unicode/ASCII 降级 |
| **节点级联动与导出** | 静态预览 | **节点检查器（Node-to-Chat）**：点击节点高亮并回填上下文；SVG / 1x–3x PNG 导出；SHA-256 防冲突安全回写 |
| **终端、CI 与 Subagent** | 无独立 CLI 或架构代理 | `pele-diagrams` / `agy-pele` CLI（SVG/HTML/ASCII/Unicode/Kitty/iTerm2、`check --format github-actions`、`hook post-edit`、`templates/`）+ 零 Key **`agents/pele-architect.md`** |
| **可选隔离 AI 协同** | 无 | 独立懒加载 `dist/ai-cli.cjs`：`ai audit-drift`（`gemini-decision-2`）与 `ai from-image`（`gemini-4-*` 自修复），绝不污染离线核心 |

---

## 系统架构总览

```mermaid
flowchart LR
  Pele["obsidianmd/pele v1.13.0<br/>(33 种图表 + 5 族 CSS 变量)"]
  Pele --> MCP["MCP Apps 服务端<br/>(dist/mcp.cjs + mcp-worker.cjs)"]
  Pele --> UI["SEP-1865 单文件 UI<br/>(dist/ui/card, studio, file-viewer)"]
  Pele --> CLI["pele-diagrams / agy-pele CLI<br/>(dist/cli.cjs)"]
  Pele --> Preview["本地独立预览服务<br/>(src/preview/server.ts)"]

  MCP --> Card["1. 对话内联卡片<br/>(ui://pele/card.html)"]
  MCP --> Studio["2. Pele Studio 工作台<br/>(ui://pele/studio.html)"]
  MCP --> Viewer["3. .mmd/.mermaid 文件编辑器<br/>(ui://pele/file-viewer.html)"]
  MCP --> Term["4. 非 UI 终端自动降级<br/>(Unicode / ASCII 文本图)"]
  CLI --> Term2["SVG / HTML / ASCII / Unicode /<br/>Kitty / iTerm2 / CI 检查"]
  CLI -.->|"仅显式调用 ai 子命令时按需 require"| AI["隔离可选 dist/ai-cli.cjs<br/>(BYOK 原生 fetch)"]
```

---

## 快速安装（Windows & Linux 开箱即用）

仓库已包含预构建的单文件运行产物（`dist/` 与 `dist/ui/`），目标机器**无需执行编译或额外安装 Mermaid / Chromium**。启动垫片会自动探测系统 `node`，并在未全局安装 Node.js 时自动回退到 Antigravity 自带的 `agy-node` / `agy-node.exe`。

### Linux（bash / zsh）

```bash
git clone https://github.com/springtian1982/antigravity-pele.git
cd antigravity-pele
node scripts/install.mjs
```

安装脚本会自动完成两件事：
1. 将插件安装至 `~/.gemini/config/plugins/pele-diagrams`（保留 `antigravity-pele` 旧目录探测提示，可加 `--cleanup-legacy` 清理；并自动移除旧版遗留 `sidecars/` 目录）。
2. 创建 CLI 软链接 `~/.local/bin/pele-diagrams` 与向后兼容别名 `~/.local/bin/agy-pele`（请确保 `~/.local/bin` 已加入 `$PATH`）。

验证安装：

```bash
pele-diagrams --version
agy-pele --version
```

### Windows（PowerShell 或 CMD）

```powershell
git clone https://github.com/springtian1982/antigravity-pele.git
cd antigravity-pele
node scripts/install.mjs
```

安装脚本会自动完成：
1. 将插件安装至 `%USERPROFILE%\.gemini\config\plugins\pele-diagrams`。
2. 在 `%USERPROFILE%\.local\bin`（及存在时的 `%APPDATA%\npm`）生成 `pele-diagrams.cmd` / `.ps1` 与 `agy-pele.cmd` / `.ps1` 启动器。

验证安装：

```powershell
pele-diagrams --version
```

### 卸载

```bash
node scripts/install.mjs --uninstall
```

更多环境配置、无全局 `node` 时使用 `agy-node` 及 `PATH` 排障请见 [安装与快速上手指南](docs/user-guide/getting-started.md)。

---

## 基本使用方式（四大表面与可选 AI 协同）

### 1. SEP-1865 MCP Apps 四大交互表面

启用插件后，服务端会依据宿主是否声明 `io.modelcontextprotocol/ui` 扩展自动分流：

| 表面 | MCP 工具 / 触发方式 | Resource URI 与核心能力 |
| :--- | :--- | :--- |
| **1. 对话内联交互卡片** | `pele_render_card` | `ui://pele/card.html`（`scrollable: false`，解锁 `10,000px` 无裁切视口；视图/源码/分栏、5 族主题即时切换、缩放拖拽、节点拾取联动、SVG / 2x PNG 导出） |
| **2. Pele Studio 工作台** | `pele_open_studio`（兼容别名 `pele_open_in_studio`） | `ui://pele/studio.html`（挂载于 `aux_pane` 并隐藏浮窗输入栏，以及 `global` 侧栏入口；多图导航、`<1ms` 实时编辑、`300ms` 草稿防丢失、SHA-256 冲突对比与四道防线写回、1x/2x/3x PNG 导出） |
| **3. 独立文件编辑器** | `pele_file_viewer` | `ui://pele/file-viewer.html`（直接打开 `.mmd` / `.mermaid` 文件，支持通过 `resources/read` 加载及宿主 `resources/write` 安全保存） |
| **4. 纯终端优雅降级** | `agy` CLI / SSH 等无 UI 宿主 | 自动输出摘要与 Unicode/ASCII 字符画，零 HTML 标签污染 |

> **零 Key 架构测绘 Subagent**：插件内置只读子代理 `agents/pele-architect.md`（适配宿主模型 `Gemini Helium` / `Gemini 4 Hydrogen`，无需 API Key），可并行分析仓库结构并产出经 `pele_check_markdown` 校验且附带 `file:///...#Lxx` 源码锚点的架构图。

### 2. 三端内容路由策略（`rules/AGENTS.md` + `skills/pele-mermaid`）

| 载体表面 | 自动路由策略 | 支持图表范围 |
| :--- | :--- | :--- |
| **Chat 对话气泡** | 统一调用 `pele_render_card` 返回内联 MCP App 卡片（或终端 ASCII 降级） | 全部 33 种 |
| **会话 `.md` Artifact** | 调用 `pele_render_artifact_svg` 编译为亮暗自适应 `.svg` 图片嵌入 | 全部 33 种 |
| **项目仓库 `.md` 文档** | 23 类标准图使用 ```` ```mermaid ```` 保持 GitHub / GitLab / Obsidian 兼容；10 类 Pele 专属图使用 ```` ```mmd ```` 围栏 | 标准 Mermaid 12.1（23 种） |

> **双引擎视觉路由**：严谨工程逻辑图（33 类）始终默认使用离线确定性的 **`pele-diagrams`**；汇报封面、产品概念海报等非结构化美术排版需求可在 `skills/pele-mermaid/SKILL.md` 指引下按需路由至付费层 `gemini-nano-banana-3`（`svg_layering`）。

### 3. 跨平台命令行工具（`pele-diagrams` / `agy-pele`）

```bash
# 1. 渲染单个 .mmd 文件为 Flexoki 亮暗自适应 SVG
pele-diagrams render diagram.mmd -o diagram.svg

# 2. 通过管道输出终端 Unicode / ASCII 字符画（零浏览器、适合 SSH/CI）
cat flow.mmd | pele-diagrams render - -f unicode --width 80

# 3. 渲染独立交互 HTML 卡片（支持 5 族 11 变体主题，如 github-light / print-mono）
cat flow.mmd | pele-diagrams render - -f html -o card.html --theme github-light --height auto

# 4. 严格校验仓库 Markdown 并输出 GitHub Actions PR 注解
pele-diagrams check README.md docs/ --strict-mermaid --format github-actions

# 5. 从长文档批量提取所有图表为 SVG（并输出 manifest.json）
pele-diagrams extract docs/design.md -o ./assets/diagrams -f svg

# 6. 启动本地独立浏览器热重载预览工作台（基于零依赖 src/preview/server.ts）
pele-diagrams preview README.md --watch

# 7. 单文件快速编辑后校验（供可选 templates/workspace-hooks.json 调用）
pele-diagrams hook post-edit docs/design.md --strict-mermaid --soft

# 8. 原位升级历史 v0.1 旧版 pele-*.html 卡片（只读维护工具）
pele-diagrams upgrade-cards --dry-run
```

> **插件默认不带活跃 `hooks.json`**：为避免 Antigravity `v2.42.0` 的 `Needs review` 安全拦截提示，根包不携带活跃 Shell Hook；团队可按需从 `templates/` 复制 `workspace-hooks.json`、`github-actions-pele-check.yml` 或 `pre-commit-pele-check.sh`。

### 4. 可选隔离 AI 协同命令（BYOK，懒加载 `dist/ai-cli.cjs`）

仅在显式运行 `pele-diagrams ai` 子命令且配置 `GEMINI_API_KEY` 时才会懒加载 `dist/ai-cli.cjs`（基于 Node 20+ 原生 `fetch` + `Api-Revision: 2026-05-20`，核心产物零 `@google/genai`、零网络调用）：

```bash
# 架构图腐化审计（POST /v1beta/decisions, gemini-decision-2）
pele-diagrams ai audit-drift --since HEAD~1 --docs README.md docs/ --format github-actions

# 白板/草图转经 pele 校验的 Mermaid（POST /v1/interactions, 最多 2 轮状态化自修复）
pele-diagrams ai from-image whiteboard.png -o arch.svg --model gemini-4-hydrogen --thinking-level high
```

---

## 文档中心 (`docs/`)

面向**普通用户**和**开发者 / 贡献者**的完整文档位于 [`docs/`](docs/README.md)：

### 面向普通用户
- [安装与快速上手](docs/user-guide/getting-started.md) — Windows / Linux 安装、`agy-node` 回退、插件启用、`templates/` 与 `PATH` 配置
- [内联工作卡与 Pele Studio 使用指南](docs/user-guide/chat-and-studio.md) — MCP Apps 四表面、节点检查器、5 族主题、草稿防丢失与四道写回安全防线
- [`pele-diagrams` / `agy-pele` 命令行完全手册](docs/user-guide/cli-reference.md) — `render` / `check` / `hook` / `extract` / `preview` / `upgrade-cards` / `ai` 全参数与 CI 模板
- [33 种支持图表图鉴与语法速查](docs/user-guide/diagram-types.md) — 23 种 Mermaid 12.1 + 10 种 Pele 扩展语法全景参考

### 面向开发者与贡献者
- [系统架构与内部原理](docs/developer-guide/architecture.md) — SEP-1865 MCP Apps 架构、AST 节点映射、终端字符画引擎、独立预览服务、隔离 AI 契约与构建产物
- [本地开发、测试与贡献指南](docs/developer-guide/contributing.md) — 构建流水线、全套测试矩阵、`validate:staging` 严格校验、D1–D6 门禁与 PR 规范

---

## 致敬与鸣谢：Obsidian Pele

本项目能够诞生，首先要由衷致敬 **[Steph Ango (`@kepano`)](https://github.com/kepano)** 与 **[Obsidian](https://obsidian.md)** 团队，感谢他们打造并开源了极其优雅的图表渲染库 **[Obsidian Pele (`obsidianmd/pele`)](https://github.com/obsidianmd/pele)**（文档与演练场：**[pele.run](https://pele.run)**）以及 **[Flexoki](https://stephango.com/flexoki)** 配色体系：

- **零依赖同步渲染哲学**：Pele 摆脱了传统渲染器对重型浏览器 DOM 布局的依赖，在 Node.js 与轻量 WebView 中都能以 `<1ms` 输出高质量 SVG，使 CLI、MCP Server、单文件 UI 与终端字符画共享完全一致的渲染内核。
- **CSS 变量驱动的暖墨色彩**：依托 Pele 原生的 `--pele-*` 变量架构，图表可以在无需重绘 SVG 的前提下在 5 族 11 变体主题间平滑切换。
- **丰富的表达力扩展**：在完整兼容 Mermaid 12.1（23 类标准图表）的同时，Pele 原生拓展了 `swimlane-beta`、`agentflow-beta`、`railroad-ebnf-beta`、`venn-beta`、`cynefin-beta`、`ishikawa`、`wardley-beta`、`treeView-beta`、`usecase-beta` 与 `eventmodeling` 共 10 种工程与架构表达图谱。

> 再次向 `obsidianmd/pele` 作者 [`@kepano`](https://github.com/kepano) 致以诚挚敬意！如果你喜欢本插件的渲染效果，欢迎前往 [https://github.com/obsidianmd/pele](https://github.com/obsidianmd/pele) 为上游项目点亮 Star。

---

## 开源协议与署名说明

本项目采用标准 **[MIT License](LICENSE)** 开源发布：

```text
Copyright (c) 2026 springtian <springtian@gmail.com>
```

- **自由使用、修改与商用**：个人、社区与商业机构均可免费使用、复制、修改、合并、发布、分发、再许可或销售本软件的副本。
- **软件副本与衍生分发的署名要求**：在分发包含本软件全部或实质性部分的副本、安装包或修改后的衍生代码时，须保留原作者版权与署名声明（`Copyright (c) 2026 springtian <springtian@gmail.com>`）及 [LICENSE](LICENSE) 许可全文（具体授权条款与免责边界以英文 [LICENSE](LICENSE) 原文为准）。
- **渲染输出物归属**：用户使用 `pele-diagrams` / `agy-pele` 生成导出的 `.svg`、`.png` 等图表文件属于用户自己的内容资产，不受本软件许可证限制。
- **第三方开源组件声明**：预构建运行产物（`dist/` 与 `dist/ui/`）均已在文件头嵌入 SPDX 版权注释，并随附完整的第三方许可证文本（含 `obsidianmd/pele`、`Lucide Icons`、`@modelcontextprotocol/ext-apps`、`@standard-schema/spec` 与 `zod`），详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

---

## 商标与非官方声明

`pele-diagrams`（原 `antigravity-pele` / `agy-pele`）是由社区开发者独立发起并维护的第三方开源插件与命令行工具，与 **Google LLC**（Google Antigravity）、**Dynalist Inc.**（Obsidian / Pele）及 **Mermaid Chart** 无任何官方隶属、合作、赞助或背书关系。

文中提及的所有产品名称、商标与品牌标识（包括 Google Antigravity、Obsidian、Pele、Flexoki、GitHub、Mermaid 等）均归其各自合法权利人所有，在本仓库中仅用于指代兼容生态与致谢上游开源组件。
