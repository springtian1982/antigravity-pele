import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { buildInteractiveThemeCss, normalizeThemeMode } from '../core/palette.js';
import { fromFileUri, toFileUri } from '../core/platform.js';
import { renderDiagram, validateDiagram } from '../core/renderer.js';
import {
  buildWorkspaceStateSnapshot,
  collectAllowedRoots,
  saveDiagramWithFourGates,
} from './studio-ops.js';

export interface StandaloneServerOptions {
  targetPath?: string;
  port?: number;
  watch?: boolean;
  assetsDir?: string;
}

export interface StandaloneServerHandle {
  url: string;
  port: number;
  token: string;
  close: () => Promise<void>;
}

export const MAX_PREVIEW_BODY_BYTES = 10 * 1024 * 1024; // 10 MiB

function isValidToken(provided: unknown, expected: string): boolean {
  if (typeof provided !== 'string' || !provided) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function getHeaderString(value: string | string[] | undefined): string | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && value.length > 0) return value[0];
  return undefined;
}

function extractRequestToken(req: http.IncomingMessage, reqUrl: URL): string | undefined {
  const primary = getHeaderString(req.headers['x-pele-preview-token']);
  if (primary !== undefined) return primary;
  const legacy = getHeaderString(req.headers['x-sidecar-token']);
  if (legacy !== undefined) return legacy;
  return reqUrl.searchParams.get('token') ?? undefined;
}

function parseWorkspaceQuery(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry) => {
      try {
        return fromFileUri(entry);
      } catch {
        return path.resolve(entry);
      }
    });
}

function sendJson(
  res: http.ServerResponse,
  status: number,
  payload: unknown,
  extraHeaders: Record<string, string> = {}
): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(JSON.stringify(payload));
}

function readJsonBodyWithLimit(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  maxBytes: number,
  onReady: (rawBody: string) => void
): void {
  let totalBytes = 0;
  let rejected = false;
  const chunks: Buffer[] = [];

  req.on('data', (chunk: Buffer | string) => {
    if (rejected) return;
    const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
    totalBytes += buf.length;
    if (totalBytes > maxBytes) {
      rejected = true;
      chunks.length = 0;
      sendJson(
        res,
        413,
        {
          schemaVersion: 1,
          ok: false,
          code: 'INVALID_INPUT',
          status: 413,
          error: `Request body exceeds ${maxBytes} bytes limit.`,
        },
        { Connection: 'close' }
      );
      req.resume();
      return;
    }
    chunks.push(buf);
  });

  req.on('end', () => {
    if (rejected) return;
    onReady(Buffer.concat(chunks).toString('utf8'));
  });
}

function loadExplicitAssets(assetsDir?: string): {
  indexHtml: string;
  stylesCss: string;
  uiJs: string;
} | null {
  if (!assetsDir) return null;
  const indexPath = path.join(assetsDir, 'index.html');
  const stylesPath = path.join(assetsDir, 'styles.css');
  const uiPath = path.join(assetsDir, 'dist', 'ui.js');
  if (!fs.existsSync(indexPath) || !fs.existsSync(stylesPath) || !fs.existsSync(uiPath)) {
    return null;
  }
  return {
    indexHtml: fs.readFileSync(indexPath, 'utf8'),
    stylesCss: fs.readFileSync(stylesPath, 'utf8'),
    uiJs: fs.readFileSync(uiPath, 'utf8'),
  };
}

function buildBuiltinIndexHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <title>Pele Studio — Local Preview</title>
  <link rel="stylesheet" href="/styles.css">
