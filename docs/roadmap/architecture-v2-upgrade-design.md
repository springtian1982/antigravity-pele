# 下一代架构升级设计蓝图（`v0.2` → `v1.0`）

> **文档状态**：Architecture Design RFC（采纳并融合全部提议 1–4）  
> **设计日期**：2026-12-19  
> **上游依据**：[生态调研、平台演进分析与演进提议（2026-12）](ecosystem-analysis-and-proposals.md)  
> **目标版本**：`pele-diagrams v0.2.0`（过渡对齐） → `v1.0.0`（MCP Apps 全表面 + Marketplace 发布）

---

## 1. 架构愿景与五大设计不变量

本次架构升级将项目从 `v0.1.0` 的“**Antigravity 专有 `<agent-embed>` + Sidecar 插件**”演进为“**面向全 MCP 生态的零依赖确定性交互图表平台**”，完整吸收提议 1–4 的全部能力。

### 1.1 五大不可违背的架构不变量（Invariants）

1. **离线确定性内核（Offline Deterministic Core）**：核心渲染、校验、MCP App 前端与 `agy-pele` CLI 保持 **100% 离线、`<1ms` 同步 SVG、零 Chromium、零外网 CDN、零 API Key**；不将 `@google/genai` 打入核心运行包。
2. **单一引擎多面适配（Single Engine, Multi-Surface）**：唯一复用 `obsidianmd/pele` 解析与渲染内核，分别输出至 **MCP Apps 四大 GUI 表面**（内联 / 侧栏 / 全局 / 文件查看器）、**纯终端 Unicode/ASCII 视图** 与 **独立 CLI 批处理 / 本地浏览器预览**。
3. **零会话目录与轨迹污染（Zero Brain & Trajectory Pollution）**：对话内联图表改由动态 `ui://` 资源与 `structuredContent` 渲染，不再向 `brain/<conv-id>/` 倾倒 `pele-*.html` 临时文件（仅在 `.md` Artifact 嵌入 `.svg` 或用户显式导出/保存时落盘）；同时严控单步结果体积低于 `1 MiB` 轨迹上限。
4. **四道写回安全防线（Four-Gate Writeback Safety）**：所有本地磁盘修改必须延续并强化：1) `fs.realpathSync` 根目录遏制；2) 写前 `renderDiagram()` 语法强校验；3) 16 位 SHA-256 乐观并发锁（`409 HASH_CONFLICT`）；4) 保留 EOL/缩进的同目录临时文件原子 `renameSync`（对于 `antigravity-file://` 不透明 URI 则走宿主原生 `com.google.antigravity/resources/write`）。
5. **平滑向后兼容（Backward Compatibility）**：保留 `agy-pele` 命令名与全部现有 CLI 参数、旧工具别名 `pele_open_in_studio`、以及从 `v0.1` `sidecar_data` 目录向 `${PLUGIN_DATA}` 的只读一次性迁移。

### 1.2 目标系统全景架构图

```mermaid
flowchart TB
  subgraph Core["共享零依赖内核 (src/core/)"]
    PeleLib["obsidianmd/pele v1.13.0"]
    Renderer["renderer.ts<br/>(SVG + 精确行号校验)"]
    NodeMap["node-map.ts<br/>(AST 语义实体映射)"]
    Ascii["ascii-renderer.ts<br/>(Unicode / ASCII 布局)"]
    Palette["palette.ts<br/>(5 族作用域主题变量)"]
    MdSec["markdown.ts & platform.ts<br/>(SHA-256 乐观锁 / 路径遏制)"]
    Store["studio-store.ts<br/>(PLUGIN_DATA 持久化索引)"]
    PeleLib --> Renderer
    PeleLib --> NodeMap
    PeleLib --> Ascii
    Palette --> Renderer
  end

  subgraph MCP["统一 MCP Stdio Server (dist/mcp.cjs + mcp-worker.cjs)"]
    Negotiator["能力协商<br/>(io.modelcontextprotocol/ui)"]
    Tools["工具矩阵 & App-Only RPC"]
    Resources["ui:// 资源服务<br/>(text/html;profile=mcp-app)"]
    Negotiator --> Tools
    Negotiator --> Resources
  end

  subgraph Surfaces["多端宿主呈现表面"]
    Inline["Chat 内联卡片<br/>ui://pele/card.html (scrollable: false)"]
    Studio["Pele Studio 工作台<br/>aux_pane + global"]
    Viewer["原生文件编辑器<br/>file: .mmd / .mermaid"]
    CLIOut["agy CLI / 纯终端<br/>Unicode / ASCII 文本降级"]
  end

  subgraph CLIAndAI["独立 CLI 与可选 AI 协同层"]
    CLI["pele-diagrams / agy-pele<br/>(render / check / extract / preview / hook)"]
    Preview["src/preview/server.ts<br/>(仅用于 CLI 本地 --watch)"]
    Architect["agents/pele-architect.md<br/>(零 Key Subagent: Helium / Hydrogen)"]
    OptAI["src/ai/ (隔离 BYOK REST 模块)<br/>(Decision 2 审计 / 图像转图 / NB3 路由)"]
  end

  Core --> MCP
  Core --> CLI
  CLI --> Preview
  Core --> OptAI
  Resources --> Inline
  Resources --> Studio
  Resources --> Viewer
  Tools --> CLIOut
  Architect --> Tools
  OptAI -.->|"按需可选 (GEMINI_API_KEY)"| CLI
```

---

