# 架构与执行决策日志（ADR Ledger）

> **文档角色**：`pele-diagrams`（原 `antigravity-pele`）演进过程中的唯一权威决策账本（Architecture Decision Record Ledger）。  
> **维护规则**：凡涉及跨模块契约变更、命名/兼容性取舍、宿主限制绕行策略或与上游蓝图存在实测差异的决策，必须追加 `ADR-XXX` 并附真实命令输出或代码证据；**严禁伪造验证结果或 Commit SHA**。  
> **关联文档**：[总实施计划](00_MASTER_IMPLEMENTATION_PLAN.md) · [高频陷阱与反模式反思录](RECURRING_ERROR_REFLECTIONS.md)

---

## 决策总览表

| ADR 编号 | 日期 | 状态 | 决策主题 | 影响阶段 | 关键权衡一句话结论 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **ADR-001** | 2026-12-19 | 已采纳 | 插件规范身份更名为 `pele-diagrams` / `Pele Diagrams` 并保留向后兼容别名 | P1, P2, P5 | 满足 Marketplace 品牌前缀红线并缩短 MCP 工具前缀至 23 字符，同时保留 `agy-pele` 与 `pele_open_in_studio` |
| **ADR-002** | 2026-12-19 | 已采纳（P1 已实测收敛） | 仓内贡献者上下文（根 `AGENTS.md` + `.agents/rules/*.md`）与终端用户插件规则（`rules/AGENTS.md`）物理分离 | M1.1, P1, P5 | `.antigravity-plugin/plugin.json` 优先并遮蔽根 `plugin.json`（`agentPluginsSpec: false`）；`mcp_config.json` 38 字符告警已消除；`validate-staging.mjs` 断言字节一致后省略重复根 `plugin.json` 实现 0 告警通过 |
| **ADR-003** | 2026-12-19 | 已采纳 | 插件根目录默认不携带活跃 Shell `hooks.json`，改为 `templates/` 可选模板与 CLI 子命令 | P1, P5 | 规避 Antigravity `v2.42.0` 的 `Needs review` 安全徽章与命令确认弹窗，保留按需工作区接入能力 |
| **ADR-004** | 2026-12-19 | 已采纳 | 核心渲染链路保持零 API Key 离线确定性；可选 AI 能力隔离至懒加载 `dist/ai-cli.cjs` | P1, P2, P5 | 使用 Node 20 原生 `fetch` + `Api-Revision: 2026-05-20`，严禁将 `@google/genai` 打入核心产物 |
| **ADR-005** | 2026-12-19 | 已采纳 | 引入 `@modelcontextprotocol/ext-apps` 落地 SEP-1865 MCP Apps，退役常驻 `sidecar_sdk` 守护进程 | P2, P3, P5 | `aux_pane`/`global`/`file` 替代常驻 Sidecar，`src/preview/server.ts` 仅服务 `agy-pele preview --watch` |
| **ADR-006** | 2026-12-19 | 已采纳（P5 已执行，见 ADR-012） | `sidecars/pele_studio/` 与 `src/sidecar/` 分期物理删除：P2 抽离，P5 经 D6 验收后正式移除并更新 `tests/core.test.ts` | P2, P3, P5 | 保障 Waves 1–3 期间 `tests/core.test.ts` L227–228 版权断言零修改全绿；P5 切换至 `dist/ui/*.html` + `dist/ai-cli.cjs` 不降强度 |
| **ADR-007** | 2026-12-19 | 已采纳 | 冻结 M1.2 实测发现的 P1–P4 跨计划契约差异（7 项 Delta） | P1, P2, P3, P4 | 原生 `data-id`、`sourceFile`↔`filePath`、零 `zod` `card.html`、`pele_open_in_studio` 分发别名、`maxHeight=10000`、`maxWidth=80`、`serverInfo` 延后 P2 |
| **ADR-008** | 2026-12-19 | 已采纳 | Wave 1 实测决策：`hook post-edit` 冷启动延迟、`writeBlob` 显式清理与 `build.mjs` 润色延后 P2 | P1, P2 | 接受 `214–233ms` 子进程墙钟（相对 `2.94ms` 进程内渲染）并将测试上限放宽至 `<500ms`；`writeBlob` 需显式调 `pruneBlobs()`；`build.mjs` 润色移交 P2 |
| **ADR-009** | 2026-12-19 | 已采纳 | 修订 `dist/ui/card.html` 体积预算为 `< 350 KiB` 原始 / `< 100 KiB` gzip，统一打包官方 `@modelcontextprotocol/ext-apps@2.2.0` | P2, P3, P5 | 遵循官方指引不手写 `postMessage` 桥接；全量 `ui://` 仍远低于 `10 MiB` 上限（`~3%`）；局部修订 ADR-005 与 ADR-007 第 3 条 |
| **ADR-010** | 2026-12-19 | 已采纳 | Wave 2 测试契约迁移、`SEC-01`/`SEC-02` 根目录夹紧策略与 `buildUiApps()` 注入/SPDX 规则 | P2, P3, P5 | 更新 `mcp-sidecar.test.ts` 协议断言同时 100% 保留 `401`/`403`/`200`/`409`；会话根目录非空时强夹紧并兼容空根 CLI；`replace()` 函数替换防 `$'` 展开且 SPDX 置 DOCTYPE 后 |
| **ADR-011** | 2026-12-19 | 已采纳 | Wave 3 规范导出名定稿、`studio-app` 行号偏移派生、`card-app` 零引擎耦合与 `NB-1` 死区备忘 | P4, P5 | 确立 `renderAsciiDiagram`（`mode`）与 `renderTerminalGraphic` 为规范导出；`studio-app` 从 `subtitle`/`SaveBlockResponse.codeStartLine` 派生 `lineOffset` 保 `StudioTreeItem` 冻结；`card-app` 仅依赖服务端 `entityMap` |
| **ADR-012** | 2026-12-19 | 已采纳 | Wave 4.2 `v1.0.0`/退役测试演进、`install.mjs` 清理与 D6 视觉缺陷闭环修复（含 `NB-1` 对齐） | P5, Phase 5 | 同步 `1.0.0` 版本与 `tests/core.test.ts` 分组版权检查（零弱化），清理遗留 `sidecars/`，修复 4 项干跑真实视觉缺陷并对齐 `5.0px` 死区边界 |

---

## ADR-001：规范插件身份 `pele-diagrams` / `Pele Diagrams` 与向后兼容策略

- **状态**：已采纳（2026-12-19）
- **背景**：
  1. 现有 `plugin.json` 使用 `name: "antigravity-pele"`、`displayName: "Antigravity Pele"`，`mcp_config.json` 使用服务键 `"antigravity-pele"`。
  2. Antigravity 官方 Marketplace 规范严禁插件 `name` / `displayName` 以 `"Antigravity"`、`"Gemini"`、`"Claude"` 或 `"Cursor"` 开头。
  3. 2026-12-19 基线实测还发现：`agy plugin validate .` 对 `mcp_config.json` 发出 **38 字符工具名前缀警告**（`mcp_antigravity-pele_antigravity-pele_`），导致超过 26 字符的工具名无法加载（参见 ADR-002 实测输出）。
- **决策**：
  1. 在 P1 将规范插件身份切换为 `name: "pele-diagrams"`、`displayName: "Pele Diagrams"`，并迁入权威清单 `.antigravity-plugin/plugin.json`（同步根 `plugin.json` 兼容旧加载器）。
  2. 将 `mcp_config.json` 服务键由 `"antigravity-pele"` 缩短为 `"pele"`，并将路径改为 `"${PLUGIN_ROOT}/dist/mcp.cjs"`（前缀缩短为 `mcp_pele-diagrams_pele_` = **23 字符**，为最长工具名 `pele_render_artifact_svg` [24 字符] 预留充足余量，彻底消除 64 字符上限警告）。
  3. 保留完整向后兼容面：`package.json` 同时导出双 `bin`（`pele-diagrams` 与 `agy-pele`）；保留 `bin/agy-pele*` 启动垫片；保留工具别名 `pele_open_in_studio`；`src/core/platform.ts` 对旧目录 `sidecar_data/antigravity-pele/pele_studio/focus.json` 提供只读一次性迁移回退。
