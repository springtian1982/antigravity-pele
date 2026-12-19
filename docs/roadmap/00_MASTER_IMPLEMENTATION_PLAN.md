# `pele-diagrams` 总实施计划（`v0.1.0` → `v1.0.0`）

> **文档角色**：Mission II 多智能体协同执行的唯一总控索引、需求追溯矩阵、验证门禁标准与状态追踪表。  
> **上游依据**：[生态调研与演进提议（2026-12）](ecosystem-analysis-and-proposals.md) · [下一代架构升级设计蓝图（v0.2 → v1.0）](architecture-v2-upgrade-design.md)  
> **配套账本**：[架构与执行决策日志（ADR）](EXECUTION_DECISION_LOG.md) · [高频陷阱与反模式反思录](RECURRING_ERROR_REFLECTIONS.md)  
> **基线状态**：`antigravity-pele v0.1.0`（引擎 `obsidianmd/pele v1.13.0`）；**Mission I**（`M1.1` 治理基建、`M1.2` P1–P5 档案与契约冻结、`M1.3a` 索引同步与 ADR-006/007、`M1.3b` 冷眼审计及 **`M1.3c` 4 项契约缺口与建议项闭环修复**）已完成（2026-12-19）。

---

## 1. 阶段依赖有向无环图（Dependency DAG）

```mermaid
flowchart TD
  M11["M1.1 治理基建与上下文分层<br/>(AGENTS.md / .agents/rules / 账本)"]
  P1["P1 / Wave 1 (v0.2.0)<br/>合规更名、PLUGIN_DATA、5 族主题与 CI 模板"]
  P2["P2 / Wave 2A (v0.5.0)<br/>MCP Apps 后端、ui:// 协议与预览 server 抽离"]
  P3["P3 / Wave 2B (v0.5.0)<br/>Stitch UI/UX、card/studio/file-viewer 前端"]
  P4["P4 / Wave 3 (v0.8.0)<br/>node-map 语义检查器与 AST 终端 ASCII 渲染"]
  P5["P5 / Wave 4 (v1.0.0)<br/>AI 协同套件、Sidecar 退役与 Marketplace 发布"]
  QA5["Phase 5 终验与发布审计<br/>(D1–D6 视觉渲染 + 最终发布报告)"]

  M11 --> P1
  P1 --> P2
  P2 --> P3
  P2 --> P4
  P3 --> P4
  P3 --> P5
  P4 --> P5
  P5 --> QA5
```

> **并行提示**：P2 冻结 `ui://` 资源协议与 `structuredContent` / `pele_app_*` 契约后，P3（UI 前端与 Stitch 视觉构建）与 P4 的纯核心部分（`src/core/node-map.ts`、`src/core/ascii-renderer.ts`）可在严格互斥的 `OWNED_FILES` 锁下并行推进；`src/apps/node-inspector.ts` 在 P3 前端壳落盘后合入；最终统一经 P5 集成与 Phase 5 终验。

---

## 2. 100% 需求追溯矩阵（Proposals 1–4 & 设计蓝图 §§1–7）

所有阶段 Dossier（`docs/roadmap/plans/P1..P5*.md`）已完成编写并与实测源码交叉核验；终验报告 [FINAL_VERIFICATION_REPORT.md](FINAL_VERIFICATION_REPORT.md) 已于 Phase 5 完成出具（**`PASS` — 0 blocking defects**）。下表精确引用各 Dossier 真实章节号，确保**无任何一条需求遗漏**：