## 2. 目标仓库结构与跨生态一仓多发设计（吸收提议 2）

为满足 Antigravity Marketplace 官方命名红线（禁用 `Antigravity` / `Gemini` / `Claude` / `Cursor` 前缀）、Agent Plugins 1.1.0 跨客户端兼容以及 npm 独立分发需求，采用 **`.antigravity-plugin/plugin.json` 多工具共存结构**。

### 2.1 目标目录布局

```text
pele-diagrams/                           # 仓库目录（兼容原 antigravity-pele 远程）
├── .antigravity-plugin/
│   └── plugin.json                      # Marketplace 权威清单 (name: "pele-diagrams")
├── .claude-plugin/
│   └── plugin.json                      # 可选：Claude Code 生态清单
├── plugin.json                          # 根清单（本地兼容/旧加载器回退，与上述保持同步）
├── mcp_config.json                      # 使用 ${PLUGIN_ROOT}/dist/mcp.cjs
├── package.json                         # 双 bin: pele-diagrams & agy-pele
├── assets/
│   └── logo.svg                         # 1:1 透明留白 10% 亮暗高对比方形图标
├── bin/
│   ├── agy-pele                         # 保留 POSIX 启动垫片（自动回退 agy-node）
│   ├── agy-pele.cmd / agy-pele.ps1      # 保留 Windows 启动垫片
│   └── pele-diagrams                    # 新主命令垫片（与 agy-pele 同源）
├── rules/
│   └── AGENTS.md                        # 升级为 MCP Apps 优先、CLI 优雅降级规则
├── skills/
│   └── pele-mermaid/
│       └── SKILL.md                     # 含双引擎视觉路由（Pele vs Nano Banana 3）
├── agents/
│   └── pele-architect.md                # 零 Key 捆绑架构测绘 Subagent
├── templates/
│   ├── github-actions-pele-check.yml    # 可选 CI 门禁模板
│   ├── pre-commit-pele-check.sh         # 可选本地 Git Hook 模板
│   └── workspace-hooks.json             # 可选工作区 post-edit 自动校验配置（默认不启用）
├── src/
│   ├── core/                            # renderer / palette / markdown / platform / studio-store /
│   │                                    # card / upgrader / node-map / ascii-renderer
│   ├── mcp/
│   │   ├── index.ts                     # 热重载 JSON-RPC 2.0 路由壳（增支持 resources/*）
│   │   ├── worker.ts                    # 工具分发、ui:// 资源读取、能力协商与 App-Only RPC
│   │   └── schemas.ts                   # 全部工具与 _meta 契约定义
│   ├── apps/                            # 新增：基于 @modelcontextprotocol/ext-apps 的单文件前端
│   │   ├── bridge.ts                    # 并发队列（上限 4）、主题同步、即时草稿防抖
│   │   ├── node-inspector.ts            # 节点拾取、updateModelContext、sendMessage、toggle-aux-pane
│   │   ├── card-app.ts                  # ui://pele/card.html 入口
│   │   ├── studio-app.ts                # ui://pele/studio.html 入口
│   │   └── file-viewer-app.ts           # ui://pele/file-viewer.html 入口
│   ├── preview/
│   │   └── server.ts                    # 从原 sidecar 抽离，仅供 `agy-pele preview --watch` 使用
│   ├── ai/                              # 隔离可选 BYOK 模块（仅按需调用，不打入 mcp-worker 核心）
│   │   ├── client.ts                    # 原生 fetch 封装（Api-Revision: 2026-05-20）
│   │   ├── drift-audit.ts               # gemini-decision-2 批量架构腐化审计
│   │   └── from-image.ts                # gemini-4-* 白板/架构图转 Mermaid + 自动校验自修复
│   └── cli/
│       └── index.ts                     # 扩展 mcp / ascii / hook / ai 子命令
├── dist/
│   ├── cli.cjs                          # 单文件 CLI 主程序（保持 shebang 与 SPDX 头）
│   ├── mcp.cjs                          # 轻量热重载 stdio 壳
│   ├── mcp-worker.cjs                   # MCP 工具与资源服务
│   ├── ai-cli.cjs                       # 独立懒加载 AI 子命令包（避免污染核心体积）
│   └── ui/
│       ├── card.html                    # 自包含单文件 MCP App（零外链 CDN）
│       ├── studio.html                  # 自包含 Pele Studio MCP App（内联 pele 引擎）
│       └── file-viewer.html             # 自包含 .mmd / .mermaid 原生编辑器
└── tests/
```

> **关于移除 `sidecars/pele_studio/` 的说明**：`v0.2` 过渡期可短暂保留兼容标记；`v1.0` 完成 `aux_pane` / `global` MCP App 验收后，从插件包中正式移除 `sidecars/pele_studio/` 与 `sidecar_sdk` 依赖，本地浏览器实时预览能力完整保留在 `src/preview/server.ts`（`agy-pele preview --watch`）。

### 2.2 Marketplace 合规清单（`.antigravity-plugin/plugin.json`）

