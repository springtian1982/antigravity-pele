---
name: pele-mermaid
description: Render all 33 Mermaid 12.1 and Pele extended diagram types via SEP-1865 MCP Apps (pele_render_card, pele_open_studio, pele_file_viewer), cross-platform pele-diagrams / agy-pele CLI (SVG, HTML, ASCII, Unicode, Kitty, iTerm2), dual-engine Pele vs gemini-nano-banana-3 SVG layering routing, and optional isolated Gemini API AI workflows.
---

# Pele Diagrams — Mermaid & Visual Routing Skill

Use `pele-diagrams` (backward-compatible alias `agy-pele`) whenever creating, verifying, extracting, or previewing diagrams across Antigravity Desktop (Windows & Linux), `agy` CLI, and MCP Apps-capable hosts.

Core rendering is **100% offline**, `<1ms` synchronous SVG via `obsidianmd/pele`, **zero Chromium**, **zero external CDN**, and **zero API keys**.

## 1. SEP-1865 MCP Apps & 4 Target Surfaces

Never emit legacy `<agent-embed>` tags, temporary `brain/pele-*.html` files, or `sidecar://` URLs. Route every diagram through its canonical surface:

| Surface | Tool / Mechanism | Resource URI & Behavior |
| :--- | :--- | :--- |
| **1. Chat inline card** | `pele_render_card` | `ui://pele/card.html` (`text/html;profile=mcp-app`). Inline-only with `scrollable: false` (unclipped up to `10,000px`). Default `theme: "host"`. Supports interactive pan/zoom, theme switching, and node selection. |
| **2. Interactive Studio** | `pele_open_studio` (alias `pele_open_in_studio`) | `ui://pele/studio.html`. Mounted as `aux_pane` (`hideFloatingComposer: true`) and `global` sidebar view. Multi-diagram editing, conflict diffing, and `1x`/`2x`/`3x` PNG/SVG export. All args are optional. |
| **3. Standalone file editor** | `pele_file_viewer` | `ui://pele/file-viewer.html`. Opens `.mmd` and `.mermaid` files directly via `resources/read` and saves via `com.google.antigravity/resources/write` when advertised. |
| **4. Non-UI terminal (`agy` CLI / SSH)** | `pele_render_card` without `io.modelcontextprotocol/ui` | Automatically degrades to a concise summary + Unicode/ASCII diagram in `content` instead of HTML or embed tags. |