| 需求来源 | 编号 / 章节 | 需求要点 | 目标阶段 Dossier（真实章节映射） | 关键验证门禁 |
| :--- | :--- | :--- | :--- | :--- |
| **提议 1（P0）** | P1-1 / §3.1 | 引入 `@modelcontextprotocol/ext-apps`（目标 `v2.2.0`，`zod` 仅留 `devDependencies`），实现 `initialize` 能力协商与 `PELE_UI_DEV_DIR` 开发态直读 | [P2 §2.1–2.2, §2.7, §3.1](plans/P2_Wave2A_MCP_Apps_Backend_and_Preview.md) | D1, D3, D5 |
| **提议 1（P0）** | P1-2 / §3.2 | `ui://pele/card.html`（ADR-009 修订为 `< 350 KiB` raw / `< 100 KiB` gzip，零 `pele`，`scrollable: false` 解锁 `maxHeight=10000`，严禁挂 `aux_pane`/`global`） | [P2 §2.2–2.4](plans/P2_Wave2A_MCP_Apps_Backend_and_Preview.md) + [P3 §1.2, §2.3–2.6, §3.2](plans/P3_Wave2B_MCP_Apps_UIUX_Stitch_Frontend.md) | D1, D5, D6 |
| **提议 1（P0）** | P1-3 / §3.2–3.3 | `ui://pele/studio.html`（`< 1.8 MiB`，`aux_pane` + `hideFloatingComposer: true` + `global`，全参数可选支持 `{}` 手动启动，`pele_open_in_studio` 仅作分发别名） | [P2 §2.2–2.4](plans/P2_Wave2A_MCP_Apps_Backend_and_Preview.md) + [P3 §1.2, §2.1–2.5, §3.2](plans/P3_Wave2B_MCP_Apps_UIUX_Stitch_Frontend.md) | D1, D2, D6 |
| **提议 1（P0）** | P1-4 / §3.2–3.3 | `ui://pele/file-viewer.html`（`< 1.8 MiB`，`file` 入口接管 `.mmd`/`.mermaid`，`antigravity-file://` 经 `resources/read` text/blob 与 `com.google.antigravity/resources/write` 保存） | [P2 §2.2–2.4](plans/P2_Wave2A_MCP_Apps_Backend_and_Preview.md) + [P3 §1.2, §2.2–2.4, §3.3](plans/P3_Wave2B_MCP_Apps_UIUX_Stitch_Frontend.md) | D1, D6 |
| **提议 1（P0）** | P1-5 / §3.3–3.4 | `pele_app_*` 五个内部 RPC、`[App-Internal RPC]` 防 `agy` CLI 暴露、`<= 800 KiB` `blobs/` 分块拉取、`<10ms` `size-changed`、`RpcQueue(4)`、`300ms` 草稿防抖（无 teardown / 无 `localStorage`） | [P2 §2.3–2.5](plans/P2_Wave2A_MCP_Apps_Backend_and_Preview.md) + [P3 §2.4–2.5, §3.3](plans/P3_Wave2B_MCP_Apps_UIUX_Stitch_Frontend.md) | D1, D4, D6 |
| **提议 1（P0）** | P1-6 / §1.1, §2.1, §7.2 | P2 抽离 `src/preview/{studio-ops,server}.ts` 仅供 `agy-pele preview --watch`（保留 4 项安全加固）；P5 正式退役 `sidecars/pele_studio/` 与 `src/sidecar/` 并经 ADR-006 更新 `tests/core.test.ts` L227–228；保留 `upgrader.ts`/`upgrade-cards` | [P2 §1.2, §2.6, §2.8](plans/P2_Wave2A_MCP_Apps_Backend_and_Preview.md) + [P5 §1.1, §3.1–3.2, §4](plans/P5_Wave4_AI_Synergy_Marketplace_Release.md) | D2, D3, D4, D5 |
| **提议 1（P0）** | P1-7 / §3.5 | `src/core/node-map.ts`（20 类实测原生 `data-id` 与 `sourceFile`↔`filePath`）+ `src/apps/node-inspector.ts`（`updateModelContext` 胶囊、`sendMessage` 含 `target: "new"`、`toggle-aux-pane` 含 `-32601` 优雅降级） | [P4 §1.2–1.3, §2.2–2.3, §3.1–3.2](plans/P4_Wave3_Node_Inspector_and_Terminal_ASCII.md)（P3 §2.5 B 预留 `#pele-inspector-bar` 槽位） | D1, D6 |
| **提议 2（P1）** | P2-1 / §2.1–2.2 | 品牌前缀合规：`pele-diagrams` / `Pele Diagrams`，权威 `.antigravity-plugin/plugin.json` + `$schema`/`license`/`keywords` + 根 `plugin.json` 字节同步 + 可选 `.claude-plugin/plugin.json` + `assets/logo.svg`（实测 10.94% 留白）亮暗背景复核 | [P1 §1.1–1.2, §2.1](plans/P1_Wave1_Foundation_Compliance_Themes_CI.md) + [P5 §1.1, §2.5](plans/P5_Wave4_AI_Synergy_Marketplace_Release.md) | D5, D6 |
| **提议 2（P1）** | P2-2 / §2.3 | `mcp_config.json` 改用 `"pele"` 短键与 `"${PLUGIN_ROOT}/dist/mcp.cjs"`（保留 `"command": "node"` 兼容 `agy-node`，前缀 23 字符）；暂存目录 `validate:staging` 收敛 ADR-002；`serverInfo.name` 延后至 P2 切换保 Wave 1 D3 全绿（ADR-007） | [P1 §1.1, §2.1, §3.2](plans/P1_Wave1_Foundation_Compliance_Themes_CI.md) + [P2 §2.2](plans/P2_Wave2A_MCP_Apps_Backend_and_Preview.md) | D1, D3, D5 |
| **提议 2（P1）** | P2-3 / §1.1, §2.3 | `${PLUGIN_DATA}` 状态持久化（`preferences.json`、`studio-index.json` 上限 100、`drafts/`、`blobs/`）及旧 `sidecar_data/antigravity-pele/pele_studio` 只读一次性迁移 | [P1 §2.2, §3.2](plans/P1_Wave1_Foundation_Compliance_Themes_CI.md) + [P2 §1.1, §2.5](plans/P2_Wave2A_MCP_Apps_Backend_and_Preview.md) | D1, D2 |
| **提议 2（P1）** | P2-4 / §2.3, §6 | `package.json` 双 `bin`（`pele-diagrams` & `agy-pele`）、`bin/pele-diagrams*` 垫片、`pele-diagrams mcp` 子命令与 `npx -y pele-diagrams mcp` 跨客户端分发、Agent Plugins 1.1.0 & Marketplace / npm 发布清单 | [P1 §1.2, §2.1, §2.4](plans/P1_Wave1_Foundation_Compliance_Themes_CI.md) + [P5 §2.5, §4](plans/P5_Wave4_AI_Synergy_Marketplace_Release.md) | D2, D5 |
| **提议 3（P2）** | P3-1 / §4.1 | `src/core/ascii-renderer.ts` 零依赖 AST Unicode/ASCII 渲染（五大图表族、CJK 列宽、`maxWidth=80` 默认，接入 `render -f ascii\|unicode` 与无 UI 宿主降级，可选 `--format kitty\|iterm2` 探测回退） | [P4 §1.3, §2.4–2.5, §3.1–3.2](plans/P4_Wave3_Node_Inspector_and_Terminal_ASCII.md) | D1, D2 |
| **提议 3（P2）** | P3-2 / §4.2 | `src/core/palette.ts` 扩展 5 族 11 变体作用域主题（`host`/`flexoki`/`gov`/`github`/`print-mono` 及单色线型），严禁污染宿主 `:root`，`host` 映射 MCP Apps `--color-*` 并动态同步 `onhostcontextchanged` | [P1 §2.3, §3.2](plans/P1_Wave1_Foundation_Compliance_Themes_CI.md)（色板与 `card.ts`/`svg-export-client.ts`）+ [P3 §1.2, §2.4](plans/P3_Wave2B_MCP_Apps_UIUX_Stitch_Frontend.md)（动态桥接） | D1, D4, D6 |
| **提议 3（P2）** | P3-3 / §4.3 | `check --format text\|json\|github-actions` 诊断输出、`hook post-edit <file>`（`<5ms`）、`templates/` 三个可选模板（`github-actions-pele-check.yml`、`pre-commit-pele-check.sh`、`workspace-hooks.json`），插件根目录保持零默认活跃 Shell Hook | [P1 §2.4–2.5, §3.2](plans/P1_Wave1_Foundation_Compliance_Themes_CI.md) | D1, D5 |
| **提议 4（P3）** | P4-1 / §1.1, §5.1 | 离线零 Key 核心不变量 + 捆绑 `agents/pele-architect.md`（frontmatter 仅 `name`/`description`/`license`，适配 `Gemini Helium`/`Hydrogen`，兼容 `antigravity-preview-09-2026` 云端沙盒） | [P5 §1.1, §2.1–2.2, §3.1](plans/P5_Wave4_AI_Synergy_Marketplace_Release.md) | D4, D5 |
| **提议 4（P3）** | P4-2 / §5.2 | 隔离 `src/ai/{client,drift-audit,from-image,index}.ts` → 懒加载 `dist/ai-cli.cjs`（Node 20 原生 `fetch` + `Api-Revision: 2026-05-20`）：`ai audit-drift`（`gemini-decision-2`、`noul` `[0,1]`、`score` 双置信度、`.pele-drift.json`）与 `ai from-image`（`gemini-4-hydrogen`/`neon`/`carbon`、`thinking_level`、禁废弃参数、`previous_interaction_id` `<=2` 轮自修复） | [P5 §1.1, §2.4, §3.1–3.2, §4](plans/P5_Wave4_AI_Synergy_Marketplace_Release.md) | D1, D4, D5 |
| **提议 4（P3）** | P4-3 / §5.3 | 更新 `rules/AGENTS.md`（单点锁归属 P3 Stage 2.3，按 P2 §2.7 草案切换至 MCP Apps 路由）与 `skills/pele-mermaid/SKILL.md`（P5 升级：MCP Apps + ASCII + Pele/`gemini-nano-banana-3` `svg_layering` 双引擎路由，省略 `max_output_tokens`，`timeout>=300_000` ms） | [P2 §2.7](plans/P2_Wave2A_MCP_Apps_Backend_and_Preview.md)（草案）+ [P3 §3.1–3.2](plans/P3_Wave2B_MCP_Apps_UIUX_Stitch_Frontend.md)（`rules/AGENTS.md` 落盘）+ [P5 §2.3, §3.1–3.2](plans/P5_Wave4_AI_Synergy_Marketplace_Release.md)（`SKILL.md` 定稿） | D5 |
| **蓝图 §§1–7** | §1.1 / §7.1–7.2 | 四道写回安全防线、33 图表回归、SPDX/shebang、全仓文档 `--strict-mermaid --format github-actions` 零告警、宿主实机/降级矩阵、性能/体积红线（P95 `<2ms`、`card.html < 150 KiB`、CSP 零外域）、上下文反腐化 GC 与 7 项风险核验 | 贯穿 P1–P5，汇总于 `docs/roadmap/FINAL_VERIFICATION_REPORT.md`（Phase 5 产出） | D1–D6 全门禁 |

