# `pele-diagrams v1.0.0` 终验与全任务零信任审计报告

> **审计角色**：`independent-qa-critic`（严格只读生产代码、测试、清单、`dist/` 与治理规则；仅生成 `docs/roadmap/visual-qa/` 截图取证与本报告）  
> **审计日期**：2026-12-19  
> **审计范围**：Phase 5 Step 5.2 终验 + **Phase 6 实机宿主联调、线上 Gemini API E2E、Logo 视觉核验、`bin` 规范化与发布收口**  
> **审计基线**：提交链 `a3a4a6e` → `3df611b` → `8a4ff63` → `0a8da20` → `2ae36bb` → `a02abbc` → `8e3495e`（Phase 6 Backfill #2 已回填；`v1.0.0` 附注标签、推送 `origin` 与 GitHub Release 随即基于回填提交执行）  
> **最终放行结论**：**`PASS`（0 阻塞缺陷；全部 D1–D6 门禁、9/9 视觉 QA、实机 Antigravity 宿主联调、3 配置跨宿主 SEP-1865 E2E 及线上 Gemini API E2E 均已通过；仅剩 2 项真实外部边界诚实披露）**

---

## 1. 执行摘要（Executive Summary）

本次零信任独立复验在 `/home/springtian/code_projects/antigravity_pele` 实机执行了完整类型检查、严格 UI 打包、全量单元测试、单清单暂存态插件校验、全仓严格 Mermaid 校验、npm 发行包预览、AI 懒加载 CLI 冒烟、双端版本一致性、D4 零残留棘轮扫描及 Chrome `159.0.8154.6` 无头渲染 9 场景截图复验（Phase 5 `8/8` PNG 逐张多模态视觉人工审查 + Phase 6 新增 `09-logo-light-dark.png` 核验）。

| 核心指标 | 实测结果 | 门槛 / 预期 | 判定 |
| :--- | :--- | :--- | :--- |
| TypeScript 类型检查（`npm run typecheck`） | `EXIT=0` | `0` 错误 | **PASS** |
| 严格构建与产物体积（`node scripts/build.mjs --require-ui`） | `card.html` `324,499 B` raw / `87,517 B` gzip（`gzip -c`: `87,139 B`）；`studio.html` `1,091,498 B`；`file-viewer.html` `1,048,363 B` | `card <= 358,400 B` raw & `<= 102,400 B` gz；`studio`/`viewer <= 1,887,436 B`（ADR-009） | **PASS** |
| 全量测试套件（`npm test`） | `tests 89, suites 9, pass 89, fail 0, cancelled 0, skipped 0`（`7233.321089ms`） | `89/89 PASS`、`0` 跳过 | **PASS** |
| 插件暂存校验（`node scripts/validate-staging.mjs`） | `agents: 1, hooks: 0, mcpServers: 1, rules: 1, sidecars: 0, skills: 1, themes: 0, findings: []` | `0` 错误、`0` 告警（ADR-002） | **PASS** |
| 全仓 Mermaid 校验（`node dist/cli.cjs check . --strict-mermaid`） | `Checked 22 diagram(s) across 27 file(s): 0 error(s), 0 warning(s).` | `0` 错误、`0` 告警 | **PASS** |
| 治理上下文体积（`wc -c AGENTS.md .agents/rules/*.md`） | `7,716` / `5,691` / `5,889` / `4,594 B`（合计 `23,890 B`） | 每份 `< 9,000 B` UTF-8 | **PASS** |
| `pele.render()` 核心渲染性能（`n=200` ESM 实测） | `min=0.241ms` · `median=0.729ms` · **`p95=1.663ms`** · `max=4.024ms` | P95 `< 2ms` | **PASS** |
| D6 无头 Chromium 视觉 QA（`visual-verify.mjs`） | `9/9 scenarios passed`（含 `09-logo-light-dark.png`）；全部 `minFontSizePx = 12`、`sub12Count = 0`、`docOverflowX = 0px`、零 console/page/external/CSP 错误、零 `:root --pele-*` 泄漏 | `9/9` 通过且无视觉裁切/重叠/透底 | **PASS** |
| `sidecars/` 与 `src/sidecar/` 退役及版本一致 | 目录均已删除；根目录无 `hooks.json`；双清单 SHA-256 一致；`cli`/`agy-pele`/`pele-diagrams` 均输出 `pele-diagrams 1.0.0` | 完全退役、全端 `1.0.0` | **PASS** |
| `npm publish --dry-run` 打包清洁度 | `28 files` / `1.9 MB` 压缩 / `6.1 MB` 解压 / `shasum: 8e61f1b01b9f848da7bda8c003de92d3438b3a43`；零自动修正告警；tarball `bin` 保留 `{"pele-diagrams":"dist/cli.cjs","agy-pele":"dist/cli.cjs"}` | 零开发态/治理文件泄漏、零告警 | **PASS** |

---

## 2. D1–D6 验证门禁逐项取证

