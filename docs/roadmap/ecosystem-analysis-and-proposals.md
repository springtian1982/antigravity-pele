# 生态调研、平台演进分析与演进提议（2026-12）

> **文档日期**：2026-12-19  
> **基准版本**：`antigravity-pele v0.1.0`（引擎 `obsidianmd/pele v1.13.0`）  
> **关联设计文档**：[下一代架构升级设计蓝图（v0.2 → v1.0）](architecture-v2-upgrade-design.md)

本文档完整归档截至 **2026 年 12 月 19 日** 对本项目目的与架构意图的复盘、Google Antigravity 平台近期演进（App `v2.42.0` / CLI `v1.5.30` / IDE `v2.10.0` / SDK `v0.1.24` / Gemini Helium）、Gemini Developer API 最新规范（SDK `>= 3.8.0`），以及同类开源生态项目的横向调研与四项战略演进提议。

---

## 1. 本项目目的、核心意图与 `v0.1.0` 现状审计

### 1.1 项目要解决的核心问题

`antigravity-pele`（建仓于 2026 年 11 月中旬，当前版本 `v0.1.0`）源于两个具体的工程痛点：

1. **宿主原生图表能力有限且静态**：Google Antigravity 内置 Markdown 预览仅支持约 6 种基础 Mermaid 图表（`flowchart`、`sequence`、`class`、`state`、`er`、`xychart`），缺少甘特图、思维导图、时间线、C4、架构图及工程扩展图谱，也不具备缩放、竖版长图展开、主题切换、高分辨率导出与源码安全写回能力。
2. **传统开源方案依赖过重**：社区常见方案捆绑 Puppeteer / Playwright / Chromium 无头浏览器（数百 MB 体积、秒级冷启动）或依赖公网渲染服务（如 `mermaid.ink`），不适合离线、内网及高频实时编辑场景。

### 1.2 核心架构意图：“单一确定性内核，驱动四端形态与三面分流”