> **跨 Dossier 契约已收敛（M1.3c 闭环）**：`PelePreferences` 字段（P1/P2/P3 全一致）、`DRAFT_KEY_HEX_RE`/`BLOB_ID_RE`/`DEFAULT_BLOB_LIMITS`（`maxFiles=50, maxTotalBytes=100 MiB, maxAgeMs=7d`，由 `src/core/studio-store.ts` 单一导出并被 `src/preview/studio-ops.ts` 复用）、`host` 危险色变量链 `var(--color-text-danger, var(--destructive, #af3029))` 以及 `src/preview/server.ts` 归入 P5 子锁 `5B` 均已于 M1.3c 统一对齐，详见 [ADR-007](EXECUTION_DECISION_LOG.md)。

---

## 3. 多智能体协同、互斥文件锁与 `send_message` 防冲突协议

### 3.1 七大专业角色分工

| 角色 ID | 核心职责 | 典型写入边界（按任务 Dossier 精确锁定） |
| :--- | :--- | :--- |
| **`architecture-planner`** | 维护 `docs/roadmap/plans/P1..P5*.md` 技术方案、契约接口与风险矩阵；协调跨阶段边界 | `docs/roadmap/plans/*.md` |
| **`context-governance-architect`** | 维护根 `AGENTS.md`、`.agents/rules/*.md`、`00_MASTER_IMPLEMENTATION_PLAN.md`、`EXECUTION_DECISION_LOG.md`、`RECURRING_ERROR_REFLECTIONS.md` 与里程碑反腐化 GC | 上述治理文件（不触碰业务 `src/`） |
| **`backend-core-engineer`** | `src/core/`、`src/mcp/`、`src/cli/`、`src/preview/`、`scripts/build.mjs`、`plugin.json`/`.antigravity-plugin/`、`mcp_config.json`、`templates/` 及对应单元/集成测试 | 后端内核、MCP 协议与 CLI |
| **`ui-ux-stitch-engineer`** | Google Stitch 设计稿对接、`src/apps/`、`dist/ui/*.html` 打包样式、5 族主题动态桥接、无障碍与 D6 视觉质量修复 | `src/apps/*`、UI 样式与前端构建配置 |
| **`ai-synergy-engineer`** | `src/ai/` → `dist/ai-cli.cjs`、`agents/pele-architect.md`、`skills/pele-mermaid/SKILL.md` 双引擎路由及 Mock HTTP 契约测试 | `src/ai/*`、`agents/*`、`skills/*`（不碰核心 `src/core/`） |
| **`independent-qa-critic`** | 冷眼零信任审计：独立执行 D1–D6 验证、检查断言未被弱化、审校 Stitch 渲染截图与文档一致性，出具通过/打回结论 | 默认只读 + `docs/roadmap/FINAL_VERIFICATION_REPORT.md`（审计报告） |
| **`release-git-operator`** | 按原子流程执行作用域暂存、语义化 Commit、回填精确 `git rev-parse --short HEAD` SHA、打包暂存态 `agy plugin validate --strict` 与发布清单核对 | Git 操作与 `dist/` 发布校验（不擅改业务代码） |