| 门禁 | 实测命令与逐字摘要输出 | 结论 |
| :--- | :--- | :--- |
| **D1 专属单元测试** | `npm test` 涵盖 `ai-synergy.test.ts`（Mock HTTP 契约：`/v1beta/decisions`、`Api-Revision: 2026-05-20`、`noul [0,1]`、零基六档 `ScoreQuestion.criteria`、`score` 双置信度、`.pele-drift.json`、代理提示 `getProxyHint()`、`/v1/interactions` 自修复上限 2 轮共 3 请求、无 `GEMINI_API_KEY` 退出码 `2`、脱敏）、`apps-bridge.test.ts`（9 项：`RpcQueue(4)`、去重、`300ms` 防抖、无 `zod` 透传 schema）、`mcp-apps.test.ts`、`node-map.test.ts`、`ascii-renderer.test.ts`、`wave1-foundation.test.ts`（含代理垫片与 `bin` `"dist/cli.cjs"` 回归断言）→ **`tests 89, suites 9, pass 89, fail 0, skipped 0`** | **PASS** |
| **D2 差分等价性** | 1) 三端版本一致性：`node dist/cli.cjs --version`、`./bin/agy-pele --version`、`./bin/pele-diagrams --version` 均退出 `0` 且输出 `pele-diagrams 1.0.0`；<br>2) `src/preview/server.ts` 取代退役 `src/sidecar/server.ts` 后，安全测试（`401`/`403`/`200`/`409`）与 `ui.js`（`window.pelePreview`、`/api/save`）全通过；<br>3) `wave1-foundation.test.ts` 验证 `PLUGIN_DATA` 迁移及双 CLI 等价输出 | **PASS** |
| **D3 零妥协既有回归** | 逐行审计 `git diff tests/{core,mcp-apps,mcp-sidecar,wave1-foundation}.test.ts`：<br>- `tests/core.test.ts` 按 **ADR-006** 将版权断言列表从退役的 `sidecars/pele_studio/dist/{server.mjs,ui.js}` 演进为 `dist/ai-cli.cjs`、`dist/ui/studio.html`、`dist/ui/file-viewer.html`，并**新增**对 `dist/ui/card.html` 的 SPDX / 作者 / `@modelcontextprotocol/ext-apps` 强断言；<br>- `tests/mcp-sidecar.test.ts` 移除已删除的 `assetsDir` 参数并增强 `ui.js` `content-type` / `window.pelePreview` / `/api/save` 校验，100% 保留安全断言；<br>- `tests/mcp-apps.test.ts:208` 与 `tests/wave1-foundation.test.ts:72,101` 仅按发布版本将断言自 `0.5.0`/`0.2.0` 升至 `1.0.0` | **PASS** |
| **D4 零残留棘轮** | 对核心产物 `dist/{cli.cjs,mcp.cjs,mcp-worker.cjs,card-runtime.js,ui/*.html}` 扫描：<br>- `@google/genai`、`generativelanguage.googleapis.com`、`\/v1beta\/decisions`、`\/v1\/interactions`、`PELE_GEMINI_API_BASE`、`sidecar_sdk`、`100vh`、`font-size <12px`、`indexedDB`、`document.cookie`：**全部 0 命中**；<br>- `localStorage`：仅在 `dist/cli.cjs` 与 `dist/mcp-worker.cjs` 工具描述文案各出现 1 次（`"debounced at 300ms; replaces localStorage"`），**零运行时调用**；<br>- `dist/ui/*.html` 外网 HTTP/HTTPS 资源 URL：**全部 `0`**；均含 `<meta name="color-scheme" content="light dark">`；<br>- `dist/ui/card.html` 引擎隔离：零 `renderDiagram`、`detectType`、`parseFlowchart`、`parseSequence`、`swimlane-beta`、`railroad-ebnf`、`cynefin-beta`、`wardley-beta`、`eventmodeling`、`extractDiagramEntityMap`、`node-map`、`lucide`、`kepano`、`pele.parse`、`pele.render`（仅读取服务端 `structuredContent.mermaidType`）；对照 `studio.html` 与 `file-viewer.html` 均含 `swimlane-beta`；<br>- `src/ai/` 废弃参数（`temperature`/`top_p`/`top_k`/`thinking_budget`）与废弃模型（`gemini-4-argon`、`gemini-2.5-*`/`2.0-*`/`1.5-*`）：**严格仅出现在** `src/ai/client.ts:12-15` 与 `21-31` 的拦截黑名单定义中；`Api-Revision` 固定于 `src/ai/client.ts:201`；<br>- `src/` 内 `as any`：**`0`**；`@ts-ignore` / `@ts-expect-error`：**`0`**；<br>- `agents/pele-architect.md:60` 与 `skills/pele-mermaid/SKILL.md:14,128` 中 `sidecar://` 仅作为负面禁用提示出现；<br>- SPDX/版权与 shebang：`dist/cli.cjs` 首行 `#!/usr/bin/env node\n` 为 `true`（权限 `755`，`bin/pele-diagrams` 与 `bin/agy-pele` 均为 `755`）；全部 8 个 `dist/` 产物均含 `SPDX-License-Identifier: MIT` 与 `springtian@gmail.com`，且 5 个含 `pele` 产物（`cli.cjs`、`mcp-worker.cjs`、`ai-cli.cjs`、`studio.html`、`file-viewer.html`）均含 `kepano` 与 `Lucide Icons` | **PASS** |
| **D5 全栈构建/插件/文档/发行** | - `npm run typecheck`：`EXIT=0`<br>- `node scripts/build.mjs --require-ui`：`EXIT=0`；`ai-cli.cjs`: `1,093,465 B`（Phase 6 更新）；`cli.cjs`: `1,211,208 B`；`mcp-worker.cjs`: `1,246,287 B`；`mcp.cjs`: `10,522 B`；`card-runtime.js`: `11,768 B`；`card.html`: `324,499 B` raw / `87,517 B` node-gzip default（`level 9`: `87,236 B`，CLI `gzip -c`: `87,139 B`）；`studio.html`: `1,091,498 B` raw / `373,276 B` gz；`file-viewer.html`: `1,048,363 B` raw / `360,513 B` gz<br>- `node scripts/validate-staging.mjs`：`EXIT=0`，JSON `manifest: ".antigravity-plugin/plugin.json"`、`name: "pele-diagrams"`、`components: { agents: 1, hooks: 0, mcpServers: 1, rules: 1, sidecars: 0, skills: 1, themes: 0 }`、`findings: []`<br>- `cmp .antigravity-plugin/plugin.json plugin.json`：字节完全一致（SHA-256 `15b11191cd24cefba4e47329cef52cb73ad2a1101c54089b4db6016d9d7b6ea1`）<br>- `node dist/cli.cjs check . --strict-mermaid` 与 `--format github-actions`：`Checked 22 diagram(s) across 27 file(s): 0 error(s), 0 warning(s).`（`EXIT=0`）<br>- `wc -c AGENTS.md .agents/rules/*.md`：`7716` / `5691` / `5889` / `4594` B（全部 `< 9,000 B`）<br>- AI CLI 懒加载冒烟：`node dist/cli.cjs ai --help` (`EXIT=0`)；`env -u GEMINI_API_KEY node dist/cli.cjs ai audit-drift --dry-run --docs README.md` (`EXIT=0`, `Dry run (gemini-decision-2): 1 diagram(s), 1 chunk(s), 2843395 diff byte(s).`)；缺 Key 调用 `EXIT=2`<br>- `npm publish --dry-run`：`pele-diagrams-1.0.0.tgz`（`28 files`, `1.9 MB` 压缩 / `6.1 MB` 解压，`shasum: 8e61f1b01b9f848da7bda8c003de92d3438b3a43`），零自动修正告警，tarball `bin` `{"pele-diagrams":"dist/cli.cjs","agy-pele":"dist/cli.cjs"}` | **PASS** |
| **D6 无头 Chromium 视觉 QA** | `node scripts/visual-verify.mjs --out-dir docs/roadmap/visual-qa`（`Chrome/159.0.8154.6`，严格生产 CSP `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data: blob:; media-src data: blob:; connect-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none';`）：`9/9 scenarios passed`；详细逐图核验见第 3 节 | **PASS** |

