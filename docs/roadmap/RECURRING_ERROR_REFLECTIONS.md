# 高频陷阱与反模式反思录（Recurring Error Reflections）

> **文档角色**：记录在 `antigravity-pele` → `pele-diagrams` 演进中**已实证的高危陷阱**以及后续执行阶段中出现 **`>= 2` 次**的重复性错误。  
> **维护规则**：每条记录必须包含精确根因、可执行防线（`MUST` / `NEVER`）与验证点/关联规则；**仅记录真实核验的事实，禁止臆测**。  
> **关联文档**：[总实施计划](00_MASTER_IMPLEMENTATION_PLAN.md) · [架构与执行决策日志](EXECUTION_DECISION_LOG.md)

---

## 陷阱总览表

| 编号 | 类别 | 严重度 | 摘要 | 防护落点 | 状态 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **P-001** | AST / 解析 | 高 | `pele.parse()` 返回 ES6 `Map`/`Set`，`Object.entries()` 静默返回 `[]` | `.agents/rules/01`、P4 D1 单测 | 已实证固化 |
| **P-002** | 文档 / Mermaid | 中 | `sequenceDiagram` 消息文本中的 `;` 会被当作语句终止符导致校验失败 | `.agents/rules/01`、`--strict-mermaid` | 已实证固化 |
| **P-003** | 安全 / MCP | 高 | `agy` CLI 忽略 `_meta.ui.visibility: ["app"]` 并将所有工具暴露给模型 | `.agents/rules/02`、P2 服务端校验 | 已实证固化 |
| **P-004** | UI / 打包合规 | 高 | `tests/core.test.ts` 强制零 `100vh`、零 `<12px` 字号及 `dist/` SPDX/上游版权头 | `.agents/rules/01`、`.agents/rules/02`、D3/D5 | 已实证固化 |
| **P-005** | 工具链 / 代理 | 中 | Linux 本地 HTTP 代理环境下 Google Stitch CLI/API 须设 `NODE_USE_ENV_PROXY=1` | `.agents/rules/02`、P3 Stitch 工作流 | 已实证固化 |
| **P-006** | 运行时 / 启动 | 高 | `mcp_config.json` 必须保留 `"command": "node"` 以兼容内置 `agy-node` 回退 | `.agents/rules/01`、P1 校验 | 已实证固化 |
| **P-007** | 性能 / 测试 | 中 | `1.1 MB` 单体 Node 包冷启动开销 `~215–275ms`，使 `<5ms` 子进程墙钟目标失真 | ADR-008、`wave1-foundation.test.ts:426` | 已实证固化 |
| **P-008** | 发布 / 清单 | 中 | `.antigravity-plugin/plugin.json` 遮蔽根 `plugin.json`，字节相同也会令 `--strict` 失败 | `scripts/validate-staging.mjs`、ADR-002 | 已实证固化 |
| **P-009** | 打包 / 体积预算 | 中 | `@modelcontextprotocol/ext-apps@2.2.0` 压缩后自带 `~225–258 KiB`（含 `zod v4` + `client`），未实测易误定 `< 150 KiB` 预算 | ADR-009、D5/D6 体积检查 | 已实证固化 |
| **P-010** | 打包 / 字符串替换 | 高 | `String.prototype.replace(slot, str)` 展开压缩 JS 中 `$'`/`$&`/`$$`，曾静默将 `card.html` 从 `306 KB` 翻倍至 `609 KB` | `scripts/build.mjs` replacer fn、ADR-010 | 已实证固化 |
| **P-011** | 引擎 / 体积边界 | 低 | `obsidianmd/pele@1.13.0` 硬限图表源码 `<= 50,000` 字符（但 `44,292` 字符合法大图仍可产生 `927,357` B 载荷触发分块） | `tests/mcp-apps.test.ts`、Blob 分块 | 已实证固化 |
| **P-012** | 工具链 / Stitch API | 中 | Stitch `--new-project` 返回 `"project"` 而非 `"projectId"` 致跳过首屏导出；v1 `downloadUrl` 可返回 JSON 包裹需解包 | `docs/roadmap/ui-design/stitch_manifest.json`、P3 流程 | 已实证固化 |
| **P-013** | AST / 多图谱映射 | 高 | `pele@1.13.0` 除 `P-001` 外还有 7 类高危 AST 结构/ID 陷阱（`sequence` `AUTONUMBER` 空端点、`er` key/id 错位、`mindmap` 数字 `id`、虚拟根/边界、额外 ES6 `Map`、`swimlane` 类型误报） | `src/core/node-map.ts`、`src/core/ascii-renderer.ts`、Wave 3 D1 测试 | 已实证固化 |
| **P-014** | 工具链 / 代理 | 中 | Node.js 20/22/24 内置 `fetch`（`undici`）默认忽略 `HTTP(S)_PROXY` / `ALL_PROXY`，须启动前设 `NODE_USE_ENV_PROXY=1`（`P-005` 同族扩展） | `bin/*` 启动垫片、`scripts/install.mjs`、`src/ai/client.ts` | 已实证固化 |
| **P-015** | AI / API 契约 | 高 | `gemini-decision-2` OpenAPI `ScoreQuestion.criteria` 为零基索引（`0..5`）；误传 5 元素数组将期望分上限截断在 `4.0` | `src/ai/drift-audit.ts`、`tests/ai-synergy.test.ts`、线上 E2E | 已实证固化 |
| **P-016** | 发布 / npm 打包 | 高 | `npm 11.19.0` `npm publish` 会自动修正并**剥离** `package.json` 中以 `"./"` 开头的 `bin` 路径 | `package.json`、`tests/wave1-foundation.test.ts`、`npm publish --dry-run` | 已实证固化 |

