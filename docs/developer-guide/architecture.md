# 系统架构与内部原理

本文档面向希望深入理解、扩展或集成 **`pele-diagrams v1.0.0`**（原 `antigravity-pele` / `agy-pele`）源码的开发者，介绍 **SEP-1865 MCP Apps** 四表面、AST 语义映射、终端字符画引擎、独立预览服务、隔离 BYOK AI 模块与单文件预构建链路。

---

## 1. 目录结构（`v1.0.0`）

```text
antigravity_pele/
├── .antigravity-plugin/plugin.json  # 权威插件清单（与根 plugin.json 保持字节一致）
├── plugin.json                      # 兼容旧加载器的根清单（暂存校验脚本校验一致后去重）
├── mcp_config.json                  # MCP stdio 配置（服务键 "pele"，command 保持 "node"）
├── package.json                     # npm 包（version 1.0.0，双 bin：pele-diagrams / agy-pele）
├── LICENSE / THIRD_PARTY_NOTICES.md # MIT 与第三方开源声明（pele / ext-apps / zod 等）
├── agents/pele-architect.md         # 零 API Key 只读代码库架构测绘 Subagent
├── assets/logo.svg                  # 128x128 插件徽章图标
├── bin/                             # POSIX / CMD / PowerShell 启动垫片（node -> agy-node 回退）
│   ├── pele-diagrams{,.cmd,.ps1}
│   └── agy-pele{,.cmd,.ps1}
├── rules/AGENTS.md                  # 终端用户插件规则（与仓内根 AGENTS.md 物理分离）
├── skills/pele-mermaid/SKILL.md     # 技能文档（MCP Apps、33 类语法、Pele/NB3 双引擎路由）
├── templates/                       # 可选工作区模板（根包不捆绑活跃 hooks.json）
│   ├── workspace-hooks.json
│   ├── github-actions-pele-check.yml
│   └── pre-commit-pele-check.sh
├── dist/                            # 预构建单文件产物
│   ├── cli.cjs                      # CLI 主程序（含 #!/usr/bin/env node，ai-cli.cjs 保持外部懒加载）
│   ├── mcp.cjs                      # 热重载 MCP stdio 路由外壳
│   ├── mcp-worker.cjs               # MCP 工具实现体（含 pele，零网络 / 零 @google/genai）
│   ├── card-runtime.js              # 传统独立 HTML 工作卡客户端运行时
│   ├── ai-cli.cjs                   # 可选隔离 BYOK AI CLI 包（仅 ai 子命令按需加载）
│   └── ui/                          # 单文件 SEP-1865 MCP App 资源（text/html;profile=mcp-app）
│       ├── card.html                # < 350 KiB raw / < 100 KiB gzip（零 pele 引擎）
│       ├── studio.html              # < 1.8 MiB（内置 pele）
│       └── file-viewer.html         # < 1.8 MiB（内置 pele）
├── scripts/
│   ├── build.mjs                    # esbuild 多入口构建流水线（含体积门禁与 SPDX 注入）
│   ├── build-tests.mjs              # 测试编译脚本（输出至 .test-dist/）
│   ├── install.mjs                  # Windows & Linux 原位原子安装 / 清理退役 sidecars/ / 卸载
│   └── validate-staging.mjs         # 暂存目录 agy plugin validate --strict --json 校验
├── src/
│   ├── core/                        # 离线共享内核（11 个模块）
│   │   ├── renderer.ts              # renderDiagram / validateDiagram（33 类图谱与严格模式）
│   │   ├── palette.ts               # 5 族 11 变体作用域 --pele-* 主题
│   │   ├── markdown.ts              # 块解析、16 位 SHA-256、HashConflictError、原子替换
│   │   ├── checker.ts               # 批量文档与严格 Mermaid 校验
│   │   ├── platform.ts              # RFC-8089 URI、会话路径、realpathSync 根目录遏制
│   │   ├── studio-store.ts          # 会话索引、drafts/、blobs/（<= 800 KiB 分块支撑）
│   │   ├── card.ts                  # 传统独立 HTML 卡片生成
│   │   ├── upgrader.ts              # 历史 v0.1 pele-*.html 原位升级工具
│   │   ├── svg-export-client.ts     # SVG 序列化与 PNG 栅格化导出
│   │   ├── node-map.ts              # AST -> 语义实体索引（ES6 Map/Set 安全遍历）
│   │   └── ascii-renderer.ts        # 零依赖 Unicode/ASCII 渲染与 Kitty/iTerm2 回退
│   ├── apps/                        # SEP-1865 MCP Apps 前端（bridge/card/studio/file-viewer/node-inspector）
│   ├── card/runtime.ts              # 独立 HTML 工作卡交互脚本
│   ├── mcp/                         # index.ts（热重载路由）、schemas.ts（零运行时导入）、worker.ts
│   ├── preview/                     # 独立本地 HTTP 预览服务（server.ts + studio-ops.ts，取代退役 sidecar）
│   ├── cli/index.ts                 # pele-diagrams / agy-pele CLI 入口
│   └── ai/                          # 隔离可选 BYOK REST 模块（client/drift-audit/from-image/index）
├── docs/                            # 用户、开发者与演进档案文档
└── tests/                           # node:test 自动化测试与无头 Chromium D6 视觉套件
```

