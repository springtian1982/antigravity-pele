# P3 / Wave 2B 实施档案：Stitch UI/UX 设计与 MCP Apps 前端（`card` / `studio` / `file-viewer`）

> **阶段编号**：`P3 / Wave 2B`（目标里程碑：`v0.5.0` MCP Apps 全表面前端）  
> **负责角色**：规划 `architecture-planner`（Planner C）｜实施 `ui-ux-stitch-engineer`｜审计 `independent-qa-critic`｜提交 `release-git-operator`  
> **上游依据**：[总实施计划](../00_MASTER_IMPLEMENTATION_PLAN.md) · [设计蓝图 §§3.1–3.5, 4.2](../architecture-v2-upgrade-design.md) · [ADR-001 / ADR-002 / ADR-004 / ADR-005](../EXECUTION_DECISION_LOG.md) · [陷阱反思录 P-002..P-005](../RECURRING_ERROR_REFLECTIONS.md)  
> **对等冻结契约**：与 Planner B（`P2_Wave2A_MCP_Apps_Backend_and_Preview.md`）冻结 `ui://` 资源、`structuredContent` 与 5 个 `pele_app_*` RPC；与 Planner D（`P4_Wave3_Node_Inspector_and_Terminal_ASCII.md`）冻结原生 `data-id`、`DiagramEntityMap` 与 `node-inspector.ts` 挂载接口。  
> **状态**：`[x] DONE` — Stage 2.0 Stitch Canvas 生成、Stage 2.1–2.3 前端实现、`rules/AGENTS.md` 更新、独立 QA 审计（`PASS`，含 `SEC-01`/`SEC-02` 加固复验）、Backfill #1、原子提交 `8a4ff63` 与 Backfill #2 均已完成（D6 Chromium 截图移至 Phase 5 终验；本地 `ahead 2`，待最终发布时推送）。

---

## §1 Forensic Inventory & Divergence Matrix（现状取证清单与差异矩阵）

### 1.1 现状代码与工具链实测基线（2026-12-19 取证）

直接读取仓库源码与本地运行环境核实如下基线事实（未作任何臆测）：

| 模块 / 环境项 | 实际路径 / 命令证据 | 体量 / 版本 | 关键现状特征与已发现缺陷 |
| :--- | :--- | :--- | :--- |
| 内联卡片 HTML 生成器 | `src/core/card.ts` | 438 行 | 40px `sticky` 顶栏；默认 `maxHeight: 1400`（`standalone: 2400`，硬上限 `4000`）；`standalonePage` 时写入 `:root { color-scheme: light dark; }`（L129）；`<select id="pele-theme-select">` 仅含 `flexoki` / `gov` / `host` 3 族 7 项（L392–404）；`dist/card-runtime.js` **12 KiB** |
| 内联卡片客户端运行时 | `src/card/runtime.ts` | 309 行 | 纯 IIFE，零 `pele` 引擎依赖；支持 `diagram`/`code`/`split` 切换、拖拽平移、`Ctrl/Cmd+Wheel` 锚定缩放（`0.2x–4x`）、`ResizeObserver` 防 `<=20px` 滚动条震荡、`auto`/`compact`（`<=416px`）/`fixed` 高度、`requestFullscreen`；**缺陷**：L283 全屏失败文案仍含过时语 `"请点击卡片下方「全高卡片视图」或打开 Pele Studio"` |
| 客户端导出与无障碍工具 | `src/core/svg-export-client.ts` | 356 行 | 导出 `serializeResolvedSvg`（固化 `--pele-*` 变量与圆角底色矩形）、`downloadSvgFromElement`、`downloadPngFromElement`（支持任意 `scale`）、`wireCopyButtons`（Invoker Commands `command="--copy"` + `click` 回退 + `navigator.clipboard` + `legacyCopy` `execCommand` + `role="status"`）、`wireToolbarRovingFallback`（仅在缺失原生 `focusGroup` 时挂载）、`observeHostAndSystemTheme`（**注**：L319 仅支持 `flexoki-*`/`gov-*`，需配合 P1 扩展 `github-*`/`print-mono`） |
| 作用域主题色板引擎 | `src/core/palette.ts` | 254 行 | 当前仅 3 族 7 模式（`flexoki`/`flexoki-light`/`flexoki-dark`/`gov`/`gov-light`/`gov-dark`/`host`）；`HOST_BRIDGE_VARS` 仅映射 `--card`/`--foreground`/`--secondary`/`--background`/`--border`/`--primary`/`--destructive`，**尚未映射** SEP-1865 标准 `--color-background-*`/`--color-text-*`/`--color-border-*`/`--color-ring-*`/`--font-sans`（P1 扩充至 5 族 11 模式，P3 负责宿主动态桥接） |
| 旧版 Studio HTML | `sidecars/pele_studio/index.html` | 114 行 | 依赖外置 `/preload.js`、`/styles.css`、`/ui.js`（非单文件，违反 `default-src 'none'` 内联 CSP）；含侧栏折叠、8 套快速模板、会话/工作区列表、`<textarea>`、诊断栏、1x/2x/3x PNG 倍率；主题下拉仅 3 族 7 项（L28–40） |
| 旧版 Studio 样式 | `sidecars/pele_studio/styles.css` | 533 行 | **违反 P-004 与作用域不变量**：L1 含 `:root { color-scheme: light dark; }`；**L30 含 `height: 100vh;`**；**L523 含 `height: calc(100vh - 46px);`**；全部 `--pele-*` 变量内联硬编码复制，未复用 `palette.ts` |
| 旧版 Studio 前端逻辑 | `src/sidecar/ui-client.ts` | 487 行 | 内联完整 `pele` 引擎（`sidecars/pele_studio/dist/ui.js` = **727 KiB**）；使用 `mount()`（`zoom: { always: true, controls: false, maxScale: 5 }`）；**缺陷 1**：L266/285/325 依赖 `localStorage`（MCP Apps 沙盒无持久化）；**缺陷 2**：L486 使用 `setInterval(..., 2000)` 轮询 `/api/state`；**缺陷 3**：L395 保存失败仅弹文本 toast，无 `HASH_CONFLICT` 对比恢复弹窗；**缺陷 4**：L305–319 切换模板直接覆盖编辑区，无未保存保护；**缺陷 5**：L53/L81 模板文案残留 `"antigravity-pele MCP"` 与 `"<agent-embed src=\"file:///...\">"` |
| 现有核心测试红线 | `tests/core.test.ts` | 241 行 | L160–168 / L211–212 强制断言 `color-scheme` meta、`role="toolbar" focusgroup="toolbar wrap"`、`command="--copy" commandfor="pele-source-code"`、`role="status"`、无 `/100vh/`、无 `/font-size:\s*(?:[0-9]\|10\|11)px/`；L215–240 校验 `dist/` 与 `sidecars/pele_studio/dist/` SPDX MIT + `springtian` + `kepano` + `Lucide Icons` 与 `cli.cjs` 首行 shebang |
| 端用户插件规则 | `rules/AGENTS.md` | 25 行 | 仍指向 `<agent-embed src="file:///...">`、`sidecar://antigravity-pele/pele_studio/` 与 `pele_open_in_studio` |
| 品牌图标与依赖现状 | `assets/logo.svg`、`package.json` | 9 行 / 62 行 | `logo.svg` 已是 `128×128` 留白约 10% 的 Flexoki 配色矢量图标；`dependencies` 仅 `pele: ^1.13.0`；`dist/` 当前：`cli.cjs` 1.1M、`mcp-worker.cjs` 1.1M、`mcp.cjs` 6.4K、`card-runtime.js` 12K |
| MCP Apps SDK 核验 | `npm view @modelcontextprotocol/ext-apps@2.2.0` | `2.2.0` | 导出 `.`、`./react`、`./server`、`./app-bridge`、`./app-with-deps`（含内置依赖、适合浏览器单文件打包，类型指向 `./dist/src/app.d.ts`）、`./react-with-deps`、`./schema.json`；运行时依赖仅 `@standard-schema/spec: ^1.1.0`；`peerDependencies` 含 `zod: ^4.2.0`、`@modelcontextprotocol/{core,client,server}: ^2.0.0`、`react`/`react-dom`（Vanilla TS 无需 React） |
| 视觉验证与 Stitch 工具链 | `~/.cache/ms-playwright/` + `stitch_ops.py` | Node `v24.21.0` | 本地已缓存 `chromium-1255`（`chrome` 与 `chrome-headless-shell`）及 `chromium-1248`；**注意**：仓库内未安装 `playwright` npm 包（`playwright: none`）；`stitch_ops.py` 已就位（Linux 代理环境须设 `NODE_USE_ENV_PROXY=1`，P-005） |

### 1.2 全量功能对等与零回归差异矩阵（Divergence Matrix）

确保旧版 `card.ts`/`runtime.ts`/`sidecars/pele_studio/*`/`ui-client.ts` 的**每一项控件与能力 100% 迁入新前端**，无任何静默功能退化：

