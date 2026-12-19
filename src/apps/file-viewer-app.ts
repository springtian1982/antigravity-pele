/*
 * Pele Diagrams MCP Apps — Native .mmd / .mermaid File Viewer (ui://pele/file-viewer.html)
 * SPDX-License-Identifier: MIT
 *
 * Implements DESIGN.md §7.3 refinements:
 * - Reads opaque `antigravity-file://<uuid>/...` via `resources/read` (.text or base64 UTF-8 .blob).
 * - Renders EXACTLY ONE concise permission badge (`可保存` or `只读`).
 * - Single `isDirty` boolean drives both meta-bar dot and Save button `aria-disabled`.
 * - Gates Save strictly on `hostContext["com.google.antigravity/resources"]?.write`.
 */
import type { McpUiHostContext } from '@modelcontextprotocol/ext-apps/app-with-deps';
import { detectType, mount, PeleError, type Mounted } from 'pele';
import { normalizeThemeMode, type ThemeMode } from '../core/palette.js';
import {
  downloadPngFromElement,
  downloadSvgFromElement,
  wireCopyButtons,
  wireToolbarRovingFallback,
} from '../core/svg-export-client.js';
import type { GetItemResponse, SaveDraftResponse, SetPrefResponse } from '../mcp/schemas.js';
import {
  applyPeleThemeMode,
  attachEditorGutter,
  buildThemeSelectOptions,
  callInternalRpc,
  computeDraftKeyHex,
  createMcpApp,
  DraftAutosaveController,
  isRecord,
  openConfirmDiscardDialog,
  PELE_INTERNAL_RPC,
  readOpaqueFileResource,
  RpcQueue,
  safeSlugify,
  summarizeHostCapabilities,
  syncHostContext,
  wireToolbarSeparatorWrap,
  writeOpaqueFileResource,
} from './bridge.js';