---

## 详细条目

### P-001：`pele.parse()` 返回 ES6 `Map` / `Set` 集合，误用 `Object.entries()` 静默丢失数据

- **现象与风险**：在构建 AST 遍历逻辑（如 `src/core/node-map.ts` 与 `src/core/ascii-renderer.ts`）时，若对 `pele.parse()` 返回的节点/关系容器调用 `Object.entries(obj)` 或 `Object.keys(obj)`，不会抛出异常，而是**静默返回空数组 `[]`**，导致语义检查器或终端渲染器输出空白。
- **2026-12-19 实测确认的集合类型**（直接执行 `node --input-type=module` 调用 `pele@1.13.0` `parse()` 验证）：
  - `flowchart`：`nodes` (`Map`)、`classes` (`Map`)、`tooltips` (`Map`)、`subgraphLookup` (`Map`)、`edgeById` (`Map`)、`pairCount` (`Map`)、`members` (`Set`)；而 `edges`、`subgraphs` 为 `Array`。
  - `sequence`：`actors` (`Map`)、`createdActors` (`Map`)、`destroyedActors` (`Map`)、`active` (`Map`)。
  - `state`：`states` (`Map`)、`classes` (`Map`)、`links` (`Map`)。
  - `gantt`：`links` (`Map`)、`byId` (`Map`)、`includeSet` (`Set`)、`excludeSet` (`Set`)；**特别核正**：`sections` 与 `tasks` 为 **`Array`**（非 `Map`）。
  - `class`：`classes` (`Map`)、`notes` (`Map`)、`namespaces` (`Map`)、`styleClasses` (`Map`)、`withCssClass` (`Map`)。
  - `er`：`entities` (`Map`)、`classes` (`Map`)、`subgraphLookup` (`Map`)、`claimed` (`Set`)。
- **强制防线**：
  - **MUST** 使用 `instanceof Map` / `instanceof Set` 分支判断，并调用 `.entries()`、`.values()` 或 `Array.from()` 迭代。
  - **NEVER** 对未确认类型的 Pele AST 集合直接调用 `Object.entries()` / `Object.keys()` / `for...in`。
- **验证点**：P4（`node-map.ts`、`ascii-renderer.ts`）D1 单元测试须断言非空实体数覆盖以上主要图谱族。

---

### P-002：Mermaid `sequenceDiagram` 将 `;` 视为语句终止符

- **现象与风险**：在 `sequenceDiagram` 消息标签中写入 MIME 类型等包含分号的字符串（例如 `text/html;profile=mcp-app`），Mermaid 解析器会把 `;` 解释为当前语句结束，导致 `node dist/cli.cjs check docs --strict-mermaid` 报语法错误。
- **根因**：Mermaid `sequenceDiagram` 词法器支持以分号分隔单行多条语句。
- **强制防线**：
  - **NEVER** 在 `sequenceDiagram` 消息文本中出现裸 `;`；应改写为自然说明（如 `text/html (profile=mcp-app)` 或 `profile=mcp-app`）。
  - 每次编辑 `docs/`（含 `docs/roadmap/`）后，**MUST** 运行 `node dist/cli.cjs check docs --strict-mermaid` 确认 `0 errors, 0 warnings`。
- **验证点**：[设计蓝图](architecture-v2-upgrade-design.md) 第 218 行已使用 `MIME text/html (profile=mcp-app, 单文件自包含 HTML)` 规避。

---

### P-003：`agy` CLI 忽略 `_meta.ui.visibility: ["app"]`，将内部 RPC 工具暴露给模型

