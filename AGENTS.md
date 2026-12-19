# AGENTS.md — `antigravity-pele` Contributor & Engineering Guide

> **Scope Warning (Contributor vs. End-User Plugin Rule)**: This root `AGENTS.md` and `.agents/rules/*.md` govern **developing and maintaining this repository**. End-user plugin instructions loaded when `antigravity-pele` / `pele-diagrams` is installed live separately in `rules/AGENTS.md`. Do NOT merge, copy, or confuse the two.

## 1. Repository Purpose & Current Baseline

- **Product**: Zero-dependency Mermaid 12.1 & 33-type diagram renderer powered by `obsidianmd/pele` (`v1.13.0`), `<1ms` synchronous SVG, zero Chromium, zero external CDN.
- **Current Version**: `v0.1.0` (`plugin.json`, `package.json`), upgrading toward `pele-diagrams v1.0.0` (SEP-1865 MCP Apps `ui://`, Marketplace compliance, AST ASCII renderer, optional isolated AI synergy).
- **Master Roadmap**: [`00_MASTER_IMPLEMENTATION_PLAN.md`](file:///home/springtian/code_projects/antigravity_pele/docs/roadmap/00_MASTER_IMPLEMENTATION_PLAN.md)
- **Design Blueprint & Proposals**: `docs/roadmap/architecture-v2-upgrade-design.md`, `docs/roadmap/ecosystem-analysis-and-proposals.md`
- **Decision & Pitfall Ledgers**: `docs/roadmap/EXECUTION_DECISION_LOG.md`, `docs/roadmap/RECURRING_ERROR_REFLECTIONS.md`

## 2. Current Directory Map (`v0.1.0` On-Disk)

- `src/core/` — Shared zero-dependency kernel (`renderer.ts`, `palette.ts`, `markdown.ts`, `checker.ts`, `platform.ts`, `studio-store.ts`, `card.ts`, `upgrader.ts`, `svg-export-client.ts`)
- `src/mcp/` — Hot-reloading stdio router (`index.ts`) and tool worker (`worker.ts`)
- `src/cli/` — CLI entrypoint (`index.ts`: `render`, `check`, `extract`, `preview`, `upgrade-cards`)
- `src/card/` — Inline card browser runtime (`runtime.ts`)
- `src/sidecar/` — Current Pele Studio HTTP server (`server.ts`) and UI client (`ui-client.ts`)
- `sidecars/pele_studio/` — Current v0.1 Sidecar manifest, HTML/CSS, and built `dist/` (target for `v1.0` replacement by MCP Apps `aux_pane`/`global`; local `--watch` moves to `src/preview/server.ts`)
- `bin/` — Cross-platform Node launcher shims (`agy-pele`, `agy-pele.cmd`, `agy-pele.ps1`)
- `dist/` — Prebuilt single-file bundles (`cli.cjs`, `mcp.cjs`, `mcp-worker.cjs`, `card-runtime.js`)
- `scripts/` — `build.mjs`, `build-tests.mjs`, `install.mjs`
- `tests/` — `node:test` suites (`core.test.ts`, `cli.test.ts`, `mcp-sidecar.test.ts`)
- `rules/AGENTS.md` & `skills/pele-mermaid/SKILL.md` — End-user plugin assets (keep clean of contributor governance)
- `docs/` — User guide, developer guide, and `docs/roadmap/`

## 3. Canonical Primitives Map (Reuse Before Writing New Code)

| Domain | Module | Canonical Exports |
| :--- | :--- | :--- |
| Render & validate | `src/core/renderer.ts` | `renderDiagram`, `validateDiagram`, `normalizeLineEndings`, `ANTIGRAVITY_NATIVE_TYPES`, `PELE_EXCLUSIVE_TYPES` |
| Theme CSS tokens | `src/core/palette.ts` | `normalizeThemeMode`, `getFixedSchemeForTheme`, `buildThemeCss`, `buildInteractiveThemeCss`, `injectStandaloneSvgTheme` |
| Markdown & atomic I/O | `src/core/markdown.ts` | `extractMermaidBlocks`, `hashCode`, `HashConflictError`, `writeFileAtomic`, `replaceMermaidBlockInFile` |
| Path & URI safety | `src/core/platform.ts` | `windowsOrPosixPathToFileUri`, `toFileUri`, `fromFileUri`, `isValidConversationId`, `resolveAppDataDir`, `resolveBrainDir`, `resolveSidecarDataDir`, `isPathInsideAllowedRoots`, `slugify` |
| Batch doc check | `src/core/checker.ts` | `checkDiagramPaths` |
| Studio store | `src/core/studio-store.ts` | `getConversationStorePath`, `getGlobalFocusPath`, `readStudioStore`, `upsertStudioItem` |
| Cards & SVG export | `src/core/card.ts`, `src/core/svg-export-client.ts`, `src/core/upgrader.ts` | `buildCardHtml`, `normalizeCardHeight`, `serializeResolvedSvg`, `downloadSvgFromElement`, `downloadPngFromElement`, `upgradeCardArtifacts` |
| MCP dispatch | `src/mcp/worker.ts` | `TOOLS`, `extractConversationId`, `textResult`, `handleToolCall` |
| Local preview | `src/sidecar/server.ts` | `startStandalonePreviewServer` |

## 4. Essential Commands

- `npm run typecheck` — `tsc --noEmit`
- `npm run build` — `node scripts/build.mjs` (always rebuild committed `dist/` after `src/` edits)
- `npm test` — builds `dist/`, compiles tests to `.test-dist/`, runs `node --test .test-dist/*.test.cjs`
- `node dist/cli.cjs check . --strict-mermaid` — verifies all repo Markdown/Mermaid fences (0 errors, 0 warnings)
- `agy plugin validate .` / `agy plugin validate --strict --json .` — validates Antigravity plugin manifest & layout
- `npm run install:global` — runs `node scripts/install.mjs` to sync local plugin and CLI install

## 5. Always-On Contributor Rules (`.agents/rules/`)

- `.agents/rules/01-core-and-theme-invariants.md` — Offline core, `pele` ES6 `Map`/`Set` AST, `--pele-*` scoped CSS, 4-gate writeback, SPDX headers, doc fence rules.
- `.agents/rules/02-mcp-apps-and-ui-guardrails.md` — SEP-1865 `ui://` separation, `<10ms` `size-changed`, `800 KiB` chunking, 4-RPC queue, `300ms` draft save, zero `100vh`/`<12px`/CDN, Stitch + D6 gate.
- `.agents/rules/03-atomic-flow-and-governance.md` — Two-hat orthogonality, disjoint file locks, D1–D6 gates, ledger updates, atomic commit & backfill order.

Keep this file and every `.agents/rules/*.md` strictly `< 9,000` bytes UTF-8. Reference paths with backticks or `[name](file:///...)` — never use inline `@[label](path)` expansion.
