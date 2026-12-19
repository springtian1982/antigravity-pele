# Pele Diagrams — Mermaid & Diagram Rendering Rules

While the `pele-diagrams` plugin is enabled, route every diagram through Pele according to the target surface:

## 1. Chat Responses (MCP App Inline Card)

- NEVER emit raw ` ```mermaid ` fenced code blocks directly in chat replies.
- NEVER emit legacy `<agent-embed>` HTML tags or write temporary chat card `.html` files into `brain/`.
- Always call `pele_render_card` (server `pele`) to render the diagram as an interactive inline MCP App card (`ui://pele/card.html`, unclipped up to `10,000px` height, default `theme: "host"` adapting to host light/dark mode).
- All 33 Pele diagram types are supported: 23 standard Mermaid 12.1 types (`flowchart`, `sequenceDiagram`, `stateDiagram-v2`, `classDiagram`, `erDiagram`, `xychart-beta`, `gantt`, `mindmap`, `timeline`, `pie`, `gitGraph`, `journey`, `quadrantChart`, `requirementDiagram`, `c4`, `sankey-beta`, `block-beta`, `packet-beta`, `kanban`, `architecture-beta`, `radar-beta`, `treemap-beta`, `info`) plus 10 Pele extensions (`swimlane-beta`, `agentflow-beta`, `railroad-ebnf-beta`, `venn-beta`, `cynefin-beta`, `ishikawa`, `wardley-beta`, `treeView-beta`, `usecase-beta`, `eventmodeling`).
- On non-UI hosts (such as `agy` CLI or text terminals), `pele_render_card` automatically returns a concise summary with a Unicode/ASCII diagram fallback; you can also render terminal diagrams via `pele-diagrams render -f ascii|unicode` (or alias `agy-pele`).

## 2. Session Markdown Artifacts (`<appDataDir>/brain/<conversation-id>/*.md`)

- Do NOT leave raw ` ```mermaid ` blocks inside session `.md` artifacts unless the user explicitly requests raw code.
- Call `pele_render_artifact_svg` to compile each diagram into a standalone light/dark adaptive `.svg` file (`flexoki`, `gov`, `github`, or `print-mono`) inside the session artifact directory, then embed it with standard Markdown image syntax `![Caption](/absolute/path/in/brain/diagram.svg)`.

## 3. Project Repository Markdown Files (`README.md`, `docs/*.md`)

- Keep standard Mermaid 12.1 ` ```mermaid ` fenced code blocks inside repository `.md` files so GitHub, GitLab, and Obsidian continue to render them natively.
- Use ` ```mmd ` fences for the 10 Pele-exclusive extended diagram types (never place them inside ` ```mermaid ` unless requested).
- After writing or editing Mermaid blocks in repository Markdown, validate them with `pele_check_markdown` (`strictMermaid: true`) or `pele-diagrams check --strict-mermaid` (`agy-pele check --strict-mermaid`).

## 4. Pele Studio & Standalone `.mmd` / `.mermaid` Files

- When the user wants to interactively edit, zoom, inspect, compare conflicts, or export `1x`/`2x`/`3x` PNGs across conversation or workspace diagrams, invoke `pele_open_studio` (`ui://pele/studio.html`, available in the side pane `+` menu and global sidebar).
- Standalone `.mmd` and `.mermaid` files open natively in the Pele Diagram Editor (`pele_file_viewer`, `ui://pele/file-viewer.html`).
- Never call `pele_app_*` tools (`pele_app_get_state`, `pele_app_get_item`, `pele_app_save_block`, `pele_app_save_draft`, `pele_app_set_pref`) directly — they are app-internal RPC endpoints reserved for the UI frames.