- **后果与验证**：
  - 正面：同时满足 Marketplace 命名合规、消除 MCP 工具名前缀警告、支持 `npx -y pele-diagrams mcp` 跨宿主零安装分发。
  - 代价：升级文档需说明从 `antigravity-pele` 迁至 `pele-diagrams` 的平滑步骤，并保留旧别名回归测试（D2/D3 门禁）。

---

## ADR-002：分离贡献者上下文（根 `AGENTS.md` + `.agents/rules/`）与插件规则（`rules/AGENTS.md`）

- **状态**：已采纳（2026-12-19，P1 已实测收敛）
- **背景**：
  - 本仓库既是 **开发源代码仓库**（需要 Antigravity 2.0 三层贡献者治理上下文：根 `AGENTS.md` + `.agents/rules/*.md`），其根目录同时又是 **Antigravity 插件清单目录**（终端用户安装后加载 `rules/AGENTS.md`）。
  - 二者职责绝不能混淆：根 `AGENTS.md` 与 `.agents/rules/*.md` 约束的是**修改本仓库的贡献者/Agent**；`rules/AGENTS.md` 约束的是**安装了本插件的终端用户会话**。
- **决策**：
  - 在仓库根目录创建 `AGENTS.md` 与 `.agents/rules/01-core-and-theme-invariants.md`、`02-mcp-apps-and-ui-guardrails.md`、`03-atomic-flow-and-governance.md`（每份严格 `< 9,000` 字节 UTF-8，禁止内联 `@[label](path)` 展开），绝不写入或混入 `rules/AGENTS.md`。
- **实测证据（2026-12-19，本机 `agy plugin validate` 真实输出）**：

### A. 创建 `AGENTS.md` 与 `.agents/` **之前**的基线输出

命令：`agy plugin validate .` / `agy plugin validate --strict --json .`

```text
Validating antigravity-pele (plugin.json)

  ⚠ mcp_config.json: server "antigravity-pele": tools with names longer than 26 characters won't load: their names start with "mcp_antigravity-pele_antigravity-pele_" (38 characters), and a tool name can have at most 64. Shorten the plugin or server name

  skills 1 · agents 0 · rules 1 · hooks 0 · mcpServers 1 · sidecars 1 · themes 0

✔ Validation passed with 1 warning
```

```json
{
  "dir": ".",
  "manifest": "plugin.json",
  "name": "antigravity-pele",
  "agentPluginsSpec": false,
  "components": {
    "agents": 0,
    "hooks": 0,
    "mcpServers": 1,
    "rules": 1,
    "sidecars": 1,
    "skills": 1,
    "themes": 0
  },
  "findings": [
    {
      "severity": "warning",
      "file": "mcp_config.json",
      "message": "server \"antigravity-pele\": tools with names longer than 26 characters won't load: their names start with \"mcp_antigravity-pele_antigravity-pele_\" (38 characters), and a tool name can have at most 64. Shorten the plugin or server name"
    }
  ]
}
Error: validation failed in strict mode: 1 warning
```

> **事实核对说明**：此前 [生态调研文档](ecosystem-analysis-and-proposals.md) 第 44 行曾记述“基线 `agy plugin validate --strict` 零错误通过”，本次实测证实基线已存在 1 条 `mcp_config.json` 前缀超长警告，在 `--strict` 模式下返回退出码 `1`（由 ADR-001 在 P1 彻底修复）。该勘误已于 M1.3a 同步回写至 `ecosystem-analysis-and-proposals.md` 第 44 行。

### B. 创建 `AGENTS.md` 与 `.agents/rules/*.md` **之后**的实测输出

字节数检查（`wc -c AGENTS.md .agents/rules/*.md`）：

```text
 5426 AGENTS.md
 5145 .agents/rules/01-core-and-theme-invariants.md
 5321 .agents/rules/02-mcp-apps-and-ui-guardrails.md
 4519 .agents/rules/03-atomic-flow-and-governance.md
20411 total
```

`agy plugin validate .`（退出码 `0`）：

```text
Validating antigravity-pele (plugin.json)

  ⚠ AGENTS.md: never loaded: plugins load rules only from rules/. Move it to rules/AGENTS.md
  ⚠ mcp_config.json: server "antigravity-pele": tools with names longer than 26 characters won't load: their names start with "mcp_antigravity-pele_antigravity-pele_" (38 characters), and a tool name can have at most 64. Shorten the plugin or server name

  skills 1 · agents 0 · rules 1 · hooks 0 · mcpServers 1 · sidecars 1 · themes 0

✔ Validation passed with 2 warnings
```

`agy plugin validate --strict --json .`（退出码 `1`）：

```json
{
  "dir": ".",
  "manifest": "plugin.json",
  "name": "antigravity-pele",
  "agentPluginsSpec": false,
  "components": {
    "agents": 0,
    "hooks": 0,
    "mcpServers": 1,
    "rules": 1,
    "sidecars": 1,
    "skills": 1,
    "themes": 0
  },
  "findings": [
    {
      "severity": "warning",
      "file": "AGENTS.md",
      "message": "never loaded: plugins load rules only from rules/. Move it to rules/AGENTS.md"
    },
    {
      "severity": "warning",
      "file": "mcp_config.json",
      "message": "server \"antigravity-pele\": tools with names longer than 26 characters won't load: their names start with \"mcp_antigravity-pele_antigravity-pele_\" (38 characters), and a tool name can have at most 64. Shorten the plugin or server name"
    }
  ]
}
Error: validation failed in strict mode: 2 warnings
```

### C. 关键发现与 P1 / P5 后续收敛选项

1. **已验证正面结论**：`.agents/rules/*.md` **零警告**，`components.rules` 保持为 `1`（仅加载 `rules/AGENTS.md`），说明插件验证器不会误将 `.agents/rules/` 当作插件规则加载。
2. **已验证摩擦点**：根 `AGENTS.md` 在插件验证器眼中被视为“永远不会被加载的插件规则文件”，触发 `warning` 并使 `agy plugin validate --strict --json .` 返回 `EXIT=1`。
3. **待 P1 实施时与 `architecture-planner` 拍板的收敛方案**：
   - **方案 A（推荐）**：保留根 `AGENTS.md` 供仓库开发会话读取；同时在发布/CI 脚本中按 `package.json` `files` 白名单构建干净的待发布插件暂存目录（天然排除根 `AGENTS.md` 与 `.agents/`），对该暂存目录执行 `agy plugin validate --strict --json <staging-dir>` 实现 0 Warning 门禁。
   - **方案 B**：实测 P1 引入 `.antigravity-plugin/plugin.json` 后 `agy plugin validate` 的扫描边界是否发生变化；若仍警告，则维持方案 A。
   - **方案 C（备选）**：仅当 Marketplace 直接校验 Git 仓库根目录且强制 0 Warning 时，评估是否迁至 `.agents/CONTRIBUTING_AGENT.md` 并确认 IDE 加载行为（不推荐无实测前提前迁移）。

### D. P1 双清单与暂存态 `--strict` 实测收敛结论（2026-12-19）

- **仓库根目录 `agy plugin validate --json .`（exit `0`）**：
  - `mcp_config.json` 原 38 字符工具名前缀超长告警 **已彻底消除**（前缀已缩短为 `"pele"` 短键 + `"pele-diagrams"`）。
  - `agentPluginsSpec: false`。
  - `.antigravity-plugin/plugin.json` 优先级高于并遮蔽（shadow）根 `plugin.json`。
  - 根目录剩余 2 条预期告警：
    1. `AGENTS.md` never loaded（贡献者文档不作为插件规则加载）；
    2. `plugin.json` ignored because `.antigravity-plugin/plugin.json` takes precedence。