| # | 能力 / 控件 | v0.1 现状位置 | P3 目标归属表面 | 演进与修复策略（含零回归承诺） |
| :---: | :--- | :--- | :--- | :--- |
| 1 | 40px 粘性顶栏工具条与键盘漫游 | `card.ts:177–244`, `index.html:13–62`, `svg-export-client.ts:261` | `card` / `studio` / `file-viewer` | 保留 `role="toolbar" focusgroup="toolbar wrap"` + `role="group"` + `role="separator"`（折行孤立分隔线以 `opacity: 0` 视觉隐藏而非 `display: none`，保留无障碍树）+ `wireToolbarRovingFallback`；顶栏增至 `40–44px` 以容纳触控/高 DPI 目标（按钮 `min-inline-size/block-size >= 26px`） |
| 2 | 视图切换（图 / 源码 / 分栏） | `card.ts:386–388`, `index.html:22–24` | 全部 3 表面 | `card` 保留 `视图`/`源码`/`分栏`（默认 `视图`）；`studio` 与 `file-viewer` 保留 `分栏`/`预览`/`源码`（默认 `分栏`）；全部用 `aria-pressed="true\|false"` 驱动样式 |
| 3 | 自适应高度 / 紧凑 / 固定 / 全屏 | `card.ts:71–100,414–415`, `runtime.ts:76–123,255–295` | `card`（高度+全屏） | **升级解锁 `10,000px`**：`card-app.ts` 按 `Math.min(hostMaxHeight, structuredContent.maxHeight ?? hostMaxHeight)` 计算（`hostMaxHeight` 取 `containerDimensions.maxHeight ?? 10000`），保留 `compact <= 416px` 与 `fixed` 像素值；修复 L283 全屏失败文案，改为提示“打开右侧 Pele Studio 工作台”；**`<10ms` 内首帧主动上报 `size-changed`** |
| 4 | 缩放与拖拽平移（`Ctrl/Cmd+Wheel`） | `runtime.ts:125–233`, `ui-client.ts:156–160,346–357` | 全部 3 表面 | `card` 延续 `0.2x–4x` 光标锚定 `Ctrl/Cmd+Wheel` + 指针捕获拖拽 + `- / 100% / +`；`studio`/`file-viewer` 延续 `pele.mount` `zoom: { always: true, controls: false, maxScale: 5 }`；**新增 `5px` 指针移动死区**，确保点击节点拾取不与拖拽平移冲突 |
| 5 | 主题选择器与动态宿主同步 | `card.ts:392–404`, `index.html:28–40`, `palette.ts:106–128` | 全部 3 表面 | **从 3 族 7 模式升级为 5 族 11 模式**：新增 `github` / `github-light` / `github-dark` 与 `print-mono`；MCP App 默认设为 **`host`**；通过 `onhostcontextchanged` 实时调用 `applyDocumentTheme` + `applyHostStyleVariables` 并映射 `--color-background-*`/`--color-text-*`/`--color-border-*`/`--color-ring-*`/`--font-sans`（附 Flexoki 回退）；持久化至 `pele_app_set_pref`（取代 `localStorage`） |
| 6 | 一键复制源码 | `card.ts:419`, `index.html:50`, `svg-export-client.ts:178–255` | 全部 3 表面 | 复用 `wireCopyButtons(statusEl)` + `command="--copy" commandfor="..."` + `role="status"` 外置状态区 + `execCommand` 兜底；`studio`/`file-viewer` 目标为 `<textarea>`，自动读 `.value` |
| 7 | SVG 与高分 PNG 导出 | `card.ts:420–421`, `index.html:52–58`, `svg-export-client.ts:59–156` | 全部 3 表面 | 保留 `serializeResolvedSvg` 固化当前计算态 `--pele-*`；`card` 导出 SVG + `2x` PNG（可按 `preferences.pngScale`）；`studio` 与 `file-viewer` 保留 `1x` / `2x` / `3x` 选择器并通过 `pele_app_set_pref` 记忆；`file-viewer` 额外提供 `下载 .mmd` 兜底 |
| 8 | 8 套 Scratchpad 快速模板 | `index.html:72–83`, `ui-client.ts:42–94,302–319` | `studio` | 完整保留全部 8 套（`swimlane`、`agentflow`、`gantt`、`mindmap`、`sequence`、`railroad`、`venn`、`cynefin`）；修正 `agentflow` 与 `sequence` 中过时的 `antigravity-pele MCP` / `<agent-embed>` 文案为 `pele-diagrams` / `ui://pele/card.html`；**新增脏文件保护**：当当前文件未保存时弹出原生 `<dialog>` 确认切换 |
| 9 | 实时语法校验与行号错误高亮 | `index.html:103–104`, `ui-client.ts:164–188` | `studio` / `file-viewer` | 保留 `<1ms` `mount()` 实时预览与底部 `Line X:Y [code] message` 诊断栏；**新增同步滚动行号槽（gutter）与错误行视觉高亮层**（零重型编辑器依赖，仅 `< 2 KiB` 纯 DOM 实现），点击诊断栏可一键跳转聚焦错误行 |
| 10 | `HASH_CONFLICT` 乐观并发冲突恢复 | `ui-client.ts:390–398`（仅 toast） | `studio` | **重大增强**：当 `pele_app_save_block` 返回 `{ ok: false, code: 'HASH_CONFLICT', status: 409, diskHash, diskCode }` 时，打开**原生 `<dialog>` 模态恢复对话框**（按 Modern Web Guidance，不加 `role="dialog"`/`aria-modal`），并排展示本地与磁盘哈希/行数/首差异行摘要，提供 **`载入磁盘最新版本`**（安全默认 `autofocus`）、**`复制我的修改`** 与 **`取消继续编辑`**；同步清理冲突后状态 |
| 11 | 侧栏折叠与多源导航树 | `index.html:15,65–95`, `ui-client.ts:221–264,295–298` | `studio`（`file-viewer` 刻意精简无侧栏） | 保留 `☰` `aria-expanded` 折叠、会话图表/工作区图表计数胶囊；**新增「草稿恢复」分组（`source: 'draft'`）**；窄屏抽屉用容器相对定位 `height: calc(100% - 44px)` **彻底消除 `100vh`**；折叠态记忆至 `pele_app_set_pref.sidebarCollapsed` |
| 12 | 未保存标记与即时草稿持久化 | `index.html:101`, `ui-client.ts:148–154,359–366` | `studio` / `file-viewer` | 保留 `● 未保存` 指示灯；保存按钮无修改或只读时设 **`aria-disabled="true"`**（严禁在 `role="toolbar"` 内用 `disabled` 破坏方向键可达性）；输入经 **`300ms` 防抖自动调用 `pele_app_save_draft`**，重开时提示恢复草稿（零 `localStorage` / 零 teardown 依赖） |
| 13 | 节点语义检查器挂载槽（P4 协同） | 新增（v0.1 无此能力） | `card` / `studio` | 预留 `<div id="pele-inspector-bar" class="pele-inspector-slot" hidden></div>` 与 `[data-pele-hover="true"]` / `[data-pele-selected="true"]` 样式钩子；`global` 视图自动隐藏依赖 `message`/`updateModelContext` 的按钮 |
| 14 | 内部存储与刷新机制 | `localStorage` + `setInterval(..., 2000)` HTTP 轮询 | `bridge.ts` | **全面废除** `localStorage`、`IndexedDB`、`cookies`、`window.sidecar.fetch` 与 2s 盲轮询；改为 `pele_app_get_state`（支持 `clientEtag` 增量对比 + `unchanged: true`）在挂载、手动刷新、`ontoolresult` 与保存成功后触发 |
| 15 | 宿主 `.mmd`/`.mermaid` 原生打开与保存 | 新增（v0.1 无此能力） | `file-viewer` | 通过 `resources/read` 读取不透明 `antigravity-file://<uuid>/...`（同时兼容 `.text` 与 base64 `.blob` UTF-8 解码）；**仅当 `hostContext["com.google.antigravity/resources"]?.write` 为真时启用保存**，调用 `com.google.antigravity/resources/write`；否则显示「只读」徽章并保留复制/导出/下载 `.mmd` |

---

## §2 UI/UX 信息架构、Stitch Canvas 4-Layer Prompts 与目标前端契约

### 2.1 三表面信息架构与宿主运行时序

```mermaid
flowchart TD
  subgraph Host["MCP Apps 宿主 (Antigravity App / VS Code / Claude Desktop)"]
    Chat["Chat 会话流<br/>(scrollable=false, 上限 10000px)"]
    Aux["右侧 aux_pane<br/>(hideFloatingComposer=true)"]
    Global["左侧 global 全屏页<br/>(无 message / updateModelContext)"]
    FileTab["原生文件标签页<br/>(.mmd / .mermaid)"]
  end

  subgraph UI["单文件零外链前端产物 (dist/ui/*.html)"]
    Card["card.html (< 150 KiB)<br/>card-app.ts + bridge.ts<br/>(无 pele 引擎)"]
    Studio["studio.html (< 1.8 MiB)<br/>studio-app.ts + bridge.ts<br/>(内联 pele v1.13.0)"]
    Viewer["file-viewer.html (< 1.8 MiB)<br/>file-viewer-app.ts + bridge.ts<br/>(内联 pele v1.13.0)"]
  end

  subgraph CoreReuse["复用既有零依赖模块"]
    Palette["src/core/palette.ts<br/>(5 族 11 模式)"]
    Export["src/core/svg-export-client.ts<br/>(SVG/PNG/复制/键盘漫游/主题监听)"]
    Slot["预留 Inspector 槽位<br/>(#pele-inspector-bar, P4 接入)"]
  end

  Chat -->|"ui://pele/card.html"| Card
  Aux -->|"ui://pele/studio.html"| Studio
  Global -->|"ui://pele/studio.html"| Studio
  FileTab -->|"ui://pele/file-viewer.html"| Viewer

  Card --> Palette
  Card --> Export
  Card --> Slot
  Studio --> Palette
  Studio --> Export
  Studio --> Slot
  Viewer --> Palette
  Viewer --> Export
```

