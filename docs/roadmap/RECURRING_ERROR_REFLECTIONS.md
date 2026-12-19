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