```json
{
  "$schema": "https://antigravity.google/schemas/v1/plugin.json",
  "name": "pele-diagrams",
  "displayName": "Pele Diagrams",
  "version": "1.0.0",
  "description": "Zero-dependency Mermaid 12.1 & 33-type diagram renderer powered by Obsidian Pele — unclipped inline MCP App cards, live studio, native .mmd editor, ASCII CLI, and strict Markdown checks.",
  "logo": "assets/logo.svg",
  "license": "MIT",
  "keywords": ["mermaid", "diagram", "flowchart", "architecture", "svg", "ascii", "pele", "markdown"],
  "author": {
    "name": "springtian",
    "url": "https://github.com/springtian1982"
  },
  "homepage": "https://github.com/springtian1982/antigravity-pele",
  "repository": "https://github.com/springtian1982/antigravity-pele",
  "suggestedPrompts": [
    "Draw an architecture diagram for this project using Pele and inspect key components",
    "Open the diagrams from README.md in Pele Studio for live editing and PNG export",
    "Check all Markdown files in this workspace for Mermaid syntax and compatibility issues"
  ]
}
```

### 2.3 `mcp_config.json` 与双栖启动约定

```json
{
  "mcpServers": {
    "pele": {
      "command": "node",
      "args": ["${PLUGIN_ROOT}/dist/mcp.cjs"]
    }
  }
}
```

- **保留 `"command": "node"`**：确保 Antigravity 在用户未安装全局 Node.js 时继续自动回退至内置 `agy-node` 运行时。
- **跨客户端 npm 一键接入**：`package.json` 新增 `"bin": { "pele-diagrams": "./dist/cli.cjs", "agy-pele": "./dist/cli.cjs" }`，并支持 `pele-diagrams mcp` 直接启动 stdio MCP Server，便于 Claude Desktop、VS Code Copilot、Cursor、Goose 通过 `npx -y pele-diagrams mcp` 零安装使用。
- **`${PLUGIN_DATA}` 状态持久化与平滑迁移**：

| 数据文件 | 位置（相对 `${PLUGIN_DATA}`） | 说明 |
| :--- | :--- | :--- |
| 全局偏好设置 | `preferences.json` | 默认主题（`host` / `flexoki` / `gov` / `github` / `print-mono`）、高度模式、导出 DPI |
| Studio 图表索引 | `studio-index.json` | 最近聚焦项、工作区扫描历史与会话映射（最多 100 项） |
| 自动草稿缓存 | `drafts/<itemHash>.mmd` | 即时防抖持久化的未保存编辑内容，抵御无 teardown 关闭与无 `localStorage` |
| 大对象暂存池 | `blobs/<itemId>.json` | 当单次 `pele_render_card` 载荷超过 `800 KiB` 时的短期分块缓存（LRU 自动清理） |

路径解析优先级（`src/core/platform.ts`）：`process.env.PLUGIN_DATA` → `~/.gemini/antigravity/plugin_data/pele-diagrams`（兼容回退只读导入旧版 `sidecar_data/antigravity-pele/pele_studio/focus.json`）。

---

## 3. MCP Apps（`ui://` / SEP-1865）统一交互架构（吸收提议 1）

### 3.1 能力协商与宿主自适应时序

```mermaid
sequenceDiagram
  autonumber
  participant Host as "MCP 宿主 (Antigravity App / CLI / VS Code)"
  participant Shell as "dist/mcp.cjs (热重载路由)"
  participant Worker as "dist/mcp-worker.cjs"
  participant AppUI as "ui:// iframe (@modelcontextprotocol/ext-apps)"

  Host->>Shell: initialize(capabilities.extensions)
  Shell->>Worker: 检测 io.modelcontextprotocol/ui
  Worker-->>Shell: capabilities: tools(listChanged), resources(listChanged)
  Shell-->>Host: initialize result

  alt 支持 MCP Apps 的 GUI 宿主
    Host->>Worker: tools/call pele_render_card(code, title)
    Worker-->>Host: content(简短文本) + structuredContent(SVG + AST实体图)
    Host->>Worker: resources/read("ui://pele/card.html")
    Worker-->>Host: MIME text/html (profile=mcp-app, 单文件自包含 HTML)
    Host->>AppUI: 挂载 iframe 并推送 ontoolinput / ontoolresult / hostContext
    AppUI-->>Host: <10ms 内发送 size-changed (scrollable=false, 上限 10000px)
    opt 用户点击架构图节点
      AppUI->>Host: app.updateModelContext(节点元数据 + 文件行号胶囊)
    end
  else 非 UI 宿主 (agy CLI / 纯文本终端)
    Host->>Worker: tools/call pele_render_card(code, title)
    Worker-->>Host: content(Unicode/ASCII 字符图 + 类型与语法摘要)
  end
```

`initialize` 阶段根据客户端是否声明 `params.capabilities?.extensions?.["io.modelcontextprotocol/ui"]` 标记会话级 `hostSupportsUi`；同时支持 `PELE_UI_DEV_DIR` 环境变量，在本地开发时动态从磁盘读取未重新打包的 `card.html` / `studio.html` / `file-viewer.html`，实现“改完重开即生效”。

### 3.2 `ui://` 资源目录（`resources/list` & `resources/read`）

所有资源 MIME 类型固定为 **`text/html;profile=mcp-app`**，由 `esbuild` 打包为单文件 HTML（内联 `@modelcontextprotocol/ext-apps` SDK、CSS 与运行代码，不依赖任何外网域名，完全满足默认 `default-src 'none'` CSP）。

