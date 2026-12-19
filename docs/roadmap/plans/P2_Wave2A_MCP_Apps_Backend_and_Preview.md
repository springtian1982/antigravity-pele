# P2 / Wave 2A Dossier：MCP Apps 后端、`ui://` 协议与预览服务器抽离

> **文档角色**：Mission II 阶段 `P2 / Wave 2A`（目标版本 `v0.5.0`）的唯一执行规范与验收档案。  
> **上游依据**：[总实施计划](../00_MASTER_IMPLEMENTATION_PLAN.md) · [ADR 决策账本](../EXECUTION_DECISION_LOG.md)（ADR-001 / ADR-002 / ADR-004 / ADR-005） · [高频陷阱反思录](../RECURRING_ERROR_REFLECTIONS.md)（P-002 / P-003 / P-004 / P-006） · [下一代架构升级设计蓝图](../architecture-v2-upgrade-design.md)  
> **规划协同**：已与 Planner C（`P3 / Wave 2B` UI/UX 与 Stitch 前端）完成 `src/mcp/schemas.ts` 跨计划契约冻结（2026-12-19）。  
> **前置依赖（硬门槛）**：**P1 / Wave 1（`v0.2.0`）必须先行完成并验收通过**（含规范身份 `pele-diagrams` / `Pele Diagrams`、`mcp_config.json` 短键 `"pele"` 与 `"${PLUGIN_ROOT}/dist/mcp.cjs"`、`${PLUGIN_DATA}` 持久化与旧版 `sidecar_data` 只读迁移、`src/core/palette.ts` 5 族 11 态主题），方可启动 P2 编码。  
> **当前状态**：`[x] DONE` — Stage 2.0–2.2 实现、Stitch 联调、独立 QA 审计（`PASS`，含 `SEC-01`/`SEC-02` 加固复验）、Backfill #1、原子提交 `8a4ff63` 与 Backfill #2 均已完成（本地 `ahead 2`，待最终发布时推送）。

---

## §1 现状取证盘点与差异矩阵（Forensic Inventory & Divergence Matrix）

以下盘点基于 **2026-12-19 仓库实际磁盘源码（`v0.1.0` 基线）** 逐文件核验；未在磁盘存在的模块（如 `src/mcp/schemas.ts`、`src/preview/server.ts`、`src/apps/*`）明确标注为“待新增”。

### 1.1 源码与测试资产现状表

| 文件路径 | 现行 LOC / 体积 | 关键现状行为（已读源码核验） | 相对 SEP-1865 / P2 目标的差异与处置 |
| :--- | :--- | :--- | :--- |
| `src/mcp/index.ts` | 212 行 | JSON-RPC 2.0 stdio 热重载壳；仅处理 `initialize` / `ping` / `tools/list` / `tools/call`；`fs.watchFile`（`interval: 1500, persistent: false`）推送 `tools/list_changed`；L48 回退硬编码 `antigravity-pele`；L119 硬编码 `serverInfo: { name: 'antigravity-pele', version: '0.1.0' }`；未知方法返回 `-32601` | 新增 `resources/list` 与 `resources/read` 路由、`io.modelcontextprotocol/ui` 会话能力检测、`resources: { listChanged: true }`；回退路径优先 `pele-diagrams`（兼容回退 `antigravity-pele`）；`serverInfo` 升为 `pele-diagrams` / `0.5.0`；`fs.watchFile` 同步触发 `resources/list_changed` |
| `src/mcp/worker.ts` | 356 行 | 导出 `TOOLS`（4 个工具）、`extractConversationId`、`textResult`、`handleToolCall`；L23 硬编码 `sidecar://antigravity-pele/pele_studio/`；L48/L87 `theme` 仅 7 值；L196–243 `pele_render_card` 写 `brain/<convId>/pele-*.html` 并返回 `<agent-embed>`；L297–353 `pele_open_in_studio` 仅支持读取 `.md` 的 `blocks[0]` | 重构为 **10 个规范工具** + `pele_open_in_studio` 运行时分发别名；扩展 5 族 11 态 `theme`；移除 `pele_render_card` 默认落盘 `brain/*.html` 与 `<agent-embed>`，改返 `structuredContent` + `> 800 KiB` `blobs/` 分块；新增 `pele_file_viewer` 与 5 个 `pele_app_*` RPC；`pele_open_studio` 支持 `blockIndex` 与 `{}` 空参数启动；接入 `ui://` 资源读取与 `PELE_UI_DEV_DIR` |
| `src/mcp/schemas.ts` | 不存在 | — | **新增（Stage 2.0 冻结）**：统一导出工具定义、`_meta`、`ui://` 资源元数据、P2↔P3 共享 TS 接口与 JSON Schema |
| `src/sidecar/server.ts` | 709 行 | 双模式：L457–607 `startStandalonePreviewServer()`（`127.0.0.1` 随机端口、`token` 鉴权、`fs.watch` 120ms 防抖、`GET /api/state` ETag、`POST /api/save` 4 道防线）；L609–709 `runAntigravitySidecar()` 动态 `import('sidecar_sdk')` 与 `isSidecarHost` 启动器 | **抽离**纯本地预览能力至 `src/preview/server.ts` 与共享工作区操作 `src/preview/studio-ops.ts`；**彻底剔除** `sidecar_sdk`、`runAntigravitySidecar()` 与 `isSidecarHost`；修复 3 项既有隐患（见 §1.2） |
| `src/sidecar/ui-client.ts` | 487 行 | Sidecar 浏览器客户端（内联 `pele` 全引擎，打包至 `sidecars/pele_studio/dist/ui.js`，`727K`） | P2 期间保留原样以支撑过渡期 `agy-pele preview --watch` 差分验证；P5（经 P3 D6 验收后）按 §2.8 清单正式退役 |
| `sidecars/pele_studio/*` | `sidecar.json` 18 行 + `index.html` 114 行 + `styles.css` 10.8 KB + `dist/{server.mjs 1.1M, ui.js 727K}` | Antigravity v0.1 Sidecar 清单（`SIDECAR_UI_ENTRYPOINT_AUX_PANE`、`restart_policy: always`）与静态资产 | P2 阶段**不立即物理删除**（遵循总计划需求 `P1-6` 阶段分工：P2 抽离，P5 完成 D6 验收后正式移除并启用零 `sidecar_sdk` 棘轮）；§2.8 给出完整退役检查表 |
| `src/core/card.ts` | 438 行 | `buildCardHtml()`、`normalizeCardHeight()`；`maxHeight` 夹紧 `[200, 4000]`（独立页默认 `2400`，内联默认 `1400`）；零 `100vh`、零 `<12px` | **保持向后兼容不变**（供 `upgrade-cards` 与 CLI `render -f html` 复用）；仅 MCP Apps `pele_render_card` 的 `structuredContent.maxHeight` 默认改为 **`10000`**（夹紧 `[200, 10000]`） |
| `src/core/markdown.ts` | 259 行 | `extractMermaidBlocks`、`HashConflictError`（`code = 'HASH_CONFLICT'`）、`hashCode`（16 位 SHA-256）、`writeFileAtomic`、`replaceMermaidBlockInFile` | 直接复用；`pele_app_save_block` 捕获 `HashConflictError` 后二次读取磁盘精确 `diskHash` 与 `diskCode`，避免修改既有构造签名破坏兼容性 |
| `src/core/platform.ts` | 135 行（P1 扩展中） | `toFileUri` / `fromFileUri` / `isValidConversationId` / `resolveAppDataDir` / `resolveBrainDir` / `resolveSidecarDataDir` / `isPathInsideAllowedRoots`（`realpathOrNearestParent`） / `slugify` | P2 直接复用 P1 提供的 `${PLUGIN_DATA}` 解析原语（`resolvePluginDataDir()`，若 P1 命名微调须在执行前核对），用于 `preferences.json`、`studio-index.json`、`drafts/`、`blobs/` |
| `src/core/studio-store.ts` | 76 行（P1 扩展中） | `getConversationStorePath`、`getGlobalFocusPath`（现指向 `sidecar_data/.../focus.json`）、`readStudioStore`、`upsertStudioItem`（现上限 `50` 项） | P2 直接复用 P1 迁移后的 `${PLUGIN_DATA}/studio-index.json`（上限已与蓝图 §2.3 对齐为 `100` 项）、`PelePreferences`、`DRAFT_KEY_HEX_RE`/`BLOB_ID_RE`/`DEFAULT_BLOB_LIMITS` 及全部读写清理 helper |
| `src/cli/index.ts` | 378 行 | L10 `import { startStandalonePreviewServer } from '../sidecar/server.js'` | 将 L10 改为 `'../preview/server.js'`；保留全部既有 `preview` 参数与输出文案 |
| `scripts/build.mjs` | 123 行 | 构建 5 组产物：`dist/card-runtime.js`、`dist/cli.cjs`、`dist/mcp.cjs`、`dist/mcp-worker.cjs`、`sidecars/pele_studio/dist/{server.mjs,ui.js}` | P2 持有 `scripts/build.mjs` 所有权：新增 `buildUiAppBundle()`（当 `src/apps/{card-app,studio-app,file-viewer-app}.ts` 存在时打包单文件 `dist/ui/*.html`，并支持 `--require-ui` 在 Stage 2.2 / P3 / D5 强校验）；P2 期间保留 Sidecar 构建项至 P5 退役 |
| `scripts/build-tests.mjs` | 40 行 | 自动扫描 `tests/*.test.ts` 编译至 `.test-dist/*.test.cjs` | 无需改动；新增 `tests/mcp-apps.test.ts` 自动纳入 `npm test` |
| `scripts/install.mjs` | 178 行 | L9 `pluginName = 'antigravity-pele'`（P1 改名），L25 `COPY_DIRS` 含 `'sidecars'` | P2 不擅改 P1 文件范围；P5 退役 Sidecar 时再从 `COPY_DIRS` 移除 `'sidecars'` |
| `rules/AGENTS.md` | 25 行 | 强制输出 `<agent-embed>`、`sidecar://antigravity-pele/pele_studio/` 与 `pele_open_in_studio` | 按总计划 §2 `P4-3` 分工：P2 在 §2.7 给出精确替代草案，由 **P3 `ui-ux-stitch-engineer`** 在前端壳落地时正式更新 `rules/AGENTS.md`（避免并发写冲突） |
| `tests/mcp-sidecar.test.ts` | 263 行 | L9 引用 `../src/sidecar/server.js`；L45 断言 `serverInfo.name === 'antigravity-pele'`；L49–54 断言旧 4 工具列表；L56–150 断言 `<agent-embed>` 与 `brain/*.html`；L157–263 测试预览服务器 `401`/`403`/`200`/`409` | L9 改引 `../src/preview/server.js`；L45–150 的契约升级（`pele-diagrams`、10 工具、无 `<agent-embed>`）**须先在 `EXECUTION_DECISION_LOG.md` 追加 ADR 留痕**后再更新断言；L157–263 鉴权/遏制/保存/冲突逻辑**零妥协完整保留**并加测 `diskHash`/`diskCode` 与 `413` |
| `tests/core.test.ts` | 241 行 | L224–229 强制校验 `dist/cli.cjs`、`dist/mcp-worker.cjs`、`sidecars/pele_studio/dist/{server.mjs,ui.js}` 的 SPDX/版权头与 `cli.cjs` 首行 shebang；L167–168/L211–212 禁 `100vh` 与 `<12px` | P2 **不修改** `tests/core.test.ts`（D3 零妥协回归）；P5 正式删除 `sidecars/pele_studio/` 时再经 ADR 演进 L227–228 并改为校验 `dist/ui/*.html` |

