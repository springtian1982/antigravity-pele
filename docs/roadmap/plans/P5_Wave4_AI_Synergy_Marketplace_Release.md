# P5 / Wave 4 Dossier：AI 协同套件、Sidecar 正式退役、`v1.0.0` 文档同步与 Marketplace 发布（`v0.8.0` → `v1.0.0`）

> **阶段编号**：`P5 / Wave 4`（目标版本：`1.0.0`）  
> **上游依据**：[总实施计划](../00_MASTER_IMPLEMENTATION_PLAN.md) · [设计蓝图 §§1.1, 2, 5, 6, 7](../architecture-v2-upgrade-design.md) · [ADR-001 ~ ADR-005](../EXECUTION_DECISION_LOG.md) · [陷阱反思录 P-001 ~ P-006](../RECURRING_ERROR_REFLECTIONS.md)  
> **建议执行角色**：`ai-synergy-engineer` + `backend-core-engineer` + `release-git-operator`（严格按 `OWNED_FILES` 互斥锁推进；终验衔接：`independent-qa-critic`）  
> **前置条件**：P1（`v0.2.0` 合规/主题/CI）、P2（`v0.5.0` MCP Apps 后端与 `src/preview/server.ts`）、P3（`v0.5.0` `dist/ui/*.html` 与 `rules/AGENTS.md`）、P4（`v0.8.0` `node-map.ts`/`node-inspector.ts`/`ascii-renderer.ts`）均已验收提交。  
> **当前状态**：`[x] DONE`（Wave 4 实现、Sidecar 退役与 Phase 5 终验 D1–D6 已通过并完成原子提交 `2ae36bb`；收口记录提交与 `git push origin main` 随即执行）

---

## §1 现状取证与差异矩阵（Forensic Inventory & Divergence Matrix）

### 1.1 当前基线（`v0.1.0` 盘点）与前置状态

在撰写本 Dossier 时，已对仓库现有相关文件完成逐行核验：

1. **AI / Skill / Agent 资产现状**：
   - `agents/` 目录**尚未存在**；当前 `agy plugin validate` 报告 `components.agents === 0`。
   - `skills/pele-mermaid/SKILL.md`（共 82 行）：仍描述 `antigravity-pele`、`<agent-embed src="file:///...">`、`sidecar://antigravity-pele/pele_studio/` 与 `agy-pele`，**未覆盖** MCP Apps `ui://` 工作流、终端 Unicode/ASCII 降级、Pele 与 `gemini-nano-banana-3`（`svg_layering`）双引擎视觉路由及 `antigravity-preview-09-2026` 云端沙盒挂载。
   - `rules/AGENTS.md`（共 25 行）：P3 将先行切换至 MCP Apps 优先路由，P5 负责与最终 `v1.0.0` 文档及 `agents/pele-architect.md` 口径做收口一致性核验。
   - 已从本机官方插件 `egm/agents/codebase_details.md` 实证 Antigravity 插件 Subagent YAML frontmatter 基础键为：`name`、`description`、`license`（**未**在未验证前臆造自定义 `model` 键，目标模型要求写入正文契约，并在 P5 通过 `agy plugin validate --strict` 校验 `components.agents === 1`）。
2. **Sidecar 退役前置存量盘点（全仓实测 `sidecar` 关键词命中 48 处）**：
   - `sidecars/pele_studio/`（`sidecar.json`、`index.html`、`styles.css`、`dist/{server.mjs, ui.js}`）
   - `src/sidecar/{server.ts, ui-client.ts}`（待 P2 完成 `src/preview/server.ts` 抽离并经 D2 差分等价测试后，P5 执行正式清理）
   - `scripts/build.mjs`：第 88–115 行仍打包 `sidecars/pele_studio/dist/{server.mjs, ui.js}`（含 `external: ['sidecar_sdk']`）
   - `package.json`：`keywords` 含 `"sidecar"`，`files` 含 `"sidecars/"`
   - `tests/core.test.ts` 第 227–228 行：硬断言 `sidecars/pele_studio/dist/server.mjs` 与 `sidecars/pele_studio/dist/ui.js` 版权头（已入账 **[ADR-006](../EXECUTION_DECISION_LOG.md)**，P5 据此将断言文件列表等价演进为 `dist/ui/*.html` + `dist/ai-cli.cjs`，**绝不**删除或弱化 SPDX/`kepano`/`Lucide Icons` 核心检查！）
   - `tests/mcp-sidecar.test.ts`：第 9 行从 `../src/sidecar/server.js` 导入 `startStandalonePreviewServer`（P2 迁移为 `../src/preview/server.js`，P5 核实零 `src/sidecar/` 与 `sidecar_sdk` 引用）。
   - `src/core/upgrader.ts` 与 `upgrade-cards` CLI：**明确保留**，作为历史旧会话 `pele-*.html` 的只读维护工具（ADR-005）。
3. **品牌图标 `assets/logo.svg` 现状实测**：
   - 文件 `743` 字节，`viewBox="0 0 128 128"`，透明画布，主体 `<rect x="14" y="14" width="100" height="100" rx="22" fill="#205ea6" stroke="#fffcf0" stroke-width="3"/>`（四周留白 `14px / 128px = 10.94%`，接近 10% 规范），配色 `#205ea6` / `#fffcf0` / `#d0a215` / `#3aa99f` / `#da702c` 在亮暗底色上均高对比。P5 在 Marketplace 提交前再以无头 Chromium 亮/暗背景截图做最终肉眼复核。
4. **文档基线盘点（共 8 文件 1,169 行）**：
   - `README.md`（193 行）、`docs/README.md`（65 行）
   - `docs/user-guide/{getting-started.md (143), chat-and-studio.md (78), cli-reference.md (197), diagram-types.md (221)}`
   - `docs/developer-guide/{architecture.md (173), contributing.md (99)}`
   - 待 P5 全部同步至 `pele-diagrams v1.0.0`（MCP Apps 四表面、5 族主题、ASCII CLI、可选 AI 模块、退役 Sidecar 后的最新目录结构）。