```mermaid
sequenceDiagram
  autonumber
  participant Host as "MCP 宿主 (Antigravity / 第三方)"
  participant Bridge as "src/apps/bridge.ts (FIFO=4)"
  participant AppUI as "card-app.ts"
  participant Server as "dist/mcp-worker.cjs"

  Note over AppUI,Bridge: 先注册事件处理器，再调用 app.connect() 防止丢失首批通知
  AppUI->>Bridge: connect()
  Bridge->>Host: ui/initialize
  Host-->>Bridge: hostCapabilities + hostContext (theme, styles.variables, maxHeight)
  Bridge->>AppUI: applyDocumentTheme + applyHostStyleVariables

  Host-->>AppUI: ontoolresult (structuredContent含 width/height, oversized?)
  AppUI-->>Host: <10ms 内发送 size-changed (避开 100ms 150px 闪缩回退)

  alt oversized == true (原载荷 > 800 KiB)
    AppUI->>Bridge: callServerTool("pele_app_get_item", itemId)
    Bridge->>Server: FIFO 排队 + 同类去重 (maxConcurrency=4)
    Server-->>Bridge: 完整 svg + code + entityMap
    Bridge-->>AppUI: 替换首帧占位并重发 size-changed
  end

  opt 编辑器变更 (Studio / File Viewer)
    AppUI->>Bridge: scheduleDraftSave(300ms 防抖)
    Bridge->>Server: pele_app_save_draft(draftKey, code)
  end

  Host-->>Bridge: onhostcontextchanged (主题切换)
  Bridge->>AppUI: 同步 --pele-* 宿主桥接变量与 resolved theme
```

### 2.2 Stitch Canvas 4-Layer Prompts（可直接运行）

遵循 `stitch/SKILL.md` §2.3 四层高密度提示规范（**Layer 1** 平台/视口/美学原型 → **Layer 2** 宏观空间与精确栅格比例 → **Layer 3** 组件层级与零占位符真实域文案，`英文结构 + 中文界面文案` → **Layer 4** Token 解耦说明）以及 P-005（`NODE_USE_ENV_PROXY=1` 经由 `stitch_ops.py` 执行）。

> **安全边界提醒**：Stitch 导出的 HTML/CSS **仅作为视觉设计与 Token 参考基准**，归档到 `docs/roadmap/ui-design/`；**严禁**将 Stitch 生成的外链 Google Fonts、Tailwind CDN、Lucide CDN 或 `100vh`/`<12px` 样式直接复制进 `src/apps/` 或 `dist/ui/*.html`。

#### Screen 1 — Inline Chat Card（`ui://pele/card.html`）

```text
[Layer 1 — Platform, Viewport & Aesthetic Archetype]
Design a desktop embedded interactive diagram card component (DESKTOP viewport 760x480px container on a neutral subtle canvas, designed to expand vertically up to 10000px without internal clipping). Aesthetic archetype: "Calm Technical Documentation Card inspired by Linear, Obsidian Flexoki, and GitHub Primer" — crisp 1px borders, warm paper surface harmony, zero drop-shadow bloat, high-contrast legibility, light mode showcase.

[Layer 2 — Macro Spatial Layout & Grid Proportions]
Single rounded container (10px radius, 1px subtle border):
- Top sticky header bar: 40px height, 100% width, flex space-between, 8px horizontal padding. Left group (title + diagram type pill, ~28% max). Right group (single-row accessible toolbar with thin 1px vertical separators, ~72%).
- Primary diagram workspace stage: full width, 400px height in preview state (subtle dot-free flat surface background), centered scalable architecture flowchart SVG showing 4 connected rounded nodes and 1 labeled decision edge.
- Optional compact bottom floating pill bar (not obscuring edges): 36px height, centered 12px from bottom, translucent elevated surface with subtle 1px border (visible preview of selected-node inspector state: node label + line badge + 3 small action buttons).

[Layer 3 — Component Hierarchy & Zero-Placeholder Domain Copy]
Header left:
- Title: "MCP Apps 请求与分块时序" (13px semibold, truncated with ellipsis)
- Pill badge: "flowchart" (12px medium rounded pill)
Header right toolbar (all text strictly >= 12px, min button height 26px):
- Segmented view toggle group: "视图" (active solid accent), "源码", "分栏"
- Vertical separator
- Compact theme dropdown showing: "跟随宿主 (Host)" (hint: 5 palettes: Host, Flexoki, Gov, GitHub, Print-Mono)
- Vertical separator
- Zoom group: "-", "100%", "+"
- Vertical separator
- Height/view toggles: "自适应" (active pressed state), "全屏"
- Vertical separator
- Actions: "复制", "SVG", "PNG"
Bottom floating inspector pill (demonstrating node selection):
- Label chip: "CoreRenderer · src/core/renderer.ts:L74"
- Action buttons: "附加到对话", "解释此节点", "跳转源码"
Status hint (right-aligned muted text, 12px): "已复制"

[Layer 4 — Design System Token Decoupling]
Do not hardcode conflicting brand gradients or neon palettes. Anchor surface, foreground, muted text, hairline border, active accent, and diagram series accents to clean semantic warm-paper / host-adaptable CSS token roles (minimum font size strictly 12px across every badge, pill, button, and caption; zero full-viewport height assumptions; no external font dependencies).
```

#### Screen 2 — Pele Studio Workbench（`ui://pele/studio.html`）

```text
[Layer 1 — Platform, Viewport & Aesthetic Archetype]
Design a desktop developer diagram IDE workbench (DESKTOP 1440x900px, usable both inside a right-hand IDE aux pane and as a full-screen global view). Aesthetic archetype: "Precision Calm Developer Workbench inspired by Linear, Raycast, and Zed Editor" — clean 1px structural hairline dividers, balanced visual density, zero decorative fluff, warm ink light mode aesthetic.

[Layer 2 — Macro Spatial Layout & Grid Proportions]
Full-height flex column (100% container height, zero page scrollbar):
- Top bar: 44px fixed height, 100% width, brand cluster left (menu toggle + icon + "Pele Studio" + type badge), compact toolbar right with hairline separators and right-aligned status slot.
- Main horizontal row filling remaining height (856px):
  - Left collapsible sidebar: 248px fixed width (17.2%), independently scrollable vertical stack with 3 sections (Scratchpad + templates, Conversation Diagrams, Workspace Docs + Drafts).
  - Center/Right split workspace (1192px, 82.8%), 2-column CSS grid:
    - Left Editor Pane: 44% width (~524px) — 32px pane header bar (file path + dirty dot), flex-1 code area with 40px line-number gutter (12px monospace muted) and highlighted error row line 12 (subtle soft red tint), bottom 68px diagnostic strip.
    - Right Preview Pane: 56% width (~668px) — clean scalable diagram stage showing a swimlane architecture diagram ("User / Agent / MCP Worker"), plus a compact floating inspector pill anchored cleanly at bottom-center.

[Layer 3 — Component Hierarchy & Zero-Placeholder Domain Copy]
Top bar:
- Left: Hamburger button "☰", square blue geometric diagram icon, bold title "Pele Studio" (14px), pill badge "swimlane-beta" (12px).
- Right toolbar (all controls >= 12px): View group ("分栏" active, "预览", "源码") | Theme dropdown ("默认暖墨 (自动)") | Zoom ("-", "100%", "+") | Actions ("复制", primary solid button "保存回原文件", "SVG", scale dropdown "2x", "PNG", refresh icon button "刷新").
- Status hint: "草稿已自动保存" (12px muted).
Left sidebar sections (all labels >= 12px):
- Heading "Scratchpad 草稿" + active card "自由草稿页 (Scratchpad)" / sub "实时调试 33 种图表语法" + label "快速模板" + select "-- 插入扩展语法示例 --".
- Heading "当前对话图表" + count pill "3" + items: "MCP Apps 全景架构" ("flowchart · 刚更新"), "大载荷分块时序" ("sequence · 842 KiB"), "发布里程碑" ("gantt · 2m").
- Heading "工作区文档图表" + count pill "4" + items: "README.md #1" ("architecture-beta"), "docs/design.md #2" ("swimlane-beta · 未保存草稿").
Editor pane header:
- Truncated path "docs/roadmap/architecture-v2-upgrade-design.md #2" + amber indicator "● 未保存".
Editor code sample (monospace 13px, line numbers 1–14):
- Mermaid swimlane-beta LR source with line 12 softly highlighted as syntax error example.
Bottom diagnostic bar:
- Subtle danger-tinted bar: "Line 12:7 [PARSE_ERR] Expected 'end' or node id — 点击跳转至第 12 行".
Preview pane floating inspector bar (subtle elevated card):
- "已选节点：Worker (L8)" + buttons "附加到对话", "提问/重构", "打开源文件".

[Layer 4 — Design System Token Decoupling]
Keep semantic token separation across background, secondary surface, alternate hover surface, hairline border, primary accent, warning amber, and critical error tokens. Maintain strict >= 12px minimum font size everywhere, high contrast (WCAG AA >= 4.5:1 text, >= 3:1 controls), and omit hardcoded conflicting color overrides. Show a clean top-bar save button that adapts when disabled (muted opacity, not removed). Also keep bottom margin clearance clear so no floating host composer covers controls.
```

#### Screen 3 — Native `.mmd` / `.mermaid` File Viewer（`ui://pele/file-viewer.html`）