### 1.2 既有 HTTP / MCP 边界行为保留与隐患修复矩阵

| 既有边界行为（源码位置） | P2 处置 | 说明与验证点 |
| :--- | :--- | :--- |
| `mcp/index.ts` L106–108 忽略 `notifications/initialized` / `notifications/cancelled` | **原样保留** | 通知帧（`id === null`）绝不回写响应 |
| `mcp/index.ts` L126–129 `ping` 返回 `{}` | **原样保留** | MCP 存活探测兼容 |
| `mcp/index.ts` L74–90 `fs.watchFile` 热重载（`1500ms`，`persistent: false`） | **保留并增强** | `mcp-worker.cjs` 变更时同时清除 `require.cache` 并推送 `notifications/tools/list_changed` 与 `notifications/resources/list_changed` |
| `mcp/index.ts` L187–193 未知方法返 `-32601` | **原样保留** | JSON-RPC 2.0 标准错误码 |
| `mcp/index.ts` `stdout` 纯净性 | **强制加固** | 任何调试/降级告警（如 `PELE_UI_DEV_DIR` 回退）仅允许写入 `process.stderr` |
| `mcp/worker.ts` L140–157 `extractConversationId` 四级回退链 | **原样保留** | `_meta['antigravity.google/conversation_id']` → `arguments.conversationId` → `arguments.conversation_id` → `env.ANTIGRAVITY_CONVERSATION_ID` |
| `mcp/worker.ts` L186/L248/L289 空输入参数报错 | **原样保留** | `isError: true` + 结构化错误信封 |
| `mcp/worker.ts` L297–353 `pele_open_in_studio` 旧别名与 `.mmd`/`.md`/草稿聚焦 | **保留并增强** | `handleToolCall` 路由别名 `pele_open_in_studio` → `pele_open_studio`；新增 `blockIndex` 精准聚焦与 `{}` 空参数默认视图 |
| `sidecar/server.ts` L91–130 `walkDiagramFiles(maxFiles=200, maxDepth=5)` | **原样迁移** | 移入 `src/preview/studio-ops.ts`；跳过 `SKIP_DIRS` 与非 `.agents` 隐藏目录，字典序确定性输出 |
| `sidecar/server.ts` L208–317 `buildStateSnapshot()` ETag 短路 | **原样迁移并扩展** | 保留 `sha1` 16 位 ETag 与 `unchanged: true, items: []`；新增 `drafts` 与 `preferences` 聚合 |
| `sidecar/server.ts` L374/L391 `expectedHash` 为空时跳过冲突校验 | **安全性加固（修复隐患 #1）** | `pele_app_save_block` 强制 `expectedHash` 非空（缺失返 `INVALID_INPUT` / `400`）；`preview/server.ts` 保留对 `markdown-block` 严格哈希锁，并对 `mmd-file`/`card-artifact` 在传入 `expectedHash` 为空时默认拒绝（防误覆盖） |
| `sidecar/server.ts` L423 `409 HASH_CONFLICT` 缺少 `diskHash` 与 `diskCode` | **契约加固（修复隐患 #2）** | 捕获 `HashConflictError` 后重新读取磁盘最新哈希与代码，同时返回 `diskHash` 与 `diskCode`，支持前端冲突对比合并 |
| `sidecar/server.ts` L551–552 `provided !== token` 非恒定时间比较 | **安全性加固（修复隐患 #3）** | 改用 `crypto.timingSafeEqual`；同时接受新请求头 `x-pele-preview-token` 与兼容旧头 `x-sidecar-token`（及 `?token=` 查询参数） |
| `sidecar/server.ts` L558–562 `POST /api/save` 无请求体上限 | **安全性加固（修复隐患 #4）** | 增加 `MAX_PREVIEW_BODY_BYTES = 10 * 1024 * 1024`（10 MiB）流式字节计数，超限返回 HTTP `413` 并中断累积 |
| `sidecar/server.ts` L466–485 `fs.watch`（120ms 防抖，非致命异常忽略） | **原样迁移** | 仅监听 `127.0.0.1`，Win/macOS 启用 `recursive: true`，Linux 非递归优雅降级 |
| `sidecar/server.ts` L487–504 `preload.js` 注入 `window.sidecar` | **过渡期保留** | `src/preview/server.ts` 保留 `window.sidecar` 垫片及 `GET /styles.css`、`/ui.js` 以无缝驱动现有预览前端至 P5 切换 |
| `sidecar/server.ts` L609–709 `runAntigravitySidecar()` + `sidecar_sdk` | **彻底移除** | 不再导入 `sidecar_sdk`，不再响应 `ANTIGRAVITY_SIDECAR_WEB_PORT` 自动启动常驻守护进程 |

---

## §2 目标契约与规范 Schema（Target Contracts & Canonical Schemas）

> **跨计划锁定声明**：本节与 Planner C（`P3_Wave2B_MCP_Apps_UIUX_Stitch_Frontend.md`）已通过 Peer `send_message` 对齐并逐字段冻结，作为 `src/mcp/schemas.ts` 的唯一权威蓝本。

### 2.1 能力协商与 `ui://` 调用时序