5. **Gemini API 最新规范核实（来自本机 `gemini-api-dev` 官方参考）**：
   - REST 必须携带 `Api-Revision: 2026-05-20` 请求头。
   - **Decisions API**：`POST /v1beta/decisions`，模型 `gemini-decision-2`（262k 输入 / 0 输出 Token，`$0.10 / 1M` 输入 Token）；`noul` 覆盖完整 **`[0, 1]`**（不可沿用 `decision-1` 的 `[0.01, 0.99]` 边界假设）；`score` 的 `confidence` 表示概率围绕分数的聚集度（最高类别概率须读 `Math.max(...Object.values(answer.probabilities))`）；阈值须校准。
   - **Interactions API**：`POST /v1/interactions`，默认 `gemini-4-hydrogen`（可选 `gemini-4-neon` / `gemini-4-carbon`；严禁废弃的 `gemini-4-argon` / `gemini-2.5-*` / `gemini-2.0-*` / `gemini-1.5-*`）；离散 `thinking_level`（Hydrogen/Neon 默认 `high` 且支持 `xhigh`，禁用 `minimal`；Carbon 默认 `medium` 最高 `high`）；**严禁**传 `temperature` / `top_p` / `top_k` / `thinking_budget`；通过 `store: true` + `previous_interaction_id` 续轮修复。
   - **Nano Banana 3 (`gemini-nano-banana-3`) 分层 SVG**：仅限付费层，必须走 **`v1beta`**，`generation_config: { image_config: { task: "svg_layering" }, thinking_level: "medium" | "high" }`（禁用 `"low"`），`timeout >= 300_000` ms，**必须省略 `max_output_tokens`**，单轮（禁 `previous_interaction_id` / tools），从 `interaction.steps` 读取 `image/svg+xml` 与 PNG 预览。
   - **Managed Agents (`antigravity-preview-09-2026`)**：`v1beta` + `environment: "remote"`，挂载仓库后自动识别 `AGENTS.md` 与 `.agents/skills/`。

### 1.2 差异与兼容性处置矩阵

| 模块 / 领域 | P4 完成后基线（`v0.8.0`） | P5 / Wave 4 目标（`v1.0.0`） | 处置策略 |
| :--- | :--- | :--- | :--- |
| `agents/pele-architect.md` | 不存在（`components.agents === 0`） | 新增零 API Key 捆绑架构测绘 Subagent（目标 `Gemini Helium` / `Gemini 4 Hydrogen`） | 随插件零成本分发，强制 `pele_check_markdown` 校验闭环与 `file:///...#Lxx` 节点引用 |
| `skills/pele-mermaid/SKILL.md` | 仍保留 `v0.1` `<agent-embed>` 与 `sidecar://` 指引 | 升级为 MCP Apps 四表面 + ASCII 降级 + Pele/NB3 双引擎路由 + `antigravity-preview-09-2026` 挂载指南 | 同步保留 33 图表扩展语法速查示例，不丢失已有教学价值 |
| `src/ai/` → `dist/ai-cli.cjs` | 不存在 | 新增 `client.ts`、`drift-audit.ts`、`from-image.ts`，独立打包为懒加载 `dist/ai-cli.cjs` | Node 20 原生 `fetch` + `Api-Revision: 2026-05-20`；**绝不**打入 `dist/cli.cjs` 或 `dist/mcp-worker.cjs`（ADR-004） |
| `src/cli/index.ts` | 无 `ai` 子命令 | 增加 `ai audit-drift` 与 `ai from-image` 懒加载分发（运行时 `require('./ai-cli.cjs')`） | 无 `GEMINI_API_KEY` 时返回清晰引导（退出码 `2`），零影响核心离线命令 |
| `sidecars/pele_studio/` & `src/sidecar/` | 处于待退役过渡期 | **正式删除**目录与 `sidecar_sdk` 引用；更新 `scripts/build.mjs`、`package.json`、`scripts/install.mjs` | 本地 `preview --watch` 100% 由 `src/preview/server.ts` 承接；保留 `upgrader.ts` 与 `upgrade-cards` |
| 测试断言文件更新 | `tests/core.test.ts` L227–228 检查 `sidecars/pele_studio/dist/*` | 依据已落账的 **ADR-006** 替换为校验 `dist/ui/*.html` 与 `dist/ai-cli.cjs` SPDX/上游版权头 | 严格保持版权检查强度，零断言弱化；新增 `tests/ai-contracts.test.ts` Mock HTTP 契约测试 |
| 版本号与清单 | `0.2.0`（P1）→ `0.5.0`（P2 `serverInfo.version`）→ `0.8.0`（P4 里程碑） | 同步 `.antigravity-plugin/plugin.json`、`plugin.json`、`.claude-plugin/plugin.json`（可选）、`package.json`、`src/cli/index.ts`、`src/mcp/index.ts` → **`1.0.0`** | 确保 `serverInfo.name === "pele-diagrams"`、`version === "1.0.0"`，全部对外清单一致 |
| 用户/开发者文档与根治理 | 含过渡期 `sidecars/` 与 `v0.1` 截图/表述 | 全量重写/同步为 `pele-diagrams v1.0.0` 并执行上下文反腐化 GC（根 `AGENTS.md` + `.agents/rules/*.md` 裁剪旧描述） | 全仓 `check . --strict-mermaid --format github-actions` 0 error / 0 warning |

---

## §2 目标契约与规范路径（Target Contracts & Canonical Paths）

### 2.1 整体架构与零污染隔离拓扑

