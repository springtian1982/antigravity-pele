# Antigravity Pele 文档中心

欢迎查阅 **Antigravity Pele (`antigravity-pele` / `agy-pele`)** 文档库。文档按读者角色分为**普通用户指南**与**开发者文档**两条路径。

```mermaid
flowchart TD
  Hub["Antigravity Pele 文档中心"]
  Hub --> Users["普通用户指南"]
  Hub --> Devs["开发者与贡献者文档"]
  Hub --> Roadmap["演进规划与架构设计"]

  Users --> U1["1. 安装与快速上手<br/>(getting-started.md)"]
  Users --> U2["2. 内联工作卡与 Pele Studio<br/>(chat-and-studio.md)"]
  Users --> U3["3. agy-pele CLI 命令行手册<br/>(cli-reference.md)"]
  Users --> U4["4. 33 种支持图表图鉴<br/>(diagram-types.md)"]

  Devs --> D1["1. 系统架构与内部原理<br/>(architecture.md)"]
  Devs --> D2["2. 本地开发、测试与贡献<br/>(contributing.md)"]

  Roadmap --> R1["1. 生态调研与演进提议<br/>(ecosystem-analysis-and-proposals.md)"]
  Roadmap --> R2["2. 下一代架构升级设计<br/>(architecture-v2-upgrade-design.md)"]
  Roadmap --> R3["3. 总实施计划与追溯矩阵<br/>(00_MASTER_IMPLEMENTATION_PLAN.md)"]
  Roadmap --> R4["4. ADR 决策账本与高频陷阱录<br/>(EXECUTION_DECISION_LOG / REFLECTIONS)"]
  Roadmap --> R5["5. P1–P5 分阶段实施档案<br/>(plans/P1..P5*.md)"]
```

---

## 面向普通用户（User Guide）

如果你希望在 Antigravity Desktop（Windows / Linux）或终端中快速启用、绘制、编辑、校验与导出 Mermaid 图表，请从这里开始：

| 文档 | 内容摘要 | 适合场景 |
| :--- | :--- | :--- |
| [安装与快速上手](user-guide/getting-started.md) | Windows / Linux 安装步骤、`agy-node` 回退机制、启用插件与 `PATH` 排障 | 首次安装与环境配置 |
| [内联工作卡与 Pele Studio 指南](user-guide/chat-and-studio.md) | 对话卡片交互、竖版自适应高度、Studio 实时编辑与 SHA-256 哈希回写 | 日常绘图、调优与导出 |
| [`agy-pele` 命令行完全手册](user-guide/cli-reference.md) | `render` / `check` / `extract` / `preview` 全命令、参数表与 CI/Git Hook 集成 | 终端批处理与自动化检查 |
| [33 种支持图表图鉴](user-guide/diagram-types.md) | 23 种 Mermaid 12.1 + 10 种 Pele 扩展语法分类表与已验证示例 | 查阅图表类型与编写语法 |

---

## 面向开发者与贡献者（Developer Guide）

如果你计划阅读源码、扩展工具能力、参与贡献或在企业内网定制发行版，请阅读：

| 文档 | 内容摘要 | 适合场景 |
| :--- | :--- | :--- |
| [系统架构与内部原理](developer-guide/architecture.md) | 4 大形态组件通信、渲染流水线、自适应高度计算、MCP `_meta` 路由与 Sidecar 安全模型 | 架构研读与深度集成 |
| [本地开发、测试与贡献指南](developer-guide/contributing.md) | 源码编译（`esbuild`）、TypeScript 检查、`node --test` 单测、`agy plugin validate` 与 PR 检查清单 | 二次开发与提交贡献 |

---

## 演进规划与架构设计（Roadmap & Architecture Design）

以下文档记录截至 2026 年 12 月的生态调研、平台演进分析以及采纳全部提议 1–4 的下一代架构设计蓝图：