```text
[Layer 1 — Platform, Viewport & Aesthetic Archetype]
Design a focused desktop native file editor & live previewer for standalone `.mmd` and `.mermaid` diagram source files (DESKTOP 1280x800px). Aesthetic archetype: "Minimalist Split-Pane Code & Diagram Studio inspired by Obsidian, Zed, and GitHub File Preview" — sidebar-free maximum canvas clarity, crisp hairline dividers, calm professional documentation tone.

[Layer 2 — Macro Spatial Layout & Grid Proportions]
Full container flex column (100% height):
- Top header bar: 44px fixed height, 100% width. Left cluster (~38%): geometric diagram logo + filename + extension badge + permission status badge ("可保存" or muted "只读"). Right cluster (~62%): single-row toolbar with view toggles, theme selector, zoom controls, copy, export SVG/PNG with scale selector, download `.mmd`, and primary "保存文件" button.
- Main split workspace: 100% width, remaining height (756px), NO sidebar, clean 2-column split (45% Editor Pane / 55% Live Preview Pane):
  - Editor Pane: 32px meta bar (URI/filename + dirty dot + EOL tag "LF"), flex-1 monospace code editor with 40px line-number gutter, 36px bottom status strip ("Ready · sequenceDiagram · 680×420 · 0.6ms").
  - Preview Pane: centered crisp sequence diagram with clean whitespace, subtle hairline frame, zero visual clutter.

[Layer 3 — Component Hierarchy & Zero-Placeholder Domain Copy]
Header left:
- Logo icon, filename "auth-handshake.mmd" (14px semibold), pill badge "sequence" (12px), green-subtle pill "可保存" (12px) [annotated variant: muted pill "只读 (宿主未开放写回)"].
Header right toolbar (strictly >= 12px):
- View group: "分栏" (active), "预览", "源码"
- Theme dropdown: "GitHub (浅色)"
- Zoom group: "-", "100%", "+"
- Export & Save: "复制", "SVG", "2x", "PNG", "下载 .mmd", primary button "保存文件"
- Status feedback: "已保存" (12px)
Editor meta bar:
- Left: "antigravity-file://auth-handshake.mmd" (12px monospace muted)
- Right: "LF · 18 行" + "● 未保存" (amber when dirty)
Editor code (13px monospace):
- Realistic 12-line Mermaid sequenceDiagram showing Host -> Shell -> Worker -> UI handshake (no semicolons in messages).
Bottom diagnostic strip:
- Ok state: "Ready · Pele 1.13.0 · 语法有效 · 草稿已同步" (12px monospace muted).

[Layer 4 — Design System Token Decoupling]
Design purely with semantic theme roles (adaptive to Host, Flexoki, Gov Clean, GitHub Primer, and Print-Mono monochrome) without hardcoded neon hues. Minimum font size strictly 12px across every pill, gutter number, status line, and button. Avoid any full-viewport fixed-pixel height hacks and maintain crisp light/dark parity.
```

#### Stage 2.0 自动化调用命令模板（遵守 P-005）

```bash
# 1. 健康检查与密钥/代理自动桥接（强制 NODE_USE_ENV_PROXY=1）
python3 /home/springtian/.gemini/config/skills/stitch/scripts/stitch_ops.py doctor

# 2. 创建项目并逐屏生成 + 导出 PNG/HTML 参考稿至 .stitch/exports/（不污染 src/）
python3 /home/springtian/.gemini/config/skills/stitch/scripts/stitch_ops.py generate-screen \
  --new-project "Pele Diagrams v1.0 MCP Apps" \
  --title "Screen 01 - Inline Card" \
  --device DESKTOP --model GEMINI_3_8_FLASH \
  --prompt-file /tmp/pele-stitch-card.txt \
  --out-dir ./.stitch/exports/card

# 3. 复用同一 project-id 生成 Screen 02（Studio）与 Screen 03（File Viewer），随后整理 DESIGN.md 与基准 PNG：
#    docs/roadmap/ui-design/DESIGN.md
#    docs/roadmap/ui-design/stitch-01-card.png
#    docs/roadmap/ui-design/stitch-02-studio.png
#    docs/roadmap/ui-design/stitch-03-file-viewer.png
```

---

### 2.3 目标前端目录结构与文件契约

```text
src/apps/
├── bridge.ts                  # MCP Apps SDK (@modelcontextprotocol/ext-apps/app-with-deps) 公共桥接层
├── card-app.ts                # ui://pele/card.html 入口（零 pele 引擎依赖，< 150 KiB）
├── studio-app.ts              # ui://pele/studio.html 入口（内联 pele v1.13.0，< 1.8 MiB）
├── file-viewer-app.ts         # ui://pele/file-viewer.html 入口（内联 pele v1.13.0，< 1.8 MiB）
├── editor-gutter.ts           # 轻量行号槽 + PeleError 行高亮叠加器（< 2 KiB，studio/viewer 共用）
├── dialogs.ts                 # 原生 <dialog>：HASH_CONFLICT 冲突恢复与未保存切换确认
├── styles/
│   ├── tokens.css             # 5 族作用域桥接变量、通用按钮/工具条/dialog/a11y/forced-colors 基类
│   ├── card.css               # 内联卡片布局、sticky 顶栏、Inspector 槽位与 hover/selected 样式
│   ├── studio.css             # Studio 双栏/侧栏响应式抽屉（零 100vh）与诊断条样式
│   └── file-viewer.css        # 单文件精简编辑器与只读/可写徽章样式
└── templates/
    ├── card.html              # 单文件注入模板（<!-- __PELE_CSS__ --> / <!-- __PELE_JS__ -->）
    ├── studio.html            # 单文件注入模板（含侧栏、模板菜单、HASH_CONFLICT <dialog>）
    └── file-viewer.html       # 单文件注入模板（无侧栏精简布局）
```

> **现代 Web 标准遵循（检索自 `modern-web-guidance`）**：
> - `toolbar`：单 Tab 停靠点 `role="toolbar" focusgroup="toolbar wrap"` + `wireToolbarRovingFallback`；禁用态用 `aria-disabled="true"`；折行孤立分隔线用 `opacity: 0`；交互按钮 `min-inline-size/block-size >= 26px`；`:hover` 包裹在 `@media (hover: hover)`；动画包裹在 `@media (prefers-reduced-motion: no-preference)`；支持 `forced-colors: active` 系统色与 `:focus-visible` 轮廓。
> - `dialog`：`HASH_CONFLICT` 与脏文件切换确认均使用原生 `<dialog>` + `showModal()`，**不加** `role="dialog"` / `aria-modal` / 手动焦点陷阱；`dialog:modal` 与 `dialog::backdrop` 配 `overscroll-behavior: contain`；安全动作（`载入磁盘最新版本` / `取消`）设 `autofocus`；`close` 事件读取 `returnValue` 后立即置空防残留。
> - `dark-mode`：`<head>` 必含 `<meta name="color-scheme" content="light dark">`；`scrollbar-color` 按需配合 `@supports not (scrollbar-color: auto)` 回退；**严禁向宿主 `:root` 写入任何 `--pele-*` 变量**（所有令牌严格限定在 `#pele-card` / `.pele-studio` / `.pele-viewer` 容器内）。

### 2.4 `src/apps/bridge.ts` 精确契约

```ts
import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps/app-with-deps';
import type { ThemeMode } from '../core/palette.js';

export const PELE_INTERNAL_RPC = {
  getState: 'pele_app_get_state',
  getItem: 'pele_app_get_item',
  saveBlock: 'pele_app_save_block',
  saveDraft: 'pele_app_save_draft',
  setPref: 'pele_app_set_pref',
} as const;

export const MAX_INLINE_RESULT_BYTES = 800 * 1024; // 819,200 B UTF-8（与 P2 冻结一致）
export const RPC_MAX_CONCURRENCY = 4;              // 宿主单视图并发上限防线
export const DRAFT_DEBOUNCE_MS = 300;              // 无 ui/resource-teardown 即时落盘防抖
export const DRAG_DEADZONE_PX = 5;                 // 拖拽平移与节点点击拾取区分阈值

export interface HostCapabilitiesSummary {
  canServerTools: boolean;
  canMessage: boolean;            // global 视图为 false -> 隐藏按钮
  canUpdateModelContext: boolean; // global 视图为 false -> 隐藏按钮
  canOpenLink: boolean;
  canToggleAuxPane: boolean;      // 默认 true，遇 -32601 后降级为 false
  canWriteOpaqueResource: boolean;// 来自 hostContext["com.google.antigravity/resources"]?.write
}

export interface RpcQueueOptions {
  maxConcurrency?: number;        // 默认 4
}

/** FIFO 队列 + 同 key 在途请求去重（防止触发宿主并发上限） */
export class RpcQueue {
  private active = 0;
  private readonly queue: Array<() => void> = [];
  private readonly inflight = new Map<string, Promise<unknown>>();
  constructor(private readonly maxConcurrency = RPC_MAX_CONCURRENCY) {}

  enqueue<T>(dedupKey: string | null, task: () => Promise<T>): Promise<T> { /* ... */ }
  get pendingCount(): number { /* ... */ }
  get activeCount(): number { /* ... */ }
}

/** 零依赖 @standard-schema/spec 透传校验器（避免向 card.html 打入 zod 体积） */
export function createPassthroughSchema<T>() {
  return {
    '~standard': {
      version: 1 as const,
      vendor: 'pele-diagrams',
      validate: (value: unknown) => ({ value: value as T }),
    },
  };
}

/** 300ms 防抖草稿保存控制器（绝不使用 localStorage/IndexedDB/cookies） */
export class DraftAutosaveController {
  constructor(
    private readonly saveFn: (payload: SaveDraftParams) => Promise<SaveDraftResult>,
    private readonly delayMs = DRAFT_DEBOUNCE_MS
  ) {}
  schedule(payload: SaveDraftParams): void { /* 防抖重设计时器 */ }
  flush(): Promise<void> { /* 立即发送挂起草稿 */ }
  cancel(): void { /* 保存成功/切换清空 */ }
}

/** 将宿主 styles.variables 桥接至容器局部 --pele-*（绝不写入宿主 :root） */
export function syncHostContext(
  containerEl: HTMLElement,
  ctx: Record<string, unknown> | undefined
): { theme?: 'light' | 'dark'; maxHeight?: number; canWriteResource: boolean };

/** 兼容 text 与 base64 blob 的不透明 antigravity-file:// 资源读取 */
export async function readOpaqueFileResource(
  app: App,
  uri: string
): Promise<{ text: string; mimeType?: string; encoding: 'text' | 'blob' }>;

/** 仅在 canWriteResource === true 时调用 com.google.antigravity/resources/write */
export async function writeOpaqueFileResource(
  app: App,
  uri: string,
  text: string
): Promise<{ ok: true } | { ok: false; code: 'UNSUPPORTED' | 'METHOD_NOT_FOUND' | 'WRITE_ERROR'; message: string }>;

/** P4 node-inspector.ts 适配器（把 app.request(req, schema) 包装为两参可选调用） */
export function createInspectorClient(app: App, onAuxPaneUnsupported: () => void): InspectorAppClient;
```

