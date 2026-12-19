# Pele Diagrams MCP Apps v1.0 — Design System & UI/UX Specification (`DESIGN.md`)

> **Stage**: Wave 2 Stage 2.0 (Stitch Canvas Design Reference)  
> **Scope**: Visual authority for `ui://pele/card.html`, `ui://pele/studio.html`, and `ui://pele/file-viewer.html`  
> **Firewall Notice**: Stitch-exported HTML/CSS under `docs/roadmap/ui-design/{card,studio,file-viewer}/index.html` contains external CDN links (`cdn.tailwindcss.com`, `fonts.googleapis.com`, `Material Symbols Outlined`). They are **visual reference artifacts ONLY**. Production bundles in `src/apps/` and `dist/ui/*.html` MUST be 100% hand-written, zero-CDN, single-file self-contained HTML/CSS/JS.

---

## 1. Canonical Stitch Canvas Links & Exported Assets

- **Project Title**: `Pele Diagrams MCP Apps v1.0` (`id: 1205415814815624912`)
- **Project URL**: [https://stitch.google.com/projects/1205415814815624912](https://stitch.google.com/projects/1205415814815624912) *(resolved via `stitch url project 1205415814815624912 --json`)*
- **Manifest**: [stitch_manifest.json](file:///home/springtian/code_projects/antigravity_pele/docs/roadmap/ui-design/stitch_manifest.json)

| Surface | `ui://` Resource | Stitch Design System | Screen Canvas URL | Local Exported Screenshot (`2560×2048`) | Local Prompt |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Inline Card** | `ui://pele/card.html` | `Paperline` (Flexoki Light) | [Screen 01 (`055ffa36`)](https://stitch.google.com/projects/1205415814815624912?node-id=055ffa362e9f4a09b722bd21cbcec21e) | [card/screenshot.png](file:///home/springtian/code_projects/antigravity_pele/docs/roadmap/ui-design/card/screenshot.png) | [01-card.txt](file:///home/springtian/code_projects/antigravity_pele/docs/roadmap/ui-design/prompts/01-card.txt) |
| **Pele Studio** | `ui://pele/studio.html` | `Paperline` (Flexoki Light) | [Screen 02 (`dff56d7b`)](https://stitch.google.com/projects/1205415814815624912?node-id=dff56d7b3a8c4d78808bc8b83c1905cc) | [studio/screenshot.png](file:///home/springtian/code_projects/antigravity_pele/docs/roadmap/ui-design/studio/screenshot.png) | [02-studio.txt](file:///home/springtian/code_projects/antigravity_pele/docs/roadmap/ui-design/prompts/02-studio.txt) |
| **File Viewer** | `ui://pele/file-viewer.html` | `Draftline` (GitHub Primer Light) | [Screen 03 (`dc64d2ba`)](https://stitch.google.com/projects/1205415814815624912?node-id=dc64d2ba19374c26bdce42c47e5ece4e) | [file-viewer/screenshot.png](file:///home/springtian/code_projects/antigravity_pele/docs/roadmap/ui-design/file-viewer/screenshot.png) | [03-file-viewer.txt](file:///home/springtian/code_projects/antigravity_pele/docs/roadmap/ui-design/prompts/03-file-viewer.txt) |

> **Tooling Note (Export Unwrap)**: Google Stitch v1 `downloadUrl` endpoints returned JSON envelopes (`{ imageMetadata, dataString }` for PNGs and `{ dataString }` for HTMLs). Raw payloads were decoded to verified binary PNGs (`\x89PNG\r\n\x1a\n`, `2560×2048`) and valid UTF-8 HTML before multimodal visual inspection.

---

## 2. Exact Layout Proportions & Spatial Grid

All top-level containers use fluid percentages and flex layout — **zero `100vh`** anywhere in inline or workbench CSS.

| Region / Metric | `card.html` (Inline Card) | `studio.html` (Studio Workbench) | `file-viewer.html` (`.mmd` / `.mermaid`) |
| :--- | :--- | :--- | :--- |
| **Reference Frame** | Fluid width (`max-inline-size` host), auto height up to `10,000px` (`scrollable: false`) | `100%` container height (`1440×900` global / `520×800` `aux_pane`) | `100%` container height (`1280×800` file tab, no sidebar) |
| **Top Header / Toolbar** | `min-block-size: 40px`, `sticky; top: 0`, `padding: 4px 8px`, `flex-wrap: wrap` *(see §7.1!)* | `min-block-size: 44px`, `padding: 6px 12px`, `flex-wrap: wrap` | `min-block-size: 44px`, `padding: 6px 12px`, `flex-wrap: wrap` |
| **Left Cluster** | Title + diagram type pill (`min-inline-size: 0` truncate, **never crushed**) | `☰` toggle + geometric logo + `Pele Studio` + type pill | Logo + filename (`auth-handshake.mmd`) + type pill + single permission pill (`可保存` or `只读`) |
| **Left Sidebar** | None | `248px` fixed (`17.2%` at `1440px`), collapsible (`sidebarCollapsed`), `overflow-y: auto`; narrow drawer uses `height: calc(100% - 44px)` | None (intentionally sidebar-free for max editing width) |
| **Split Workspace Ratio** | Diagram-only default; `split` mode `45%` code / `55%` SVG | **`46–48%` Editor / `52–54%` Preview** (refined from Stitch `44%/56%` to reduce code clipping; stack vertically `< 760px`) | **`45%` Editor / `55%` Preview** (stack vertically `< 760px`) |
| **Pane Header / Meta Bar** | None (top header serves whole card) | `32px` height (`filePath #N` + `● 未保存` amber indicator + `LF` badge) | `32px` height (`antigravity-file://...` + `LF · N 行` + single-source dirty dot) |
| **Editor Line-Number Gutter** | N/A | `40px` fixed right-aligned `tabular-nums` monospace muted (`12px`) | `40px` fixed right-aligned `tabular-nums` monospace muted (`12px`) |
| **Bottom Diagnostic Strip** | Inline / corner `role="status"` live message (`min-height: 24px`) | `min-height: 44–48px` clickable error bar (`Line X:Y [CODE] msg` + right-pinned `跳转 LX` chip) | `38px` live status strip (`Ready · Pele 1.13.0 · 语法有效 · 草稿已同步`) |
| **Floating Inspector Slot (`#pele-inspector-bar`)** | `38px` height, centered `bottom: 14px`, stage `padding-bottom: 64px` clearance | `38px` height, centered `bottom: 16px`, stage `padding-bottom: 72–80px` clearance (`hideFloatingComposer: true`) | Not mounted (file-viewer omits chat inspector) |
| **Conflict / Discard Overlay** | N/A | Native `<dialog>` modal (`showModal()`, centered, max-width `520px`) on `409 HASH_CONFLICT` or dirty template switch | Native `<dialog>` modal on dirty reload/discard |

---

## 3. Typography, Spacing, Border Radius & Elevation

### 3.1 Typography Scale (Zero External Font Dependencies, Strict `>= 12px` Floor)

Every visible text node — including SVG `<text>`, toolbar buttons, pills, zoom numbers, gutter digits, status chips, and captions — MUST stay **`>= 12px`**.

| Token / Role | Font Stack (Offline System Only) | Size | Weight | Line Height | Usage |
| :--- | :--- | :---: | :---: | :---: | :--- |
| `--pele-font-ui` | `var(--font-sans, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Noto Sans CJK SC", sans-serif)` | — | — | — | Chrome, buttons, headings, inspector |
| `--pele-font-mono` | `ui-monospace, SFMono-Regular, "JetBrains Mono", Menlo, Consolas, monospace` | — | — | — | Editor source, gutter, hashes, URIs, metrics |
| **Brand / File Title** | `--pele-font-ui` | `14px` | `600` | `20px` | `Pele Studio`, `auth-handshake.mmd` |
| **Card Title** | `--pele-font-ui` | `13px` | `600` | `18px` | `MCP Apps 请求与分块时序` |
| **Code Editor** | `--pele-font-mono` | `13px` | `400` | `20px` | `<textarea>` + error line overlay + gutter row height sync |
| **Toolbar Buttons / Controls** | `--pele-font-ui` | `12px` | `500` | `16px` | View switch, theme select, zoom, export, Save (`min-inline-size/block-size >= 26px`) |
| **Pills / Badges / Status / Gutter** | `--pele-font-ui` / `--pele-font-mono` | `12px` | `400–500` | `16px` | Diagram type, `可保存`/`只读`, `● 未保存`, `LF`, `409 HASH_CONFLICT`, `<1ms live` |
| **SVG Node Labels** | `--pele-font-ui` / `--pele-font-mono` | `12–13px` | `500–600` | `16–18px` | Floor `12px` enforced |

### 3.2 Spacing, Radius & Elevation

- **Spacing Scale**: `2px` (group micro-gap), `4px` (`--space-xs`, control padding), `8px` (`--space-sm`, toolbar gap / card header horizontal padding), `12px` (`--space-md`, sidebar/banner padding), `16px` (`--space-lg`, stage minimum padding), `24px` (`--space-xl`, wide canvas breathing room).
- **Border Radius** (governed by `--pele-radius` per theme family):
  - Container card frame (`card.html`): `10px`
  - Floating inspector pill (`#pele-inspector-bar`): `8px` (Card) / `9999px` (Studio pill)
  - Buttons / inputs / callout cards: `6px` (`flexoki`, `github`, `host`), `4px` (`gov`), `2px` (`print-mono`)
  - Badges / count chips: `9999px` (pill) for diagram type & counts; `4px` for compact status tags (`LF`, `409 HASH_CONFLICT`)
- **Elevation (Zero Drop-Shadow Bloat)**:
  - Base structural chrome relies strictly on tonal surface shifts + `1px solid var(--pele-border)` hairline dividers.
  - Subtle ambient shadow is reserved **exclusively** for transient/floating overlays (`#pele-inspector-bar`, `<dialog>` modal): `0 4px 12px color-mix(in srgb, var(--pele-fg) 8%, transparent)`.
  - Selected SVG node highlight (`[data-pele-selected="true"]`): `2px` crisp `--pele-accent` stroke/outline; hovered node (`[data-pele-hover="true"]`): subtle `1.5px` `--pele-accent` dashed/tinted halo.

---

## 4. Scoped 5-Family / 11-Mode Color Token Matrix (`src/core/palette.ts` Exact Parity)

**Critical Invariant**: All `--pele-*` variables MUST be scoped strictly to container selectors (`#pele-card`, `.pele-studio`, `.pele-viewer`, exported `svg.pele`). **NEVER** write `--pele-*` onto host `:root`.

| Token | `flexoki-light` (`flexoki` auto light) | `flexoki-dark` (`flexoki` auto dark) | `gov-light` (`gov` auto light) | `gov-dark` (`gov` auto dark) | `github-light` (`github` auto light) | `github-dark` (`github` auto dark) | `print-mono` | `host` (MCP App Default) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `--pele-bg` | `#fffcf0` | `#100f0f` | `#ffffff` | `#0b1526` | `#ffffff` | `#0d1117` | `#ffffff` | `var(--color-background-primary, var(--card, #fffcf0))` |
| `--pele-fg` | `#100f0f` | `#cecdc3` | `#0f2744` | `#e6f0ff` | `#1f2328` | `#f0f6fc` | `#000000` | `var(--color-text-primary, var(--foreground, #100f0f))` |
| `--pele-muted` | `#6f6e69` | `#878580` | `#415a77` | `#94afd3` | `#59636e` | `#9198a1` | `#404040` | `var(--color-text-secondary, var(--muted-foreground, #6f6e69))` |
| `--pele-line` | `#100f0f` | `#cecdc3` | `#1e4e8c` | `#7cb3ff` | `#59636e` | `#9198a1` | `#000000` | `var(--color-text-primary, var(--foreground, #100f0f))` |
| `--pele-surface` | `#f2f0e5` | `#1c1b1a` | `#f0f6ff` | `#13233d` | `#f6f8fa` | `#151b23` | `#f5f5f5` | `var(--color-background-secondary, var(--secondary, #f2f0e5))` |
| `--pele-surface-alt` | `#e6e4d9` | `#282726` | `#e0ecff` | `#1c3257` | `#eaeef2` | `#212830` | `#e5e5e5` | `var(--color-background-tertiary, var(--background, #e6e4d9))` |
| `--pele-border` | `#cecdc3` | `#403e3c` | `#6488b8` | `#4772ad` | `#d1d9e0` | `#3d444d` | `#262626` | `var(--color-border-primary, var(--border, #cecdc3))` |
| `--pele-accent` | `#205ea6` | `#4385be` | `#0f5ec7` | `#2f7de1` | `#0969da` | `#4493f8` | `#000000` | `var(--color-ring-primary, var(--primary, #205ea6))` |
| `--pele-critical` / `--pele-error` | `#af3029` | `#d14d41` | `#c92a2a` | `#f87171` | `#cf222e` | `#f85149` | `#000000` | `var(--color-text-danger, var(--destructive, #af3029))` |
| `--pele-radius` | `6px` | `6px` | `4px` | `4px` | `6px` | `6px` | `2px` | `6px` |
| `--pele-series-1..8` | Blue→Magenta | Bright Flexoki | Civic Blue/Teal | High-lum Civic | Primer 8-hue | Primer Dark | `#111..#c4c4c4` + dash | Flexoki Light / Dark via `prefers-color-scheme` |

- **Semantic Helper Accents (UI-only, scoped in `tokens.css`)**:
  - Dirty / Warning (`● 未保存`): Flexoki Amber `#ad8301` (light) / `#d0a215` (dark)
  - Writable / Valid (`可保存`, `Ready`): Emerald `#1a7f37` (light) / `#3fb950` (dark)
  - `print-mono` non-color differentiation: inherits `stroke-dasharray` rules from `buildPrintMonoDashCss()` (`6 3`, `2 3`, `8 3 2 3`).

---

## 5. Accessibility & MCP Apps Runtime Invariants

- **Document Theme**: `<meta name="color-scheme" content="light dark">` in every surface `<head>`.
- **Toolbar Pattern**: `role="toolbar" focusgroup="toolbar wrap"` + `role="group"` clusters + `role="separator"` (wrapped orphan separators hidden via `opacity: 0`, NOT `display: none`) + `wireToolbarRovingFallback()`. Disabled toolbar buttons (e.g., `保存文件` when clean or read-only) MUST use `aria-disabled="true"` (never native `disabled` inside roving toolbar).
- **Copy & Live Region**: Invoker Commands (`command="--copy" commandfor="..."`) with `click` + `execCommand` fallback announcing into `<span role="status">`.
- **Native `<dialog>`**: `HASH_CONFLICT` recovery and dirty-template switch confirmation use `<dialog>` + `showModal()` — **omit** `role="dialog"`, `aria-modal`, and custom focus traps. Apply `overscroll-behavior: contain` on `dialog:modal` and `dialog::backdrop`, put `autofocus` on the safe default action (`载入磁盘最新版本` / `取消`), and clear `dialog.returnValue` on `close`.
- **Motion, Hover & Contrast**: Wrap hover fills in `@media (hover: hover)`, wrap transitions in `@media (prefers-reduced-motion: no-preference)`, provide `2px solid var(--pele-accent)` `:focus-visible` outlines (`outline-offset: 2px`), and support `@media (forced-colors: active)`. Target WCAG AA `>= 4.5:1` for text and `>= 3:1` for interactive controls.
- **Hard MCP App Limits**:
  - **Zero `100vh`**, **zero `<12px` fonts**, **zero external CDN**, **zero `localStorage` / `IndexedDB` / cookies**.
  - **Initial `size-changed` in `< 10ms`** using `structuredContent.width` / `height` (before `oversized` blob hydration).
  - **Max-4 concurrent RPC queue** (`RpcQueue(4)`) with in-flight deduplication for `tools/call`.
  - **`300ms` debounced eager draft save** via `pele_app_save_draft` (plus `visibilitychange` best-effort flush).
  - **Capability gating**: Inspect `getHostCapabilities()` — hide `附加到对话` / `解释节点` / `提问/重构` (`message` / `updateModelContext`) cleanly when absent on `global` view (zero dead buttons).

---

## 6. Confirmed Contract Alignment (`src/mcp/schemas.ts`, Peer-Verified)

Confirmed with **Wave 2.0 Contract & SDK Engineer** (`fb9a5409-402f-41a6-b4dd-dc319a0c988b`) — **zero schema deltas vs `P3 §2.5`**:

1. **5 Theme Families (11 modes)**: `host` (MCP App default), `flexoki`/`flexoki-light`/`flexoki-dark`, `gov`/`gov-light`/`gov-dark`, `github`/`github-light`/`github-dark`, `print-mono`.
2. **`PelePreferences`**: `schemaVersion: 1`, `theme`, `heightMode: 'auto' | 'compact' | 'fixed'`, `fixedHeight?`, `maxHeight` (`10000`, clamped `[200, 10000]`), `pngScale: 1 | 2 | 3`, `inspectorEnabled`, `sidebarCollapsed`, `updatedAt`.
3. **5 `pele_app_*` Internal RPCs**: `pele_app_get_state`, `pele_app_get_item` (`kind?: 'blob' | 'markdown-block' | 'mmd-file' | 'card-artifact' | 'draft'`), `pele_app_save_block`, `pele_app_save_draft` (16-char lowercase hex `draftKey`, `clear?`), `pele_app_set_pref`. Descriptions start with `[App-Internal RPC — do not call directly from model]`.
4. **`HASH_CONFLICT` (`409`) Recovery Envelope**: `{ schemaVersion: 1, ok: false, code: 'HASH_CONFLICT', status: 409, diskHash, diskCode }` powering 3 actions (`载入磁盘最新版本`, `复制我的修改`, `取消继续编辑`).
5. **`file-viewer.html` Write Gate**: Reads opaque `antigravity-file://` URIs via `resources/read` (supporting `.text` + UTF-8 base64 `.blob`). Displays emerald `可保存` and enables Save **only** when `hostContext["com.google.antigravity/resources"]?.write` is truthy; otherwise displays muted `只读` and keeps Copy / SVG / PNG / Download `.mmd` enabled.
6. **Inspector & `ext-apps@2.2.0` Notes**:
   - Uses `pele` native SVG `data-id` with `data-pele-hover="true"` / `data-pele-selected="true"`; maps `structuredContent.sourceFile` ↔ `DiagramEntityMap.filePath`.
   - In `@modelcontextprotocol/ext-apps@2.2.0`, `addEventListener("toolresult", fn)` is the non-deprecated alternative to `ontoolresult` setter properties.
   - **Empirical Bundle-Size Alert (Pending ADR)**: Measured minified `@modelcontextprotocol/ext-apps/app-with-deps` = **257,832 B raw** (`70,866 B` gzip) and `@modelcontextprotocol/ext-apps` = **225,382 B raw** — both exceed `dist/ui/card.html < 150 KiB` (153,600 B) raw ceiling before adding card CSS/JS. Stage 2.1 must follow Master Agent's ADR (minimal SEP-1865 `postMessage` shim for `card.html` vs revising raw/gzip ceiling). `studio.html` & `file-viewer.html` remain well under `1.8 MiB`.

---

## 7. Concrete UI Refinements Derived from Real Screenshot Inspection

Inspecting the actual rendered `2560×2048` Stitch screenshots surfaced **8 concrete defects** that Stage 2.1 hand-written CSS/TS MUST fix:

### 7.1 Screen 01 — `card/screenshot.png`
1. **CRITICAL — Header Toolbar Crushes Title Cluster**: In the `820px` card frame, the `shrink-0` right toolbar (`视图/源码/分栏` + `跟随宿主 (Host)` + `-/100%/+` + `自适应/紧凑/全屏` + `复制/SVG/2x PNG` + `已复制 · 0.6ms`) overflows left and **completely hides** `"MCP Apps 请求与分块时序"` and clips `"flowchart"` down to `"fl"`.  
   - **Fix**: Never use `overflow: hidden` + `shrink-0` on the toolbar. Use `flex-wrap: wrap` (`focusgroup="toolbar wrap"`) with compact theme label (`Host` / `Flexoki` / `Gov` / `GitHub` / `Mono`), shorten height pills (`自适应` / `紧凑` / `全屏` or icon+label tooltips on `< 720px`), and place the transient `role="status"` readout in a dedicated right corner chip or row so the title + type pill always retain readable space.
2. **SVG Mockup Edge-Label Clipping**: Mockup labels `"hunked Stream"` and `"ad/Write Bl"` clip under adjacent node borders (`pele` runtime handles edge spacing natively; ensure Stage 2.1 tests multi-word edge labels in D6).
3. **Toolbar Semantics**: Stitch emitted `<nav aria-label="Diagram toolbar">`; Stage 2.1 MUST use `<div role="toolbar" focusgroup="toolbar wrap">` per `tests/core.test.ts` and `modern-web-guidance`.

### 7.2 Screen 02 — `studio/screenshot.png`
4. **Editor Code Right-Edge Clipping at 44% Width**: Lines 6, 7, 8, and 10 clip horizontally (`"生成结构化..."`, `"语法..."`, `"Disk: r..."`) with no horizontal scroll affordance.  
   - **Fix**: Default desktop split to **`48%` Editor / `52%` Preview** with clean thin horizontal scrolling (`overflow-x: auto`) and optional draggable divider resizer (plus soft-wrap toggle if desired).
5. **`409 HASH_CONFLICT` Diff Box Orphan Wrap & Editor Squeeze**: The inline hash banner wraps awkwardly onto `"6 行)"` and eats vertical editor space.  
   - **Fix**: In production, render `409 HASH_CONFLICT` inside a **native `<dialog>` modal** (`max-inline-size: 560px`) with two-column local-vs-disk monospace metadata pills so the hash diff sits cleanly on one line each and never steals editor viewport height. Use neutral primary button styling (`--pele-accent`) or clear destructive confirmation semantics so users distinguish safe `载入磁盘最新版本` from overwrite risks.
6. **Diagnostic Strip Truncation**: `"Line 12:7 [PARSE_ERR] Expected 'end' or node id — 点击跳转..."` truncates the jump affordance.  
   - **Fix**: Split into `flex: 1; min-width: 0` diagnostic message (2-line clamp max) + `shrink-0` right-pinned `跳转 L12` action button.
7. **Narrow `aux_pane` (`520×800`) Wrapping**: Top `44px` bar fits cleanly at `1280px+` but contains 15+ controls; Stage 2.1 MUST verify graceful multi-row wrapping and collapsible sidebar drawer (`height: calc(100% - 44px)`) at `520×800` in D6 Scenario 5.

### 7.3 Screen 03 — `file-viewer/screenshot.png`
8. **Header Truncation & Contradictory Dirty State**:
   - At `1280px`, `"auth-handshake.m..."` and `"只读模式仅..."` both truncate because both permission states were rendered side by side in the header. **Fix**: Render **exactly one** permission badge (`可保存` green when `resources.write === true`, OR `只读` muted when absent/false), moving the read-only explanation (`无写回权限时自动降级为只读，仍支持复制与导出`) to the bottom status strip or `title`/`aria-describedby`.
   - Mockup simultaneously shows `"已保存"` (top-right) and `"● 未保存"` (editor meta bar). **Fix**: Drive both badges from a **single reactive `isDirty` boolean** — never duplicate independent save labels.
   - Mockup editor code rendered `≫` ligatures instead of plain ASCII `->>` / `-->>`; real `<textarea>` uses verbatim ASCII source without ligature mutation.

---

## 8. Stage 2.1 Component Checklist (Zero-Regression vs `P3 §1.2`)

- `card.html`: View toggle (`视图`/`源码`/`分栏`), 5-family/11-mode theme select (default `host`), zoom (`-`/`100%`/`+` + `Ctrl/Cmd+Wheel`), height (`自适应`/`紧凑`/`固定`/`全屏`, `maxHeight=10000`), copy, SVG, `2x` PNG, `<10ms` `size-changed`, `oversized` blob hydration, `#pele-inspector-bar` with capability gating.
- `studio.html`: Collapsible `248px` sidebar (`Scratchpad` + 8 updated templates, `当前对话图表`, `工作区文档与草稿`), split/preview/code, 5-family theme select, zoom, copy, Save (`aria-disabled="true"` when clean), SVG, `1x`/`2x`/`3x` PNG, refresh (ETag), `40px` line-number gutter + error row highlight + jump diagnostic bar, `300ms` draft autosave, native `<dialog>` for `409 HASH_CONFLICT` & dirty discard, `#pele-inspector-bar` with capability gating.
- `file-viewer.html`: Sidebar-free `45%/55%` split, single capability-gated badge (`可保存` vs `只读`), `resources/read` text + base64 UTF-8 blob, `resources/write` gated Save (`aria-disabled="true"` when read-only/clean), 5-family theme select, zoom, copy, SVG, `1x`/`2x`/`3x` PNG, download `.mmd`, `300ms` draft autosave, live status strip.