| 文档 | 内容摘要 | 适合场景 |
| :--- | :--- | :--- |
| [生态调研、平台演进分析与演进提议](roadmap/ecosystem-analysis-and-proposals.md) | 本项目意图复盘、Antigravity MCP Apps/插件 1.1.0/Helium 演进、Gemini API 代际变化、开源竞品矩阵及提议 1–4 | 了解背景依据与路线取舍 |
| [下一代架构升级设计蓝图（`v0.2` → `v1.0`）](roadmap/architecture-v2-upgrade-design.md) | 统一 MCP Apps（`ui://`）四大表面、Marketplace 合规结构、AST 终端 ASCII 渲染、五族主题、可选 AI 套件与四波次实施门禁 | 架构评审与总体技术设计 |
| [总实施计划（`00_MASTER_IMPLEMENTATION_PLAN.md`）](roadmap/00_MASTER_IMPLEMENTATION_PLAN.md) | 阶段依赖 DAG、100% 需求追溯矩阵、7 角色互斥文件锁协议、D1–D6 全局门禁、状态追踪表与原子提交流程 | 执行调度与进度审计总控 |
| [架构与执行决策日志（`EXECUTION_DECISION_LOG.md`）](roadmap/EXECUTION_DECISION_LOG.md) | ADR-001 至 ADR-007 决策账本（更名合规、贡献者上下文分离、无默认 Hook、隔离 AI、MCP Apps、Sidecar 退役分期、跨计划契约差异冻结） | 查证关键权衡与实测证据 |
| [高频陷阱与反模式反思录（`RECURRING_ERROR_REFLECTIONS.md`）](roadmap/RECURRING_ERROR_REFLECTIONS.md) | P-001 至 P-006 已实证陷阱（`pele` ES6 `Map`/`Set`、`sequenceDiagram` 分号、`agy` CLI 暴露内部工具、`100vh`/`<12px`/SPDX、Stitch 代理、`node` 回退） | 编码与评审防踩坑速查 |
| [P1 / Wave 1 实施档案](roadmap/plans/P1_Wave1_Foundation_Compliance_Themes_CI.md) | 合规更名 `pele-diagrams`、`"pele"` 短键、`${PLUGIN_DATA}` 只读迁移、5 族 11 变体主题、`--format github-actions`、`hook post-edit` 与 `templates/` | Wave 1 (`v0.2.0`) 实施与验收 |
| [P2 / Wave 2A 实施档案](roadmap/plans/P2_Wave2A_MCP_Apps_Backend_and_Preview.md) | `@modelcontextprotocol/ext-apps` 后端、`ui://` 协议与能力协商、`src/mcp/schemas.ts`、`pele_app_*`、`>800 KiB` 分块与 `src/preview/server.ts` 抽离 | Wave 2A (`v0.5.0`) 后端实施与验收 |
| [P3 / Wave 2B 实施档案](roadmap/plans/P3_Wave2B_MCP_Apps_UIUX_Stitch_Frontend.md) | Stitch 4-Layer 设计提示、`card`/`studio`/`file-viewer` 单文件前端、`bridge.ts` 队列/防抖与 D6 8 场景视觉门禁 | Wave 2B (`v0.5.0`) 前端实施与验收 |
| [P4 / Wave 3 实施档案](roadmap/plans/P4_Wave3_Node_Inspector_and_Terminal_ASCII.md) | 20 类图谱 AST/SVG `data-id` 实测、`node-map.ts` + `node-inspector.ts` 语义检查器与 `ascii-renderer.ts` 零依赖终端字符渲染 | Wave 3 (`v0.8.0`) 实施与验收 |
| [P5 / Wave 4 实施档案](roadmap/plans/P5_Wave4_AI_Synergy_Marketplace_Release.md) | `agents/pele-architect.md`、隔离 `dist/ai-cli.cjs`、双引擎视觉路由、Sidecar 正式退役、`v1.0.0` 文档同步与 Marketplace 发布清单 | Wave 4 (`v1.0.0`) 实施与终验衔接 |

---

## 相关链接

- **项目仓库**：[springtian1982/antigravity-pele](https://github.com/springtian1982/antigravity-pele)
- **上游渲染引擎**：[obsidianmd/pele](https://github.com/obsidianmd/pele) · [pele.run](https://pele.run)
- **开源协议**：[MIT License](../LICENSE) · [Third-Party Notices](../THIRD_PARTY_NOTICES.md)