> **说明（`mcp_config.json` 与 `card-app.ts` 首帧耗时）**：
> - `mcp_config.json` 保持 `"command": "node"` 与 `"args": ["${PLUGIN_ROOT}/dist/mcp.cjs"]`，短键 `"pele"` 符合 `P-006`（内置 `agy-node` 回退）与 `ADR-001`（23 字符前缀）。
> - `src/apps/card-app.ts:407` 在 `structuredContent` 到达后、任何 blob 拉取或 `rAF` 之前**同步**调用 `reportSizeNow()` 发送 `ui/notifications/size-changed`。在 Phase 6 重跑的 headless Chromium 软件渲染仿真器中（[visual-report.json](visual-qa/visual-report.json)），测得从发出 `tool-result` 至父窗口收到 `size-changed` 的跨进程 `postMessage` 往返耗时（`firstSizeChangedElapsedMs`）为：`card-print-mono` **`0.8ms`**、`card-gov-light` **`13.4ms`**、`card-github-light` **`18.3ms`**、`05` **`20.2ms`**、`03` **`22.6ms`**、`02` **`29.3ms`**、`01` **`39.6ms`**——全部显著低于 Antigravity `100ms` 的 `150px` 高度回退窗口。

---

## 3. D6 视觉 QA 九场景截图核验（Phase 6 重跑）

数据来源：[visual-report.json](visual-qa/visual-report.json)（`9/9 scenarios passed`；`01`–`08` 沿用 Phase 5 逐张多模态审查并在 Phase 6 复跑确认像素与断言一致，`09-logo-light-dark.png` 为 Phase 6 新增）：