```mermaid
sequenceDiagram
  autonumber
  participant Host as "MCP 宿主 (Antigravity App / VS Code / agy CLI)"
  participant Shell as "dist/mcp.cjs (热重载路由)"
  participant Worker as "dist/mcp-worker.cjs"
  participant DevFS as "PELE_UI_DEV_DIR 或 dist/ui/"
  participant AppUI as "ui:// iframe (@modelcontextprotocol/ext-apps)"

  Host->>Shell: initialize(protocolVersion, capabilities.extensions)
  Shell->>Worker: 探测 capabilities.extensions["io.modelcontextprotocol/ui"]
  Worker-->>Shell: 记录会话级 hostSupportsUi (true / false)
  Shell-->>Host: result: capabilities tools(listChanged) + resources(listChanged), serverInfo(pele-diagrams 0.5.0)

  alt GUI 宿主 (hostSupportsUi = true)
    Host->>Worker: tools/call pele_render_card(code, title, theme)
    alt 完整 CallToolResult UTF-8 <= 800 KiB
      Worker-->>Host: content(简洁文本提示) + structuredContent(oversized=false, svg, code, width, height)
    else 完整 CallToolResult UTF-8 > 800 KiB
      Worker->>DevFS: 原子写入 PLUGIN_DATA/blobs/itemId.json
      Worker-->>Host: content(超限提示) + structuredContent(oversized=true, itemId, width, height, svg="", code="", payloadBytes)
    end
    Host->>Shell: resources/read(uri="ui://pele/card.html")
    Shell->>Worker: readUiResource(uri)
    Worker->>DevFS: 读取单文件 HTML (realpath 遏制 + <= 10 MiB)
    DevFS-->>Worker: HTML 文本
    Worker-->>Host: mimeType text/html (profile=mcp-app), _meta.ui.prefersBorder=false, scrollable=false
    Host->>AppUI: 挂载 iframe 并推送 ontoolinput / ontoolresult / hostContext
    AppUI-->>Host: <10ms 上报 size-changed (上限 10000px)
    opt oversized = true
      AppUI->>Worker: tools/call pele_app_get_item(itemId)
      Worker-->>AppUI: item 含完整 svg + code + metadata
    end
  else 非 UI 宿主 (agy CLI / hostSupportsUi = false)
    Host->>Worker: tools/call pele_render_card(code, title)
    Worker-->>Host: content(类型摘要 + 源码预览或 Wave 3 ASCII 字符画)
  end
```

*(遵守 P-002：上述 `sequenceDiagram` 消息文本不含裸分号 `;`。)*

### 2.2 `initialize` 协商与 `resources/*` 协议（`src/mcp/index.ts` & `worker.ts`）

- **能力探测规则**：
  ```ts
  export interface SessionContext {
    hostSupportsUi: boolean;
    protocolVersion: string;
    workspaceRoots: string[];
  }

  export function detectHostSupportsUi(params: Record<string, unknown> | undefined): boolean {
    const caps = params?.capabilities as Record<string, unknown> | undefined;
    const exts = caps?.extensions as Record<string, unknown> | undefined;
    return Boolean(exts && Object.prototype.hasOwnProperty.call(exts, 'io.modelcontextprotocol/ui'));
  }
  ```
- **`initialize` 响应**：
  ```json
  {
    "protocolVersion": "<echo requestedVersion or '2024-11-05'>",
    "capabilities": {
      "tools": { "listChanged": true },
      "resources": { "listChanged": true }
    },
    "serverInfo": {
      "name": "pele-diagrams",
      "version": "0.5.0"
    }
  }
  ```
  - **版本演进口径**：`0.2.0`（P1）→ **`0.5.0`（P2 `serverInfo.version`）** → `1.0.0`（P5 全清单/CLI/MCP 统一）。
  - *(说明：遵循 `mcp-app-development/SKILL.md` L288 最小兼容集，仅声明标准 `tools` 与 `resources` 能力，避免严格 JSON-RPC 宿主因未知 ServerCapability 键报错。)*
- **`resources/list` 响应**（全部省略 `_meta.ui.csp`，严格沿用宿主默认 `default-src 'none'`）：

  | 资源 URI | `name` | `mimeType` | 体积上限 | `_meta` 完整载荷 |
  | :--- | :--- | :--- | :--- | :--- |
  | `ui://pele/card.html` | `Pele Inline Card` | `text/html;profile=mcp-app` | `< 150 KiB`（无 `pele` 引擎） | `{ "ui": { "prefersBorder": false }, "com.google.antigravity/ui": { "scrollable": false } }` |
  | `ui://pele/studio.html` | `Pele Studio` | `text/html;profile=mcp-app` | `< 1.8 MiB`（内联 `pele`） | `{ "ui": { "prefersBorder": false } }` |
  | `ui://pele/file-viewer.html` | `Pele Diagram Editor` | `text/html;profile=mcp-app` | `< 1.8 MiB`（内联 `pele`） | `{ "ui": { "prefersBorder": false } }` |

- **`resources/read` 规则与 `PELE_UI_DEV_DIR` 热重载约定**：
  - 合法 URI 精确映射（拒绝任何查询参数/路径遍历，未知 URI 返回 JSON-RPC 错误 `{ code: -32002, message: "Resource not found: <uri>" }`）：
    - `ui://pele/card.html` → `card.html`
    - `ui://pele/studio.html` → `studio.html`
    - `ui://pele/file-viewer.html` → `file-viewer.html`
  - 读取顺序：
    1. 若 `process.env.PELE_UI_DEV_DIR?.trim()` 非空：定位 `path.join(devDir, fileName)`，通过 `isPathInsideAllowedRoots(candidate, [devDir])` 防止符号链接逃逸，**每次 `resources/read` 无缓存直读磁盘**；若目标文件不存在，向 `stderr` 打印单行降级警告并回退至步骤 2。
    2. 内置产物：`path.join(workerDir, 'ui', fileName)`（即 `dist/ui/<name>.html`）。
  - 大小与非空检查：UTF-8 文本必须非空且 `<= 10 * 1024 * 1024`（10 MiB，宿主硬上限），否则返回 `-32603`。
  - 响应体：`{ contents: [{ uri, mimeType: 'text/html;profile=mcp-app', text: html, _meta: resource._meta }] }`。
  - 当 `dist/ui/*.html` 尚未构建（仅 P2 独立单测时），返回清晰错误 `-32002` / `-32603` 提示运行 Stage 2.2 构建。

### 2.3 工具矩阵与 ADR-001 名称长度核验（10 个规范工具 + 1 个分发别名）

> **ADR-001 工具名前缀硬核验**：规范插件名 `pele-diagrams`（13）+ 服务短键 `pele`（4）→ 前缀 `mcp_pele-diagrams_pele_` = **23 字符**。Antigravity 工具全名上限 64 字符 → **单工具名上限 `64 - 23 = 41` 字符**。

| # | 工具名 | 字符数 | 全名长度 (`23+N`) | `<=41` | `visibility` | `_meta` 关键声明 | 备注 |
| :--- | :--- | ---: | ---: | :---: | :--- | :--- | :--- |
| 1 | `pele_render_card` | 16 | 39 | PASS | `["model","app"]` | `ui: { resourceUri: "ui://pele/card.html", visibility: ["model","app"] }` | **纯内联，严禁挂 `aux_pane`/`global`** |
| 2 | `pele_open_studio` | 16 | 39 | PASS | `["model","app"]` | `ui: { resourceUri: "ui://pele/studio.html", visibility: ["model","app"] }`, `"com.google.antigravity/ui": { entrypoints: [{ type: "aux_pane", title: "Pele Studio", hideFloatingComposer: true }, { type: "global", title: "Pele Studio" }] }` | 全部参数可选，支持 `{}` 手动启动 |
| 3 | `pele_file_viewer` | 16 | 39 | PASS | 宿主隐藏 | `ui: { resourceUri: "ui://pele/file-viewer.html" }`, `"com.google.antigravity/ui": { entrypoints: [{ type: "file", title: "Pele Diagram Editor", extensions: [".mmd", ".mermaid"] }] }` | 接收 `antigravity-file://<uuid>/...` |
| 4 | `pele_render_artifact_svg` | **24** | **47** | PASS | `["model","app"]` | 无 UI | 最长工具名，距 64 上限留有 **17 字符**余量 |
| 5 | `pele_check_markdown` | 19 | 42 | PASS | `["model","app"]` | 无 UI | 保留现有契约与 `strictMermaid` |
| 6 | `pele_app_get_state` | 18 | 41 | PASS | `["app"]` | `ui: { visibility: ["app"] }` | `[App-Internal RPC — do not call directly from model]` |
| 7 | `pele_app_get_item` | 17 | 40 | PASS | `["app"]` | `ui: { visibility: ["app"] }` | 同上（P-003 强制前缀） |
| 8 | `pele_app_save_block` | 19 | 42 | PASS | `["app"]` | `ui: { visibility: ["app"] }` | 同上（服务端四道防线） |
| 9 | `pele_app_save_draft` | 19 | 42 | PASS | `["app"]` | `ui: { visibility: ["app"] }` | 同上（`300ms` 防抖落盘） |
| 10 | `pele_app_set_pref` | 17 | 40 | PASS | `["app"]` | `ui: { visibility: ["app"] }` | 同上（持久化偏好） |
| *别名* | `pele_open_in_studio` | 19 | 42 | PASS | — | **不注册重复 `entrypoints`，不列入 `tools/list`** | 仅在 `handleToolCall` 分发映射至 `pele_open_studio`，杜绝 `+` 菜单出现双份“Pele Studio” |