- **暂存目录 `node scripts/validate-staging.mjs`（exit `0`）**：
  - 断言根 `plugin.json` 与 `.antigravity-plugin/plugin.json` 字节完全一致后，在暂存目录中**省略重复的根 `plugin.json`**（见 [P-008](RECURRING_ERROR_REFLECTIONS.md)），并天然排除根 `AGENTS.md` 与 `.agents/`。
  - 实测输出：`manifest: ".antigravity-plugin/plugin.json"`，`name: "pele-diagrams"`，`components.hooks: 0`，`"findings": []`（实现 0 Error / 0 Warning 严格门禁）。
- **最终口径**：保留方案 A（发布/CI 门禁走 `scripts/validate-staging.mjs`），仓库内维持根 `AGENTS.md` + `.agents/rules/*.md` 与 `rules/AGENTS.md` 物理隔离，并维持双清单字节同步（供旧加载器兜底）。

---

## ADR-003：插件根目录不捆绑活跃 Shell `hooks.json`

- **状态**：已采纳（2026-12-19）
- **背景**：Antigravity `v2.42.0` 对包含本地 Shell `hooks.json` 的插件显示 `Needs review` 安全徽章，并在启用前弹出命令确认框，显著损害安装体验。
- **决策**：
  1. 插件发行包根目录（及 `package.json` `files` 白名单）**不携带默认活跃的 `hooks.json`**。
  2. 提供极速单文件 CLI 子命令 `agy-pele hook post-edit <file>`（目标 `<5ms`，忽略非 `.md`/`.mmd`/`.mermaid` 文件）以及 `--format github-actions` CI 注解输出。
  3. 在 `templates/` 下提供三个零配置可选模板：`templates/workspace-hooks.json`、`templates/github-actions-pele-check.yml`、`templates/pre-commit-pele-check.sh`，由团队自行按需复制到业务仓库。
- **后果与验证**：
  - 安装插件零安全拦截弹窗；P1 通过 `agy plugin validate` 确认 `components.hooks === 0`。

---

## ADR-004：零 API Key 离线内核与懒加载隔离 `dist/ai-cli.cjs`

- **状态**：已采纳（2026-12-19）
- **背景**：本项目核心竞争力为“零依赖、`<1ms`、100% 离线、零浏览器、零 API Key”。同时提议 4 希望集成 `gemini-decision-2` 架构腐化审计与 `gemini-4-*` 白板图转 Mermaid 能力。
- **决策**：
  1. 所有核心产物（`dist/cli.cjs`、`dist/mcp.cjs`、`dist/mcp-worker.cjs`、`dist/card-runtime.js`、`dist/ui/*.html`）**严禁引入 `@google/genai`、网络请求或 API Key 依赖**。
  2. 将可选 BYOK 能力完全隔离在 `src/ai/`，单独构建为 `dist/ai-cli.cjs`，仅在用户显式运行 `agy-pele ai <subcommand>` 且配置 `GEMINI_API_KEY` 时按需 `require`/懒加载。
  3. 底层直接基于 Node.js 20+ 原生 `fetch` 调用官方 REST 接口并固定请求头 `Api-Revision: 2026-05-20`，零额外运行时依赖。
  4. 代码库测绘 Subagent（`agents/pele-architect.md`）作为宿主原生零 Key 组件捆绑（适配 `Gemini Helium` / `Gemini 4 Hydrogen`）。
- **后果与验证**：
  - D4 零残留棘轮检查核心产物零 `@google/genai` 与零外网 URL；P5 Mock HTTP 契约测试验证 `Decisions API` 与 `Interactions API` 请求头与无废弃字段（禁止 `temperature`/`top_p`/`top_k`/`thinking_budget`）。

---

## ADR-005：采用 `@modelcontextprotocol/ext-apps`（目标 `v2.2.0`）落地 SEP-1865 MCP Apps 并退役 `sidecar_sdk`

- **状态**：已采纳（2026-12-19）
- **背景**：`v0.1.0` 依赖 `<agent-embed>`（约 `500px` 裁切、在 `brain/` 写入大量 `pele-*.html` 文件）和专有 `sidecar_sdk` 常驻 HTTP 守护进程，无法跨 MCP 宿主复用。
- **决策**：
  1. 在 P2/P3 引入 `@modelcontextprotocol/ext-apps`（规划目标版本 **`v2.2.0`**；安装时须在 `package.json` / lockfile 中核实最新精确兼容版本并回填本 ADR）作为构建期依赖，由 `esbuild` 打包为三个零外链单文件资源：`dist/ui/card.html`（`< 150 KiB`）、`dist/ui/studio.html`（`< 1.8 MiB`）与 `dist/ui/file-viewer.html`（`< 1.8 MiB`）。
  2. `pele_render_card` 仅声明内联 `ui://pele/card.html` 并设 `scrollable: false` 解锁 `10,000px`，不再附带 `aux_pane`/`global`；`pele_open_studio` 绑定 `aux_pane`（`hideFloatingComposer: true`）与 `global`；`pele_file_viewer` 绑定 `file`（`.mmd`/`.mermaid`）。
  3. 切换验收通过后，从插件包移除 `sidecars/pele_studio/` 与 `sidecar_sdk` 依赖；本地浏览器热重载预览能力完整抽离保留于 `src/preview/server.ts`，专供 `agy-pele preview --watch` 使用。
  4. 保留 `src/core/upgrader.ts` 与 `agy-pele upgrade-cards` 作为历史旧会话只读升级维护工具。
- **后果与验证**：
  - 一套内核同时服务 Antigravity、Claude Desktop、VS Code Copilot、Goose 与 `agy` CLI；P2 通过 D2 差分测试验证 `src/preview/server.ts` 行为等价性，P5/D4 棘轮确认最终插件包零 `sidecar_sdk` 残留。

---

## ADR-006：`sidecars/pele_studio/` 与 `src/sidecar/` 分期物理退役（P2 抽离 → P5 删除）

- **状态**：已采纳（2026-12-19）
- **背景**：
  - 既有未修改回归测试 `tests/core.test.ts` 第 227–228 行硬断言 `sidecars/pele_studio/dist/server.mjs` 与 `sidecars/pele_studio/dist/ui.js` 包含 `SPDX-License-Identifier: MIT`、`springtian <springtian@gmail.com>`、`kepano`、`Lucide Icons`。
  - 同时，P2（Wave 2A）抽离 `src/preview/server.ts` 时，P3（Wave 2B）新前端 `dist/ui/*.html` 尚未通过 D6 无头 Chromium 视觉验收及 Antigravity 实机 `aux_pane`/`global`/`file` 验证。
- **决策**：
  1. **Wave 1（P1）– Wave 3（P4）过渡期**：保留 `sidecars/pele_studio/` 与 `src/sidecar/` 目录及构建输出，确保 `tests/core.test.ts` L227–228 在 Waves 1–3 全程 **零修改通过 D3 回归**；同时 P2 将 `src/cli/index.ts` 与 `tests/mcp-sidecar.test.ts` 的预览服务器引用切换至零 `sidecar_sdk` 的 `src/preview/server.ts`，并验证 `dist/cli.cjs`、`dist/mcp.cjs`、`dist/mcp-worker.cjs` 零 `sidecar_sdk` 依赖。
  2. **Wave 4（P5）正式退役**：在 P3 完成 D6 验收且 `agy-pele preview --watch` 静态资产源与 `sidecars/pele_studio/` 解耦后，按 [P2 §2.8](plans/P2_Wave2A_MCP_Apps_Backend_and_Preview.md) 检查表正式删除 `sidecars/pele_studio/` 与 `src/sidecar/`，从 `scripts/build.mjs` / `scripts/install.mjs` / `package.json` 移除 `sidecars` 项。
  3. **版权断言等价演进（严禁弱化）**：在 P5 同步将 `tests/core.test.ts` L227–228 断言目标列表从退役的 `sidecars/pele_studio/dist/{server.mjs,ui.js}` 替换为 `dist/ui/{card,studio,file-viewer}.html` 与 `dist/ai-cli.cjs`（保持 `SPDX-License-Identifier: MIT`、`springtian`、`kepano`、`Lucide Icons` 全部强检查），并通过 D4 棘轮确认全仓发布包零 `sidecar_sdk` 残留。