| # | 截图文件 | 视口 / 体积 | 程序化断言摘要 | 多模态视觉审查结论 |
| :--- | :--- | :--- | :--- | :--- |
| 01 | [01-card-flexoki-light.png](visual-qa/01-card-flexoki-light.png) | `920×560@2x` (`125,397 B`) | `min=12px`, `sub12=0`, `overflowX=0`, `iframe=840×199`, `peleBg=#fffcf0`, `peleFg=#100f0f`, `leaked=none`, `err=0` | **PASS**：暖墨纸感浅色对比锐利；单行工具栏完整对齐（`视图/源码/分栏`、`Flexoki 浅`、`68%`、`自适应`、`全屏/复制/SVG/PNG`）；菱形分支与 `Yes`/`No` 标签清晰；底部 1px 圆角边框完全闭合无裁切。 |
| 02 | [02-card-flexoki-dark.png](visual-qa/02-card-flexoki-dark.png) | `920×560@2x` (`124,879 B`) | `min=12px`, `sub12=0`, `overflowX=0`, `iframe=840×199`, `peleBg=#100f0f`, `peleFg=#cecdc3`, `leaked=none`, `err=0` | **PASS**：深色底与浅灰前景高对比清晰可读；按钮激活态与边框层次分明；连线箭头清晰；底部 1px 圆角边框完整无裁切。 |
| 03 | [03-card-tall-portrait-unclipped.png](visual-qa/03-card-tall-portrait-unclipped.png) | `920×1636@2x` (`250,226 B`) | `min=12px`, `sub12=0`, `overflowX=0`, `reportedHeight=1473`, `iframeHeight=1473 (>800)`, `err=0` | **PASS**：14 步竖版流程图（`01`→`14`）自顶到底完全展开无滚动条与裁切，底框闭合。（轻微非阻塞美学注记：上游 `pele` 折行在节点 `08` 末尾 `注 / 入` 与节点 `14` 末尾 `视 / 图` 出现单字换行，不影响可读性。） |
| 04 | [04-card-gov-github-print-themes.png](visual-qa/04-card-gov-github-print-themes.png) | `1380×698@2x` (`276,630 B`) | 三卡 `410×576` 全过：`gov-light` (`#ffffff/#0f2744`), `github-light` (`#ffffff/#1f2328`), `print-mono` (`#ffffff/#000000`)；`min=12px`, `overflowX=0`, `leaked=none` | **PASS**：三族主题差异鲜明、窄宽 `410px` 工具栏自然折为两行无溢出；`gov-light` 政务蓝白清晰，`github-light` Primer 中性灰准确，`print-mono` 纯黑白高对比且**虚线连接箭头清晰可辨**（`pele.render() → Theme Token`、`Export → PNG 2x`）。 |
| 05 | [05-card-node-inspector-selected.png](visual-qa/05-card-node-inspector-selected.png) | `920×620@2x` (`191,178 B`) | `selected=["Router"]`, `barVisible=true`, `pills=["📎 Diagram: MCP Router (architecture.md:L2)"]`, `iframe=840×261`, `err=0` | **PASS**：`MCP Router` 节点具醒目蓝色选中环；工具栏下方提示 `已附加到对话上下文`；`#pele-inspector-bar` 稳固停靠在图舞台**正下方**（`MCP Router · L2 | 附加到对话 / 提问 / 新会话 / 打开源 / 复制引用 / 清除`），**零节点/连线遮挡**；底部宿主胶囊完整展示。 |
| 06 | [06-studio-workbench-dark.png](visual-qa/06-studio-workbench-dark.png) | `1440×900@2x` (`319,302 B`) | `conv=2`, `ws=2`, `metric="19.3ms live"`, `iframe=1440×864`, `peleBg=#100f0f`, `overflowX=0`, `err=0` | **PASS**：深色 IDE 工作台层级清晰，左侧可折叠树完整呈现草稿/8 模板/会话图/工作区图；分栏编辑器含行号槽与绿色 `Rendered swimlane (538×486)` 状态栏；右侧 3 泳道图清晰，右上角 `19.3ms live` 角标不遮挡图体。（轻微注记：仿真器顶栏打印 `size: 1440×45`，系 Studio 汇报初始尺寸而宿主锁定全屏 `1440×864` 视口，无视觉异常。） |
| 07 | [07-studio-hash-conflict.png](visual-qa/07-studio-hash-conflict.png) | `1440×900@2x` (`548,843 B`) | `saveDisabledBefore=false`, `dialogOpen=true`, `localHash="stale1234567890a"`, `diskHash="f9a8b7c6d5e4f321"`, `err=0` | **PASS**：居中 `<dialog>` 弹窗为**完全不透明白色卡片**，背景模糊暗化层质感良好、**零透明文字穿透**；两张对比卡（本地/磁盘 hash 与 15 行）及红色首处差异条（第 3 行）清晰易读；三按钮主次明确。 |
| 08 | [08-file-viewer-mmd.png](visual-qa/08-file-viewer-mmd.png) | `1280×800@2x` (`363,176 B`) | `permBadgeCount=1 ("可保存")`, `saveDisabled=false`, `dirtyVisible=true`, `opaque_uri_loaded=true`, `iframe=1280×764`, `err=0` | **PASS**：`github-light` 原生 `.mmd` 编辑器整洁专业，**仅存在单一绿色 `可保存` 权限徽章**；预览元信息位于 `.pele-preview-meta` 内，**与时序图参与者框零重叠**。（轻微非阻塞注记：`● 未保存` 脏指示位于左栏 `.pele-pane-meta-right` 与 `LF · 14 行` 并列；顶栏右侧可见主题初始化瞬态提示 `配色: GitHub 浅`；消息 6 长无空格路径被上游 `pele` 断词为 `resource / s/write`。） |
| 09 | [09-logo-light-dark.png](visual-qa/09-logo-light-dark.png) | `1120×967@2x` (`412,448 B`) | `minFontSizePx=12`, `sub12Count=0`, `docOverflowX=0`, `leakedRootVars=[]`, `12/12` images loaded (`naturalWidth/Height=128×128`), `err=0` | **PASS**：`assets/logo.svg`（`743 B`）在 4 个真实宿主底色 × `128×128` / `64×64` / `32×32` 三尺寸均清晰无裁切：Pure White `#ffffff`（rect `6.54:1` / stroke `1.03:1`）、Flexoki Paper Light `#fffcf0`（rect `6.36:1` / stroke `1.00:1`）、Antigravity Dark `#100f0f`（rect `2.93:1` / stroke `18.62:1`）、Marketplace Card Dark `#1e1e1e`（rect `2.55:1` / stroke `16.22:1`）；**无需修改 `assets/logo.svg`**。 |