- **现象与风险**：GUI 宿主会隐藏 `_meta.ui.visibility: ["app"]` 工具，但 **`agy` CLI 连接 `/mcp` 时忽略该字段**，会把保存/拉取大对象/写草稿等内部工具一并暴露给 LLM，若模型误调可能触发非预期写盘或异常状态。
- **根因**：CLI 非 UI MCP 客户端实现未过滤 `visibility` 扩展元数据。
- **强制防线**：
  - **MUST** 将所有内部 RPC 工具统一加 `pele_app_` 前缀（`pele_app_get_state`、`pele_app_get_item`、`pele_app_save_block`、`pele_app_save_draft`、`pele_app_set_pref`）。
  - **MUST** 在每个 `pele_app_*` 的 `description` 首句标注 `[App-Internal RPC — do not call directly from model]`。
  - **NEVER** 依赖 `visibility` 替代服务端授权与校验；所有 `pele_app_*` 写操作仍必须完整执行四道写回安全防线。
- **验证点**：P2 集成测试检查 `tools/list` 前缀与描述标注完整性，并测试非法参数/哈希冲突拒绝。

---

### P-004：`tests/core.test.ts` 强制零 `100vh`、零 `<12px` 字号与 `dist/` SPDX/上游版权头

- **现象与风险**：新建 MCP App HTML、样式重构或调整 `scripts/build.mjs` 打包管线时，若遗漏版权 banner、覆盖了 `cli.cjs` 第一行 shebang、或在 CSS 中混入 `100vh` / `font-size: 11px`（`0–11px`），会直接击穿现有测试门禁（`tests/core.test.ts` L167–168、L211–212、L215–241）。
- **已验证具体断言**：
  - 卡片 HTML 不得匹配 `/100vh/` 或 `/font-size:\s*(?:[0-9]|10|11)px/`。
  - 自有包（`dist/card-runtime.js`、`dist/mcp.cjs`）必须包含 `SPDX-License-Identifier: MIT` 与 `springtian@gmail.com`。
  - 内嵌 `pele` 的包（`dist/cli.cjs`、`dist/mcp-worker.cjs`、`sidecars/pele_studio/dist/server.mjs`、`sidecars/pele_studio/dist/ui.js`——待 P2/P5 移除 Sidecar 时同步通过 ADR 演进断言范围）必须包含 `SPDX-License-Identifier: MIT`、`springtian <springtian@gmail.com>`、`kepano`、`Lucide Icons`；`dist/cli.cjs` 首行必须是 `#!/usr/bin/env node\n`。
- **强制防线**：
  - **MUST** 复用 `scripts/build.mjs` 中的 `OWN_LICENSE_BANNER` 与 `BUNDLE_LICENSE_BANNER`；UI 字号一律 `>= 12px`，布局使用容器百分比或弹性高度，禁用 `100vh`。
  - **NEVER** 通过弱化或删除 `tests/core.test.ts` 断言来绕过检查。
- **验证点**：每次修改 `src/` 或 `scripts/build.mjs` 后执行 `npm test`（D3/D5 门禁）。

---

### P-005：Linux 本地 HTTP 代理环境下 Google Stitch CLI/API 需要 `NODE_USE_ENV_PROXY=1`

- **现象与风险**：在 Linux 开发机通过本地 HTTP 代理调用 Google Stitch CLI / Node API 时，若未启用 `NODE_USE_ENV_PROXY=1`，Node.js 默认 `fetch` 可能忽略环境变量代理导致连接超时或失败；此外 `AQ...` 格式密钥也需要正确桥接。
- **强制防线**：
  - **MUST** 在 P3 设计稿生成与导出阶段优先通过 `stitch_ops.py` 调用 Stitch（已自动配置 `NODE_USE_ENV_PROXY=1` 与密钥桥接）。
  - 若需直接调试 Node CLI，显式前置 `NODE_USE_ENV_PROXY=1`，且**严禁**将任何 API Key 写入仓库文件或日志。
- **验证点**：P3 `ui-ux-stitch-engineer` 执行记录中核验代理连通性与导出产物零外链 CDN。

---

### P-006：`mcp_config.json` 必须保留 `"command": "node"` 以支持内置 `agy-node` 回退

- **现象与风险**：若将 `mcp_config.json` 中的 `"command"` 改为绝对路径（如 `/usr/bin/node`、`node.exe` 或 shell wrapper 脚本），在未安装系统级 Node.js 的用户环境中将无法启动 MCP Server。
- **根因**：Antigravity 宿主仅在 `"command": "node"` 时自动触发内置 `agy-node` 运行时回退逻辑。
- **强制防线**：
  - **MUST** 在 `mcp_config.json` 中保持 `"command": "node"`（参数使用 `["${PLUGIN_ROOT}/dist/mcp.cjs"]`）。
  - **NEVER** 硬编码机器本地 Node 路径或依赖用户全局 `PATH` 中的第三方运行时。
