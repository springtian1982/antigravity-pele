# 本地开发、测试与贡献指南

欢迎参与 **`pele-diagrams`**（原 `antigravity-pele` / `agy-pele`）的开发与改进！本文档说明如何搭建开发环境、运行全套自动化测试与 **D1–D6** 验证门禁，以及如何扩展新功能。

---

## 1. 开发环境准备

- **Node.js**：`>= 20.0.0`（开发与打包需完整 `npm`；推荐 Node 20 或 22 LTS）。
- **包管理器**：`npm`。
- **可选验证工具**：
  - `agy`（Google Antigravity CLI，用于执行 `npm run validate:staging` 严格插件规范检查）。
  - Playwright / 无头 Chromium（仅用于可选的 D6 视觉截图门禁 `scripts/visual-verify.mjs`；核心运行与单元测试零浏览器依赖）。

初始化本地开发依赖：

```bash
git clone https://github.com/springtian1982/antigravity-pele.git
cd antigravity-pele
npm install
```

---

## 2. 常用研发命令

| 命令 | 说明 |
| :--- | :--- |
| `npm run build` | 通过 `scripts/build.mjs` 编译全部单文件产物到 `dist/`（含 `dist/ui/*.html` 与隔离 `dist/ai-cli.cjs`） |
| `node scripts/build.mjs --require-ui` | 强校验三份 `dist/ui/*.html` 存在、非空且满足 ADR-009 体积预算 |
| `npm run typecheck` | 执行 `tsc --noEmit` 进行全量 TypeScript 严格类型检查 |
| `npm test` | 先构建产物，再经 `scripts/build-tests.mjs` 编译测试到 `.test-dist/` 并执行 `node --test` |
| `npm run validate:staging` | 按 `package.json` `files` 白名单构建干净暂存目录并运行 `agy plugin validate --strict --json` |
| `npm run install:global` | 运行 `scripts/install.mjs`，将当前代码库原位原子安装到本地插件与 CLI 目录 |

---

## 3. 测试体系概览（`node:test`，9 个测试文件 / 86 项用例）

| 测试文件 | 覆盖范围 |
| :--- | :--- |
| `tests/core.test.ts` | 33 类图谱渲染、CRLF/LF 行号偏移、`HashConflictError`、RFC-8089 URI、无 `100vh`/小字号断言、SPDX 与上游版权头检查 |
| `tests/cli.test.ts` | 真实子进程运行 `dist/cli.cjs`（`render`、`check --strict-mermaid`、`extract`、`upgrade-cards`） |
| `tests/wave1-foundation.test.ts` | 双清单字节一致、`mcp_config.json` `"pele"` 短键、`PLUGIN_DATA` / 草稿 / Blob、5 族 11 变体主题、`--format github-actions`、`hook post-edit` 与 CLI 等价性 |
| `tests/mcp-apps.test.ts` | SEP-1865 `ui://` 协商、能力降级、`>800 KiB` Blob 分块、`pele_app_*` 四道安全防线、`src/preview/server.ts` 安全校验、`serverInfo.version === '1.0.0'` |
| `tests/mcp-sidecar.test.ts` | MCP stdio 端到端链路与 `src/preview/server.ts` 内置预览服务 401/403/200/409 安全回归 |
| `tests/apps-bridge.test.ts` | `RpcQueue`（max 4 并发 + 去重）、`300ms` 草稿防抖、`<10ms` 高度计算、`src/apps/` 静态棘轮（零 `100vh`/`<12px`/`:root`/`localStorage`/CDN） |
| `tests/node-map.test.ts` | ES6 `Map`/`Set` AST 守卫、20 类图谱语义实体提取、`mountNodeInspector` 交互与 `global` 能力门禁 |
| `tests/ascii-renderer.test.ts` | CJK 宽字符对齐、纯 ASCII 模式、5 族图谱字符画、`kitty`/`iterm2` 优雅回退与 `--width` 夹紧 |
| `tests/ai-synergy.test.ts` | 本地 Mock HTTP 验证 `audit-drift`（`/v1beta/decisions`、`noul [0,1]`、`score` 双字段）、`from-image`（`/v1/interactions`、最多 2 轮修复、禁传废弃参数）、缺 Key 退出码 `2` 与 Key 脱敏 |