```mermaid
flowchart TB
  subgraph OfflineCore["100% 离线零 Key 核心产物 (零 @google/genai / 零外网 fetch)"]
    CLI["dist/cli.cjs<br/>(render / check / extract / preview / hook / mcp)"]
    MCP["dist/mcp.cjs + dist/mcp-worker.cjs"]
    UI["dist/ui/{card,studio,file-viewer}.html"]
    Agent["agents/pele-architect.md<br/>(零 Key 宿主 Subagent)"]
    Skill["skills/pele-mermaid/SKILL.md<br/>(MCP Apps + ASCII + 双引擎路由)"]
  end

  subgraph LazyAI["隔离可选 BYOK 产物 (仅显式运行 ai 子命令时懒加载)"]
    AICli["dist/ai-cli.cjs<br/>(Node 20 原生 fetch + Api-Revision: 2026-05-20)"]
    Client["src/ai/client.ts<br/>(废弃参数拦截 / Key 脱敏 / 超时)"]
    Drift["src/ai/drift-audit.ts<br/>(POST /v1beta/decisions, gemini-decision-2)"]
    Img["src/ai/from-image.ts<br/>(POST /v1/interactions, gemini-4-hydrogen/neon)"]
    AICli --> Client
    AICli --> Drift
    AICli --> Img
  end

  subgraph External["按需外部端点 (仅配置 GEMINI_API_KEY 且显式调用)"]
    DecAPI["POST /v1beta/decisions<br/>(0 output tokens, noul [0,1])"]
    IntAPI["POST /v1/interactions<br/>(thinking_level, previous_interaction_id)"]
    NB3["gemini-nano-banana-3 (v1beta)<br/>(svg_layering 概念海报路由规范)"]
    Managed["antigravity-preview-09-2026<br/>(Remote Sandbox 挂载规范)"]
  end

  CLI -.->|"运行时按需 require('./ai-cli.cjs')"| AICli
  Drift --> DecAPI
  Img --> IntAPI
  Skill -.->|"仅文档指引 (不自动调用)"| NB3
  Skill -.->|"云端 CI 挂载指引"| Managed
  Agent --> MCP
```

### 2.2 零 Key 捆绑 Subagent：`agents/pele-architect.md`

遵循已实证的 Antigravity 插件 Agent frontmatter 规范（仅使用官方验证键 `name`、`description`、`license`）：

```markdown
---
name: pele-architect
description: Read-only codebase architecture mapper that analyzes imports, API boundaries, state machines, schemas, and event flows to emit validated Pele/Mermaid diagrams with file:///...#Lxx node references. Zero API key required (optimized for Gemini Helium / Gemini 4 Hydrogen).
license: MIT
---
```

**核心契约要点**：
1. **零 API Key、只读分析**：直接复用用户在 Antigravity 中选用的宿主模型（推荐 **`Gemini Helium`** 或 **`Gemini 4 Hydrogen`** 实现高速并行目录遍历）；**严禁**修改业务源代码。
2. **场景 → 图表选型映射**：服务/代理链路选 `agentflow-beta` 或 `swimlane-beta`；跨系统时序选 `sequenceDiagram`；状态流转选 `stateDiagram-v2`；领域事件流选 `eventmodeling`；数据模型选 `erDiagram`；宏架构选 `c4` / `architecture-beta`；仓内 GitHub 文档优先标准 Mermaid 12.1 23 类。
3. **强制校验闭环**：每次产出 Mermaid 后必须调用 `pele_check_markdown`（仓内文档加 `strictMermaid: true`）直至 **`0 error / 0 warning`**；聊天回复通过 `pele_render_card` 内联呈现，纯终端回退 `pele-diagrams render -f unicode`。
4. **节点源码锚点规范**：输出图表后必须附带结构化节点引用表，每项使用标准 RFC-8089 行号链接 `file:///abs/path/to/file.ts#Lxx`，以便联动 `node-map` / `node-inspector` “点击节点即对话”。

### 2.3 升级版 `skills/pele-mermaid/SKILL.md`

必须覆盖五大章节（保留既有 33 类图表速查语法示例）：
1. **MCP Apps 优先工作流**：`pele_render_card`（内联 `ui://pele/card.html`，`scrollable: false`，无 `<agent-embed>`）、`pele_open_studio`（`aux_pane` / `global`）、`pele_file_viewer`（`.mmd`/`.mermaid`）、节点拾取 `updateModelContext` 联动。
2. **纯终端优雅降级模式**：无 `io.modelcontextprotocol/ui` 宿主（`agy` CLI / SSH）自动输出 Unicode/ASCII 字符画，以及 `pele-diagrams render -f unicode|ascii|kitty|iterm2` 用法。
3. **双引擎视觉路由矩阵（Pele vs Nano Banana 3）**：

| 需求特征 | 路由目标 | 强制参数与成本边界 |
| :--- | :--- | :--- |
| 严谨工程逻辑图（流程/时序/状态/ER/架构/甘特/泳道/AgentFlow/GitGraph/EBNF 等 33 类） | **`pele-diagrams`（默认首选）** | `<1ms`、100% 确定性无幻觉、离线零费用、Git 可 Diff |
| 汇报封面、产品概念插画、非结构化隐喻视觉、带美术排版的可编辑分层矢量海报 | **`gemini-nano-banana-3`（可选，付费 Tier API Key）** | 必须 `v1beta`；`generation_config: { image_config: { task: "svg_layering" }, thinking_level: "medium" \| "high" }`（禁 `"low"`）；`timeout >= 300_000` ms；**省略 `max_output_tokens`**；单轮无 `previous_interaction_id`/tools；从 `interaction.steps` 提取 `image/svg+xml` 与 PNG 预览 |

4. **Gemini API Managed Agents 远程沙盒挂载指南**：演示使用 `antigravity-preview-09-2026`（`api_version: "v1beta"`, `environment: "remote"`, 默认 `gemini-4-hydrogen`）挂载目标 Git 仓库后，沙盒自动识别 `AGENTS.md`、`.agents/skills/`、`skills/pele-mermaid/SKILL.md` 与预构建 `dist/cli.cjs`（零编译、零浏览器）执行自动化文档测绘与 `--strict-mermaid` 校验流水线。
5. **可选 BYOK 命令索引**：`pele-diagrams ai audit-drift` 与 `pele-diagrams ai from-image`（标注仅需在显式调用时设置 `GEMINI_API_KEY`）。

### 2.4 隔离 BYOK REST 模块契约（`src/ai/` → `dist/ai-cli.cjs`）

#### A. `src/ai/client.ts`（零 SDK 依赖原生 `fetch` 封装）