- **验证点**：P1 与 P5 的 D5 门禁检查 `mcp_config.json` 字面量 `"command": "node"` 与 `"${PLUGIN_ROOT}/dist/mcp.cjs"`。

---

### P-007：单体 Node.js 包（`1.1 MB` 顶层导入 `pele`）冷启动开销导致 `<5ms` 子进程目标失真

- **首次核验日期**：2026-12-19（Wave 1 / `P1` 实测）
- **受影响阶段与文件**：`P1`；`dist/cli.cjs`（`1,105,218 B`）、`src/cli/index.ts`（`hook post-edit`）、`tests/wave1-foundation.test.ts:426`
- **现象与风险**：规划文档曾为 `hook post-edit` 设定 `<5ms` 目标并在单测中设定 `<100ms` 子进程墙钟上限，实测在独立子进程冷启动场景下无法达到，易引发虚假性能告警或测试抖动。
- **实测数据**：
  - 裸 `node -e 0` 中位启动耗时：`75.1ms`
  - `node dist/cli.cjs` 模块加载耗时：`238.9ms`
  - `hook post-edit` 子进程端到端中位耗时：`214–233ms`（冷启动区间约 `~215–275ms` 量级）
  - 进程内热态 `pele.render()` 耗时：`2.94ms`
- **根因分析**：`dist/cli.cjs` 约 `1.1 MB` 且在顶层静态引入 `pele`，每次拉起新 Node 进程都需承担 V8 启动与整包解析开销，墙钟时间由启动成本而非单文件校验逻辑主导。
- **强制防线**：
  - **MUST** 在性能基准、规范与测试中严格区分**进程内计算耗时（in-process compute time）**与**子进程冷启动墙钟耗时（subprocess wall-clock time）**。
  - **MUST** 为冷启动子进程断言预留合理裕量（如 `wave1-foundation.test.ts:426` 放宽至 `<500ms`），并在工作区 Hook 模板中提示可通过 Shell 扩展名预过滤避免对无关文件拉起 Node。
  - **NEVER** 未先测量裸 `node` 启动基线就直接对单体 Node CLI 子进程设置 `<5ms` 或紧卡 `<100ms` 的墙钟硬断言。
- **回归验证点**：`tests/wave1-foundation.test.ts:426`（`<500ms`）、[ADR-008](EXECUTION_DECISION_LOG.md)。

---

### P-008：双清单暂存目录触发 `plugin.json` 遮蔽告警，字节一致仍导致 `--strict` 失败

- **首次核验日期**：2026-12-19（Wave 1 / `P1` 实测）
- **受影响阶段与文件**：`P1`、`P5`；`plugin.json`、`.antigravity-plugin/plugin.json`、`scripts/validate-staging.mjs`
- **现象与风险**：仓库根目录同时保留 `plugin.json`（兼容旧加载器）与 `.antigravity-plugin/plugin.json`（权威清单）时，即便两份文件字节完全一致，`agy plugin validate --json .` 仍会报 `plugin.json` 被忽略（因 `.antigravity-plugin/plugin.json` 优先级更高），在 `--strict` 模式下会导致校验失败。
- **根因分析**：Antigravity 插件校验器按优先级选取 `.antigravity-plugin/plugin.json` 并对同时存在的根 `plugin.json` 发出遮蔽告警，不因内容字节相等而豁免。
- **强制防线**：
  - **MUST** 在暂存校验脚本中先断言根 `plugin.json` 与 `.antigravity-plugin/plugin.json` **字节完全一致**，随后在用于 `agy plugin validate --strict` 的暂存目录中**省略重复的根 `plugin.json`**。
  - **NEVER** 将两份清单盲目一并拷贝至 Antigravity `--strict` 暂存目录，并假定内容一致即可消除告警。
- **回归验证点**：`node scripts/validate-staging.mjs`（实测 exit `0`，`manifest: ".antigravity-plugin/plugin.json"`，`"findings": []`）、[ADR-002 §D](EXECUTION_DECISION_LOG.md)。
- **Phase 6 扩展（2026-12-19，[ADR-013](EXECUTION_DECISION_LOG.md)）**：`scripts/install.mjs` 已将相同单清单规则扩展至本地全局安装目录 `~/.gemini/config/plugins/pele-diagrams`（校验双清单字节一致后省略根 `plugin.json`，并清除遗留被遮蔽的 `plugin.json`），实测 `agy plugin validate --strict --json ~/.gemini/config/plugins/pele-diagrams` 返回 `findings: []`。

---

### P-009：未实测 `@modelcontextprotocol/ext-apps@2.2.0` 依赖体积即设定 `< 150 KiB` 单文件原始预算