---

## 4. Mission I 目标逐项合规矩阵（提议 1–4 & `P1`–`P5`）

对照 [00_MASTER_IMPLEMENTATION_PLAN.md](00_MASTER_IMPLEMENTATION_PLAN.md) 与 [architecture-v2-upgrade-design.md](architecture-v2-upgrade-design.md)：

| 编号 | 目标要点 | 代码 / 产物 / 实测证据 | 阶段 / Commit | 状态 |
| :--- | :--- | :--- | :--- | :--- |
| **P1-1 / §3.1** | `@modelcontextprotocol/ext-apps@2.2.0`、`initialize` 能力协商、`PELE_UI_DEV_DIR` | `package.json` `devDependencies`；`src/mcp/worker.ts` 协商 `io.modelcontextprotocol/ui`；`tests/mcp-apps.test.ts` | P2 (`8a4ff63`) | **DONE** |
| **P1-2 / §3.2** | `ui://pele/card.html`（`scrollable: false`, `maxHeight=10000`, 零 `pele`, 内联专属, ADR-009 体积） | `src/mcp/schemas.ts:25,137`；`dist/ui/card.html` `324,499 B` raw / `87,517 B` gz；D4 零 `pele` 引擎；截图 `01`–`05` | P2+P3 (`8a4ff63`) | **DONE** |
| **P1-3 / §3.2–3.3** | `ui://pele/studio.html`（`aux_pane` + `hideFloatingComposer: true` + `global`, 全参可选, `pele_open_in_studio` 仅分发别名） | `src/mcp/schemas.ts:73,271`；`dist/ui/studio.html` `1,091,498 B`；截图 `06`、`07` | P2+P3 (`8a4ff63`) | **DONE** |
| **P1-4 / §3.2–3.3** | `ui://pele/file-viewer.html`（`.mmd`/`.mermaid`, `antigravity-file://`, `resources/read` + 能力门控保存） | `src/mcp/schemas.ts:308`；`dist/ui/file-viewer.html` `1,048,363 B`；`src/apps/file-viewer-app.ts`；截图 `08` | P2+P3 (`8a4ff63`) | **DONE** |
| **P1-5 / §3.3–3.4** | 5 个 `pele_app_*` RPC + `[App-Internal RPC]` + `800 KiB` 分块 + 同步 `size-changed` + `RpcQueue(4)` + `300ms` 草稿防抖（零 `localStorage`） | `src/mcp/schemas.ts:23,26,365-452`；`src/apps/bridge.ts:31-41,155,226`；`src/apps/card-app.ts:407`；`apps-bridge.test.ts` | P2+P3 (`8a4ff63`) | **DONE** |
| **P1-6 / §1.1, §7.2** | `src/preview/server.ts` 承接本地 `--watch`；正式退役 `sidecars/` 与 `src/sidecar/`；保留 `upgrader.ts` | `test ! -e sidecars && test ! -e src/sidecar` 为真；D4 零 `sidecar_sdk`；`tests/core.test.ts` 按 ADR-006 演进 | P2 (`8a4ff63`) + P5 (`2ae36bb`) | **DONE** |
| **P1-7 / §3.5** | `node-map.ts`（20 类实测原生 `data-id` + `sourceFile↔filePath`）+ `node-inspector.ts`（`updateModelContext`/`sendMessage`/`toggle-aux-pane` + `-32601` 降级） | `tests/node-map.test.ts`、`mcp-apps.test.ts`、`05-card-node-inspector-selected.png`；`card.html` 零 `node-map`（ADR-011） | P4 (`0a8da20`) | **DONE** |
| **P2-1 / §2.1–2.2** | 合规更名 `pele-diagrams` / `Pele Diagrams`、权威 `.antigravity-plugin/plugin.json` 与根 `plugin.json` 字节一致、`assets/logo.svg` | 双清单 SHA-256 一致；无禁用品牌前缀；`assets/logo.svg` `128×128` (`743 B`, 10.94% 留白)；`validate-staging` 0 findings | P1 (`3df611b`) + P5 (`2ae36bb`) | **DONE** |
| **P2-2 / §2.3** | `mcp_config.json` `"pele"` 短键 + `"command": "node"` + `"${PLUGIN_ROOT}/dist/mcp.cjs"` + `serverInfo.name="pele-diagrams"` | `mcp_config.json` 原文验证；`src/mcp/index.ts:49` `version: '1.0.0'`；`mcp-apps.test.ts:207-208` | P1 (`3df611b`) + P2 (`8a4ff63`) + P5 (`2ae36bb`) | **DONE** |
| **P2-3 / §1.1, §2.3** | `${PLUGIN_DATA}`（`preferences.json`/`studio-index.json`/`drafts/`/`blobs/`）+ 旧 `sidecar_data` 只读一次性迁移 | `wave1-foundation.test.ts` & `mcp-apps.test.ts` 全通过 | P1 (`3df611b`) + P2 (`8a4ff63`) | **DONE** |
| **P2-4 / §2.3, §6** | 双 `bin`（`pele-diagrams` & `agy-pele`）、`bin/*` `755`、`pele-diagrams mcp`、`npm publish` 清单 | `package.json` `bin`（Phase 6 规范化为 `"dist/cli.cjs"`）/ `files`；`stat` 验证 `755`；`npm publish --dry-run` `28 files` 零告警 | P1 (`3df611b`) + P5 (`2ae36bb`) + Phase 6 | **DONE** |
| **P3-1 / §4.1** | 零依赖 AST `ascii-renderer.ts`（五大族、CJK 宽度、`maxWidth=80`、可选 `kitty`/`iterm2` 动态探测） | `tests/ascii-renderer.test.ts` 全通过（含 `autonumber` 72 列 CJK 对齐）；ADR-011 规范导出 | P4 (`0a8da20`) | **DONE** |
| **P3-2 / §4.2** | `palette.ts` 5 族 11 变体作用域 CSS（零 `:root` 泄漏、`host` 动态同步、`print-mono` 虚线） | `wave1-foundation.test.ts`；D6 `leakedRootVars: []`；截图 `01`–`04` | P1 (`3df611b`) + P3 (`8a4ff63`) | **DONE** |
| **P3-3 / §4.3** | `check --format text\|json\|github-actions`、`hook post-edit`、`templates/` 3 模板、根零活跃 `hooks.json` | `test ! -e hooks.json`；`components.hooks: 0`；`--format github-actions` 实测 `0/0`；`templates/` 3 文件完好 | P1 (`3df611b`) | **DONE** |
| **P4-1 / §1.1, §5.1** | 离线零 Key 核心不变量 + `agents/pele-architect.md`（frontmatter 仅 `name`/`description`/`license`） | `agents/pele-architect.md` (`5,596 B`)；`validate-staging` `agents: 1` | P5 (`2ae36bb`) | **DONE** |
| **P4-2 / §5.2** | 隔离 `src/ai/*` → 懒加载 `dist/ai-cli.cjs`（`Api-Revision: 2026-05-20`, `gemini-decision-2`, `gemini-4-*`, 无废弃参数, 2 轮自修复） | `dist/ai-cli.cjs` (`1,093,465 B`, `external: ['./ai-cli.cjs']`)；`ai-synergy.test.ts` Mock 契约 + Phase 6 线上 E2E 全过；缺 Key `EXIT=2` | P5 (`2ae36bb`) + Phase 6 | **DONE** |
| **P4-3 / §5.3** | `rules/AGENTS.md` 与 `skills/pele-mermaid/SKILL.md`（MCP Apps + ASCII + NB3 `svg_layering` 路由 + `antigravity-preview-09-2026`） | `skills/pele-mermaid/SKILL.md:35-56,140-156` 逐行核验（`v1beta`, `timeout >= 300_000`, 省略 `max_output_tokens`） | P3 (`8a4ff63`) + P5 (`2ae36bb`) | **DONE** |
| **蓝图 §§1–7** | 四道写回安全防线、33 图表回归、SPDX/shebang、全仓文档 0/0、上下文反腐化 GC、D1–D6 终验 | 本报告第 1–3 节；`AGENTS.md` 与 `.agents/rules/*.md` 均 `< 9,000 B` | 全阶段汇总 | **DONE** |