- **后果与验证**：
  - Waves 1–3 零回归冲突、可随时安全回滚；P5 收口后彻底摆脱 `sidecar_sdk` 专有守护进程依赖。

---

## ADR-007：冻结 M1.2 实测发现的 P1–P4 跨计划契约差异（Cross-Plan Contract Deltas）

- **状态**：已采纳（2026-12-19，经 P1–P5 规划阶段源码/运行时核验冻结）
- **背景**：M1.2 撰写 [P1–P5 Dossier](00_MASTER_IMPLEMENTATION_PLAN.md) 并实测 `pele@1.13.0`、`@modelcontextprotocol/ext-apps@2.2.0` 与现有测试断言时，发现 **7 项**与早期蓝图草案存在精确差异的工程边界，须统一冻结以防后续多 Subagent 接线冲突。
- **决策（7 项已冻结差异）**：
  1. **原生 SVG `data-id`（替代自定义 `data-pele-entity-id`）**：实测 `pele@1.13.0` 在 20 类已探测图谱中的 19 类已原生输出 `data-id`（`xychart` 无 `data-id` → `entities: []` 优雅禁用）。因此 `src/core/node-map.ts` 直接复用原生 `data-id` 而不篡改 SVG；悬停/选中态统一由 `node-inspector.ts` 切换 `data-pele-hover="true"` / `data-pele-selected="true"`；拾取逻辑排除 `g.pele-edge` 与 `g.pele-edge-label`，并用 `querySelectorAll(svgSelector)` 同步高亮 `sequenceDiagram` 顶底 `.pele-actor-footer` 成对节点。
  2. **`sourceFile` ↔ `filePath` 显式字段映射**：`pele_render_card` `structuredContent` 保留蓝图字段 `sourceFile`，`DiagramEntityMap` 保留蓝图字段 `filePath`，在 `worker.ts` 与 `card-app.ts` 接线处显式映射 `entityMap.filePath = structuredContent.sourceFile`。
  3. **零依赖 `@standard-schema/spec` 校验器（`zod` 仅限 `devDependencies`）**：`@modelcontextprotocol/ext-apps@2.2.0` 的 `app.request(req, resultSchema)` 要求传入符合 `@standard-schema/spec` 的第 2 参数且声明 `peerDependencies.zod: ^4.2.0`。为守住 `dist/ui/card.html < 150 KiB` 预算，`zod` 仅加入 `devDependencies`；`src/apps/bridge.ts` 提供零依赖透传校验器 `createPassthroughSchema<T>()`，`InspectorAppClient.request?` 同步接收可选 `schema?: unknown`。
  4. **`pele_open_in_studio` 仅作分发别名**：为避免 Antigravity `+` 菜单出现双份“Pele Studio”，`pele_open_in_studio` **不列入** `tools/list` 且**不注册**重复 `entrypoints`，仅在 `src/mcp/worker.ts` `handleToolCall()` 中路由分发至 `pele_open_studio`（兼容旧调用方）。
  5. **`maxHeight` 双轨上限（MCP Apps `10000` vs 传统 `card.ts` `4000`）**：MCP Apps `pele_render_card` 因资源设 `scrollable: false`，`structuredContent.maxHeight` 默认改为 `10000`（夹紧 `[200, 10000]`）；而 `src/core/card.ts`（服务 `upgrade-cards` 与 CLI `render -f html`）保留既有 `[200, 4000]` 向后兼容行为不变。
  6. **`ascii-renderer.ts` 默认宽度 `maxWidth = 80`**：相较设计蓝图 §4.1 表格所述 `100`，统一将 `renderDiagramAscii()` 与 CLI `render -f ascii|unicode` 默认列宽定为 **`80`**（匹配 SSH / CI / POSIX 默认终端基准与 Wave 3 快照门禁），仍支持 `--width <n>` 配置 `100` 等任意值（最小夹紧 `32`）。
  7. **P1 暂缓修改 `src/mcp/index.ts` 的 `serverInfo.name`**：既有回归测试 `tests/mcp-sidecar.test.ts:45` 硬断言 `serverInfo.name === 'antigravity-pele'`。为保持 Wave 1（P1）边界正交且既有 D3 测试零修改全绿，P1 不触碰 `src/mcp/index.ts` / `worker.ts`；`serverInfo.name`（→ `'pele-diagrams'`）延后至 P2 随 MCP Apps 握手改造并入账执行（P5 再升至 `'1.0.0'`）。
- **M1.3c 审计收敛补记（已闭环 4 项契约一致性修复）**：
  1. **`PelePreferences` 全量对齐**：P1 `§2.2` 已由 `StudioPreferences` 重命名为 `PelePreferences`，与 P2/P3 逐字段完全一致（`schemaVersion`, `theme`, `heightMode`, `fixedHeight?`, `maxHeight=10000`, `pngScale`, `inspectorEnabled`, `sidebarCollapsed`, `updatedAt`；CLI/独立默认 `'flexoki'`，MCP Apps `hostSupportsUi === true` 时默认 `'host'`）。
  2. **草稿/Blob 常量单一来源**：P1 `§2.2` 已与 P2 统一为 `DRAFT_KEY_HEX_RE = /^[0-9a-f]{16}$/`（`<draftKey>.mmd` + `<draftKey>.meta.json`）、`BLOB_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/`、`DEFAULT_BLOB_LIMITS = { maxFiles: 50, maxTotalBytes: 100 MiB, maxAgeMs: 7d }`，并明确要求 P2 `src/preview/studio-ops.ts` 直接复用 `src/core/studio-store.ts` helper 而不重复实现。
  3. **`host` 危险语义变量链对齐**：P1 `§2.3` 与 P3 `§2.4` 统一为 `var(--color-text-danger, var(--destructive, #af3029))`（兼容 SEP-1865 `--color-text-danger` 与传统 Tailwind `--destructive`）。
  4. **P5 `src/preview/server.ts` 退役解耦锁**：已将 `src/preview/server.ts` 显式纳入 P5 子锁 `5B`，确保在删除 `sidecars/pele_studio/` 与 `src/sidecar/` 前解除对旧静态资产目录的依赖。
- **后果与验证**：
  - 彻底消除 P1→P2→P3→P4 多角色并行实施时的字段名、打包体积、菜单重复与回归测试冲突。

---

## ADR-008：Wave 1 实测决策（`hook post-edit` 冷启动延迟、`writeBlob` 显式清理与 `build.mjs` 润色延后 P2）

- **状态**：已采纳（2026-12-19）
- **背景**：Wave 1（`P1`）实现与独立 QA 审计期间，实测暴露了 3 项与早期纸面设计预期存在工程差异的非阻塞事项（另有一项 `src/cli/index.ts` 与 `src/core/checker.ts` 去重建议）。
- **决策**：
  1. **接受 `hook post-edit` Node 子进程冷启动延迟（`~215–250ms`）**：因 `dist/cli.cjs`（`1,105,218 B`）顶层静态加载 `pele` 引擎，子进程墙钟远高于进程内热态解析。接受该延迟作为单体零依赖 CLI 的合理权衡，将 `tests/wave1-foundation.test.ts:426` 阈值从 `<100ms` 放宽至 `<500ms`，并在文档与模板说明中建议工作区 Hook 前置 Shell 扩展名预过滤（避免非 Markdown/Mermaid 文件拉起 Node，参见 [P-007](RECURRING_ERROR_REFLECTIONS.md)）。
  2. **`writeBlob` 保持显式 `pruneBlobs()` 调用契约**：不在每次 `writeBlob()` 时隐式遍历清理 `blobs/` 目录，由调用方按策略显式调用 `pruneBlobs()`，避免写放大与隐式副作用。
  3. **`scripts/build.mjs` banner/chmod 润色延后至 `P2`**：Wave 1 已满足 `tests/core.test.ts` SPDX / 上游版权头与 shebang 全部断言，将非阻塞的打包 banner/chmod 细节润色并入 Wave 2（`P2`）构建管线调整中一并完成。
  4. **非阻塞代码去重备忘**：`src/cli/index.ts` 中的 `validateSingleFileDirect` 与 `src/core/checker.ts` 存在部分逻辑重复，记录为后续按需重构项（不在 P1 末尾扩大改动面）。