- **首次核验日期**：2026-12-19（Stage 2.0 `fb9a5409` 实测）
- **受影响阶段与文件**：`P2`、`P3`、`P5`；`dist/ui/card.html`、`src/apps/bridge.ts`、`THIRD_PARTY_NOTICES.md`
- **现象与风险**：规划阶段在未实测 SDK 打包体积的情况下将 `dist/ui/card.html` 原始上限硬定为 `< 150 KiB`，实际打包官方 `@modelcontextprotocol/ext-apps@2.2.0` 时因内置 `zod v4` 与 `@modelcontextprotocol/client` 必然超限，易诱发“为了凑字节数而违规手写 `postMessage` 桥接”的反模式。
- **实测数据（Stage 2.0 `fb9a5409`）**：
  - `@modelcontextprotocol/ext-apps/app-with-deps`：`257,832 B` esbuild minified（gzipped `70,866 B`；发行包 `264,627 B`）。
  - `@modelcontextprotocol/ext-apps`（`.`）：`225,382 B` minified（`@modelcontextprotocol/client@2.6.0` `74,703 B`、`ext-apps/app.js` `36,013 B`、`@modelcontextprotocol/core@2.6.0` `12,483 B`、`zod@4.6.7` `~90+ KiB`）。
  - 宿主上限参考：Antigravity `ui://` 资源上限为 `10 MiB`（`card.html` 占比仅约 `~3%`）。
- **根因分析**：`@modelcontextprotocol/ext-apps@2.2.0` 依赖链静态引入完整 MCP client、core 协议层与 `zod@4.6.7` 运行时校验代码，未做 `esbuild` 实测前凭直觉估算原始字节数会严重低估单文件体积基线。
- **强制防线**：
  - **MUST** 在设定任何单文件 HTML / JS 产物预算前，先以目标构建器（`esbuild`）实测官方 SDK 依赖的**原始（raw）与 gzip 压缩（gzipped）双指标**，并对照真实宿主硬上限（如 `10 MiB`）显式立账（`card.html < 350 KiB` 原始 / `< 100 KiB` gzipped）。
  - **MUST** 遵循官方 `mcp-app-development` 指引打包官方 `@modelcontextprotocol/ext-apps`；在 `src/apps/bridge.ts` 中优先使用 `addEventListener(...)`（避开标注 `@deprecated` 的 `ontoolinput`/`ontoolresult`/`onhostcontextchanged`）。
  - **NEVER** 未经依赖体积实测就锁定 `< 150 KiB` 原始单文件预算，或为迎合拍脑袋的体积数字而手写易漂移的 `postMessage` 协议桥接。
- **回归验证点**：[ADR-009](EXECUTION_DECISION_LOG.md)（`card.html < 350 KiB` 原始 / `< 100 KiB` gzipped，`studio.html < 1.8 MiB`，`file-viewer.html < 1.8 MiB`）、`THIRD_PARTY_NOTICES.md` 及 Wave 2/P5 D5/D6 产物体积门禁。

---

### P-010：`String.prototype.replace(slot, str)` 展开压缩 JS 中的 `$'` / `$&` / `$$` 导致单文件体积静默翻倍

- **首次核验日期**：2026-12-19（Wave 2 `buildUiApps()` 实测）
- **受影响阶段与文件**：`P2`、`P3`；`scripts/build.mjs`、`dist/ui/card.html`（及 `studio.html` / `file-viewer.html`）
- **现象与风险**：使用 `template.replace('<!-- __PELE_JS__ -->', jsTag)` 注入打包后的 `@modelcontextprotocol/ext-apps` 压缩代码时，未报任何错误，但 `dist/ui/card.html` 从约 `306 KB` **静默翻倍至 `609 KB`**，并破坏内联脚本语义。
- **根因分析**：ECMAScript 规范中，`String.prototype.replace(pattern, replacementString)` 会解释替换字符串里的特殊模式（`$&`、`$\``、`$'`、`$$`、`$n`）。压缩后的 JS（如正则或模板字面量）一旦包含 `$'` 等序列，便会把整段模板后续内容反复插入到代码中间。
- **强制防线**：
  - **MUST** 向 `.replace()` 传入**回调替换函数** `.replace(slot, () => str)`，彻底禁用 `$` 替换模式展开。
  - **MUST** 在内联进 `<script>` / `<style>` 之前转义 `</script` → `<\/script` 与 `</style` → `<\/style`（大小写不敏感 `/gi`）。
  - **NEVER** 将未经包装的动态/压缩 JS 或 CSS 源码直接作为 `.replace()` 的第 2 个字符串参数传入。
- **回归验证点**：`scripts/build.mjs` 第 112、127、131–133 行；`node scripts/build.mjs --require-ui`（`card.html` 恢复至 `307300 B raw / 82570 B gzip`）及 [ADR-010](EXECUTION_DECISION_LOG.md)。

---

### P-011：`obsidianmd/pele@1.13.0` 强制限制单图源码 `50,000` 字符上限