### 2.4 `src/mcp/schemas.ts` 规范 TypeScript 接口（P2 ↔ P3 冻结版）

```ts
import type { DiagramDiagnostic } from '../core/renderer.js';
import type { ThemeMode } from '../core/palette.js';

export const MCP_APPS_MIME = 'text/html;profile=mcp-app' as const;
export const MCP_APPS_SCHEMA_VERSION = 1 as const;
export const MAX_INLINE_RESULT_BYTES = 800 * 1024; // 819,200 B UTF-8 (200 KiB below 1 MiB trajectory cap)
export const MAX_UI_RESOURCE_BYTES = 10 * 1024 * 1024; // 10 MiB host ceiling
export const MCP_INLINE_MAX_HEIGHT = 10_000; // unlocked by scrollable: false
export const APP_INTERNAL_DESC_PREFIX = '[App-Internal RPC — do not call directly from model]';

export const UI_RESOURCE_URIS = {
  card: 'ui://pele/card.html',
  studio: 'ui://pele/studio.html',
  fileViewer: 'ui://pele/file-viewer.html',
} as const;

export const BLOB_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
export const DRAFT_KEY_HEX_RE = /^[0-9a-f]{16}$/;

export type HeightMode = 'auto' | 'compact' | 'fixed';
export type SaveKind = 'markdown-block' | 'mmd-file' | 'card-artifact';
export type StudioItemKind = 'card-artifact' | 'svg-artifact' | 'markdown-block' | 'mmd-file' | 'draft';
export type StudioItemSource = 'conversation' | 'workspace' | 'draft';

export type AppRpcErrorCode =
  | 'HASH_CONFLICT'
  | 'SYNTAX_ERROR'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'INVALID_INPUT'
  | 'EXPIRED'
  | 'IO_ERROR';

export interface AppRpcError {
  schemaVersion: 1;
  ok: false;
  code: AppRpcErrorCode;
  status: 400 | 403 | 404 | 409 | 410 | 500;
  error: string;
  filePath?: string;
  blockIndex?: number;
  diskHash?: string;
  diskCode?: string;
  diagnostics?: DiagramDiagnostic[];
}

// Wave 3 (P4 node-map.ts) 预留槽位，Wave 2 中省略或 undefined
export type DiagramEntityKind =
  | 'node' | 'subgraph' | 'participant' | 'state' | 'class' | 'erEntity' | 'lane';

export interface DiagramEntityNode {
  id: string;
  label: string;
  kind: DiagramEntityKind;
  svgSelector: string;
  sourceStartLine: number;
  sourceEndLine: number;
  neighbors: string[];
  snippet: string;
}

export interface DiagramEntityMap {
  diagramType: string;
  filePath?: string;
  blockIndex?: number;
  entities: DiagramEntityNode[];
}

export interface PelePreferences {
  schemaVersion: 1;
  theme: ThemeMode; // 5 族 11 态（依赖 P1 palette.ts）
  heightMode: HeightMode;
  fixedHeight?: number;
  maxHeight: number; // default 10000, clamped [200, 10000]
  pngScale: 1 | 2 | 3; // default 2
  inspectorEnabled: boolean; // default true
  sidebarCollapsed: boolean; // default false
  updatedAt: string; // ISO-8601
}

export interface PeleRenderCardStructuredContent {
  schemaVersion: 1;
  ok: true;
  oversized: boolean;
  itemId: string; // blob/handoff ID，匹配 BLOB_ID_RE
  title: string;
  slug: string; // 服务端始终输出，用于导出文件名
  diagramType: string;
  mermaidType: string;
  isNativeSupported: boolean;
  isPeleExclusive: boolean;
  theme: ThemeMode;
  heightMode: HeightMode;
  fixedHeight?: number;
  maxHeight: number; // 默认 10000，夹紧 [200, 10000]
  width: number; // 即使 oversized=true 也必须返回，保障 <10ms size-changed
  height: number; // 同上
  svg: string; // oversized=true 时为 ""
  code: string; // oversized=true 时为 ""
  sourceHash: string; // 16 位 SHA-256 hex
  sourceFile?: string;
  blockIndex?: number;
  entityMap?: DiagramEntityMap; // oversized=true 时省略
  payloadBytes?: number; // oversized=true 时记录落盘完整载荷 UTF-8 字节数
}

export interface PeleOpenStudioStructuredContent {
  schemaVersion: 1;
  ok: true;
  focusedId?: string;
  itemId?: string;
  filePath?: string;
  blockIndex?: number;
  code?: string;
  title?: string;
  theme?: ThemeMode;
  conversationId?: string;
  blocksFound?: number;
  draftKey?: string;
}

export interface StudioTreeItem {
  id: string;
  source: StudioItemSource;
  kind: StudioItemKind;
  title: string;
  filePath?: string;
  blockIndex?: number;
  code: string;
  sourceHash: string;
  diagramType?: string;
  subtitle?: string;
  canSave: boolean;
  updatedAt?: string;
}

export interface DraftSummary {
  draftKey: string; // 16 位小写 hex（由 normalizeDraftKey 规范化）
  filePath?: string;
  blockIndex?: number;
  title?: string;
  baseHash?: string;
  sourceHash: string;
  theme?: ThemeMode;
  updatedAt: string;
  bytes: number;
  code?: string;
}

// 1) pele_app_get_state
export interface GetStateRequest {
  conversationId?: string;
  workspaceRoots?: string[];
  filePath?: string;
  blockIndex?: number;
  clientEtag?: string;
  includeDrafts?: boolean; // default true
}
export interface GetStateResponse {
  schemaVersion: 1;
  ok: true;
  unchanged: boolean;
  etag: string;
  focusedId?: string;
  items: StudioTreeItem[]; // unchanged=true 时为 []
  drafts: DraftSummary[];
  preferences: PelePreferences;
  workspaceRoots: string[];
  serverVersion: string;
}

// 2) pele_app_get_item
export interface GetItemRequest {
  itemId?: string;
  filePath?: string;
  blockIndex?: number;
  kind?: 'blob' | SaveKind | 'draft';
  includeEntityMap?: boolean;
  workspaceRoots?: string[];
  conversationId?: string;
}
export interface GetItemResponse {
  schemaVersion: 1;
  ok: true;
  item: StudioTreeItem & {
    svg?: string;
    width?: number;
    height?: number;
    mermaidType?: string;
    slug?: string;
    isNativeSupported?: boolean;
    isPeleExclusive?: boolean;
    theme?: ThemeMode;
    heightMode?: HeightMode;
    fixedHeight?: number;
    maxHeight?: number;
    entityMap?: DiagramEntityMap;
    eol?: '\r\n' | '\n';
  };
}

// 3) pele_app_save_block
export interface SaveBlockRequest {
  filePath: string;
  blockIndex?: number; // markdown-block 默认 0
  kind?: SaveKind; // 缺省按扩展名自动推断 (.mmd/.mermaid -> mmd-file, .html -> card-artifact, 其余 -> markdown-block)
  expectedHash: string; // 必填非空 16 位 SHA-256
  newCode: string;
  title?: string;
  theme?: ThemeMode;
  workspaceRoots?: string[];
  conversationId?: string;
  clearDraftKey?: string; // 写盘成功后原子清理对应草稿
}
export interface SaveBlockResponse {
  schemaVersion: 1;
  ok: true;
  filePath: string;
  blockIndex?: number;
  updatedHash: string;
  codeStartLine?: number;
  fenceEndLine?: number;
  savedAt: string;
  draftCleared: boolean;
}

// 4) pele_app_save_draft
export interface SaveDraftRequest {
  draftKey: string; // 原始 key（自动 hashCode）或既有 16 位小写 hex
  code: string;
  title?: string;
  filePath?: string;
  blockIndex?: number;
  baseHash?: string;
  theme?: ThemeMode;
  clear?: boolean;
}
export interface SaveDraftResponse {
  schemaVersion: 1;
  ok: true;
  draftKey: string;
  sourceHash: string;
  savedAt: string;
  bytes: number;
  cleared: boolean;
}

// 5) pele_app_set_pref
export type SetPrefRequest = Partial<Omit<PelePreferences, 'schemaVersion' | 'updatedAt'>>;
export interface SetPrefResponse {
  schemaVersion: 1;
  ok: true;
  preferences: PelePreferences;
}
```