- **实测证据 / 验证门禁**：
  - 延迟实测：裸 `node -e 0` 中位 `75.1ms`；`node dist/cli.cjs` 加载 `238.9ms`；`hook post-edit` 中位 `214–233ms`；进程内热态 `pele.render()` `2.94ms`。
  - 验证结果：`npm run typecheck` exit `0`；`npm test` `15/15 pass`（`4574.185575ms`，QA 复跑 `5264.76ms`）；`node scripts/validate-staging.mjs` exit `0`（`"findings": []`）。
- **影响阶段与后续动作**：关联 [P1 Dossier](plans/P1_Wave1_Foundation_Compliance_Themes_CI.md) §5 与 [P2 Dossier](plans/P2_Wave2A_MCP_Apps_Backend_and_Preview.md)（承接 `scripts/build.mjs` 润色与显式 `pruneBlobs()` 调用点）。

---

## ADR-009：修订 `dist/ui/card.html` 体积预算并统一采用官方 `@modelcontextprotocol/ext-apps@2.2.0` SDK

- **状态**：已采纳（2026-12-19；局部修订 ADR-005 中 `card.html < 150 KiB` 预算条款与 ADR-007 第 3 条的零 `zod` 打包约束）
- **背景**：
  - 此前蓝图与 ADR-005 将 `dist/ui/card.html` 体积上限设定为 `< 150 KiB`（原始未压缩），ADR-007 第 3 条亦尝试通过仅将 `zod` 置于 `devDependencies` 来压低体积。
  - Stage 2.0（`fb9a5409`）实测发现，官方 `@modelcontextprotocol/ext-apps@2.2.0` 的运行时依赖链（含 `zod@4.6.7` 与 `@modelcontextprotocol/client@2.6.0`）压缩后已超过 `225–258 KiB`，在 `< 150 KiB` 硬上限下无法直接打包官方 SDK。
- **实测证据（Stage 2.0 `fb9a5409`）**：
  - `@modelcontextprotocol/ext-apps/app-with-deps`：`257,832 B`（esbuild minified，gzipped **`70,866 B`**；发行包原文件 `264,627 B`）。
  - `@modelcontextprotocol/ext-apps`（`.` 入口）：`225,382 B` minified，其中：
    - `@modelcontextprotocol/client@2.6.0`：`74,703 B`
    - `ext-apps/app.js`：`36,013 B`
    - `@modelcontextprotocol/core@2.6.0`：`12,483 B`
    - `zod@4.6.7`：`~90+ KiB`
  - API 兼容性核查：`ext-apps@2.2.0` 中 `on*` 属性赋值器（`ontoolinput`、`ontoolresult`、`onhostcontextchanged`）仍继续导出，但已标注 `@deprecated Use addEventListener(...) instead`。
  - Schema 与合规核查：`src/mcp/schemas.ts` 保持零运行时导入（`inputs: ['src/mcp/schemas.ts']`）；全部 10 个规范工具完整名长度落在 `39..47 <= 64` 字符区间；`THIRD_PARTY_NOTICES.md` 已记录 `@modelcontextprotocol/ext-apps@2.2.0`、`@standard-schema/spec@1.1.0` 与 `zod@4.6.7`。
- **备选方案与权衡**：
  - **方案 A（放弃）**：手写精简 `postMessage` 协议桥接以满足 `< 150 KiB` 原始上限。违背官方 `mcp-app-development` 指导原则（"Don't hand-write the `postMessage` bridge"），且增加 SEP-1865 协议漂移与维护风险。
  - **方案 B（采纳）**：统一将官方 `@modelcontextprotocol/ext-apps@2.2.0` 打包进全部三个 `ui://` 单文件资源（`card.html`、`studio.html`、`file-viewer.html`），并诚实修订体积预算以同时衡量原始大小与 gzip 大小。
- **决策**：
  1. 遵循 Antigravity 官方 `mcp-app-development` 指引（不手写 `postMessage` 桥接），在 `card.html`、`studio.html` 与 `file-viewer.html` 中统一打包官方 `@modelcontextprotocol/ext-apps@2.2.0`（相对 Antigravity `10 MiB` `ui://` 上限仅占 `~3%`）。
  2. 设定诚实修订后的体积预算：
     - `dist/ui/card.html`：**`< 350 KiB` 原始（`< 100 KiB` gzipped）**（替代原 `< 150 KiB`）
     - `dist/ui/studio.html`：**`< 1.8 MiB`**
     - `dist/ui/file-viewer.html`：**`< 1.8 MiB`**
  3. 在 `src/apps/bridge.ts` 中优先采用 `addEventListener(...)` 注册事件监听（替代标注 `@deprecated` 的 `ontoolinput`、`ontoolresult`、`onhostcontextchanged`），实施时以 `app.d.ts` 类型签名为准核验。
  4. 维持 `src/mcp/schemas.ts` 零运行时导入、10 个规范工具名 `39..47 <= 64` 字符约束，以及 `THIRD_PARTY_NOTICES.md` 对 `@modelcontextprotocol/ext-apps@2.2.0`、`@standard-schema/spec@1.1.0`、`zod@4.6.7` 的第三方声明记录。
- **影响阶段与后续动作**：
  - 关联阶段：`P2`（`src/apps/bridge.ts`、`src/mcp/schemas.ts`、`dist/ui/card.html` 构建）、`P3`（`studio.html` / `file-viewer.html`）、`P5`（D4/D5/D6 体积预算断言同步更新）。
  - 后续在 Wave 2 回填时将本决策摘要同步至 `00_MASTER_IMPLEMENTATION_PLAN.md` 及对应 D5/D6 检查项；同步登记陷阱 [P-009](RECURRING_ERROR_REFLECTIONS.md)。

---

## ADR-010：Wave 2 测试契约迁移、`SEC-01`/`SEC-02` 根目录夹紧策略与 `buildUiApps()` 注入/SPDX 策略

- **状态**：已采纳（2026-12-19）
- **背景**：
  1. Wave 2（`P2` + `P3`）将 MCP 协议升级至 SEP-1865 `ui://` 并把预览服务器抽离至 `src/preview/server.ts`，既有 `tests/mcp-sidecar.test.ts` 须在不弱化安全测试的前提下同步协议契约。
  2. 独立 QA 审计（`independent-qa-critic`）识别出 2 项中危路径边界问题：`SEC-01`（非空会话 `workspaceRoots` 下调用方仍可通过 `args.workspaceRoots` 越界扩权）与 `SEC-02`（`handleOpenStudio` 在读取本地 `filePath` 前未校验允许根目录）。
  3. 打包单文件 `dist/ui/*.html` 时触发 `String.prototype.replace` 替换符展开陷阱（见 [P-010](RECURRING_ERROR_REFLECTIONS.md)）及 HTML5 `<!DOCTYPE html>` 之前放置注释可能触发怪异模式的风险。
