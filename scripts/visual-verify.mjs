#!/usr/bin/env node
/*
 * Pele Diagrams MCP Apps — Headless Chromium CDP Visual Verification Harness (D6 Gate)
 * SPDX-License-Identifier: MIT
 *
 * Pure Node 24 native WebSocket + fetch CDP driver (zero extra npm dependencies).
 * Serves `dist/ui/` with strict production CSP headers (`default-src 'none'`) and
 * captures all 9 Retina (2x) verification screenshots + computed-style audit report.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectType, parse, render } from 'pele';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const opts = {
    outDir: path.join(REPO_ROOT, 'docs', 'roadmap', 'visual-qa'),
    uiDir: path.join(REPO_ROOT, 'dist', 'ui'),
    harnessPath: path.join(REPO_ROOT, 'tests', 'visual', 'mcp-app-harness.html'),
    chromePath: '',
    checkOnly: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if ((arg === '--out-dir' || arg === '--out') && argv[i + 1]) {
      opts.outDir = path.resolve(argv[++i]);
    } else if (arg === '--ui-dir' && argv[i + 1]) {
      opts.uiDir = path.resolve(argv[++i]);
    } else if (arg === '--harness' && argv[i + 1]) {
      opts.harnessPath = path.resolve(argv[++i]);
    } else if (arg === '--chrome' && argv[i + 1]) {
      opts.chromePath = path.resolve(argv[++i]);
    } else if (arg === '--check') {
      opts.checkOnly = true;
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage: node scripts/visual-verify.mjs [--out-dir <dir>] [--ui-dir <dir>] [--harness <file>] [--chrome <bin>] [--check]'
      );
      process.exit(0);
    }
  }
  return opts;
}

function findChromeBinary(overridePath) {
  if (overridePath && fs.existsSync(overridePath)) return overridePath;
  const cacheBase = path.join(os.homedir(), '.cache', 'ms-playwright');
  const candidates = [
    path.join(cacheBase, 'chromium-1255', 'chrome-linux64', 'chrome'),
    path.join(cacheBase, 'chromium_headless_shell-1255', 'chrome-headless-shell-linux64', 'chrome-headless-shell'),
    path.join(cacheBase, 'chromium-1248', 'chrome-linux64', 'chrome'),
    path.join(cacheBase, 'chromium_headless_shell-1248', 'chrome-headless-shell-linux64', 'chrome-headless-shell'),
  ];
  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin;
  }
  throw new Error(`No cached Chromium binary found under ${cacheBase}. Pass --chrome <path>.`);
}

function cssAttrEscape(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function buildFlowchartEntityMap(code, filePath = '/workspace/docs/architecture.md', blockIndex = 0) {
  const lines = code.split('\n');
  const model = parse(code);
  const entities = [];
  const neighbors = new Map();

  if (Array.isArray(model?.edges)) {
    for (const edge of model.edges) {
      const from = edge?.from;
      const to = edge?.to;
      if (typeof from === 'string' && typeof to === 'string') {
        if (!neighbors.has(from)) neighbors.set(from, new Set());
        if (!neighbors.has(to)) neighbors.set(to, new Set());
        neighbors.get(from).add(to);
        neighbors.get(to).add(from);
      }
    }
  }

  if (model?.nodes instanceof Map) {
    for (const [key, node] of model.nodes.entries()) {
      const lineIdx = lines.findIndex((l) => new RegExp(`\\b${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(l));
      const startLine = lineIdx >= 0 ? lineIdx + 1 : 1;
      const rawLabel =
        typeof node?.label === 'string'
          ? node.label
          : typeof node?.text === 'string'
            ? node.text
            : typeof node?.title === 'string'
              ? node.title
              : key;
      entities.push({
        id: key,
        label: rawLabel.replace(/<[^>]+>/g, '').trim() || key,
        kind: 'node',
        svgSelector: `g.pele-node[data-id="${cssAttrEscape(key)}"]`,
        sourceStartLine: startLine,
        sourceEndLine: startLine,
        neighbors: Array.from(neighbors.get(key) ?? []),
        snippet: lineIdx >= 0 ? lines[lineIdx] : '',
      });
    }
  }

  return {
    schemaVersion: 1,
    diagramType: detectType(code) || 'flowchart',
    filePath,
    blockIndex,
    entities,
  };
}

function buildFixtures() {
  const standardCode = `flowchart LR
  User["User Prompt"] --> Router["MCP Router"]
  Router --> Worker["Pele Worker (<1ms)"]
  Worker --> Gate{"<= 800 KiB?"}
  Gate -->|"Yes"| Card["ui://pele/card.html"]
  Gate -->|"No"| Blob["Blob Cache 回填"]
  Blob --> Card`;

  const tallCode = `flowchart TD
  S1["01 · User Prompt 输入"] --> S2["02 · Intent Router 路由"]
  S2 --> S3["03 · Context Loader 上下文"]
  S3 --> S4["04 · pele.parse() AST 解析"]
  S4 --> S5["05 · Map/Set 安全遍历"]
  S5 --> S6["06 · Layout 层次布局"]
  S6 --> S7["07 · SVG 节点生成"]
  S7 --> S8["08 · Scoped CSS Token 注入"]
  S8 --> S9["09 · Size Check 800 KiB"]
  S9 --> S10["10 · Blob Cache 落盘分块"]
  S10 --> S11["11 · MCP structuredContent"]
  S11 --> S12["12 · ui://card.html 首帧"]
  S12 --> S13["13 · size-changed <10ms"]
  S13 --> S14["14 · Unclipped 10000px 视图"]`;

  const themeSampleCode = `flowchart TD
  A["Mermaid Source"] --> B["pele.render()"]
  B --> C{"Theme Token"}
  C -->|"Scoped"| D["SVG Output"]
  C -->|"Export"| E["PNG 2x"]`;

  const studioSwimlaneCode = `swimlane-beta LR
  subgraph User
    U1["发起图表需求"] --> U2["审阅交互卡片"]
  end
  subgraph Agent
    A1["选择图表类型"] --> A2["调用 pele_render_card"]
    U1 --> A1
    A2 --> U2
  end
  subgraph Worker
    W1["pele.render() <1ms"] --> W2["提取 entityMap"]
    A2 --> W1
    W2 --> A2
  end`;

  const studioConflictDiskCode = `swimlane-beta LR
  subgraph User
    U1["发起图表需求 (磁盘新版)"] --> U2["审阅交互卡片"]
  end
  subgraph Agent
    A1["选择图表类型"] --> A2["调用 pele_render_card"]
    U1 --> A1
    A2 --> U2
  end
  subgraph Worker
    W1["pele.render() <1ms"] --> W2["提取 entityMap"]
    W2 --> W3["写入乐观锁日志"]
    A2 --> W1
    W3 --> A2
  end`;

  const fileViewerSeqCode = `sequenceDiagram
  autonumber
  participant Host as Antigravity Host
  participant UI as ui://file-viewer.html
  participant MCP as pele-diagrams MCP
  Host->>UI: ui/initialize (2026-01-26)
  UI-->>Host: ui/notifications/initialized
  Host->>UI: tool-input (antigravity-file://)
  UI->>MCP: resources/read
  MCP-->>UI: sequenceDiagram UTF-8 text
  Note over UI: 实时解析与预览 (<1ms)
  UI->>Host: com.google.antigravity/resources/write
  Host-->>UI: ok (已保存)`;

  const makeEntry = (code, withEntities = false) => {
    const rendered = render(code);
    return {
      code,
      svg: rendered.svg,
      width: rendered.width,
      height: rendered.height,
      diagramType: detectType(code) || rendered.type,
      mermaidType: rendered.type,
      entityMap: withEntities ? buildFlowchartEntityMap(code) : undefined,
    };
  };

  return {
    standardFlow: makeEntry(standardCode, true),
    tallPortrait: makeEntry(tallCode, true),
    themeSample: makeEntry(themeSampleCode, false),
    studioSwimlane: makeEntry(studioSwimlaneCode, false),
    studioConflictDisk: makeEntry(studioConflictDiskCode, false),
    fileViewerSeq: makeEntry(fileViewerSeqCode, false),
  };
}

const STRICT_APP_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data: blob:; media-src data: blob:; connect-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none';";

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function parseHexColor(hex) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return null;
  const raw = m[1];
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  return {
    r: Number.parseInt(full.slice(0, 2), 16),
    g: Number.parseInt(full.slice(2, 4), 16),
    b: Number.parseInt(full.slice(4, 6), 16),
  };
}

function relativeLuminance(rgb) {
  const chan = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * chan(rgb.r) + 0.7152 * chan(rgb.g) + 0.0722 * chan(rgb.b);
}

function contrastRatio(hexA, hexB) {
  const a = parseHexColor(hexA);
  const b = parseHexColor(hexB);
  if (!a || !b) return null;
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function getSvgAttr(tag, name) {
  const re = new RegExp(`(?<![-\\w])${name}="([^"]+)"`, 'i');
  return re.exec(tag)?.[1] ?? '';
}

function parseLogoMetadata(svgBuf) {
  const svgText = svgBuf.toString('utf8');
  const rootTag = /<svg\b[^>]*>/i.exec(svgText)?.[0] || '';
  const viewBox = getSvgAttr(rootTag, 'viewBox') || '0 0 128 128';
  const vbParts = viewBox.trim().split(/[\s,]+/).map(Number);
  const vbWidth = Number.isFinite(vbParts[2]) && vbParts[2] > 0 ? vbParts[2] : 128;
  const vbHeight = Number.isFinite(vbParts[3]) && vbParts[3] > 0 ? vbParts[3] : 128;
  const widthAttr = Number(getSvgAttr(rootTag, 'width')) || vbWidth;
  const heightAttr = Number(getSvgAttr(rootTag, 'height')) || vbHeight;

  const outerRect = /<rect\b[^>]*>/i.exec(svgText)?.[0] || '';
  const rectX = Number(getSvgAttr(outerRect, 'x'));
  const rectY = Number(getSvgAttr(outerRect, 'y'));
  const rectWidth = Number(getSvgAttr(outerRect, 'width'));
  const rectHeight = Number(getSvgAttr(outerRect, 'height'));
  const rectRx = Number(getSvgAttr(outerRect, 'rx'));
  const rectFill = getSvgAttr(outerRect, 'fill') || '#205ea6';
  const rectStroke = getSvgAttr(outerRect, 'stroke') || '#fffcf0';
  const rectStrokeWidth = Number(getSvgAttr(outerRect, 'stroke-width')) || 0;

  const safeX = Number.isFinite(rectX) ? rectX : 0;
  const safeY = Number.isFinite(rectY) ? rectY : 0;
  const safeW = Number.isFinite(rectWidth) && rectWidth > 0 ? rectWidth : vbWidth;
  const safeH = Number.isFinite(rectHeight) && rectHeight > 0 ? rectHeight : vbHeight;
  const marginPct = ((safeX / vbWidth) * 100).toFixed(2);
  const outerPaintedMargin = Number((safeX - rectStrokeWidth / 2).toFixed(2));

  return {
    bytes: svgBuf.length,
    viewBox,
    vbWidth,
    vbHeight,
    width: widthAttr,
    height: heightAttr,
    rectX: safeX,
    rectY: safeY,
    rectWidth: safeW,
    rectHeight: safeH,
    rectRx: Number.isFinite(rectRx) ? rectRx : 0,
    rectFill,
    rectStroke,
    rectStrokeWidth,
    marginPct,
    outerPaintedMargin,
    dataUri: `data:image/svg+xml;base64,${svgBuf.toString('base64')}`,
  };
}

function formatRatio(val) {
  return val === null ? 'n/a' : `${val.toFixed(2)}:1`;
}

function buildLogoShowcaseHtml(logoSvgPath) {
  const svgBuf = fs.readFileSync(logoSvgPath);
  const meta = parseLogoMetadata(svgBuf);
  const surfaces = [
    {
      id: 'pure-white',
      title: 'Pure White',
      subtitle: 'Marketplace / README Light',
      bg: '#ffffff',
      scheme: 'light',
      note: 'Outer stroke blends near-identically; blue fill silhouette anchors the badge.',
    },
    {
      id: 'flexoki-paper',
      title: 'Flexoki Paper Light',
      subtitle: 'Pele Default Light',
      bg: '#fffcf0',
      scheme: 'light',
      note: 'Stroke matches canvas (1.00:1) for a flush paper-inset edge around the blue mark.',
    },
    {
      id: 'antigravity-dark',
      title: 'Antigravity Dark',
      subtitle: 'Antigravity / Pele Deep Dark',
      bg: '#100f0f',
      scheme: 'dark',
      note: 'High-contrast outer stroke keeps the rounded square crisp against deep ink.',
    },
    {
      id: 'marketplace-card-dark',
      title: 'Marketplace Card Dark',
      subtitle: 'Customizations / VS Code Dark Card',
      bg: '#1e1e1e',
      scheme: 'dark',
      note: 'Warm paper stroke frames the cobalt fill clearly above dark card chrome.',
    },
  ];

  const cardsHtml = surfaces
    .map((s) => {
      const rectVsBg = formatRatio(contrastRatio(meta.rectFill, s.bg));
      const strokeVsBg = formatRatio(contrastRatio(meta.rectStroke, s.bg));
      const altPrefix = `Pele Diagrams logo on ${s.title} (${s.bg})`;
      return `      <article class="surface-card surface-${s.scheme}" data-surface="${escapeHtml(s.id)}" style="--surface-bg: ${escapeHtml(s.bg)};">
        <div class="card-head">
          <div>
            <h2>${escapeHtml(s.title)}</h2>
            <p class="card-sub">${escapeHtml(s.subtitle)}</p>
          </div>
          <span class="hex-pill">${escapeHtml(s.bg)}</span>
        </div>

        <div class="preview-stage">
          <div class="specimen-primary">
            <div class="ruler-wrap" aria-label="${escapeHtml(`${meta.width}x${meta.height}px canvas with ${meta.rectX}px outer margin and ${meta.rectWidth}x${meta.rectHeight}px inner rounded rect`)}">
              <div class="ruler-corner" aria-hidden="true"></div>
              <div class="ruler-top" aria-hidden="true" style="--m-x: ${meta.rectX}px; --inner-w: ${meta.rectWidth}px;">
                <span class="tick-label">${escapeHtml(`${meta.rectX} | ${meta.rectWidth} | ${meta.vbWidth - meta.rectX - meta.rectWidth}`)}</span>
                <span class="tick-bar"></span>
              </div>
              <div class="ruler-left" aria-hidden="true" style="--m-y: ${meta.rectY}px; --inner-h: ${meta.rectHeight}px;">
                <span class="tick-bar-v"></span>
              </div>
              <div class="logo-frame-128">
                <img src="${meta.dataUri}" width="128" height="128" alt="${escapeHtml(`${altPrefix}, 128 by 128 pixels`)}" />
              </div>
            </div>
            <span class="size-caption">128×128 (dashed box = canvas)</span>
          </div>

          <div class="specimen-scales">
            <div class="specimen-small">
              <img src="${meta.dataUri}" width="64" height="64" alt="${escapeHtml(`${altPrefix}, 64 by 64 pixels`)}" />
              <span class="size-caption">64×64</span>
            </div>
            <div class="specimen-small">
              <img src="${meta.dataUri}" width="32" height="32" alt="${escapeHtml(`${altPrefix}, 32 by 32 pixels`)}" />
              <span class="size-caption">32×32</span>
            </div>
          </div>
        </div>

        <dl class="meta-grid">
          <div class="meta-item">
            <dt>Surface</dt>
            <dd><code>${escapeHtml(s.bg)}</code></dd>
          </div>
          <div class="meta-item">
            <dt>Outer Rect</dt>
            <dd><span class="swatch" style="--sw: ${escapeHtml(meta.rectFill)};"></span><code>${escapeHtml(meta.rectFill)}</code> (${escapeHtml(rectVsBg)})</dd>
          </div>
          <div class="meta-item">
            <dt>Stroke (${escapeHtml(String(meta.rectStrokeWidth))}px)</dt>
            <dd><span class="swatch" style="--sw: ${escapeHtml(meta.rectStroke)};"></span><code>${escapeHtml(meta.rectStroke)}</code> (${escapeHtml(strokeVsBg)})</dd>
          </div>
          <div class="meta-item">
            <dt>Margin / Size</dt>
            <dd><code>${escapeHtml(`${meta.rectX}px / ${meta.marginPct}%`)}</code> (outer ${escapeHtml(`${meta.outerPaintedMargin}px`)}) · ${escapeHtml(`${meta.bytes} B`)}</dd>
          </div>
        </dl>
        <p class="contrast-note">${escapeHtml(s.note)}</p>
      </article>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light dark" />
  <title>Pele Diagrams Logo Showcase — Host Surface Contrast Audit</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 20px 24px 18px;
      font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      font-size: 13px;
      line-height: 1.4;
      background: #e6e4d9;
      color: #100f0f;
    }
    @media (prefers-color-scheme: dark) {
      body {
        background: #282726;
        color: #fffcf0;
      }
      .page-sub, .page-footer { color: #b7b5ac; }
      .spec-chip {
        background: rgba(255, 252, 240, 0.08);
        border-color: rgba(255, 252, 240, 0.2);
        color: #fffcf0;
      }
    }
    .shell {
      max-width: 1072px;
      margin: 0 auto;
    }
    .page-header {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      justify-content: space-between;
      gap: 10px 18px;
      margin-bottom: 16px;
    }
    h1 {
      margin: 0;
      font-size: 19px;
      font-weight: 700;
      letter-spacing: -0.015em;
      line-height: 1.25;
    }
    .page-sub {
      margin: 2px 0 0;
      font-size: 12px;
      color: #403e3c;
    }
    .spec-strip {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: center;
    }
    .spec-chip {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 12px;
      padding: 2px 8px;
      border-radius: 999px;
      background: rgba(16, 15, 15, 0.06);
      border: 1px solid rgba(16, 15, 15, 0.16);
      color: #100f0f;
      white-space: nowrap;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px;
    }
    .surface-card {
      background: var(--surface-bg);
      border-radius: 12px;
      padding: 16px 18px 14px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-width: 0;
    }
    .surface-light {
      color: #100f0f;
      border: 1px solid rgba(16, 15, 15, 0.18);
      --muted: #575653;
      --pill-bg: rgba(16, 15, 15, 0.05);
      --pill-border: rgba(16, 15, 15, 0.18);
      --frame-guide: rgba(16, 15, 15, 0.36);
      --ruler-line: rgba(16, 15, 15, 0.42);
      --divider: rgba(16, 15, 15, 0.12);
    }
    .surface-dark {
      color: #fffcf0;
      border: 1px solid rgba(255, 252, 240, 0.18);
      --muted: #b7b5ac;
      --pill-bg: rgba(255, 252, 240, 0.08);
      --pill-border: rgba(255, 252, 240, 0.24);
      --frame-guide: rgba(255, 252, 240, 0.38);
      --ruler-line: rgba(255, 252, 240, 0.48);
      --divider: rgba(255, 252, 240, 0.14);
    }
    .card-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
    }
    .card-head h2 {
      margin: 0;
      font-size: 15px;
      font-weight: 650;
      line-height: 1.25;
    }
    .card-sub {
      margin: 2px 0 0;
      font-size: 12px;
      color: var(--muted);
    }
    .hex-pill {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 12px;
      font-weight: 600;
      padding: 2px 8px;
      border-radius: 6px;
      background: var(--pill-bg);
      border: 1px solid var(--pill-border);
      white-space: nowrap;
    }
    .preview-stage {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      gap: 20px;
      padding: 6px 8px 8px 4px;
    }
    .specimen-primary {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 6px;
    }
    .ruler-wrap {
      display: grid;
      grid-template-columns: 12px 128px;
      grid-template-rows: 22px 128px;
      column-gap: 6px;
      row-gap: 4px;
      align-items: stretch;
    }
    .ruler-top {
      display: flex;
      flex-direction: column;
      justify-content: flex-end;
      gap: 2px;
      width: 128px;
    }
    .tick-label {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 12px;
      line-height: 1;
      color: var(--muted);
      text-align: center;
      white-space: nowrap;
    }
    .tick-bar {
      display: block;
      width: 128px;
      height: 5px;
      border-left: 1px solid var(--ruler-line);
      border-right: 1px solid var(--ruler-line);
      border-bottom: 1px solid var(--ruler-line);
      background:
        linear-gradient(var(--ruler-line), var(--ruler-line)) var(--m-x) 0 / 1px 100% no-repeat,
        linear-gradient(var(--ruler-line), var(--ruler-line)) calc(var(--m-x) + var(--inner-w)) 0 / 1px 100% no-repeat;
    }
    .ruler-left {
      display: flex;
      justify-content: flex-end;
      height: 128px;
    }
    .tick-bar-v {
      display: block;
      width: 5px;
      height: 128px;
      border-top: 1px solid var(--ruler-line);
      border-bottom: 1px solid var(--ruler-line);
      border-right: 1px solid var(--ruler-line);
      background:
        linear-gradient(var(--ruler-line), var(--ruler-line)) 0 var(--m-y) / 100% 1px no-repeat,
        linear-gradient(var(--ruler-line), var(--ruler-line)) 0 calc(var(--m-y) + var(--inner-h)) / 100% 1px no-repeat;
    }
    .logo-frame-128 {
      width: 128px;
      height: 128px;
      box-sizing: content-box;
      outline: 1px dashed var(--frame-guide);
      outline-offset: 0;
    }
    .logo-frame-128 img {
      display: block;
      width: 128px;
      height: 128px;
    }
    .specimen-scales {
      display: flex;
      align-items: flex-end;
      gap: 24px;
      padding-right: 14px;
    }
    .specimen-small {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
    }
    .specimen-small img {
      display: block;
    }
    .size-caption {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 12px;
      line-height: 1.2;
      color: var(--muted);
      white-space: nowrap;
    }
    .meta-grid {
      margin: 0;
      padding-top: 10px;
      border-top: 1px solid var(--divider);
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 6px 14px;
      font-size: 12px;
    }
    .meta-item {
      display: flex;
      flex-direction: column;
      gap: 1px;
      min-width: 0;
    }
    .meta-item dt {
      font-size: 12px;
      font-weight: 600;
      color: var(--muted);
    }
    .meta-item dd {
      margin: 0;
      font-size: 12px;
      display: flex;
      align-items: center;
      gap: 5px;
      flex-wrap: wrap;
    }
    .meta-item code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 12px;
    }
    .swatch {
      display: inline-block;
      width: 10px;
      height: 10px;
      border-radius: 2px;
      background: var(--sw);
      border: 1px solid var(--frame-guide);
      flex: 0 0 auto;
    }
    .contrast-note {
      margin: 0;
      font-size: 12px;
      line-height: 1.35;
      color: var(--muted);
    }
    .page-footer {
      margin-top: 12px;
      display: flex;
      justify-content: space-between;
      gap: 12px;
      font-size: 12px;
      color: #403e3c;
    }
    .page-footer code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 12px;
    }
    @media (forced-colors: active) {
      .surface-card {
        border: 1px solid CanvasText;
      }
      .logo-frame-128 {
        outline-color: CanvasText;
      }
    }
  </style>
</head>
<body>
  <div class="shell">
    <header class="page-header">
      <div>
        <h1>Pele Diagrams — Logo Host Surface Audit</h1>
        <p class="page-sub">Unobstructed contrast inspection across light &amp; dark Marketplace, Flexoki, and IDE card surfaces (rulers sit strictly outside the 128×128 canvas).</p>
      </div>
      <div class="spec-strip">
        <span class="spec-chip">viewBox ${escapeHtml(meta.viewBox)}</span>
        <span class="spec-chip">${escapeHtml(`${meta.width}×${meta.height}`)}</span>
        <span class="spec-chip">rx=${escapeHtml(String(meta.rectRx))}</span>
        <span class="spec-chip">${escapeHtml(`${meta.rectX}px / ${meta.marginPct}%`)} margin</span>
        <span class="spec-chip">${escapeHtml(`${meta.bytes} B`)}</span>
      </div>
    </header>

    <main class="grid">
${cardsHtml}
    </main>

    <footer class="page-footer">
      <span>Source: <code>assets/logo.svg</code> (embedded as <code>data:image/svg+xml;base64</code>, 0 external requests)</span>
      <span>CSP: <code>default-src 'none'; img-src data: blob:</code> · 12/12 vector renders</span>
    </footer>
  </div>
</body>
</html>
`;
}

function startServer(opts, fixturesJson) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      if (url.pathname === '/harness.html' || url.pathname === '/') {
        const html = fs.readFileSync(opts.harnessPath, 'utf8');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(html);
        return;
      }
      if (url.pathname === '/logo-showcase.html') {
        const logoPath = path.join(REPO_ROOT, 'assets', 'logo.svg');
        if (!fs.existsSync(logoPath)) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end(`Missing logo asset: ${logoPath}`);
          return;
        }
        const html = buildLogoShowcaseHtml(logoPath);
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Security-Policy': STRICT_APP_CSP,
        });
        res.end(html);
        return;
      }
      if (url.pathname === '/fixtures.json') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(fixturesJson);
        return;
      }
      const uiMatch = /^\/ui\/(card|studio|file-viewer)\.html$/.exec(url.pathname);
      if (uiMatch) {
        const filePath = path.join(opts.uiDir, `${uiMatch[1]}.html`);
        if (!fs.existsSync(filePath)) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end(`Missing built UI bundle: ${filePath}`);
          return;
        }
        const html = fs.readFileSync(filePath, 'utf8');
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Security-Policy': STRICT_APP_CSP,
        });
        res.end(html);
        return;
      }
      if (url.pathname === '/favicon.ico') {
        res.writeHead(204);
        res.end();
        return;
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function waitForDevToolsPort(proc, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    let stderrBuf = '';
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for Chromium DevTools endpoint. stderr:\n${stderrBuf}`));
    }, timeoutMs);
    const onData = (chunk) => {
      const text = chunk.toString('utf8');
      stderrBuf += text;
      const match = /DevTools listening on (ws:\/\/127\.0\.0\.1:(\d+)\/\S+)/.exec(stderrBuf);
      if (match) {
        clearTimeout(timer);
        proc.stderr.off('data', onData);
        resolve({ wsUrl: match[1], port: Number(match[2]) });
      }
    };
    proc.stderr.on('data', onData);
    proc.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chromium exited prematurely (code=${code}). stderr:\n${stderrBuf}`));
    });
  });
}

class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.persistentListeners = new Map();

    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id !== undefined) {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) {
            entry.reject(new Error(`CDP ${entry.method}: ${msg.error.message || JSON.stringify(msg.error)}`));
          } else {
            entry.resolve(msg.result);
          }
        }
        return;
      }
      if (msg.method) {
        const pFns = this.persistentListeners.get(msg.method);
        if (pFns) {
          for (const fn of pFns) fn(msg.params || {});
        }
        const fns = this.listeners.get(msg.method);
        if (fns) {
          for (const fn of fns) fn(msg.params || {});
        }
      }
    });
  }

  static async connect(wsUrl) {
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', (err) => reject(err.error || new Error('WebSocket open failed')), { once: true });
    });
    return new CdpClient(ws);
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }

  onPersistent(method, fn) {
    if (!this.persistentListeners.has(method)) this.persistentListeners.set(method, []);
    this.persistentListeners.get(method).push(fn);
  }

  clearListeners() {
    this.listeners.clear();
  }

  send(method, params = {}, timeoutMs = 15000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout on ${method}`));
      }, timeoutMs);
      this.pending.set(id, {
        method,
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalJson(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      const desc =
        res.exceptionDetails.exception?.description ||
        res.exceptionDetails.text ||
        'Runtime.evaluate exception';
      throw new Error(desc);
    }
    return res.result?.value;
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // Ignore close errors.
    }
  }
}

async function waitForPageReady(cdp) {
  await cdp.evalJson(`(async () => {
    const start = Date.now();
    while (!window.__HARNESS__ && Date.now() - start < 8000) {
      await new Promise(r => setTimeout(r, 30));
    }
    if (!window.__HARNESS__) throw new Error('window.__HARNESS__ did not initialize');
    await Promise.race([
      window.__HARNESS__.ready,
      new Promise((_, rej) => setTimeout(() => rej(new Error('Harness ready timeout')), 8000)),
    ]);
    await document.fonts?.ready;
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise(r => setTimeout(r, 220));
    const iframes = Array.from(document.querySelectorAll('iframe'));
    for (const f of iframes) {
      const d = f.contentDocument;
      if (d) {
        await d.fonts?.ready;
        await new Promise(r => f.contentWindow.requestAnimationFrame(() => f.contentWindow.requestAnimationFrame(r)));
      }
    }
    await new Promise(r => setTimeout(r, 120));
    return true;
  })()`);
}

async function auditIframes(cdp) {
  return cdp.evalJson(`(() => {
    const iframes = Array.from(document.querySelectorAll('iframe'));
    const reports = iframes.map((iframe) => {
      const doc = iframe.contentDocument;
      const win = iframe.contentWindow;
      if (!doc || !win) {
        return { slotId: iframe.dataset.slotId, error: 'Unable to access iframe contentDocument' };
      }

      const isVisible = (el) => {
        if (!el || el.nodeType !== 1) return false;
        if (el.hidden) return false;
        const style = win.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      };

      const isInsideHiddenAncestor = (el) => {
        let cur = el;
        while (cur && cur.nodeType === 1) {
          if (cur.hidden) return true;
          const st = win.getComputedStyle(cur);
          if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return true;
          cur = cur.parentElement;
        }
        return false;
      };

      let minFontSizePx = Infinity;
      let smallestSample = null;
      const sub12 = [];
      const seen = new Set();

      const inspectEl = (el, textSample) => {
        if (seen.has(el)) return;
        seen.add(el);
        if (isInsideHiddenAncestor(el)) return;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;
        const style = win.getComputedStyle(el);
        const fs = Number.parseFloat(style.fontSize);
        if (!Number.isFinite(fs) || fs <= 0) return;
        if (fs < minFontSizePx) {
          minFontSizePx = fs;
          smallestSample = {
            tag: el.tagName.toLowerCase(),
            id: el.id || undefined,
            className: typeof el.className === 'string' ? el.className : (el.className?.baseVal || ''),
            fontSizePx: fs,
            text: String(textSample || '').trim().slice(0, 40),
          };
        }
        if (fs < 12) {
          sub12.push({
            tag: el.tagName.toLowerCase(),
            id: el.id || undefined,
            fontSizePx: fs,
            text: String(textSample || '').trim().slice(0, 40),
          });
        }
      };

      // Text nodes inside HTML elements
      const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (!node.nodeValue || !node.nodeValue.trim()) continue;
        const el = node.parentElement;
        if (!el || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
        inspectEl(el, node.nodeValue);
      }

      // Form controls (select / button / input / textarea)
      for (const ctrl of doc.querySelectorAll('button, select, input, textarea')) {
        if (!isVisible(ctrl)) continue;
        inspectEl(ctrl, ctrl.value || ctrl.textContent || ctrl.getAttribute('aria-label') || ctrl.tagName);
      }

      // SVG text nodes
      for (const svgText of doc.querySelectorAll('svg text, svg tspan')) {
        const txt = svgText.textContent || '';
        if (!txt.trim()) continue;
        inspectEl(svgText, txt);
      }

      const rootEl = doc.querySelector('.pele-root');
      const rootStyle = rootEl ? win.getComputedStyle(rootEl) : null;
      const docOverflowX = doc.documentElement.scrollWidth - doc.documentElement.clientWidth;
      const rootOverflowX = rootEl ? rootEl.scrollWidth - rootEl.clientWidth : 0;

      // Check zero --pele-* leaked onto :root
      const htmlStyle = doc.documentElement.style;
      const leakedRootVars = [];
      for (let i = 0; i < htmlStyle.length; i += 1) {
        if (htmlStyle[i].startsWith('--pele-')) leakedRootVars.push(htmlStyle[i]);
      }

      return {
        slotId: iframe.dataset.slotId,
        iframeWidth: Math.round(iframe.getBoundingClientRect().width),
        iframeHeight: Math.round(iframe.getBoundingClientRect().height),
        minFontSizePx: Number.isFinite(minFontSizePx) ? Number(minFontSizePx.toFixed(2)) : null,
        smallestSample,
        sub12Count: sub12.length,
        sub12Samples: sub12.slice(0, 5),
        docScrollWidth: doc.documentElement.scrollWidth,
        docClientWidth: doc.documentElement.clientWidth,
        docOverflowX,
        rootOverflowX,
        themeMode: rootEl?.getAttribute('data-theme-mode') || null,
        resolvedTheme: rootEl?.getAttribute('data-resolved-theme') || null,
        peleBg: rootStyle ? rootStyle.getPropertyValue('--pele-bg').trim() : null,
        peleFg: rootStyle ? rootStyle.getPropertyValue('--pele-fg').trim() : null,
        hasSvg: Boolean(doc.querySelector('svg.pele')),
        leakedRootVars,
      };
    });

    const log = window.__HARNESS_LOG__;
    return {
      iframes: reports,
      sizeChanges: log?.sizeChanges || [],
      slots: window.__HARNESS__?.getSlots() || [],
      contextUpdates: (log?.contextUpdates || []).length,
      messages: (log?.messages || []).length,
      toolCalls: (log?.toolCalls || []).map((t) => t.name),
    };
  })()`);
}

async function waitForStandalonePageReady(cdp) {
  await cdp.evalJson(`(async () => {
    const start = Date.now();
    while (document.readyState !== 'complete' && Date.now() - start < 8000) {
      await new Promise(r => setTimeout(r, 30));
    }
    if (document.readyState !== 'complete') {
      throw new Error('Standalone page did not reach readyState=complete');
    }
    const imgs = Array.from(document.querySelectorAll('img'));
    await Promise.all(
      imgs.map((img) => {
        if (img.complete) return Promise.resolve();
        return new Promise((resolve) => {
          const timer = setTimeout(resolve, 4000);
          img.addEventListener('load', () => { clearTimeout(timer); resolve(); }, { once: true });
          img.addEventListener('error', () => { clearTimeout(timer); resolve(); }, { once: true });
        });
      })
    );
    await document.fonts?.ready;
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise(r => setTimeout(r, 120));
    return true;
  })()`);
}

async function auditStandalonePage(cdp) {
  return cdp.evalJson(`(() => {
    const doc = document;
    const win = window;
    const isVisible = (el) => {
      if (!el || el.nodeType !== 1) return false;
      if (el.hidden) return false;
      const style = win.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };
    const isInsideHiddenAncestor = (el) => {
      let cur = el;
      while (cur && cur.nodeType === 1) {
        if (cur.hidden) return true;
        const st = win.getComputedStyle(cur);
        if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return true;
        cur = cur.parentElement;
      }
      return false;
    };

    let minFontSizePx = Infinity;
    let smallestSample = null;
    const sub12 = [];
    const seen = new Set();

    const inspectEl = (el, textSample) => {
      if (seen.has(el)) return;
      seen.add(el);
      if (isInsideHiddenAncestor(el)) return;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const style = win.getComputedStyle(el);
      const fs = Number.parseFloat(style.fontSize);
      if (!Number.isFinite(fs) || fs <= 0) return;
      if (fs < minFontSizePx) {
        minFontSizePx = fs;
        smallestSample = {
          tag: el.tagName.toLowerCase(),
          id: el.id || undefined,
          className: typeof el.className === 'string' ? el.className : (el.className?.baseVal || ''),
          fontSizePx: fs,
          text: String(textSample || '').trim().slice(0, 40),
        };
      }
      if (fs < 12) {
        sub12.push({
          tag: el.tagName.toLowerCase(),
          id: el.id || undefined,
          fontSizePx: fs,
          text: String(textSample || '').trim().slice(0, 40),
        });
      }
    };

    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (!node.nodeValue || !node.nodeValue.trim()) continue;
      const el = node.parentElement;
      if (!el || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
      inspectEl(el, node.nodeValue);
    }
    for (const ctrl of doc.querySelectorAll('button, select, input, textarea')) {
      if (!isVisible(ctrl)) continue;
      inspectEl(ctrl, ctrl.value || ctrl.textContent || ctrl.getAttribute('aria-label') || ctrl.tagName);
    }
    for (const svgText of doc.querySelectorAll('svg text, svg tspan')) {
      const txt = svgText.textContent || '';
      if (!txt.trim()) continue;
      inspectEl(svgText, txt);
    }

    const docOverflowX = doc.documentElement.scrollWidth - doc.documentElement.clientWidth;
    const htmlStyle = doc.documentElement.style;
    const leakedRootVars = [];
    for (let i = 0; i < htmlStyle.length; i += 1) {
      if (htmlStyle[i].startsWith('--pele-')) leakedRootVars.push(htmlStyle[i]);
    }

    const images = Array.from(doc.querySelectorAll('img')).map((img) => {
      const r = img.getBoundingClientRect();
      return {
        alt: img.alt || '',
        complete: Boolean(img.complete),
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        displayWidth: Math.round(r.width),
        displayHeight: Math.round(r.height),
      };
    });

    return {
      iframes: [],
      document: {
        minFontSizePx: Number.isFinite(minFontSizePx) ? Number(minFontSizePx.toFixed(2)) : null,
        smallestSample,
        sub12Count: sub12.length,
        sub12Samples: sub12.slice(0, 5),
        docScrollWidth: doc.documentElement.scrollWidth,
        docClientWidth: doc.documentElement.clientWidth,
        docOverflowX,
        leakedRootVars,
        images,
      },
      sizeChanges: [],
      slots: [],
      contextUpdates: 0,
      messages: 0,
      toolCalls: [],
    };
  })()`);
}

async function runScenario(cdp, baseUrl, spec, outDir) {
  const consoleErrors = [];
  const pageErrors = [];
  const externalRequests = [];
  const failedRequests = [];

  cdp.clearListeners();
  cdp.on('Runtime.consoleAPICalled', (p) => {
    if (p.type === 'error') {
      const text = (p.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
      consoleErrors.push(text);
    }
  });
  cdp.on('Runtime.exceptionThrown', (p) => {
    pageErrors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'Uncaught exception');
  });
  cdp.on('Log.entryAdded', (p) => {
    if (p.entry?.level === 'error') {
      consoleErrors.push(`[${p.entry.source}] ${p.entry.text}`);
    }
  });
  cdp.on('Network.requestWillBeSent', (p) => {
    const reqUrl = p.request?.url || '';
    if (
      reqUrl &&
      !reqUrl.startsWith(baseUrl) &&
      !reqUrl.startsWith('data:') &&
      !reqUrl.startsWith('blob:') &&
      !reqUrl.startsWith('about:')
    ) {
      externalRequests.push(reqUrl);
    }
  });
  cdp.on('Network.loadingFailed', (p) => {
    failedRequests.push(`${p.type || 'req'}: ${p.errorText || 'failed'}`);
  });

  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: spec.viewport.width,
    height: spec.viewport.height,
    deviceScaleFactor: 2,
    mobile: false,
  });

  const isStandalone = Boolean(spec.standalonePage);
  const targetPath = spec.path || `/harness.html?${spec.query}`;
  const targetUrl = `${baseUrl}${targetPath}`;
  await cdp.send('Page.navigate', { url: targetUrl });
  if (isStandalone) {
    await waitForStandalonePageReady(cdp);
  } else {
    await waitForPageReady(cdp);
  }

  const extra = spec.interact ? await spec.interact(cdp) : {};
  if (spec.interact) {
    await cdp.evalJson(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 180))))`);
  }

  let domAudit = isStandalone ? await auditStandalonePage(cdp) : await auditIframes(cdp);
  if (!isStandalone && domAudit.iframes.length === 0) {
    domAudit = await auditStandalonePage(cdp);
  }

  let captureHeight = spec.viewport.height;
  if (spec.captureFullPage) {
    const metrics = await cdp.send('Page.getLayoutMetrics');
    captureHeight = Math.ceil(metrics.contentSize?.height || spec.viewport.height);
    if (captureHeight > spec.viewport.height) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: spec.viewport.width,
        height: captureHeight,
        deviceScaleFactor: 2,
        mobile: false,
      });
      await cdp.evalJson(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
    }
  }

  const shot = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: Boolean(spec.captureFullPage),
  });
  const filePath = path.join(outDir, spec.file);
  const pngBuf = Buffer.from(shot.data, 'base64');
  fs.writeFileSync(filePath, pngBuf);

  const checks = [];
  const check = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail });

  check('zero_console_errors', consoleErrors.length === 0, consoleErrors.length === 0 ? '0' : consoleErrors.join(' | '));
  check('zero_page_errors', pageErrors.length === 0, pageErrors.length === 0 ? '0' : pageErrors.join(' | '));
  check('zero_external_requests', externalRequests.length === 0, externalRequests.length === 0 ? '0' : externalRequests.join(', '));
  check('zero_failed_requests', failedRequests.length === 0, failedRequests.length === 0 ? '0' : failedRequests.join(', '));

  if (domAudit.document) {
    const docAudit = domAudit.document;
    check(
      'doc:min_font_size_ge_12',
      docAudit.minFontSizePx !== null && docAudit.minFontSizePx >= 12 && docAudit.sub12Count === 0,
      `min=${docAudit.minFontSizePx}px sub12=${docAudit.sub12Count}${docAudit.smallestSample ? ` (${docAudit.smallestSample.tag}: "${docAudit.smallestSample.text}")` : ''}`
    );
    check('doc:no_horizontal_overflow', docAudit.docOverflowX <= 2, `docOverflowX=${docAudit.docOverflowX}px`);
    check(
      'doc:no_root_pele_leak',
      Array.isArray(docAudit.leakedRootVars) && docAudit.leakedRootVars.length === 0,
      `leaked=${docAudit.leakedRootVars?.join(',') || 'none'}`
    );
  }

  for (const frame of domAudit.iframes) {
    check(
      `${frame.slotId}:min_font_size_ge_12`,
      frame.minFontSizePx !== null && frame.minFontSizePx >= 12 && frame.sub12Count === 0,
      `min=${frame.minFontSizePx}px sub12=${frame.sub12Count}${frame.smallestSample ? ` (${frame.smallestSample.tag}: "${frame.smallestSample.text}")` : ''}`
    );
    check(
      `${frame.slotId}:no_horizontal_overflow`,
      frame.docOverflowX <= 2 && frame.rootOverflowX <= 2,
      `docOverflowX=${frame.docOverflowX}px rootOverflowX=${frame.rootOverflowX}px`
    );
    check(`${frame.slotId}:svg_rendered`, frame.hasSvg, `hasSvg=${frame.hasSvg}`);
    check(
      `${frame.slotId}:no_root_pele_leak`,
      Array.isArray(frame.leakedRootVars) && frame.leakedRootVars.length === 0,
      `leaked=${frame.leakedRootVars?.join(',') || 'none'}`
    );
  }

  if (spec.assert) {
    spec.assert({ check, domAudit, extra });
  }

  const passed = checks.every((c) => c.ok);
  return {
    id: spec.id,
    file: spec.file,
    url: targetUrl,
    viewport: `${spec.viewport.width}x${captureHeight}@2x`,
    bytes: pngBuf.length,
    passed,
    checks,
    extra,
    ...(domAudit.document ? { document: domAudit.document } : {}),
    iframes: domAudit.iframes,
    sizeChanges: domAudit.sizeChanges,
    slots: domAudit.slots,
    consoleErrors,
    pageErrors,
    externalRequests,
    failedRequests,
  };
}

const SCENARIOS = [
  {
    id: '01-card-flexoki-light',
    file: '01-card-flexoki-light.png',
    query: 'app=card&scenario=standard&theme=flexoki-light',
    viewport: { width: 920, height: 560 },
    captureFullPage: true,
    assert: ({ check, domAudit }) => {
      const slot = domAudit.slots[0];
      check('size_changed_reported', Boolean(slot?.lastSize?.height > 0), JSON.stringify(slot?.lastSize));
      check('theme_flexoki_light', domAudit.iframes[0]?.themeMode === 'flexoki-light', domAudit.iframes[0]?.themeMode);
    },
  },
  {
    id: '02-card-flexoki-dark',
    file: '02-card-flexoki-dark.png',
    query: 'app=card&scenario=standard&theme=flexoki-dark',
    viewport: { width: 920, height: 560 },
    captureFullPage: true,
    assert: ({ check, domAudit }) => {
      check('theme_flexoki_dark', domAudit.iframes[0]?.themeMode === 'flexoki-dark', domAudit.iframes[0]?.themeMode);
    },
  },
  {
    id: '03-card-tall-portrait-unclipped',
    file: '03-card-tall-portrait-unclipped.png',
    query: 'app=card&scenario=tall&theme=flexoki-light',
    viewport: { width: 920, height: 900 },
    captureFullPage: true,
    assert: ({ check, domAudit }) => {
      const slot = domAudit.slots[0];
      const frame = domAudit.iframes[0];
      check('size_changed_height_gt_800', Number(slot?.lastSize?.height || 0) > 800, `reportedHeight=${slot?.lastSize?.height}`);
      check(
        'iframe_unclipped_height_gt_800',
        Number(frame?.iframeHeight || 0) > 800,
        `iframeHeight=${frame?.iframeHeight}`
      );
    },
  },
  {
    id: '04-card-gov-github-print-themes',
    file: '04-card-gov-github-print-themes.png',
    query: 'app=card&scenario=themes-grid&theme=flexoki-light',
    viewport: { width: 1380, height: 640 },
    captureFullPage: true,
    assert: ({ check, domAudit }) => {
      const modes = domAudit.iframes.map((f) => f.themeMode);
      check(
        'all_three_themes_present',
        modes.includes('gov-light') && modes.includes('github-light') && modes.includes('print-mono'),
        modes.join(', ')
      );
    },
  },
  {
    id: '05-card-node-inspector-selected',
    file: '05-card-node-inspector-selected.png',
    query: 'app=card&scenario=inspector&theme=flexoki-light',
    viewport: { width: 920, height: 620 },
    captureFullPage: true,
    interact: async (cdp) => {
      const coords = await cdp.evalJson(`(() => {
        const iframe = document.querySelector('iframe');
        const ir = iframe.getBoundingClientRect();
        const doc = iframe.contentDocument;
        const node = doc.querySelector('g.pele-node[data-id="Router"]') || doc.querySelector('g.pele-node[data-id]');
        if (!node) throw new Error('No <g class="pele-node" data-id="..."> found inside card iframe');
        const nr = node.getBoundingClientRect();
        return {
          dataId: node.getAttribute('data-id'),
          x: ir.left + nr.left + nr.width / 2,
          y: ir.top + nr.top + nr.height / 2,
        };
      })()`);

      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: coords.x,
        y: coords.y,
        button: 'none',
      });
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mousePressed',
        x: coords.x,
        y: coords.y,
        button: 'left',
        clickCount: 1,
      });
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        x: coords.x,
        y: coords.y,
        button: 'left',
        clickCount: 1,
      });

      const inspector = await cdp.evalJson(`(async () => {
        await new Promise(r => setTimeout(r, 150));
        const iframe = document.querySelector('iframe');
        const doc = iframe.contentDocument;
        const selected = Array.from(doc.querySelectorAll('[data-pele-selected="true"]')).map(el => el.getAttribute('data-id'));
        const bar = doc.getElementById('pele-inspector-bar');
        const barVisible = Boolean(bar && !bar.hidden);
        const attachBtn = bar?.querySelector('button[data-action="attach-context"]');
        let attached = false;
        if (attachBtn) {
          attachBtn.click();
          attached = true;
          await new Promise(r => setTimeout(r, 150));
        }
        const pills = Array.from(document.querySelectorAll('#harness-context-pills .harness-context-pill')).map(el => el.textContent);
        return { selected, barVisible, attached, pills };
      })()`);

      return { clickedNode: coords.dataId, ...inspector };
    },
    assert: ({ check, extra }) => {
      check('node_selected_attr_set', Array.isArray(extra.selected) && extra.selected.length > 0, JSON.stringify(extra.selected));
      check('inspector_bar_visible', extra.barVisible === true, String(extra.barVisible));
      check('attach_context_pill_shown', Array.isArray(extra.pills) && extra.pills.length > 0, JSON.stringify(extra.pills));
    },
  },
  {
    id: '06-studio-workbench-dark',
    file: '06-studio-workbench-dark.png',
    query: 'app=studio&scenario=workbench&theme=flexoki-dark',
    viewport: { width: 1440, height: 900 },
    captureFullPage: false,
    interact: async (cdp) => {
      return cdp.evalJson(`(async () => {
        await new Promise(r => setTimeout(r, 250));
        const doc = document.querySelector('iframe').contentDocument;
        return {
          convCount: doc.getElementById('conv-count')?.textContent || '0',
          wsCount: doc.getElementById('ws-count')?.textContent || '0',
          metric: doc.getElementById('preview-metric')?.textContent || '',
          activePath: doc.getElementById('active-file-path')?.textContent || '',
          resolvedTheme: doc.getElementById('studio-app')?.getAttribute('data-resolved-theme') || null,
        };
      })()`);
    },
    assert: ({ check, extra, domAudit }) => {
      check('workspace_tree_populated', Number(extra.convCount) > 0 && Number(extra.wsCount) > 0, `conv=${extra.convCount}, ws=${extra.wsCount}`);
      check('dark_theme_active', domAudit.iframes[0]?.themeMode === 'flexoki-dark', domAudit.iframes[0]?.themeMode);
      check('live_metric_shown', /ms live/.test(extra.metric || ''), extra.metric);
    },
  },
  {
    id: '07-studio-hash-conflict',
    file: '07-studio-hash-conflict.png',
    query: 'app=studio&scenario=hash-conflict&theme=flexoki-light',
    viewport: { width: 1440, height: 900 },
    captureFullPage: false,
    interact: async (cdp) => {
      const saveTarget = await cdp.evalJson(`(async () => {
        await new Promise(r => setTimeout(r, 280));
        const iframe = document.querySelector('iframe');
        const ir = iframe.getBoundingClientRect();
        const doc = iframe.contentDocument;
        const editor = doc.getElementById('studio-editor');
        const saveBtn = doc.getElementById('save-btn');
        if (!editor || !saveBtn) throw new Error('Missing studio editor or save button');
        // Dirty the focused writable block so Save enables
        editor.value = editor.value + '\\n  %% local edit triggering 409';
        editor.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise(r => setTimeout(r, 100));
        const br = saveBtn.getBoundingClientRect();
        return {
          saveDisabledBefore: saveBtn.getAttribute('aria-disabled'),
          x: ir.left + br.left + br.width / 2,
          y: ir.top + br.top + br.height / 2,
        };
      })()`);

      // Dispatch a real user click so native <dialog autofocus> satisfies Chromium permissions policy.
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: saveTarget.x,
        y: saveTarget.y,
        button: 'none',
      });
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mousePressed',
        x: saveTarget.x,
        y: saveTarget.y,
        button: 'left',
        clickCount: 1,
      });
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        x: saveTarget.x,
        y: saveTarget.y,
        button: 'left',
        clickCount: 1,
      });

      const dialogInfo = await cdp.evalJson(`(async () => {
        const doc = document.querySelector('iframe').contentDocument;
        const start = Date.now();
        let dialog = doc.getElementById('hash-conflict-dialog');
        while ((!dialog || !dialog.open) && Date.now() - start < 4000) {
          await new Promise(r => setTimeout(r, 50));
          dialog = doc.getElementById('hash-conflict-dialog');
        }
        return {
          dialogOpen: Boolean(dialog?.open),
          localHash: doc.getElementById('conflict-local-hash')?.textContent || '',
          diskHash: doc.getElementById('conflict-disk-hash')?.textContent || '',
          diffNote: doc.getElementById('conflict-diff-note')?.textContent || '',
        };
      })()`);

      return { saveDisabledBefore: saveTarget.saveDisabledBefore, ...dialogInfo };
    },
    assert: ({ check, extra }) => {
      check('save_enabled_when_dirty', extra.saveDisabledBefore === 'false', String(extra.saveDisabledBefore));
      check('conflict_dialog_open', extra.dialogOpen === true, String(extra.dialogOpen));
      check('disk_hash_displayed', extra.diskHash.includes('f9a8b7c6d5e4f321'), extra.diskHash);
    },
  },
  {
    id: '08-file-viewer-mmd',
    file: '08-file-viewer-mmd.png',
    query: 'app=file-viewer&scenario=writable&theme=github-light&writable=1',
    viewport: { width: 1280, height: 800 },
    captureFullPage: false,
    interact: async (cdp) => {
      return cdp.evalJson(`(async () => {
        await new Promise(r => setTimeout(r, 280));
        const doc = document.querySelector('iframe').contentDocument;
        const editor = doc.getElementById('viewer-editor');
        const permBadge = doc.getElementById('viewer-perm-badge');
        const saveBtn = doc.getElementById('viewer-save-btn');
        const dirtyDot = doc.getElementById('viewer-dirty-indicator');
        const themeSel = doc.getElementById('viewer-theme-select');
        if (themeSel) {
          themeSel.value = 'github-light';
          themeSel.dispatchEvent(new Event('change', { bubbles: true }));
        }
        if (editor) {
          editor.value = editor.value + '\\n  Note right of MCP: 本地已修改待保存';
          editor.dispatchEvent(new Event('input', { bubbles: true }));
        }
        await new Promise(r => setTimeout(r, 120));
        return {
          filename: doc.getElementById('viewer-filename')?.textContent || '',
          permBadgeText: permBadge?.textContent?.trim() || '',
          permBadgeCount: doc.querySelectorAll('#viewer-perm-badge').length,
          saveDisabled: saveBtn?.getAttribute('aria-disabled'),
          dirtyVisible: Boolean(dirtyDot && !dirtyDot.classList.contains('hidden')),
          uriText: doc.getElementById('viewer-uri')?.textContent || '',
        };
      })()`);
    },
    assert: ({ check, extra }) => {
      check('single_writable_badge', extra.permBadgeCount === 1 && extra.permBadgeText === '可保存', `count=${extra.permBadgeCount} text=${extra.permBadgeText}`);
      check('save_enabled_when_dirty', extra.saveDisabled === 'false', String(extra.saveDisabled));
      check('dirty_dot_visible', extra.dirtyVisible === true, String(extra.dirtyVisible));
      check('opaque_uri_loaded', extra.uriText.startsWith('antigravity-file://'), extra.uriText);
    },
  },
  {
    id: '09-logo-light-dark',
    file: '09-logo-light-dark.png',
    path: '/logo-showcase.html',
    viewport: { width: 1120, height: 640 },
    captureFullPage: true,
    standalonePage: true,
    assert: ({ check, domAudit }) => {
      const imgs = domAudit.document?.images || [];
      const loaded = imgs.filter((img) => img.complete && img.naturalWidth > 0);
      const exact128 = imgs.filter((img) => img.naturalWidth === 128 && img.naturalHeight === 128);
      check('images_loaded_12_of_12', imgs.length === 12 && loaded.length === 12, `${loaded.length}/${imgs.length} loaded`);
      check(
        'images_natural_size_128x128',
        imgs.length === 12 && exact128.length === 12,
        `${exact128.length}/${imgs.length} at 128x128 (${imgs.map((i) => `${i.naturalWidth}x${i.naturalHeight}`).join(', ')})`
      );
    },
  },
];

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const chromeBin = findChromeBinary(opts.chromePath);
  fs.mkdirSync(opts.outDir, { recursive: true });

  const fixtures = buildFixtures();
  const fixturesJson = JSON.stringify(fixtures);
  const { server, baseUrl } = await startServer(opts, fixturesJson);

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pele-cdp-'));
  const chromeArgs = [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--disable-background-networking',
    '--disable-default-apps',
    '--no-first-run',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    'about:blank',
  ];
  const proc = spawn(chromeBin, chromeArgs, { stdio: ['ignore', 'ignore', 'pipe'] });
  let cdp = null;

  try {
    const { port } = await waitForDevToolsPort(proc);
    const versionRes = await fetch(`http://127.0.0.1:${port}/json/version`);
    const versionInfo = await versionRes.json();

    const targetRes = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' });
    const target = await targetRes.json();
    cdp = await CdpClient.connect(target.webSocketDebuggerUrl);

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Network.enable');

    // Block all external network requests at the Chromium Fetch layer (defense in depth)
    await cdp.send('Fetch.enable', {
      patterns: [
        { urlPattern: 'http://*' },
        { urlPattern: 'https://*' },
      ],
    });
    const blockedExternal = [];
    const fetchHandler = async (p) => {
      const reqUrl = p.request?.url || '';
      if (reqUrl.startsWith(baseUrl)) {
        await cdp.send('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {});
      } else {
        blockedExternal.push(reqUrl);
        await cdp.send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'BlockedByClient' }).catch(() => {});
      }
    };

    cdp.onPersistent('Fetch.requestPaused', fetchHandler);

    const runList = opts.checkOnly ? SCENARIOS.slice(0, 1) : SCENARIOS;
    const results = [];

    for (const spec of runList) {
      const res = await runScenario(cdp, baseUrl, spec, opts.outDir);
      results.push(res);
      const status = res.passed ? 'PASS' : 'FAIL';
      const failed = res.checks.filter((c) => !c.ok).map((c) => `${c.name}(${c.detail})`).join('; ');
      console.log(`[${status}] ${res.file} (${res.viewport}, ${res.bytes} B)${failed ? ` — ${failed}` : ''}`);
    }

    const bundleSizes = {};
    for (const name of ['card.html', 'studio.html', 'file-viewer.html']) {
      const fp = path.join(opts.uiDir, name);
      if (fs.existsSync(fp)) bundleSizes[name] = fs.statSync(fp).size;
    }

    const report = {
      generatedAt: new Date().toISOString(),
      chromeBinary: chromeBin,
      chromeVersion: versionInfo.Browser || 'unknown',
      cspHeader: STRICT_APP_CSP,
      uiDir: opts.uiDir,
      bundleSizes,
      blockedExternalRequests: blockedExternal,
      checkOnly: opts.checkOnly,
      totalScenarios: results.length,
      passedScenarios: results.filter((r) => r.passed).length,
      passed: results.every((r) => r.passed) && blockedExternal.length === 0,
      scenarios: results,
    };

    const reportPath = path.join(opts.outDir, 'visual-report.json');
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
    console.log(`Report written: ${reportPath}`);
    console.log(`Summary: ${report.passedScenarios}/${report.totalScenarios} scenarios passed.`);

    if (!report.passed) {
      process.exitCode = 1;
    }
  } finally {
    cdp?.close();
    proc.kill('SIGTERM');
    await new Promise((r) => {
      const t = setTimeout(() => {
        proc.kill('SIGKILL');
        r();
      }, 2000);
      proc.once('exit', () => {
        clearTimeout(t);
        r();
      });
    });
    server.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