---

## 5. 诚实披露：已知权衡、遗留注记与未在离线环境执行的项

1. **已登记架构决策与工程权衡**：
   - **ADR-002 / P-008（双清单遮蔽）**：仓库根目录同时保留 `plugin.json` 与 `.antigravity-plugin/plugin.json`（SHA-256 完全一致），直接跑 `agy plugin validate --strict .` 会提示根 `AGENTS.md` 未加载与根 `plugin.json` 被遮蔽；发布/CI 门禁统一以 `node scripts/validate-staging.mjs`（校验字节一致后省略重复根清单）为准，实测 `findings: []`。
   - **ADR-006（Sidecar 退役与版权测试演进）**：`sidecars/pele_studio/` 与 `src/sidecar/` 已物理删除；`tests/core.test.ts` 保持等价高强度 SPDX/版权校验并新增 `card.html` 检查。
   - **ADR-008 / P-007（`hook post-edit` 冷启动延迟）**：因单体 `dist/cli.cjs`（`1.21 MB`）顶层静态加载 `pele`，独立子进程冷启动墙钟约 `214–233ms`（而进程内 `pele.render()` P95 为 `1.663ms`），测试阈值合理放宽至 `<500ms`，模板中建议前置扩展名过滤。
   - **ADR-009 / P-009（`card.html` 体积预算修订）**：官方 `@modelcontextprotocol/ext-apps@2.2.0` 自带 `~225–258 KiB` 运行时（含 `zod v4`），故按官方指引不手写 `postMessage` 桥接，预算从早期纸面 `< 150 KiB` 修订为 `<= 358,400 B` raw / `<= 102,400 B` gzip；实测 `324,499 B` raw / `87,517 B` gz（相对 `10 MiB` `ui://` 上限约 `3.1%`）。
   - **ADR-010 / P-010（安全边界与打包注入）**：已闭环 `SEC-01`/`SEC-02` 根目录夹紧与 `replace()` 函数回调防 `$'` 展开。
   - **ADR-011 / P-013（Wave 3 契约与 `NB-1`）**：确立 `renderAsciiDiagram` / `renderTerminalGraphic` 规范导出名；原 Wave 3 非阻塞差异 `NB-1` 现已**对齐**（`src/apps/card-app.ts:590` 使用 `<= DRAG_DEADZONE_PX`，与 `src/apps/node-inspector.ts:721` 的 `> dragThresholdPx` 严格一致，详见 `ADR-012`）。
   - **ADR-013 / P-014..P-016（Phase 6 实机闭环）**：启动垫片自动转发 `NODE_USE_ENV_PROXY=1`（保留显式 `0`）；`scripts/install.mjs` 实施单清单本地安装并清理旧版 `antigravity-pele`；修正 `gemini-decision-2` `ScoreQuestion.criteria` 为零基六档（`0..5`）；规范化 `package.json` `bin` 为 `"dist/cli.cjs"`；新增 `09-logo-light-dark.png` 核验 `assets/logo.svg` 无需修改。