| 架构支柱 | `v0.1.0` 实现模块 | 核心意图与价值 |
| :--- | :--- | :--- |
| **零依赖亚毫秒渲染内核** | `src/core/renderer.ts` + `obsidianmd/pele v1.13.0` | 无浏览器 DOM 测量依赖，纯同步 `<1ms` 输出确定性 SVG，覆盖 **33 种图表**（23 种标准 Mermaid 12.1 + 10 种 Pele 扩展） |
| **作用域隔离主题引擎** | `src/core/palette.ts` | 通过 `--pele-*` 变量封装 **Flexoki 暖墨** 与 **Gov Clean 政务清爽** 两套浅/深/自动色板，绝不污染宿主 `:root`，独立 `.svg` 支持媒体查询自适应反色 |
| **三端差异化自动路由** | `rules/AGENTS.md` + `skills/pele-mermaid/SKILL.md` | **Chat 气泡**调用 `pele_render_card` 内联交互 HTML 工作卡；**会话 `.md` Artifact** 调用 `pele_render_artifact_svg` 编译自适应 `.svg`；**仓库 `.md` 文档**保留原生 ```` ```mermaid ```` 围栏并用 `pele_check_markdown --strict-mermaid` 校验兼容性与精确行号 |
| **四道安全写回防线** | `src/sidecar/server.ts` + `src/core/markdown.ts` + `src/core/platform.ts` | 1) `fs.realpathSync` 根目录遏制；2) 落盘前 `renderDiagram()` 语法校验（`400`）；3) 16 位 SHA-256 乐观并发锁（`409 HASH_CONFLICT`）；4) 保留原始 EOL/缩进并同目录原子 `renameSync` |
| **免编译跨平台开箱即用** | `dist/` + `bin/agy-pele*` + `src/mcp/index.ts` | 预构建单文件产物，启动垫片自动探测系统 `node` 并回退 `agy-node`；MCP 外壳与 Worker 分离，监听 `mtimeMs` 原地热重载 |
| **历史产物无损升级** | `src/core/upgrader.ts` | 通过 `agy-pele upgrade-cards` 将旧版 `pele-*.html` 卡片升级到自适应高度与全屏工具栏版本 |

### 1.3 对照 2026 年 12 月平台能力的 `v0.1.0` 架构局限

结合 Antigravity 近期演进与源代码现状（如 `src/mcp/worker.ts`、`src/core/card.ts`、`src/core/studio-store.ts`、`plugin.json`、`mcp_config.json`），当前版本存在五类结构性制约：

1. **内联视口截断与跳转割裂**：`<agent-embed>` 外层对话视口被宿主限制在约 `500px`，竖版长图虽有 `height: "auto"`，仍须在对话中附加 `fullHeightLink` 跳往右侧面板才能完整观看。
2. **会话目录文件膨胀与维护负担**：每次 `pele_render_card` 均向 `brain/<conv-id>/` 写入自包含 `pele-*.html` 文件；交互运行时升级后必须依赖 `agy-pele upgrade-cards` 批量修补历史文件。
3. **重耦合的常驻 Sidecar 守护进程**：Pele Studio 依赖 `sidecars/pele_studio/` 目录及专有 `sidecar_sdk`，无法复用到 Claude Desktop、VS Code Copilot 等其他 MCP 客户端，也增加了跨平台进程生命周期维护成本。
4. **缺少纯终端字符画输出与 `.mmd` 原生打开接管**：在 SSH 或 `agy` CLI 纯终端场景缺乏 Unicode/ASCII 拓扑预览；点击工作区 `.mmd` / `.mermaid` 文件也尚无可视化分栏编辑器接管。
5. **插件规范与 Marketplace 品牌合规缺口**：
   - `mcp_config.json` 使用相对路径 `"dist/mcp.cjs"`，未采用 `${PLUGIN_ROOT}` 规范变量；
   - `src/core/platform.ts` 中状态存储默认位于 `sidecar_data/antigravity-pele/pele_studio`，未迁入插件升级持久化目录 `${PLUGIN_DATA}`；
   - `plugin.json` 缺少 `$schema`、`license`、`keywords`，且 `name`（`antigravity-pele`）与 `displayName`（`Antigravity Pele`）以 `"Antigravity"` 开头，不符合官方 Marketplace 命名规范。

> **现状基线校验结果（2026-12-19 实测勘误，见 [ADR-002](EXECUTION_DECISION_LOG.md)）**：上游 `obsidianmd/pele` 的 npm `latest` 仍为 **`1.13.0`**（发布于 2026-10-31）；`npm run typecheck` 通过。但对仓库根目录实测 `agy plugin validate .` 存在 **1 条基线告警**（`mcp_config.json` 中服务名 `"antigravity-pele"` 导致工具前缀 `"mcp_antigravity-pele_antigravity-pele_"` 长达 **38 字符**，超出 26 字符建议阈值 / 64 字符总上限），因此 `agy plugin validate --strict --json .` 实际返回退出码 `1`（将在 P1 / Wave 1 通过更名为 `pele-diagrams` 与短键 `"pele"` 将前缀缩至 23 字符予以根治，详见 [ADR-001](EXECUTION_DECISION_LOG.md)）。

---

## 2. Antigravity 近期关键演进分析（2026.11 中旬 → 2026.12.19）

自本项目 `v0.1.0` 发布以来，Antigravity 各端已迭代至 **App `v2.42.0`**（2026-12-17）、**CLI `v1.5.30`**（2026-12-12）、**IDE `v2.10.0`**（2026-12-04）、**VS Code 扩展 `v1.14.0`**（2026-11-30）、**Python SDK `v0.1.24`**（2026-11-16），并上线 **`Gemini Helium`**（2026-12-18）。其中三项演进直接影响本项目路线图。

### 2.1 `MCP Apps`（`io.modelcontextprotocol/ui` / SEP-1865）正式落地（App `v2.34.0+`）

Antigravity 现已完整实现开放标准 [MCP Apps (`modelcontextprotocol/ext-apps`)](https://github.com/modelcontextprotocol/ext-apps) 并扩展了 `com.google.antigravity/ui` 挂载能力。MCP 工具可通过 `_meta.ui.resourceUri` 指向同服务器的 `ui://` 资源（MIME `text/html;profile=mcp-app`，上限 `10 MiB`，每次打开动态读取，**不写入会话轨迹存储**）。

#### 四大宿主表面与关键规则

