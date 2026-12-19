# `pele-diagrams`（别名：`agy-pele`）命令行完全手册

`pele-diagrams` 是随插件分发的跨平台（Windows / Linux）零依赖命令行工具（保留 `agy-pele` 完全等价别名），核心命令 100% 离线运行、零 Chromium、零 API Key。可选的 `ai` 子命令独立打包于 `dist/ai-cli.cjs`，仅在显式调用时懒加载。

---

## 全局选项

```bash
pele-diagrams --help       # 查看命令帮助
pele-diagrams --version    # 输出：pele-diagrams 1.0.0
agy-pele --version         # 等价别名，同样输出：pele-diagrams 1.0.0
```

---

## 子命令一览

| 子命令 | 用途 | 常用场景 |
| :--- | :--- | :--- |
| `render` | 将 `.mmd` 或标准输入渲染为 `svg`、`html`、`ascii`、`unicode`、`kitty` 或 `iterm2` | 出图、SSH 终端字符画、独立 HTML 卡片 |
| `check` | 扫描 `.md` / `.markdown` / `.mmd` / `.mermaid` 并校验语法与兼容性 | 本地检查、Pre-commit、GitHub Actions PR 注解 |
| `hook post-edit` | 快速校验单个刚修改的文件（忽略非图表扩展名） | 可选工作区编辑 Hook（`templates/workspace-hooks.json`） |
| `mcp` | 启动 SEP-1865 MCP stdio 服务器 | 跨宿主配置（如 `npx -y pele-diagrams mcp`） |
| `extract` | 从 Markdown 文档批量提取全部 Mermaid 代码块并输出 `manifest.json` | 静态站点构建、报告配图导出 |
| `upgrade-cards` | 原位升级历史 `v0.1` 时期遗留的 `pele-*.html` 卡片 | 历史旧会话维护（只读保留工具） |
| `preview` | 基于 `src/preview/server.ts` 启动零依赖本地 HTTP 热重载预览工作台 | 脱离 IDE 独立编辑整库图表 |
| `ai` | 可选隔离 BYOK 命令（`audit-drift` / `from-image`，懒加载 `dist/ai-cli.cjs`） | PR 图表腐化审计、白板照片转 Mermaid |

---

## 1. `pele-diagrams render`

### 语法

```bash
pele-diagrams render [input.mmd | -] [-o <out.svg|out.html|out.txt>] [-f svg|html|ascii|unicode|kitty|iterm2] [--width <n>] [--theme <mode>] [--title <str>] [--height auto|compact|<px>] [--max-height <px>]
```

### 参数说明

| 参数 | 说明 | 默认值 |
| :--- | :--- | :--- |
| `[input.mmd \| -]` | 输入文件路径，或 `-` / 管道从 `stdin` 读取 | 若 `stdin` 非 TTY 则自动读 `stdin` |
| `-o, --output <path>` | 输出文件路径；省略时写入 `stdout` | 打印到标准输出 |
| `-f, --format <fmt>` | `svg`、`html`、`ascii`、`unicode`、`kitty`、`iterm2` | 若 `-o` 以 `.html` 结尾则为 `html`，否则 `svg` |
| `-w, --width <n>` | 终端字符画（`ascii` / `unicode` / `kitty` / `iterm2` 回退）最大列宽（最小夹紧 `32`） | `80` |
| `--theme <mode>` | **5 族 11 变体**：`flexoki` / `flexoki-light` / `flexoki-dark`、`gov` / `gov-light` / `gov-dark`、`github` / `github-light` / `github-dark`、`print-mono`、`host` | `flexoki` |
| `--title <str>` | HTML 卡片顶栏标题（仅 `-f html` 有效） | 输入文件名或 `Mermaid Diagram` |
| `--height <mode>` | HTML 卡片工作区高度：`auto`、`compact`（`<= 416px`）或数字像素 | `auto` |
| `--max-height <px>` | 独立 HTML 卡片 `auto` 模式上限（范围 `200–4000`） | `2400` |

> **Kitty / iTerm2 说明**：未安装可选光栅化包 `@resvg/resvg-js` 时，CLI 会在 `stderr` 提示原因并自动优雅回退为 `unicode` 字符画。

### 使用示例

```bash
# 生成 GitHub Primer 浅色 SVG
pele-diagrams render arch.mmd -o arch.svg --theme github-light

# 生成黑白印刷版（含虚线序列区分）SVG
pele-diagrams render metrics.mmd -o metrics.svg --theme print-mono

# 终端 Unicode 字符画（默认 80 列）
cat flow.mmd | pele-diagrams render - -f unicode --width 80

# 纯 ASCII 输出（兼容无 UTF-8 宽字符环境）
cat flow.mmd | pele-diagrams render - -f ascii --width 100

# 生成独立交互式 HTML 工作卡
cat flow.mmd | pele-diagrams render - -f html -o flow.html --theme flexoki-dark --title "部署流程"
```

---

## 2. `pele-diagrams check`

递归扫描文件或目录（跳过 `node_modules`、`.git`、`dist`、`.test-dist`、`.next`、`.turbo`、`coverage`），定位语法错误与严格模式兼容警告的精确行列号。

### 语法

```bash
pele-diagrams check <paths...> [--strict-mermaid] [--json] [--format text|json|github-actions]
```

