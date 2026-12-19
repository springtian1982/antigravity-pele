# AGENTS.md — `pele-diagrams` (`antigravity-pele`) Contributor & Engineering Guide

> **Scope Warning (Contributor vs. End-User Plugin Rule)**: This root `AGENTS.md` and `.agents/rules/*.md` govern **developing and maintaining this repository**. End-user plugin instructions loaded when `pele-diagrams` (`antigravity-pele`) is installed live separately in `rules/AGENTS.md`. Do NOT merge, copy, or confuse the two.

## 1. Repository Purpose & Current Baseline

- **Product**: Zero-dependency Mermaid 12.1 & 33-type diagram renderer powered by `obsidianmd/pele` (`v1.13.0`), `<1ms` synchronous SVG, zero Chromium, zero external CDN.
- **Current Version**: **`pele-diagrams` / `Pele Diagrams` `v1.0.0`** (`.antigravity-plugin/plugin.json` + byte-identical `plugin.json`; `package.json`). Retains `agy-pele` CLI shim & `pele_open_in_studio` runtime alias. Legacy v0.1 Sidecar is physically retired (`ADR-006`).
- **Master Roadmap**: [`00_MASTER_IMPLEMENTATION_PLAN.md`](file:///home/springtian/code_projects/antigravity_pele/docs/roadmap/00_MASTER_IMPLEMENTATION_PLAN.md)
- **Design Blueprint & Proposals**: `docs/roadmap/architecture-v2-upgrade-design.md`, `docs/roadmap/ecosystem-analysis-and-proposals.md`
- **Decision & Pitfall Ledgers**: `docs/roadmap/EXECUTION_DECISION_LOG.md` (`ADR-001`–`ADR-011`), `docs/roadmap/RECURRING_ERROR_REFLECTIONS.md` (`P-001`–`P-013`)

## 2. Current Directory Map (`v1.0.0` On-Disk)

- `.antigravity-plugin/plugin.json` & `plugin.json` — Byte-identical Marketplace manifests (`v1.0.0`)
- `src/core/` — Shared zero-dependency kernel (`renderer.ts`, `palette.ts`, `markdown.ts`, `checker.ts`, `platform.ts`, `studio-store.ts`, `card.ts`, `upgrader.ts`, `svg-export-client.ts`, `node-map.ts`, `ascii-renderer.ts`)
- `src/mcp/` — Hot-reloading stdio router (`index.ts`), tool/resource worker (`worker.ts`), and zero-runtime-import contracts (`schemas.ts`)
- `src/apps/` — SEP-1865 MCP Apps frontends (`bridge.ts`, `node-inspector.ts`, `card-app.ts`, `studio-app.ts`, `file-viewer-app.ts`, `styles/*.css`, `templates/*.html`)
- `src/preview/` — Shared Studio/RPC operations (`studio-ops.ts`) and local `--watch` preview server (`server.ts`; replaces retired v0.1 Sidecar per `ADR-006`)
- `src/ai/` — Optional isolated Gemini API synergy (`client.ts`, `drift-audit.ts`, `from-image.ts`, `index.ts` → lazy-loaded `dist/ai-cli.cjs`)
- `src/cli/index.ts` — CLI entrypoint (`render`, `check`, `hook post-edit`, `mcp`, `extract`, `upgrade-cards`, `preview`, `ai`)
- `src/card/runtime.ts` — Inline card browser runtime
- `bin/` — Cross-platform Node launcher shims (`pele-diagrams`, `agy-pele`, plus `.cmd`/`.ps1`)
- `dist/` — Prebuilt bundles (`cli.cjs`, `mcp.cjs`, `mcp-worker.cjs`, `card-runtime.js`, `ai-cli.cjs`, `ui/card.html`, `ui/studio.html`, `ui/file-viewer.html`)
- `scripts/` — `build.mjs`, `build-tests.mjs`, `install.mjs`, `validate-staging.mjs`, `visual-verify.mjs`
- `tests/` — `node:test` suites (`core`, `cli`, `mcp-sidecar`, `wave1-foundation`, `mcp-apps`, `apps-bridge`, `node-map`, `ascii-renderer`, `ai-synergy` `.test.ts`) + `visual/mcp-app-harness.html`
- `agents/pele-architect.md`, `rules/AGENTS.md`, `skills/pele-mermaid/SKILL.md`, `templates/` — End-user plugin assets & optional CI/hook templates (keep clean of contributor governance)
- `docs/` — User guide, developer guide, and `docs/roadmap/`

## 3. Canonical Primitives Map (Reuse Before Writing New Code)

| Domain | Module | Canonical Exports |
| :--- | :--- | :--- |
| Render & validate | `src/core/renderer.ts` | `renderDiagram`, `validateDiagram`, `normalizeLineEndings`, `ANTIGRAVITY_NATIVE_TYPES`, `PELE_EXCLUSIVE_TYPES` |
| Theme CSS tokens | `src/core/palette.ts` | `normalizeThemeMode`, `getFixedSchemeForTheme`, `buildThemeCss`, `buildInteractiveThemeCss`, `injectStandaloneSvgTheme` (5 families: `flexoki`, `gov`, `github`, `print-mono`, `host`) |
| Markdown & atomic I/O | `src/core/markdown.ts` | `extractMermaidBlocks`, `hashCode`, `HashConflictError`, `writeFileAtomic`, `replaceMermaidBlockInFile` |
| Path, URI & storage | `src/core/platform.ts` | `windowsOrPosixPathToFileUri`, `toFileUri`, `fromFileUri`, `isValidConversationId`, `resolveAppDataDir`, `resolveBrainDir`, `resolvePluginDataDir`, `getPreferencesPath`, `getStudioIndexPath`, `getDraftsDir`, `getBlobsDir`, `isPathInsideAllowedRoots`, `slugify` (read-only legacy: `resolveSidecarDataDir`, `resolveLegacySidecarFocusPath`) |
| Batch doc check | `src/core/checker.ts` | `checkDiagramPaths` |
| Studio store & blobs | `src/core/studio-store.ts` | `getConversationStorePath`, `getGlobalFocusPath`, `readStudioStore`, `upsertStudioItem`, `migrateLegacySidecarFocusIfNeeded`, `readPreferences`, `writePreferences`, `saveDraft`, `readDraft`, `writeBlob`, `readBlob`, `pruneBlobs` |
| Cards & SVG export | `src/core/card.ts`, `src/core/svg-export-client.ts`, `src/core/upgrader.ts` | `buildCardHtml`, `normalizeCardHeight`, `serializeResolvedSvg`, `downloadSvgFromElement`, `downloadPngFromElement`, `upgradeCardArtifacts` |
| Node map & ASCII | `src/core/node-map.ts`, `src/core/ascii-renderer.ts` | `extractDiagramEntityMap`, `escapeSvgSelectorValue`, `renderAsciiDiagram`, `renderTerminalGraphic`, `displayWidth`, `truncateToWidth`, `padToWidth` |
| MCP schemas & dispatch | `src/mcp/schemas.ts`, `src/mcp/worker.ts` | `RESOURCES`, `TOOLS`, `UI_RESOURCE_URIS`, `LEGACY_TOOL_ALIASES`, `MAX_INLINE_RESULT_BYTES`, `extractConversationId`, `textResult`, `handleToolCall` |
| Studio ops & preview | `src/preview/studio-ops.ts`, `src/preview/server.ts` | `buildWorkspaceStateSnapshot`, `getItemPayload`, `saveDiagramWithFourGates`, `saveDraftRecord`, `persistOversizedBlob`, `startStandalonePreviewServer` |
| MCP Apps client | `src/apps/bridge.ts`, `src/apps/node-inspector.ts` | `PELE_INTERNAL_RPC`, `RPC_MAX_CONCURRENCY`, `DRAFT_DEBOUNCE_MS`, `DRAG_DEADZONE_PX`, `mountNodeInspector`, `toFileUriLike` |
| Isolated AI CLI | `src/ai/index.ts` | `runAiCommand`, `geminiPostJson`, `auditDiagramsDrift`, `generateDiagramFromImage` (lazy-loaded via `dist/ai-cli.cjs` only) |

## 4. Essential Commands

- `npm run typecheck` — `tsc --noEmit`
- `npm run build` — `node scripts/build.mjs` (always rebuild committed `dist/` after `src/` edits)
- `npm test` — builds `dist/`, compiles tests to `.test-dist/`, runs `node --test .test-dist/*.test.cjs`
- `node scripts/validate-staging.mjs` (`npm run validate:staging`) — stages single-manifest plugin dir & validates with 0 warnings (`agents: 1, sidecars: 0, hooks: 0`)
- `node dist/cli.cjs check . --strict-mermaid` — verifies all repo Markdown/Mermaid fences (0 errors, 0 warnings)
- `node scripts/visual-verify.mjs` — runs D6 headless Chromium visual & computed-style gate against `dist/ui/*.html`
- `npm run install:global` — runs `node scripts/install.mjs` to sync local plugin and CLI install

## 5. Always-On Contributor Rules (`.agents/rules/`)

- `.agents/rules/01-core-and-theme-invariants.md` — Offline core, `pele` ES6 `Map`/`Set` AST, 5-family `--pele-*` CSS, 4-gate writeback, dual-manifest staging, SPDX headers, doc fence rules.
- `.agents/rules/02-mcp-apps-and-ui-guardrails.md` — SEP-1865 `ui://` separation (`card.html <= 350 KiB` raw / `<= 100 KiB` gzipped), `<10ms` `size-changed`, `800 KiB` chunking, 4-RPC queue, `300ms` draft save, zero `100vh`/`<12px`/CDN, Stitch + D6 gate.
- `.agents/rules/03-atomic-flow-and-governance.md` — Two-hat orthogonality, disjoint file locks, D1–D6 gates, ledger updates, atomic commit & backfill order.

Keep this file and every `.agents/rules/*.md` strictly `< 9,000` bytes UTF-8. Reference paths with backticks or `[name](file:///...)` — never use inline `@[label](path)` expansion.