export function mountFileViewerApp(): { destroy(): void } | null {
  const viewerEl = document.getElementById('viewer-app');
  const filenameEl = document.getElementById('viewer-filename');
  const typeBadgeEl = document.getElementById('viewer-type-badge');
  const permBadgeEl = document.getElementById('viewer-perm-badge');
  const toolbarEl = document.getElementById('viewer-toolbar');
  const statusEl = document.getElementById('viewer-status');
  const themeSelect = document.getElementById('viewer-theme-select') as HTMLSelectElement | null;
  const zoomLabelEl = document.getElementById('viewer-zoom-label');
  const pngScaleSelect = document.getElementById('viewer-png-scale') as HTMLSelectElement | null;
  const downloadBtn = document.getElementById('viewer-download-mmd') as HTMLButtonElement | null;
  const saveBtn = document.getElementById('viewer-save-btn') as HTMLButtonElement | null;
  const uriEl = document.getElementById('viewer-uri');
  const metaInfoEl = document.getElementById('viewer-meta-info');
  const dirtyEl = document.getElementById('viewer-dirty-indicator');
  const editorEl = document.getElementById('viewer-editor') as HTMLTextAreaElement | null;
  const gutterEl = document.getElementById('viewer-gutter');
  const errorHighlightEl = document.getElementById('viewer-error-highlight');
  const stageEl = document.getElementById('viewer-stage');
  const metricEl = document.getElementById('viewer-metric');
  const statusBarEl = document.getElementById('viewer-status-bar');
  const diagMsgEl = document.getElementById('viewer-diag-msg');
  const diagJumpBtn = document.getElementById('viewer-diag-jump') as HTMLButtonElement | null;
  const statusHintEl = document.getElementById('viewer-status-hint');
  const draftBannerEl = document.getElementById('viewer-draft-banner');
  const draftRestoreBtn = document.getElementById('viewer-draft-restore') as HTMLButtonElement | null;
  const draftDismissBtn = document.getElementById('viewer-draft-dismiss') as HTMLButtonElement | null;
  const discardDialog = document.getElementById('viewer-discard-dialog') as HTMLDialogElement | null;

  if (!viewerEl || !editorEl || !stageEl || !saveBtn || !statusBarEl || !diagMsgEl) {
    return null;
  }

  const app = createMcpApp('pele-file-viewer', '1.0.0');
  const queue = new RpcQueue(4);
  const gutter =
    gutterEl && errorHighlightEl
      ? attachEditorGutter(editorEl, gutterEl, errorHighlightEl)
      : null;

  let hostTheme: 'light' | 'dark' | undefined;
  let canWriteResource = false;
  let activeTheme: ThemeMode = 'host';
  let stopThemeObserver: (() => void) | null = null;
  let stopSepObserver: (() => void) | null = null;
  let mounted: Mounted | null = null;
  let currentUri = '';
  let currentFilename = 'diagram.mmd';
  let savedCode = '';
  let currentEol: 'LF' | 'CRLF' = 'LF';
  let currentErrorLine: number | null = null;
  let pendingDraftCode: string | null = null;
  let statusTimer: ReturnType<typeof setTimeout> | null = null;

  const getCaps = () =>
    summarizeHostCapabilities(app.getHostCapabilities(), app.getHostContext(), false);

  const announce = (msg: string, tone: 'neutral' | 'ok' | 'error' = 'neutral') => {
    if (!statusEl) return;
    if (statusTimer !== null) clearTimeout(statusTimer);
    statusEl.textContent = msg;
    statusEl.classList.toggle('is-ok', tone === 'ok');
    statusEl.classList.toggle('is-error', tone === 'error');
    if (msg) {
      statusTimer = setTimeout(() => {
        statusEl.textContent = '';
        statusEl.classList.remove('is-ok', 'is-error');
      }, 3000);
    }
  };

  const getDraftKey = () => computeDraftKeyHex(`viewer:${currentUri || currentFilename}`);

  const isDirty = () => editorEl.value !== savedCode;

  /** Single permission badge + single dirty state across entire UI (DESIGN.md §7.3 #8). */
  const syncMetaAndSaveUi = () => {
    const dirty = isDirty();
    const lines = Math.max(1, editorEl.value.split('\n').length);

    if (permBadgeEl) {
      permBadgeEl.textContent = canWriteResource ? '可保存' : '只读';
      permBadgeEl.className = canWriteResource
        ? 'pele-badge pele-badge-ok'
        : 'pele-badge pele-badge-muted';
    }
    if (statusHintEl) {
      statusHintEl.textContent = canWriteResource
        ? '已授权写回宿主文件 · 草稿每 300ms 自动同步'
        : '无写回权限时自动降级为只读，仍支持复制、导出与下载 .mmd';
    }
    if (metaInfoEl) {
      metaInfoEl.textContent = `${currentEol} · ${lines} 行`;
    }
    dirtyEl?.classList.toggle('hidden', !dirty);
    saveBtn.setAttribute('aria-disabled', canWriteResource && dirty ? 'false' : 'true');
  };

  const updateZoomLabel = () => {
    if (!zoomLabelEl) return;
    const z = mounted?.zoom?.scale ?? 1;
    zoomLabelEl.textContent = `${Math.round(z * 100)}%`;
  };

  const persistPref = (patch: Record<string, unknown>, key: string) => {
    if (!getCaps().canServerTools) return;
    void callInternalRpc<SetPrefResponse>(app, queue, PELE_INTERNAL_RPC.setPref, patch, `pref:${key}`);
  };

  const draftAutosave = new DraftAutosaveController(async (payload) => {
    if (!getCaps().canServerTools || !currentUri) return null;
    const res = await callInternalRpc<SaveDraftResponse>(
      app,
      queue,
      PELE_INTERNAL_RPC.saveDraft,
      payload as unknown as Record<string, unknown>,
      `draft:${payload.draftKey}`
    );
    return res.ok ? res.data : null;
  });

  const renderDiagramNow = (code: string) => {
    const t0 = performance.now();
    if (!mounted) {
      mounted = mount(stageEl, code, {
        responsive: true,
        padding: 16,
        zoom: { always: true, controls: false, maxScale: 5 },
        onRender: (res) => {
          const dt = Math.max(0.1, performance.now() - t0);
          const detected = detectType(editorEl.value) || res.type;
          if (typeBadgeEl) typeBadgeEl.textContent = detected;
          currentErrorLine = null;
          gutter?.sync(null);
          statusBarEl.className = 'pele-viewer-status-bar is-ok';
          diagMsgEl.textContent = `Ready · Pele 1.13.0 · 语法有效 (${res.width}×${res.height})`;
          if (diagJumpBtn) diagJumpBtn.hidden = true;
          if (metricEl) metricEl.textContent = `${res.width}×${res.height} · ${dt.toFixed(1)}ms`;
          requestAnimationFrame(updateZoomLabel);
        },
        onError: (err) => {
          statusBarEl.className = 'pele-viewer-status-bar is-err';
          if (err instanceof PeleError) {
            const line = err.line > 0 ? err.line : 1;
            const col = err.column > 0 ? err.column : 1;
            currentErrorLine = line;
            gutter?.sync(line);
            diagMsgEl.textContent = `Line ${line}:${col} [${err.code || 'PARSE_ERR'}] ${err.message}`;
            if (diagJumpBtn) {
              diagJumpBtn.textContent = `跳转 L${line}`;
              diagJumpBtn.hidden = false;
            }
          } else {
            currentErrorLine = 1;
            gutter?.sync(1);
            diagMsgEl.textContent = err instanceof Error ? err.message : String(err);
            if (diagJumpBtn) {
              diagJumpBtn.textContent = '跳转 L1';
              diagJumpBtn.hidden = false;
            }
          }
          if (metricEl) metricEl.textContent = 'syntax error';
        },
      });
    } else {
      mounted.update(code);
    }
    updateZoomLabel();
  };

  const applyTheme = (rawMode: string, persist = false) => {
    const applied = applyPeleThemeMode(viewerEl, rawMode, stopThemeObserver, hostTheme);
    stopThemeObserver = applied.stopObserver;
    activeTheme = applied.mode;
    if (themeSelect && themeSelect.value !== applied.mode) {
      themeSelect.value = applied.mode;
    }
    if (persist) persistPref({ theme: applied.mode }, 'theme');
  };

  const checkExistingDraft = async () => {
    if (!getCaps().canServerTools || !currentUri) return;
    const key = getDraftKey();
    const res = await callInternalRpc<GetItemResponse>(
      app,
      queue,
      PELE_INTERNAL_RPC.getItem,
      { itemId: key, kind: 'draft' },
      `draft-read:${key}`
    );
    if (res.ok && res.data?.item?.code && res.data.item.code !== savedCode) {
      pendingDraftCode = res.data.item.code;
      if (draftBannerEl) draftBannerEl.hidden = false;
    }
  };

  const loadFileFromArgs = async (raw: unknown) => {
    if (!isRecord(raw)) return;
    const fileObj = isRecord(raw.file) ? raw.file : raw;
    const uri =
      typeof fileObj.resourceUri === 'string'
        ? fileObj.resourceUri
        : typeof fileObj.uri === 'string'
          ? fileObj.uri
          : '';
    const name =
      typeof fileObj.name === 'string' && fileObj.name.trim()
        ? fileObj.name.trim()
        : uri.split('/').pop() || 'diagram.mmd';

    if (!uri || uri === currentUri) return;

    if (isDirty() && discardDialog) {
      const ok = await openConfirmDiscardDialog(
        discardDialog,
        `当前文件有未保存修改，切换到 ${name} 将放弃当前内容。`
      );
      if (!ok) return;
    }

    currentUri = uri;
    currentFilename = name;
    if (filenameEl) {
      filenameEl.textContent = name;
      filenameEl.title = name;
      document.title = name;
    }
    if (uriEl) uriEl.textContent = uri;

    try {
      const res = await readOpaqueFileResource(app, uri);
      currentEol = res.text.includes('\r\n') ? 'CRLF' : 'LF';
      const normalized = res.text.replace(/\r\n/g, '\n');
      savedCode = normalized;
      editorEl.value = normalized;
      gutter?.sync(null);
      syncMetaAndSaveUi();
      renderDiagramNow(normalized);
      announce(res.encoding === 'blob' ? '已解码加载文件' : '已加载文件', 'ok');
      void checkExistingDraft();
    } catch (err) {
      statusBarEl.className = 'pele-viewer-status-bar is-err';
      diagMsgEl.textContent = `无法读取文件资源：${err instanceof Error ? err.message : String(err)}`;
      announce('读取失败', 'error');
    }
  };

  const applyHostCtx = (ctx: McpUiHostContext | undefined) => {
    const synced = syncHostContext(viewerEl, ctx);
    if (synced.theme) hostTheme = synced.theme;
    canWriteResource = synced.canWriteResource;
    if (activeTheme === 'host' && hostTheme) {
      viewerEl.setAttribute('data-resolved-theme', hostTheme);
    }
    syncMetaAndSaveUi();
  };

  const performSave = async () => {
    if (saveBtn.getAttribute('aria-disabled') === 'true') return;
    if (!currentUri) return;
    announce('正在保存…');
    const textToWrite =
      currentEol === 'CRLF' ? editorEl.value.replace(/\n/g, '\r\n') : editorEl.value;
    const res = await writeOpaqueFileResource(app, currentUri, textToWrite, canWriteResource);
    if (!res.ok) {
      if (res.code === 'METHOD_NOT_FOUND' || res.code === 'UNSUPPORTED') {
        canWriteResource = false;
        syncMetaAndSaveUi();
        announce('宿主不支持直接写回，请使用「复制」或「下载 .mmd」', 'error');
        return;
      }
      announce(`保存失败：${res.message}`, 'error');
      return;
    }
    savedCode = editorEl.value;
    draftAutosave.cancel();
    if (draftBannerEl) draftBannerEl.hidden = true;
    syncMetaAndSaveUi();
    announce('已保存', 'ok');
  };

  // Initialize controls
  if (themeSelect) buildThemeSelectOptions(themeSelect, 'host');
  applyTheme('host', false);
  if (toolbarEl) {
    wireToolbarRovingFallback(toolbarEl);
    stopSepObserver = wireToolbarSeparatorWrap(toolbarEl);
  }
  wireCopyButtons(statusEl);
  syncMetaAndSaveUi();

  const viewButtons = Array.from(viewerEl.querySelectorAll<HTMLButtonElement>('button[data-view]'));
  for (const btn of viewButtons) {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.view;
      if (!mode) return;
      viewerEl.setAttribute('data-view-mode', mode);
      viewButtons.forEach((b) =>
        b.setAttribute('aria-pressed', b.dataset.view === mode ? 'true' : 'false')
      );
      requestAnimationFrame(() => mounted?.refresh());
    });
  }

  themeSelect?.addEventListener('change', () => {
    const mode = normalizeThemeMode(themeSelect.value);
    applyTheme(mode, true);
    const label = themeSelect.selectedOptions[0]?.textContent || mode;
    announce(`配色：${label}`);
  });

  document.getElementById('viewer-zoom-in')?.addEventListener('click', () => {
    mounted?.zoom?.zoomBy(1.2);
    updateZoomLabel();
  });
  document.getElementById('viewer-zoom-out')?.addEventListener('click', () => {
    mounted?.zoom?.zoomBy(1 / 1.2);
    updateZoomLabel();
  });
  document.getElementById('viewer-zoom-reset')?.addEventListener('click', () => {
    mounted?.zoom?.reset();
    updateZoomLabel();
  });

  diagJumpBtn?.addEventListener('click', () => {
    if (currentErrorLine !== null) gutter?.jumpToLine(currentErrorLine);
  });

  draftRestoreBtn?.addEventListener('click', () => {
    if (pendingDraftCode === null) return;
    editorEl.value = pendingDraftCode;
    pendingDraftCode = null;
    if (draftBannerEl) draftBannerEl.hidden = true;
    gutter?.sync(null);
    syncMetaAndSaveUi();
    renderDiagramNow(editorEl.value);
    announce('已恢复草稿', 'ok');
  });

  draftDismissBtn?.addEventListener('click', () => {
    pendingDraftCode = null;
    if (draftBannerEl) draftBannerEl.hidden = true;
    if (getCaps().canServerTools && currentUri) {
      void callInternalRpc<SaveDraftResponse>(
        app,
        queue,
        PELE_INTERNAL_RPC.saveDraft,
        { draftKey: getDraftKey(), code: '', clear: true },
        `draft-clear:${getDraftKey()}`
      );
    }
  });

  editorEl.addEventListener('input', () => {
    gutter?.sync(currentErrorLine);
    syncMetaAndSaveUi();
    renderDiagramNow(editorEl.value);
    if (currentUri) {
      draftAutosave.schedule({
        draftKey: getDraftKey(),
        code: editorEl.value,
        title: currentFilename,
        theme: activeTheme,
      });
    }
  });

  saveBtn.addEventListener('click', () => void performSave());

  downloadBtn?.addEventListener('click', () => {
    const textOut =
      currentEol === 'CRLF' ? editorEl.value.replace(/\n/g, '\r\n') : editorEl.value;
    const blob = new Blob([textOut], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = currentFilename.endsWith('.mmd') || currentFilename.endsWith('.mermaid')
      ? currentFilename
      : `${safeSlugify(currentFilename)}.mmd`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    announce('已下载源码文件', 'ok');
  });

  pngScaleSelect?.addEventListener('change', () => {
    const scale = parseInt(pngScaleSelect.value || '2', 10);
    if (scale === 1 || scale === 2 || scale === 3) {
      persistPref({ pngScale: scale }, 'pngScale');
    }
  });

  document.getElementById('viewer-export-svg')?.addEventListener('click', () => {
    const svg = stageEl.querySelector('svg');
    if (!svg) return;
    const stem = safeSlugify(currentFilename.replace(/\.(mmd|mermaid)$/i, ''));
    downloadSvgFromElement(svg, viewerEl, stem, true);
    announce('SVG 已导出', 'ok');
  });

  document.getElementById('viewer-export-png')?.addEventListener('click', () => {
    const svg = stageEl.querySelector('svg');
    if (!svg) return;
    const scale = parseInt(pngScaleSelect?.value || '2', 10) || 2;
    const stem = safeSlugify(currentFilename.replace(/\.(mmd|mermaid)$/i, ''));
    void downloadPngFromElement(svg, viewerEl, stem, scale, true)
      .then(() => announce(`PNG (${scale}x) 已导出`, 'ok'))
      .catch(() => announce('PNG 导出失败', 'error'));
  });

  const onVisChange = () => {
    if (document.visibilityState === 'hidden') {
      void draftAutosave.flush();
    }
  };
  document.addEventListener('visibilitychange', onVisChange);

  // Register listeners BEFORE app.connect()
  app.addEventListener('toolinput', (params) => {
    void loadFileFromArgs(params.arguments);
  });

  app.addEventListener('toolresult', (result) => {
    if (result.isError) return;
    void loadFileFromArgs(result.structuredContent);
  });

  app.addEventListener('hostcontextchanged', (ctx) => {
    applyHostCtx(ctx);
  });

  void app
    .connect()
    .then(() => {
      applyHostCtx(app.getHostContext());
    })
    .catch((err) => {
      announce(err instanceof Error ? err.message : '宿主连接失败', 'error');
    });

  return {
    destroy() {
      draftAutosave.dispose();
      stopThemeObserver?.();
      stopSepObserver?.();
      document.removeEventListener('visibilitychange', onVisChange);
      if (statusTimer !== null) clearTimeout(statusTimer);
    },
  };
}

if (typeof document !== 'undefined' && document.getElementById('viewer-app')) {
  mountFileViewerApp();
}
