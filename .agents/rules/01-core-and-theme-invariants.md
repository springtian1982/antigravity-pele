---
trigger: always_on
description: Offline deterministic core, Pele AST Map/Set rules, scoped CSS themes, 4-gate writeback safety, SPDX bundle headers, and Markdown/Mermaid fence invariants.
---

# 01 — Core, AST, Theme & Security Invariants

## 1. Offline Deterministic Core
- Core rendering, validation, CLI defaults, and MCP App UI bundles MUST remain **100% offline**, `<1ms` synchronous SVG via `obsidianmd/pele`, **zero Chromium**, **zero external CDN**, and **zero API keys**.
- NEVER bundle `@google/genai` or remote network dependencies into `dist/cli.cjs`, `dist/mcp.cjs`, `dist/mcp-worker.cjs`, `dist/card-runtime.js`, or `dist/ui/*.html`.
- Optional AI features (`src/ai/` → lazy-loaded `dist/ai-cli.cjs`) use Node 20+ native `fetch` with `Api-Revision: 2026-05-20` and load strictly on explicit `ai` subcommands.

## 2. `obsidianmd/pele` AST Collection Rules (Pitfall P-001)
- `pele.parse(source)` returns **ES6 `Map` and `Set` instances** alongside plain arrays — calling `Object.entries()` on a `Map` or `Set` silently yields `[]`.
- Empirically verified collections across diagram types:
  - `flowchart`: `nodes` (`Map`), `classes` (`Map`), `tooltips` (`Map`), `subgraphLookup` (`Map`), `members` (`Set`), `edgeById` (`Map`), `pairCount` (`Map`); `edges` & `subgraphs` (`Array`).
  - `sequence`: `actors`, `createdActors`, `destroyedActors`, `active` (`Map`).
  - `state`: `states`, `classes`, `links` (`Map`).
  - `gantt`: `links`, `byId` (`Map`); `includeSet`, `excludeSet` (`Set`); `sections`, `tasks` (`Array`).
  - `class`: `classes`, `notes`, `namespaces`, `styleClasses`, `withCssClass` (`Map`).
  - `er`: `entities`, `classes`, `subgraphLookup` (`Map`); `claimed` (`Set`).
- MUST guard collection iteration with `instanceof Map` / `instanceof Set` (use `.entries()`, `.values()`, or `Array.from()`). Never assume plain JS objects for AST dictionaries — applies across `src/core/node-map.ts` and `src/core/ascii-renderer.ts` (`P-001`, `P-013`).
- `obsidianmd/pele@1.13.0` enforces a `50,000`-character source ceiling per diagram (`P-011`).

## 3. Scoped Theme Tokens (`--pele-*`)
- Encapsulate ALL theme CSS custom properties strictly inside container selectors (e.g., `#pele-card`, `.pele-studio`, exported `<svg>`). NEVER write `--pele-*` variables or overrides onto host `:root`.
- `src/core/palette.ts` supports 5 theme families: `flexoki` (`flexoki-light`/`flexoki-dark`), `gov` (`gov-light`/`gov-dark`), `github` (`github-light`/`github-dark`), `print-mono`, and `host`.
- Re-use `normalizeThemeMode`, `buildThemeCss`, `buildInteractiveThemeCss`, and `injectStandaloneSvgTheme` instead of duplicating hex maps inline.
- Standalone `.svg` exports must remain adaptive via `prefers-color-scheme` when rendered in auto mode (`flexoki`, `gov`, `github`).

## 4. Four-Gate Writeback Safety
Every local disk write to Markdown or `.mmd`/`.mermaid` files MUST pass all four gates via `src/core/platform.ts` and `src/core/markdown.ts`:
1. **Root containment**: Check `isPathInsideAllowedRoots()` (`fs.realpathSync` / `realpathOrNearestParent`). Reject escapes with `403`.
2. **Pre-write syntax validation**: Run `renderDiagram()` / `validateDiagram()` before touching disk; reject invalid diagrams with `400`.
3. **Optimistic concurrency lock**: Verify 16-char SHA-256 `hashCode(code)` and throw `HashConflictError` (`409 HASH_CONFLICT`) with disk hash/code on mismatch.
4. **EOL-preserving atomic replace**: Preserve original `\r\n`/`\n` EOL and fence indentation via `replaceMermaidBlockInFile()` and `writeFileAtomic()` (same-directory temp + `renameSync`).
- For opaque `antigravity-file://` URIs in `pele_file_viewer`, save strictly via host `com.google.antigravity/resources/write` when advertised.

## 5. Distribution, Launcher & Licensing Invariants
- Keep `"command": "node"` in `mcp_config.json` so Antigravity falls back to bundled `agy-node` when system Node.js is absent (Pitfall P-006).
- Every built bundle in `dist/` MUST preserve `SPDX-License-Identifier: MIT` and `springtian@gmail.com`; bundles embedding `pele` MUST also preserve `springtian <springtian@gmail.com>`, `kepano`, and `Lucide Icons` notices (enforced by `tests/core.test.ts`, Pitfall P-004).
- `.antigravity-plugin/plugin.json` and root `plugin.json` MUST remain byte-identical; validate via `node scripts/validate-staging.mjs` (0 warnings, `agents: 1, sidecars: 0, hooks: 0`) so dual-manifest shadowing is avoided (`P-008`).
- In `scripts/build.mjs`, pass function replacers to `String.prototype.replace()` when embedding minified JS so `$'`/`$&`/`$$` sequences are never expanded (`P-010`).
- `dist/cli.cjs` MUST begin with `#!/usr/bin/env node\n` on line 1.
- Do NOT ship an active Shell `hooks.json` in the plugin root (triggers Antigravity `v2.42.0` `Needs review` dialog). Ship optional templates under `templates/` instead.
- Retain `agy-pele` CLI shim and `pele_open_in_studio` tool alias for backward compatibility.

## 6. Repository Documentation & Mermaid Fence Rules
- Use ```` ```mermaid ```` ONLY for standard Mermaid 12.1 syntax; use ```` ```mmd ```` for the 10 Pele-exclusive `-beta` / extended diagram types (`swimlane-beta`, `agentflow-beta`, `railroad-ebnf-beta`, `venn-beta`, `cynefin-beta`, `ishikawa`, `wardley-beta`, `treeView-beta`, `usecase-beta`, `eventmodeling`).
- **Pitfall P-002**: NEVER place `;` inside `sequenceDiagram` message text (e.g., write `profile=mcp-app`, not `text/html;profile=mcp-app`) — Mermaid treats `;` as a statement terminator.
- Quote flowchart node labels containing parentheses, slashes, brackets, or `<br/>`.
- All changes to `docs/` MUST pass `node dist/cli.cjs check docs --strict-mermaid` with 0 errors and 0 warnings.