**关键约束补充**：
- 所有 `pele_app_*` 工具返回体均同时填入 `structuredContent` 与 `content: [{ type: 'text', text: JSON.stringify(payload) }]`，失败时设 `isError: true`。
- **P-003 服务端零信任**：即使 `agy` CLI 暴露 `pele_app_*`，服务端对每个调用仍执行完整参数校验与四道写回防线（绝不依赖 `visibility`）。
- **`pele_render_card` 默认入参兼容**：保留 `code`（必填）、`title?`、`theme?`、`height?`、`maxHeight?`、`sourceFile?`、`blockIndex?`；对旧参数 `outputPath?` 明确标为 deprecated（若显式传入则不自动嵌入 `<agent-embed>`，或仅按允许根目录显式写出并返回说明；默认不写 `brain/*.html`）。
- **`pele_file_viewer` 入参**：`{ file?: { name?: string, resourceUri?: string, uri?: string } }`（全部可选防空参报错）；实际读写走宿主 `resources/read` 与 `com.google.antigravity/resources/write`（`{ uri, text?, blob? }`，待实机验证并保留 `-32601` 优雅降级提示）。
- **默认偏好值**：`theme: 'host'`, `heightMode: 'auto'`, `maxHeight: 10000`, `pngScale: 2`, `inspectorEnabled: true`, `sidebarCollapsed: false`。
- **CLI 无 UI 优雅降级**：当会话 `hostSupportsUi === false` 时，`pele_render_card` 的 `content` 输出简洁摘要（标题、图谱类型、尺寸、Pele 专有告警）与源码预览（Wave 3 P4 合入 `ascii-renderer.ts` 后升级为 Unicode/ASCII 字符画），不输出 HTML 或 `<agent-embed>`。

### 2.5 `> 800 KiB` Blob 分块与四道写回安全防线

```mermaid
flowchart TD
  Start["tools/call pele_render_card"] --> Render["renderDiagram(code, theme)<br/>(<1ms 确定性 SVG)"]
  Render --> Build["构造完整 CallToolResult<br/>(content + structuredContent)"]
  Build --> SizeCheck{"Buffer.byteLength(JSON.stringify(result), utf8)<br/>> 800 * 1024 (819,200 B)?"}
  SizeCheck -->|"否 (常规图)"| ReturnInline["直接返回 oversized=false<br/>(零磁盘写入)"]
  SizeCheck -->|"是 (超大架构图)"| MakeId["生成安全 itemId (blob-sha256前16)<br/>校验 BLOB_ID_RE"]
  MakeId --> WriteBlob["writeFileAtomic 写入<br/>PLUGIN_DATA/blobs/itemId.json"]
  WriteBlob --> Evict["LRU/TTL 清理<br/>(max 50 个 / 100 MiB / 7 天)"]
  Evict --> ReturnStub["返回 oversized=true + itemId<br/>width/height 保留, svg='', code=''<br/>payloadBytes=原始字节数"]
  ReturnStub --> Fetch["iframe 调用 pele_app_get_item(itemId)"]
  Fetch --> BlobRead["校验 BLOB_ID_RE + realpath 遏制<br/>读取并返回完整 item"]
```

- **Blob JSON 结构**（`${PLUGIN_DATA}/blobs/<itemId>.json`）：`{ schemaVersion: 1, itemId, createdAt, payloadBytes, payload: PeleRenderCardStructuredContent }`。TTL 过期（> 7 天）或已被 LRU 淘汰时，`pele_app_get_item` 返回 `{ ok: false, code: 'EXPIRED', status: 410, error: '...' }` 或 `NOT_FOUND / 404`。
- **草稿持久化**：`normalizeDraftKey(raw)` 若已匹配 `/^[0-9a-f]{16}$/` 直接复用，否则取 `hashCode(raw)`，原子写入 `${PLUGIN_DATA}/drafts/<draftKey>.mmd` 与 `<draftKey>.meta.json`（零路径遍历风险）。`clear: true` 或 `pele_app_save_block` 携带 `clearDraftKey` 且成功时幂等删除两文件。
- **四道写回防线**（`pele_app_save_block` 与 `POST /api/save` 共用 `src/preview/studio-ops.ts`）：
  1. **根目录遏制**：`isPathInsideAllowedRoots(filePath, allowedRoots)` → 越界返 `FORBIDDEN` / HTTP `403`。
  2. **写前语法校验**：`renderDiagram(newCode)` → 失败返 `SYNTAX_ERROR` / HTTP `400`（附 `diagnostics`）。
  3. **乐观并发锁**：强制非空 `expectedHash` 比对磁盘 16 位 SHA-256；失配返 **`HASH_CONFLICT` / HTTP `409` 并必带 `diskHash` 与 `diskCode`**。
  4. **EOL 与缩进保真原子替换**：`replaceMermaidBlockInFile()` / `writeFileAtomic()`（同目录临时文件 + `renameSync`）。

### 2.6 `src/preview/server.ts` 与 `src/preview/studio-ops.ts` API 契约

- **`src/preview/studio-ops.ts`（纯净共享层，避免 `cli -> mcp` 反向依赖）**：
  - `collectAllowedRoots(workspaceRoots: string[], conversationId?: string): string[]`
  - `walkDiagramFiles(rootPath: string, maxFiles?: number, maxDepth?: number): string[]`
  - `buildWorkspaceStateSnapshot(params: { conversationId?: string; workspaceRoots: string[]; clientEtag?: string; watchBump?: number }): { unchanged: boolean; etag: string; focusedId?: string; items: StudioTreeItem[] }`
  - `readDiskItem(params: { filePath: string; blockIndex?: number; kind?: SaveKind; allowedRoots: string[] })`
  - `saveDiagramWithFourGates(req: SaveBlockRequest, allowedRoots: string[]): { status: 200 | 400 | 403 | 404 | 409 | 500; payload: SaveBlockResponse | AppRpcError }`
- **`src/preview/server.ts`（零 `sidecar_sdk`、`startStandalonePreviewServer` API 完全兼容）**：
  - 保留 `StandaloneServerOptions`（`targetPath?`, `port?`, `watch?`, `assetsDir?`）与 `StandaloneServerHandle`（`url`, `port`, `token`, `close()`）。
  - 保留 `GET /`, `/preload.js`, `/styles.css`, `/ui.js`, `/api/state`, `POST /api/save`（绑定 `127.0.0.1`）。
  - 鉴权接受 `x-pele-preview-token` 与兼容旧头 `x-sidecar-token`（及 `?token=`），使用 `crypto.timingSafeEqual` 比对；`POST /api/save` 强制 `10 MiB` 请求体上限（超限返 `413`）。
  - `resolveAssetsDir()` 保持回退查找 `sidecars/pele_studio`（直到 P5 移除时切换为内置轻量预览 HTML 或直接复用 `dist/ui/studio.html` 桥接）。

### 2.7 `scripts/build.mjs` 构建管线与 `rules/AGENTS.md` 迁移草案

1. **`package.json` 依赖策略**（严格离线内核 ADR-004 / ADR-005）：
   - `dependencies` **严格保持** `{ "pele": "^1.13.0" }`（零运行时依赖增长）。
   - `devDependencies` 新增 `@modelcontextprotocol/ext-apps`（目标 `v2.2.0`，安装时核实精确版本并回填 ADR-005）与 `zod`（`^4.2.0`，满足 `ext-apps` 2.x 的 `peerDependencies` 约束）。前端 `card-app.ts` 可采用轻量 `@standard-schema/spec` 校验器避免将完整 `zod` 打入 `< 150 KiB` 的 `card.html`。