```ts
export const GEMINI_API_REVISION = '2026-05-20';
export const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com';
export const NB3_MIN_TIMEOUT_MS = 300_000;

export const FORBIDDEN_GEMINI4_PARAMS = [
  'temperature',
  'top_p',
  'top_k',
  'thinking_budget',
] as const;

export const DEPRECATED_MODELS = new Set([
  'gemini-4-argon',
  'gemini-2.5-pro',
  'gemini-2.5-flash',
  'gemini-2.0-flash',
  'gemini-1.5-pro',
  'gemini-1.5-flash',
]);

export interface GeminiClientOptions {
  apiKey?: string;            // 默认读 process.env.GEMINI_API_KEY
  baseUrl?: string;           // 默认读 process.env.PELE_GEMINI_API_BASE || DEFAULT_GEMINI_BASE_URL（便于 Mock 测试）
  timeoutMs?: number;         // 默认 60_000；若为 NB3 辅助检查不得低于 300_000
  fetchImpl?: typeof fetch;   // 允许单测注入自定义 fetch
}

export function assertNoForbiddenParams(payload: Record<string, unknown>): void;
export function assertSupportedModel(model: string): void;
export function redactApiKey(text: string, apiKey: string): string;
export function resolveGeminiConfig(opts?: GeminiClientOptions): {
  apiKey: string;
  baseUrl: string;
  timeoutMs: number;
};
export async function geminiPostJson<TResponse>(
  endpointPath: '/v1/interactions' | '/v1beta/decisions',
  body: Record<string, unknown>,
  opts?: GeminiClientOptions
): Promise<TResponse>;
```

- **固定请求头**：
  - `Content-Type: application/json`
  - `Api-Revision: 2026-05-20`
  - `x-goog-api-key: <apiKey>`
- **安全不变量**：`redactApiKey()` 过滤所有抛出错误与 stderr 日志，严禁将 `GEMINI_API_KEY` 写入 stdout/stderr、草稿、缓存或仓库文件。`assertNoForbiddenParams()` 递归检查顶层与 `generation_config`，一旦命中 `temperature`/`top_p`/`top_k`/`thinking_budget` 立即抛出 `Error`。

#### B. `src/ai/drift-audit.ts`（`pele-diagrams ai audit-drift`）

- **CLI 签名**：`pele-diagrams ai audit-drift [--since <git-ref>] [--docs <paths...>] [--config .pele-drift.json] [--model gemini-decision-2] [--format text|json|github-actions] [--dry-run]`
- **端点与并发约束**：`POST /v1beta/decisions`，默认 `model: "gemini-decision-2"`；单次请求并发提交 `1..1000` 个问题（超限按批分片）。
- **请求体 Schema**：
  ```json
  {
    "model": "gemini-decision-2",
    "input": [
      { "type": "text", "text": "=== CODE DIFF ===\n...\n=== MERMAID DIAGRAM (<filePath>:L<line>) ===\n..." }
    ],
    "questions": {
      "is_drifted": {
        "type": "noul",
        "instructions": "Does the Mermaid diagram materially contradict or omit architectural changes present in the code diff?"
      },
      "drift_type": {
        "type": "choice",
        "instructions": "Classify the primary discrepancy if drifted.",
        "criteria": {
          "none": "Diagram still accurately reflects the code",
          "added_removed_component": "Module, service, or data store added or deleted",
          "changed_flow": "Call sequence, dependency direction, or state transition changed",
          "renamed_interface": "API path, class, or event name changed"
        }
      },
      "fidelity_score": {
        "type": "score",
        "instructions": "Rate how faithfully the diagram matches the updated code from 1 (obsolete) to 5 (accurate).",
        "criteria": ["1 - Obsolete", "2 - Major gaps", "3 - Partially outdated", "4 - Minor drift", "5 - Accurate"]
      }
    }
  }
  ```
- **校准与响应解析不变量**：
  - `is_drifted` (`noul`)：接受完整 **`[0, 1]`** 闭区间（含边界值 `0` 与 `1`，**绝不**假设 `[0.01, 0.99]`）。
  - `fidelity_score` (`score`)：分别透出 `scoreClusterConfidence: answer.confidence`（围绕分数的聚集度）与 `topProbability: answer.probabilities ? Math.max(...Object.values(answer.probabilities)) : undefined`（最高概率类别值），避免误把聚集度当成 Top-1 概率。
  - **`.pele-drift.json` 可选校准文件 Schema**：
    ```ts
    export interface DriftCalibrationConfig {
      schemaVersion: 1;
      model: 'gemini-decision-2' | 'gemini-decision-1';
      noulDriftThreshold: number;       // 默认 0.65（需随仓内标注样本校准）
      minFidelityScore: number;         // 默认 3.5
      minChoiceConfidence: number;      // 默认 0.50
      ignorePaths: string[];            // glob/前缀忽略列表
    }
    ```
  - 报告输出复用 `github-actions` 转义风格，直接对已腐化文档图表输出 `::warning file=...,line=...::` PR 注解。

#### C. `src/ai/from-image.ts`（`pele-diagrams ai from-image <image>`）

- **CLI 签名**：`pele-diagrams ai from-image <imagePath> [-o <out.mmd|out.svg|out.html>] [-f mmd|svg|html] [--type <diagramTypeHint>] [--model gemini-4-hydrogen|gemini-4-neon|gemini-4-carbon] [--thinking-level low|medium|high|xhigh] [--theme <mode>] [--max-repairs 2] [--json]`
- **状态化自修复时序**（严格遵守 Pitfall P-002：消息文本零裸分号）：

```mermaid
sequenceDiagram
  autonumber
  participant CLI as "dist/ai-cli.cjs (from-image)"
  participant API as "POST /v1/interactions"
  participant Core as "validateDiagram() (<1ms)"

  CLI->>API: Turn 0 (base64 image + thinking_level=high, store=true)
  API-->>CLI: interaction.id + steps[model_output].text
  CLI->>CLI: extractMermaidFence(outputText)
  CLI->>Core: validateDiagram(code)
  alt 第 0 轮语法通过
    Core-->>CLI: valid=true
    CLI-->>CLI: 输出 .mmd / .svg / .html
  else 语法错误且 repairCount < maxRepairs (<= 2)
    loop 最多 2 轮状态化自修复
      CLI->>API: Turn k (previous_interaction_id + PeleError 行列与片段)
      API-->>CLI: new interaction.id + 修正代码
      CLI->>Core: validateDiagram(repairedCode)
    end
  end
```

