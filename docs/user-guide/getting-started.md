# 安装与快速上手

本指南帮助你在 **Windows 10/11** 或 **Linux** 环境中完成 **Pele Diagrams (`pele-diagrams v1.0.0`)** 插件与命令行工具（含向后兼容别名 `agy-pele`）的安装、启用与基础验证。

---

## 运行环境要求

- **操作系统**：Windows 10/11（x64/ARM64）或 Linux（x64/ARM64）。
- **运行时**：推荐 `Node.js >= 20`；若本机尚未全局安装 Node.js，也可使用 Google Antigravity 客户端内置的 `agy-node` / `agy-node.exe`（`mcp_config.json` 保留 `"command": "node"` 以支持自动回退）。
- **宿主软件**：Google Antigravity 或任意支持 **SEP-1865 MCP Apps** 的客户端（无 UI 的 `agy` CLI / SSH 终端会自动降级为 Unicode/ASCII 图表）。

> **开箱即用特性**：仓库已随附全部预构建单文件产物（`dist/` 与 `dist/ui/`），普通用户**不需要**运行 `npm install` 或构建脚本即可直接安装使用。

---

## 第一步：获取代码并全局安装

### Linux（bash / zsh）

```bash
git clone https://github.com/springtian1982/antigravity-pele.git
cd antigravity-pele
node scripts/install.mjs
```

如果系统未安装全局 `node`，可以直接用 Antigravity 内置的 `agy-node` 运行安装脚本：

```bash
agy-node scripts/install.mjs
```

安装完成后，`scripts/install.mjs` 会写入以下位置（并清理已退役的旧版 `sidecars/` 目录）：
- **插件目录**：`~/.gemini/config/plugins/pele-diagrams`
- **CLI 可执行软链接**：
  - `~/.local/bin/pele-diagrams` -> `~/.gemini/config/plugins/pele-diagrams/bin/pele-diagrams`
  - `~/.local/bin/agy-pele` -> `~/.gemini/config/plugins/pele-diagrams/bin/agy-pele`（兼容别名）

> **从 `v0.1.0`（`antigravity-pele`）升级**：若检测到旧目录 `~/.gemini/config/plugins/antigravity-pele`，安装脚本会给出提示；确认 `pele-diagrams` 运行正常后可执行 `node scripts/install.mjs --cleanup-legacy` 避免重复加载插件。

确认 `~/.local/bin` 已在 `$PATH` 中（若不在，可加入 `~/.bashrc` 或 `~/.zshrc`）：

```bash
export PATH="$HOME/.local/bin:$PATH"
pele-diagrams --version
agy-pele --version
```

预期输出：`pele-diagrams 1.0.0`。

---

### Windows（PowerShell / CMD）

在 PowerShell 或命令提示符中执行：

```powershell
git clone https://github.com/springtian1982/antigravity-pele.git
cd antigravity-pele
node scripts/install.mjs
```

安装完成后，脚本会自动复制插件并生成 Windows 启动器：
- **插件目录**：`%USERPROFILE%\.gemini\config\plugins\pele-diagrams`
- **CLI 启动器**：`%USERPROFILE%\.local\bin\` 下的 `pele-diagrams.cmd` / `.ps1` 与 `agy-pele.cmd` / `.ps1`
- **自动补充路径**：若存在 `%APPDATA%\npm` 目录，脚本也会同步写入上述启动器，实现免配环境变量即刻运行。

验证安装：

```powershell
pele-diagrams --version
```

---

## 第二步：在 Antigravity 中确认插件已启用

1. 打开 Google Antigravity，进入 **Customizations -> Plugins** 页面。
2. 在插件列表中找到 **Pele Diagrams**，确认其处于 **Enabled（启用）** 状态。
3. 启用后即可使用以下组件（插件根目录**不含**默认活跃的 Shell `hooks.json`，不会触发 `Needs review` 弹窗）：
   - **MCP Server**：`pele`（前缀 `mcp_pele-diagrams_pele_`，提供 SEP-1865 `ui://` 资源与 10 个工具，含 5 个 `pele_app_*` 内部 RPC）
   - **Rule**：`rules/AGENTS.md`（按表面自动路由图表渲染）
   - **Skill**：`skills/pele-mermaid/SKILL.md`（33 种图表语法、MCP Apps 与双引擎视觉路由）
   - **Subagent**：`agents/pele-architect.md`（零 API Key 只读架构测绘代理）
   - **MCP App UI**：`ui://pele/card.html`、`ui://pele/studio.html`（`aux_pane` / `global`）、`ui://pele/file-viewer.html`（`.mmd` / `.mermaid`）