| 表面类型 | 声明方式（工具 `_meta`） | 宿主行为与核心限制 | 对 `antigravity-pele` 的重构价值 |
| :--- | :--- | :--- | :--- |
| **Chat 内联视图** | `_meta.ui.resourceUri`（**不可**同时附带 `aux_pane`/`global`） | 默认上限 `800px`（若 `100ms` 内无 `size-changed` 则回退 `150px`）；在资源 `_meta["com.google.antigravity/ui"].scrollable` 设为 `false` 时，**内联上限直接放宽至 `10,000px`** | 彻底消除 `<agent-embed>` 的 `~500px` 截断与 `brain/` HTML 碎片；不再需要 `upgrade-cards` |
| **右侧工作台 (`aux_pane`)** | `entrypoints: [{ type: "aux_pane", title, hideFloatingComposer }]` | Agent 完结调用后自动在侧栏打开或原地更新；侧栏 `+` 菜单手动打开传 `{}`；`hideFloatingComposer: true` 可隐藏底部浮动输入框 | **可替代常驻 `sidecars/` HTTP 后台与专有 `sidecar_sdk`**，同时避免底部控制栏被遮挡 |
| **左侧全屏页 (`global`)** | `entrypoints: [{ type: "global", title }]` | 从左侧边栏 **Plugins** 全宽打开，手动启动传 `{}`；无会话上下文，省略 `message` 与 `updateModelContext` 能力 | 为复杂大型架构图与多文件检查提供全屏独立工作台 |
| **自定义文件查看器 (`file`)** | `entrypoints: [{ type: "file", title, extensions: [".mmd", ".mermaid"] }]` | **对模型始终隐藏**；打开匹配文件时传入不透明 URI `antigravity-file://<uuid>/<name>`；通过 iframe `resources/read` 读取（最大 `10 MiB`）与 `com.google.antigravity/resources/write` 回写本地文件 | 实现点击工作区 `.mmd` / `.mermaid` 即进入分栏实时编辑与保存 |

#### 双向宿主桥接与非 UI 退化特性

- **内部工具隔离**：`_meta.ui.visibility: ["app"]` 可将保存、拉取大对象等内部 RPC 对 GUI 客户端的模型隐藏；**但需警惕 `agy` CLI 的已知差异**：CLI 连接 `/mcp` 时忽略 `_meta.ui.visibility`，会把所有工具暴露给模型，因此内部工具必须在命名与描述中显式标识 `[App-Internal RPC]`。
- **核心桥接 API**：
  - `app.callServerTool()`：仅允许调用同服务器且对 app 可见的工具；注意宿主文档注明单个视图并发上限（参考范围 `4` 路并发，应在前端桥接层做队列/防抖控制），关闭即中止且宿主**不发送** `ui/resource-teardown`，须即时持久化编辑草稿。
  - `app.updateModelContext()`：用户主动交互后，可将结构化上下文（支持 `_meta["com.google.antigravity/ui"].label` 展示友好胶囊标题）附加到用户下一条消息。
  - `app.sendMessage()`：向当前会话发送文本消息；配合 `_meta["com.google.antigravity/message"].target = "new"` 可在同一项目新建后台会话。
  - `com.google.antigravity/toggle-aux-pane`：传入 `{ tabType: "fileView", uri: "file:///..." }` 或 `browserView` 打开侧栏标签（其他宿主返回 `-32601`，需优雅降级）。
  - `onhostcontextchanged`：同步 `theme`、`styles.variables`（`--color-background-*`、`--color-text-*`、`--color-border-*`、`--color-ring-*`、`--font-sans`）及 `containerDimensions.maxHeight`。
- **轨迹体积红线**：保存在轨迹步骤上的 `CallToolResult` 上限为 **`1 MiB`**，超限后前端仅能收到工具输入参数，超大 SVG/数据集须改为通过 app-only 工具分块拉取。
- **沙盒与 CSP**：每次加载在独立隔离 iframe 中运行，无持久化 `localStorage` / `IndexedDB` / cookies；默认 `default-src 'none'`（允许内联脚本样式与 `data:` / `blob:` 媒体）。

### 2.2 插件规范 1.1.0、`agy plugin` CLI 与 Marketplace 治理（`v2.39.0`–`v2.42.0`）

1. **标准化清单与多工具共存**：支持官方 JSON Schema（`https://antigravity.google/schemas/v1/plugin.json`）及 **Agent Plugins 1.1.0**（`v2.39.0`）；允许将 Antigravity 专属清单放在 `.antigravity-plugin/plugin.json`，与 `.claude-plugin/plugin.json`、`.cursor-plugin/plugin.json` 同仓共存。
2. **标准路径变量**：
   - `${PLUGIN_ROOT}`：只读插件安装目录（自动导出环境变量 `PLUGIN_ROOT`），更新插件时会被整体替换；
   - `${PLUGIN_DATA}`：持久化可写插件数据目录（自动导出 `PLUGIN_DATA`），升级不丢失用户状态与偏好。