- **硬约束**：
  - `maxRepairs` 硬上限钳制为 `Math.min(2, Math.max(0, opts.maxRepairs ?? 2))`。
  - 模型与 `thinking_level` 校验：`gemini-4-hydrogen` 与 `gemini-4-neon` 默认 `"high"`、支持 `"xhigh"`、拒绝 `"minimal"`；`gemini-4-carbon` 默认 `"medium"`、最高 `"high"`（拒绝 `"xhigh"` 与 `"minimal"`）。
  - 请求体**绝对禁止**出现 `temperature`、`top_p`、`top_k`、`thinking_budget`。
  - 每轮必须重新传入 `generation_config`（官方规则：`generation_config` 与 `system_instruction` 属 interaction 级作用域，不随 `previous_interaction_id` 自动继承）。

#### D. `src/cli/index.ts` 懒加载接线契约

```ts
// 严禁在顶层 static import '../ai/*'
async function handleAi(args: string[]): Promise<number> {
  const aiEntry = path.join(path.dirname(__filename), 'ai-cli.cjs');
  const localRequire = createRequire(__filename);
  const aiMod = localRequire(aiEntry) as { runAiCli: (argv: string[]) => Promise<number> };
  return aiMod.runAiCli(args);
}
```

- **构建边界**：`scripts/build.mjs` 为 `src/ai/index.ts`（统一汇总导出 `runAiCli`）单独新增 `esbuild.build()` → `dist/ai-cli.cjs`（带 `OWN_LICENSE_BANNER` 或内嵌 `pele` 时带 `BUNDLE_LICENSE_BANNER` — 若 `ai-cli.cjs` 复用 `src/core/renderer.ts` 则**必须**使用 `BUNDLE_LICENSE_BANNER`！）。

### 2.5 `v1.0.0` 发布与 Phase 5 终验清单

1. **版本同步清单**（全量 `1.0.0`）：
   - `.antigravity-plugin/plugin.json`、`plugin.json`、`.claude-plugin/plugin.json`（如创建）
   - `package.json`（`version: "1.0.0"`，移除 `files` 中 `"sidecars/"` 与 `keywords` 中 `"sidecar"`）
   - `src/cli/index.ts`（`VERSION = '1.0.0'`）
   - `src/mcp/index.ts`（确认 `serverInfo: { name: 'pele-diagrams', version: '1.0.0' }`）
2. **Antigravity Marketplace 提交清单**：
   - [ ] `npm run validate:staging`（`agy plugin validate --strict --json <staging-dir>`）退出码 `0`，`components.agents === 1`、`components.rules === 1`、`components.skills === 1`、`components.mcpServers === 1`、`components.sidecars === 0`、`components.hooks === 0`
   - [ ] `name: "pele-diagrams"`、`displayName: "Pele Diagrams"` 无禁用品牌前缀（`Antigravity`/`Gemini`/`Claude`/`Cursor`）
   - [ ] `assets/logo.svg` 1:1（`128x128`）、透明底约 10.9% 四周留白、无头 Chromium 亮/暗背景截图清晰无裁切
   - [ ] `license: "MIT"`、`LICENSE` 与 `THIRD_PARTY_NOTICES.md` 齐备、全部 `dist/` 含 SPDX 与上游版权头
   - [ ] 3 条 `suggestedPrompts` 与 `keywords` 准确无误，仓库外链与 README 深度链接均可访问
   - [ ] 零活跃 `hooks.json`（避免 `v2.42.0` `Needs review` 安全拦截徽章）
   - [ ] `dist/ui/card.html < 150 KiB`，`studio.html` & `file-viewer.html < 1.8 MiB`，默认 CSP 零外域 CDN
3. **npm `pele-diagrams` 发布清单**：
   - [ ] `npm pack --dry-run` 逐项审查打包内容（不含 `.agents/`、根 `AGENTS.md`、`src/`、`tests/`、`sidecars/`、`docs/roadmap/`）
   - [ ] 本地 tarball 安装冒烟：`pele-diagrams --version`、`agy-pele --version`、`pele-diagrams render -`、`pele-diagrams mcp`（`initialize` + `ping`）
   - [ ] 确认 `bin/pele-diagrams`、`bin/agy-pele`、`dist/cli.cjs` 均为 `0o755` 且 `dist/cli.cjs` 首行为 `#!/usr/bin/env node\n`
   - [ ] Git Tag `v1.0.0`（待用户授权后推送与 `npm publish --access public`）
4. **Phase 5 终验门禁衔接**：
   - P5 原子提交完成前，移交 `independent-qa-critic` 产出 `docs/roadmap/FINAL_VERIFICATION_REPORT.md`，执行全量 D1–D6（含无头 Chromium 对 `card.html`、`studio.html`、`file-viewer.html` 及 5 族主题亮/暗态的截图与计算样式核验、多宿主/降级矩阵复核及性能红线 P95 `<2ms`）。

---

## §3 逐文件实施计划（File-by-File Implementation Plan）

### 3.1 建议执行锁定范围（Mission II，双阶段锁互斥）

- **子锁 5A — `ai-synergy-engineer`**：
  - `agents/pele-architect.md`（新建）
  - `skills/pele-mermaid/SKILL.md`（修改）
  - `src/ai/client.ts`、`src/ai/drift-audit.ts`、`src/ai/from-image.ts`、`src/ai/index.ts`（新建）
  - `tests/ai-contracts.test.ts`（新建）