</head>
<body class="pele-preview-body">
  <div id="pele-preview-app" class="pele-preview" data-theme-mode="flexoki">
    <header class="pp-header">
      <div class="pp-brand">
        <strong class="pp-title">Pele Studio</strong>
        <span class="pp-badge" id="pp-active-type">preview</span>
      </div>
      <div role="toolbar" aria-label="Preview controls" class="pp-toolbar">
        <select id="pp-theme" class="pp-select" aria-label="Color theme">
          <optgroup label="Flexoki">
            <option value="flexoki">Flexoki (Auto)</option>
            <option value="flexoki-light">Flexoki (Light)</option>
            <option value="flexoki-dark">Flexoki (Dark)</option>
          </optgroup>
          <optgroup label="Government Clean">
            <option value="gov-light">Gov (Light)</option>
            <option value="gov">Gov (Auto)</option>
            <option value="gov-dark">Gov (Dark)</option>
          </optgroup>
          <optgroup label="GitHub Primer">
            <option value="github">GitHub (Auto)</option>
            <option value="github-light">GitHub (Light)</option>
            <option value="github-dark">GitHub (Dark)</option>
          </optgroup>
          <option value="print-mono">Print Mono</option>
          <option value="host">Host</option>
        </select>
        <button type="button" id="pp-refresh" class="pp-btn">Refresh</button>
        <button type="button" id="pp-save" class="pp-btn pp-btn-primary" disabled>Save</button>
      </div>
      <span id="pp-status" class="pp-status" role="status" aria-live="polite">Ready</span>
    </header>
    <main class="pp-layout">
      <aside class="pp-sidebar" aria-label="Diagrams">
        <div class="pp-sidebar-head">Diagrams</div>
        <ul id="pp-item-list" class="pp-item-list"></ul>
      </aside>
      <section class="pp-editor-pane">
        <div id="pp-conflict" class="pp-conflict" hidden>
          <span id="pp-conflict-msg">File changed on disk.</span>
          <button type="button" id="pp-load-disk" class="pp-btn">Reload Disk Version</button>
        </div>
        <textarea id="pp-editor" class="pp-editor" spellcheck="false" aria-label="Diagram source"></textarea>
        <pre id="pp-error" class="pp-error" hidden></pre>
      </section>
      <section class="pp-stage-pane" aria-label="Diagram preview">
        <div id="pp-stage" class="pp-stage"></div>
      </section>
    </main>
  </div>
  <script src="/preload.js"></script>
  <script src="/ui.js"></script>