3. **Hook 安全审核机制（`v2.42.0`）**：含本地 Shell `hooks.json` 的暂停插件会显示 `Needs review` 徽章，且启用前弹出 Hook 命令确认框。因此通用插件应尽量**避免默认捆绑活跃 Shell Hook**，改以可选工作区模板或 CLI 子命令提供。
4. **CLI 与桌面端状态同步**：`agy plugin validate --strict`、`agy plugin install`、`agy plugin list` 与桌面 App 实时同步；CLI `v1.5.30` 还为官方/组织托管插件增强了内建 Python 运行时回退。
5. **Marketplace 生态空白与命名红线**：
   - 2026 年 12 月 Marketplace 新增了大量合作伙伴插件（如 `Graphify`、`Subframe`、`Obsidian`、`Stitch Design` 等），但截至 2026-12-19 检索 `mermaid` / `diagram` / `excalidraw` 相关条目仍为 **0**，存在明确的首发卡位窗口。
   - **品牌命名红线**：官方发布规范要求 `name` 与 `displayName` 代表产品自身，**严禁以 `"Antigravity"`、`"Gemini"`、`"Claude"` 或 `"Cursor"` 开头**。

### 2.3 模型矩阵、编排与桌面端 UX 演进

- **Gemini 4 全系 + `Gemini Helium`（2026-12-18 首发）**：
  - `Gemini 4 Carbon` / `Gemini 4 Neon`（付费计划前沿推理，`Neon` 支持 `Extra` / `xhigh`）；
  - `Gemini 4 Hydrogen`（全计划可用，已成为 Python SDK `v0.1.24` 的新默认模型）；
  - **`Gemini Helium`**（2026-12-18 全计划上线，支持 `Low`/`Medium`/`High`(默认)/`Extra`，面向快速聚焦执行、**并行 Subagent 提速**以及 **Orchestrator 执行器**深度优化）。
- **Orchestrator 双阶段模式**：成为日常研发推荐默认，同一回合内自动由规划模型与执行模型交接。
- **桌面交互与 BYOK 能力**：
  - 本地 **Conversation Forking**（含 Fork 到新 Git Worktree 并排对比，`v2.39.0`）；
  - **Personal Gemini API Keys（BYOK）**（`v2.39.0`，个人账号可在 Settings > Models > API Keys 配置自有 Gemini Developer API Key）；
  - 内联交互组件支持选中文本 **`Add to Chat`** 引用（`v2.41.1`）；
  - 全屏灯箱与侧栏文件/产物图片支持**触控板光标锚定捏合缩放与双指平移**（`v2.42.0`）。

---

## 3. Gemini API 核心内容与代际变化（SDK `>= 3.8.0`）

Gemini Developer API 已全面从无状态的 `generateContent` 转向状态化 Agentic 的 **`Interactions API`** 与专用多模态/决策端点。

### 3.1 `Interactions API`（`v1` 稳定版）成为默认主干

- **SDK 版本要求**：Python `google-genai >= 3.8.0`、JS/TS `@google/genai >= 3.8.0`（默认 `v1`；旧包 `google-generativeai`、`@google/generative-ai` 已废弃）。REST 需携带 `Api-Revision: 2026-05-20` 头（SDK `>= 2.0.0` 自动注入）。
- **状态化与统一输出结构**：`client.interactions.create()` 替代 `generate_content()`；默认 `store=True`（付费保留 55 天，免费保留 1 天），通过 `previous_interaction_id` 接续多轮上下文；输出结构统一为 `interaction.steps` 并提供 `output_text` / `output_image` / `output_audio` 快捷属性，流式采用 SSE `step.delta` 事件。
- **Gemini 4 统一 1M 窗口与参数变更**：
  - 输入、思考、输出共享 `1,048,576` Token 窗口；超过 `65,536` 输出可通过 `background=True` 开启 **Long Decode** 后台异步执行与轮询。
  - **废弃参数**：Gemini 4 与 3.5 Flash-Lite 移除 `temperature`、`top_p`、`top_k` 与 `thinking_budget`，统一采用离散 `thinking_level`（`low` / `medium` / `high` / `xhigh`，注意 Carbon 最高 `high`，Hydrogen 与 Neon 禁用 `minimal`）。

