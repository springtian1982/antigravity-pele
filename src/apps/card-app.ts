/*
 * Pele Diagrams MCP Apps — Inline Card Surface (ui://pele/card.html)
 * SPDX-License-Identifier: MIT
 *
 * ZERO `pele` engine imports (ADR-009: keeps card.html < 350 KiB raw / < 100 KiB gzipped).
 * Guarantees synchronous `<10ms` initial `size-changed` reporting from `structuredContent`
 * dimensions before hydrating oversized (`> 800 KiB`) payloads via `pele_app_get_item`.
 */
import type { McpUiHostContext } from '@modelcontextprotocol/ext-apps/app-with-deps';
import { normalizeThemeMode, type ThemeMode } from '../core/palette.js';
import {
  downloadPngFromElement,
  downloadSvgFromElement,
  wireCopyButtons,
  wireToolbarRovingFallback,
} from '../core/svg-export-client.js';
import type {
  DiagramEntityMap,
  GetItemResponse,
  HeightMode,
  PeleRenderCardStructuredContent,
} from '../mcp/schemas.js';
import {
  applyPeleThemeMode,
  buildThemeSelectOptions,
  callInternalRpc,
  computeCardFrameHeight,
  createInspectorClient,
  createMcpApp,
  DRAG_DEADZONE_PX,
  isRecord,
  PELE_INTERNAL_RPC,
  RpcQueue,
  safeSlugify,
  summarizeHostCapabilities,
  syncHostContext,
  wireToolbarSeparatorWrap,
  type HostCapabilitiesSummary,
  type NodeInspectorFactory,
  type NodeInspectorHandle,
} from './bridge.js';

import { mountNodeInspector } from './node-inspector.js';

export interface CardAppMountOptions {
  inspectorFactory?: NodeInspectorFactory;
  onReady?: (handle: CardAppHandle) => void;
}

export interface CardAppHandle {
  attachInspector(factory: NodeInspectorFactory): void;
  getCapabilities(): HostCapabilitiesSummary;
  destroy(): void;
}

const MIN_SCALE = 0.2;
const MAX_SCALE = 4.0;
const WHEEL_FACTOR = 1.12;
const activeCardHandles = new WeakMap<HTMLElement, CardAppHandle>();