| 资源 URI | 大小预算 | `_meta` 关键配置 | 用途说明 |
| :--- | :--- | :--- | :--- |
| `ui://pele/card.html` | `< 150 KiB` | `ui: { prefersBorder: false }`, `"com.google.antigravity/ui": { scrollable: false }` | **对话内联工作卡**：解锁 **`10,000px`** 无裁切自适应高度；保留视图/源码/分栏、缩放拖拽、5 族主题切换、SVG/2x PNG 导出及**节点拾取** |
| `ui://pele/studio.html` | `< 1.8 MiB`（含 `pele` 全引擎） | `ui: { prefersBorder: false }` | **Pele Studio 实时工作台**：供 `aux_pane` 与 `global` 共用，内含 `<1ms` 实时编辑、行号错误高亮、8 套草稿模板、目录树、SHA-256 回写与 1x/2x/3x PNG 导出 |
| `ui://pele/file-viewer.html` | `< 1.8 MiB`（可与 Studio 共享构建产物） | `ui: { prefersBorder: false }` | **原生 `.mmd` / `.mermaid` 文件查看与编辑器**：针对单文件视图精简侧栏目录树，聚焦编辑、预览、主题切换与原子保存 |

### 3.3 工具矩阵、`_meta` 入口声明与可见性守卫

> **关键宿主红线**：
> 1. 凡是希望**内联渲染**的工具（`pele_render_card`），**严禁**附加 `aux_pane` 或 `global` entrypoint。
> 2. 所有手动启动入口（`aux_pane`、`global`）在用户点击 `+` 菜单或侧栏时均以 **`{}`** 调用，因此所有参数必须为可选并具备合理的默认视图。
> 3. `agy` CLI 会忽略 `_meta.ui.visibility` 并暴露所有工具，因此所有 `visibility: ["app"]` 内部工具统一使用 `pele_app_` 前缀并在 `description` 首句标注 `[App-Internal RPC — do not call directly from model]`。

| 工具名称 | `visibility` | `_meta` 挂载声明 | 关键契约与容错设计 |
| :--- | :--- | :--- | :--- |
| **`pele_render_card`** | `["model", "app"]` | `ui: { resourceUri: "ui://pele/card.html" }` | **内联卡片入口**。返回 `content`（UI 宿主提示“无需输出 `<agent-embed>`”，CLI 宿主直接内嵌 **Unicode/ASCII 字符图**）与 `structuredContent: { schemaVersion, svg, code, title, diagramType, mermaidType, width, height, theme, entityMap, sourceFile, sourceHash, oversized?, itemId? }`。若序列后载荷 `> 800 KiB`（距宿主 `1 MiB` 轨迹上限留出 200 KiB 余量），则仅返回摘要与 `itemId`，前端再调用 `pele_app_get_item` 拉取完整 SVG。 |
| **`pele_open_studio`**（兼容别名 `pele_open_in_studio`） | `["model", "app"]` | `ui: { resourceUri: "ui://pele/studio.html" }`, `"com.google.antigravity/ui": { entrypoints: [{ type: "aux_pane", title: "Pele Studio", hideFloatingComposer: true }, { type: "global", title: "Pele Studio" }] }` | 全部参数可选（`filePath?`, `blockIndex?`, `code?`, `title?`, `theme?`）。Agent 重复调用时原地更新已打开的右侧面板。 |
| **`pele_file_viewer`** | 宿主强制对模型隐藏 | `ui: { resourceUri: "ui://pele/file-viewer.html" }`, `"com.google.antigravity/ui": { entrypoints: [{ type: "file", title: "Pele Diagram Editor", extensions: [".mmd", ".mermaid"] }] }` | 接收 `{"file": {"name", "resourceUri": "antigravity-file://<uuid>/..."}}`。前端直接发 `resources/read` 取 base64 文本；仅当 `hostContext["com.google.antigravity/resources"]?.write` 为真时启用保存按钮并调用 `com.google.antigravity/resources/write`。 |
| **`pele_render_artifact_svg`** | `["model", "app"]` | 无 UI（纯文件生成工具） | 保留既有能力：为会话 `.md` Artifact 输出亮暗自适应 `.svg` 文件。 |
| **`pele_check_markdown`** | `["model", "app"]` | 无 UI（校验工具） | 保留既有能力：扫描 `.md`/`.mmd` 并输出精确行列诊断与 `--strict-mermaid` 兼容性告警。 |
| **`pele_app_get_state`** | `["app"]` | `ui: { visibility: ["app"] }` | `[App-Internal RPC]` 汇总当前工作区目录树、`PLUGIN_DATA` 索引、最近草稿及用户偏好。 |
| **`pele_app_get_item`** | `["app"]` | `ui: { visibility: ["app"] }` | `[App-Internal RPC]` 按 `itemId` 拉取超限（`> 800 KiB`）渲染载荷或最新磁盘源码与 `sourceHash`。 |
| **`pele_app_save_block`** | `["app"]` | `ui: { visibility: ["app"] }` | `[App-Internal RPC]` 执行四道安全防线回写 `.md` 代码块或 `.mmd` 文件；哈希冲突返回结构化 `{ ok: false, code: "HASH_CONFLICT", diskHash, diskCode }`。 |
| **`pele_app_save_draft`** | `["app"]` | `ui: { visibility: ["app"] }` | `[App-Internal RPC]` 300ms 防抖自动落盘未保存编辑草稿至 `${PLUGIN_DATA}/drafts/`。 |
| **`pele_app_set_pref`** | `["app"]` | `ui: { visibility: ["app"] }` | `[App-Internal RPC]` 持久化默认主题、高度策略、导出倍率和节点检查器开关。 |

### 3.4 宿主运行时硬限制工程对策（`src/apps/bridge.ts`）