> **退役说明**：原 `v0.1.0` 的 `sidecars/pele_studio/` 与 `src/sidecar/` 已于 `v1.0.0` 按 ADR-006 正式物理移除；本地浏览器预览能力完全由零 `sidecar_sdk` 依赖的 `src/preview/server.ts` 承接。

---

## 2. 模块依赖与交互流

### 组件依赖图

```mermaid
flowchart TB
  PeleLib["obsidianmd/pele (v1.13.0)"]
  CoreRenderer["src/core/renderer.ts"]
  CorePalette["src/core/palette.ts"]
  CoreMd["src/core/markdown.ts"]
  CorePlatform["src/core/platform.ts"]
  CoreStore["src/core/studio-store.ts"]
  CoreNodeMap["src/core/node-map.ts"]
  CoreAscii["src/core/ascii-renderer.ts"]
  CoreCard["src/core/card.ts + upgrader.ts"]

  MCP["src/mcp/{index,schemas,worker}.ts"]
  Apps["src/apps/{bridge,card,studio,file-viewer,node-inspector}.ts"]
  Preview["src/preview/{server,studio-ops}.ts"]
  CLI["src/cli/index.ts"]
  AI["src/ai/{client,drift-audit,from-image,index}.ts"]

  PeleLib --> CoreRenderer
  PeleLib --> CoreNodeMap
  PeleLib --> CoreAscii
  CoreRenderer --> CoreCard
  CorePalette --> CoreRenderer
  CorePalette --> CoreCard

  CoreRenderer --> MCP
  CoreNodeMap --> MCP
  CoreAscii --> MCP
  CoreMd --> MCP
  CorePlatform --> MCP
  CoreStore --> MCP
  Preview --> MCP

  CoreNodeMap --> Apps
  CorePalette --> Apps

  CoreMd --> Preview
  CorePlatform --> Preview
  CoreStore --> Preview
  CoreRenderer --> Preview

  CoreCard --> CLI
  CoreAscii --> CLI
  CoreMd --> CLI
  Preview --> CLI
  CLI -.->|"runtime require('./ai-cli.cjs')"| AI
  CoreRenderer --> AI
  CoreCard --> AI
```

### SEP-1865 MCP Apps 对话渲染与分块时序