export function mountCardApp(options: CardAppMountOptions = {}): CardAppHandle | null {
  const cardEl = document.getElementById('pele-card');
  const titleEl = document.getElementById('pele-title');
  const badgeEl = document.getElementById('pele-type-badge');
  const toolbarEl = document.getElementById('pele-toolbar');
  const statusEl = document.getElementById('pele-status');
  const workspaceEl = document.getElementById('pele-workspace');
  const stageEl = document.getElementById('pele-stage');
  const panLayerEl = document.getElementById('pele-pan-layer');
  const codeEl = document.getElementById('pele-source-code');
  const skeletonEl = document.getElementById('pele-skeleton');
  const skeletonTextEl = document.getElementById('pele-skeleton-text');
  const inspectorSlotEl = document.getElementById('pele-inspector-bar');
  const themeSelect = document.getElementById('pele-theme-select') as HTMLSelectElement | null;
  const zoomLabelEl = document.getElementById('pele-zoom-label');
  const heightBtn = document.getElementById('pele-height-toggle') as HTMLButtonElement | null;
  const fullscreenBtn = document.getElementById('pele-fullscreen-toggle') as HTMLButtonElement | null;

  if (!cardEl || !workspaceEl || !stageEl || !panLayerEl || !codeEl) {
    return null;
  }

  activeCardHandles.get(cardEl)?.destroy();

  const app = createMcpApp('pele-card', '1.0.0');
  const queue = new RpcQueue(4);
  const listenerAbort = new AbortController();
  const listenerOpts = { signal: listenerAbort.signal };

  let destroyed = false;
  let hostTheme: 'light' | 'dark' | undefined;
  let hostMaxHeight: number | undefined;
  let auxPaneSupported = true;
  let stopThemeObserver: (() => void) | null = null;
  let stopSepObserver: (() => void) | null = null;
  let inspectorHandle: NodeInspectorHandle | null = null;
  let activeInspectorFactory: NodeInspectorFactory | null = null;
  let pendingInspectorFactory: NodeInspectorFactory = options.inspectorFactory ?? mountNodeInspector;
  let lastInspectorActive: boolean | null = null;

  let currentPayload: PeleRenderCardStructuredContent | null = null;
  let currentRenderedItemId: string | null = null;
  let currentEntityMap: DiagramEntityMap | null = null;
  let currentViewMode = cardEl.getAttribute('data-view-mode') || 'diagram';
  let currentHeightMode: HeightMode = 'auto';
  let currentFixedHeight: number | undefined;
  let currentPngScale = 2;
  let currentSlug = 'diagram';
  let currentWidth = 640;
  let currentHeight = 360;

  let scale = 1;
  let panX = 0;
  let panY = 0;
  let activePointerId: number | null = null;
  let pointerStartX = 0;
  let pointerStartY = 0;
  let originPanX = 0;
  let originPanY = 0;
  let didExceedDeadzone = false;

  let statusTimer: ReturnType<typeof setTimeout> | null = null;
  let activeFetchItemId: string | null = null;
  let lastReportedHeaderH = 0;

  const measureFrameChrome = () => {
    const bodyStyle = getComputedStyle(document.body);
    const cardStyle = getComputedStyle(cardEl);
    const bodyPadX =
      (Number.parseFloat(bodyStyle.paddingLeft) || 0) +
      (Number.parseFloat(bodyStyle.paddingRight) || 0);
    const bodyPadY =
      (Number.parseFloat(bodyStyle.paddingTop) || 0) +
      (Number.parseFloat(bodyStyle.paddingBottom) || 0);
    const cardBorderX =
      (Number.parseFloat(cardStyle.borderLeftWidth) || 0) +
      (Number.parseFloat(cardStyle.borderRightWidth) || 0);
    const cardBorderY =
      (Number.parseFloat(cardStyle.borderTopWidth) || 0) +
      (Number.parseFloat(cardStyle.borderBottomWidth) || 0);
    return {
      framePadX: Math.ceil(bodyPadX + cardBorderX),
      framePadY: Math.ceil(bodyPadY + cardBorderY),
    };
  };

  const measureHeaderHeight = () =>
    Math.ceil(cardEl.querySelector('.pele-card-header')?.getBoundingClientRect().height || 44);

  const measureInspectorHeight = () => {
    if (!inspectorSlotEl || inspectorSlotEl.hidden || currentViewMode === 'code') return 0;
    return Math.ceil(inspectorSlotEl.getBoundingClientRect().height);
  };

  const reportSizeIfHeaderChanged = () => {
    if (!currentPayload || destroyed) return;
    if (measureHeaderHeight() !== lastReportedHeaderH) {
      reportSizeNow();
    }
  };

  const announce = (msg: string, tone: 'neutral' | 'ok' | 'error' = 'neutral') => {
    if (!statusEl) return;
    if (statusTimer !== null) clearTimeout(statusTimer);
    statusEl.textContent = msg;
    statusEl.classList.toggle('is-ok', tone === 'ok');
    statusEl.classList.toggle('is-error', tone === 'error');
    reportSizeIfHeaderChanged();
    if (msg) {
      statusTimer = setTimeout(() => {
        statusEl.textContent = '';
        statusEl.classList.remove('is-ok', 'is-error');
        reportSizeIfHeaderChanged();
      }, 2600);
    }
  };

  const getCaps = (): HostCapabilitiesSummary =>
    summarizeHostCapabilities(app.getHostCapabilities(), app.getHostContext(), auxPaneSupported);

  const applyTransform = () => {
    panLayerEl.style.transform = `translate3d(${panX}px, ${panY}px, 0) scale(${scale})`;
    stageEl.style.setProperty('--pele-zoom-scale', String(scale));
    if (zoomLabelEl) zoomLabelEl.textContent = `${Math.round(scale * 100)}%`;
  };

  const fitToStage = () => {
    const sw = stageEl.clientWidth || cardEl.clientWidth || 720;
    const inspectorH = measureInspectorHeight();
    const sh = Math.max(120, (stageEl.clientHeight || 360) - inspectorH);
    const pad = 20;
    const fitW = (sw - pad) / Math.max(1, currentWidth);
    const fitH = (sh - pad) / Math.max(1, currentHeight);
    scale = Math.min(1, Math.max(MIN_SCALE, Math.min(fitW, fitH)));
    panX = Math.round((sw - currentWidth * scale) / 2);
    panY = Math.round(Math.max(10, (sh - currentHeight * scale) / 2));
    applyTransform();
  };

  const zoomAt = (factor: number, clientX?: number, clientY?: number) => {
    const nextScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale * factor));
    if (Math.abs(nextScale - scale) < 0.001) return;
    const rect = stageEl.getBoundingClientRect();
    const anchorX = clientX !== undefined ? clientX - rect.left : rect.width / 2;
    const anchorY = clientY !== undefined ? clientY - rect.top : rect.height / 2;
    const ratio = nextScale / scale;
    panX = anchorX - (anchorX - panX) * ratio;
    panY = anchorY - (anchorY - panY) * ratio;
    scale = nextScale;
    applyTransform();
  };

  const reportSizeNow = (widthPx?: number) => {
    const headerH = measureHeaderHeight();
    const inspectorH = measureInspectorHeight();
    const { framePadX, framePadY } = measureFrameChrome();
    const cw = Math.max(280, Math.round(widthPx || cardEl.clientWidth || 720));
    lastReportedHeaderH = headerH;
    const sizing = computeCardFrameHeight({
      diagramWidth: currentWidth,
      diagramHeight: currentHeight,
      containerWidth: cw,
      heightMode: currentHeightMode,
      fixedHeight: currentFixedHeight,
      payloadMaxHeight: currentPayload?.maxHeight,
      hostMaxHeight,
      headerHeight: headerH,
      chromeHeight: framePadY + inspectorH,
    });
    workspaceEl.style.height = `${sizing.canvasHeight + inspectorH}px`;
    void app.sendSizeChanged({ width: cw + framePadX, height: sizing.totalHeight });
  };

  const setTheme = (rawTheme: string, persist = false) => {
    const applied = applyPeleThemeMode(cardEl, rawTheme, stopThemeObserver, hostTheme);
    stopThemeObserver = applied.stopObserver;
    if (themeSelect && themeSelect.value !== applied.mode) {
      themeSelect.value = applied.mode;
    }
    if (persist && getCaps().canServerTools) {
      void callInternalRpc(app, queue, PELE_INTERNAL_RPC.setPref, { theme: applied.mode }, 'pref:theme');
    }
  };

  const mapEntityMapWithSourceFile = (
    entityMap: DiagramEntityMap | undefined,
    sourceFile: string | undefined,
    blockIndex: number | undefined
  ): DiagramEntityMap | null => {
    if (!entityMap) return null;
    return {
      ...entityMap,
      filePath: entityMap.filePath ?? sourceFile,
      blockIndex: entityMap.blockIndex ?? blockIndex,
    };
  };

  const syncInspectorVisibility = (force = false) => {
    const hasEntities = Boolean(currentEntityMap && currentEntityMap.entities.length > 0);
    const active = currentViewMode !== 'code' && hasEntities;
    cardEl.classList.toggle('has-inspector', active);
    if (inspectorHandle && (force || active !== lastInspectorActive)) {
      lastInspectorActive = active;
      inspectorHandle.setEnabled(active);
      if (currentPayload) reportSizeNow();
    }
  };

  const mountOrUpdateInspector = (forceRecreate = false) => {
    if (destroyed || !inspectorSlotEl) return;
    if (inspectorHandle && (forceRecreate || activeInspectorFactory !== pendingInspectorFactory)) {
      inspectorHandle.destroy();
      inspectorHandle = null;
      activeInspectorFactory = null;
      lastInspectorActive = null;
    }
    if (!inspectorHandle) {
      activeInspectorFactory = pendingInspectorFactory;
      lastInspectorActive = null;
      inspectorHandle = activeInspectorFactory({
        app: createInspectorClient(app, () => {
          if (destroyed) return;
          auxPaneSupported = false;
          inspectorHandle?.updateCapabilities(getCaps());
        }),
        overlayMount: inspectorSlotEl,
        stageEl,
        getSvg: () => panLayerEl.querySelector('svg'),
        getEntityMap: () => currentEntityMap,
        getCapabilities: getCaps,
        onStatus: (msg) => announce(msg),
        onSelectionChange: () => {
          if (!destroyed && currentPayload) reportSizeNow();
        },
        enabled: currentViewMode !== 'code',
        dragThresholdPx: DRAG_DEADZONE_PX,
      });
    }
    inspectorHandle.updateCapabilities(getCaps());
    inspectorHandle.updateEntityMap(currentEntityMap);
    syncInspectorVisibility(false);
  };

  const showError = (msg: string) => {
    if (skeletonEl) skeletonEl.hidden = true;
    currentEntityMap = null;
    currentRenderedItemId = null;
    inspectorHandle?.clearSelection();
    mountOrUpdateInspector();
    const errDiv = document.createElement('div');
    errDiv.className = 'pele-card-error';
    errDiv.textContent = msg;
    panLayerEl.replaceChildren(errDiv);
  };

  const applyDiagramContent = (
    svg: string,
    code: string,
    entityMap: DiagramEntityMap | null,
    itemId?: string
  ) => {
    if (destroyed) return;
    if (skeletonEl) skeletonEl.hidden = true;
    if (itemId !== undefined && itemId !== currentRenderedItemId) {
      inspectorHandle?.clearSelection();
      currentRenderedItemId = itemId;
    }
    panLayerEl.innerHTML = svg;
    const svgEl = panLayerEl.querySelector('svg');
    if (svgEl) {
      svgEl.classList.add('pele');
      const vb = svgEl.viewBox?.baseVal;
      if (vb && vb.width > 0 && vb.height > 0) {
        currentWidth = Math.ceil(vb.width);
        currentHeight = Math.ceil(vb.height);
      }
    }
    codeEl.textContent = code;
    currentEntityMap = entityMap;
    mountOrUpdateInspector();
    requestAnimationFrame(() => {
      if (!destroyed) fitToStage();
    });
  };

  const hydrateOversized = async (itemId: string, sourceFile?: string, blockIndex?: number) => {
    if (activeFetchItemId === itemId) return;
    activeFetchItemId = itemId;
    if (skeletonEl) {
      skeletonEl.hidden = false;
      if (skeletonTextEl) skeletonTextEl.textContent = '图表超过 800 KiB，正在从本地缓存加载…';
    }
    const res = await callInternalRpc<GetItemResponse>(
      app,
      queue,
      PELE_INTERNAL_RPC.getItem,
      { itemId, kind: 'blob', includeEntityMap: true },
      `blob:${itemId}`
    );
    if (destroyed || activeFetchItemId !== itemId) return;
    activeFetchItemId = null;

    if (!res.ok || !res.data?.item) {
      showError(`加载大载荷图表失败：${res.ok ? 'Empty payload' : res.message}`);
      announce('加载失败', 'error');
      return;
    }

    const item = res.data.item;
    if (typeof item.width === 'number' && item.width > 0) currentWidth = Math.ceil(item.width);
    if (typeof item.height === 'number' && item.height > 0) currentHeight = Math.ceil(item.height);
    const mapped = mapEntityMapWithSourceFile(item.entityMap, sourceFile ?? item.filePath, blockIndex ?? item.blockIndex);
    applyDiagramContent(item.svg || '', item.code || '', mapped, itemId);
    reportSizeNow();
    announce('已加载完整图表', 'ok');
  };

  const handleToolResultPayload = (raw: unknown) => {
    if (destroyed || !isRecord(raw)) return;
    const payload = raw as unknown as PeleRenderCardStructuredContent;
    if (payload.ok !== true || typeof payload.itemId !== 'string') return;

    currentPayload = payload;
    currentSlug = payload.slug || safeSlugify(payload.title || 'diagram');
    currentWidth = Math.max(1, Math.round(payload.width || 640));
    currentHeight = Math.max(1, Math.round(payload.height || 360));
    currentHeightMode = payload.heightMode || 'auto';
    currentFixedHeight = payload.fixedHeight;

    if (titleEl) {
      const displayTitle = payload.title || 'Mermaid Diagram';
      titleEl.textContent = displayTitle;
      titleEl.title = displayTitle;
      document.title = displayTitle;
    }
    if (badgeEl) {
      badgeEl.textContent = payload.diagramType || payload.mermaidType || 'diagram';
    }
    if (heightBtn) {
      heightBtn.setAttribute('aria-pressed', currentHeightMode === 'auto' ? 'true' : 'false');
    }

    const effectiveTheme: ThemeMode = normalizeThemeMode(payload.theme || 'host');
    setTheme(effectiveTheme, false);

    // CRITICAL: Send initial `size-changed` synchronously (<10ms) BEFORE blob hydration or rAF!
    reportSizeNow();

    if (payload.oversized) {
      currentEntityMap = null;
      inspectorHandle?.clearSelection();
      mountOrUpdateInspector();
      codeEl.textContent = payload.code || '// 正在从本地缓存加载完整源码…';
      void hydrateOversized(payload.itemId, payload.sourceFile, payload.blockIndex);
      return;
    }

    const mapped = mapEntityMapWithSourceFile(
      payload.entityMap,
      payload.sourceFile,
      payload.blockIndex
    );
    applyDiagramContent(payload.svg || '', payload.code || '', mapped, payload.itemId);
  };

  const applyHostCtx = (ctx: McpUiHostContext | undefined) => {
    const synced = syncHostContext(cardEl, ctx);
    if (synced.theme) hostTheme = synced.theme;
    if (synced.maxHeight !== undefined) hostMaxHeight = synced.maxHeight;
    if ((cardEl.getAttribute('data-theme-mode') || 'host') === 'host' && hostTheme) {
      cardEl.setAttribute('data-resolved-theme', hostTheme);
    }
    inspectorHandle?.updateCapabilities(getCaps());
    if (currentPayload) {
      reportSizeNow();
    }
  };

  // Initialize theme select options & a11y helpers
  if (themeSelect) {
    buildThemeSelectOptions(themeSelect, 'host');
  }
  setTheme('host', false);
  if (toolbarEl) {
    wireToolbarRovingFallback(toolbarEl);
    stopSepObserver = wireToolbarSeparatorWrap(toolbarEl);
  }
  wireCopyButtons(statusEl);

  // Wire view toggle buttons
  const viewBtns = Array.from(cardEl.querySelectorAll<HTMLButtonElement>('button[data-view]'));
  for (const btn of viewBtns) {
    btn.addEventListener(
      'click',
      () => {
        const mode = btn.dataset.view;
        if (!mode) return;
        currentViewMode = mode;
        cardEl.setAttribute('data-view-mode', mode);
        viewBtns.forEach((b) =>
          b.setAttribute('aria-pressed', b.dataset.view === mode ? 'true' : 'false')
        );
        syncInspectorVisibility(false);
        requestAnimationFrame(() => {
          if (!destroyed && mode !== 'code') fitToStage();
        });
      },
      listenerOpts
    );
  }

  themeSelect?.addEventListener(
    'change',
    () => {
      const mode = normalizeThemeMode(themeSelect.value);
      setTheme(mode, true);
      const label = themeSelect.selectedOptions[0]?.textContent || mode;
      announce(`配色：${label}`);
    },
    listenerOpts
  );

  document.getElementById('pele-zoom-in')?.addEventListener('click', () => zoomAt(1.2), listenerOpts);
  document.getElementById('pele-zoom-out')?.addEventListener('click', () => zoomAt(1 / 1.2), listenerOpts);
  document.getElementById('pele-zoom-reset')?.addEventListener('click', () => fitToStage(), listenerOpts);

  heightBtn?.addEventListener(
    'click',
    () => {
      currentHeightMode = currentHeightMode === 'auto' ? 'compact' : 'auto';
      heightBtn.setAttribute('aria-pressed', currentHeightMode === 'auto' ? 'true' : 'false');
      reportSizeNow();
      requestAnimationFrame(() => {
        if (!destroyed) fitToStage();
      });
      announce(currentHeightMode === 'auto' ? '已切至自适应高度' : '已切至紧凑高度');
    },
    listenerOpts
  );

  fullscreenBtn?.addEventListener(
    'click',
    async () => {
      try {
        if (document.fullscreenElement === cardEl) {
          await document.exitFullscreen();
        } else if (typeof cardEl.requestFullscreen === 'function') {
          await cardEl.requestFullscreen();
        } else {
          throw new Error('Fullscreen unsupported');
        }
      } catch {
        announce('当前宿主限制内联全屏，请打开右侧 Pele Studio 工作台查看', 'neutral');
      }
    },
    listenerOpts
  );

  document.addEventListener(
    'fullscreenchange',
    () => {
      const isFs = document.fullscreenElement === cardEl;
      fullscreenBtn?.setAttribute('aria-pressed', isFs ? 'true' : 'false');
      requestAnimationFrame(() => {
        if (!destroyed) fitToStage();
      });
    },
    listenerOpts
  );

  document.getElementById('pele-export-svg')?.addEventListener(
    'click',
    () => {
      const svg = panLayerEl.querySelector('svg');
      if (!svg) return;
      downloadSvgFromElement(svg, cardEl, currentSlug, true);
      announce('SVG 已导出', 'ok');
    },
    listenerOpts
  );

  document.getElementById('pele-export-png')?.addEventListener(
    'click',
    () => {
      const svg = panLayerEl.querySelector('svg');
      if (!svg) return;
      void downloadPngFromElement(svg, cardEl, currentSlug, currentPngScale, true)
        .then(() => announce(`PNG (${currentPngScale}x) 已导出`, 'ok'))
        .catch(() => announce('PNG 导出失败', 'error'));
    },
    listenerOpts
  );

  // Ctrl/Cmd + Wheel cursor-anchored zoom
  stageEl.addEventListener(
    'wheel',
    (event) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      zoomAt(event.deltaY < 0 ? WHEEL_FACTOR : 1 / WHEEL_FACTOR, event.clientX, event.clientY);
    },
    { passive: false, signal: listenerAbort.signal }
  );

  // Drag pan with 5px deadzone so node-inspector clicks never misfire
  stageEl.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== 0) return;
      if (inspectorSlotEl && event.target instanceof Node && inspectorSlotEl.contains(event.target)) {
        return;
      }
      activePointerId = event.pointerId;
      pointerStartX = event.clientX;
      pointerStartY = event.clientY;
      originPanX = panX;
      originPanY = panY;
      didExceedDeadzone = false;
    },
    listenerOpts
  );

  stageEl.addEventListener(
    'pointermove',
    (event) => {
      if (activePointerId !== event.pointerId) return;
      const dx = event.clientX - pointerStartX;
      const dy = event.clientY - pointerStartY;
      if (!didExceedDeadzone) {
        if (Math.hypot(dx, dy) <= DRAG_DEADZONE_PX) return;
        didExceedDeadzone = true;
        stageEl.setPointerCapture(event.pointerId);
        stageEl.classList.add('is-dragging');
      }
      panX = originPanX + dx;
      panY = originPanY + dy;
      applyTransform();
    },
    listenerOpts
  );

  const endDrag = (event: PointerEvent) => {
    if (activePointerId !== event.pointerId) return;
    if (didExceedDeadzone && stageEl.hasPointerCapture(event.pointerId)) {
      stageEl.releasePointerCapture(event.pointerId);
    }
    activePointerId = null;
    stageEl.classList.remove('is-dragging');
  };
  stageEl.addEventListener('pointerup', endDrag, listenerOpts);
  stageEl.addEventListener('pointercancel', endDrag, listenerOpts);

  // Register listeners via non-deprecated addEventListener BEFORE app.connect() (ADR-009)!
  app.addEventListener('toolinput', (params) => {
    if (destroyed) return;
    const args = isRecord(params.arguments) ? params.arguments : undefined;
    const pendingTitle = typeof args?.title === 'string' && args.title.trim() ? args.title.trim() : undefined;
    if (pendingTitle && titleEl) {
      titleEl.textContent = pendingTitle;
      titleEl.title = pendingTitle;
    }
    if (skeletonEl && !currentPayload) {
      skeletonEl.hidden = false;
      if (skeletonTextEl) skeletonTextEl.textContent = '正在渲染图表…';
    }
  });

  app.addEventListener('toolresult', (result) => {
    if (destroyed) return;
    if (result.isError) {
      showError('图表渲染失败，请检查 Mermaid 语法。');
      return;
    }
    handleToolResultPayload(result.structuredContent);
  });

  app.addEventListener('toolcancelled', () => {
    if (destroyed) return;
    if (skeletonEl) skeletonEl.hidden = true;
    announce('渲染已取消');
  });

  app.addEventListener('hostcontextchanged', (ctx) => {
    if (destroyed) return;
    applyHostCtx(ctx);
  });

  void app
    .connect()
    .then(() => {
      if (destroyed) return;
      applyHostCtx(app.getHostContext());
      mountOrUpdateInspector();
    })
    .catch((err) => {
      if (destroyed) return;
      announce(err instanceof Error ? err.message : '宿主连接失败', 'error');
    });

  const handle: CardAppHandle = {
    attachInspector(factory: NodeInspectorFactory) {
      if (destroyed) return;
      pendingInspectorFactory = factory;
      mountOrUpdateInspector(true);
    },
    getCapabilities: getCaps,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      listenerAbort.abort();
      stopThemeObserver?.();
      stopSepObserver?.();
      inspectorHandle?.destroy();
      inspectorHandle = null;
      activeInspectorFactory = null;
      lastInspectorActive = null;
      cardEl.classList.remove('has-inspector');
      if (statusTimer !== null) clearTimeout(statusTimer);
      if (activeCardHandles.get(cardEl) === handle) {
        activeCardHandles.delete(cardEl);
      }
    },
  };

  activeCardHandles.set(cardEl, handle);
  options.onReady?.(handle);
  return handle;
}

if (typeof document !== 'undefined' && document.getElementById('pele-card')) {
  mountCardApp();
}