</body>
</html>`;
}

function buildBuiltinStylesCss(): string {
  const themeCss = buildInteractiveThemeCss('.pele-preview');
  return `${themeCss}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  height: 100%;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  font-size: 13px;
  line-height: 1.45;
}
.pele-preview {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--pele-bg);
  color: var(--pele-fg);
}
.pp-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 14px;
  background: var(--pele-surface);
  border-bottom: 1px solid var(--pele-border);
  flex-wrap: wrap;
}
.pp-brand {
  display: flex;
  align-items: center;
  gap: 8px;
}
.pp-title {
  font-size: 14px;
  font-weight: 600;
}
.pp-badge {
  font-size: 12px;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--pele-border);
  background: var(--pele-surface-alt);
  color: var(--pele-accent);
}
.pp-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
}
.pp-select, .pp-btn {
  font-size: 12px;
  padding: 5px 10px;
  border-radius: 6px;
  border: 1px solid var(--pele-border);
  background: var(--pele-bg);
  color: var(--pele-fg);
  cursor: pointer;
}
.pp-btn-primary {
  background: var(--pele-accent);
  border-color: var(--pele-accent);
  color: var(--pele-fg-on-dark);
}
.pp-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.pp-status {
  font-size: 12px;
  color: var(--pele-muted);
}
.pp-layout {
  display: grid;
  grid-template-columns: 240px 1fr 1.25fr;
  flex: 1;
  min-height: 0;
}
.pp-sidebar {
  border-right: 1px solid var(--pele-border);
  background: var(--pele-surface);
  overflow: auto;
}
.pp-sidebar-head {
  padding: 8px 12px;
  font-size: 12px;
  font-weight: 600;
  color: var(--pele-muted);
  border-bottom: 1px solid var(--pele-border);
}
.pp-item-list {
  list-style: none;
  margin: 0;
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.pp-item-btn {
  width: 100%;
  text-align: left;
  padding: 8px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--pele-fg);
  cursor: pointer;
  font-size: 12px;
}
.pp-item-btn.is-active {
  background: var(--pele-surface-alt);
  border-color: var(--pele-accent);
}
.pp-item-sub {
  display: block;
  font-size: 12px;
  color: var(--pele-muted);
  margin-top: 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pp-editor-pane {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-right: 1px solid var(--pele-border);
}
.pp-conflict {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  font-size: 12px;
  color: var(--pele-critical);
  background: var(--pele-surface-alt);
  border-bottom: 1px solid var(--pele-border);
}
.pp-editor {
  flex: 1;
  width: 100%;
  border: 0;
  padding: 12px;
  resize: none;
  outline: none;
  background: var(--pele-bg);
  color: var(--pele-fg);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 13px;
  line-height: 1.5;
}
.pp-error {
  margin: 0;
  padding: 8px 12px;
  font-size: 12px;
  color: var(--pele-critical);
  background: var(--pele-surface);
  border-top: 1px solid var(--pele-border);
  white-space: pre-wrap;
}
.pp-stage-pane {
  overflow: auto;
  padding: 16px;
  background: var(--pele-bg);
}
.pp-stage svg.pele {
  max-width: 100%;
  height: auto;
  display: block;
}
@media (max-width: 900px) {
  .pp-layout {
    grid-template-columns: 1fr;
    grid-template-rows: auto 240px 1fr;
  }
  .pp-sidebar, .pp-editor-pane {
    border-right: none;
    border-bottom: 1px solid var(--pele-border);
  }
}
`;
}

function buildBuiltinUiJs(): string {
  return `(function () {
  const root = document.getElementById('pele-preview-app');
  const listEl = document.getElementById('pp-item-list');
  const editorEl = document.getElementById('pp-editor');
  const stageEl = document.getElementById('pp-stage');
  const errorEl = document.getElementById('pp-error');
  const statusEl = document.getElementById('pp-status');
  const badgeEl = document.getElementById('pp-active-type');
  const themeEl = document.getElementById('pp-theme');
  const refreshEl = document.getElementById('pp-refresh');
  const saveEl = document.getElementById('pp-save');
  const conflictEl = document.getElementById('pp-conflict');
  const conflictMsgEl = document.getElementById('pp-conflict-msg');
  const loadDiskEl = document.getElementById('pp-load-disk');

  const api = window.pelePreview || window.sidecar;
  let items = [];
  let activeItem = null;
  let lastEtag = '';
  let dirty = false;
  let renderTimer = null;
  let pendingDisk = null;

  function setStatus(text) {
    statusEl.textContent = text;
  }

  function updateSaveButton() {
    saveEl.disabled = !(activeItem && activeItem.canSave && dirty);
  }

  function renderList() {
    listEl.textContent = '';
    for (const item of items) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pp-item-btn' + (activeItem && activeItem.id === item.id ? ' is-active' : '');
      const title = document.createElement('span');
      title.textContent = item.title;
      const sub = document.createElement('span');
      sub.className = 'pp-item-sub';
      sub.textContent = item.subtitle || item.kind;
      btn.appendChild(title);
      btn.appendChild(sub);
      btn.addEventListener('click', function () {
        selectItem(item);
      });
      li.appendChild(btn);
      listEl.appendChild(li);
    }
  }

  async function renderPreview(code) {
    if (!code || !code.trim()) {
      stageEl.textContent = '';
      errorEl.hidden = true;
      return;
    }
    try {
      const res = await api.fetch('/api/render', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, theme: themeEl.value }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        errorEl.textContent = data.error || 'Render error';
        errorEl.hidden = false;
        return;
      }
      errorEl.hidden = true;
      stageEl.innerHTML = data.svg;
      badgeEl.textContent = data.diagramType || 'diagram';
    } catch (err) {
      errorEl.textContent = String(err);
      errorEl.hidden = false;
    }
  }

  function selectItem(item) {
    activeItem = item;
    dirty = false;
    pendingDisk = null;
    conflictEl.hidden = true;
    editorEl.value = item.code || '';
    updateSaveButton();
    renderList();
    renderPreview(editorEl.value);
  }

  async function fetchState(force) {
    const query = force || !lastEtag ? '' : '?etag=' + encodeURIComponent(lastEtag);
    try {
      const res = await api.fetch('/api/state' + query);
      const data = await res.json();
      if (!res.ok) return;
      lastEtag = data.etag || '';
      if (data.unchanged) return;
      items = Array.isArray(data.items) ? data.items : [];
      if (!activeItem && items.length > 0) {
        const focused = items.find(function (i) { return i.id === data.focusedId; }) || items[0];
        selectItem(focused);
      } else if (activeItem) {
        const refreshed = items.find(function (i) { return i.id === activeItem.id; });
        if (refreshed && !dirty) {
          activeItem = refreshed;
          editorEl.value = refreshed.code || '';
          renderPreview(editorEl.value);
        }
        renderList();
      } else {
        renderList();
        setStatus('No diagrams found');
      }
    } catch (err) {
      setStatus('State refresh error: ' + String(err));
    }
  }

  async function saveActive() {
    if (!activeItem || !activeItem.canSave) return;
    setStatus('Saving...');
    try {
      const res = await api.fetch('/api/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: activeItem.kind,
          filePath: activeItem.filePath,
          blockIndex: activeItem.blockIndex,
          expectedHash: activeItem.sourceHash,
          newCode: editorEl.value,
          title: activeItem.title,
          theme: themeEl.value,
        }),
      });
      const data = await res.json();
      if (res.status === 409) {
        pendingDisk = { hash: data.diskHash, code: data.diskCode };
        conflictMsgEl.textContent = 'Conflict on disk (hash ' + (data.diskHash || 'unknown') + ').';
        conflictEl.hidden = false;
        setStatus('Conflict detected');
        return;
      }
      if (!res.ok || !data.ok) {
        errorEl.textContent = data.error || 'Save failed';
        errorEl.hidden = false;
        setStatus('Save failed');
        return;
      }
      activeItem.sourceHash = data.updatedHash;
      activeItem.code = editorEl.value;
      dirty = false;
      pendingDisk = null;
      conflictEl.hidden = true;
      errorEl.hidden = true;
      updateSaveButton();
      setStatus('Saved (' + data.updatedHash + ')');
      fetchState(true);
    } catch (err) {
      setStatus('Save error: ' + String(err));
    }
  }

  editorEl.addEventListener('input', function () {
    dirty = true;
    updateSaveButton();
    clearTimeout(renderTimer);
    renderTimer = setTimeout(function () {
      renderPreview(editorEl.value);
    }, 150);
  });

  themeEl.addEventListener('change', function () {
    root.setAttribute('data-theme-mode', themeEl.value);
    renderPreview(editorEl.value);
  });

  refreshEl.addEventListener('click', function () {
    fetchState(true);
  });

  saveEl.addEventListener('click', saveActive);

  loadDiskEl.addEventListener('click', function () {
    if (!pendingDisk || !activeItem) return;
    if (typeof pendingDisk.code === 'string') editorEl.value = pendingDisk.code;
    if (typeof pendingDisk.hash === 'string') activeItem.sourceHash = pendingDisk.hash;
    dirty = false;
    pendingDisk = null;
    conflictEl.hidden = true;
    updateSaveButton();
    renderPreview(editorEl.value);
    setStatus('Loaded disk version');
  });

  window.addEventListener('keydown', function (ev) {
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
      ev.preventDefault();
      if (!saveEl.disabled) saveActive();
    }
  });

  fetchState(true);
  setInterval(function () {
    fetchState(false);
  }, 1500);
})();`;
}

export async function startStandalonePreviewServer(
  options: StandaloneServerOptions = {}
): Promise<StandaloneServerHandle> {
  const token = crypto.randomBytes(24).toString('hex');
  const targetAbs = options.targetPath ? path.resolve(options.targetPath) : process.cwd();
  const targetUri = toFileUri(targetAbs);
  let watchBump = 0;

  const watchers: fs.FSWatcher[] = [];
  if (options.watch !== false && fs.existsSync(targetAbs)) {
    let timer: NodeJS.Timeout | undefined;
    try {
      const watcher = fs.watch(
        targetAbs,
        { recursive: process.platform === 'win32' || process.platform === 'darwin' },
        () => {
          clearTimeout(timer);
          timer = setTimeout(() => {
            watchBump += 1;
          }, 120);
        }
      );
      watcher.on('error', () => {});
      watchers.push(watcher);
    } catch {
      // Non-fatal if fs.watch is unsupported on the host filesystem
    }
  }

  const preloadJs = `(function() {
  const TOKEN = ${JSON.stringify(token)};
  const INITIAL_URIS = [${JSON.stringify(targetUri)}];
  const client = {
    conversationId: '',
    fetch(url, init) {
      const opts = Object.assign({}, init || {});
      const headers = new Headers(opts.headers || {});
      headers.set('x-pele-preview-token', TOKEN);
      opts.headers = headers;
      return window.fetch(url, opts);
    },
    onWorkspaceChange(cb) {
      if (typeof cb === 'function') cb(INITIAL_URIS.slice());
      return function() {};
    }
  };
  window.pelePreview = client;
  window.sidecar = client;
})();`;

  const explicitAssets = loadExplicitAssets(options.assetsDir);
  const indexHtml = explicitAssets ? explicitAssets.indexHtml : buildBuiltinIndexHtml();
  const stylesCss = explicitAssets ? explicitAssets.stylesCss : buildBuiltinStylesCss();
  const uiJs = explicitAssets ? explicitAssets.uiJs : buildBuiltinUiJs();

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = reqUrl.pathname;

    if (req.method === 'GET' && pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(indexHtml);
      return;
    }
    if (req.method === 'GET' && pathname === '/preload.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(preloadJs);
      return;
    }
    if (req.method === 'GET' && pathname === '/styles.css') {
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
      res.end(stylesCss);
      return;
    }
    if (req.method === 'GET' && pathname === '/ui.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(uiJs);
      return;
    }

    if (req.method === 'GET' && pathname === '/api/state') {
      const convId = reqUrl.searchParams.get('conversationId') || undefined;
      const ws = parseWorkspaceQuery(reqUrl.searchParams.get('workspaces') || undefined);
      const workspaceRoots = ws.length > 0 ? ws : [targetAbs];
      const clientEtag = reqUrl.searchParams.get('etag') || undefined;
      const snapshot = buildWorkspaceStateSnapshot({
        conversationId: convId,
        workspaceRoots,
        clientEtag,
        watchBump,
      });
      sendJson(res, 200, snapshot);
      return;
    }

    if (req.method === 'POST' && pathname === '/api/render') {
      const provided = extractRequestToken(req, reqUrl);
      if (!isValidToken(provided, token)) {
        sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        return;
      }

      readJsonBodyWithLimit(req, res, MAX_PREVIEW_BODY_BYTES, (rawBody) => {
        try {
          const parsed = rawBody ? (JSON.parse(rawBody) as { code?: unknown; theme?: unknown }) : {};
          const code = typeof parsed.code === 'string' ? parsed.code : '';
          if (!code.trim()) {
            sendJson(res, 400, { ok: false, error: 'code must be a non-empty string' });
            return;
          }
          const validation = validateDiagram(code);
          if (!validation.valid) {
            sendJson(res, 400, {
              ok: false,
              code: 'SYNTAX_ERROR',
              error: validation.diagnostics[0]?.message || 'Diagram syntax error.',
              diagnostics: validation.diagnostics,
            });
            return;
          }
          const theme = normalizeThemeMode(typeof parsed.theme === 'string' ? parsed.theme : undefined);
          const rendered = renderDiagram(code, { theme });
          sendJson(res, 200, {
            ok: true,
            svg: rendered.svg,
            width: rendered.width,
            height: rendered.height,
            diagramType: rendered.type,
            mermaidType: rendered.mermaidType,
          });
        } catch (err) {
          sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
        }
      });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/save') {
      const provided = extractRequestToken(req, reqUrl);
      if (!isValidToken(provided, token)) {
        sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        return;
      }

      readJsonBodyWithLimit(req, res, MAX_PREVIEW_BODY_BYTES, (rawBody) => {
        try {
          const parsed = rawBody
            ? (JSON.parse(rawBody) as {
                kind?: string;
                filePath?: string;
                blockIndex?: number;
                expectedHash?: string;
                newCode?: string;
                title?: string;
                theme?: string;
                conversationId?: string;
                clearDraftKey?: string;
              })
            : {};
          // Keep preview writeback strictly contained inside the launched targetPath (+ brain dir).
          const allowedRoots = collectAllowedRoots([targetAbs], parsed.conversationId);
          const result = saveDiagramWithFourGates(
            {
              filePath: typeof parsed.filePath === 'string' ? parsed.filePath : '',
              blockIndex: typeof parsed.blockIndex === 'number' ? parsed.blockIndex : undefined,
              kind:
                parsed.kind === 'markdown-block' ||
                parsed.kind === 'mmd-file' ||
                parsed.kind === 'card-artifact'
                  ? parsed.kind
                  : undefined,
              expectedHash: typeof parsed.expectedHash === 'string' ? parsed.expectedHash : '',
              newCode: typeof parsed.newCode === 'string' ? parsed.newCode : '',
              title: typeof parsed.title === 'string' ? parsed.title : undefined,
              theme:
                typeof parsed.theme === 'string' ? normalizeThemeMode(parsed.theme) : undefined,
              conversationId:
                typeof parsed.conversationId === 'string' ? parsed.conversationId : undefined,
              clearDraftKey:
                typeof parsed.clearDraftKey === 'string' ? parsed.clearDraftKey : undefined,
            },
            allowedRoots
          );
          if (result.status === 200) watchBump += 1;
          sendJson(res, result.status, result.payload);
        } catch (err) {
          sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
        }
      });
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port ?? 0, '127.0.0.1', () => resolve());
  });

  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return {
    url: `http://127.0.0.1:${port}/`,
    port,
    token,
    close: async () => {
      for (const w of watchers) {
        try {
          w.close();
        } catch {
          // Ignore close errors
        }
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