### 3.2 互斥文件锁与 Peer `send_message` 协作规范

1. **严格不相交锁（Disjoint Ownership Lock）**：并发执行的任意两个 Subagent，其 `OWNED_FILES` 集合交集必须为空（`A ∩ B = ∅`），且各自明确列出 `FORBIDDEN_FILES`。
2. **越界熔断与 Peer 协商**：若执行中发现必须修改他人锁定文件或 `FORBIDDEN_FILES`，**立即停手**，通过 `send_message` 向父编排器或对应负责人发送变更诉求（原因、最小 diff 建议、影响面），获批准后方可调整锁表或交由原负责人处理。
3. **禁止“顺手改”**：不得顺带改动未授权的既有文件、无关的未提交修改，或在无 ADR 支撑下更改公共契约签名。

---

## 4. 全局 D1–D6 验证门禁定义

| 门禁 | 名称 | 验收标准与典型手段 |
| :--- | :--- | :--- |
| **D1** | **专属单元测试（Dedicated Unit Tests）** | 为每项新增模块、契约、错误码与边界条件补齐 `node:test` 用例（如 `PLUGIN_DATA` 迁移、5 族主题、`ui://` 资源读取、`oversized` 分块、`HASH_CONFLICT`、`node-map` AST 映射、ASCII 80 列快照、AI API 请求头/无废弃字段 Mock 测试）。 |
| **D2** | **差分等价性（Differential Equivalence）** | 证明迁移/双轨能力行为等价（如 `pele-diagrams` 与 `agy-pele` CLI 输出一致、`sidecar_data` → `${PLUGIN_DATA}` 迁移数据一致、`src/preview/server.ts` 与原 Sidecar HTTP 安全/鉴权/409 冲突行为一致）。 |
| **D3** | **零妥协既有回归（Zero-Compromise Regression）** | 既有 `tests/core.test.ts`、`tests/cli.test.ts`、`tests/mcp-sidecar.test.ts` 全量通过；**严禁弱化、跳过或删除既有断言**（若因契约演进如退役 Sidecar 须调整断言路径，必须先记 ADR）。 |
| **D4** | **零残留旧模式棘轮（Zero-Residual Ratchet）** | 静态扫描确认零禁忌残留：零写入宿主 `:root`、零 `100vh`、零 `font-size: <12px`、核心产物零 `@google/genai` 与外网 CDN URL、`src/ai/` 零 Gemini 4 废弃参数（`temperature`/`top_p`/`top_k`/`thinking_budget`）、`v1.0` 发布包零 `sidecar_sdk`。 |
| **D5** | **全栈构建/插件/文档 CI 门禁（Full-Stack CI）** | `npm run typecheck` 通过；`npm test` 通过；`node dist/cli.cjs check . --strict-mermaid --format github-actions` 0 error / 0 warning；`agy plugin validate --strict --json`（按 ADR-002 收敛口径）通过；`dist/` SPDX/上游版权头与 `cli.cjs` shebang 完整；根 `AGENTS.md` 与 `.agents/rules/*.md` 均 `< 9,000` 字节 UTF-8。 |
| **D6** | **无头 Chromium 视觉与计算样式门禁（Visual QA）** | 在无头 Chromium 渲染 `card.html`、`studio.html`、`file-viewer.html` 与 5 族主题亮/暗态：实测计算字号 `>= 12px`、对比度可读、无水平/垂直溢出裁切、`<10ms` 首帧 `size-changed` 策略、`card.html < 350 KiB raw / < 100 KiB gzip`（ADR-009），并对照 Stitch 设计基准归档截图至 `FINAL_VERIFICATION_REPORT.md`。 |