**关键实现不变量**：
1. **`app.ontoolinput` / `app.ontoolresult` / `app.onhostcontextchanged` / `app.ontoolcancelled` 必须在 `await app.connect()` 之前注册完毕**，避免丢失宿主首包通知。
2. **`card-app.ts` `<10ms` 首帧抢跑**：收到 `ontoolresult` 后，同步读取 `structuredContent.width/height` 与 `heightMode`/`maxHeight` 计算目标高度，立即写入 `#pele-workspace.style.height` 并调用 `app.sendSizeChanged({ width, height })`（**不等待** `oversized` 二次拉取、不等待 `ResizeObserver` 下一帧、不等待图片解码）；并在 `structuredContent.oversized === true` 时显示轻量骨架提示、经 `RpcQueue` 调用 `pele_app_get_item({ itemId, kind: 'blob' })` 完成后原地替换 SVG 并重发 `size-changed`。
3. **宿主主题变量映射（`host` 模式）**：在容器 `#pele-card` / `.pele-studio` / `.pele-viewer` 上将 `--color-background-primary` → `--pele-bg`、`--color-text-primary` → `--pele-fg`、`--color-text-secondary` → `--pele-muted`、`--color-background-secondary` → `--pele-surface`、`--color-background-tertiary` → `--pele-surface-alt`、`--color-border-primary` → `--pele-border`、`--color-ring-primary` → `--pele-accent`、**`var(--color-text-danger, var(--destructive, #af3029))` → `--pele-critical` / `--pele-error`**（与 P1 `palette.ts` `HOST_BRIDGE_VARS` 完全一致），并保留 Flexoki 回退值。
4. **能力门控与 `global` 视图防死按钮**：读取 `app.getHostCapabilities()`；当 `canMessage === false` 或 `canUpdateModelContext === false` 时，向 `node-inspector` 传递实时能力快照并隐藏对应按钮（仅保留节点高亮与复制 `path:line`）。
5. **5 族 11 模式统一下拉生成器**：`buildThemeSelectOptions(selectEl, currentTheme)` 在 3 个表面共用同一份清单：
   - `host`（跟随宿主 Host — MCP App 默认）
   - `flexoki` / `flexoki-light` / `flexoki-dark`（默认暖墨）
   - `gov` / `gov-light` / `gov-dark`（政务清爽）
   - `github` / `github-light` / `github-dark`（GitHub Primer）
   - `print-mono`（黑白打印高对比）

### 2.5 已冻结跨阶段契约汇总（P2 ↔ P3 与 P3 ↔ P4）

#### A. 与 P2（Planner B）冻结的 `src/mcp/schemas.ts` 契约

- **`ui://` 资源（MIME 固定 `text/html;profile=mcp-app`，省略 `_meta.ui.csp` 强制 `default-src 'none'`）**：
  - `ui://pele/card.html`：`_meta: { ui: { prefersBorder: false }, "com.google.antigravity/ui": { scrollable: false } }`；工具 `pele_render_card` **严禁**挂 `aux_pane` / `global`。
  - `ui://pele/studio.html`：`_meta: { ui: { prefersBorder: false } }`；工具 `pele_open_studio`（兼容分发别名 `pele_open_in_studio`，P3 仅引用 `pele_open_studio`）挂 `aux_pane`（`hideFloatingComposer: true`）与 `global`；全部参数可选以兼容 `{}` 启动。
  - `ui://pele/file-viewer.html`：`_meta: { ui: { prefersBorder: false } }`；工具 `pele_file_viewer` 挂 `file`（`[".mmd", ".mermaid"]`）。
  - `PELE_UI_DEV_DIR`：直接读取 `${PELE_UI_DEV_DIR}/{card,studio,file-viewer}.html`（热更新不重启）。
- **`pele_render_card` `structuredContent`（`schemaVersion: 1`，阈值 `800 * 1024 = 819,200` B UTF-8）**：
  - 始终存在：`schemaVersion: 1`, `ok: true`, `oversized: boolean`, `itemId`, `title`, `slug`, `diagramType`, `mermaidType`, `isNativeSupported`, `isPeleExclusive`, `width`, `height`, `theme`, `heightMode`, `fixedHeight?`, `maxHeight`（默认 `10000`，范围 `[200, 10000]`）, `sourceHash`, `sourceFile?`, `blockIndex?`。
  - 正常态包含：`svg`, `code`, `entityMap?`。
  - 超限态（`oversized: true`）：`svg: ""`, `code: ""`, 省略 `entityMap`，附带 `payloadBytes`；前端调用 `pele_app_get_item({ itemId, kind: 'blob' })` 回填。
- **`pele_open_studio` `structuredContent`**：`{ schemaVersion: 1, ok: true, focusedId?, itemId?, filePath?, blockIndex?, code?, title?, theme?, conversationId?, blocksFound?, draftKey? }`（全可选）。
- **5 个 `pele_app_*` 内部 RPC**（描述均以 `[App-Internal RPC — do not call directly from model]` 开头，`_meta: { ui: { visibility: ["app"] } }`，失败统一返回 `{ schemaVersion: 1, ok: false, code: 'HASH_CONFLICT'|'SYNTAX_ERROR'|'FORBIDDEN'|'NOT_FOUND'|'INVALID_INPUT'|'EXPIRED'|'IO_ERROR', status: 400|403|404|409|410|500, error, filePath?, blockIndex?, diskHash?, diskCode?, diagnostics? }` 且 `isError: true`）：
  1. `pele_app_get_state({ conversationId?, workspaceRoots?, filePath?, blockIndex?, clientEtag?, includeDrafts? })` → `{ schemaVersion: 1, ok: true, unchanged, etag, focusedId?, items: StudioTreeItem[], drafts: DraftSummary[], preferences: PelePreferences, workspaceRoots, serverVersion }`
  2. `pele_app_get_item({ itemId?, filePath?, blockIndex?, kind?, includeEntityMap?, workspaceRoots?, conversationId? })` → `{ schemaVersion: 1, ok: true, item: StudioTreeItem & { svg?, width?, height?, mermaidType?, slug?, isNativeSupported?, isPeleExclusive?, theme?, heightMode?, fixedHeight?, maxHeight?, entityMap?, eol? } }` | 统一错误信封（如 `NOT_FOUND` / `EXPIRED` / `FORBIDDEN` / `INVALID_INPUT`）
  3. `pele_app_save_block({ filePath, blockIndex?, kind?, expectedHash, newCode, title?, theme?, workspaceRoots?, conversationId?, clearDraftKey? })` → `{ schemaVersion: 1, ok: true, filePath, blockIndex?, updatedHash, codeStartLine?, fenceEndLine?, savedAt, draftCleared }` | 统一错误信封（`HASH_CONFLICT` 必含 `status: 409`, `diskHash`, `diskCode`；成功时服务端原子清理 `clearDraftKey`）
  4. `pele_app_save_draft({ draftKey, code, title?, filePath?, blockIndex?, baseHash?, theme?, clear? })` → `{ schemaVersion: 1, ok: true, draftKey, sourceHash, savedAt, bytes, cleared }`（`draftKey` 规范化为 16 位小写 hex）
  5. `pele_app_set_pref({ theme?, heightMode?, fixedHeight?, maxHeight?, pngScale?, inspectorEnabled?, sidebarCollapsed? })` → `{ schemaVersion: 1, ok: true, preferences: PelePreferences }`（`PelePreferences` 含 `schemaVersion: 1, theme, heightMode, fixedHeight?, maxHeight, pngScale: 1|2|3, inspectorEnabled, sidebarCollapsed, updatedAt`；默认 `theme: 'host'`, `heightMode: 'auto'`, `maxHeight: 10000`, `pngScale: 2`, `inspectorEnabled: true`, `sidebarCollapsed: false`）。
- **`com.google.antigravity/resources/write` 参数提示**：当前 Antigravity `mcp-app-development/SKILL.md` 未公开该扩展字段细节；P3 封装为 `{ uri, text?, blob? }`（首选 `text`）并兼容 `-32601`/不支持返回，须在 Stage 2.2 / Phase 5 实机联调确认最终参数键。

#### B. 与 P4（Planner D）冻结的 `DiagramEntityMap` 与 `node-inspector.ts` 契约

经 Planner D 实测 `pele@1.13.0` AST 与 SVG 输出后**确立以下关键纠偏（Contract Delta）**：
- **SVG 实体属性直接使用 `pele` 原生 `data-id`**（而非自定义 `data-pele-entity-id`，19/20 已探测图谱均原生输出！）。
- **高亮/选中状态属性**：`node-inspector.ts` 在匹配的 `<g>` 上切换 `data-pele-hover="true"` 与 `data-pele-selected="true"`；P3 在 `tokens.css`/`card.css`/`studio.css` 预埋作用域规则（基于 `--pele-accent` 轮廓/微弱 `drop-shadow`）。
- **命中排除与重复成对处理**：忽略 `g.pele-edge` 与 `g.pele-edge-label`；`sequenceDiagram` 顶部与底部 `.pele-actor-footer` 共享同一 `data-id`，须通过 `querySelectorAll(svgSelector)` 同步高亮；`xychart` 无 `data-id`（`entities: []`，优雅禁用检查器）。
- **字段对齐**：`structuredContent.sourceFile` ↔ `DiagramEntityMap.filePath` 显式映射；`DiagramEntityNode` 保留蓝图 7 成员 `DiagramEntityKind` + 可选 `role?: string`；`DiagramEntityMap` 含 `schemaVersion?: 1`。
- **`InspectorAppClient` 解耦签名**：