- **决策**：
  1. **`tests/mcp-sidecar.test.ts` 契约演进（严禁弱化安全断言）**：
     - 将预览服务器 import 由 `../src/sidecar/server.js` 更新为 `../src/preview/server.js`。
     - 按 ADR-001 / ADR-007 第 7 条更新握手与工具断言：`serverInfo.name === 'pele-diagrams'`、10 个规范工具列表（`pele_render_card`、`pele_open_studio`、`pele_file_viewer`、`pele_render_artifact_svg`、`pele_check_markdown` 及 5 个 `pele_app_*`）。
     - 将 `pele_render_card` 断言切换为 `structuredContent`（`ok: true`、`oversized: false`、`maxHeight: 10000`、`svg` 含 `<svg`）+ `ui://pele/card.html` 资源读取（`mimeType: 'text/html;profile=mcp-app'`），并显式断言不含 `<agent-embed src=`、不含 `sidecar://`、且 `brain/<convId>/` 未写入 `pele-*.html`。
     - **100% 原样保留**预览服务器全部安全断言：`401`（缺失 token）、`403`（根目录越界）、`200`（合法 token 与哈希写盘）、`409`（过期哈希冲突）。
  2. **`SEC-01` / `SEC-02` 根目录夹紧与兼容性权衡**：
     - **`SEC-01`（`resolveWorkspaceRoots` in `src/mcp/worker.ts`）**：当 `sessionContext.workspaceRoots` 解析后非空时，过滤 `args.workspaceRoots` 仅保留通过 `isPathInsideAllowedRoots(candidate, cleanSessionRoots)` 的项；若传入为空或过滤后为空，强制回退至 `cleanSessionRoots`（绝不允许不可信调用方扩大访问边界）。
     - **`SEC-02`（`handleOpenStudio` in `src/mcp/worker.ts`）**：当 `workspaceRoots.length > 0` 时，在 `existsSync` / `readFileSync` 之前强制执行 `isPathInsideAllowedRoots(filePath, allowedRoots)`（含有效 `convId` 对应的 `resolveBrainDir(convId)`）；同时刻意保留 `workspaceRoots.length === 0` 时的开放路径语义，以兼容不传会话根目录的 CLI 或极简宿主调用 `open_studio`。
  3. **`scripts/build.mjs` `buildUiApps()` 注入与合规策略**：
     - 注入 CSS/JS 时**强制使用 replacer 函数**：`.replace('<!-- __PELE_CSS__ -->', () => cssTag)` 与 `.replace('<!-- __PELE_JS__ -->', () => jsTag)`，避免 `$'`/`$&`/`$$` 展开破坏包体（见 [P-010](RECURRING_ERROR_REFLECTIONS.md)）；同步转义 `</style` → `<\/style` 与 `</script` → `<\/script`。
     - 将 HTML SPDX 版权注释插入 **`<!DOCTYPE html>` 之后**（而非文件第 1 行），保障浏览器始终处于 HTML5 标准模式。
     - 内置体积硬门禁（ADR-009）：`card.html` 校验 `maxRawBytes = 358_400` 与 `maxGzipBytes = 102_400`；`studio.html` / `file-viewer.html` 校验 `maxRawBytes = 1_887_436`；`--require-ui` 强校验三份文件存在且非空。
- **实测证据 / 验证门禁（`SEC-01`/`SEC-02` 修复后）**：
  - `npm run typecheck`：exit `0`
  - `node scripts/build.mjs --require-ui`：`card.html (307300 B raw, 82570 B gzip [CLI gzip -c: 82184 B])`, `studio.html (1062284 B raw, 365015 B gzip)`, `file-viewer.html (1046016 B raw, 360213 B gzip)`
  - `npm test`：`tests 33, pass 33, fail 0, cancelled 0, skipped 0, duration_ms 4921.082073`（含 `tests/mcp-apps.test.ts` `9` 项、`tests/apps-bridge.test.ts` `9` 项、`SEC-01`/`SEC-02` 回归子断言 `1b`/`1c` 及 15 项既有套件）
  - `node scripts/validate-staging.mjs`：exit `0`，`findings: []`，`components.hooks: 0`，`components.sidecars: 1`
  - `node dist/cli.cjs check . --strict-mermaid`：`Checked 22 diagram(s) across 26 file(s): 0 error(s), 0 warning(s).`
- **影响阶段与后续动作**：关联 [P2 Dossier](plans/P2_Wave2A_MCP_Apps_Backend_and_Preview.md) §5、[P3 Dossier](plans/P3_Wave2B_MCP_Apps_UIUX_Stitch_Frontend.md) §5 及 P5 退役检查表。

---

## ADR-011：Wave 3 规范导出名定稿、`studio-app` 行号偏移派生、`card-app` 零引擎耦合与 `NB-1` 死区备忘

- **状态**：已采纳（2026-12-19；替代 P4 早期草案中的 `renderDiagramAscii` / `renderTerminalGraphicOrFallback` 命名与 `format` 选项字段）
- **背景**：
  1. Wave 3（`P4`）落地 `src/core/ascii-renderer.ts`、`src/core/node-map.ts` 与 `src/apps/node-inspector.ts` 接线时，实际导出接口较早期 P4 草案有所收紧（`renderAsciiDiagram` 返回结构化 `AsciiRenderResult`、`mode` 区分 `'unicode' | 'ascii'`；`renderTerminalGraphic` 接收预渲染 `svg`、`protocol` 与 `fallbackText`）。
  2. `studio-app.ts` 需要为 `buildEntityMap()` 提供 Markdown 块的宿主 `lineOffset`，但不宜改动已在 Wave 2 冻结的 `StudioTreeItem` 契约结构。
  3. `card.html` 必须保持零 `pele` / 零 `node-map` 引擎打包（守住 ADR-009 `<= 358,400 B` raw / `<= 102,400 B` gzip 预算）。
  4. 独立 QA 审计（Wave 3 **PASS — 0 blocking, NB-1..NB-4**）发现 `card-app.ts` 与 `node-inspector.ts` 在 `5.0px` 拖拽死区边界上存在 `<` vs `>` 细微差异（`NB-1`）。
- **决策**：
  1. **ASCII 与终端图形规范导出名**：以 `src/core/ascii-renderer.ts` 实际导出 **`renderAsciiDiagram(source, { mode, maxWidth })`** 与 **`renderTerminalGraphic(svg, protocol, fallbackText)`** 为唯一权威 API（替代 P4 草案名 `renderDiagramAscii` / `renderTerminalGraphicOrFallback` 与 `format` 字段）。可选光栅化依赖 `@resvg/resvg-js` 通过动态拼接包名（`'@resvg/' + 'resvg-js'`）在运行时按需探测，确保 `esbuild` 永不静态打包。
  2. **`studio-app.ts` 零破坏派生 `lineOffset`**：不修改冻结的 `StudioTreeItem` 类型；改为通过 `parseLineOffsetFromSubtitle(active.subtitle, active.kind)`（匹配 `:(\d+)$`）以及保存响应 `SaveBlockResponse.codeStartLine`（`>= 1`）派生并更新 `activeLineOffset`。
  3. **`card-app.ts` 严格零引擎耦合**：`card-app.ts` 与 `dist/ui/card.html` 严禁引入 `src/core/node-map.ts` 或 `obsidianmd/pele`；内联卡片节点检查器仅消费服务端通过 `structuredContent.entityMap` 预计算下发的语义实体索引（实测 `card.html` 保持 `322,910 B raw / 87,132 B gzip`，零 `pele`/`node-map` 打包残留）。
  4. **`NB-1` 死区边界差异备忘（非阻塞）**：`src/apps/card-app.ts:542` 使用 `Math.hypot(dx, dy) < DRAG_DEADZONE_PX`（`>= 5.0px` 进入拖拽），而 `src/apps/node-inspector.ts:721` 使用 `Math.hypot(dx, dy) > dragThresholdPx`（`> 5.0px` 抑制点击）。两者仅在精确等于 `5.0px` 时存在边界差；暂不触发 Wave 3 返工，若 Phase 5 触碰 UI 代码时顺手统一即可。
- **实测证据 / 验证门禁（Wave 3 QA）**：
  - `npm run typecheck`：exit `0`
  - `node scripts/build.mjs --require-ui`：`card.html (322910 B raw, 87132 B gzip [CLI gzip -c: 86756 B])`, `studio.html (1090991 B raw, 373192 B gzip)`, `file-viewer.html (1047847 B raw, 360434 B gzip)`
  - `npm test`：`tests 81, suites 9, pass 81, fail 0, cancelled 0, skipped 0, duration_ms 6007.767026`
  - `node scripts/validate-staging.mjs`：exit `0`, `findings: []`, `components.hooks: 0`, `components.sidecars: 1`
  - `node dist/cli.cjs check . --strict-mermaid`：`Checked 22 diagram(s) across 26 file(s): 0 error(s), 0 warning(s).`
  - D4 棘轮清零（`Object.entries/keys/for..in`: `0`；`node:*` in browser modules: `0`；`100vh`/`<12px`/`localStorage`/CDN/`@google/genai`/`sidecar_sdk`/`as any`: `0`；static `@resvg/resvg-js`: `0`）。