- **首次核验日期**：2026-12-19（Wave 2 `oversized` 分块测试实测）
- **受影响阶段与文件**：`P2`、`P4`；`src/core/renderer.ts`、`tests/mcp-apps.test.ts`
- **现象与风险**：构造超大测试图（如源码 `> 50,000` 字符）直接触发 `pele` 源码长度上限报错，无法用来验证 `> 800 KiB` `CallToolResult` 的 `blobs/` 分块路径。
- **实测数据**：一个合法的 `44,292` 字符（400 节点 / 2,000 边）流程图可正常通过 `pele@1.13.0` 解析渲染，生成 `927,357` 字节的 `CallToolResult`（`> 819,200 B` 阈值），并被正确 stub 为 **`711` 字节**（`oversized: true`、`svg: ""`、`code: ""`）。
- **强制防线**：
  - **MUST** 在超大载荷分块测试中使用“源码 `< 50,000` 字符但高边密度/高节点密度”的合法图表触发 `> 800 KiB` 渲染结果。
  - **NEVER** 误将超过 `50,000` 字符源码的解析失败归咎于 MCP 分块逻辑故障。
- **回归验证点**：`tests/mcp-apps.test.ts`（`oversized: true` 分块往返用例）。

---

### P-012：Google Stitch CLI `--new-project` 返回键名差异与 v1 `downloadUrl` JSON 包裹格式

- **首次核验日期**：2026-12-19（Wave 2 Stage 2.0 `stitch_ops.py` 实测，项目 `1205415814815624912`）
- **受影响阶段与文件**：`P3`；`docs/roadmap/ui-design/`（`stitch_manifest.json` 与 3 屏导出资源）
- **现象与风险**：
  1. 调用 Stitch CLI `--new-project` 时响应字段为 **`"project"`** 而非 `"projectId"`，导致 `stitch_ops.py` 自动导出步骤无法识别新建项目 ID 而跳过 **Screen 1** 导出。
  2. Stitch v1 `downloadUrl` 端点并非始终直接返回裸二进制 PNG 或 HTML，而是可能返回 **JSON 包裹体**（`{ dataString, imageMetadata? }`）；直接落盘会得到损坏的图片或 HTML 文件。
- **强制防线**：
  - **MUST** 在读取新建项目响应时同时兼容 `res.project` 与 `res.projectId`，并显式校验每屏 `screenshot.png`（确认 PNG 魔数 `\x89PNG\r\n\x1a\n` 及分辨率如 `2560x2048`）与 `index.html` 确实落盘。
  - **MUST** 对 `downloadUrl` 响应检查是否为 JSON 包裹体，如包含 `dataString` 则先解包解码为原始 PNG/HTML 后再归档或送入视觉检查。
  - **NEVER** 未校验文件魔数与体积就直接将 Stitch 导出结果当成已验证参考图。
- **回归验证点**：[stitch_manifest.json](ui-design/stitch_manifest.json)（3 屏均完成解包核验并标注 `visuallyInspected: true`、`2560x2048`）。

---

### P-013：`pele@1.13.0` 多图谱 AST 结构差异与内部 ID 错位陷阱（`P-001` 扩展）

- **首次核验日期**：2026-12-19（Wave 3 / `P4` 实证，`node-map.ts` 与 `ascii-renderer.ts`）
- **受影响阶段与文件**：`P4`；`src/core/node-map.ts`、`src/core/ascii-renderer.ts`、`tests/node-map.test.ts`、`tests/ascii-renderer.test.ts`
- **现象与风险**：仅遵守 `P-001`（用 `Map`/`Set` 安全迭代 6 类基础图谱）仍不足以防止静默漏节点、渲染 `undefined` 连线、重复展开子树或 SVG 选择器失配。实测 `pele@1.13.0` 存在以下多图谱结构陷阱：
  1. **`sequence` `AUTONUMBER` 占位消息**：启用 `autonumber` 后，`model.messages` 会插入 `from`/`to` 为 `undefined` 的条目（带 `message: { visible: true }` 等控制元数据），不加守卫会把编号控制项误绘为消息箭头或产生空端点报错。
  2. **`er` Map key 与 `entity.id` 错位**：`er.entities` 的 **Map key**（如 `'CUSTOMER'`）与 SVG 原生 `data-id` 一致；但 `entity.id` 以及 `relationships[].entityA` / `entityB` 为带前缀后缀的内部 ID（`'entity-CUSTOMER-0'`）。直接用 `entity.id` 拼 `svgSelector` 或求 `neighbors` 会全量失配。
  3. **`mindmap` 扁平重复与数字 ID**：`node.id` 为数字索引，SVG `data-id` 对应的是 **`node.nodeId`**；且 `model.nodes` 是扁平全节点数组同时每节点又挂嵌套 `children`，全量遍历会重复输出子树，必须仅从根（`isRoot` / `nodes[0]`）向下递归。
  4. **`c4` 虚拟全局边界**：`c4.boundaries[0]` 为内置虚拟项 `{ alias: 'global', type: 'global' }`，不跳过会污染边界清单与缩进层级。
  5. **`treeView` 虚拟根目录**：`treeView.root` 为虚拟 `/` 根（`level: -1`），直接渲染会在顶层多出一层伪目录。
  6. **额外 ES6 `Map` 集合（增补 `P-001`）**：`pie.sections`、`cynefin.domains`、`agentflow.connectors`、`architecture.nodes` / `architecture.groups`、`block.byId` 以及运行期 `c4.*Index`（`shapeIndex` / `boundaryIndex` / `relIndex`）均为 **ES6 `Map`**（误用 `Object.entries()` / `Object.keys()` 均静默返回 `[]`）。
  7. **`swimlane-beta` `model.type` 误判**：`parse('swimlane-beta ...')` 返回 `model.type === 'flowchart'`（因共用 `FlowchartModel`），仅读取 `model.type` 会丢失泳道语义，必须结合 `detectType(normalized)`（或 `model.mermaidType === 'swimlane'`）判别。