- **子锁 5B — `backend-core-engineer`**：
  - `src/cli/index.ts`（修改：接入懒加载 `ai` 子命令 + `VERSION = '1.0.0'`）
  - `src/mcp/index.ts`（修改：`version: '1.0.0'`）
  - `scripts/build.mjs`（修改：新增 `dist/ai-cli.cjs`、移除 `sidecars/pele_studio/dist/*` 构建）
  - `scripts/install.mjs`（修改：移除 `sidecars` 拷贝、新增 `agents` 拷贝）
  - `src/preview/server.ts`（修改：在删除 `sidecars/pele_studio/` 与 `src/sidecar/` **之前**，解耦并确认独立本地预览静态资产不再引用 `sidecars/pele_studio/`）
  - 删除 `sidecars/pele_studio/` 与 `src/sidecar/`（前提：P2 `src/preview/server.ts` 已验收且上述解耦完成）
  - `package.json`、`.antigravity-plugin/plugin.json`、`plugin.json`、可选 `.claude-plugin/plugin.json`（升版 `1.0.0`，去 `sidecar`）
  - `tests/core.test.ts`（依据已落账的 ADR-006 更新 L227–228 版权断言路径列表为 `dist/ui/*.html` + `dist/ai-cli.cjs`）
- **子锁 5C — `release-git-operator` + `context-governance-architect`**：
  - `README.md`、`docs/README.md`、`docs/user-guide/*.md`、`docs/developer-guide/*.md`、`rules/AGENTS.md`（同步 `v1.0.0`）
  - `AGENTS.md`、`.agents/rules/*.md`（移除过渡期 `sidecars/` 描述，复测 `< 9,000` 字节 UTF-8）
  - `docs/roadmap/EXECUTION_DECISION_LOG.md`（回填 ADR-006 执行结果与实测记录）

> **互斥原则**：5A ∩ 5B ∩ 5C = ∅，5A 与 5C 文档部分可并行，5B 构建/删除结束后统一执行 D1–D6 门禁与原子提交。

### 3.2 逐文件改动清单

| 顺序 | 文件路径 | 操作 | 关键内容 |
| :--- | :--- | :--- | :--- |
| 1 | `agents/pele-architect.md` | 新建 | 按 §2.2 写入零 Key 测绘 Subagent（frontmatter 仅 `name`/`description`/`license`） |
| 2 | `skills/pele-mermaid/SKILL.md` | 修改 | 按 §2.3 升级为 MCP Apps + ASCII 降级 + Pele/NB3 双引擎路由 + `antigravity-preview-09-2026` 挂载指南 |
| 3 | `src/ai/client.ts` | 新建 | 原生 `fetch`、`Api-Revision: 2026-05-20`、`PELE_GEMINI_API_BASE`、废弃参数/模型拦截、Key 脱敏 |
| 4 | `src/ai/drift-audit.ts` | 新建 | `gemini-decision-2` `POST /v1beta/decisions`、`noul` `[0,1]`、`score` 双置信度字段、`.pele-drift.json` 校准、Git Diff 抽取与 `github-actions` 输出 |
| 5 | `src/ai/from-image.ts` | 新建 | `gemini-4-hydrogen`/`neon`/`carbon` `POST /v1/interactions`、`thinking_level` 校验、`previous_interaction_id` `<=2` 轮自修复 |
| 6 | `src/ai/index.ts` | 新建 | 导出 `runAiCli(argv)` 处理 `audit-drift`、`from-image` 与 `ai --help` |
| 7 | `src/cli/index.ts` | 修改 | 懒加载 `require('./ai-cli.cjs')`（无顶层 static import）；`VERSION = '1.0.0'` |
| 8 | `scripts/build.mjs`、`scripts/install.mjs` | 修改 | 打包 `dist/ai-cli.cjs`（`BUNDLE_LICENSE_BANNER`）；移除 `sidecars/` 构建与复制；安装脚本复制 `agents/` |
| 9 | `src/preview/server.ts` → 删除 `sidecars/pele_studio/`、`src/sidecar/` | 修改 / 删除 | 先确认并解耦 `src/preview/server.ts` 独立预览静态资产零引用 `sidecars/pele_studio/`，再正式退役常驻 Sidecar |
| 10 | `.antigravity-plugin/plugin.json`、`plugin.json`、`package.json`、`src/mcp/index.ts` | 修改 | 统一升版 `1.0.0`（演进链：`0.2.0` P1 → `0.5.0` P2 `serverInfo.version` → `1.0.0` P5 全量）；`package.json` 移除 `"sidecars/"` 与 `"sidecar"` 关键词，加入 `"agents/"` |
| 11 | `tests/core.test.ts`（L227–228，依据 ADR-006） | 修改 | 断言列表从退役的 `sidecars/pele_studio/dist/*` 替换为 `dist/ui/{card,studio,file-viewer}.html` 与 `dist/ai-cli.cjs`（版权强度不减） |
| 12 | `tests/ai-contracts.test.ts` | 新建 | 基于 `node:http` 本地 Mock Server 的完整 REST 契约测试（覆盖 §4 D1 全部断言） |
| 13 | `README.md`、`docs/**/*.md`、`rules/AGENTS.md` | 修改 | 全量同步 `pele-diagrams v1.0.0`；清除过时 `<agent-embed>` 与 `sidecar://` 描述 |
| 14 | `AGENTS.md`、`.agents/rules/*.md` | 修改 | 上下文反腐化 GC：移除旧 `sidecars/` 过渡说明，复测每份 `< 9,000` 字节 UTF-8 |

---

## §4 D1–D6 验收标准与可执行验证命令