- **抢跑 `100ms` 高度回退窗口**：`card-app.ts` 先根据 `structuredContent.width/height` 立即完成首帧 SVG 挂载并在 **`< 10ms`** 内主动发送 `size-changed`，避免触发 Antigravity `150px` 高度闪缩。
- **并发 `tools/call` 节流队列**：内置 `maxConcurrency = 4` 的 FIFO 调度与同类请求去重（特别是保存草稿与刷新索引），防止触发宿主并发上限导致失败。
- **无 `ui/resource-teardown` 即时持久化**：所有编辑器按键变更经 300ms 防抖即刻调用 `pele_app_save_draft`，杜绝关闭标签页丢稿；同时完全不依赖 `localStorage` / `IndexedDB`。
- **工具结果与能力门控**：全局全屏视图（`global`）缺失 `message` 与 `updateModelContext` 能力时，前端根据 `app.getHostCapabilities()` 自动隐藏对应按钮，不渲染死按钮。

### 3.5 “点击节点即对话”语义检查器（`src/core/node-map.ts`）

充分利用 Pele 确定性解析 AST，在渲染 SVG 时同步导出结构化实体索引，使静态流程图升级为可寻址的交互架构地图：

```ts
export type DiagramEntityKind =
  | 'node'
  | 'subgraph'
  | 'participant'
  | 'state'
  | 'class'
  | 'erEntity'
  | 'lane';

export interface DiagramEntityNode {
  id: string;                 // AST 原始标识符，如 "CoreRenderer"
  label: string;              // 展示文本
  kind: DiagramEntityKind;
  svgSelector: string;        // 对应 SVG <g> 元素定位选择器（含 data-id 注入兜底）
  sourceStartLine: number;    // 宿主 .md 或 .mmd 中的绝对起始行
  sourceEndLine: number;
  neighbors: string[];        // 直接上下游相邻实体 ID 列表
  snippet: string;            // 关联源码片段（<= 240 字符）
}

export interface DiagramEntityMap {
  diagramType: string;
  filePath?: string;
  blockIndex?: number;
  entities: DiagramEntityNode[];
}
```

选中一个或多个节点后，浮动操作条根据宿主能力提供三项精准动作：

1. **附加到对话上下文（`app.updateModelContext()`）**：构造人类可读胶囊标签 `_meta["com.google.antigravity/ui"].label = "Diagram: <label> (<file>:L<line>)"`，并发送包含实体 ID、邻接关系与源码片段的 `text` 块，实现“指哪改哪”。
2. **一键提问 / 重构（`app.sendMessage()`）**：支持“解释所选节点依赖”“按当前代码重构此子图”，并可选 `target: "new"` 在后台新开独立会话分析而不打断当前主线。
3. **跳转至源文件（`com.google.antigravity/toggle-aux-pane`）**：当 `filePath` 存在时发送 `{ tabType: "fileView", uri: toFileUri(filePath) }` 在侧栏打开源文件；若宿主返回 `-32601`（非 Antigravity 宿主），优雅降级为复制 `path:line` 提示。

---

## 4. 核心工程体验深化设计（吸收提议 3）

### 4.1 零依赖 AST 终端渲染器（`src/core/ascii-renderer.ts`）

直接复用 `pele.parse(normalized)` 生成的 AST（**零重复词法器、零额外依赖**），在 SSH、`agy` CLI 纯终端及 `agy-pele render -f ascii|unicode` 场景下提供高可读字符图输出：

| 图表族 | 覆盖类型 | 终端布局策略 | 示例风格 |
| :--- | :--- | :--- | :--- |
| **有向拓扑图** | `flowchart`、`swimlane`、`agentflow`、`state`、`architecture`、`block` | 简化分层 Sugiyama 排层 + 正交走线路由，宽屏自动折行并控制列宽（默认 `maxWidth = 100`） | Unicode 圆角框 `╭─╮│╰─╯` + `──▶`（`--ascii` 模式降级为 `+--+` / `-->`） |
| **时序图** | `sequence` | 参与者顶部等宽框 + 垂直生命线 `│` + 带编号消息箭头 `──▶` / `╌╌▶` | 清晰对齐多方交互时序与分组标签 |
| **层级树图** | `mindmap`、`treeView`、`ishikawa` | 深度优先缩进连接线 | `├──` / `└──` 标准树状结构 |
| **量化与看板** | `pie`、`xychart`、`gantt`、`kanban` | 列对齐横向条形图 / 简易时间轴 / 分栏卡片 | `█▊▌▎` Unicode 方块进度条 + 百分比/数值 |
| **复杂空间回退** | `wardley`、`venn`、`c4`、`cynefin` 等 | 结构化 Unicode 实体与关系清单卡片 | 避免空间二维投影失真，保证关键语义完整可读 |

**可选终端内联图片协议**：CLI 支持 `--format kitty | iterm2`；若本地探测到可选的 `@resvg/resvg-js` 或 `rsvg-convert` 则输出高清光栅协议序列，未安装时自动回退至 Unicode 字符画并提示安装说明。

### 4.2 五族作用域主题引擎（`src/core/palette.ts`）

所有色板变量严格限定在容器选择器（如 `#pele-card` / `.pele-studio` / 导出 `<svg>` 自身）内，绝不写入宿主全局 `:root`。