---

## 第三步：可选工作区自动化模板（`templates/`）

如需在业务仓库启用本地编辑后自动校验或 CI 门禁，请按需复制仓库 `templates/` 目录下的模板文件：
- `templates/workspace-hooks.json` → 目标项目的 `.agents/hooks.json`（调用 `pele-diagrams hook post-edit --soft`）
- `templates/github-actions-pele-check.yml` → `.github/workflows/pele-check.yml`（运行 `check . --strict-mermaid --format github-actions`）
- `templates/pre-commit-pele-check.sh` → `.git/hooks/pre-commit`（暂存区 Markdown/Mermaid 语法校验）

---

## 第四步：30 秒快速体验

### 在对话中测试

在 Antigravity 对话框中直接向助手发送提示语（亦可在插件卡片推荐提示词中一键点击）：

- *"Draw an architecture and swimlane diagram for this project using Pele"*
- *"Check all Markdown files in this workspace for Mermaid syntax and compatibility issues"*
- *"Open the diagrams from README.md in Pele Studio"*

### 在终端中测试

```bash
# 1. 生成亮暗自适应 SVG
echo "flowchart LR; Start --> Render --> Done" | pele-diagrams render - -o test-flow.svg

# 2. 直接在终端渲染 Unicode 字符画
echo "flowchart LR; Start --> Render --> Done" | pele-diagrams render - -f unicode --width 60

# 3. 严格校验当前目录的全部 Markdown 图表
pele-diagrams check . --strict-mermaid
```

---

## 升级与卸载

### 升级到最新版本

```bash
cd antigravity-pele
git pull
node scripts/install.mjs
```

> **升级提示**：`scripts/install.mjs` 采用原地原子替换更新（保持常驻 MCP 进程 cwd inode 有效），自动清理退役的 `sidecars/` 目录，并自动调用 `pele-diagrams upgrade-cards` 无损升级 `~/.gemini/antigravity/brain/` 下遗留的旧版 `pele-*.html` 卡片（如需跳过可传 `--no-upgrade-cards`）。MCP 路由检测到 `dist/mcp-worker.cjs` 变更后会自动热重载并广播 `tools/list_changed` / `resources/list_changed`。

### 彻底卸载

```bash
cd antigravity-pele
node scripts/install.mjs --uninstall
# 若同时要清理旧版 v0.1 antigravity-pele 插件目录：
node scripts/install.mjs --uninstall --cleanup-legacy
```

卸载脚本会移除 `~/.gemini/config/plugins/pele-diagrams` 以及 `~/.local/bin`（及 Windows `%APPDATA%\npm`）下的 `pele-diagrams` 与 `agy-pele` 启动器，不会影响工作区源码或 `.md` 文件。

---

## 常见安装问题排查

### 1. 提示 `neither node nor agy-node found`

`bin/pele-diagrams` 与 `bin/agy-pele`（以及对应的 `.cmd` / `.ps1`）会按以下顺序查找 Node 运行时：
1. `PATH` 中的 `node`
2. `PATH` 中的 `agy-node` / `agy-node.exe`
3. 常见 Antigravity 安装目录（如 Linux `~/.local/bin/agy-node`、`/usr/local/bin/agy-node`；Windows `%APPDATA%\Antigravity\bin\agy-node.exe`、`%LOCALAPPDATA%\Programs\Antigravity\bin\agy-node.exe`）

若你的 Antigravity 安装在自定义路径，请安装 `Node.js >= 20` 或将 `agy-node` 所在目录加入系统 `PATH`。

### 2. Linux 下通过软链接执行报错 `Cannot find module`

请升级至最新仓库版本并重新执行 `node scripts/install.mjs`。POSIX 启动脚本通过 `readlink` 循环解析软链接真实目标，确保从任意软链接位置都能定位插件内的 `dist/cli.cjs`。
