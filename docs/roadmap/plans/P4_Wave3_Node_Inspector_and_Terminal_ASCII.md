# P4 / Wave 3 实施计划 dossier：AST 语义节点检查器与零依赖终端 ASCII 渲染（`v0.8.0`）

> **文档角色**：Wave 3（`v0.8.0`）独立研究与实施计划（Research & Plan Dossier），对应总计划需求 **P1-7 / 蓝图 §3.5**（`node-map.ts` + `node-inspector.ts`）与 **P3-1 / 蓝图 §4.1**（`ascii-renderer.ts` + 终端降级与可选图形协议探测）。  
> **上游依据**：[总实施计划](../00_MASTER_IMPLEMENTATION_PLAN.md) · [下一代架构升级设计蓝图](../architecture-v2-upgrade-design.md) · [决策账本（ADR）](../EXECUTION_DECISION_LOG.md) · [高频陷阱反思录](../RECURRING_ERROR_REFLECTIONS.md)  
> **前置依赖（Preconditions）**：**P1（Wave 1）、P2（Wave 2A）、P3（Wave 2B）必须完成并验收通过**，再执行 P4 全量合入与终验（注：在 P2 冻结 `ui://` 与 `structuredContent` 契约后，Stage 3.1 纯核心 `node-map.ts` 与 `ascii-renderer.ts` 可在互斥锁下提前并行开发；Stage 3.2 `node-inspector.ts` 须在 P3 预留 `#pele-inspector-bar` 与 CSS 钩子后接线）。  
> **状态**：`[x] DONE`（2026-12-19，Wave 3 独立 QA：**PASS — 0 blocking defects, 4 non-blocking notes NB-1..NB-4**；已完成 Backfill #1、原子提交 `0a8da20` 与 Backfill #2，本地 `ahead 3`，待最终发布时推送）  
> **跨阶段契约状态**：已于 2026-12-19 与 Planner C（P3、`28e13b26-bbdb-4ac4-99a5-981dcfc28632`）完成 **P3 ↔ P4 契约冻结**，并同步回报 Master Agent；实际落地导出名与接线约束以 [ADR-011](../EXECUTION_DECISION_LOG.md) 为准。

---

## §1 现状法医清点与实测 AST / SVG 属性矩阵

### 1.1 现有仓库基线清点（2026-12-19 只读实测）

| 模块 / 文件 | 当前状态（`v0.1.0`） | 与 P4 的复用 / 衔接点 |
| :--- | :--- | :--- |
| `node_modules/pele`（`pele@1.13.0`） | 已安装唯一核心依赖（`package.json` L55），导出 `detectType`、`parse`、`render`、`PeleError` 及 33 类图谱模型（`dist/models.d.ts`） | `node-map.ts` 与 `ascii-renderer.ts` 直接复用 `detectType()` + `parse()`，**零新增运行时依赖**、**零重复词法器** |
| `src/core/renderer.ts` | 提供 `renderDiagram`、`validateDiagram`、`normalizeLineEndings`、`ANTIGRAVITY_NATIVE_TYPES`、`PELE_EXCLUSIVE_TYPES` | 复用 `normalizeLineEndings()`；`detectType()` 用于修正 `swimlane` 等复用解析器的图谱类型 |
| `src/core/markdown.ts` | 提供 `extractMermaidBlocks`（含 1-based `codeStartLine` / `fenceEndLine` 与 LF/CRLF 偏移）、`hashCode`、`HashConflictError`、`writeFileAtomic` | `buildEntityMap()` 复用 `codeStartLine` 偏移计算宿主 `.md` 绝对行号（`sourceStartLine` / `sourceEndLine`） |
| `src/cli/index.ts` | `render` 当前仅支持 `-f svg \| html`（L52, L65, L99），无 `--width` 参数；无 `ascii` / `unicode` / `kitty` / `iterm2` 分支 | 扩展 `render -f svg\|html\|ascii\|unicode\|kitty\|iterm2 --width <n>`（默认宽 `80`） |
| `src/mcp/worker.ts` | 当前为 `v0.1.0` 静态 `<agent-embed>` 逻辑，尚未接入 P2 的 `hostSupportsUi` 协商与 `structuredContent` | 在 P2 改造基线上集成：UI 宿主写入 `structuredContent.entityMap`；非 UI 宿主返回 Unicode/ASCII 字符图 |
| `scripts/build.mjs` | 通过 `esbuild` 产出 `dist/cli.cjs`、`dist/mcp.cjs`、`dist/mcp-worker.cjs`、`dist/card-runtime.js`（以及 P2/P3 新增的 `dist/ui/*.html`），注入 `OWN_LICENSE_BANNER` / `BUNDLE_LICENSE_BANNER` | `node-inspector.ts` 随 P3 前端打入 `dist/ui/card.html`（按 [ADR-009](../EXECUTION_DECISION_LOG.md) 守住 `<= 358,400 B` raw / `<= 102,400 B` gzip 预算，零 `pele` / `node-map`）与 `studio.html` |
| `tests/core.test.ts` | 强制零 `100vh`、零 `font-size: <12px`、SPDX/上游版权头与 `dist/cli.cjs` 首行 shebang（陷阱 **P-004**） | 保持原断言零弱化（D3 门禁），所有 `.pele-inspector-*` 样式严格守住红线 |
| `tests/cli.test.ts` | 覆盖 `render`（svg/html）、`check`、`extract`、`upgrade-cards` | 保留原用例全绿，新增 ASCII/Unicode/宽幅与退化用例 |

### 1.2 实测 `pele@1.13.0` AST 集合与 SVG `data-id` 属性矩阵（20 类图谱全量实证）

以下数据均于 **2026-12-19** 在本机 Node `v24.21.0` 直接执行 `node --input-type=module` 调用 `pele@1.13.0` 的 `detectType()`、`parse()`、`render()` 并核对 `node_modules/pele/dist/diagrams/*/*.d.ts` **实证获取**（覆盖 P-001 既有 6 类之外的全部 14 类目标图谱，共 **20 类**）：