- **影响阶段与后续动作**：关联 [P4 Dossier](plans/P4_Wave3_Node_Inspector_and_Terminal_ASCII.md) §2.4/§5 及 Phase 5（D6 截图与可选 `NB-1` 对齐）。

---

## ADR-012：Wave 4.2 版本/退役测试授权演进、`scripts/install.mjs` 清理与 D6 视觉缺陷闭环修复

- **状态**：已采纳（2026-12-19；落实 ADR-006 退役收口与 Phase 5 D6 视觉终验）
- **背景**：
  1. Wave 4.2 正式退役 `sidecars/pele_studio/` 与 `src/sidecar/` 并将全端版本同步至 `1.0.0`，需在不弱化安全与合规断言的前提下更新受影响测试与安装脚本。
  2. Phase 5 D6 无头 Chromium 干跑（Chrome `159.0.8154.6`，严格 `default-src 'none'` CSP）暴露了 4 项真实视觉缺陷以及 `NB-1`（`5.0px` 拖拽死区边界差异），须在终验放行前闭环修复并复跑 8/8 截图。
- **决策与实际变更**：
  1. **Wave 4.2 授权版本与退役契约更新（零断言弱化）**：
     - `src/mcp/worker.ts:937`：`serverVersion` 由 `'0.5.0'` 升至 `'1.0.0'`。
     - `tests/wave1-foundation.test.ts:72,101`：清单与 `package.json` 版本断言由 `'0.2.0'` 升至 `'1.0.0'`。
     - `tests/mcp-apps.test.ts:208`：`initialize` `serverInfo.version` 断言由 `'0.5.0'` 升至 `'1.0.0'`。
     - `tests/mcp-sidecar.test.ts:193,205`：移除已退役的 `assetsDir: path.join(repoRoot, 'sidecars', 'pele_studio')` 参数，强化内置自包含预览 `ui.js` 断言（`content-type` 含 `javascript`、`window.pelePreview`、`/api/save`），同时 **100% 保留** `401` / `403` / `200` / `409` 全部安全与冲突检测断言。
     - `tests/core.test.ts` 分组版权检查（执行 ADR-006）：
       - 新增 `dist/ui/card.html` 强断言：`SPDX-License-Identifier: MIT`、`springtian <springtian@gmail.com>`、`@modelcontextprotocol/ext-apps`（验证零 `pele` 耦合同时合规）。
       - 将完整 `pele` 上游版权检查列表由退役的 `sidecars/pele_studio/dist/{server.mjs,ui.js}` 演进为 `dist/cli.cjs`、`dist/mcp-worker.cjs`、`dist/ai-cli.cjs`、`dist/ui/studio.html`、`dist/ui/file-viewer.html`（完整保留 SPDX、作者、`kepano`、`Lucide Icons` 与 `cli.cjs` shebang 检查）。
  2. **`scripts/install.mjs` 遗留 `sidecars/` 清理**：
     - `COPY_DIRS` 移除 `'sidecars'` 并新增 `'agents'`；原地升级安装时检测并自动 `fs.rmSync(staleSidecarsDir, { recursive: true, force: true })`，清除 `v1.0.0` 之前遗留的 `sidecars/` 目录（同时保持插件根目录 inode 不变以保护运行中 MCP 进程）。
  3. **D6 终验前 4 项真实视觉缺陷修复 + `NB-1` 死区对齐**：
     - **`<dialog>` 迁入 `.pele-root` 作用域**：在 `src/apps/templates/studio.html` 与 `src/apps/templates/file-viewer.html` 中将原生 `<dialog>` 移入 `.pele-root` 以继承 CSS 变量，并在 `src/apps/styles/tokens.css` 为弹窗补充 `font-family` 与不透明暗化模糊背景（`::backdrop`），消除透明文字穿透。
     - **卡片检查器停靠底部**：`src/apps/styles/card.css` 将 `.pele-stage` 改为 `flex-direction: column`，`#pele-inspector-bar` 改为正常文档流底部条（`position: relative`），彻底消除与图节点/连线的遮挡重叠。
     - **卡片底部边框高度补偿**：`src/apps/card-app.ts` 新增 `measureFrameChrome()`、`measureHeaderHeight()`、`measureInspectorHeight()`、`reportSizeIfHeaderChanged()` 并接入 `onSelectionChange`，修正外框 padding/border 与检查器高度导致的底部 1px 圆角边框裁切。
     - **`file-viewer` 预览元信息条分离**：在 `src/apps/templates/file-viewer.html` 与 `src/apps/styles/file-viewer.css` 新增 `.pele-preview-meta` 顶栏并把 `#viewer-metric` 改为 `position: static`，彻底消除指标角标与时序图参与者框重叠。
     - **`NB-1` `5.0px` 拖拽死区对齐**：`src/apps/card-app.ts:590`（原 `:542`）由 `Math.hypot(dx, dy) < DRAG_DEADZONE_PX` 改为 `<= DRAG_DEADZONE_PX`，与 `src/apps/node-inspector.ts:721` 的 `> dragThresholdPx` 严格一致（注：只读终验报告 [FINAL_VERIFICATION_REPORT.md](FINAL_VERIFICATION_REPORT.md) 第 99 行保留了对齐前差异注记，此处以当前盘面代码为准诚实同步）。
  4. **记录非阻塞美学观察项（留待后续小版本按需打磨）**：
     - `08-file-viewer-mmd.png` 顶栏右侧主题初始化瞬态提示 `配色: GitHub 浅`；
     - `08-file-viewer-mmd.png` 时序图消息 6 长无空格路径被上游 `pele` 断词为 `resource / s/write`；
     - `08-file-viewer-mmd.png` 无头软件渲染环境首帧显示 `658.1ms`（另 `03` 节点 `08`/`14` 末尾单字折行、`06` 仿真器尺寸标签 `1440×45`、`08` 脏指示位于左栏 `.pele-pane-meta-right`）。
- **实测证据 / 验证门禁（Phase 5 终验 [FINAL_VERIFICATION_REPORT.md](FINAL_VERIFICATION_REPORT.md)）**：
  - `npm run typecheck`：exit `0`
  - `node scripts/build.mjs --require-ui`：exit `0`（`card.html 324,499 B raw / 87,517 B gz [CLI 87,139 B]`、`studio.html 1,091,498 B raw / 373,276 B gz`、`file-viewer.html 1,048,363 B raw / 360,513 B gz`、`ai-cli.cjs 1,092,563 B`、`cli.cjs 1,211,208 B`、`mcp-worker.cjs 1,246,287 B`、`mcp.cjs 10,522 B`、`card-runtime.js 11,768 B`）
  - `npm test`：`tests 86, suites 9, pass 86, fail 0, cancelled 0, skipped 0, duration_ms 6147.536421`
  - `node scripts/validate-staging.mjs`：exit `0`（`agents: 1, hooks: 0, mcpServers: 1, rules: 1, sidecars: 0, skills: 1, themes: 0, findings: []`）
  - `node dist/cli.cjs check . --strict-mermaid`：`Checked 22 diagram(s) across 27 file(s): 0 error(s), 0 warning(s).`
  - D6 无头 Chromium（`docs/roadmap/visual-qa/`）：`8/8 PASS`（`minFontSizePx = 12`、`sub12Count = 0`、`docOverflowX = 0px`、`leakedRootVars = []`、0 错误）
  - `pele.render()` P95（`n=200` ESM）：`min=0.241ms, median=0.729ms, p95=1.663ms, max=4.024ms`
  - `npm pack --dry-run`：`28 files`（`1.9 MB` / `6.1 MB`）