---

## 5. 阶段执行状态总表（Phase Execution Status Tracker）

| 阶段 | Dossier / 报告路径 | 状态 | 负责 Subagent | 审计结果 | Commit SHA | 备注 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **P1 / Wave 1** | `docs/roadmap/plans/P1_Wave1_Foundation_Compliance_Themes_CI.md` | `[x] DONE` | `backend-core-engineer` | `PASS (with latency caveat logged in ADR-008/P-007)` | `3df611b` | 合规更名 `pele-diagrams`、`"pele"` 短键、`${PLUGIN_ROOT}`/`${PLUGIN_DATA}`、5 族主题、`--format github-actions`、`hook post-edit`、`templates/`、ADR-002 校验口径（Backfill #2 已回填；本地提交 `ahead 1`，待最终发布时推送） |
| **P2 / Wave 2A** | `docs/roadmap/plans/P2_Wave2A_MCP_Apps_Backend_and_Preview.md` | `[x] DONE` | `backend-core-engineer` | `PASS + SEC-01/02 hardened` | `8a4ff63` | `@modelcontextprotocol/ext-apps@2.2.0`、`ui://` 路由、`pele_app_*`、`800 KiB` 分块、`src/preview/server.ts` 抽离、`SEC-01`/`SEC-02` 加固复验、`33/33 tests`、`validate-staging` 0 findings（Backfill #2 已回填；本地提交 `ahead 2`，待最终发布时推送） |
| **P3 / Wave 2B** | `docs/roadmap/plans/P3_Wave2B_MCP_Apps_UIUX_Stitch_Frontend.md` | `[x] DONE` | `ui-ux-stitch-engineer` | `PASS + SEC-01/02 hardened` | `8a4ff63` | Stitch Canvas（`1205415814815624912`）+ 8 项精细调整、`card.html` `307300 B raw / 82570 B gzip`（ADR-009）、`studio.html`/`file-viewer.html`、`rules/AGENTS.md` 更新、`Stitch + 33/33 tests`（D6 Chromium 截图移至 Phase 5；Backfill #2 已回填；本地提交 `ahead 2`，待最终发布时推送） |
| **P4 / Wave 3** | `docs/roadmap/plans/P4_Wave3_Node_Inspector_and_Terminal_ASCII.md` | `[x] DONE` | `backend-core-engineer` + `ui-ux-stitch-engineer`（锁分离） | `PASS (0 blocking)` | `0a8da20` | `node-map.ts` + `node-inspector.ts`（零 `pele`/`node-map` 入 `card.html`）+ `ascii-renderer.ts`（`renderAsciiDiagram`/`renderTerminalGraphic`）+ CJK 实测；`card.html` `322910 B raw / 87132 B gzip`（ADR-009）、`81/81 tests`、`validate-staging` 0 findings、D4 清零、`NB-1`..`NB-4`（详见 ADR-011 / P-013；D6 Chromium 截图在 Phase 5；Backfill #2 已回填；本地提交 `ahead 3`，待最终发布时推送） |
| **P5 / Wave 4** | `docs/roadmap/plans/P5_Wave4_AI_Synergy_Marketplace_Release.md` | `[x] DONE` | `ai-synergy-engineer` + `backend-core-engineer` + `release-git-operator` | `PASS (0 blocking)` | `2ae36bb` | `agents/pele-architect.md`、隔离 `dist/ai-cli.cjs`（Phase 6 更新至 `1,093,465 B`）、Sidecar 物理退役（ADR-006）、`v1.0.0` 全端升版（ADR-012）、`86/86` → Phase 6 `89/89 tests`、`validate-staging` 0 findings、`npm pack --dry-run` `28 files`（Backfill #2 已回填；路线图收口提交 `a02abbc` 已推送 `origin/main`） |
| **Phase 5 终验** | [docs/roadmap/FINAL_VERIFICATION_REPORT.md](FINAL_VERIFICATION_REPORT.md) | `[x] DONE` | `independent-qa-critic` | `PASS (0 blocking)` | `2ae36bb` | 全量 D1–D6 门禁通过、Chrome `159.0.8154.6` 8/8（Phase 6 扩至 `9/9`）截图实审通过（`docs/roadmap/visual-qa/`，4 项视觉缺陷已修复、`NB-1` 已对齐）、`pele.render()` P95 `1.663ms`（Backfill #2 已回填；收口提交 `a02abbc`） |
| **Phase 6 实机闭环** | [docs/roadmap/FINAL_VERIFICATION_REPORT.md §7](FINAL_VERIFICATION_REPORT.md) | `[x] DONE` | `backend-core-engineer` + `ai-synergy-engineer` + `ui-ux-stitch-engineer` + `context-governance-architect` | `PASS (0 blocking)` | `8e3495e` | 代理垫片 `NODE_USE_ENV_PROXY=1`（P-014）、`install.mjs` 单清单安装 + `--cleanup-legacy` + `63/63` 卡片升级、Live Antigravity Desktop LS + 3 配置 SEP-1865 E2E、`gemini-decision-2` 零基六档量表（P-015）与 `gemini-4-hydrogen` 线上 E2E、`09-logo-light-dark.png`（`9/9 PASS`）、`package.json` `bin` 规范化（P-016）、`89/89 tests`、`npm publish --dry-run` 零告警（`ADR-013`；Backfill #2 已回填；`v1.0.0` 附注标签、推送 `origin` 与 GitHub Release 随即基于回填提交执行） |