```mermaid
sequenceDiagram
  autonumber
  participant Host as "MCP Host (Antigravity / CLI)"
  participant Router as "dist/mcp.cjs"
  participant Worker as "dist/mcp-worker.cjs"
  participant Blob as "PLUGIN_DATA/blobs"
  participant App as "ui://pele/card.html"

  Host->>Router: initialize (capabilities.extensions)
  Router-->>Host: serverInfo pele-diagrams 1.0.0 + tools/resources
  Host->>Router: tools/call pele_render_card(code)
  Router->>Worker: handleToolCall (hostSupportsUi, workspaceRoots)
  Worker->>Worker: renderDiagram() + buildEntityMap()
  alt 载荷 <= 800 KiB
    Worker-->>Host: structuredContent (svg + entityMap + width/height)
  else 载荷 > 800 KiB
    Worker->>Blob: writeBlob(itemId)
    Worker-->>Host: stub (oversized=true, itemId)
  end
  Host->>Router: resources/read ui://pele/card.html
  Router-->>Host: text/html (profile=mcp-app, scrollable=false)
  App->>Host: size-changed (<10ms)
  App->>Host: pele_app_get_item (若 oversized=true)
```

---

## 3. 核心架构设计要点

### 3.1 零 API Key 离线核心与 `dist/ai-cli.cjs` 物理隔离（ADR-004）

- 核心产物（`dist/cli.cjs`、`dist/mcp.cjs`、`dist/mcp-worker.cjs`、`dist/card-runtime.js`、`dist/ui/*.html`）**零 `@google/genai`、零 `generativelanguage.googleapis.com`、零网络请求**。
- `scripts/build.mjs` 将 `dist/cli.cjs` 的 `./ai-cli.cjs` 标记为 `external`，并单独把 `src/ai/index.ts` 编译为 `dist/ai-cli.cjs`（使用 `BUNDLE_LICENSE_BANNER` 与 `commonDefine`，因为 `from-image.ts` 复用 `src/core/renderer.ts` 和 `src/core/card.ts`）。
- `src/ai/client.ts` 基于 Node 20+ 原生 `fetch` 发送固定请求头 `Api-Revision: 2026-05-20`，内置废弃模型拦截（禁 `gemini-4-argon` / `gemini-2.5-*` 等）、禁用参数递归拦截（禁 `temperature` / `top_p` / `top_k` / `thinking_budget`）与 `redactApiKey()` 日志脱敏。

### 3.2 SEP-1865 MCP Apps 运行时契约（`src/apps/bridge.ts` & ADR-009）

- 统一打包官方 `@modelcontextprotocol/ext-apps@2.2.0`（遵循官方指导不手写 `postMessage` 桥接），在 `scripts/build.mjs` 内使用回调替换函数 `.replace(slot, () => tag)` 注入内联 CSS/JS（规避压缩 JS 中 `$'`/`$&`/`$$` 展开陷阱），并将 SPDX 版权注释置于 `<!DOCTYPE html>` 之后保持 HTML5 标准模式。
- **体积预算（ADR-009）**：`card.html < 350 KiB` 原始 / `< 100 KiB` gzipped；`studio.html` / `file-viewer.html < 1.8 MiB`。
- **宿主运行时保护**：首帧 `<10ms` 发送 `size-changed`；`CallToolResult <= 800 KiB` 超限走 `${PLUGIN_DATA}/blobs/` 分块；`app.callServerTool()` 限制 `maxConcurrency = 4` FIFO 队列与在途去重；编辑草稿 `300ms` 防抖调用 `pele_app_save_draft`（零 `localStorage`）；非 UI 宿主自动返回 Unicode/ASCII 文本；`pele_app_*` 工具描述均以 `[App-Internal RPC — do not call directly from model]` 开头。

### 3.3 5 族 11 变体主题系统（`src/core/palette.ts`）

- 全部 `--pele-*` 变量严格封装在容器选择器内，**绝不写入宿主 `:root`**。
- 支持 `flexoki`（`flexoki-light`/`flexoki-dark`）、`gov`（`gov-light`/`gov-dark`）、`github`（`github-light`/`github-dark`）、`print-mono`（黑白印刷虚线序列）与 `host`（遵循 SEP-1865 `--color-*` token 并带 Flexoki 回退）。