Additional MCP helpers:
- **Session `.md` artifacts**: Call `pele_render_artifact_svg` and embed the returned `![title](/abs/path/diagram.svg)` image reference.
- **Repository `.md` docs**: Keep standard Mermaid 12.1 inside ```` ```mermaid ```` fences and validate via `pele_check_markdown` (`strictMermaid: true`).
- **App-internal RPCs**: NEVER call `pele_app_*` tools (`pele_app_get_state`, `pele_app_get_item`, `pele_app_save_block`, `pele_app_save_draft`, `pele_app_set_pref`) directly from the model.

## 2. Dual-Engine Visual Routing Matrix (Pele vs. Nano Banana 3)

Choose the right visual engine based on whether the artifact requires deterministic engineering topology or artistic illustration:

| Need | Engine | Contract, Parameters & Cost Boundary |
| :--- | :--- | :--- |
| Engineering logic & topology diagrams (flowcharts, sequences, states, ER, class, C4, gantt, mindmap, timeline, swimlane, agentflow, railroad EBNF, venn, cynefin, ishikawa, wardley, eventmodeling, etc. — **33 types**) | **`pele-diagrams` (Default)** | `<1ms` synchronous, 100% deterministic (zero hallucinated edges), offline, zero API key, Git-diffable text source. |
| Freeform conceptual covers, editorial illustrations, visual metaphors, or artistic editable layered posters | **`gemini-nano-banana-3` (Optional, paid-tier BYOK)** | Route explicitly to **`v1beta`** (`POST /v1beta/interactions`), header `Api-Revision: 2026-05-20`, `generation_config: { image_config: { task: "svg_layering" }, thinking_level: "medium" \| "high" }` (NEVER `"low"`, which returns `400`), **`timeout >= 300_000` ms**, **omit `max_output_tokens`**, single-turn only (no `previous_interaction_id`, no tools). Extract editable `image/svg+xml` and flattened PNG preview from `interaction.steps`. |

Example `gemini-nano-banana-3` layered SVG REST payload (`v1beta`, paid tier only):

```json
{
  "model": "gemini-nano-banana-3",
  "input": "Minimalist architectural cover poster with layered geometric blocks.",
  "response_modalities": ["text", "image"],
  "generation_config": {
    "image_config": { "task": "svg_layering" },
    "thinking_level": "medium"
  },
  "response_format": {
    "type": "image",
    "aspect_ratio": "16:9",
    "image_size": "2K"
  }
}
```

> Do NOT pass `max_output_tokens`, `previous_interaction_id`, or `tools` on `svg_layering` calls. Always set HTTP client timeout to at least `300_000` ms.

## 3. Verified Syntax Quick Reference (33 Diagram Types)

- **23 standard Mermaid 12.1 types** (use ```` ```mermaid ```` in repo docs): `flowchart`, `sequenceDiagram`, `stateDiagram-v2`, `classDiagram`, `erDiagram`, `xychart-beta`, `gantt`, `mindmap`, `timeline`, `pie`, `gitGraph`, `journey`, `quadrantChart`, `requirementDiagram`, `c4`, `sankey-beta`, `block-beta`, `packet-beta`, `kanban`, `architecture-beta`, `radar-beta`, `treemap-beta`, `info`.
- **10 Pele-exclusive extended types** (use ```` ```mmd ```` in repo docs): `swimlane-beta`, `agentflow-beta`, `railroad-ebnf-beta`, `venn-beta`, `cynefin-beta`, `ishikawa`, `wardley-beta`, `treeView-beta`, `usecase-beta`, `eventmodeling`.
- **Parser safety reminders**: Never place bare `;` inside `sequenceDiagram` message text (write `profile=mcp-app`, not `text/html;profile=mcp-app`). Quote flowchart node labels that contain parentheses, brackets, slashes, or `<br/>`.

### Swimlane (`swimlane-beta`)
```mmd
swimlane-beta LR
  subgraph User
    A[Request] --> B[Review]
  end
  subgraph Agent
    A --> C[Pele Render]
    C --> B
  end
```

### AgentFlow (`agentflow-beta`)
```mmd
agentflow-beta
  prompt[User Prompt] --> planner[Planner]
  planner --> tool[Pele MCP]
```

### Railroad Grammar (`railroad-ebnf-beta`)
```mmd
railroad-ebnf-beta
  cmd = "pele-diagrams" , ( "render" | "check" | "extract" | "preview" ) ;
```

### Venn Diagram (`venn-beta`)
```mmd
venn-beta
  set A["Mermaid 12.1"]
  set B["Pele Extensions"]
  union A,B["Shared Engine"]
```

### Cynefin & Ishikawa
```mmd
cynefin-beta
  clear "Known Knowns"
  complicated "Analyze & Plan"
  complex "Probe & Sense"
  chaotic "Act Fast"
```

```mmd
ishikawa
  effect Slow Diagrams
    cause DOM Layout
      detail Heavy Browser Runtime
```

## 4. `pele-diagrams` / `agy-pele` CLI Commands

Core offline commands (zero API key, zero network):

- **Render single file or stdin** (`svg | html | ascii | unicode | kitty | iterm2`):
  - `pele-diagrams render diagram.mmd -o diagram.svg`
  - `cat diagram.mmd | pele-diagrams render -f html -o card.html --theme flexoki [--height auto|compact|<px>] [--max-height <px>]`
  - `pele-diagrams render diagram.mmd -f unicode --width 80`
  - `pele-diagrams render diagram.mmd -f ascii --width 100`
  - `pele-diagrams render diagram.mmd -f kitty` (or `-f iterm2`; falls back cleanly to Unicode when rasterizer is unavailable)
  - **5 theme families**: `flexoki` (`flexoki-light`, `flexoki-dark`), `gov` (`gov-light`, `gov-dark`), `github` (`github-light`, `github-dark`), `print-mono`, `host`.
- **Validate Markdown / Mermaid files**:
  - `pele-diagrams check README.md docs/ [--strict-mermaid] [--json] [--format text|json|github-actions]`
- **Batch extract all diagrams from a Markdown file**:
  - `pele-diagrams extract docs/design.md -o ./assets/diagrams -f svg [--theme <mode>] [--height auto|compact|<px>] [--max-height <px>]`
- **Local browser live preview** (standalone local server, not `sidecar://`):
  - `pele-diagrams preview README.md --watch [--port <num>] [--no-open] [--no-watch]`
- **Optional workspace edit hook** (no active root `hooks.json` shipped by default):
  - `pele-diagrams hook post-edit <file> [--strict-mermaid] [--json] [--soft]`
- **Upgrade legacy v0.1 card artifacts (read-only migration helper)**:
  - `pele-diagrams upgrade-cards [paths...] [--dry-run] [--json]`
- **Start MCP stdio server**:
  - `pele-diagrams mcp`

Optional isolated BYOK AI commands (lazy-loaded from `dist/ai-cli.cjs`, require `GEMINI_API_KEY`, use Node 20+ native `fetch` with `Api-Revision: 2026-05-20`):

- **Architecture drift audit** (`POST /v1beta/decisions`, `gemini-decision-2`, full `[0, 1]` `noul` range, clustering `score.confidence` distinct from `max(probabilities)`):
  - `pele-diagrams ai audit-drift [--since <git-ref>] [--docs <paths...>] [--config .pele-drift.json] [--model gemini-decision-2] [--format text|json|github-actions] [--dry-run]`
- **Whiteboard/diagram image to validated Mermaid** (`POST /v1/interactions`, `gemini-4-hydrogen` / `gemini-4-neon` / `gemini-4-carbon`, `thinking_level`, stateful `previous_interaction_id` repair loop capped at `<= 2` turns):
  - `pele-diagrams ai from-image <imagePath> [-o <out.mmd|out.svg|out.html>] [-f mmd|svg|html] [--type <hint>] [--model gemini-4-hydrogen|gemini-4-neon|gemini-4-carbon] [--thinking-level low|medium|high|xhigh] [--theme <mode>] [--max-repairs 2] [--json]`

## 5. Gemini API Managed Agents (`antigravity-preview-09-2026`) Mount Guide

To run automated diagram mapping and strict Mermaid CI inside a Google-hosted remote Linux sandbox (`v1beta`, `environment: "remote"`), mount your repository containing `AGENTS.md`, `.agents/skills/pele-mermaid` (or `skills/pele-mermaid/SKILL.md`), and prebuilt `dist/cli.cjs`:

```ts
// Requires @google/genai >= 3.8.0 (or equivalent v1beta REST POST /v1beta/interactions)
import { GoogleGenAI } from '@google/genai';

const client = new GoogleGenAI({ apiVersion: 'v1beta' });

const agent = await client.agents.create({
  id: 'pele-docs-auditor',
  base_agent: 'antigravity-preview-09-2026', // defaults to gemini-4-hydrogen
  system_instruction:
    'Follow AGENTS.md and skills/pele-mermaid/SKILL.md. Validate every Markdown diagram with node dist/cli.cjs check . --strict-mermaid --format github-actions.',
  base_environment: {
    type: 'remote',
    sources: [
      {
        type: 'repository',
        source: 'https://github.com/your-org/your-repo',
        target: '/workspace/repo',
      },
    ],
  },
});

const run = await client.interactions.create({
  agent: agent.id,
  environment: 'remote',
  input:
    'Audit docs/ in /workspace/repo using node dist/cli.cjs check docs --strict-mermaid --format github-actions and map any undocumented subsystems with file:///...#Lxx anchors.',
});
console.log(run.output_text);
```

Because `dist/cli.cjs` is single-file, zero-dependency, and requires no Chromium or build step, remote sandbox execution stays fast and deterministic.