- **强制防线**：
  - **MUST** 在 `node-map.ts` / `ascii-renderer.ts` 对上述全部集合统一走 `Map`/`Set` 安全守卫（`instanceof Map` / `instanceof Set`）。
  - **MUST** 过滤 `sequence` 中 `from`/`to` 缺失的 `AUTONUMBER` 控制项；为 `er` 建立 `internalId → mapKey` 反查表；`mindmap` 取 `node.nodeId` 且仅从根节点展开；过滤 `c4` `alias === 'global'` 与 `treeView` 虚拟 `/` 根；优先使用 `detectType(normalized) ?? model.type` 识别 `swimlane`。
  - **NEVER** 假定 `entity.id === data-id`、`model.type === detectType()` 或 `model.messages` 内全部元素均为实体间消息。
- **回归验证点**：`tests/node-map.test.ts` 与 `tests/ascii-renderer.test.ts`（含 `sequenceDiagram` CJK + `autonumber` 精确 72 列对齐烟测，全量 `81/81 tests` 通过）；D4 棘轮 `Object.entries/keys/for..in` 在核心 AST 模块中命中数为 `0`。

---

### P-014：Node.js 20/22/24 内置 `fetch`（`undici`）忽略代理环境变量，需启动前设 `NODE_USE_ENV_PROXY=1`（`P-005` 扩展）