> 注：无头 Chromium 视觉验收脚本与夹具位于 `scripts/visual-verify.mjs` 与 `tests/visual/`（D6 门禁）。

---

## 4. 常见扩展方式

### 新增或修改 MCP 工具与 `ui://` 资源

1. 在 `src/mcp/schemas.ts`（保持零运行时导入）更新类型，在 `src/mcp/worker.ts` 注册工具 schema 与分发逻辑（内部 RPC 必须以 `pele_app_` 开头并在首句注明 `[App-Internal RPC — do not call directly from model]`）。
2. 如需修改协议版本或握手路由，同步更新 `src/mcp/index.ts`。
3. 同步更新 `rules/AGENTS.md`、`skills/pele-mermaid/SKILL.md` 与对应 `tests/mcp-apps.test.ts` / `tests/mcp-sidecar.test.ts` 断言。

### 扩展主题色板

1. 在 `src/core/palette.ts` 新增常量与 `normalizeThemeMode()` 归一化分支。
2. 确保全部 `--pele-*` 变量封装在容器选择器内，**绝不**写入 `:root`。
3. 同步更新 `src/cli/index.ts` 与 `src/preview/server.ts` 中的主题列表。

### 新增或调整 CLI / AI 子命令

- **离线核心命令**：在 `src/cli/index.ts` 实现并补充 `tests/cli.test.ts`。
- **可选 BYOK 命令**：严格放在 `src/ai/` 下并通过 `dist/ai-cli.cjs` 懒加载，严禁在核心产物中引入 `@google/genai` 或网络调用，并补充 Mock HTTP 契约测试到 `tests/ai-synergy.test.ts`。

---

## 5. 提交 PR 前的强制门禁

由于仓库同时分发开箱即用的预构建产物（`dist/` 与 `dist/ui/`），提交前请务必确认以下门禁全部通过：

```bash
# 1. 类型检查
npm run typecheck

# 2. 强校验构建并运行全量测试（当前基线：86/86 pass）
node scripts/build.mjs --require-ui && npm test

# 3. 检查全仓 Markdown/Mermaid 文档（必须 0 error, 0 warning）
node dist/cli.cjs check . --strict-mermaid --format github-actions

# 4. Antigravity 插件暂存态严格校验（agents: 1, sidecars: 0, hooks: 0, findings: []）
npm run validate:staging

# 5. D4 核心产物零污染检查（不得出现 AI SDK / 外网 API / sidecar_sdk）
! grep -rnE "@google/genai|generativelanguage\.googleapis\.com|/v1beta/decisions|/v1/interactions|PELE_GEMINI_API_BASE|sidecar_sdk" dist/cli.cjs dist/mcp.cjs dist/mcp-worker.cjs dist/card-runtime.js dist/ui/
```

> **重要提醒**：
> - 修改 `src/` 后请务必重新执行 `npm run build`（或 `npm test`），确保提交的 `dist/` 产物与源码一致。
> - 保持 `.antigravity-plugin/plugin.json` 与根 `plugin.json` 字节完全一致（`scripts/validate-staging.mjs` 会强制校验）。
> - 在仓库 `.md` 文件的 ```` ```mermaid ```` 代码块中请**仅使用标准 Mermaid 12.1 语法**；10 种 Pele 专属扩展类型请使用 ```` ```mmd ```` 围栏，且切勿在 `sequenceDiagram` 消息文本中出现裸 `;`。

---

## 6. 开源协议

向本项目提交贡献即表示你同意你的贡献将在项目的 **[MIT License](../../LICENSE)** 下发布，并保留原作者版权声明（`Copyright (c) 2026 springtian <springtian@gmail.com>`）。