### 3.2 Managed Agents（`v1beta`）与文件系统原生定制

- **Antigravity Managed Agent**（`antigravity-preview-09-2026`）：Google 托管 Linux 沙盒编码 Agent（默认 `gemini-4-hydrogen`，可切换 `gemini-4-neon` / `gemini-4-carbon`），需 `api_version="v1beta"` 与 `environment="remote"`。
- **Deep Research**：`deep-research-preview-04-2026` 与 `deep-research-max-preview-04-2026`（均须 `background=True`）。
- **Skill 可移植性红利**：支持通过 `client.agents.create()` 挂载 Git 仓库并直接识别沙盒中的 **`AGENTS.md`** 与 **`.agents/skills/`**——符合 Antigravity 规范的技能与 CLI 产物可平滑复用到云端 API Agent。

### 3.3 专用端点与 2026 年 12 月模型换代清单

| 能力域 | 当前推荐模型 / 端点 | 关键规格与变化（对比旧版） | 与本项目协同点 |
| :--- | :--- | :--- | :--- |
| **通用推理与多模态** | `gemini-4-carbon` / `gemini-4-neon` / `gemini-4-hydrogen` / `gemini-3.5-flash-lite` | 1M 共享窗口；`gemini-4-argon`（12/15）、`gemini-2.5-*`（12/01）已弃用并自动转路由；`gemini-1.5/2.0` 已关停 | 图片/白板转 Pele Mermaid、`pele-architect` Subagent 代码测绘 |
| **图像与分层 SVG** | `gemini-nano-banana-3`（`v1beta`，付费层） | `1K`–`8K`、原生透明 PNG（`background="transparent"`）、3–6 层分解、硬遮罩编辑、超分，以及 **`image_config.task="svg_layering"`**（单轮返回可编辑 `<text>`/`<g>` 分层 SVG + PNG 预览）；须省略 `max_output_tokens`，超时 `>= 300s` | 双引擎路由：概念插画/汇报封面交由 Nano Banana 3 分层 SVG，严谨拓扑图留给 Pele |
| **校准决策与批量评审** | `gemini-decision-2`（`POST /v1beta/decisions`） | `262k` 输入 / **`0` 输出 Token**，\$0.10 / 1M 输入 Token；单次并发评估 1–1,000 个独立 `noul`（`[0, 1]`）、`choice` 或 `score`（聚类 `confidence`）问题（与 `decision-1` 阈值不直接兼容） | **低成本自动化架构图腐化审计（Architecture Drift Check）**：批量比对 Git diff 与文档图表 |
| **语音转写 / TTS / 音乐 / 视频 / 交互世界** | `gemini-transcribe-1`、`gemini-3.8-flash-tts`、`lyria-4`、`gemini-omni-1.2-flash`、`models/genie-4`、`gemini-4-live`、`gemini-embedding-2` | `transcribe-1` 支持单次 8h / 降价 37%；`lyria-4` 支持多轮单轨编辑（`lyria-realtime-exp` 已于 12/15 关停无替换）；`omni-1.2-flash` 替代 `veo-*`；`genie-4` 走 `interactions.connect()` | 非核心主干，但表明未来文档解说/演示导出具备多模态扩展空间 |

---

## 4. 类似开源项目调研与横向对标

```mermaid
quadrantChart
    title "AI Diagram-as-Code & MCP Ecosystem Positioning"
    x-axis "Heavy Runtime (Browser/Binary)" --> "Zero-DOM Lightweight (<1ms)"
    y-axis "Static Output / Text Only" --> "Inline Interactive MCP App UI"
    quadrant-1 "Strategic Target (Next-Gen Pele)"
    quadrant-2 "Interactive App Pioneers"
    quadrant-3 "Traditional MCP Servers"
    quadrant-4 "Fast Lightweight Engines"
    "antigravity-pele v0.1": [0.85, 0.56]
    "pele-diagrams v1.0 (Target)": [0.92, 0.90]
    "obsidianmd/pele (lib)": [0.95, 0.16]
    "beautiful-mermaid": [0.88, 0.24]
    "jgraph/drawio-mcp": [0.32, 0.84]
    "excalidraw-mcp": [0.38, 0.80]
    "hustcc/mcp-mermaid": [0.24, 0.22]
    "claude-mermaid": [0.20, 0.36]
    "d2mcp / kroki-mcp": [0.16, 0.18]
```