- **影响阶段与后续动作**：关联 [P5 Dossier](plans/P5_Wave4_AI_Synergy_Marketplace_Release.md) §5–§6 与 [FINAL_VERIFICATION_REPORT.md](FINAL_VERIFICATION_REPORT.md)；下一步执行 Wave 4/5 原子提交并回填最终 short SHA。

---

## ADR-013：Phase 6 实机宿主联调、线上 Gemini API E2E、Logo 视觉核验、`bin` 规范化与 `v1.0.0` 发布收口

- **状态**：已采纳（2026-12-19；落实终验报告披露项并推进 `v1.0.0` 正式发布闭环）
- **背景**：
  - `v1.0.0` 原子提交 `2ae36bb` 与路线图收口提交 `a02abbc`（`origin/main`）完成后，用户指示继续执行此前诚实披露的离线未执行项（实机宿主联调、Logo 亮暗截图、线上 `GEMINI_API_KEY` 端到端冒烟与发布准备）。
  - 执行期间暴露出 3 项真实环境/上游契约问题（已登记为 [P-014](RECURRING_ERROR_REFLECTIONS.md)、[P-015](RECURRING_ERROR_REFLECTIONS.md)、[P-016](RECURRING_ERROR_REFLECTIONS.md)）：Node.js 内置 `fetch` 默认忽略代理环境变量、`gemini-decision-2` 评分量表为 `0..5` 六档零基索引，以及 `npm 11.19.0` 会自动修正并移除带 `"./"` 前缀的 `bin` 路径。
- **决策与实际变更**：
  1. **代理安全启动垫片（见 [P-014](RECURRING_ERROR_REFLECTIONS.md)）**：在 `bin/{pele-diagrams,agy-pele}{,.cmd,.ps1}` 与 `scripts/install.mjs` 的 Windows 垫片生成器中，当 `NODE_USE_ENV_PROXY` 未设置或为空且存在 `HTTPS_PROXY` / `HTTP_PROXY` / `https_proxy` / `http_proxy` / `ALL_PROXY` / `all_proxy` 任一变量时自动导出 `NODE_USE_ENV_PROXY=1`（保留显式 `NODE_USE_ENV_PROXY=0`）。`src/ai/client.ts` `getProxyHint()` 在网络/超时错误时镜像检查相同 6 个环境变量。
  2. **本地单清单插件安装（扩展 [P-008](RECURRING_ERROR_REFLECTIONS.md)）**：`scripts/install.mjs` 强制校验 `.antigravity-plugin/plugin.json` 与根 `plugin.json` 字节一致，向 `~/.gemini/config/plugins/pele-diagrams` 安装时省略重复根 `plugin.json` 并移除遗留被遮蔽的 `plugin.json`，使 `agy plugin validate --strict` 返回 `findings: []`；执行 `--cleanup-legacy` 清理旧版 `~/.gemini/config/plugins/antigravity-pele`（`v0.1.0`）。
  3. **修正 `gemini-decision-2` 零基六档评分量表（见 [P-015](RECURRING_ERROR_REFLECTIONS.md)）**：将 `src/ai/drift-audit.ts` 的 `ScoreQuestion.criteria` 由 5 项（`'1'`–`'5'`）修复为与上游 OpenAPI 一致的 6 项零基量表（`0..5`，`score = sum_k k * probability_k`）。
  4. **新增 `09-logo-light-dark` 视觉场景**：在 `scripts/visual-verify.mjs` 新增 `/logo-showcase.html`（`1120×967@2x`），实测 `assets/logo.svg`（`743 B`）在 `#ffffff`、`#fffcf0`、`#100f0f`、`#1e1e1e` 四个真实宿主底色及 `128×128` / `64×64` / `32×32` 三档尺寸下的对比度与清晰度；核验结论为无需修改 `assets/logo.svg`。
  5. **规范化 `package.json` `bin` 路径（见 [P-016](RECURRING_ERROR_REFLECTIONS.md)）**：将 `"./dist/cli.cjs"` 改为 `"dist/cli.cjs"`，兼容 Windows `cmd-shim` 并使 `npm 11.19.0` `npm publish --dry-run` 零自动修正告警（打包产物内 `package/package.json` `bin` 实测保留 `{"pele-diagrams":"dist/cli.cjs","agy-pele":"dist/cli.cjs"}`）。
  6. **发布收口范围边界**：执行顺序为“Phase 6 原子提交 → Step 4B 回填真实 short SHA → `git tag -a v1.0.0` → `git push origin main` 与 `v1.0.0` → `gh release create v1.0.0` 上传 `pele-diagrams-1.0.0.tgz`”。公网 `npm publish` 仅因当前无交互式登录态（`npm whoami` → `ENEEDAUTH`；`https://registry.npmjs.org/pele-diagrams` 返回 HTTP `404` 确认包名可用）延后至用户完成 `npm adduser` / `npm login` 后手动执行。
- **实测证据 / 验证门禁（Phase 6 Backfill #1）**：
  - `npm test`：`tests 89, suites 9, pass 89, fail 0, cancelled 0, skipped 0, duration_ms 7233.321089`（新增 `P-014`–`P-016` 回归断言）。
  - 构建体积：`dist/ai-cli.cjs` **`1,093,465 B`**（其余产物不变：`card.html 324,499 B raw / 87,517 B gz`、`studio.html 1,091,498 B`、`file-viewer.html 1,048,363 B`、`cli.cjs 1,211,208 B`、`mcp-worker.cjs 1,246,287 B`、`mcp.cjs 10,522 B`、`card-runtime.js 11,768 B`）。
  - D6 无头 Chromium（`docs/roadmap/visual-qa/`）：**`9/9 scenarios passed`**（新增 `09-logo-light-dark.png` `412,448 B`，`12/12` 加载且 `naturalSize=128×128`）。
  - 实机宿主联调：`node scripts/install.mjs --cleanup-legacy` 完成安装与 `63 of 63` 张历史卡片升级；`agy plugin validate --strict --json ~/.gemini/config/plugins/pele-diagrams` `findings: []`；Antigravity Desktop LS `RefreshMcpServers` 与 `GetAllPlugins` 均已识别 `pele-diagrams`（`disabled: false`, `isGlobal: true`, `hooks: false`）。
  - 3 配置跨宿主 SEP-1865 Stdio E2E 与线上 `GEMINI_API_KEY` E2E（未预置 `NODE_USE_ENV_PROXY`，验证垫片自动转发）：详见 [FINAL_VERIFICATION_REPORT.md §7](FINAL_VERIFICATION_REPORT.md)。
  - `npm publish --dry-run`：exit `0`、零自动修正告警、`total files: 28`、`package size: 1.9 MB`、`unpacked size: 6.1 MB`、`shasum: 8e61f1b01b9f848da7bda8c003de92d3438b3a43`。
- **影响阶段与后续动作**：关联 [P5 Dossier](plans/P5_Wave4_AI_Synergy_Marketplace_Release.md) §5–§6、[FINAL_VERIFICATION_REPORT.md](FINAL_VERIFICATION_REPORT.md) §5–§7 与 [00_MASTER_IMPLEMENTATION_PLAN.md](00_MASTER_IMPLEMENTATION_PLAN.md) §5；Phase 6 原子提交 short SHA 已回填为 `8e3495e`（Backfill #2 完成）。

---

## 新决策记录模板（供 Mission II 追加）

```markdown
## ADR-XXX：<决策标题>

- **状态**：提议中 | 已采纳 | 已废弃（被 ADR-YYY 替代）
- **背景**：<触发此决策的事实、限制或冲突>
- **备选方案与权衡**：<方案 A vs 方案 B>
- **决策**：<最终确定的唯一契约/实现方案>
- **实测证据 / 验证门禁**：<真实命令输出摘要、对应测试或 D1–D6 编号>
- **影响阶段与后续动作**：<关联 P1–P5 Dossier 与回填要求>
```