2. **既有非阻塞跟踪注记（Wave 2 `NOTE-01..04` + Phase 5 观察）**：
   - `NOTE-01`：`.pele-card-status` 为未使用 CSS 规则。
   - `NOTE-02`：回退预览按钮混用 `disabled` 与 `aria-disabled` 语义待统一。
   - `NOTE-03`：`draftKey`/`saveDraft` 存在轻微冗余路径。
   - `NOTE-04`：上游 `pele` / `ext-apps` 打包产物含 `<script>` 字面量（构建期 `scripts/build.mjs:112,127` 已强制转义为 `<\/style`、`<\/script`）。
   - **Phase 5 视觉观察（均非阻塞）**：`03` 节点 `08`/`14` 末尾单字折行；`06` 顶栏仿真器尺寸胶囊显示 `1440×45`（iframe 实际 `1440×864`）；`08` 脏指示 `● 未保存` 位于左栏 meta 栏而非紧贴顶栏 `保存文件` 按钮、长 slash 字符串断词 `resource / s/write`、以及初始主题提示 `配色: GitHub 浅` 出现在顶栏右侧。
3. **仅剩 2 项真实外部环境边界（原离线未执行项其余部分均已在 Phase 6 闭环，见第 7 节）**：
   - **公网 `npm publish --access public` 需交互式登录**：当前 `npm whoami` 返回 `ENEEDAUTH`（需用户手动执行 `npm adduser` / `npm login`）；`https://registry.npmjs.org/pele-diagrams` 返回 HTTP `404`（包名确认可用），`npm publish --dry-run` 已零告警通过。
   - **`claude` Desktop/CLI 二进制未在本 Linux 宿主安装**：本机已装 VS Code `1.150.0`（commit `c1c08d4bc39acf595a956a93846b9cd257d466af`），标准 SEP-1865 与 `-32601` 优雅降级已通过 Profile B 协议实测；未直接运行不存在的 `claude` 客户端二进制。

---

## 6. Git 提交链状态（Phase 6 Backfill #2 已回填）

```mermaid
flowchart LR
  C0["a3a4a6e<br/>roadmap & governance"]
  C1["3df611b<br/>Wave 1 (P1)"]
  C2["8a4ff63<br/>Wave 2 (P2+P3)"]
  C3["0a8da20<br/>Wave 3 (P4)"]
  C4["2ae36bb<br/>Wave 4 (P5) + Phase 5 (v1.0.0)"]
  C5["a02abbc<br/>roadmap closure"]
  C6["8e3495e (HEAD)<br/>Phase 6 live closure"]

  C0 --> C1 --> C2 --> C3 --> C4 --> C5 --> C6
```

- **Wave 4/5 已提交记录**：`2ae36bb`（完整 SHA `2ae36bb9099c29c0a7377f8b612bf83c7d77e16c`）— `feat(wave4): add pele-architect subagent, isolated AI CLI, retire sidecar, pass D6 visual QA, and release v1.0.0`；`67 files changed, 8319 insertions(+), 3643 deletions(-)`。
- **路线图收口提交**：`a02abbc` — `chore(release): record v1.0.0 commit SHA (2ae36bb) and close roadmap`。
- **Phase 6 实机闭环提交**：`8e3495e`（完整 SHA `8e3495e6ecf3b0f1cd7f75dca3d001191147f3ab`）— `feat(release): complete live host & Gemini API verification, logo visual QA, and npm bin fix`；`29 files changed, 1612 insertions(+), 163 deletions(-)`。
- **Phase 6 当前状态**：Backfill #1、原子提交 `8e3495e` 与 Backfill #2 均已完成；基于本次回填提交创建 `v1.0.0` 附注标签（`git tag -a v1.0.0`）、推送 `origin` 及创建 GitHub Release（附 `pele-diagrams-1.0.0.tgz`）随即执行。

---

## 7. Phase 6 实机宿主联调、跨宿主 E2E、线上 Gemini API 与 npm 发行核验

### 7.1 全局安装与 Live Antigravity Desktop 宿主联调

- **安装与升级**：执行 `node scripts/install.mjs --cleanup-legacy`，移除旧版 `~/.gemini/config/plugins/antigravity-pele`，将 `v1.0.0` 单清单安装至 `~/.gemini/config/plugins/pele-diagrams`（仅保留 `.antigravity-plugin/plugin.json`），链接 `~/.local/bin/{pele-diagrams,agy-pele}`（两者均输出 `pele-diagrams 1.0.0`），并自动升级 **`63 of 63`** 张历史 Pele 卡片产物。
- **CLI 严格校验**：
  - `agy plugin validate --strict --json ~/.gemini/config/plugins/pele-diagrams` → `findings: []`, `components: { agents: 1, hooks: 0, mcpServers: 1, rules: 1, sidecars: 0, skills: 1, themes: 0 }`。
  - `agy plugin list --json` → `pele-diagrams`：`enabled: true`, `version: "1.0.0"`。