- **首次核验日期**：2026-12-19（Phase 6 线上 `GEMINI_API_KEY` 端到端联调实测）
- **受影响阶段与文件**：`Phase 6`；`bin/{pele-diagrams,agy-pele}{,.cmd,.ps1}`、`scripts/install.mjs`、`src/ai/client.ts`、`tests/wave1-foundation.test.ts`、`tests/ai-synergy.test.ts`
- **现象与风险**：与 [P-005](#p-005linux-本地-http-代理环境下-google-stitch-cliapi-需要-node_use_env_proxy1) 同源，Node.js 20/22/24 内置 `fetch`（基于 `undici`）在未显式设置 `NODE_USE_ENV_PROXY=1` 时默认忽略 `HTTPS_PROXY` / `HTTP_PROXY` / `https_proxy` / `http_proxy` / `ALL_PROXY` / `all_proxy`，导致 `pele-diagrams ai` 在代理环境下直连超时或网络失败。
- **根因分析**：Node.js 进程仅在启动时读取 `NODE_USE_ENV_PROXY=1` 来启用 `undici` 环境变量代理支持；子进程运行后再修改提示信息无法补救已启动的 HTTP 客户端。
- **强制防线**：
  - **MUST** 在所有跨平台启动垫片（`bin/{pele-diagrams,agy-pele}{,.cmd,.ps1}` 及 `scripts/install.mjs` Windows 垫片生成器）中，于 `NODE_USE_ENV_PROXY` 未设置或为空且存在上述 6 个代理变量之一时自动导出 `NODE_USE_ENV_PROXY=1`。
  - **MUST** 保留用户显式设置的 `NODE_USE_ENV_PROXY=0`（绝不强行覆盖）。
  - **MUST** 在 `src/ai/client.ts` 的 `PROXY_ENV_HINT` / `getProxyHint()` 中镜像检查相同 6 个代理变量，在网络/超时错误消息中给出明确指引。
- **回归验证点**：`tests/wave1-foundation.test.ts` 与 `tests/ai-synergy.test.ts`（全量 `89/89` 通过）；Phase 6 实测在**未预设** `NODE_USE_ENV_PROXY` 的 shell 中通过 `pele-diagrams ai` 成功完成 `gemini-decision-2` 与 `gemini-4-hydrogen` 线上调用。

---

### P-015：`gemini-decision-2` OpenAPI `ScoreQuestion.criteria` 为零基索引（`0..5`），5 元素数组将期望分上限截断在 `4.0`

- **首次核验日期**：2026-12-19（Phase 6 线上 `gemini-decision-2` E2E 实测）
- **受影响阶段与文件**：`Phase 6`；`src/ai/drift-audit.ts`、`tests/ai-synergy.test.ts`
- **现象与风险**：上游 `POST /v1beta/decisions` OpenAPI 将 `ScoreQuestion.criteria` 定义为**零基索引**（数组下标 `k` 对应分值 `k`，期望值 `score = sum_k k * probability_k`）。此前 `src/ai/drift-audit.ts` 误传入 5 个元素（`'1 - Obsolete'`..`'5 - Accurate'`），导致最高可能得分被数学截断在 `4.0`，而默认阈值 `minFidelityScore` 为 `3.5`（按 `[0, 5]` 标定），极易把准确图表误判为低保真或压缩打分区分度。
- **根因分析**：将 1–5 语义标签数组下标误假定为 `1`-based，未对照 OpenAPI 的 `0`-based 加权期望公式。
- **强制防线**：
  - **MUST** 使用 6 项零基量表 `criteria`（下标 `0..5` 分别对应 `0`–`5` 分档）。
  - **MUST** 在 Mock 契约单测与校准逻辑中同时覆盖边界值 `noul` 全闭区间 `[0, 1]`（实测线上受控漂移返回 `noul=0.9905295250297496 > 0.99`，超出旧 `decision-1` 的 `[0.01, 0.99]` 假设）。
  - **NEVER** 仅凭英文文案前缀（`'1 - ...'`）假定服务端评分从 `1` 开始计分。
- **回归验证点**：`tests/ai-synergy.test.ts` 与 Phase 6 线上实测（对齐 `README.md` 得分 **`4.340748177247525`** `> 4.0`；受控漂移得分 **`0.3755531460209941`** `< 1.0`、`noul=0.9905295250297496`）。

---

### P-016：`npm 11.19.0` `npm publish` 会自动修正并剥离带 `"./"` 前缀的 `package.json` `bin` 路径

- **首次核验日期**：2026-12-19（Phase 6 `npm publish --dry-run` 实测）
- **受影响阶段与文件**：`Phase 6`；`package.json`、`tests/wave1-foundation.test.ts`
- **现象与风险**：在 `npm 11.19.0` 执行 `npm publish --dry-run` 时，`"bin": { "pele-diagrams": "./dist/cli.cjs", "agy-pele": "./dist/cli.cjs" }` 触发自动修正告警并**直接从打包清单移除 `bin` 项**（`"bin[pele-diagrams]" script name dist/cli.cjs was invalid and removed`），若直接发布会导致用户全局安装或 `npx pele-diagrams` 无可执行命令。
- **根因分析**：新版 npm `normalize-package-data` / `publish` 校验对 `bin` 前缀 `"./"` 与 Windows `cmd-shim` 路径规范化更严格。
- **强制防线**：
  - **MUST** 在 `package.json` 中使用不带前导 `"./"` 的规范相对路径 `"dist/cli.cjs"`（同时兼容 Windows `cmd-shim` 与 `npm 11.x`）。
  - **MUST** 在发布前运行 `npm publish --dry-run` 并解包核验 tarball 内 `package/package.json` 的 `bin` 字段完整保留、零 `npm warn publish` 自动修正告警。
  - **NEVER** 仅依赖 `npm pack --dry-run` 文件数检查而跳过 `npm publish --dry-run` 规范化告警检查。
- **回归验证点**：`tests/wave1-foundation.test.ts` `bin` 回归断言；Phase 6 `npm publish --dry-run` exit `0`、零自动修正告警、tarball `package/package.json` `bin` 实测为 `{"pele-diagrams":"dist/cli.cjs","agy-pele":"dist/cli.cjs"}`。

---

## 新高频陷阱登记模板（供 Mission II 出现 `>= 2` 次重复错误时追加）

```markdown
### P-XXX：<简短陷阱标题>

- **首次 / 复现日期与次数**：<YYYY-MM-DD（>= 2x）>
- **受影响阶段与文件**：<P1–P5 / 具体文件路径>
- **现象与风险**：<可观测报错摘要或静默错误行为>
- **根因分析**：<已证实的底层原因>
- **强制防线**：
  - **MUST** ...
  - **NEVER** ...
- **回归验证点**：<对应测试文件、棘轮 grep 或 D1–D6 门禁>
```