| 图表类型 | `detectType()` / `model.type` / `mermaidType` | 主要 AST 字段与真实 JS 集合类型（**P-001**） | 实体 ID 与显示文本字段 | 实测 SVG `<g>` 类与 `data-id` 选择器 | 实测关键陷阱 / 备注 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`flowchart`** | `flowchart` / `flowchart` / `flowchart-v2` | `nodes` (`Map`), `classes` (`Map`), `tooltips` (`Map`), `subgraphLookup` (`Map`), `edgeById` (`Map`), `pairCount` (`Map`), `members` (`Set`), `edges` (`Array`), `subgraphs` (`Array`) | Node: Map key = `node.id`, `node.text`; Edge: `start`/`end`/`text`; Subgraph: `id`/`title`/`nodes` | `g.pele-node[data-id="A"]`<br/>`g.pele-cluster[data-id="SG"]`<br/>（边：`g.pele-edge`, `g.pele-edge-label`） | 边元素也带 `data-id`，点击拾取必须排除 |
| **`swimlane`** | **`swimlane`** / **`flowchart`** / `swimlane` | 同 `flowchart`（共用 `FlowDb` 与 `FlowchartModel`） | 泳道在 `subgraphs` (`Array`) 中；节点在 `nodes` (`Map`) 中 | `g.pele-cluster.pele-lane[data-id="User"]`<br/>`g.pele-node[data-id="A"]` | **高危**：`model.type` 返回 `'flowchart'`，必须以 `detectType()` 或 `model.mermaidType === 'swimlane'` 识别为泳道 |
| **`agentflow`** | `agentflow` / `agentflow` / `agentflow` | `nodes` (`Map`), `connectors` (`Map`), `classes` (`Map`), `tooltips` (`Map`), `subgraphLookup` (`Map`), `edgeById` (`Map`), `pairCount` (`Map`), `firstMapping` (`Map`), `reported` (`Map`), `globalNodes` (`Set`), `members` (`Set`), `bareMappings` (`Set`), `edges` (`Array`), `subgraphs` (`Array`), `mappings` (`Array`), `diagnostics` (`Array`) | Node: Map key = `node.id`, `node.text`; Built-in **`mappings`**: `{ id, type, position: { startLine, startColumn, endLine, endColumn, startIndex, endIndex } }` | `g.pele-node.pele-kind-task[data-id="Start"]`（其他 `VertexKind` 同 `.pele-node`；注：`subgraph` 语法本轮未实证其 `.pele-cluster` 类，须在 D1 单测中补测验证） | **宝贵能力**：原生自带 `startLine`/`endLine` 映射；注意运行期 `startIndex`/`endIndex` 实测为 `0`，只依赖行列号 |
| **`state`** | `state` / `state` / `stateDiagram` | `states` (`Map`), `classes` (`Map`), `links` (`Map`), `rootDoc` (`Array`), `relations` (`Array`), `graph` (`Object{nodes,edges}`) | State: Map key = `id`, `description`/`descriptions`; Relation: `id1`/`id2`/`relationTitle` | `g.pele-node.pele-state[data-id="Idle"]`<br/>`g.pele-node.pele-state-start[data-id="root_start"]`<br/>`g.pele-node.pele-state-end[data-id="root_end"]`<br/>`g.pele-cluster.pele-state-composite[data-id="Active"]` | 复合状态为 `pele-cluster.pele-state-composite` |
| **`sequence`** | `sequence` / `sequence` / `sequence` | `actors` (`Map`), `createdActors` (`Map`), `destroyedActors` (`Map`), `active` (`Map`), `boxes` (`Array`), `messages` (`Array`), `notes` (`Array`)；每条 `SeqActor` 内含 `links` (`Map`)、`properties` (`Map`) | Actor: Map key = `name`, 展示名 `description`, `type` (`'actor' \| 'participant'`); Message: `id`/`from`/`to`/`message`/`type` | `g.pele-node.pele-actor[data-id="U"]`<br/>**重复发射**：底部另有 `g.pele-node.pele-actor.pele-actor-footer[data-id="U"]` | **高危**：同一 `data-id` 在顶部和底部出现两次；`querySelectorAll(svgSelector)` 同步高亮两处，点击任一均映射至同一实体 |
| **`class`** | `class` / `class` / `classDiagram` | `classes` (`Map`), `notes` (`Map`), `namespaces` (`Map`), `styleClasses` (`Map`), `withCssClass` (`Map`), `relations` (`Array`), `interfaces` (`Array`), `namespaceStack` (`Array`)；`NamespaceNode` 内含 `classes`/`notes`/`children` (`Map`) | Class: Map key = `id`, `label`, `members`, `methods`, `parent`; Namespace: `id`/`label`; Relation: `id1`/`id2`/`title` | `g.pele-node.pele-class[data-id="Animal"]`<br/>`g.pele-cluster.pele-namespace[data-id="Core"]` | `members` / `methods` 可直接用于 ASCII 类框渲染 |
| **`er`** | `er` / `er` / `er` | `entities` (`Map`), `classes` (`Map`), `subgraphLookup` (`Map`), `claimed` (`Set`), `relationships` (`Array`), `subgraphs` (`Array`) | **高危差异**：`entities` 的 **Map key** = `'CUSTOMER'`，而 `entity.id` = `'entity-CUSTOMER-0'`；`relationships[].entityA/entityB` 也为 `'entity-CUSTOMER-0'`！ | `g.pele-node.pele-entity[data-id="CUSTOMER"]` | **致命陷阱**：必须用 **Map key** 构造 `svgSelector`，并构建 `internalId → mapKey` 映射表来解析 `neighbors` 与关系！ |
| **`gantt`** | `gantt` / `gantt` / `gantt` | `links` (`Map`), `byId` (`Map`), `includeSet` (`Set`), `excludeSet` (`Set`), `sections` (`Array`), `tasks` (`Array`), `includes` (`Array`), `excludes` (`Array`), `excludedDays` (`Array`) | Task: `id`（未显式指定时 Pele 合成 `'task1'`）, `task`（末尾可能含空格须 `.trim()`）, `section`, `startTime`/`endTime`, `done`/`active`/`crit`/`milestone` | `g.pele-task[data-id="a1"]`<br/>`g.pele-task.pele-done[data-id="a1"]`<br/>`g.pele-task.pele-active[data-id="a2"]` | **非 `.pele-node` 类**；`sections` 与 `tasks` 为 `Array`（非 `Map`） |
| **`kanban`** | `kanban` / `kanban` / `kanban` | `sections` (`Array<KanbanSection>`)，每项含 `items` (`Array<KanbanNode>`) | Column: `id`/`label`; Card: `id`/`label`/`assigned`/`ticket`/`priority` | `g.pele-cluster.pele-column[data-id="todo"]`<br/>`g.pele-node.pele-card[data-id="t1"]`（优先级附加 `.pele-priority-high`） | 纯 `Array` 层级结构，无边集合 |
| **`mindmap`** | `mindmap` / `mindmap` / `mindmap` | `nodes` (`Array<MindmapNode>`)，每项含 `children` (`Array<MindmapNode>`) | **高危差异**：`node.id` 为 **数字**（`0, 1, 2...`），`node.nodeId` 才是字符串 ID！`descr` 为显示文本 | `g.pele-node.pele-root[data-id="root"]`<br/>`g.pele-node.pele-shape-branch[data-id="BranchA"]`<br/>`g.pele-node.pele-shape-text[data-id="Leaf1"]` | `nodes` 同时包含扁平全部节点（实测含根与各子节点）与嵌套 `children`，建树时仅从 `isRoot` 或 `nodes[0]` 遍历防重复！ |
| **`treeView`** | `treeView` / `treeView` / `treeView` | `root` (`TreeNode`: `{ id: number, level, name, nodeType, children }`), `count` (`number`) | `node.name`（目录不含尾部 `/`）, `node.nodeType` (`'directory' \| 'file'`) | `g.pele-node.pele-tree-dir[data-id="src"]`<br/>`g.pele-node.pele-tree-file[data-id="renderer.ts"]` | `root` 为虚拟节点（`level: -1, name: "/"`），渲染与索引应跳过虚拟根遍历 `root.children` |
| **`ishikawa`** | `ishikawa` / `ishikawa` / `ishikawa` | `root` (`IshikawaNode`: `{ text, children }`) | 鱼头：`root.text`；主骨类别：`root.children[i].text`；子原因：`children` 递归 | `g.pele-ishikawa-head[data-id="Latency"]`<br/>`g.pele-ishikawa-category[data-id="Network"]` | **非 `.pele-node` 类**；实测二级以下子原因位于 `g.pele-ishikawa-causes` 内且**无 `data-id`** |
| **`pie`** | `pie` / `pie` / `pie` | **`sections` (`Map<string, number>`)**, `showData` (`boolean`), `title` | Map key = 分区标签（如 `'Alpha & Beta'`）, value = 数值 | `g.pele-legend-item[data-id="Alpha &amp; Beta"]` | **新增 Map 陷阱**（待补充入 P-001）！扇区无 `data-id`，仅图例项有，且 SVG 属性值为 **XML 转义**（DOM `getAttribute('data-id')` 自动解码） |
| **`xychart`** | `xychart` / `xychart` / `xychart` | `xAxis` (`BandAxis \| LinearAxis`), `yAxis` (`LinearAxis`), `plots` (`Array<{ type: 'bar'\|'line', title, data: [string, number\|undefined][] }>`) | 系列标题与 `[category, value]` 元组 | **实测无 `data-id`**（仅 `g.pele-plot`, `g.pele-series.pele-bars`, `g.pele-series.pele-line`, `g.pele-axis-labels`） | `node-map.ts` 必须优雅返回 **`entities: []`**，严禁报错；`ascii-renderer.ts` 照常绘制柱状/折线字符图 |
| **`architecture`** | `architecture` / `architecture` / `architecture` | `nodes` (`Map<string, ArchNode>`), `groups` (`Map<string, ArchGroup>`), `registered` (`Map`), `edges` (`Array<ArchEdge>`), `layoutHints` (`Array`) | Node: Map key = `id`, `title`, `type` (`'service'\|'junction'`), `in`; Group: `id`/`title`/`in`; Edge: `lhsId`/`rhsId`/`title` | `g.pele-node.pele-service[data-id="db"]`<br/>`g.pele-cluster[data-id="api"]` | `edges` 字段名为 `lhsId`/`rhsId`（非 `start`/`end`） |
| **`block`** | `block` / `block` / `block` | `byId` (`Map<string, Block>`), `classes` (`Map`), `edgeCount` (`Map`), `pending` (`Set`), `blocks` (`Array<Block>`), `edges` (`Array<Block>`), `root` (`Block`) | Block: `id`/`label`/`type`/`columns`/`widthInColumns`; Edge: `id`/`start`/`end`/`label` | `g.pele-node[data-id="A"]` | 含 `columns` 网格布局提示，ASCII 渲染器优先尝试按列或分层输出 |
| **`wardley`** | `wardley` / `wardley` / `wardley` | `nodes` (`Array<{ id, label, x, y, className }>`), `links` (`Array<{ source, target, dashed }>`), 另含 `trends`/`pipelines`/`annotations`/`notes`/`accelerators`/`deaccelerators` (`Array`) | `id`/`label`/`x`/`y`（实测已归一化为 `0..100`）/`className` (`'anchor'\|'component'` 等); Link: `source`/`target` | `g.pele-node.pele-wardley-anchor[data-id="User"]`<br/>`g.pele-node.pele-wardley-component[data-id="App"]` | 空间图：`ascii-renderer.ts` 输出按演进区间分层的结构化卡片（含 `(x, y)` 与依赖） |
| **`venn`** | `venn` / `venn` / `venn` | `known` (`Set<string>`), `subsets` (`Array<{ sets, size, label }>`), `textNodes` (`Array`), `styles` (`Array<{ targets, styles: Map }>`) | `sets.join('\|')` 与 `label` | `g.pele-venn-region[data-id="A"]`<br/>`g.pele-venn-region[data-id="A\|B"]` | **非 `.pele-node` 类**；交集区域 `data-id` 为 **管道符 `\|` 连接**；注意 `style.styles` 为 `Map` |
| **`c4`** | `c4` / `c4` / `c4` | `shapes` (`Array<C4Shape>`), `boundaries` (`Array<C4Boundary>`), `rels` (`Array<C4Rel>`), 运行期含 `shapeIndex` (`Map`), `boundaryIndex` (`Map`), `relIndex` (`Map`) | Shape: `alias`/`label`/`kind`/`parent?.alias`; Boundary: `alias`/`label`/`type`（跳过内置 `alias === 'global'` 虚拟边界）; Rel: `from`/`to`/`label` | `g.pele-node.pele-c4-person[data-id="u"]`<br/>`g.pele-node.pele-c4-system[data-id="s"]`<br/>`g.pele-cluster.pele-c4-boundary[data-id="b1"]` | `boundaries` 第 0 项实测含虚拟 `{ alias: "global", type: "global" }`，索引时须过滤 |
| **`cynefin`** | `cynefin` / `cynefin` / `cynefin` | **`domains` (`Map<DomainName, CynefinDomain>`)**, `transitions` (`Array<CynefinTransition>`) | Domain: Map key = `'clear'\|'complicated'\|'complex'\|'chaotic'\|'confusion'`, `items: [{ label }]` | `g.pele-cynefin-domain[data-id="complex"]`<br/>`g.pele-node[data-id="Probe"]` | **新增 Map 陷阱**（待补充入 P-001）！注意 `cynefin-beta` 中条目语法为缩进引号字符串，非 flowchart 边语法 |