| 主题族 ID | 变体 | 定位与 Token 策略 |
| :--- | :--- | :--- |
| **`host`**（MCP App 推荐默认） | 自动跟随宿主 | 调用 `@modelcontextprotocol/ext-apps` 的 `applyHostStyleVariables()` 与 `onhostcontextchanged`，映射 `--color-background-{primary,secondary,tertiary}`、`--color-text-{primary,secondary,tertiary}`、`--color-border-{primary,secondary}`、`--color-ring-primary`、`--font-sans`，并为未提供的 Token 配置 Flexoki 回退值 |
| **`flexoki`**（独立 SVG / CLI 默认） | `flexoki` / `flexoki-light` / `flexoki-dark` | 暖墨纸感护眼配色（承袭 `v0.1.0`） |
| **`gov`** | `gov` / `gov-light` / `gov-dark` | 政务清爽高对比蓝白配色（承袭 `v0.1.0`） |
| **`github`** | `github` / `github-light` / `github-dark` | 对齐 GitHub Primer Light/Dark 色板，用于本地预览 1:1 模拟仓库 README 呈现效果 |
| **`print-mono`** | 单色高对比 | 纯黑白灰 `#000000` / `#ffffff` + 虚线/点划线线型区分序列，面向学术论文、专利与打印报告省墨出版 |

### 4.3 左移 CI 质量门禁与零弹窗 Hook 策略

由于 Antigravity `v2.42.0` 对携带本地 Shell `hooks.json` 的插件会显示 `Needs review` 徽章并弹出命令确认框，**本插件默认发行包不捆绑活跃 Shell `hooks.json`**，转而提供三层零摩擦方案：

1. **CLI 增强格式化输出**：`agy-pele check <paths> --strict-mermaid --format text | json | github-actions`（`github-actions` 输出 `::error file=...,line=...,col=...::...` 与 `::warning ...` 注解，直接在 PR Diff 上精准划线报错）。
2. **极速单文件 Hook 子命令**：`agy-pele hook post-edit <file>`（仅检查改动文件且 `<5ms` 返回，过滤非 `.md`/`.mmd`/`.mermaid` 文件），供有需要的团队复制到仓库级 `.agents/hooks.json`。
3. **开箱即用模板库（`templates/`）**：提供 `github-actions-pele-check.yml`、`pre-commit-pele-check.sh` 与 `workspace-hooks.json` 三个零配置参考模板。

---

## 5. 智能架构 AI 协同套件设计（吸收提议 4）

> **隔离原则**：核心渲染器、MCP App UI 与默认 `agy-pele` 命令**零 API Key、零网络请求**。AI 能力分为“零 Key 宿主 Subagent”与“按需启用的隔离 BYOK REST 模块”两层。

### 5.1 零 Key 捆绑 Subagent（`agents/pele-architect.md`）

随插件内置专门的代码仓架构测绘子代理，无需额外配置 API Key，直接复用用户在 Antigravity 中选用的模型（优先适配 2026-12-18 上线的 **`Gemini Helium`** 或 **`Gemini 4 Hydrogen`** 实现高速并行目录遍历）：

- **职责**：扫描指定目录的导入依赖、API 边界、状态机、数据库 Schema 或事件流，选择最契合的图表类型（`agentflow-beta`、`swimlane-beta`、`eventmodeling`、`erDiagram`、`sequenceDiagram`、`c4` 等）。
- **强制闭环**：产出代码后必须调用 `pele_check_markdown`（仓库文档加 `strictMermaid: true`）校验直至 0 Error；涉及源码定位的节点建议附带 `file:///path#Lxx` 引用清单供 `node-map` 联动。
- **云端 Managed Agents 复用**：配合 `SKILL.md` 与 `dist/cli.cjs`，同一目录结构可直接挂载到 Gemini API 的 `antigravity-preview-09-2026` 云端沙盒（`environment: "remote"`）执行自动化文档测绘流水线。

### 5.2 隔离 BYOK Gemini API 模块（`src/ai/` → `dist/ai-cli.cjs`）

通过独立构建入口 `dist/ai-cli.cjs` 实现懒加载，仅在用户主动运行 `agy-pele ai <cmd>` 且设置 `GEMINI_API_KEY`（兼容 Antigravity `v2.39.0` 个人 API Key 工作流）时加载。底层直接基于 Node.js 20+ 原生 `fetch` 调用官方 REST 接口并固定请求头 **`Api-Revision: 2026-05-20`**，不向核心引入重型 SDK 体积。

#### A. 批量架构图腐化审计（`agy-pele ai audit-drift`）

调用 **`POST /v1beta/decisions`（`model: "gemini-decision-2"`）**——`0` 输出 Token、\$0.10 / 1M 输入 Token，单次并发对最多 1,000 组“Git 代码变更摘要 + 文档 Mermaid 图表”做校准评估：

```json
{
  "model": "gemini-decision-2",
  "input": [
    { "type": "text", "text": "=== CODE DIFF ===\n...\n=== MERMAID DIAGRAM (docs/arch.md:L12) ===\n..." }
  ],
  "questions": {
    "is_drifted": {
      "type": "noul",
      "instructions": "Does the Mermaid diagram materially contradict or omit architectural changes present in the code diff?"
    },
    "drift_type": {
      "type": "choice",
      "instructions": "Classify the primary discrepancy if drifted.",
      "criteria": {
        "none": "Diagram still accurately reflects the code",
        "added_removed_component": "Module, service, or data store added or deleted",
        "changed_flow": "Call sequence, dependency direction, or state transition changed",
        "renamed_interface": "API path, class, or event name changed"
      }
    },
    "fidelity_score": {
      "type": "score",
      "instructions": "Rate how faithfully the diagram matches the updated code from 1 (obsolete) to 5 (accurate).",
      "criteria": ["1 - Obsolete", "2 - Major gaps", "3 - Partially outdated", "4 - Minor drift", "5 - Accurate"]
    }
  }
}
```