```ts
export interface InspectorAppClient {
  updateModelContext(params: Record<string, unknown>): Promise<unknown>;
  sendMessage(params: Record<string, unknown>): Promise<unknown>;
  request?(params: { method: string; params?: Record<string, unknown> }, schema?: unknown): Promise<unknown>;
  openLink?(params: { url: string }): Promise<unknown>;
}

export interface NodeInspectorOptions {
  app: InspectorAppClient;
  overlayMount: HTMLElement;      // #pele-inspector-bar
  stageEl: HTMLElement;
  getSvg: () => SVGSVGElement | null;
  getEntityMap: () => DiagramEntityMap | null;
  getCapabilities: () => HostCapabilitiesSummary;
  onStatus: (message: string) => void;
  onSelectionChange?: (selected: DiagramEntityNode[]) => void;
  enabled?: boolean;
  dragThresholdPx?: number;       // 默认 5
}

export interface NodeInspectorHandle {
  updateEntityMap(map: DiagramEntityMap | null): void;
  updateCapabilities(caps: HostCapabilitiesSummary): void;
  setEnabled(enabled: boolean): void;
  clearSelection(): void;
  getSelected(): DiagramEntityNode[];
  destroy(): void;
}
```

> **零锁冲突衔接**：P3 在 `card-app.ts` 和 `studio-app.ts` 中预留 `<div id="pele-inspector-bar" class="pele-inspector-slot" hidden></div>`、5px 拖拽死区、`Shift/Meta/Ctrl+Click` 多选与 `Escape` 清空事件契约及可选 `attachInspector(factory)` 挂点；P4 落地 `src/apps/node-inspector.ts` 后仅需单点接入，无需重写前端壳。

### 2.6 单文件 HTML 体积预算估算

| 产出文件 | 硬预算上限 | 主要组成与体积估算依据（实测基线推导） | 超限应对预案 |
| :--- | :--- | :--- | :--- |
| `dist/ui/card.html` | **`< 150 KiB`**（153,600 B） | 现状 `card-runtime.js` **12 KiB** + CSS/HTML ~10 KiB + `@modelcontextprotocol/ext-apps/app-with-deps`（minify 后预估 ~60–110 KiB，**不含 `pele`、不含 `zod`、不含 React**） | 实施时立即测量真实字节数；若 `app-with-deps` 超过 ~125 KiB，排查是否混入多余模块（改用 `esbuild --metafile` 审计 + `minify: true` + `treeShaking: true` + 精确引入 `@modelcontextprotocol/ext-apps` 最小子集，绝不弱化 `< 150 KiB` 门禁） |
| `dist/ui/studio.html` | **`< 1.8 MiB`**（1,887,436 B） | 现状 `ui.js`（含完整 `pele v1.13.0`）**727 KiB** + `app-with-deps` ~60–110 KiB + CSS/HTML/dialogs/gutter ~25 KiB ≈ **0.82–0.90 MiB**（余量充足） | 同样启用 `minify: true` 与 `metafile` 审查 |
| `dist/ui/file-viewer.html` | **`< 1.8 MiB`**（1,887,436 B） | 同 `studio.html` 去侧栏/模板 ≈ **0.80–0.88 MiB** | 可与 `studio.html` 共用 `bridge.ts` / `editor-gutter.ts` / `tokens.css` 源码模块 |

---

## §3 File-by-File Implementation Plan（逐文件实施计划）

### 3.1 阶段切分与互斥文件锁（`OWNED_FILES`）

| 子阶段 | 核心目标 | 负责角色 | 与 P2 / P4 的锁边界 |
| :--- | :--- | :--- | :--- |
| **Stage 2.0** | 运行 `stitch_ops.py` 生成 3 屏设计稿与 `DESIGN.md`（仅作参考资产） | `ui-ux-stitch-engineer` | 仅写 `docs/roadmap/ui-design/*`（零触碰 `src/`） |
| **Stage 2.1** | 编写 `src/apps/**` 全部前端模块/样式/模板与 `tests/apps-bridge.test.ts` | `ui-ux-stitch-engineer` | 与 P2（`src/mcp/*`, `src/preview/*`, `src/core/platform.ts`, `scripts/build.mjs`, `package.json`）**完全不相交** |
| **Stage 2.2** | 由 P2 负责人运行已就位的 `scripts/build.mjs`（`--require-ui`）构建 `dist/ui/*.html`，随后由 P3 搭建 D6 视觉验证器 `tests/visual/mcp-app-harness.html` + `scripts/visual-verify.mjs` 并产出 8 场景截图 | `backend-core-engineer`（构建触发）+ `ui-ux-stitch-engineer`（视觉验证与样式微调） | `scripts/build.mjs` 唯一归属 P2；P3 仅写 `src/apps/*`, `tests/visual/*`, `scripts/visual-verify.mjs`, `docs/roadmap/visual-qa/*` |
| **Stage 2.3** | 更新 `rules/AGENTS.md`（从 `<agent-embed>` + `sidecar://` 切换至 MCP Apps `ui://` 路由） | `ui-ux-stitch-engineer`（**唯一锁定所有者**） | `rules/AGENTS.md` 所有权正式锁定给 P3 Stage 2.3（P2 仅提供 §2.7 草案，P5 仅做终验一致性核对） |

### 3.2 逐文件创建/变更清单

| 操作 | 文件路径 | 预估行数 | 核心职责与依赖 |
| :---: | :--- | :---: | :--- |
| 新增 | `docs/roadmap/ui-design/DESIGN.md` | ~120 | Stitch 视觉 Token 对照表、排版层级、间距栅格与 5 族主题亮/暗配色基准 |
| 新增 | `docs/roadmap/ui-design/stitch-01-card.png` / `02-studio.png` / `03-file-viewer.png` | 二进制 | Stitch Canvas 导出参考基准截图（零外链引入代码） |
| 新增 | `src/apps/styles/tokens.css` | ~220 | 容器作用域 5 族主题桥接（复用 `palette.ts` + 宿主 `--color-*` 映射）、按钮/工具条/状态区/原生 `<dialog>`/`[data-pele-hover]`/`[data-pele-selected]`/`forced-colors` 样式；**零 `:root`、零 `100vh`、零 `<12px`** |
| 新增 | `src/apps/styles/card.css` | ~160 | 内联卡片布局、40px `sticky` 顶栏、`diagram`/`code`/`split` 切换、Inspector 槽位 |
| 新增 | `src/apps/styles/studio.css` | ~210 | 44px 顶栏、248px 折叠侧栏（窄屏 `height: calc(100% - 44px)` 抽屉）、分栏编辑器、行号槽、错误高亮、诊断栏 |
| 新增 | `src/apps/styles/file-viewer.css` | ~110 | 无侧栏全宽编辑器、可写/只读状态徽章、LF/行数元信息栏 |
| 新增 | `src/apps/templates/card.html` | ~85 | CSP 严格单文件 HTML 壳（含 `<meta name="color-scheme">`、`role="toolbar"`、`#pele-inspector-bar`、`<!-- __PELE_CSS__ -->` / `<!-- __PELE_JS__ -->`） |
| 新增 | `src/apps/templates/studio.html` | ~140 | Studio HTML 壳（侧栏 3 分组、8 模板、1x/2x/3x、刷新、`HASH_CONFLICT` 与脏切换原生 `<dialog>`） |
| 新增 | `src/apps/templates/file-viewer.html` | ~95 | `.mmd`/`.mermaid` 文件查看器 HTML 壳（含只读提示与导出/下载 `.mmd` 按钮） |
| 新增 | `src/apps/bridge.ts` | ~300 | `@modelcontextprotocol/ext-apps/app-with-deps` 封装、`RpcQueue(4)` + 去重、`DraftAutosaveController(300ms)`、`createPassthroughSchema`、`syncHostContext`、`readOpaqueFileResource`、`writeOpaqueFileResource`、`createInspectorClient`、`buildThemeSelectOptions`、`slugify` |
| 新增 | `src/apps/editor-gutter.ts` | ~75 | 纯 DOM 同步滚动行号槽、语法错误行高亮叠加与诊断点击跳转聚焦 |
| 新增 | `src/apps/dialogs.ts` | ~120 | 原生 `<dialog>` 封装：`openHashConflictDialog()`（本地/磁盘差异摘要 + 载入/复制/取消）与 `openConfirmDiscardDialog()` |
| 新增 | `src/apps/card-app.ts` | ~310 | 内联卡片主入口（`<10ms` `size-changed`、`oversized` blob 拉取、`10,000px` 自适应高度、5px 拖拽死区、缩放/全屏/复制/导出/5 族主题/P4 槽位） |
| 新增 | `src/apps/studio-app.ts` | ~390 | Studio 主入口（`{}` 空参默认视图、`pele_app_get_state` ETag 刷新、8 套更新后模板、实时 `mount()`、行号高亮、300ms 草稿自动保存与恢复、409 冲突弹窗、能力门控、P4 槽位） |
| 新增 | `src/apps/file-viewer-app.ts` | ~260 | `.mmd`/`.mermaid` 入口（`resources/read` text/blob、`resources.write` 门控保存、只读降级、300ms 草稿保存、导出 SVG/1x-3x PNG/下载 `.mmd`） |
| 新增 | `tests/apps-bridge.test.ts` | ~180 | D1 单元测试：并发队列 `<=4`、去重、300ms 防抖/flush/cancel、StandardSchema、base64 UTF-8 解码、宿主变量映射、错误码状态映射 |
| 新增 | `tests/visual/mcp-app-harness.html` | ~180 | D6 本地模拟 MCP Apps 宿主 iframe 测试页（完整实现 `postMessage` JSON-RPC 2.0 握手、`ontoolresult`、`onhostcontextchanged`、`resources/read`、`tools/call` 模拟及 `size-changed` 计时器） |
| 新增 | `scripts/visual-verify.mjs` | ~260 | D6 无头 Chromium 验证脚本：驱动 `~/.cache/ms-playwright/chromium-1255`（**优先用 Node 24 原生 WebSocket CDP 直连，零额外 npm 依赖；或可选 `playwright-core`**），采集计算样式、溢出、字号、对比度、首帧计时并保存 8 张 PNG 至 `docs/roadmap/visual-qa/` |
| 锁定修改 | `rules/AGENTS.md` | ~30 | 切换至 MCP Apps `ui://` 路由（单点锁定归属 P3 Stage 2.3，依据 P2 §2.7 草案） |
| 不触碰 | `src/core/card.ts`、`src/card/runtime.ts`、`sidecars/pele_studio/*`、`tests/core.test.ts` | 0 | **保留至 P5 正式退役**：继续支持 `upgrader.ts`/`upgrade-cards` 历史维护工具及 D3 零妥协既有回归 |