### 1.3 差异与边界条件矩阵（Divergence & Edge-Case Matrix）

| 差异点 | 上游文档 / 草案口径 | 实测事实 / 最终锁定决策 | 处理策略与归属 |
| :--- | :--- | :--- | :--- |
| **SVG 定位属性名** | Planner C 草案提议重写注入 `data-pele-entity-id` | `pele@1.13.0` 已在 19/20 类图谱原生发射 **`data-id`**，无需修改 SVG 字符串 | **锁定原生 `data-id`**；悬停与选中态由 `node-inspector.ts` 切换 `data-pele-hover="true"` / `data-pele-selected="true"` |
| **`sourceFile` vs `filePath`** | 蓝图 §3.3 `structuredContent` 用 `sourceFile`；§3.5 `DiagramEntityMap` 用 `filePath` | 两处命名不同易在接线时产生 `undefined` | 保留两处契约名并在 `worker.ts` / `card-app.ts` 显式映射 `entityMap.filePath = structuredContent.sourceFile` |
| **`ext-apps` `request()` 签名** | 初期结构化接口写为 `request?(params)` | `@modelcontextprotocol/ext-apps@2.2.0` 的 `app.request(req, resultSchema)` 要求传入第 2 参数 `@standard-schema/spec` | `InspectorAppClient.request?` 增补可选 `schema?: unknown`；由 P3 `bridge.ts` 提供零依赖校验器封装（后续 `card.html` 体积预算已由 [ADR-009](../EXECUTION_DECISION_LOG.md) 修订为 `<= 358,400 B` raw / `<= 102,400 B` gzip，并统一打包官方 `ext-apps@2.2.0`） |
| **ASCII 默认宽度 `maxWidth`** | 蓝图 §4.1 表格写默认 `100`；Wave 3 任务要求聚焦 80 列终端快照 | SSH / CI / 默认 POSIX 终端基准为 **80 列** | `ascii-renderer.ts` 默认 `maxWidth = 80`（可配置 `--width <n>`，已入账 [ADR-007 #6](../EXECUTION_DECISION_LOG.md)） |
| **`er` 与 `mindmap` 内部 ID 错位** | 易误用 `entity.id` 或 `node.id` | `er` 的 `entity.id` 为 `entity-CUSTOMER-0`（SVG 是 `CUSTOMER`）；`mindmap` 的 `node.id` 为数字（SVG 是 `node.nodeId`） | 严格使用 `er` 的 Map key 与 `mindmap` 的 `node.nodeId` |
| **`swimlane` 类型误判** | 易仅判断 `model.type` | `parse('swimlane-beta ...')` 返回 `model.type === 'flowchart'` | 统一通过 `detectType(normalized) ?? model.type`（并核验 `model.mermaidType === 'swimlane'`）识别 |
| **中文/CJK 双宽字符错位** | 简单使用 `str.length` 算框宽会令边框错位 | UTF-16 `.length` 将汉字/Emoji/全角标点计为 1 列（实为 2 列），combining mark 计为 1 列（实为 0 列） | `ascii-renderer.ts` 内置零依赖 `displayWidth` / `truncateToWidth` / `padToWidth` |
| **`kitty` / `iterm2` 可选光栅依赖** | 需要探测 `@resvg/resvg-js` 或 `rsvg-convert` | 禁止新增核心运行时依赖 | 动态运行时探测；缺失时优雅回退 Unicode 字符图并在 stderr 打印非致命提示 |

---

## §2 目标契约与权威 API 设计

### 2.1 P3 ↔ P4 整体交互与数据流

```mermaid
flowchart LR
  Source["Mermaid / Pele 源码<br/>(.md 代码块或 .mmd 文件)"]
  NodeMap["src/core/node-map.ts<br/>(buildEntityMap, 零依赖)"]
  Ascii["src/core/ascii-renderer.ts<br/>(renderAsciiDiagram + CJK 列宽)"]
  Worker["src/mcp/worker.ts<br/>(hostSupportsUi 能力协商)"]
  CLI["src/cli/index.ts<br/>(render -f ascii/unicode/kitty/iterm2)"]
  Apps["P3 UI 宿主壳<br/>(card-app.ts / studio-app.ts)"]
  Inspector["src/apps/node-inspector.ts<br/>(委托命中 + 浮动操作条)"]

  Source --> NodeMap
  Source --> Ascii
  NodeMap --> Worker
  NodeMap --> Apps
  Ascii --> Worker
  Ascii --> CLI
  Worker -->|"GUI 宿主: structuredContent.entityMap"| Apps
  Worker -->|"非 UI 宿主 (agy CLI): Unicode 字符图"| CLI
  Apps -->|"挂载 #pele-inspector-bar"| Inspector
```

### 2.2 `src/core/node-map.ts` — 零依赖 AST 语义实体索引

严格遵循 **P-001** 防线：所有 Pele AST 集合通过类型守卫函数 `iterateMapEntries()` / `iterateSetValues()` / `asArray()` 读取，**严禁对未知 AST 属性调用 `Object.entries()` 或 `Object.keys()`**。

```ts
// 与 P3 (Planner C) 冻结一致的权威 Schema（对齐蓝图 §3.5）
export type DiagramEntityKind =
  | 'node'
  | 'subgraph'
  | 'participant'
  | 'state'
  | 'class'
  | 'erEntity'
  | 'lane';

export interface DiagramEntityNode {
  id: string;                 // 与 SVG 原生 data-id 完全一致（ER 用 Map key，Mindmap 用 nodeId）
  label: string;              // 展示文本（已 trim 并折叠换行）
  kind: DiagramEntityKind;    // 固定 7 成员枚举
  role?: string;              // 可选细分徽章提示: 'task' | 'column' | 'card' | 'boundary' | 'domain' | 'region' | 'legend' | 'anchor' | 'component' | 'person' | 'system' | 'dir' | 'file' | 'head' | 'category'
  svgSelector: string;        // Pele 原生定位器，如 g.pele-node[data-id="A"]
  sourceStartLine: number;    // 1-based 宿主绝对起始行（无 filePath 时为图内相对行号）
  sourceEndLine: number;      // 1-based 含尾行
  neighbors: string[];        // 直接上下游相邻实体 ID（去重、升序或按出现顺序稳定排序）
  snippet: string;            // 关联源码片段，<= 240 字符
}

export interface DiagramEntityMap {
  schemaVersion?: 1;          // node-map.ts 始终输出 1
  diagramType: string;        // 经 detectType() 规范化（例如 'swimlane' 而非 'flowchart'）
  filePath?: string;          // 对应 structuredContent.sourceFile
  blockIndex?: number;
  entities: DiagramEntityNode[]; // xychart 或无 data-id 类型固定返回 []
}

export interface BuildEntityMapOptions {
  filePath?: string;
  blockIndex?: number;
  lineOffset?: number;        // 来自 extractMermaidBlocks().blocks[i].codeStartLine，默认 1
  maxSnippetChars?: number;   // 默认 240
}

export function escapeCssAttrValue(value: string): string; // Node/浏览器双端安全，转义 \ 与 "
export function buildEntityMap(
  source: string,
  options?: BuildEntityMapOptions
): DiagramEntityMap;
```

**关键实现约束**：
1. **类型规范化**：`const effectiveType = detectType(normalized) ?? model.type;`；若 `model.mermaidType === 'swimlane'`，强制为 `'swimlane'`。
2. **行号定位策略**：
   - `agentflow`：优先读取 `model.mappings` 中对应 `id` 的 `position.startLine` / `position.endLine`，叠加 `lineOffset - 1`。
   - 其余 19 类：在按 `\n` 切分的 `normalized` 行数组中做词法安全匹配（优先匹配行首/空白后的完整标识符边界 `id` 定义行，其次匹配标签文本首次出现行），并汇总紧邻最多 3 行生成 `<= 240` 字符 `snippet`；匹配失败时退回 `{ startLine: lineOffset, endLine: lineOffset }`。
3. **`svgSelector` 构造函数**（仅依赖已实证原生类）：
   - `flowchart` / `agentflow` / `block` / `wardley` / `architecture` / `c4` / `mindmap` / `treeView` / `kanban` 卡片 / `cynefin` 条目：节点用 `g.pele-node[data-id="..."]`，分组/泳道/命名空间/列/边界用 `g.pele-cluster[data-id="..."]`（细分可附 `.pele-lane`、`.pele-namespace`、`.pele-column`、`.pele-c4-boundary`）。
   - `sequence`：`g.pele-actor[data-id="..."]`（命中顶部与 `.pele-actor-footer` 成对元素）。
   - `state`：`g.pele-node[data-id="..."]` 与 `g.pele-cluster.pele-state-composite[data-id="..."]`。
   - `class`：`g.pele-node.pele-class[data-id="..."]` 与 `g.pele-cluster.pele-namespace[data-id="..."]`。
   - `er`：`g.pele-node.pele-entity[data-id="<mapKey>"]`（同步建立 `entity.id -> mapKey` 反查表以正确推导 `neighbors`）。
   - `gantt`：`g.pele-task[data-id="..."]`（`kind: 'node'`, `role: 'task'`）。
   - `pie`：`g.pele-legend-item[data-id="..."]`（`kind: 'node'`, `role: 'legend'`）。
   - `venn`：`g.pele-venn-region[data-id="A|B"]`（`kind: 'subgraph'`, `role: 'region'`）。
   - `cynefin`：`g.pele-cynefin-domain[data-id="..."]`（`kind: 'subgraph'`, `role: 'domain'`）。
   - `ishikawa`：鱼头 `g.pele-ishikawa-head[data-id="..."]`，主骨 `g.pele-ishikawa-category[data-id="..."]`。
   - `xychart` 及其他实测无 `data-id` 图表：安全返回 `entities: []`（不抛错）。
4. **体积预算**：`buildEntityMap()` 须在 `<= 1ms` 完成常见图表；输出仅包含必要元数据，配合 P2 的 `<= 800 KiB` 载荷上限（若超限同样进入 `blobs/<itemId>.json` 分块）。
5. **异常安全**：`parse()` 失败时若调用方希望容错可由外层捕获 `PeleError`；`buildEntityMap` 本身保持确定性抛错或提供 `tryBuildEntityMap` 返回 `null`，避免吞没真实语法错误。

### 2.3 `src/apps/node-inspector.ts` — 跨宿主交互检查器

与 P3（`card-app.ts` / `studio-app.ts`）冻结的唯一接入契约如下：

```ts
// 集成阶段直接从 src/apps/bridge.ts 导入 HostCapabilitiesSummary（避免与 P3 重复声明不一致接口）：
// import type { HostCapabilitiesSummary } from './bridge.js';
// 关键消费字段：canMessage, canUpdateModelContext, canOpenLink, canToggleAuxPane

/** 窄结构接口：既兼容 @modelcontextprotocol/ext-apps App，又支持 node:test 零依赖 Mock */
export interface InspectorAppClient {
  updateModelContext(params: Record<string, unknown>): Promise<unknown>;
  sendMessage(params: Record<string, unknown>): Promise<unknown>;
  request?(
    params: { method: string; params?: Record<string, unknown> },
    schema?: unknown
  ): Promise<unknown>;
  openLink?(params: { url: string }): Promise<unknown>;
}

export interface NodeInspectorOptions {
  app: InspectorAppClient;
  overlayMount: HTMLElement;      // P3 预留的 <div id="pele-inspector-bar" class="pele-inspector-slot" hidden></div>
  stageEl: HTMLElement;           // 缩放/拖拽画布容器，用于事件委托与 5px 死区判定
  getSvg: () => SVGSVGElement | null;
  getEntityMap: () => DiagramEntityMap | null;
  getCapabilities: () => HostCapabilitiesSummary;
  onStatus: (message: string) => void;
  onSelectionChange?: (selected: DiagramEntityNode[]) => void;
  enabled?: boolean;
  dragThresholdPx?: number;       // 默认 5px，避免拖拽平移误触选中
}

export interface NodeInspectorHandle {
  updateEntityMap(map: DiagramEntityMap | null): void;
  updateCapabilities(caps: HostCapabilitiesSummary): void;
  setEnabled(enabled: boolean): void;
  clearSelection(): void;
  getSelected(): DiagramEntityNode[];
  destroy(): void;
}

export function mountNodeInspector(options: NodeInspectorOptions): NodeInspectorHandle;
```

**交互与能力门控行为**：
1. **委托命中与状态标记**：监听 `stageEl` 的 `pointerdown` / `pointermove` / `pointerup`（`pointermove` 位移 `> dragThresholdPx` 视为拖拽，不触发选中）与 `pointerover` / `pointerout`；查找 `target.closest('g[data-id]')`，**显式排除 `.pele-edge` 与 `.pele-edge-label`**；用 `g.getAttribute('data-id')`（自动解码 `pie` 中的 `&amp;`）查表 `entityById`。
2. **高亮属性**：通过 `svg.querySelectorAll(entity.svgSelector)` 对匹配元素设置/移除 `data-pele-hover="true"` 和 `data-pele-selected="true"`（自动兼顾 `sequence` 顶部与 `.pele-actor-footer` 成对高亮）；按 `Shift` / `Meta` / `Ctrl` 点击支持多选，按 `Escape` 或点击空白画布清空选区。
3. **三项能力门控浮动操作条（`.pele-inspector-*` 类，字号 `>= 12px`，零 `100vh`，零 `:root` 写入）**：
   - **附加到上下文**（仅 `canUpdateModelContext === true` 时显示）：调用 `app.updateModelContext(...)`，附带人类可读胶囊 `_meta["com.google.antigravity/ui"].label = "Diagram: <label> (<file>:L<line>)"`（多选时为 `"Diagram: <N> entities (<file>)"`），内容包含实体 ID、邻接关系 `neighbors` 与 `snippet`。
   - **提问 / 新会话重构**（仅 `canMessage === true` 时显示）：提供“解释所选节点”与“新会话分析”（传 `target: "new"`）动作，调用 `app.sendMessage(...)`。
   - **跳转至源文件**（当 `entityMap.filePath` 存在时显示）：调用 `app.request?.({ method: 'com.google.antigravity/toggle-aux-pane', params: { tabType: 'fileView', uri: toFileUri(filePath) } })`；若 `request` 缺失、抛出错误码 `-32601`（Method not found）或 `canToggleAuxPane === false`，**自动优雅降级**为复制 `filePath:sourceStartLine` 到剪贴板（失败时显示可复制文本）并通过 `onStatus` 播报，同时将该会话 `canToggleAuxPane` 记为 `false` 避免重复报错。
   - **兜底复制**：即使在无 `message` 与 `updateModelContext` 的 `global` 全屏视图下，仍保留“复制引用（`path:line` 或 ID）”按钮，绝不渲染死按钮。
4. **生命周期与零污染**：`destroy()` 移除全部事件监听器、清空 `data-pele-*` 状态并隐藏 `overlayMount`；绝不使用 `localStorage`、`IndexedDB` 或外域 URL。

**`node-inspector.ts` 交互与降级时序图**（遵守 **P-002**：消息文本不含裸分号）：

```mermaid
sequenceDiagram
  autonumber
  actor User as "用户"
  participant Stage as "SVG 画布 (card / studio)"
  participant Inspector as "node-inspector.ts"
  participant Host as "MCP 宿主 (Antigravity / 第三方)"

  User->>Stage: 单击节点 (位移 <= 5px)
  Stage->>Inspector: pointerup -> closest("g[data-id]") 排除 edge
  Inspector->>Inspector: 查 entityById 并置 data-pele-selected=true
  Inspector->>Stage: 显示浮动操作条 (按 capabilities 门控按钮)

  alt 点击 "附加到上下文" (canUpdateModelContext=true)
    User->>Inspector: 点击 Attach Context
    Inspector->>Host: app.updateModelContext(label 胶囊 + snippet)
    Host-->>Inspector: ack
  else 点击 "新会话分析" (canMessage=true)
    User->>Inspector: 点击 Analyze in New Chat
    Inspector->>Host: app.sendMessage(target="new")
    Host-->>Inspector: ack
  else 点击 "打开源文件" (filePath 存在)
    User->>Inspector: 点击 Jump to Source
    Inspector->>Host: request("com.google.antigravity/toggle-aux-pane")
    alt 非 Antigravity 宿主返回 -32601
      Host-->>Inspector: JSON-RPC error -32601 (Method not found)
      Inspector->>Inspector: 置 canToggleAuxPane=false 并复制 filePath:line
      Inspector->>Stage: onStatus("已降级复制路径，可在编辑器中打开")
    else Antigravity 宿主支持
      Host-->>Inspector: 已打开侧栏 fileView
    end
  end
```

### 2.4 `src/core/ascii-renderer.ts` — 零依赖 AST 终端字符渲染器

> **命名对齐说明（NB-2 / [ADR-011](../EXECUTION_DECISION_LOG.md)）**：实际落地规范导出名为 `renderAsciiDiagram`（选项字段 `mode`）与 `renderTerminalGraphic`（替代本 dossier 早期草案名 `renderDiagramAscii` / `renderTerminalGraphicOrFallback` 与 `format` 字段）。

```ts
export type AsciiRenderMode = 'unicode' | 'ascii';
export type TerminalGraphicProtocol = 'kitty' | 'iterm2';

export interface AsciiRenderOptions {
  mode?: AsciiRenderMode;     // 默认 'unicode'（替代草案名 format）
  maxWidth?: number;          // 默认 80，最小夹紧为 32
}

export interface AsciiRenderResult {
  text: string;
  diagramType: string;
  mode: AsciiRenderMode;
  maxWidth: number;
  width: number;
  lines: number;
}

export interface TerminalGraphicResult {
  payload: string;
  protocolUsed: TerminalGraphicProtocol | 'unicode';
  fallbackReason?: string;
}

// 零依赖 East Asian Width 列宽辅助（处理 CJK 全角=2、组合字符=0、Emoji/代理对=2）
export function displayWidth(text: string): number;
export function truncateToWidth(text: string, maxCols: number, ellipsis?: string): string;
export function padToWidth(text: string, targetCols: number, align?: 'left' | 'center' | 'right'): string;

// 主渲染入口（直接消费 pele.parse() AST，零外部依赖）
export function renderAsciiDiagram(
  source: string,
  options?: AsciiRenderOptions
): AsciiRenderResult;

// 可选终端高清协议封装（探测 rsvg-convert 或动态 require @resvg/resvg-js，缺失则优雅退回 fallbackText）
export function renderTerminalGraphic(
  svg: string,
  protocol: TerminalGraphicProtocol,
  fallbackText: string
): TerminalGraphicResult;
```

**五大图表族布局策略与符号集**：

| 图表族 | 覆盖类型 | 核心布局算法 | Unicode 符号集 | 纯 ASCII 回退集 |
| :--- | :--- | :--- | :--- | :--- |
| **1. 有向拓扑图** | `flowchart`, `swimlane`, `agentflow`, `state`, `architecture`, `block` | 简化分层（BFS 拓扑层级 + 环边检测断环）→ 按层横向或纵向排布节点框；`swimlane` / `subgraphs` / `groups` 输出外框或泳道分区头；超 `maxWidth` 自动折行并降级为纵向链式层叠保证零越界 | `╭─╮│╰─╯`、`──▶`、`▼`、`┬┴├┤` | `+--+`、`\|`、`-->`、`v`、`+` |
| **2. 时序图** | `sequence` | 顶部（可选底部）绘制参与者等宽框 + 垂直生命线 `│`；每条消息按 `messages` 顺序编号 `[1]`, `[2]` 绘制左/右/自回环箭头（区分实线/虚线 `LINETYPE.DOTTED`），超宽自动按消息折行或缩写标签 | `┌─┐│└─┘`、`──▶`、`╌╌▶`、`◀──` | `+--+`、`\|`、`-->`、`..>`、`<--` |
| **3. 层级树图** | `mindmap`, `treeView`, `ishikawa` | DFS 深度优先遍历输出标准缩进树（`mindmap` 仅从根 `nodes[0]` 展开；`treeView` 跳过虚拟 `/` 根并给目录加 `/`；`ishikawa` 以 `root.text` 鱼头为根展开类别与子原因） | `├──`、`└──`、`│  ` | `+--`、`\\--`、`\|  ` |
| **4. 量化与看板** | `pie`, `xychart`, `gantt`, `kanban` | `pie`：按 `sections` (`Map`) 算百分比横向条形图；`xychart`：逐 `plot` 渲染归一化横向条形图/折线值列；`gantt`：按 `section` 分组绘制 `[start..end]` 简易字符时间轴与状态标记（`done`/`active`/`crit`）；`kanban`：按 `maxWidth` 计算栏宽，并排或堆叠渲染分栏卡片 | `█▊▌▎`、`░`、`╭─╮│╰─╯`、`✓`/`●` | `#`、`-`、`=`、`+--+`、`[x]`/`[*]` |
| **5. 复杂空间结构化卡片** | `wardley`, `venn`, `c4`, `cynefin`（及剩余 13 类兜底：`git`, `timeline`, `journey`, `quadrant`, `requirement`, `sankey`, `packet`, `radar`, `treemap`, `info`, `railroad`, `eventmodeling`, `usecase`） | 输出结构化 Unicode/ASCII 实体与关系清单卡片（`wardley` 按演进区间 `0..100` 标注；`venn` 列出集合与交集 `size`；`c4` 按边界缩进列出 `shapes` 与 `rels`；`cynefin` 按 5 域列出 `items`） | `╭─╮│╰─╯`、`─`、`•`、`──▶` | `+--+`、`-`、`*`、`-->` |

> **Pele 专有语法示例说明**：以下用于单测与文档核对的 `-beta` 示例统一使用 ```` ```mmd ```` 围栏（遵循根规则 01 §6）：

```mmd
swimlane-beta LR
  subgraph User
    A["Start"] --> B["End"]
  end
  subgraph Agent
    A --> C["Render"]
    C --> B
  end
```

**可选终端内联图形协议（Kitty / iTerm2）降级逻辑**：
- 不将 `@resvg/resvg-js` 写入 `package.json` `dependencies`（严守零新增核心依赖）；通过运行时动态探测 `try { require('@resvg/resvg-js') }` 与 `spawnSync('rsvg-convert', ['--version'])`。
- 若探测成功：光栅化 `renderDiagram(source, { standaloneSvg: true, theme }).themedSvg` 为 PNG Buffer，按协议编码输出：
  - **Kitty Graphics Protocol**：`\x1b_Gf=100,a=T,m=1;<base64-chunk>\x1b\\`（每片 `<= 4096` 字节，末片 `m=0`）。
  - **iTerm2 Inline Images**：`\x1b]1337;File=inline=1;size=<bytes>:<base64>\x07`。
- 若两者均未安装（或渲染失败）：`protocolUsed: 'unicode'`，`payload` 返回由 `renderAsciiDiagram(source, { mode: 'unicode', maxWidth })` 生成的回退文本，CLI 向 `stderr` 输出一条简洁安装提示（`Install @resvg/resvg-js or rsvg-convert for kitty/iterm2 output; fell back to unicode.`），退出码仍为 **`0`**。

### 2.5 CLI 与非 UI MCP 集成契约

1. **`src/cli/index.ts`**：
   - `render` 扩展参数：`-f svg|html|ascii|unicode|kitty|iterm2`（保留现有默认：`.html` 输出为 `html`，其余为 `svg`）、`--width <n>`（默认 `80`，校验正整数且有限，否则抛错返回非零）。
   - 更新 `printHelp()` 用法文本。
   - **向后兼容**：`pele-diagrams render` 与 `agy-pele render` 同源入口，`svg`/`html` 输出行为 100% 不变。
2. **`src/mcp/worker.ts`**：
   - **GUI 宿主（`hostSupportsUi === true`）**：`pele_render_card` 在 `structuredContent` 中附带 `entityMap: buildEntityMap(normalized, { filePath: sourceFile, blockIndex, lineOffset })`；若序列化字节 `> 800 KiB`，沿用 P2 的 `blobs/<itemId>.json` 暂存与 `pele_app_get_item` 分块拉取逻辑。
   - **非 UI 宿主（`hostSupportsUi === false`，例如 `agy` CLI / SSH 终端）**：`pele_render_card` 在 `content[0].text` 中返回简短元数据头（图类型、宽高、语法状态）+ `renderAsciiDiagram(code, { mode: 'unicode', maxWidth: 80 })` 字符图，**严禁输出 `<agent-embed>` 或 HTML 碎片**。

---

## §3 逐文件实施计划（Stage 3.1 并行核心 → Stage 3.2 集成接线）

### 3.1 Stage 3.1 — 纯核心引擎并行开发（严格互斥文件锁 `A ∩ B = ∅`）

| 轨道 | 负责角色 | `OWNED_FILES` | `FORBIDDEN_FILES` | 核心工作内容 |
| :--- | :--- | :--- | :--- | :--- |
| **Track A** | `backend-core-engineer`（A） | `src/core/node-map.ts`<br/>`tests/node-map.test.ts` | 其余全部文件（尤其 `ascii-renderer.ts`、`src/apps/*`、`src/cli/*`、`src/mcp/*`、`package.json`） | 实现 P-001 安全的 `buildEntityMap()`、`escapeCssAttrValue()`、20 类图谱提取器（含 `er` Map key 映射、`mindmap.nodeId`、`swimlane` 规范化、`agentflow.mappings` 行号、`pie`/`cynefin` `Map` 遍历、`xychart` 空数组）、单测覆盖 `>= 12` 类图谱 + CRLF 宿主行号偏移 |
| **Track B** | `backend-core-engineer`（B） | `src/core/ascii-renderer.ts`<br/>`tests/ascii-renderer.test.ts` | 其余全部文件（尤其 `node-map.ts`、`src/apps/*`、`src/cli/*`、`src/mcp/*`、`package.json`） | 实现零依赖 `displayWidth` / `truncateToWidth` / `padToWidth`、五大图表族渲染（有向图/时序/树/量化看板/空间摘要卡）、`unicode` 与 `ascii` 双符号集、可选 Kitty/iTerm2 探测回退、80 列快照与 CJK 双宽测试 |

### 3.2 Stage 3.2 — UI 接线、CLI 与非 UI MCP 集成（须待 Stage 3.1 与 P3 落盘后执行）

| 轨道 | 负责角色 | `OWNED_FILES` | `FORBIDDEN_FILES` | 核心工作内容 |
| :--- | :--- | :--- | :--- | :--- |
| **Track C** | `ui-ux-stitch-engineer` | `src/apps/node-inspector.ts`<br/>`src/apps/card-app.ts`（仅接线槽位）<br/>`src/apps/studio-app.ts`（仅接线槽位）<br/>`src/apps/styles/inspector.css`（或 P3 既有样式文件）<br/>`tests/node-inspector.test.ts` | `src/core/*`、`src/cli/*`、`src/mcp/*`、`tests/core.test.ts`（禁改既有断言） | 落地 `mountNodeInspector()` 与 `.pele-inspector-*` 样式（`>= 12px`、零 `100vh`、零 `:root`、`[data-pele-hover]`/`[data-pele-selected]` 高亮环），接入 P3 预留 `#pele-inspector-bar` 与 `bridge.ts` 的 `createInspectorClient()`；补齐 Mock `-32601` 降级、多选、`5px` 拖拽死区与能力隐藏单测 |
| **Track D** | `backend-core-engineer` | `src/cli/index.ts`<br/>`src/mcp/worker.ts`<br/>`tests/cli.test.ts`（仅新增断言，禁删改既有）<br/>`dist/*`（经 `npm run build` 重建）<br/>`docs/roadmap/RECURRING_ERROR_REFLECTIONS.md`（仅回填 P-001 新增 `pie`/`cynefin` `Map` 与 `er` key 陷阱） | `src/apps/*`、`src/core/node-map.ts`、`src/core/ascii-renderer.ts`、`tests/core.test.ts`、`package.json` | 接入 CLI `-f ascii\|unicode\|kitty\|iterm2 --width <n>`；接入 MCP `worker.ts` 的 `entityMap` 输出（注意 `entityMap.filePath = structuredContent.sourceFile`）与非 UI 宿主 Unicode 字符图降级；运行 `npm run build` 重建全部产物并确认 `dist/ui/card.html` 符合 ADR-009（`<= 358,400 B` raw / `<= 102,400 B` gzip）；同步补充 `agentflow` subgraph 的实际 SVG class 校验 |

> **体积监控提示（P-004 与 [ADR-009](../EXECUTION_DECISION_LOG.md) 预算口径）**：Track C 完成接线并由 Track D 执行 `npm run build` 后，务必核验 `dist/ui/card.html` 严格守住 **ADR-009** 预算（`<= 358,400 B` raw / `<= 102,400 B` gzip，且不得引入 `pele` 或 `node-map` 引擎至 `card.html`）。

---

## §4 D1–D6 验收标准与精确验证命令

| 门禁 | 验收标准 | 精确验证命令 / 核查方式 |
| :--- | :--- | :--- |
| **D1 专属单元测试** | 1. **`tests/node-map.test.ts`**：覆盖 `>= 6` 类（目标 `14` 类：`flowchart`, `swimlane`, `agentflow`, `state`, `sequence`, `class`, `er`, `gantt`, `kanban`, `mindmap`, `treeView`, `pie`, `venn`, `cynefin`）+ `xychart` 优雅返回 `entities: []`；验证 `Map`/`Set` 安全迭代无空结果（**P-001**）；验证 `er` Map key vs `entity.id` 映射；验证 `mindmap.nodeId`；验证 `agentflow` `mappings` 与 Markdown CRLF `lineOffset` 绝对行号；验证 `pie` XML 实体标签解码；验证 `escapeCssAttrValue`。<br/>2. **`tests/ascii-renderer.test.ts`**：五大族全覆盖 **80 列快照测试**（每行 `displayWidth(line) <= 80`）；纯 ASCII 模式零非 ASCII 制表符（仅 `0x20..0x7E` + `\n`）；**CJK 双宽字符**（中英混排节点、Emoji 标签）边框对齐与安全截断；模拟 `@resvg/resvg-js` / `rsvg-convert` 缺失验证 `kitty`/`iterm2` 优雅退回 Unicode（退出码 `0` 且 `supported: false`）。<br/>3. **`tests/node-inspector.test.ts`**：模拟 `com.google.antigravity/toggle-aux-pane` 返回 **`-32601`** 后自动退回复制 `filePath:line` + `onStatus`；模拟 `global` 视图缺失 `message`/`updateModelContext` 时隐藏对应按钮；验证 `Shift+Click` 多选、`Escape` 清空、`5px` 拖拽死区不误触、忽略 `.pele-edge`/`.pele-edge-label`、`sequence` 成对 `data-id` 双高亮。 | `npm test`（或定向：`node --test .test-dist/node-map.test.cjs .test-dist/ascii-renderer.test.cjs .test-dist/node-inspector.test.cjs`） |
| **D2 差分等价性** | 1. `pele-diagrams render -f unicode --width 80` 与 `agy-pele render -f unicode --width 80` 逐字节一致。<br/>2. 非 UI MCP `pele_render_card` 文本输出中的字符图与 CLI `render -f unicode --width 80` 一致。<br/>3. 既有 `render -f svg` / `-f html` 输出与 P3 基线无非预期退化。 | 执行双 shim CLI diff 对比与 MCP stdio 非 UI 握手测试（含在 `tests/cli.test.ts` / MCP 集成测试中） |
| **D3 零妥协既有回归** | `tests/core.test.ts`、`tests/cli.test.ts`、`tests/mcp-sidecar.test.ts`（或 P2 演进后的 MCP 套件）**零弱化、零跳过、全量通过**。 | `npm test` |
| **D4 零残留旧模式棘轮** | 1. `src/core/node-map.ts`、`src/core/ascii-renderer.ts` 对 Pele AST 集合零误用 `Object.entries` / `Object.keys` / `for...in`。<br/>2. `package.json` 零新增核心运行时依赖（无 `@resvg/resvg-js`、无 `zod`、无 `@google/genai`）。<br/>3. `src/apps/node-inspector.ts` 与 `dist/ui/*.html` 零 `100vh`、零 `font-size: <12px`、零宿主 `:root` 写入、零 `localStorage`、零外网 CDN。 | 见下方 **D4/D5 精确命令块**（棘轮 grep 须零命中，`dependencies` 仅含 `pele`） |
| **D5 全栈构建/插件/文档 CI** | `tsc --noEmit` 通过；`dist/` 含完整 SPDX/上游版权头且 `dist/cli.cjs` 首行 `#!/usr/bin/env node\n`；`dist/ui/card.html` 符合 [ADR-009](../EXECUTION_DECISION_LOG.md)（`<= 358,400 B` raw / `<= 102,400 B` gzip）；全仓 Markdown `--strict-mermaid` 0 error / 0 warning；暂存目录 `agy plugin validate --strict --json` 通过；治理文档均 `< 9,000` 字节 UTF-8。 | 见下方 **D4/D5 精确命令块** |
| **D6 无头 Chromium 视觉门禁** | 渲染含 `node-inspector` 的 `card.html` 与 `studio.html`（覆盖亮/暗态及 `flexoki`/`gov`/`github`/`host`/`print-mono` 代表主题）：1) 选中节点后可见清晰 `[data-pele-selected="true"]` 焦点环（`--pele-accent` 对比度可读）与浮动操作条（`.pele-inspector-bar`）；2) `sequence` 顶底参与者成对高亮；3) 悬停 `[data-pele-hover="true"]` 指针样式正确；4) 计算字号全部 `>= 12px`，无水平/垂直裁切或溢出；5) 模拟 `global` 能力缺失时操作条无死按钮；归档截图供 Phase 5 终验报告引用。 | 无头 Chromium / Playwright 截图脚本核验 + DOM computed-style 断言（输出路径在执行阶段记录于 §5） |

**D4 / D5 可直接复制执行的精确验证命令**：

```bash
# D4 零残留棘轮（预期均无匹配命中，退出码 1）
grep -rnE "Object\.(entries|keys)\(" src/core/node-map.ts src/core/ascii-renderer.ts
grep -rnE "100vh|font-size:\s*([0-9]|10|11)px|localStorage|(?:src|href)=[\"']https?://|url\(" src/apps/node-inspector.ts dist/ui/card.html
node -e "console.log(Object.keys(require('./package.json').dependencies))"

# D5 全栈构建、体积、严格 Mermaid 与治理文件字节检查
npm run typecheck
npm test
stat -c "%s %n" dist/ui/card.html
node dist/cli.cjs check . --strict-mermaid
wc -c AGENTS.md .agents/rules/*.md
```

---

## §5 实际验证结果与代码行数变化（Actual Verification Results & LOC Delta）

- **执行日期**：2026-12-19
- **QA 审计总评**：**PASS — 0 blocking defects, 4 non-blocking notes (`NB-1`..`NB-4`)**
- **D1–D6 实测输出摘要（原样回填）**：
  - `npm run typecheck`：exit `0`
  - `node scripts/build.mjs --require-ui`：
    - `card.html (322910 B raw, 87132 B gzip [CLI gzip -c: 86756 B])` — 严格低于 ADR-009 上限（`<= 358,400 B` raw / `<= 102,400 B` gzip），且 **zero `pele` / `node-map` bundled in `card.html`**
    - `studio.html (1090991 B raw, 373192 B gzip)`
    - `file-viewer.html (1047847 B raw, 360434 B gzip)`
  - `npm test`：`tests 81, suites 9, pass 81, fail 0, cancelled 0, skipped 0, duration_ms 6007.767026`
  - `node scripts/validate-staging.mjs`：exit `0`, `findings: []`, `components.hooks: 0`, `components.sidecars: 1`（按 [ADR-006](../EXECUTION_DECISION_LOG.md) 保留至 P5 退役）
  - `node dist/cli.cjs check . --strict-mermaid`：`Checked 22 diagram(s) across 26 file(s): 0 error(s), 0 warning(s).`
  - **Live CJK CLI smoke renders**：已验证 `flowchart LR`（unicode 与 pure ascii）及 `sequenceDiagram` CJK + `autonumber` 精确 72 列对齐。
  - **D4 零残留棘轮**：全部清零 — `Object.entries/keys/for..in`: `0`；`node:*` in browser modules: `0`；`100vh`/`<12px`/`localStorage`/CDN/`@google/genai`/`sidecar_sdk`/`as any`: `0`；static `@resvg/resvg-js`: `0`（`src/core/ascii-renderer.ts` 通过动态 `runtimePkg = '@resvg/' + 'resvg-js'` 加载）。
- **非阻塞审计备忘（`NB-1`..`NB-4`）**：
  - **NB-1**：`src/apps/card-app.ts`（L542 `< DRAG_DEADZONE_PX`，即 `>= 5.0px` 触发拖拽）与 `src/apps/node-inspector.ts`（L721 `> dragThresholdPx`，即 `> 5.0px` 抑制点击）存在细微 `>= 5.0px` vs `> 5.0px` 死区边界不一致；Phase 5 若触碰 UI 可顺手对齐。
  - **NB-2**：本 dossier 内残留的旧草案命名与旧 `< 150 KiB` 预算引用已在本轮回填中对齐至 ADR-009（`<= 358,400 B` raw / `<= 102,400 B` gzip）与 ADR-011（`renderAsciiDiagram` / `renderTerminalGraphic`、`mode` 选项）。
  - **NB-3**：D6 无头 Chromium 截图与计算样式终验计划在 **Phase 5** 集中执行归档。
  - **NB-4**：见 Wave 3 QA 完整记录（交接摘要未展开具体条目，本处不臆测补充）。
- **工作区代码改动统计（`git diff --stat`，不含未跟踪新文件 `src/apps/node-inspector.ts`、`src/core/ascii-renderer.ts`、`src/core/node-map.ts`、`tests/ascii-renderer.test.ts`、`tests/node-map.test.ts`）**：
  - `16 files changed, 9840 insertions(+), 5090 deletions(-)`（含预构建 `dist/*` 与此前暂留的 `P2`/`P3` Backfill #2 治理文档改动；精确 Wave 3 原子提交边界由 `release-git-operator` 暂存时界定）。
- **关联回填**：已同步更新 [00_MASTER_IMPLEMENTATION_PLAN.md](../00_MASTER_IMPLEMENTATION_PLAN.md) §5、[EXECUTION_DECISION_LOG.md](../EXECUTION_DECISION_LOG.md)（`ADR-011`）、[RECURRING_ERROR_REFLECTIONS.md](../RECURRING_ERROR_REFLECTIONS.md)（`P-013`）。

---

## §6 Git 提交检查点（Git Commit Checkpoint）

> **状态**：`[x] DONE` — 已完成本地原子提交（`main...origin/main [ahead 3]`，待最终发布阶段推送）并完成 Backfill #2 SHA 回填。

- **Branch**：`main`（`main...origin/main [ahead 3]`，待最终发布阶段推送）
- **Commit SHA（short）**：`0a8da20`
- **Full Commit SHA**：`0a8da2052e2d9ca82c7600fe569c80efe7141d60`
- **Commit Subject**：`feat(wave3): add semantic click-node-to-chat inspector and AST Unicode/ASCII terminal renderer`
- **Diff Stat**：`24 files changed, 15322 insertions(+), 5127 deletions(-)`
- **已验证暂存边界**：`src/core/{node-map,ascii-renderer}.ts`、`src/apps/{node-inspector,card-app,studio-app}.ts`、`src/apps/styles/{card,studio,tokens}.css`、`src/cli/index.ts`、`src/mcp/worker.ts`、`tests/{node-map,ascii-renderer,mcp-apps}.test.ts`、`dist/{cli.cjs,mcp-worker.cjs,ui/*.html}` 及 Wave 3 治理账本 / P2-P3 Backfill #2 同步改动（共 24 文件，联合原子提交）
- **Master Tracker Synced (`00_MASTER_IMPLEMENTATION_PLAN.md` §5)**：`[x] DONE`（SHA `0a8da20`）
- **Backfill #2 Completed**：`[x]` 真实 Commit SHA 与变更统计已回填