| 门禁 | 验收标准 | 可执行验证命令 |
| :--- | :--- | :--- |
| **D1 专属单测（含 Mock HTTP 契约）** | `tests/ai-contracts.test.ts` 启动本地 `node:http` 临时端口并注入 `PELE_GEMINI_API_BASE` 完整验证：1) 所有请求携带 `Api-Revision: 2026-05-20` 与 `x-goog-api-key`；2) `audit-drift` 命中 `/v1beta/decisions`、`model: "gemini-decision-2"`，边界值 `noul: 0` 与 `noul: 1` 正常解析不抛越界错误，正确区分 `confidence` 与 `Math.max(...Object.values(probabilities))`，正确读取 `.pele-drift.json` 自定义阈值；3) `from-image` 命中 `/v1/interactions`、`thinking_level: "high"`、`store: true`，断言请求 JSON **绝不含** `temperature`/`top_p`/`top_k`/`thinking_budget`；4) 自修复闭环：Mock 第 1 轮返回破损 Mermaid → 验证第 2 轮携带 `previous_interaction_id` 与准确 `PeleError` 行号并成功收敛；Mock 连续 3 次失败 → 验证总请求数严格为 `3`（`1 + 2` 轮修复上限）且返回非零退出码；5) 拒绝废弃模型（`gemini-4-argon`/`gemini-2.5-flash`）与非法 `thinking_level`（`minimal` on Hydrogen、`xhigh` on Carbon）；6) 无 `GEMINI_API_KEY` 返回退出码 `2` 且错误日志经 `redactApiKey` 脱敏 | `npm test` |
| **D2 差分等价** | 1) 退役 `sidecars/pele_studio/` 后 `pele-diagrams preview <dir> --no-open --no-watch`（基于 `src/preview/server.ts`）仍完整通过 401/403/200/409 安全契约测试；2) `pele-diagrams` 与 `agy-pele` 输出一致（`--version` 均含 `1.0.0`） | `npm test` |
| **D3 零妥协回归** | 全量 `tests/`（含更新断言路径后的 SPDX/版权检查、33 图表、4 道写回安全防线、MCP Apps `ui://`、node-map、ASCII 快照、AI 契约）100% 通过 | `npm test` |
| **D4 零残留棘轮** | 1) `dist/cli.cjs`、`dist/mcp.cjs`、`dist/mcp-worker.cjs`、`dist/card-runtime.js`、`dist/ui/*.html` 均不含 `@google/genai`、`generativelanguage.googleapis.com`、`sidecar_sdk`；2) `src/ai/` 中除 `FORBIDDEN_GEMINI4_PARAMS` 常量黑名单定义与单测外，无任何实际传参使用 `temperature`/`top_p`/`top_k`/`thinking_budget`；3) 发布包/暂存目录无 `sidecars/`、无 `hooks.json`、无外网 CDN URL；4) 根 `AGENTS.md` 与 `.agents/rules/*.md` 全 `< 9,000` 字节 UTF-8 | `! grep -rnE "@google/genai\|generativelanguage\.googleapis\.com\|sidecar_sdk" dist/cli.cjs dist/mcp.cjs dist/mcp-worker.cjs dist/card-runtime.js dist/ui/ && test ! -d sidecars/pele_studio && test ! -e hooks.json && wc -c AGENTS.md .agents/rules/*.md` |
| **D5 全栈构建/插件/文档/npm CI** | `npm run typecheck` 通过；`npm run validate:staging` 通过（`agents: 1, rules: 1, skills: 1, mcpServers: 1, sidecars: 0, hooks: 0` 且 0 error / 0 warning）；全仓 Markdown `check . --strict-mermaid --format github-actions` 0 error / 0 warning；`npm pack --dry-run` 无开发治理文件泄漏；`dist/cli.cjs` 首行为 `#!/usr/bin/env node\n` | `npm run typecheck && npm run build && npm test && node dist/cli.cjs check . --strict-mermaid --format github-actions && npm run validate:staging && npm pack --dry-run` |
| **D6 视觉与终验门禁（衔接 Phase 5）** | 由 `independent-qa-critic` 在无头 Chromium 对 `dist/ui/{card,studio,file-viewer}.html` + 5 族主题亮/暗态及 `assets/logo.svg`（亮/暗背景）截图取证，校验计算字号 `>= 12px`、对比度、无溢出裁切、`card.html < 150 KiB`、P95 `< 2ms`，出具 `docs/roadmap/FINAL_VERIFICATION_REPORT.md` 放行签字 | 见 Phase 5 终验 Dossier（`FINAL_VERIFICATION_REPORT.md`） |

---

## §5 实际验证结果与代码行变更（Actual Verification Results & LOC Delta）

- **最终审计结论**：**`PASS — 0 blocking defects`**（详见独立终验报告 [FINAL_VERIFICATION_REPORT.md](../FINAL_VERIFICATION_REPORT.md) 及 9 张 2× Retina 截图取证目录 `docs/roadmap/visual-qa/`，Phase 5 `8/8` PNG 经 `read_file` 多模态人工视觉审查、Phase 6 新增 `09-logo-light-dark.png` 核验通过）。
- **实际执行日期**：2026-12-19
- **TypeScript 类型检查（`npm run typecheck`）**：exit `0`（0 错误）。
- **严格 UI 构建与实测体积（`node scripts/build.mjs --require-ui`）**：exit `0`
  - `dist/ai-cli.cjs`：`1,093,465 B`（Phase 6 含代理错误指引与零基六档量表修复；隔离懒加载，`external: ['./ai-cli.cjs']`）
  - `dist/cli.cjs`：`1,211,208 B`（首行 `#!/usr/bin/env node\n`，`0o755`）
  - `dist/mcp-worker.cjs`：`1,246,287 B`
  - `dist/mcp.cjs`：`10,522 B`
  - `dist/card-runtime.js`：`11,768 B`
  - `dist/ui/card.html`：`324,499 B` raw / `87,517 B` gz（CLI `gzip -c`：`87,139 B`；符合 `ADR-009` `<= 358,400 B` raw / `<= 102,400 B` gz）
  - `dist/ui/studio.html`：`1,091,498 B` raw / `373,276 B` gz
  - `dist/ui/file-viewer.html`：`1,048,363 B` raw / `360,513 B` gz