> **执行进展备注**：`M1.1`–`M1.3c` 治理与契约基建已完成（`a3a4a6e`）。**Wave 1 (`P1`)**（`3df611b`）、**Wave 2 (`P2` + `P3`)**（`8a4ff63`）、**Wave 3 (`P4`)**（`0a8da20`）与 **Wave 4 (`P5`) + Phase 5 终验**（`2ae36bb`）均已完成并经收口提交 `a02abbc` 归档。**Phase 6 实机闭环**（[ADR-013](EXECUTION_DECISION_LOG.md)、`P-014`–`P-016`）已完成全部离线/实机宿主/线上 Gemini API/Logo 截图/`npm publish --dry-run` 验证、Backfill #1、原子提交 `8e3495e`（`29 files changed, 1612 insertions(+), 163 deletions(-)`）与 **Backfill #2**；全部阶段（`P1`–`P5` + `Phase 5` + `Phase 6`）均为 **`[x] DONE`**，仅剩公网 `npm publish`（`ENEEDAUTH` 待用户登录）与 `claude` CLI（本机未安装）两项真实外部边界。`v1.0.0` 附注标签、推送 `origin` 及 GitHub Release 随即基于本次回填提交执行。

---

## 6. 强制原子提交与回填工作流（Atomic Commit & Backfill Workflow）