2. **`scripts/build.mjs` 新增 `buildUiAppBundle()`**：
   - 输入映射：`src/apps/card-app.ts` → `dist/ui/card.html`、`src/apps/studio-app.ts` → `dist/ui/studio.html`、`src/apps/file-viewer-app.ts` → `dist/ui/file-viewer.html`。
   - 打包策略：`esbuild`（`bundle: true, platform: 'browser', format: 'iife', target: 'es2022', minify: true, write: false`）内联至零外链单文件 HTML，注入 `OWN_LICENSE_BANNER`（`card.html`）或 `BUNDLE_LICENSE_BANNER`（`studio.html` / `file-viewer.html`，含 `kepano` 与 `Lucide Icons` 声明），严格遵守零 `100vh`、零 `<12px`、零 CDN。
   - **解耦开关**：P2 独立单测时若 `src/apps/*.ts` 尚未合入则打印日志跳过；支持 `--require-ui` 参数在 **Stage 2.2 / P3 / D5** 强制要求三个 `dist/ui/*.html` 产物全部生成并输出字节体积核对（`card.html < 150 KiB`，另两者 `< 1.8 MiB`）。
3. **`rules/AGENTS.md` 迁移草案（交由 P3 在前端壳落盘时正式写入，保持 `OWNED_FILES` 互斥）**：
   - 标题升级为 `# Pele Diagrams — Mermaid Rendering Rules`（插件名 `pele-diagrams`，服务键 `pele`）。
   - 第 1 节（Chat Replies）：严禁直接输出裸 ` ```mermaid `，调用 `pele_render_card`（内联 `ui://pele/card.html`，`scrollable: false` 解锁 `10,000px` 无裁切视口，**不再输出 `<agent-embed>` 或 `sidecar://` 链接**）；纯终端/CLI 无 UI 宿主自动接收文本摘要/ASCII 图；保留 23 标准 Mermaid 12.1 + 10 Pele 扩展类型说明。
   - 第 2 节（Session `.md` Artifacts）：维持 `pele_render_artifact_svg` 生成自适应 `.svg` 并用 `![Caption](/abs/path.svg)` 嵌入。
   - 第 3 节（Repository `.md`）：维持标准 ` ```mermaid ` 围栏与 `pele_check_markdown`（`strictMermaid: true`）/ `pele-diagrams check --strict-mermaid`（兼容 `agy-pele`）。
   - 第 4 节（Studio & File Editor）：改用 `pele_open_studio`（`aux_pane` + `global`），原生 `.mmd`/`.mermaid` 文件自动由 `pele_file_viewer` 接管；同时在 P5 由 `ai-synergy-engineer` 合入 Nano Banana 3 双引擎视觉路由。

### 2.8 `sidecars/pele_studio/` 与 `sidecar_sdk` 正式退役检查表（P2 抽离 → P5 执行删除）

- [ ] `src/preview/server.ts` 已在 P2 完整替换 `src/cli/index.ts` 与 `tests/mcp-sidecar.test.ts` 中的预览服务引用，且自身零 `sidecar_sdk` 导入。
- [ ] P3 交付 `dist/ui/{card,studio,file-viewer}.html` 并通过 D6 无头 Chromium 视觉验收与 Antigravity 实机 `aux_pane` / `global` / `file` 验收。
- [ ] 为 `agy-pele preview --watch` 确定最终静态 HTML 资产来源（独立内置最小化预览页或包装 `dist/ui/studio.html`），不再依赖 `sidecars/pele_studio/`。
- [ ] 在 `docs/roadmap/EXECUTION_DECISION_LOG.md` 记录 ADR 后，同步更新 `tests/core.test.ts` L224–229（将 SPDX 检查目标从 `sidecars/pele_studio/dist/{server.mjs,ui.js}` 迁移为 `dist/ui/{card,studio,file-viewer}.html`）。
- [ ] 删除 `sidecars/pele_studio/`、`src/sidecar/server.ts`、`src/sidecar/ui-client.ts`。
- [ ] 从 `scripts/build.mjs` 移除第 4/5 步 Sidecar 打包任务；从 `scripts/install.mjs` 的 `COPY_DIRS` 移除 `'sidecars'`；从 `package.json` 的 `files` 移除 `'sidecars/'`；检查 `mcp_config.json` 与 `plugin.json` 无 `sidecar` 残留。
- [ ] 通过 P5 D4 棘轮确认全仓 `src/`、`dist/`、`scripts/` 零 `sidecar_sdk`、`sidecar://`、`ANTIGRAVITY_SIDECAR_WEB_PORT` 残留。

---

## §3 逐文件实施计划（Stage 2.0 → 2.2）

### 3.1 分阶段实施节奏与互斥文件锁

```mermaid
flowchart LR
  S20["Stage 2.0: 契约冻结<br/>(schemas.ts + package.json devDeps)"]
  S21A["Stage 2.1 (P2 backend)<br/>preview/* + mcp/* + cli import"]
  S21B["Stage 2.1 (P3 frontend 并行)<br/>src/apps/* + Stitch + rules/AGENTS.md"]
  S21C["Stage 2.1 (P4 纯内核可选并行)<br/>src/core/node-map.ts + ascii-renderer.ts"]
  S22["Stage 2.2: 构建联调与验证<br/>build.mjs --require-ui + D1–D5"]
  S23["P5 交接: Sidecar 退役<br/>按 §2.8 清单删除 + D4 棘轮"]

  S20 --> S21A
  S20 --> S21B
  S20 --> S21C
  S21A --> S22
  S21B --> S22
  S22 --> S23
```

| 阶段 / 角色 | `OWNED_FILES`（严格互斥，交集为 ∅） | `FORBIDDEN_FILES` |
| :--- | :--- | :--- |
| **Stage 2.0 (`backend-core-engineer`)** | `src/mcp/schemas.ts`（新建）、`package.json`（仅 `devDependencies` 添加 `@modelcontextprotocol/ext-apps` + `zod`）、`package-lock.json` | `src/apps/*`、`src/core/*`、`rules/AGENTS.md`、`sidecars/*`、`tests/core.test.ts` |
| **Stage 2.1 (`backend-core-engineer`)** | `src/preview/studio-ops.ts`（新建）、`src/preview/server.ts`（新建）、`src/mcp/index.ts`、`src/mcp/worker.ts`、`src/cli/index.ts`（仅 L10 import）、`scripts/build.mjs`、`tests/mcp-apps.test.ts`（新建）、`tests/mcp-sidecar.test.ts` | `src/apps/*`、`src/core/node-map.ts`、`src/core/ascii-renderer.ts`、`src/core/card.ts`、`rules/AGENTS.md`、`tests/core.test.ts`、`sidecars/*` |
| **Stage 2.1 并行 (`ui-ux-stitch-engineer`, P3)** | `src/apps/*`、`rules/AGENTS.md`、`tests/apps-*.test.ts`（详见 P3 Dossier） | `src/mcp/*`、`src/preview/*`、`scripts/build.mjs`、`package.json` |
| **Stage 2.2 (`backend-core-engineer` + `independent-qa-critic`)** | 运行 `node scripts/build.mjs --require-ui` 并验证 `dist/` 全产物（含 `dist/ui/*.html`）；仅在发现跨端接缝 Bug 时按 `send_message` 解锁修复 | 未授权文件 |

### 3.2 逐文件改动摘要

