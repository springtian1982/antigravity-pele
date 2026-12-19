---
trigger: always_on
description: SEP-1865 MCP Apps ui:// surface contracts, runtime limits, visibility guards, cross-host fallbacks, UI/UX accessibility budgets, and Stitch visual verification rules.
---

# 02 — MCP Apps (`ui://`) & UI/UX Guardrails

## 1. SEP-1865 `ui://` Surface Separation
All MCP App HTML resources MUST declare MIME `text/html;profile=mcp-app`, bundle single-file via `esbuild`, and satisfy default CSP `default-src 'none'` (inline JS/CSS and `data:`/`blob:` only, zero external CDN URLs):

- **`pele_render_card` → `ui://pele/card.html`** (**`<= 350 KiB` raw / `<= 100 KiB` gzipped** per `ADR-009`, bundling `@modelcontextprotocol/ext-apps@2.2.0`):
  - **Inline-only**: MUST NOT attach `aux_pane` or `global` entrypoints in `_meta["com.google.antigravity/ui"]`.
  - **Zero engine coupling (`ADR-011`)**: Never import `obsidianmd/pele` or `src/core/node-map.ts` into `card-app.ts`; consume server-computed `structuredContent.entityMap`.
  - Set resource `_meta["com.google.antigravity/ui"].scrollable: false` to unlock the `10,000px` unclipped inline viewport.
- **`pele_open_studio` (alias `pele_open_in_studio`) → `ui://pele/studio.html`** (`< 1.8 MiB`, inline `pele` engine):
  - Entrypoints: `{ type: "aux_pane", title: "Pele Studio", hideFloatingComposer: true }` and `{ type: "global", title: "Pele Studio" }`.
  - Every tool parameter MUST be optional because manual launches from `+` / sidebar pass `{}`.
- **`pele_file_viewer` → `ui://pele/file-viewer.html`** (`< 1.8 MiB`):
  - Entrypoint: `{ type: "file", title: "Pele Diagram Editor", extensions: [".mmd", ".mermaid"] }`.
  - Receives opaque `antigravity-file://<uuid>/...`; fetch content via `resources/read` and enable Save only when `hostContext["com.google.antigravity/resources"]?.write` is truthy.

## 2. Host Runtime Hard Limits (`src/apps/bridge.ts`)
- **Beat the `100ms` height fallback**: Mount first-frame SVG from `structuredContent.width/height` and send `size-changed` in **`< 10ms`** to prevent Antigravity's `150px` collapse.
- **`1 MiB` trajectory cap**: Keep `CallToolResult` / `structuredContent` strictly **`<= 800 KiB`**. When oversized, store payload in `${PLUGIN_DATA}/blobs/<itemId>.json`, return `{ oversized: true, itemId }`, and fetch via `pele_app_get_item`.
- **RPC concurrency cap**: Enforce a FIFO queue with `maxConcurrency = 4` and in-flight deduplication for `app.callServerTool()`.
- **`src/apps/bridge.ts` SDK usage (`ADR-009`)**: Use `addEventListener(...)` on `@modelcontextprotocol/ext-apps@2.2.0` instead of deprecated `on*` property setters; keep `src/mcp/schemas.ts` zero-runtime-import.
- **No `ui/resource-teardown` & no `localStorage`**: Debounce editor changes at **`300ms`** to call `pele_app_save_draft` into `${PLUGIN_DATA}/drafts/`. NEVER rely on `localStorage`, `IndexedDB`, cookies, or unmount events to preserve unsaved work.

## 3. Visibility Leak Guard (`agy` CLI — Pitfall P-003)
- `agy` CLI ignores `_meta.ui.visibility: ["app"]` and exposes every MCP tool to the model.
- Prefix ALL app-internal RPC tools with `pele_app_` (`pele_app_get_state`, `pele_app_get_item`, `pele_app_save_block`, `pele_app_save_draft`, `pele_app_set_pref`).
- Start every `pele_app_*` tool `description` with: `[App-Internal RPC — do not call directly from model]`.
- Keep full server-side validation and four-gate writeback enforcement on every `pele_app_*` call; never trust visibility metadata for authorization.

## 4. Capability Gating & Cross-Host Graceful Degradation
- Detect `params.capabilities?.extensions?.["io.modelcontextprotocol/ui"]` during `initialize`. When absent (e.g., `agy` CLI / text terminals), return concise summary + Unicode/ASCII diagram in `content` instead of HTML/embed tags.
- In `global` view (no conversation context), inspect `app.getHostCapabilities()` and hide `message` / `updateModelContext` actions rather than rendering dead buttons.
- Wrap Antigravity extensions (`com.google.antigravity/toggle-aux-pane`, `com.google.antigravity/resources/write`) in capability checks and `try/catch` handling `-32601` (Method not found) with clean fallbacks (copy `path:line`, `app.openLink()`, or `pele_app_save_block`).
- Sync host theme tokens via `onhostcontextchanged` (`--color-background-*`, `--color-text-*`, `--color-border-*`, `--color-ring-*`, `--font-sans`) with Flexoki fallbacks.

## 5. UI/UX, Accessibility & Visual Verification (D6 Gate)
- **Zero `100vh`** anywhere in generated card or MCP App HTML/CSS (Pitfall P-004).
- **Zero `font-size: <12px`** (`0–11px` forbidden — asserted by `tests/core.test.ts`).
- Include `<meta name="color-scheme" content="light dark">`, proper `role="toolbar"` keyboard focus management, `role="status"` live announcements, and accessible button labels/states.
- Zero external CDN links, fonts, icons, or analytics scripts.
- **Stitch tooling (Pitfall P-005)**: On Linux behind a local HTTP proxy, Google Stitch CLI/API requires `NODE_USE_ENV_PROXY=1`; prefer `stitch_ops.py` which configures proxy and key bridging automatically.
- UI wave sign-off requires the **D6 Headless Chromium Visual & Computed-Style Gate** (`node scripts/visual-verify.mjs`) verifying light/dark rendering across themes, zero clipping/overflow, font sizes `>= 12px`, `card.html <= 350 KiB` raw / `<= 100 KiB` gzipped, and `<10ms` initial sizing logic.

## 6. Isolated Optional AI Guardrails (`src/ai/`)
- Keep `src/ai/` excluded from `dist/mcp-worker.cjs` and `dist/cli.cjs`.
- For `gemini-4-*` Interactions API calls, use `thinking_level` (`low`/`medium`/`high`/`xhigh`); NEVER pass deprecated `temperature`, `top_p`, `top_k`, or `thinking_budget`.
- For `gemini-decision-2` (`POST /v1beta/decisions`), accept the full `[0, 1]` `noul` range (never assume `[0.01, 0.99]`).
- For `gemini-nano-banana-3` (`image_config.task: "svg_layering"`), omit `max_output_tokens` and use `timeout >= 300_000` ms.
