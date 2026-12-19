#!/usr/bin/env node
/*
 * Pele Diagrams MCP Apps — Headless Chromium CDP Visual Verification Harness (D6 Gate)
 * SPDX-License-Identifier: MIT
 *
 * Pure Node 24 native WebSocket + fetch CDP driver (zero extra npm dependencies).
 * Serves `dist/ui/` with strict production CSP headers (`default-src 'none'`) and
 * captures all 8 Retina (2x) verification screenshots + computed-style audit report.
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

  const targetUrl = `${baseUrl}/harness.html?${spec.query}`;
  await cdp.send('Page.navigate', { url: targetUrl });
  await waitForPageReady(cdp);

  const extra = spec.interact ? await spec.interact(cdp) : {};
  if (spec.interact) {
    await cdp.evalJson(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 180))))`);
  }

  const domAudit = await auditIframes(cdp);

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