1. **`package.json` / `package-lock.json`**：安装 `@modelcontextprotocol/ext-apps`（目标 `v2.2.0`，精确版本回填 ADR-005）与 `zod@^4.2.0` 至 `devDependencies`；确认 `dependencies` 仍仅含 `"pele": "^1.13.0"`。
2. **`src/mcp/schemas.ts`（新增）**：完整落地 §2.3 与 §2.4 全部常量（`UI_RESOURCE_URIS`、`MCP_APPS_MIME`、`MAX_INLINE_RESULT_BYTES`、`APP_INTERNAL_DESC_PREFIX`、`BLOB_ID_RE`、`DRAFT_KEY_HEX_RE`）、10 个规范工具 JSON Schema、`_meta` 声明、资源清单与 TS 类型。
3. **`src/preview/studio-ops.ts`（新增）**：自 `src/sidecar/server.ts` 抽取 `SKIP_DIRS`、`walkDiagramFiles`、`parseCardArtifact`、`collectMarkdownItems`、`collectAllowedRoots`、`buildWorkspaceStateSnapshot`（扩展 `drafts` + `preferences`），新增 `readDiskItem`、`saveDiagramWithFourGates`（强制非空 `expectedHash`、`HASH_CONFLICT` 必带 `diskHash` + `diskCode`）；**必须直接复用 P1 在 `src/core/studio-store.ts` 中导出的 `readPreferences`/`writePreferences`、`saveDraft`/`readDraft`/`listDraftHashes`/`deleteDraft`、`writeBlob`/`readBlob`/`pruneBlobs` 及 `DRAFT_KEY_HEX_RE`/`BLOB_ID_RE`/`DEFAULT_BLOB_LIMITS`，严禁重复实现**。
4. **`src/preview/server.ts`（新增）**：复用 `studio-ops.ts`，保留 `startStandalonePreviewServer()`、`window.sidecar` 垫片、`/api/state`、`/api/save`（`timingSafeEqual`、双 Token 头、`10 MiB` `413` 限制）、`fs.watch`；彻底剔除 `sidecar_sdk`、`runAntigravitySidecar()` 与 `isSidecarHost`。
5. **`src/mcp/index.ts`**：增加 `resources/list` 与 `resources/read` 分发；`initialize` 探测 `io.modelcontextprotocol/ui` 并传入 worker 会话上下文；更新 `resolveWorkerPath()` 优先级与 `serverInfo`（`pele-diagrams` / `0.5.0`）；`fs.watchFile` 热重载同时发出 `tools/list_changed` 与 `resources/list_changed`；保持 `stdout` 零非协议输出。
6. **`src/mcp/worker.ts`**：导出 `UI_RESOURCES`、`readUiResource`、`handleToolCall(name, args, ctx)`（保持向后兼容允许第 3 参传 `string` convId 或 `{ conversationId, hostSupportsUi, workspaceRoots }` 对象）；切换 `TOOLS` 为 10 个规范工具；实现 `pele_render_card`（内联 `structuredContent` + `> 800 KiB` 分块 + CLI 无 UI 降级）、`pele_open_studio`（全可选参数 + `blockIndex` + `pele_open_in_studio` 分发别名）、`pele_file_viewer`、5 个 `pele_app_*` RPC；扩展 5 族 11 态 `theme`；移除 `STUDIO_PILL` `sidecar://` 输出。
7. **`src/cli/index.ts`**：仅将第 10 行 import 从 `'../sidecar/server.js'` 改为 `'../preview/server.js'`。
8. **`scripts/build.mjs`**：新增 `buildUiAppBundle()` 与 `--require-ui` 选项，保持 `OWN_LICENSE_BANNER` / `BUNDLE_LICENSE_BANNER` / `cli.cjs` 首行 shebang 不变。
9. **`tests/mcp-apps.test.ts`（新增）** 与 **`tests/mcp-sidecar.test.ts`（ADR 留痕更新）**：完整覆盖 §4 所有 D1–D5 断言。

---

## §4 D1–D5 验收标准与验证命令

> **说明**：D6（无头 Chromium 视觉渲染、`>= 12px` 计算样式、5 族主题亮暗对比度与 `<10ms` 首帧策略）在 **P3 / Wave 2B** 与 **Phase 5 终验** 对 `dist/ui/*.html` 执行。

| 门禁 | 验收标准 | 可执行验证命令 / 检查项 |
| :--- | :--- | :--- |
| **D1：专属单元测试（`tests/mcp-apps.test.ts`）** | 1. **`initialize` 协商**：带/不带 `capabilities.extensions["io.modelcontextprotocol/ui"]` 时分别切换 `hostSupportsUi`；返回 `resources.listChanged: true` 与 `serverInfo.name === "pele-diagrams"`<br/>2. **`resources/list` 与 `resources/read`**：返回 3 个 `ui://` 资源、固定 MIME `text/html;profile=mcp-app`；`card.html` 含 `scrollable: false`；未知 URI 返 `-32002`；`PELE_UI_DEV_DIR` 热重载生效且符号链接逃逸被拒、缺失文件回退并仅写 `stderr`<br/>3. **入口与工具红线**：`pele_render_card` 无 `aux_pane`/`global` 入口；`pele_open_studio` 含 `aux_pane`（`hideFloatingComposer: true`）与 `global` 且 `{}` 空参正常返回；`pele_file_viewer` 含 `file` 入口 `[".mmd", ".mermaid"]`；`pele_open_in_studio` 分发别名可用且不在 `tools/list` 产生重复入口；全部 10 工具名长度 `<= 41`（最长 `pele_render_artifact_svg` = 24）<br/>4. **P-003 守卫**：5 个 `pele_app_*` 工具描述均以 `[App-Internal RPC — do not call directly from model]` 开头且含 `visibility: ["app"]`<br/>5. **`> 800 KiB` Blob 分块**：构造 >800 KiB 超大图断言返回 `oversized: true`、`svg === ""`、`code === ""`、`width/height > 0`、`payloadBytes > 819200`、完整 `CallToolResult` 字节数 `<= 800 * 1024`，再经 `pele_app_get_item({ itemId })` 拉回完整 SVG；非法 `itemId`（`../etc/passwd`）被拒；过期 Blob 返 `EXPIRED` / `410`<br/>6. **四道写回防线**：`pele_app_save_block` 覆盖 `400` 空哈希/语法错、`403` 越界逃逸、`409 HASH_CONFLICT` 必含 `diskHash` 与 `diskCode`、CRLF/缩进保真原子替换与 `clearDraftKey` 清理<br/>7. **草稿与偏好**：`pele_app_save_draft`（原始 key 自动哈希与 16 位 hex 幂等、`clear: true`）与 `pele_app_set_pref`（部分合并与默认值持久化至 `${PLUGIN_DATA}/preferences.json`）<br/>8. **CLI 非 UI 降级**：无 `io.modelcontextprotocol/ui` 能力时，`pele_render_card` 返回简洁摘要且不含 `<agent-embed>`、`sidecar://` 或 `<html>` | `npm test`（自动编译执行 `.test-dist/mcp-apps.test.cjs`） |
| **D2：差分等价性** | `src/preview/server.ts` 完整对齐原 `src/sidecar/server.ts` 行为：`GET /`、`GET /ui.js`、`GET /api/state`（ETag 短路）、`POST /api/save`（`401` 无 token、`403` 越界、`200` 写入、`409` 过期哈希且附 `diskHash`/`diskCode`、`413` 超 10 MiB 请求体）；同时验证 `x-pele-preview-token` 与兼容头 `x-sidecar-token` | `node --test .test-dist/mcp-sidecar.test.cjs` |
| **D3：零妥协既有回归** | `tests/core.test.ts` 与 `tests/cli.test.ts` **零修改全量通过**（SPDX 版权头、`cli.cjs` 首行 shebang、零 `100vh`、零 `<12px`、33 类图谱渲染全绿）；`tests/mcp-sidecar.test.ts` 仅按已入账 ADR 调整 `serverInfo`/工具表/`pele_render_card` 输出断言，预览服务安全用例原样保留 | `npm test` |
| **D4：零残留旧模式棘轮** | 1. `src/preview/`、`src/cli/`、`src/mcp/`、`dist/cli.cjs`、`dist/mcp.cjs`、`dist/mcp-worker.cjs` **零 `sidecar_sdk`、`sidecar://`、`ANTIGRAVITY_SIDECAR_WEB_PORT`**<br/>2. 核心 `dist/` 产物与 `package.json` `dependencies` **零 `@google/genai`、零外网 CDN URL**<br/>3. `pele_render_card` 默认调用后确认测试 `brain/<convId>/` 目录 **未生成 `pele-*.html`** | `grep -rnE "sidecar_sdk\|sidecar://\|ANTIGRAVITY_SIDECAR_WEB_PORT\|@google/genai" src/preview src/mcp src/cli dist/cli.cjs dist/mcp.cjs dist/mcp-worker.cjs`（预期零命中） |
| **D5：全栈构建/插件/文档门禁** | 1. `npm run typecheck` 通过（零 `as any` / `@ts-ignore`）<br/>2. `npm run build`（Stage 2.2 加 `--require-ui`）通过且 `dist/cli.cjs` 首行 `#!/usr/bin/env node`<br/>3. `node dist/cli.cjs check . --strict-mermaid` 输出 `0 error(s), 0 warning(s)`<br/>4. `agy plugin validate .`（及按 ADR-002 暂存目录执行 `--strict --json`）确认 `mcp_config.json` 零工具前缀超长警告<br/>5. 校验根 `AGENTS.md` 与 `.agents/rules/*.md` 均 `< 9,000` 字节 UTF-8 | `npm run typecheck && npm run build && node dist/cli.cjs check . --strict-mermaid && agy plugin validate . && wc -c AGENTS.md .agents/rules/*.md` |