### 4.1 详细能力矩阵对比

| 项目 / 仓库 | 渲染引擎与运行依赖 | 支持图表类型 | AI 客户端交互形态 | 核心亮点 | 相比 `antigravity-pele` 的不足 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`antigravity-pele`**（本项目 `v0.1.0`） | `obsidianmd/pele v1.13.0`（零依赖、`<1ms` 同步 SVG） | **33 种**（23 标准 Mermaid 12.1 + 10 扩展） | `<agent-embed>` 工作卡 + Antigravity Sidecar + CLI | 极速离线确定性布局、双套 CSS 变量主题、三面分流路由、SHA-256 防冲突回写 | 尚未接入跨宿主 `MCP Apps (ui://)`；内联受 `<agent-embed>` 高度裁切；无终端 ASCII 输出 |
| **`lukilabs/beautiful-mermaid`**（Craft） | 自研纯 TS 零 DOM 同步引擎 | 仅 **6 种**（Flowchart / State / Sequence / Class / ER / XY） | JS/Swift 库与 CLI（社区衍生轻量 MCP） | **SVG + 终端 ASCII/Unicode 字符画双输出**；15+ 内置主题并兼容 Shiki / VS Code 主题 | 缺失 27 种图表（甘特/思维导图/C4/架构/泳道/AgentFlow 等）；无 Studio 写回与严格校验闭环 |
| **`hustcc/mcp-mermaid`** | Puppeteer / 无头浏览器或 `mermaid.ink` | ~22 种标准 Mermaid | 静态 `svg` / `base64` / URL | 通用 MCP 接入简单，支持基础校验与背景配置 | 重度依赖 Chromium 或外网；冷启动慢；无内联交互 UI、无行号映射与回写 |
| **`peng-shawn/mermaid-mcp-server`** | Puppeteer / 无头浏览器 | ~22 种标准 Mermaid | 本地 PNG / SVG 文件 | 参数简洁，适合纯图片输出工作流 | 同上（无头浏览器体积与启动开销大），无实时编辑工作台 |
| **`veelenga/claude-mermaid`** | 无头渲染 + 本地浏览器预览 | ~22 种标准 Mermaid | 外部浏览器热重载预览 | 针对 Claude Code 优化实时预览与 Artifact 模式 | 仍需跳出聊天窗口，无内联交互卡片与 `.md` 乐观锁回写 |
| **`jgraph/drawio-mcp`**（Draw.io 官方） | Draw.io Web 引擎（远程或工具服务） | 自由架构 / 流程图（支持导入 Mermaid） | **MCP App (`ui://`)** 内联画布 + 跳转编辑器 | 率先落地 `ext-apps`；输出**原生可拖拽编辑的 `.drawio` 元素** | `.drawio` XML 不利于 Git PR 文本审查与 GitHub Markdown 原生渲染 |
| **`excalidraw/excalidraw-mcp`** & **`yctimlin/mcp_excalidraw`** | Excalidraw Canvas / 本地 WebSocket | 手绘架构草图、线框图、白板 | **MCP App (`ext-apps`)** 流式镜头画布 / 实时白板 | 视觉亲和力强，支持流式绘制、镜头跟随与元素级 CRUD | 偏自由草图，不擅长严谨规范图谱（EBNF、ER、甘特、序列、GitGraph）及文档内嵌 |
| **`i2y/d2mcp`** / **`h0rv/d2-mcp`** | D2 Go 二进制（Dagre / ELK） | D2 声明式架构图 | 静态 SVG / PNG / PDF | ELK 布局在超大型拓扑连线避让上能力出色 | 需安装外部 Go 二进制；不被 GitHub Markdown 原生渲染；无内联 UI |
| **`kroki-mcp`** | Kroki API / Docker 容器 | 20+ 种 DSL（PlantUML / Graphviz / WaveDrom 等） | 静态图片输出 | 单端点统一调度大量历史图谱 DSL | 强依赖外网 API 或自建容器集群；无编辑与源码安全写回 |

### 4.2 三项关键调研洞察