### 3.4 AST 语义映射与终端字符画（`node-map.ts` / `ascii-renderer.ts`）

- 严格遵守 `obsidianmd/pele@1.13.0` ES6 `Map`/`Set` AST 守卫（禁止 `Object.entries()`/`Object.keys()` 误读 `Map`/`Set`），并处理 7 类多图谱结构陷阱（`sequence` `AUTONUMBER` 空端点、`er` Map key vs `entity.id` 错位、`mindmap` 扁平重复与 `node.nodeId`、`c4` 虚拟 `global` 边界、`treeView` 虚拟 `/` 根、`swimlane` `model.type` 回退等）。
- `node-map.ts` 直接复用 `pele` 原生 SVG `data-id`；`card.html` 仅消费服务端下发的 `entityMap`，保持零 `pele`/`node-map` 打包体积。
- `ascii-renderer.ts` 导出规范 API `renderAsciiDiagram(source, { mode, maxWidth })` 与 `renderTerminalGraphic(svg, protocol, fallbackText)`（默认列宽 `80`，可选运行时动态探测 `@resvg/resvg-js`）。

### 3.5 热重载 MCP 路由、根目录夹紧与四道防线写回

- `dist/mcp.cjs` 保持零重型依赖，监测 `dist/mcp-worker.cjs` `mtimeMs` 原地重载并发送 `notifications/tools/list_changed` 与 `notifications/resources/list_changed`；`serverInfo` 固定为 `{ name: 'pele-diagrams', version: '1.0.0' }`；`pele_open_in_studio` 仅作分发别名不列入 `tools/list`。
- `SEC-01` / `SEC-02`：当会话 `workspaceRoots` 非空时，`resolveWorkspaceRoots` 强制夹紧调用方传入路径，`handleOpenStudio` 在读盘前强校验允许根目录。
- 全部本地磁盘写回（`pele_app_save_block` 与 `src/preview/server.ts` `/api/save`）严格执行四道防线：1) `realpathSync` 根目录遏制（`403`）；2) 写入前 `renderDiagram()` 语法校验（`400`）；3) 16 位 SHA-256 乐观锁（`409 HASH_CONFLICT`）；4) EOL/缩进保留 + 同目录临时文件 `renameSync` 原子替换。

---

## 4. `scripts/build.mjs` 预构建产物一览

| 入口源码 | 输出产物 | 目标平台 / 格式 | 版权头与隔离约束 |
| :--- | :--- | :--- | :--- |
| `src/card/runtime.ts` | `dist/card-runtime.js` | Browser IIFE | `OWN_LICENSE_BANNER`（SPDX MIT） |
| `src/cli/index.ts` | `dist/cli.cjs` | Node 20 CJS | 首行 `#!/usr/bin/env node\n` + `BUNDLE_LICENSE_BANNER`；`external: ['./ai-cli.cjs']` |
| `src/mcp/index.ts` | `dist/mcp.cjs` | Node 20 CJS | `OWN_LICENSE_BANNER`（SPDX MIT） |
| `src/mcp/worker.ts` | `dist/mcp-worker.cjs` | Node 20 CJS | `BUNDLE_LICENSE_BANNER`（零网络 / 零 `@google/genai`） |
| `src/apps/card-app.ts` | `dist/ui/card.html` | 单文件 HTML | `UI_CARD_LICENSE_LINES`（`< 350 KiB` raw / `< 100 KiB` gzip，零 `pele`） |
| `src/apps/studio-app.ts` | `dist/ui/studio.html` | 单文件 HTML | `UI_PELE_LICENSE_LINES`（`< 1.8 MiB`） |
| `src/apps/file-viewer-app.ts` | `dist/ui/file-viewer.html` | 单文件 HTML | `UI_PELE_LICENSE_LINES`（`< 1.8 MiB`） |
| `src/ai/index.ts` | `dist/ai-cli.cjs` | Node 20 CJS | `BUNDLE_LICENSE_BANNER`（独立隔离，仅 `ai` 子命令懒加载） |
