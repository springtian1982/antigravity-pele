# 内联工作卡、Pele Studio 与四表面交互指南

`pele-diagrams v1.0.0` 基于 **SEP-1865 MCP Apps** 规范（`text/html;profile=mcp-app`）构建四个相互隔离的零外链交互表面，既在图形界面提供不裁切的深度交互体验，又在纯终端与项目文档中保持优雅降级和跨平台兼容。

---

## 1. 四大交互表面与文档路由

| 表面 / 载体 | 工具 / 资源 URI | 呈现与能力 |
| :--- | :--- | :--- |
| **1. Chat 对话内联卡片** | `pele_render_card` → `ui://pele/card.html` | 单文件轻量交互卡（`scrollable: false`，解锁最高 `10,000px` 无裁切视口）；无需向 `brain/` 写入大量 HTML 文件 |
| **2. Pele Studio 工作台** | `pele_open_studio`（兼容别名 `pele_open_in_studio`）→ `ui://pele/studio.html` | 挂载为 `aux_pane`（`hideFloatingComposer: true`）与 `global` 侧栏入口；内置 `pele` 引擎，支持 `<1ms` 实时编辑与安全回写 |
| **3. 独立文件编辑器** | `pele_file_viewer` → `ui://pele/file-viewer.html` | 直接接管工作区 `.mmd` / `.mermaid` 文件；通过 `resources/read` 读取，当宿主声明 `resources/write` 时启用保存 |
| **4. 纯终端降级（`agy` CLI / SSH）** | 无 `io.modelcontextprotocol/ui` 扩展时自动启用 | 返回精简摘要与 Unicode/ASCII 字符画，不含 HTML 或嵌入标签 |
| **会话 `.md` Artifact** | `pele_render_artifact_svg` | 输出亮暗自适应本地 `.svg` 文件并以图片语法嵌入 |
| **项目仓库 `.md` 文档** | `pele_check_markdown`（`strictMermaid: true`） | 23 种标准图用 ```` ```mermaid ```` 围栏，10 种 Pele 专属图用 ```` ```mmd ```` 围栏 |

> **零 Key 架构测绘**：在对话中可委派 `pele-architect` Subagent（`agents/pele-architect.md`）对仓库进行只读分析，产出的图谱自带源码行号锚点表并自动闭环校验。

---

## 2. 对话内联工作卡（`ui://pele/card.html`）

`pele_render_card` 在宿主首次挂载时即从 `structuredContent.width/height` 计算尺寸并在 `<10ms` 内发送 `size-changed`，避免聊天窗口 `150px` 高度折叠。

### 核心交互能力

1. **三模式视图切换**：**视图**、**源码**、**分栏**即时切换。
2. **5 族 11 变体主题实时切换**（严格封装在容器内，绝不污染宿主 `:root`）：
   - **Flexoki**（暖墨默认）：`flexoki`（自动）、`flexoki-light`、`flexoki-dark`
   - **Gov Clean**（政务清爽）：`gov`（自动）、`gov-light`、`gov-dark`
   - **GitHub Primer**：`github`（自动）、`github-light`、`github-dark`
   - **Print Mono**（黑白印刷/学术排版，带虚线序列描边）：`print-mono`
   - **Host**（跟随宿主 SEP-1865 CSS 变量并带 Flexoki 回退）：`host`
3. **缩放、拖拽与滚轮保护**：`-` / 适应百分比 / `+`（`20%`–`400%`），按住左键拖拽平移，仅 **`Ctrl/Cmd + 滚轮`** 触发缩放，普通滚轮自然滚动外层对话流。
4. **节点检查器（Node-to-Chat）**：直接利用 `pele@1.13.0` 原生 SVG `data-id` 与服务端下发的 `entityMap` 实体索引（`card.html` 保持零引擎耦合），支持悬停预览、点击高亮（含 `sequenceDiagram` 顶底成对 actor 同步高亮）以及在具备宿主能力时向对话回填选中节点上下文。
5. **无损导出与超大载荷分块**：一键复制源码、导出 **SVG** 与 **2x PNG**（自动匹配当前切换后的主题）；当渲染载荷超过 `800 KiB` 时，服务端自动落盘 `${PLUGIN_DATA}/blobs/<itemId>.json` 并经 `pele_app_get_item` 按需拉取，规避 `1 MiB` 会话记录上限。

---

## 3. Pele Studio 工作台（`ui://pele/studio.html`）

**Pele Studio** 可在 Antigravity 右侧辅助面板（`aux_pane`）或全局侧栏（`global`）打开，也可在终端运行 `pele-diagrams preview [目录或文件]` 使用基于 `src/preview/server.ts` 的本地独立预览版。

> **关于 `global` 视图降级**：在没有会话上下文的 `global` 侧栏中，Studio 会主动探测宿主能力并隐藏不可用的 `message` / `updateModelContext` 按钮，避免出现无效操作。

### 核心工作区功能

1. **双源导航树**：聚合当前会话的图表/草稿与当前工作区全部 `.md` / `.markdown` / `.mmd` / `.mermaid` 图表块（显示文件名与精确起始行号）。
2. **`<1ms` 实时编辑与精确诊断**：输入即渲染，语法错误时展示精确行列号并保留上一帧有效 SVG。
3. **`300ms` 草稿防丢失（零 `localStorage`）**：编辑器改动按 `300ms` 防抖自动调用内部 RPC `pele_app_save_draft` 持久化到 `${PLUGIN_DATA}/drafts/`，不依赖 `localStorage`、`IndexedDB` 或页面卸载钩子。
4. **四道防线安全写回源文件**：
   - **根目录遏制**：`fs.realpathSync` 校验目标严格位于允许工作区或会话 `brain/` 内（越界返回 `403`）。
   - **写入前语法校验**：调用 `renderDiagram()` 验证，语法错误拒绝落盘（返回 `400`）。
   - **SHA-256 乐观并发锁**：核对 16 位哈希；若文件已在外部变更则返回 `409 HASH_CONFLICT` 并提供磁盘版本差异加载选项。
   - **换行符与缩进保留 + 原子替换**：保留原文件 `CRLF`/`LF` 与围栏缩进，通过同目录临时文件 + `renameSync` 写入。
5. **多倍率导出**：一键下载带主题样式的 **SVG** 与 **1x / 2x / 3x PNG**。

---

## 4. 独立文件编辑器（`ui://pele/file-viewer.html`）

针对 `.mmd` 与 `.mermaid` 文件提供即开即编辑视图：
- 通过宿主传入的 `antigravity-file://<uuid>/...` URI 调用 `resources/read` 加载文本；
- 仅当 `hostContext["com.google.antigravity/resources"]?.write` 为真时启用 Save 按钮并通过 `com.google.antigravity/resources/write` 保存；
- 与 Studio 共享相同的 5 族主题切换、缩放平移、节点检查器与 SVG/PNG 导出能力。

---

## 5. 历史 `v0.1` 卡片兼容说明

对于 `v0.1` 时期在 `~/.gemini/antigravity/brain/` 下生成的静态 `pele-*.html` 旧版文件，插件仍保留只读维护命令 `pele-diagrams upgrade-cards` 进行原位升级；新会话统一走 SEP-1865 MCP Apps `ui://`，不再生成新的 `brain/pele-*.html` 文件。