1. **显著的生态空白**：`obsidianmd/pele` 在社区认可度极高，但截至 2026 年 12 月，**几乎没有其他开源项目将其封装为完整的 MCP Server / MCP App 工作流**；同时 Antigravity Marketplace 内尚无任何 `mermaid` / `diagram` 插件。
2. **协议全面汇流 `MCP Apps (ui://)`**：行业标杆（`drawio-mcp`、`excalidraw-mcp`）与主流客户端（Antigravity、Claude Desktop、VS Code GitHub Copilot、Goose）已统一收敛至 SEP-1865。率先用 `pele` 落地标准 MCP App，将同时占据“最快渲染引擎”与“最轻跨宿主交互卡”两个制高点。
3. **互补能力清晰**：吸收 `beautiful-mermaid` 的**纯终端 ASCII/Unicode 输出与 Shiki/GitHub 主题哲学**，叠加 Antigravity `MCP Apps` 的**点击节点即上下文（`updateModelContext`）**，能构建竞品难以复制的工程闭环。

---

## 5. 四大战略演进提议全景（提议 1 ~ 提议 4）

| 提议编号与优先级 | 核心举措 | 解决的痛点 / 抓手 | 预期收益 | 复杂度与前置依赖 |
| :--- | :--- | :--- | :--- | :--- |
| **提议 1（P0）**<br/>MCP Apps `ui://` 统一交互架构 | 引入 `@modelcontextprotocol/ext-apps`，打造 `ui://pele/card.html`（`scrollable: false` 解锁 `10,000px` 内联）、`studio.html`（`aux_pane` + `global`）与 `file-viewer.html`（接管 `.mmd`/`.mermaid`）；实现“点击节点即对话”语义拾取；退役重耦合 `sidecar_sdk` 常驻进程 | 消除 `<agent-embed>` 截断、`brain/` HTML 碎片与 `upgrade-cards` 负担 | 一套内核同时服务 Antigravity、Claude Desktop、VS Code Copilot、Goose 与 `agy` CLI | 高（架构主轴；核心需引入 `@modelcontextprotocol/ext-apps` 构建期依赖） |
| **提议 2（P1）**<br/>Marketplace 合规与一仓多发 | 调整品牌前缀（如 `pele-diagrams` / `Pele Diagrams`，保留 `agy-pele` CLI 兼容别名）；迁入 `.antigravity-plugin/plugin.json` + `$schema` + `${PLUGIN_ROOT}` + `${PLUGIN_DATA}`；同步支持 `npx pele-diagrams mcp` 与 Agent Plugins 1.1.0 | 满足官方 Marketplace 命名与升级持久化红线 | 抢占 Antigravity 官方市场首个零依赖图表插件席位，并开放 npm 全生态分发 | 低–中（路径迁移与清单标准化） |
| **提议 3（P2）**<br/>终端 ASCII 双模、五套主题与左移门禁 | 基于 `pele.parse()` AST 实现零依赖 Unicode/ASCII 渲染器（可选 Kitty/iTerm2 图片协议）；扩展 `host` / `flexoki` / `gov` / `github` / `print-mono` 五族主题；提供 `--format github-actions` 与可选 `hook post-edit`（避免默认 Shell Hook 弹窗） | 补齐 SSH/CLI 纯终端预览与团队 CI 文档防破损能力 | 打通“桌面 GUI → 纯终端 → GitHub PR CI”全研发链路体验 | 中（AST 布局与主题 Token 校准） |
| **提议 4（P3）**<br/>可选 AI 协同套件（零核心污染） | 保持核心渲染器 100% 离线零 API Key；新增捆绑 `agents/pele-architect.md`（适配 `Gemini Helium` / `Hydrogen` 代码测绘）；提供隔离的 `src/ai/` BYOK 模块（`gemini-decision-2` 腐化审计、`gemini-4-*` 白板图转 Mermaid）；在 Skill 中确立 Pele 与 `gemini-nano-banana-3`（`svg_layering`）双引擎视觉路由 | 释放 Gemini 4、Decisions API 与 Nano Banana 3 的工程增效潜力 | 零门槛自动架构图测绘、极低成本（\$0.10 / 1M 输入 Token，0 输出）的文档一致性巡检 | 中（严格按需启用、与核心 `dist/` 解耦） |

> 完整的技术方案、目录布局、接口契约、安全模型与四波次实施路线图见 [**下一代架构升级设计蓝图（v0.2 → v1.0）**](architecture-v2-upgrade-design.md)。