> **给 P2 `scripts/build.mjs` 的 `buildUiAppBundle()` 精确对接规范（Stage 2.2）**：
> - 读取 `src/apps/templates/<name>.html`；
> - 用 `esbuild` 打包 `src/apps/<name>-app.ts`（`platform: 'browser'`, `format: 'iife'`, `target: 'es2022'`, `minify: true`, `write: false`, `legalComments: 'inline'`）；
> - 打包 CSS 入口（将 `tokens.css` 与 `<name>.css` 拼接或经 `esbuild` CSS `bundle: true, minify: true, write: false` 处理）；
> - 分别替换 `<!-- __PELE_CSS__ -->` → `<style>${css}</style>` 与 `<!-- __PELE_JS__ -->` → `<script>${safeInlineJs}</script>`（转义 `</script` → `<\/script`）；
> - `card.html` 注入 `OWN_LICENSE_BANNER`（含 `SPDX-License-Identifier: MIT` 与 `springtian@gmail.com`）；`studio.html` 与 `file-viewer.html` 注入 `BUNDLE_LICENSE_BANNER`（额外保留 `kepano` 与 `Lucide Icons`）。

### 3.3 D6 视觉验收必测 8 大场景（`docs/roadmap/visual-qa/`）

| 编号 | 输出截图文件名 | 目标页面与模拟条件 | 核心断言 |
| :---: | :--- | :--- | :--- |
| 1 | `01-card-flexoki-light-tall.png` | `card.html`，`theme: flexoki-light`，竖版 12 节点流程图（高度 `>800px`），`maxHeight: 10000` | `size-changed` 高度 `>800px` 无裁切、`<10ms` 触发、字号 `>= 12px`、无水平溢出 |
| 2 | `02-card-flexoki-dark-split.png` | `card.html`，`theme: flexoki-dark`，`data-view-mode="split"` | 暗色背景/文字对比度 `>= 4.5:1`、代码面板与 SVG 并排无挤压、toolbar 不遮挡 |
| 3 | `03-card-theme-matrix.png` | `card.html`，同图连续切换 `gov-light` / `github-dark` / `print-mono` 拼接对比图 | `--pele-*` 变量随主题切换生效、`print-mono` 纯黑白高对比、零残留宿主 `:root` 污染 |
| 4 | `04-card-oversized-hydration.png` | `card.html`，`oversized: true` 首包（`svg: ""`）→ mock `pele_app_get_item` 回填完整 SVG | 首帧 `<10ms` 即发送 `size-changed`（依据 `width`/`height`）、回填后骨架消失且无高度跳闪 |
| 5 | `05-studio-aux-pane-error.png` | `studio.html`，`aux_pane` 窄幅 `520×800`，分栏模式，含第 4 行 `PeleError` 语法错误 | 窄屏抽屉无 `100vh`、行号槽同步、第 4 行错误高亮、底部诊断栏可读无遮挡 |
| 6 | `06-studio-global-nocaps.png` | `studio.html`，`global` `1440×900`，`hostCapabilities` 省略 `message`/`updateModelContext`，选中模拟节点 | 侧栏完整展示 3 分组、`附加到对话`/`提问` 按钮自动隐藏（零死按钮）、保留高亮与复制路径 |
| 7 | `07-studio-hash-conflict-dialog.png` | `studio.html`，模拟 `pele_app_save_block` 返回 `HASH_CONFLICT`（`status: 409`） | 原生 `<dialog>` 模态居中渲染、展示本地/磁盘差异摘要、`载入磁盘最新版本` 获焦、背景滚动锁定 |
| 8 | `08-file-viewer-readonly-vs-write.png` | `file-viewer.html`，左半态无 `resources.write`（只读徽章 + 保存 `aria-disabled="true"`），右半态可写态（`.mmd` base64 `resources/read` 解码成功） | 无侧栏、中文不乱码（UTF-8 base64 正确解码）、权限徽章清晰、导出与下载 `.mmd` 可达 |

### 3.4 关键风险与工程缓释

| 风险 | 触发原因 | 缓释策略 |
| :--- | :--- | :--- |
| **`card.html` 逼近或超出 `150 KiB`** | `@modelcontextprotocol/ext-apps/app-with-deps` 内置协议栈体积不确定 | 零 `zod`、零 `pele`、零 React；`esbuild` 开 `minify: true` + `treeShaking: true` + `--metafile` 审计实际占比；若仍偏大，精简仅引入 `App` 与样式助手而非完整 `app-with-deps` 冗余导出 |
| **`playwright` 未在 `package.json` 安装** | 基线探测 `playwright: none`，但本地已存 `chromium-1255` | `scripts/visual-verify.mjs` 直接用 Node 24 内置 `fetch` + 原生 `WebSocket` 对接 `chrome-headless-shell --remote-debugging-port=0` 的 DevTools Protocol（CDP），**零额外 npm 运行依赖、零外网下载** |
| **宿主未发送 `ui/resource-teardown`** | 关闭 tab 直接终止 iframe | `DraftAutosaveController` `300ms` 防抖落盘 `${PLUGIN_DATA}/drafts/`，并在 `visibilitychange`（`hidden`）时尽力 `flush()` 作为额外保险 |
| **`com.google.antigravity/resources/write` 载荷差异** | 公开 SKILL 未固化其确切参数结构 | 统一封装于 `writeOpaqueFileResource()` 单点函数，实机测试 `-32601`/Schema 报错时优雅降级为「复制源码 / 下载 `.mmd`」 |
| **Stitch 导出混入外链 CDN / Tailwind** | Stitch 默认输出带 Google Fonts 或 CDN script | Stage 2.0 导出后仅抽离布局结构与色值语义到 `DESIGN.md`，Stage 2.1 **100% 手写零外链纯 CSS**，并由 D4 棘轮强制阻断外网 URL |

---

## §4 D1–D6 Acceptance Criteria & Exact Verification Commands（验收标准与验证命令）

| 门禁 | 验收标准 | 精确验证命令 |
| :---: | :--- | :--- |
| **D1 — 专属单元测试** | `tests/apps-bridge.test.ts` 全通过：覆盖 `RpcQueue(4)` 并发上限实测不超过 4、同 key 去重、`DraftAutosaveController` 300ms 防抖/flush/cancel、`createPassthroughSchema`、base64 UTF-8 中文解码、`syncHostContext` 变量映射与错误码映射 | `node scripts/build-tests.mjs && node --test .test-dist/apps-bridge.test.cjs` |
| **D2 — 差分等价性** | 逐项核对 §1.2 全部 15 行能力：在 `card.html`/`studio.html`/`file-viewer.html` 中均验证视图切换、主题切换、缩放拖拽、复制、SVG/1x-3x PNG、8 模板、行号报错、保存与 `HASH_CONFLICT` 恢复等价无遗漏 | 结合 D1 + D6 `docs/roadmap/visual-qa/report.json` 场景矩阵逐项勾选 |
| **D3 — 零妥协既有回归** | 既有 `tests/core.test.ts`、`tests/cli.test.ts`、`tests/mcp-sidecar.test.ts` 全量通过；**严禁弱化、跳过或删除既有断言**（P2 若按 ADR 调整 `tools/list` 断言数须独立记账） | `npm test` |
| **D4 — 零残留旧模式棘轮** | 针对 `src/apps/` 与 `dist/ui/*.html` 严格确认：**0 处 `100vh`**、**0 处 `font-size: <12px`（`0–11px`）**、**0 处 `:root` 写入 `--pele-`**、**0 处 `localStorage`/`IndexedDB`/`document.cookie`**、**0 处外网 CDN `https://` URL**（允许注释/SPDX 中仓库 homepage 除外，检查 `src=`/`href=`/`url(`）、**0 处 `@google/genai`**、**0 处 `<agent-embed>`** | 见下方「D4 静态棘轮命令块」 |
| **D5 — 构建、体积、无障碍、SPDX 与文档门禁** | `npm run typecheck` 通过；`card.html < 153600` B、`studio.html < 1887436` B、`file-viewer.html < 1887436` B；三份 HTML 均含 `color-scheme` meta、`role="toolbar"`、`focusgroup="toolbar wrap"`、`role="status"`、`command="--copy"` 与对应 SPDX/上游版权头；`cli.cjs check --strict-mermaid` 0 error / 0 warning | 见下方「D5 验证命令块」 |
| **D6 — 无头 Chromium 视觉与计算样式门禁** | 8 张截图齐备于 `docs/roadmap/visual-qa/`；`report.json` 实测所有可见文本计算字号 **`>= 12px`**、无水平滚动溢出、长图无垂直裁切、文本对比度 `>= 4.5:1`（UI 控件 `>= 3:1`）、`sizeChangedElapsedMs < 10`；人工/QA Agent 逐张 `read_file` 审校对比 Stitch 基准 PNG | `node scripts/visual-verify.mjs --out docs/roadmap/visual-qa` |