- **校准守卫**：严格按 `gemini-decision-2` 规范处理 `noul` 的完整 `[0, 1]` 范围（不断言 `[0.01, 0.99]`），读取 `score` 置信度时理解其反映“概率围绕分数的聚集度”（若需最高概率则读取 `Math.max(...Object.values(answer.probabilities))`）；阈值参数支持通过 `.pele-drift.json` 按仓库标注样本校准。

#### B. 多模态白板 / 架构草图转 Pele（`agy-pele ai from-image`）

1. 调用 **`POST /v1/interactions`**（默认 `model: "gemini-4-hydrogen"`，复杂图可切 `gemini-4-neon`），传入图片 base64 与目标图表类型提示，配置 `generation_config: { thinking_level: "high" }`（**严禁传已废弃的 `temperature` / `top_p` / `top_k`**）。
2. 本地 `<1ms` 调用 `validateDiagram()` 验证返回代码。
3. 若存在语法错误，自动附带精确 `PeleError` 行号/列号及 **`previous_interaction_id`** 发起最多 2 轮服务端状态化自修复（`store: true`）。
4. 修复通过后直接输出 `.mmd` / `.svg` 或打开 Pele Studio 交互微调。

### 5.3 双引擎视觉路由准则（写入 `skills/pele-mermaid/SKILL.md`）

| 视觉需求特征 | 推荐路由引擎 | 理由与调用规范 |
| :--- | :--- | :--- |
| 流程图、时序图、状态机、ER、架构拓扑、甘特、泳道、AgentFlow、GitGraph、EBNF 等严谨逻辑图 | **`pele-diagrams`（默认首选）** | `<1ms`、100% 确定性无幻觉、纯文本可 Diff、兼容 GitHub Markdown、零费用 |
| 汇报封面、产品概念插画、非结构化隐喻示意图、带美术排版的可编辑矢量海报 | **`gemini-nano-banana-3`（可选，需付费 Tier API Key）** | 走 `POST /v1beta/interactions`，配置 `generation_config: { image_config: { task: "svg_layering" }, thinking_level: "medium" }`、`timeout >= 300_000` ms，**省略 `max_output_tokens`**（单轮返回可编辑 `<text>`/`<g>` 分层 SVG + PNG 预览） |

---

## 6. 四阶段正交实施路线图（Wave 1 → Wave 4）

遵循“**先地基契约、再核心协议换代、再交互与终端体验深化、最后 AI 增值与发布**”的正交推进原则，每波次均可独立验收并回滚：

| 波次与目标版本 | 核心交付内容 | 涉及核心模块 | 阶段退出门禁 |
| :--- | :--- | :--- | :--- |
| **Wave 1**<br/>`v0.2.0`（地基与合规） | 1. 迁入 `.antigravity-plugin/plugin.json`（`pele-diagrams`）并保留双 CLI `bin` 与旧清单兼容<br/>2. `mcp_config.json` 改用 `${PLUGIN_ROOT}`，存储迁入 `${PLUGIN_DATA}`（含旧版只读迁移）<br/>3. `palette.ts` 扩展至 5 族主题（`host` / `flexoki` / `gov` / `github` / `print-mono`）<br/>4. CLI 新增 `--format github-actions`、`hook post-edit` 与 `templates/` | `plugin.json`、`mcp_config.json`、`src/core/platform.ts`、`src/core/palette.ts`、`src/cli/index.ts`、`templates/` | `agy plugin validate --strict` 0 Error；单测覆盖 `${PLUGIN_DATA}` 迁移与 5 族主题 CSS 作用域隔离；`dist/` 保持零外部运行依赖 |
| **Wave 2**<br/>`v0.5.0`（MCP Apps 核心） | 1. 引入 `@modelcontextprotocol/ext-apps` 构建期依赖，打包单文件 `dist/ui/{card,studio,file-viewer}.html`<br/>2. 扩展 `src/mcp/` 支持能力协商与 `resources/list` / `resources/read`<br/>3. 实现 `pele_render_card`（`scrollable: false` `10,000px` 无裁切）、`pele_open_studio`（`aux_pane` + `global`）、`pele_file_viewer`（`.mmd`/`.mermaid`）与 `pele_app_*` 内部 RPC<br/>4. 抽离 `src/preview/server.ts`，移除常驻 `sidecar_sdk` 依赖 | `src/mcp/*`、`src/apps/*`、`src/preview/server.ts`、`scripts/build.mjs`、`rules/AGENTS.md` | MCP stdio 集成测试验证 `ui://` 资源读取、`<10ms` 首帧、`>800 KiB` 分块拉取、`409 HASH_CONFLICT` 乐观锁及无 GUI 宿主纯文本降级；实机验收内联长图与 `.mmd` 保存 |
| **Wave 3**<br/>`v0.8.0`（双向交互与终端） | 1. 实现 `src/core/node-map.ts` 与 `src/apps/node-inspector.ts`（点击节点 → `updateModelContext` / `sendMessage` / `toggle-aux-pane`）<br/>2. 实现 `src/core/ascii-renderer.ts` 覆盖有向图/时序/树/图表四大族 Unicode & ASCII 渲染（接入 `agy` CLI 降级与 `render -f ascii`）<br/>3. 补齐跨宿主兼容性测试（模拟无 `toggle-aux-pane` 返回 `-32601`） | `src/core/node-map.ts`、`src/core/ascii-renderer.ts`、`src/apps/node-inspector.ts`、`src/cli/index.ts` | 节点拾取单元测试覆盖 6+ 主要图谱 AST 映射；ASCII 快照测试验证 80 列宽终端无截断错位 |
| **Wave 4**<br/>`v1.0.0`（AI 协同与发布） | 1. 新增 `agents/pele-architect.md` 与 `SKILL.md` 双引擎视觉路由规范<br/>2. 实现隔离包 `dist/ai-cli.cjs`（`ai audit-drift` 接 `gemini-decision-2`、`ai from-image` 接 `gemini-4-*` + `previous_interaction_id` 自修复）<br/>3. 完善文档、提交 Antigravity Marketplace 审核并发布 npm `pele-diagrams` | `agents/`、`skills/`、`src/ai/*`、`docs/` | Mock HTTP 契约测试验证 `Decisions API` 与 `Interactions API` 请求头与参数合规（无废弃字段）；全仓文档 `check --strict-mermaid` 0 Error/Warning；通过 Marketplace 提交清单核验 |