- **Live Antigravity Desktop Language Server 核验**：
  - `GET /healthz` → `instanceId: "80630cc7-415b-4fb6-9109-36cff30c9182"`, `status: "ok"`。
  - `POST RefreshMcpServers {"serverName":"pele-diagrams_pele"}` → `{}`。
  - `POST GetAllPlugins`（投影摘要）→ `name: "pele-diagrams"`, `dir: "pele-diagrams"`, `disabled: false`, `isGlobal: true`, `skills: ["pele-mermaid"]`, `agents: ["pele-architect"]`, `rules: ["/home/springtian/.gemini/config/plugins/pele-diagrams/rules/AGENTS.md"]`, `hooks: false`, `mcp: ["pele-diagrams_pele"]`。

### 7.2 3 配置跨宿主 SEP-1865 Stdio E2E（已安装 `~/.gemini/config/plugins/pele-diagrams/dist/mcp.cjs`）

| Profile | 能力 / 模拟宿主 | 实测结果 |
| :--- | :--- | :--- |
| **Profile A** | Antigravity Desktop（含 `io.modelcontextprotocol/ui` 与 Antigravity 扩展） | `card.html` 声明 `scrollable: false`（`324,499 B`）；`pele_render_card` 返回 `structuredContent.svg`（注：字段名为 `svg` 而非 `themedSvg`）及 `entityMap`（`2` 个实体）；`pele_open_studio {}`、`pele_open_in_studio {}` 别名与 `pele_file_viewer` 不透明 URI 均正常响应 |
| **Profile B** | 标准 SEP-1865（不含 `com.google.antigravity/*`） | 资源 MIME 为 `text/html;profile=mcp-app`，资源 `_meta.csp` / `connectDomains` 为零（仅内置 `ext-apps` zod schema 中存在 `1` 处字段名子串）；`bridge.ts` 与 `node-inspector.ts` 的 `-32601` 优雅降级已核验；本机存在 VS Code `1.150.0`（`c1c08d4bc39acf595a956a93846b9cd257d466af`），未安装 `claude` CLI |
| **Profile C** | 非 UI `agy` CLI（`capabilities: {}`） | `content` 返回纯 Unicode 制表符 ASCII 图表且零 HTML/SVG 泄漏（信息注记：`structuredContent.svg` 仍保留填充供结构化消费） |

### 7.3 线上 `GEMINI_API_KEY` 端到端冒烟（未预设 `NODE_USE_ENV_PROXY`，验证垫片自动转发）

| 用例 | 模型 / 参数 | 实测指标与结果 |
| :--- | :--- | :--- |
| **对齐 `README.md`** | `gemini-decision-2`、`--since HEAD`、`diffBytes: 53879`、`2179ms`、exit `0` | `ok: true`, `driftedCount: 0`, `noul: 0.08687747353751846`, `noulConfidence: 0.9131225264624815`, `driftType: "none"`, `choiceConfidence: 0.940903268444603`, **`fidelityScore: 4.340748177247525`**（`> 4.0`，验证零基六档量表 `P-015`）, `scoreClusterConfidence: 0.7555112500377063`, `topProbability: 0.4635723814564451` |
| **受控漂移测试** | `AuthService`/`PostgresDB` → `PasskeyGateway`/`RedisSessionStore`、`diffBytes: 933`（JSON `1455ms` exit `1`；`github-actions` `1398ms` exit `1`） | `ok: false`, `driftedCount: 1`, `isDrifted: true`, `flaggedByNoul: true`, `flaggedByFidelity: true`, **`noul: 0.9905295250297496`**（`> 0.99`）, `driftType: "added_removed_component"`, `choiceConfidence: 0.5736492699296404`, **`fidelityScore: 0.3755531460209941`**, `scoreClusterConfidence: 0.7974596135118321`, `topProbability: 0.6741402270028032` |
| **多模态 `from-image`** | `gemini-4-hydrogen`、`01-card-flexoki-light.png`（`125,778 B`）、`--thinking-level low`、`7172ms`、exit `0`（1 次尝试） | 精确还原中英文混合流程图（`User Prompt → MCP Router → Pele Worker (<1ms) → <= 800 KiB? → ui://pele/card.html / Blob Cache 回填`）；`pele-diagrams check --strict-mermaid` `0 error(s), 0 warning(s)`；`pele-diagrams render -f svg` 产出 `6,798 B`（注：`--format svg` 路径经 `renderFromImageOutput` 静态核验，未重复计费调用 API） |

### 7.4 npm 发行包核验

- **`npm publish --dry-run`**：exit `0`，**零自动修正告警**（`P-016` 已修复）。
- **产物元数据**：`total files: 28`、`package size: 1.9 MB`、`unpacked size: 6.1 MB`、`shasum: 8e61f1b01b9f848da7bda8c003de92d3438b3a43`。
- **Tarball `package/package.json` `bin`**：`{"pele-diagrams":"dist/cli.cjs","agy-pele":"dist/cli.cjs"}`。
- **Registry 状态**：`https://registry.npmjs.org/pele-diagrams` 返回 HTTP `404`（包名可用）；`npm whoami` 返回 `ENEEDAUTH`（待用户交互式 `npm adduser` / `npm login` 后手动发布）。