每个阶段/子任务必须严格按以下 **5 步闭环** 执行，**严禁跳步、严禁先提交后补审、严禁手填虚假 SHA**：

```mermaid
flowchart LR
  S1["1. Implement<br/>(仅改 OWNED_FILES 并重建 dist/)"]
  S2["2. Audit<br/>(independent-qa-critic 跑 D1–D6)"]
  S3["3. Backfill #1<br/>(回填 Dossier §5 + 状态表 + 账本)"]
  S4["4. Atomic Commit<br/>(release-git-operator 作用域提交)"]
  S5["5. Backfill #2<br/>(写入真实 short SHA 到 §6 + 状态表)"]

  S1 --> S2 --> S3 --> S4 --> S5
  S2 -.->|"不通过：打回修复"| S1
```

1. **Implement**：严格在任务 `OWNED_FILES` 内编码；凡改动 `src/` 或 `scripts/`，同步运行 `npm run build` 更新预构建产物。
2. **Audit**：交由 `independent-qa-critic` 独立执行对应 D1–D6 门禁并核查 `git diff`，未通过则打回第一步。
3. **Backfill #1（结果入账）**：将真实命令输出、测试数量、体积指标、视觉结论写入对应阶段 Dossier `§5`、本文件第 5 节状态表以及 [ADR 账本](EXECUTION_DECISION_LOG.md) / [陷阱反思录](RECURRING_ERROR_REFLECTIONS.md)。
4. **Atomic Commit**：由 `release-git-operator` 仅暂存本任务作用域文件，提交单一职责的原子 Commit（切勿混入无关未提交文件）。
5. **Backfill #2（SHA 入账）**：运行 `git rev-parse --short HEAD` 获取真实 Commit SHA，回填至阶段 Dossier `§6` 与本文件第 5 节状态表（保持可审计闭环）。