| 参数 | 说明 |
| :--- | :--- |
| `--strict-mermaid` | 若 ```` ```mermaid ```` 代码块包含 10 种 Pele 专属扩展类型，发出 `pele-exclusive-diagram` 警告并返回退出码 `1` |
| `--format <fmt>` | 输出格式：`text`（默认）、`json` 或 `github-actions`（输出 `::error` / `::warning file=...,line=...,col=...,title=...::` 注解） |
| `--json` | `--format json` 简写（不可与非 `json` 的 `--format` 混用） |

### 示例

```bash
pele-diagrams check README.md docs/ --strict-mermaid
pele-diagrams check . --strict-mermaid --format github-actions
```

---

## 3. `pele-diagrams hook post-edit`

专为编辑器或 Agent 钩子设计的单文件校验命令。若传入文件不是 `.md`/`.markdown`/`.mmd`/`.mermaid` 或不存在，则直接跳过并返回退出码 `0`。也可从 `stdin` 读取含 `tool_input.file_path` / `file_path` / `path` 的 JSON。

```bash
pele-diagrams hook post-edit [file] [--strict-mermaid] [--json] [--soft]
```

- `--soft`：即使发现诊断问题仍返回退出码 `0`（适合非阻断提示模式）。

---

## 4. `pele-diagrams mcp`

启动 SEP-1865 MCP stdio 服务器（`dist/mcp.cjs`），供外部 MCP 客户端直接挂载：

```json
{
  "mcpServers": {
    "pele": {
      "command": "node",
      "args": ["<path-to-plugin>/dist/mcp.cjs"]
    }
  }
}
```

---

## 5. `pele-diagrams extract`

批量提取 Markdown 中的 Mermaid 代码块并生成 `manifest.json`：

```bash
pele-diagrams extract <file.md> -o <out-dir> [-f svg|html] [--theme <mode>] [--height auto|compact|<px>] [--max-height <px>] [--json]
```

---

## 6. `pele-diagrams upgrade-cards`

只读保留的历史维护工具，用于将 `v0.1` 时期已写入 `~/.gemini/antigravity/brain/` 的静态 `pele-*.html` 卡片原位升级至最新模板：

```bash
pele-diagrams upgrade-cards [paths...] [--dry-run] [--json]
```

---

## 7. `pele-diagrams preview`

基于零依赖 `src/preview/server.ts`（已彻底取代退役的 `sidecars/pele_studio/`）启动仅绑定 `127.0.0.1` 的本地实时预览工作台，带一次性随机鉴权 Token、四道防线安全写回与 `fs.watch` 监听：

```bash
pele-diagrams preview [target] [--port <num>] [--no-open] [--no-watch]
```

---

## 8. `pele-diagrams ai`（可选隔离 BYOK 模块）

> **隔离保证**：核心产物（`dist/cli.cjs`、`dist/mcp.cjs`、`dist/mcp-worker.cjs`、`dist/ui/*.html`）**零 `@google/genai`、零外网 `fetch`**。仅当显式运行 `pele-diagrams ai` 时，CLI 才会在运行时按需加载 `dist/ai-cli.cjs`（基于 Node 20+ 原生 `fetch` 与 `Api-Revision: 2026-05-20`）。未配置 `GEMINI_API_KEY` 时返回退出码 `2` 并提示配置方式（`--help` 与 `--dry-run` 无需 Key）。

### A. 架构图腐化审计（`ai audit-drift`）

调用 `POST /v1beta/decisions`（默认模型 `gemini-decision-2`，0 输出 Token），结合 Git diff 检测文档图表是否过期，完整接受 `[0, 1]` 范围的 `noul` 值并区分 `scoreClusterConfidence` 与 `topProbability`。

```bash
pele-diagrams ai audit-drift [--since <git-ref>] [--docs <paths...>] [--config .pele-drift.json] [--model gemini-decision-2] [--format text|json|github-actions] [--dry-run]
```

### B. 图片/白板草图转校验 Mermaid（`ai from-image`）

调用 `POST /v1/interactions`（`gemini-4-hydrogen` / `gemini-4-neon` / `gemini-4-carbon`，使用离散 `thinking_level`，禁传 `temperature`/`top_p`/`top_k`/`thinking_budget`），并结合本地 `<1ms` `validateDiagram()` 与 `previous_interaction_id` 执行最多 `2` 轮状态化自修复。

```bash
pele-diagrams ai from-image <imagePath> [-o <out.mmd|out.svg|out.html>] [-f mmd|svg|html] [--type <diagramTypeHint>] [--model gemini-4-hydrogen|gemini-4-neon|gemini-4-carbon] [--thinking-level low|medium|high|xhigh] [--theme <mode>] [--max-repairs 2] [--json]
```

---

## CI / Git 自动化集成（直接使用 `templates/`）

仓库 `templates/` 目录已内置三个零配置模板（插件根包默认不捆绑活跃 `hooks.json`）：

- **GitHub Actions**：复制 `templates/github-actions-pele-check.yml` 至 `.github/workflows/pele-check.yml`。
- **Git `pre-commit`**：复制 `templates/pre-commit-pele-check.sh` 至 `.git/hooks/pre-commit` 并 `chmod +x`。
- **工作区 PostToolUse Hook**：复制 `templates/workspace-hooks.json` 至 `.agents/hooks.json`。