### D4 静态棘轮命令块

```bash
node -e '
const fs = require("node:fs");
const path = require("node:path");
const files = [];
function walk(d) {
  if (!fs.existsSync(d)) return;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(ts|css|html)$/.test(e.name)) files.push(p);
  }
}
walk("src/apps");
walk("dist/ui");
const checks = [
  ["100vh", /100vh/],
  ["font-size <12px", /font-size:\s*(?:[0-9]|10|11)(?:\.\d+)?px/],
  [":root --pele-* override", /:root\s*\{[^}]*--pele-/s],
  ["browser storage", /\b(localStorage|indexedDB|document\.cookie)\b/],
  ["external resource URL", /(?:src|href)\s*=\s*["'\'']https?:\/\/|url\(\s*["'\'']?https?:\/\//i],
  ["@google/genai leak", /@google\/genai/],
  ["legacy agent-embed", /<agent-embed\b/i],
];
let bad = 0;
for (const f of files) {
  const txt = fs.readFileSync(f, "utf8");
  for (const [name, re] of checks) {
    if (re.test(txt)) { console.error(`FAIL [${name}] in ${f}`); bad++; }
  }
}
if (bad > 0) process.exit(1);
console.log(`D4 ratchet passed across ${files.length} files.`);
'
```

### D5 验证命令块

```bash
npm run typecheck
npm test
node -e '
const fs = require("node:fs");
const checks = [
  ["dist/ui/card.html", 150 * 1024, ["SPDX-License-Identifier: MIT", "springtian@gmail.com"]],
  ["dist/ui/studio.html", 1.8 * 1024 * 1024, ["SPDX-License-Identifier: MIT", "springtian <springtian@gmail.com>", "kepano", "Lucide Icons"]],
  ["dist/ui/file-viewer.html", 1.8 * 1024 * 1024, ["SPDX-License-Identifier: MIT", "springtian <springtian@gmail.com>", "kepano", "Lucide Icons"]],
];
for (const [file, limit, markers] of checks) {
  const buf = fs.readFileSync(file);
  const txt = buf.toString("utf8");
  if (buf.length >= limit) throw new Error(`${file} exceeds budget: ${buf.length} >= ${limit}`);
  for (const m of markers) if (!txt.includes(m)) throw new Error(`${file} missing marker: ${m}`);
  for (const a11y of ["color-scheme", "role=\"toolbar\"", "focusgroup=\"toolbar wrap\"", "role=\"status\"", "command=\"--copy\""]) {
    if (!txt.includes(a11y)) throw new Error(`${file} missing a11y marker: ${a11y}`);
  }
  console.log(`OK ${file}: ${buf.length} B (${(buf.length / 1024).toFixed(1)} KiB) / limit ${(limit / 1024).toFixed(0)} KiB`);
}
'
node dist/cli.cjs check . --strict-mermaid
agy plugin validate .
```

---

## §5 Actual Verification Results & LOC Delta（实际验证结果与代码行数变化）

> **状态**：`BACKFILL #1 DONE` — 2026-12-19 完成 Stitch Canvas 设计、三表面单文件前端构建、`rules/AGENTS.md` 切换与独立 QA 审计（`PASS`）；以下为 `SEC-01`/`SEC-02` 加固后的真实命令输出。实际文件结构收敛为 `src/apps/{bridge,card-app,studio-app,file-viewer-app}.ts`、`src/apps/styles/*.css` 与 `src/apps/templates/*.html`。

| 指标 / 门禁 | 实测结果 | 证据摘录 / 报告路径 |
| :--- | :--- | :--- |
| **总体 QA 审计结论** | **PASS**（`0` 阻塞性失败；`SEC-01` / `SEC-02` 已修复并复验） | `independent-qa-critic` Wave 2 审计 |
| Stage 2.0 Stitch Canvas 设计与导出 | **完成**：live project `1205415814815624912`（`https://stitch.google.com/projects/1205415814815624912`），3 屏（`2560x2048` PNG + HTML + `DESIGN.md`）；Stage 2.1 合入 8 项像素衍生精细调整 | `docs/roadmap/ui-design/`（含 `stitch_manifest.json`；导出 quirk 见 [P-012](../RECURRING_ERROR_REFLECTIONS.md)） |
| `dist/ui/card.html` 实测字节数（[ADR-009](../EXECUTION_DECISION_LOG.md): `< 350 KiB raw / < 100 KiB gzip`） | **`307300 B raw, 82570 B gzip`**（CLI `gzip -c`: `82184 B`） | `node scripts/build.mjs --require-ui`（已用 replacer fn 消除 [P-010](../RECURRING_ERROR_REFLECTIONS.md)） |
| `dist/ui/studio.html` 实测字节数（`< 1.8 MiB`） | **`1062284 B raw, 365015 B gzip`**（CLI `gzip -c`: `362647 B`） | `node scripts/build.mjs --require-ui` |
| `dist/ui/file-viewer.html` 实测字节数（`< 1.8 MiB`） | **`1046016 B raw, 360213 B gzip`**（CLI `gzip -c`: `358011 B`） | `node scripts/build.mjs --require-ui` |
| D1 `tests/apps-bridge.test.ts` + `tests/mcp-apps.test.ts` | **PASS**（`apps-bridge`: `9` tests；`mcp-apps`: `9` tests，含 `SEC-01`/`SEC-02` 回归子断言 `1b` & `1c`） | 纳入 `npm test` `33/33 pass` |
| D3 全量测试回归（`npm test`） | **`tests 33, pass 33, fail 0, cancelled 0, skipped 0, duration_ms 4921.082073`**（含 15 项既有套件） | `SEC-01`/`SEC-02` 修复后实跑 |
| 暂存校验（`node scripts/validate-staging.mjs`） | **exit `0`**，`findings: []`，`components.hooks: 0`，`components.sidecars: 1`（按 [ADR-006](../EXECUTION_DECISION_LOG.md) 保留至 P5） | `node scripts/validate-staging.mjs` |
| D5 `npm run typecheck` / `--strict-mermaid` | `typecheck`: **exit `0`**；`node dist/cli.cjs check . --strict-mermaid`: **`Checked 22 diagram(s) across 26 file(s): 0 error(s), 0 warning(s).`** | `SEC-01`/`SEC-02` 修复后实跑 |
| D6 无头 Chromium 8 场景视觉门禁 | **Scheduled for Phase 5**（`NOTE-05`） | 待 `Phase 5` 执行并归档截图至 `docs/roadmap/visual-qa/` |
| 新增 UI 文件行数（`wc -l`） | `src/apps/*.ts`：`2893` 行（`bridge.ts` 826 / `card-app.ts` 532 / `file-viewer-app.ts` 495 / `studio-app.ts` 1040）；`styles/*.css`：`2034` 行；`templates/*.html`：`420` 行；`tests/apps-bridge.test.ts`：`268` 行 | Wave 2 源码树统计 |
| Wave 2 工作树 `git diff --stat` | 已跟踪 19 文件：`10182 insertions(+), 4840 deletions(-)`（含 `dist/` 重建；9 个非 `dist/`/非路线图文件 `1897 insertions(+), 326 deletions(-)`） | 含 P2 与 P3 联合变更 |

### 非阻塞观察项与审计后加固说明

- **已修复并复验的安全加固**：
  - **`SEC-01`**：`resolveWorkspaceRoots()`（`src/mcp/worker.ts`）在 `sessionContext.workspaceRoots` 非空时，将调用方 `args.workspaceRoots` 严格夹紧于会话根目录内。
  - **`SEC-02`**：`handleOpenStudio()`（`src/mcp/worker.ts`）在 `workspaceRoots.length > 0` 时，于 `existsSync`/`readFileSync` 前强制校验 `isPathInsideAllowedRoots()`。
- **非阻塞后续备忘（Non-Blocking Notes）**：
  - `NOTE-01`：`.pele-card-status` 为未使用 CSS 规则。
  - `NOTE-02`：回退预览按钮 `disabled` 与 `aria-disabled` 语义待统一。
  - `NOTE-03`：`draftKey`/`saveDraft` 存在轻微冗余路径。
  - `NOTE-04`：上游 `pele` / `ext-apps` 打包产物内含 `<script>` 字面量（构建期已执行 `</script` → `<\/script` 转义）。
  - `NOTE-05`：D6 无头 Chromium 截图与计算样式验证安排在 Phase 5。

---

## §6 Git Commit Checkpoint（原子提交检查点）

> **状态**：`DONE` — 已完成本地原子提交（`main` ahead of `origin/main` 2，待最终发布阶段推送）并完成 Backfill #2 SHA 回填。

- **Branch**：`main`（`main...origin/main [ahead 2]`，待最终发布阶段推送）
- **Commit SHA（short）**：`8a4ff63`
- **Full Commit SHA**：`8a4ff632f026242b6c047c862df96ca45d06b780`
- **Commit Subject**：`feat(wave2): upgrade to SEP-1865 MCP Apps (inline, studio, file-viewer) with Stitch UI design`
- **Diff Stat**：`55 files changed, 22312 insertions(+), 4878 deletions(-)`（含 P2 + P3 联合提交）
- **Master Tracker Synced (`00_MASTER_IMPLEMENTATION_PLAN.md` §5)**：`[x] DONE`（SHA `8a4ff63`）
- **Backfill #2 Completed**：`[x]` 真实 Commit SHA 与变更统计已回填