---

## 7. 五维验证门禁与风险对策矩阵

### 7.1 五维验证门禁（每波次合入必过）

| 维度 | 验证标准与执行命令 |
| :--- | :--- |
| **1. 类型与构建一致性** | `npm run typecheck` 通过；`npm run build` 产出的 `dist/` 含完整 SPDX 版权头且 `cli.cjs` 保留 shebang；`dist/mcp-worker.cjs` 不包含 `@google/genai` 或外网 URL |
| **2. 单元与契约回归** | `npm test` 100% 通过：覆盖 33 类图谱渲染、4 道写回安全防线、MCP Apps 握手与 `ui://` 资源读取、`oversized` 分块、`HASH_CONFLICT` 并发拒绝、ASCII 布局快照与 `node-map` 行号映射 |
| **3. 插件与文档合规** | `agy plugin validate --strict .` 输出 `Validation passed`；`node dist/cli.cjs check . --strict-mermaid --format github-actions` 输出 0 error / 0 warning |
| **4. 宿主实机与降级矩阵** | 实测 Antigravity App（内联 `>500px` 竖版无裁切、`aux_pane`、`global`、`.mmd` 保存、主题实时切换）、`agy` CLI（纯文本 ASCII 降级）及至少一个第三方 `ext-apps` 宿主（如 VS Code Copilot 或 Claude Desktop） |
| **5. 性能与安全红线** | 常见图表 `renderDiagram()` P95 `< 2ms`；`card.html` 体积 `< 150 KiB`；CSP 零外部 `connectDomains` / `resourceDomains` 放行；单步 `structuredContent` 严控 `<= 800 KiB` |

### 7.2 关键风险与缓释对策

| 风险项 | 触发场景 | 缓释设计 |
| :--- | :--- | :--- |
| **`agy` CLI 暴露内部 `app` 工具** | CLI `/mcp` 忽略 `_meta.ui.visibility: ["app"]`，模型可能误调 `pele_app_save_block` | 统一加 `pele_app_` 前缀并在 `description` 首句强提示 `[App-Internal RPC]`；同时服务端对所有 `pele_app_*` 校验参数完整性与四道写回防线，绝不放宽权限 |
| **插件改名导致本地存量用户升级断链** | 从 `antigravity-pele` 更名为 `pele-diagrams` | `install.mjs` 提供平滑迁移提示并检测旧目录；`platform.ts` 只读回退导入旧 `sidecar_data`；继续分发 `agy-pele` CLI 垫片与 `pele_open_in_studio` 别名 |
| **轨迹 `1 MiB` 上限截断大型架构图** | 超大 SVG + 源码 + `entityMap` 超过单步存储阈值 | 在 `worker.ts` 序列化字节测算 `> 800 KiB` 时切换 `{ oversized: true, itemId }` 模式，写入 `${PLUGIN_DATA}/blobs/` 并由前端经 `pele_app_get_item` 二次拉取 |
| **无 `teardown` 与无 `localStorage` 丢失编辑** | 用户未点保存即关闭侧栏 tab 或切换会话 | 前端输入防抖 `300ms` 自动触发 `pele_app_save_draft` 写入 `${PLUGIN_DATA}/drafts/`，重开时自动检测并提示恢复草稿 |
| **默认 Shell Hook 触发 `v2.42.0` 安全拦截** | 启用插件时弹出 `Needs review` 与命令确认框降低安装转化 | 插件根目录不携带默认活跃 `hooks.json`，仅在 `templates/` 中提供可选工作区 Hook 与 GitHub Actions 模板 |
| **跨宿主 API 差异（`-32601`）** | 非 Antigravity 宿主不支持 `toggle-aux-pane` 或 `com.google.antigravity/resources/write` | 所有 Antigravity 扩展方法统一包裹能力探测与 `try/catch (-32601)`，回退至标准 `app.openLink()`、复制源码路径或 `pele_app_save_block` |
| **旧版历史会话中已存在的 `pele-*.html`** | 升级到 `v1.0` 后用户翻看旧对话记录 | 保留 `src/core/upgrader.ts` 与 `agy-pele upgrade-cards` 作为独立维护工具，不破坏旧会话只读历史渲染 |