- **全量测试套件（`npm test`，含 Mock HTTP 契约与 Phase 6 回归测试）**：`tests 89, suites 9, pass 89, fail 0, cancelled 0, skipped 0, duration_ms 7233.321089`（注：实际测试文件命名为 `tests/ai-synergy.test.ts`）。
- **单清单暂存态插件校验（`node scripts/validate-staging.mjs`）**：exit `0`，`components: { agents: 1, hooks: 0, mcpServers: 1, rules: 1, sidecars: 0, skills: 1, themes: 0 }, findings: []`（双清单字节一致）。
- **全仓 Mermaid 严格校验（`node dist/cli.cjs check . --strict-mermaid`）**：`Checked 22 diagram(s) across 27 file(s): 0 error(s), 0 warning(s).`（`FINAL_VERIFICATION_REPORT.md` 单独核验：`1/1: 0/0`）。
- **治理上下文体积（`wc -c AGENTS.md .agents/rules/*.md`）**：`7716` / `5691` / `5889` / `4594` B（全部 `< 9,000 B` UTF-8）。
- **`pele.render()` 核心渲染性能（`n=200` ESM 实测）**：`min=0.241ms, median=0.729ms, p95=1.663ms (<2ms), max=4.024ms`。
- **`npm publish --dry-run` 打包清单摘要（Phase 6 `bin` 规范化后）**：`28 files`（`1.9 MB` 压缩 / `6.1 MB` 解压，`shasum: 8e61f1b01b9f848da7bda8c003de92d3438b3a43`），零自动修正告警，tarball 内 `package/package.json` `bin` 为 `{"pele-diagrams":"dist/cli.cjs","agy-pele":"dist/cli.cjs"}`，零 `sidecars/`、`hooks.json`、根 `AGENTS.md`、`.agents/`、`src/`、`tests/`、`docs/` 泄漏。
- **D4 零残留与退役核验**：`sidecars/` 与 `src/sidecar/` 已物理删除；核心产物零 `@google/genai`、`generativelanguage.googleapis.com`、`sidecar_sdk`、`100vh`、`<12px`、外网 CDN；`card.html` 零 `pele` / `node-map`；`src/ai/` 废弃参数/模型仅存在于 `client.ts` 黑名单定义。
- **Phase 5/6 D6 视觉 QA（`docs/roadmap/visual-qa/`，Chrome `159.0.8154.6`，严格 `default-src 'none'` CSP）**：**9/9 PASS**（含新增 `09-logo-light-dark.png` `412,448 B`，`12/12` 加载且 `naturalSize=128×128`，`assets/logo.svg` `743 B` 无需修改；全部 `minFontSizePx = 12`、`sub12Count = 0`、`docOverflowX = 0px`、`leakedRootVars = []`、0 console/page/external/failed requests）；干跑阶段发现的全部 4 项真实视觉缺陷已修复并复验通过（详见 [ADR-012](../EXECUTION_DECISION_LOG.md)、[ADR-013](../EXECUTION_DECISION_LOG.md) 与 [FINAL_VERIFICATION_REPORT.md](../FINAL_VERIFICATION_REPORT.md)）。
- **Phase 6 实机联调与外部边界诚实披露**（详见 [FINAL_VERIFICATION_REPORT.md §7](../FINAL_VERIFICATION_REPORT.md)）：
  - **已实测完成**：全局安装（`--cleanup-legacy` 清理 `v0.1.0`、单清单安装、`63 of 63` 卡片升级）、Live Antigravity Desktop LS（`RefreshMcpServers` + `GetAllPlugins`）、3 配置跨宿主 SEP-1865 Stdio E2E、`assets/logo.svg` 四底色三尺寸截图（`09-logo-light-dark.png`）、线上 `GEMINI_API_KEY` E2E（垫片自动导出 `NODE_USE_ENV_PROXY=1`，`gemini-decision-2` 对齐 `4.341` / 漂移 `0.376`、`noul=0.9905`，`gemini-4-hydrogen` 图转流程图一次通过 `0/0`），以及 `npm publish --dry-run` 零告警。
  - **仅剩 2 项真实外部边界**：1) 公网 `npm publish --access public` 需交互式登录（`npm adduser` / `npm login`，当前 `ENEEDAUTH`；包名 HTTP `404` 可用）；2) 本机未安装 `claude` Desktop/CLI 二进制（已装 VS Code `1.150.0`，标准 SEP-1865 与 `-32601` 优雅降级已验证）。

---

## §6 Git Commit 检查点（Git Commit Checkpoint）

已完成 Wave 4 / Phase 5 原子提交并回填真实 SHA（收口回填提交与 `git push origin main` 随即执行）。

- Short SHA（`git rev-parse --short HEAD`）：`2ae36bb`
- Full SHA：`2ae36bb9099c29c0a7377f8b612bf83c7d77e16c`
- Commit 消息：`feat(wave4): add pele-architect subagent, isolated AI CLI, retire sidecar, pass D6 visual QA, and release v1.0.0`
- Diff 统计：`67 files changed, 8319 insertions(+), 3643 deletions(-)`
- 完整提交链：
  - `MISSION I`：`a3a4a6e`
  - `Wave 1 (P1)`：`3df611b`
  - `Wave 2 (P2 + P3)`：`8a4ff63`
  - `Wave 3 (P4)`：`0a8da20`
  - `Wave 4 (P5) + Phase 5 (v1.0.0)`：`2ae36bb`
- Git Tag（发布时创建）：`v1.0.0`（待用户授权确认）
- 后续动作：收口回填提交 `a02abbc` 已归档；**Phase 6**（`ADR-013` / `P-014`–`P-016`）已完成全部验证、Backfill #1、原子提交 `8e3495e`（完整 SHA `8e3495e6ecf3b0f1cd7f75dca3d001191147f3ab` — `feat(release): complete live host & Gemini API verification, logo visual QA, and npm bin fix`；`29 files changed, 1612 insertions(+), 163 deletions(-)`）与 **Backfill #2**；`v1.0.0` 附注标签、推送 `origin` 与 GitHub Release 随即基于本次回填提交执行。
- 回填同步清单：
  - [x] 本文件 `§5` 与 `§6` 已写入真实结果、SHA（`2ae36bb`）、提交消息与 diff 统计
  - [x] `docs/roadmap/00_MASTER_IMPLEMENTATION_PLAN.md` §5 状态表 `P5 / Wave 4` 与 `Phase 5` 行已更新为 `[x] DONE`（SHA `2ae36bb`）
  - [x] `docs/roadmap/EXECUTION_DECISION_LOG.md` ADR-006 已回填并追加 ADR-012
  - [x] `docs/roadmap/FINAL_VERIFICATION_REPORT.md` 已回填提交链 `2ae36bb` 与 `NB-1` 对齐状态并签字归档