---

## §5 实际验证结果与 LOC 变更（Actual Verification Results & LOC Delta）

> **状态**：`BACKFILL #1 DONE` — 2026-12-19 完成 Wave 2 实现、独立 QA 审计与 `SEC-01`/`SEC-02` 加固复验；以下结果均为真实命令实测输出。

- **执行日期**：`2026-12-19`
- **总体审计结论（`independent-qa-critic`）**：**PASS**（`0` 阻塞性失败；审计发现 2 项中危安全问题 `SEC-01` 与 `SEC-02`，已在审计后立即修复并复验通过）
- **安装的 `@modelcontextprotocol/ext-apps` 与 `zod` 精确版本**（已同步 [ADR-009](../EXECUTION_DECISION_LOG.md)）：`package.json` `devDependencies` 为 `"@modelcontextprotocol/ext-apps": "^2.2.0"`、`"zod": "^4.6.7"`（`dependencies` 仍仅含 `"pele": "^1.13.0"`）；`buildUiApps()` 标注并打包 `@modelcontextprotocol/ext-apps v2.2.0` 与 `zod v4`。
- **Stitch Canvas 设计联动（引用 P3，资产归档于 `docs/roadmap/ui-design/`）**：项目 `1205415814815624912`（`https://stitch.google.com/projects/1205415814815624912`），3 屏（`2560x2048` PNG + HTML + `DESIGN.md`，Stage 2.1 应用 8 项像素衍生精细调整）。
- **审计后安全加固（已合入并复验）**：
  - **`SEC-01`**：`src/mcp/worker.ts` 中 `resolveWorkspaceRoots()` 在 `sessionContext.workspaceRoots` 非空时，将调用方传入的 `args.workspaceRoots` 严格夹紧（clamp）于会话根集合之内（若传入为空或全部越界，则回退至 `cleanSessionRoots`）。
  - **`SEC-02`**：`src/mcp/worker.ts` 中 `handleOpenStudio()` 在 `workspaceRoots.length > 0` 时，于 `existsSync`/`readFileSync` 之前强制执行 `isPathInsideAllowedRoots()` 校验（同时保留 `workspaceRoots.length === 0` 时对未下发根目录的 CLI/宿主兼容性，详见 [ADR-010](../EXECUTION_DECISION_LOG.md)）。
- **最终实测门禁命令（`SEC-01`/`SEC-02` 修复后）**：
  - **`npm run typecheck`**：exit `0`
  - **`node scripts/build.mjs --require-ui`**：exit `0`；产物：
    - `dist/ui/card.html`：`307300 B raw, 82570 B gzip`（`zlib.gzipSync`；系统 CLI `gzip -c`: `82184 B`），符合 [ADR-009](../EXECUTION_DECISION_LOG.md)（`< 350 KiB raw / < 100 KiB gzip`）
    - `dist/ui/studio.html`：`1062284 B raw, 365015 B gzip`（CLI `gzip -c`: `362647 B`），符合 `< 1.8 MiB`
    - `dist/ui/file-viewer.html`：`1046016 B raw, 360213 B gzip`（CLI `gzip -c`: `358011 B`），符合 `< 1.8 MiB`
  - **D1 / D2 / D3（`npm test`）**：`tests 33, pass 33, fail 0, cancelled 0, skipped 0, duration_ms 4921.082073`
    - 含 `tests/mcp-apps.test.ts`（9 tests）+ `tests/apps-bridge.test.ts`（9 tests）+ `SEC-01`/`SEC-02` 回归子断言 `1b` 与 `1c` + 15 项既有套件全绿
    - `tests/mcp-sidecar.test.ts` 已按 [ADR-010](../EXECUTION_DECISION_LOG.md) 切换至 `src/preview/server.js`、`serverInfo.name === 'pele-diagrams'`、10 工具列表与 `structuredContent`/`ui://pele/card.html` 断言，完整保留 `401`/`403`/`200`/`409` 全量测试
    - 超大载荷实测（见 [P-011](../RECURRING_ERROR_REFLECTIONS.md)）：合法 `44,292`-char 400 节点/2,000 边流程图生成 `927,357` B `CallToolResult`，已正确分块 stub 至 `711` B（`oversized: true`）
  - **暂存校验（`node scripts/validate-staging.mjs`）**：exit `0`，`findings: []`，`components.hooks: 0`，`components.sidecars: 1`（按 [ADR-006](../EXECUTION_DECISION_LOG.md) 保留至 P5 退役）
  - **文档 Mermaid 门禁（`node dist/cli.cjs check . --strict-mermaid`）**：`Checked 22 diagram(s) across 26 file(s): 0 error(s), 0 warning(s).`
- **其余 `dist/` 核心产物体积（`wc -c`）**：`dist/cli.cjs` `1143204 B` · `dist/mcp.cjs` `10522 B` · `dist/mcp-worker.cjs` `1154904 B` · `dist/card-runtime.js` `11768 B`
- **LOC 变化（Wave 2 全工作树 `git diff --stat`，含 P2+P3 共同改动）**：
  - 已跟踪源码/测试/脚本/规则/清单（9 文件）：`1897 insertions(+), 326 deletions(-)`；含构建产物与已改文档总计（19 文件）：`10182 insertions(+), 4840 deletions(-)`
  - 新增源码与测试文件：`src/mcp/schemas.ts`（`727` 行）、`src/preview/server.ts`（`822` 行）、`src/preview/studio-ops.ts`（`1339` 行）、`tests/mcp-apps.test.ts`（`809` 行）
- **非阻塞后续备忘（Non-Blocking Notes）**：
  - `NOTE-01`：未使用的 `.pele-card-status` CSS 样式规则（待后续清理）。
  - `NOTE-02`：回退预览按钮混用 `disabled` 与 `aria-disabled` 语义待统一。
  - `NOTE-03`：`draftKey`/`saveDraft` 存在轻微冗余调用路径。
  - `NOTE-04`：上游 `pele` / `ext-apps` 打包代码中含有 `<script>` 字面量（构建期已执行 `</script` → `<\/script` 转义，见 [P-010](../RECURRING_ERROR_REFLECTIONS.md)）。
  - `NOTE-05`：D6 无头 Chromium 截图与计算样式终验安排在 Phase 5 统一执行。

---

## §6 Git 提交检查点（Git Commit Checkpoint）

> **状态**：`DONE` — 已完成本地原子提交（`main` ahead of `origin/main` 2，待最终发布阶段推送）并完成 Backfill #2 SHA 回填。

- **原子 Commit SHA（short）**：`8a4ff63`
- **完整 Commit SHA（full）**：`8a4ff632f026242b6c047c862df96ca45d06b780`
- **提交信息**：`feat(wave2): upgrade to SEP-1865 MCP Apps (inline, studio, file-viewer) with Stitch UI design`
- **变更统计**：`55 files changed, 22312 insertions(+), 4878 deletions(-)`（含 P2 + P3 联合提交）
- **推送状态**：本地已提交（`main...origin/main [ahead 2]`），待最终发布阶段统一推送
- **同步回填账本**：
  - [x] `docs/roadmap/00_MASTER_IMPLEMENTATION_PLAN.md` §5 状态表（P2 / Wave 2A 已更新为 `[x] DONE`，SHA `8a4ff63`）
  - [x] `docs/roadmap/EXECUTION_DECISION_LOG.md`（ADR-009 体积预算、ADR-010 测试迁移与 `SEC-01`/`SEC-02`/`buildUiApps()` 策略）
  - [x] `docs/roadmap/RECURRING_ERROR_REFLECTIONS.md`（P-009、P-010、P-011、P-012）
  - [x] Backfill #2 已完成（真实 Commit SHA `8a4ff63` / `8a4ff632f026242b6c047c862df96ca45d06b780` 已回填）
