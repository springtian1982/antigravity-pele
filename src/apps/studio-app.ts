/*
 * Pele Diagrams MCP Apps — Pele Studio Workbench (ui://pele/studio.html)
 * SPDX-License-Identifier: MIT
 *
 * Full feature parity with legacy ui-client.ts plus:
 * - Zero client-side browser persistence; zero 2s blind polling.
 * - ETag-aware `pele_app_get_state` + 300ms debounced `pele_app_save_draft`.
 * - Native `<dialog>` for 409 HASH_CONFLICT & dirty discard confirmation.
 * - 40px synchronized line-number gutter + error highlight + pinned Jump button.
 * - Capability-gated `#pele-inspector-bar` slot (zero dead buttons on global view).
 */
import type { McpUiHostContext } from '@modelcontextprotocol/ext-apps/app-with-deps';
import { detectType, mount, PeleError, type Mounted } from 'pele';
import { extractDiagramEntityMap } from '../core/node-map.js';
import { normalizeThemeMode, type ThemeMode } from '../core/palette.js';
import {
  downloadPngFromElement,
  downloadSvgFromElement,
  wireCopyButtons,
  wireToolbarRovingFallback,
} from '../core/svg-export-client.js';
import type {
  DiagramEntityMap,
  DraftSummary,
  GetItemResponse,
  GetStateResponse,
  PeleOpenStudioStructuredContent,
  SaveBlockResponse,
  SaveDraftResponse,
  SetPrefResponse,
  StudioTreeItem,
} from '../mcp/schemas.js';
import {
  applyPeleThemeMode,
  attachEditorGutter,
  buildThemeSelectOptions,
  callInternalRpc,
  computeDraftKeyHex,
  createInspectorClient,
  createMcpApp,
  DRAG_DEADZONE_PX,
  DraftAutosaveController,
  isRecord,
  openConfirmDiscardDialog,
  openHashConflictDialog,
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

export interface StudioAppMountOptions {
  inspectorFactory?: NodeInspectorFactory;
  onReady?: (handle: StudioAppHandle) => void;
}

export interface StudioAppHandle {
  attachInspector(factory: NodeInspectorFactory): void;
  getCapabilities(): HostCapabilitiesSummary;
  destroy(): void;
}

const TEMPLATES: Readonly<Record<string, string>> = {
  swimlane: `swimlane-beta LR
  subgraph User
    A[发起需求] --> B[审阅卡片]
  end
  subgraph Agent
    A --> C[Pele 渲染]
    C --> B
  end`,
  agentflow: `agentflow-beta
  prompt[User Prompt] --> planner[Orchestrator]
  planner --> mcp[pele-diagrams MCP]
  mcp --> card[ui://pele/card.html]`,
  gantt: `gantt
  title Pele Diagrams 研发里程碑
  dateFormat YYYY-MM-DD
  section 内核
    Flexoki 主题引擎 :done, a1, 2026-11-01, 2d
    33 类图表封装   :done, a2, after a1, 2d
  section MCP Apps
    ui:// 卡片与工作台 :active, b1, after a2, 3d
    节点检查器与终端图 :b2, after b1, 3d`,
  mindmap: `mindmap
  root((Pele Diagrams))
    33 类图表
      23 种 Mermaid 12.1
      10 种 Pele 扩展
    核心表面
      ui://pele/card.html
      ui://pele/studio.html
      ui://pele/file-viewer.html
      pele-diagrams CLI`,
  sequence: `sequenceDiagram
  autonumber
  participant U as User
  participant A as Agent
  participant P as pele-diagrams MCP
  U->>A: 生成系统架构图
  A->>P: pele_render_card(code)
  P-->>A: structuredContent (ui://pele/card.html)
  A-->>U: 内联渲染卡片`,
  railroad: `railroad-ebnf-beta
  command = "pele-diagrams" , ( "render" | "check" | "extract" | "preview" ) , { option } ;`,
  venn: `venn-beta
  set A["Mermaid 12.1 (23)"]
  set B["Pele Extended (10)"]
  union A,B["33 Diagram Types"]`,
  cynefin: `cynefin-beta
  clear "Known Knowns"
  complicated "Analyze & Plan"
  complex "Probe & Sense"
  chaotic "Act Immediately"`,
};

const activeStudioHandles = new WeakMap<HTMLElement, StudioAppHandle>();

function parseLineOffsetFromSubtitle(
  subtitle: string | undefined,
  kind: StudioTreeItem['kind']
): number | undefined {
  if (kind !== 'markdown-block' || !subtitle) return undefined;
  const match = /:(\d+)$/.exec(subtitle.trim());
  if (!match) return undefined;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : undefined;
}

export function mountStudioApp(options: StudioAppMountOptions = {}): StudioAppHandle | null {
  const appEl = document.getElementById('studio-app');
  const toolbarEl = document.getElementById('studio-toolbar');
  const statusEl = document.getElementById('studio-status');
  const editorEl = document.getElementById('studio-editor') as HTMLTextAreaElement | null;
  const gutterEl = document.getElementById('studio-gutter');
  const errorHighlightEl = document.getElementById('studio-error-highlight');
  const diagBarEl = document.getElementById('editor-diag');
  const diagMsgEl = document.getElementById('editor-diag-msg');
  const diagJumpBtn = document.getElementById('editor-diag-jump') as HTMLButtonElement | null;
  const stageEl = document.getElementById('preview-stage');
  const metricEl = document.getElementById('preview-metric');
  const badgeEl = document.getElementById('active-badge');
  const filePathEl = document.getElementById('active-file-path');
  const dirtyEl = document.getElementById('dirty-indicator');
  const eolBadgeEl = document.getElementById('eol-badge');
  const saveBtn = document.getElementById('save-btn') as HTMLButtonElement | null;
  const zoomLabelEl = document.getElementById('zoom-label');
  const themeSelect = document.getElementById('theme-select') as HTMLSelectElement | null;
  const templateSelect = document.getElementById('template-select') as HTMLSelectElement | null;
  const pngScaleSelect = document.getElementById('png-scale') as HTMLSelectElement | null;
  const convListEl = document.getElementById('conv-list');
  const wsListEl = document.getElementById('ws-list');
  const convCountEl = document.getElementById('conv-count');
  const wsCountEl = document.getElementById('ws-count');
  const scratchBtn = document.getElementById('scratchpad-btn') as HTMLButtonElement | null;
  const sidebarToggleBtn = document.getElementById('toggle-sidebar') as HTMLButtonElement | null;
  const sidebarBackdropEl = document.getElementById('sidebar-backdrop');
  const wrapToggleBtn = document.getElementById('wrap-toggle') as HTMLButtonElement | null;
  const inspectorToggleBtn = document.getElementById('inspector-toggle') as HTMLButtonElement | null;
  const inspectorSlotEl = document.getElementById('pele-inspector-bar');
  const draftBannerEl = document.getElementById('draft-banner');
  const draftBannerTextEl = document.getElementById('draft-banner-text');
  const draftRestoreBtn = document.getElementById('draft-restore-btn') as HTMLButtonElement | null;
  const draftDismissBtn = document.getElementById('draft-dismiss-btn') as HTMLButtonElement | null;
  const resizerEl = document.getElementById('studio-resizer');
  const workspaceEl = document.getElementById('studio-workspace');
  const conflictDialog = document.getElementById('hash-conflict-dialog') as HTMLDialogElement | null;
  const discardDialog = document.getElementById('confirm-discard-dialog') as HTMLDialogElement | null;

  if (!appEl || !editorEl || !stageEl || !diagBarEl || !diagMsgEl || !saveBtn) {
    return null;
  }

  activeStudioHandles.get(appEl)?.destroy();

  const app = createMcpApp('pele-studio', '1.0.0');
  const queue = new RpcQueue(4);
  const listenerAbort = new AbortController();
  const listenerOpts = { signal: listenerAbort.signal };
  const gutter =
    gutterEl && errorHighlightEl
      ? attachEditorGutter(editorEl, gutterEl, errorHighlightEl)
      : null;

  let destroyed = false;
  let hostTheme: 'light' | 'dark' | undefined;
  let auxPaneSupported = true;
  let stopThemeObserver: (() => void) | null = null;
  let stopSepObserver: (() => void) | null = null;
  let mounted: Mounted | null = null;
  let inspectorHandle: NodeInspectorHandle | null = null;
  let activeInspectorFactory: NodeInspectorFactory | null = null;
  let pendingInspectorFactory: NodeInspectorFactory = options.inspectorFactory ?? mountNodeInspector;
  let inspectorEnabled = true;
  let lastInspectorActive: boolean | null = null;
  let currentViewMode = appEl.getAttribute('data-view-mode') || 'split';
  let lastRenderStart = 0;

  let items: StudioTreeItem[] = [];
  let drafts: DraftSummary[] = [];
  let activeId = 'scratchpad';
  let activeLineOffset: number | undefined = 1;
  let scratchCode = TEMPLATES.swimlane;
  let savedCode = scratchCode;
  let currentEol: '\r\n' | '\n' = '\n';
  let currentEntityMap: DiagramEntityMap | null = null;
  let currentErrorLine: number | null = null;
  let lastEtag = '';
  let lastConversationId = '';
  let workspaceRoots: string[] = [];
  let pendingDraftOffer: DraftSummary | null = null;
  let activeTheme: ThemeMode = 'host';
  let splitLeftPct = 48;
  let statusTimer: ReturnType<typeof setTimeout> | null = null;

  const getCaps = (): HostCapabilitiesSummary =>
    summarizeHostCapabilities(app.getHostCapabilities(), app.getHostContext(), auxPaneSupported);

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

  const getActiveItem = (): StudioTreeItem | null => {
    if (activeId === 'scratchpad') return null;
    return items.find((item) => item.id === activeId) ?? null;
  };

  const getCurrentDraftKey = (): string => {
    const active = getActiveItem();
    if (active) {
      if (active.kind === 'draft') {
        const cleaned = active.id.replace(/^draft:/, '');
        if (/^[0-9a-f]{16}$/.test(cleaned)) return cleaned;
      }
      return computeDraftKeyHex(`${active.filePath ?? active.id}#${active.blockIndex ?? 0}`);
    }
    return computeDraftKeyHex('studio:scratchpad');
  };

  const isDirty = (): boolean => editorEl.value !== savedCode;

  /** Single-source reactive dirty indicator + toolbar aria-disabled save gate. */
  const updateSaveUi = () => {
    const active = getActiveItem();
    const dirty = isDirty();
    dirtyEl?.classList.toggle('hidden', !dirty);
    const canSaveNow = Boolean(active && active.canSave && active.filePath && dirty);
    saveBtn.setAttribute('aria-disabled', canSaveNow ? 'false' : 'true');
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
    if (!getCaps().canServerTools) return null;
    const res = await callInternalRpc<SaveDraftResponse>(
      app,
      queue,
      PELE_INTERNAL_RPC.saveDraft,
      payload as unknown as Record<string, unknown>,
      `draft:${payload.draftKey}`
    );
    if (res.ok) {
      announce(payload.clear ? '草稿已清理' : '草稿已自动保存', 'ok');
      return res.data;
    }
    return null;
  });

  const scheduleDraftForEditor = () => {
    const active = getActiveItem();
    const draftKey = getCurrentDraftKey();
    draftAutosave.schedule({
      draftKey,
      code: editorEl.value,
      title: active?.title ?? 'Scratchpad',
      filePath: active?.filePath,
      blockIndex: active?.blockIndex,
      baseHash: active?.sourceHash,
      theme: activeTheme,
    });
  };

  const setDiagOk = (detected: string, width: number, height: number, ms: number) => {
    currentErrorLine = null;
    gutter?.sync(null);
    diagBarEl.className = 'pele-diag-bar is-ok';
    diagMsgEl.textContent = `Rendered ${detected} (${width}×${height})`;
    if (diagJumpBtn) diagJumpBtn.hidden = true;
    if (metricEl) metricEl.textContent = `${ms.toFixed(1)}ms live`;
  };

  const setDiagError = (err: unknown) => {
    diagBarEl.className = 'pele-diag-bar is-err';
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
  };

  const resolveActiveLineOffset = (active: StudioTreeItem | null): number => {
    if (!active) return 1;
    if (activeLineOffset !== undefined && activeLineOffset >= 1) return activeLineOffset;
    return parseLineOffsetFromSubtitle(active.subtitle, active.kind) ?? 1;
  };

  const recomputeEntityMap = (code: string): DiagramEntityMap | null => {
    if (!inspectorEnabled) return null;
    const active = getActiveItem();
    return extractDiagramEntityMap(code, {
      filePath: active?.filePath,
      blockIndex: active?.blockIndex,
      lineOffset: resolveActiveLineOffset(active),
    });
  };

  const syncInspectorState = (force = false) => {
    const hasEntities = Boolean(currentEntityMap && currentEntityMap.entities.length > 0);
    const active =
      inspectorEnabled && currentViewMode !== 'code' && currentErrorLine === null && hasEntities;
    appEl.classList.toggle('has-inspector', active);
    if (inspectorHandle && (force || active !== lastInspectorActive)) {
      lastInspectorActive = active;
      inspectorHandle.setEnabled(active);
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
        getSvg: () => stageEl.querySelector('svg'),
        getEntityMap: () => currentEntityMap,
        getCapabilities: getCaps,
        onStatus: (msg) => announce(msg),
        enabled: inspectorEnabled && currentViewMode !== 'code',
        dragThresholdPx: DRAG_DEADZONE_PX,
      });
    }
    inspectorHandle.updateCapabilities(getCaps());
    inspectorHandle.updateEntityMap(currentEntityMap);
    syncInspectorState(false);
  };

  const renderDiagramNow = (code: string) => {
    lastRenderStart = performance.now();
    if (!mounted) {
      mounted = mount(stageEl, code, {
        responsive: true,
        padding: 16,
        zoom: { always: true, controls: false, maxScale: 5 },
        onRender: (res) => {
          if (destroyed) return;
          const currentCode = editorEl.value;
          const dt = Math.max(0.1, performance.now() - lastRenderStart);
          const detected = detectType(currentCode) || res.type;
          if (badgeEl) badgeEl.textContent = detected;
          setDiagOk(detected, res.width, res.height, dt);
          currentEntityMap = recomputeEntityMap(currentCode);
          mountOrUpdateInspector();
          requestAnimationFrame(() => {
            if (!destroyed) updateZoomLabel();
          });
        },
        onError: (err) => {
          if (destroyed) return;
          setDiagError(err);
          currentEntityMap = null;
          inspectorHandle?.clearSelection();
          inspectorHandle?.updateEntityMap(null);
          syncInspectorState(false);
        },
      });
    } else {
      mounted.update(code);
    }
    updateZoomLabel();
  };

  const setDraftBanner = (draft: DraftSummary | null) => {
    pendingDraftOffer = draft;
    if (!draftBannerEl) return;
    if (!draft) {
      draftBannerEl.hidden = true;
      return;
    }
    if (draftBannerTextEl) {
      draftBannerTextEl.textContent = `发现未保存草稿（${draft.title || draft.draftKey.slice(0, 8)}），是否恢复？`;
    }
    draftBannerEl.hidden = false;
  };

  const findMatchingDraft = (item: StudioTreeItem | null): DraftSummary | null => {
    const key = item
      ? computeDraftKeyHex(`${item.filePath ?? item.id}#${item.blockIndex ?? 0}`)
      : computeDraftKeyHex('studio:scratchpad');
    const found = drafts.find(
      (d) =>
        d.draftKey === key &&
        (d.code === undefined ? d.sourceHash !== (item?.sourceHash ?? '') : d.code !== (item?.code ?? TEMPLATES.swimlane))
    );
    return found ?? null;
  };

  const applyTheme = (rawMode: string, persist = false) => {
    const applied = applyPeleThemeMode(appEl, rawMode, stopThemeObserver, hostTheme);
    stopThemeObserver = applied.stopObserver;
    activeTheme = applied.mode;
    if (themeSelect && themeSelect.value !== applied.mode) {
      themeSelect.value = applied.mode;
    }
    if (persist) {
      persistPref({ theme: applied.mode }, 'theme');
    }
  };

  const setSidebarCollapsed = (collapsed: boolean, persist = false) => {
    appEl.classList.toggle('sidebar-collapsed', collapsed);
    sidebarToggleBtn?.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    if (persist) {
      persistPref({ sidebarCollapsed: collapsed }, 'sidebarCollapsed');
    }
  };

  const createNavButton = (
    id: string,
    title: string,
    subtitle: string,
    onClick: () => void
  ): HTMLButtonElement => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `pele-nav-item${id === activeId ? ' is-active' : ''}`;
    const titleSpan = document.createElement('span');
    titleSpan.className = 'pele-nav-title';
    titleSpan.textContent = title;
    const subSpan = document.createElement('span');
    subSpan.className = 'pele-nav-sub';
    subSpan.textContent = subtitle;
    btn.append(titleSpan, subSpan);
    btn.addEventListener('click', onClick);
    return btn;
  };

  const confirmDiscardIfDirty = async (actionLabel: string): Promise<boolean> => {
    if (!isDirty()) return true;
    if (!discardDialog) return true;
    return openConfirmDiscardDialog(
      discardDialog,
      `当前文档存在未保存修改。继续「${actionLabel}」将替换编辑器内容（可从草稿恢复）。`
    );
  };

  const selectEntry = async (id: string, forceReplace = true, skipConfirm = false) => {
    if (!skipConfirm && forceReplace && id !== activeId) {
      const ok = await confirmDiscardIfDirty('切换图表');
      if (!ok) return;
    }

    const previousActiveId = activeId;
    activeId = id;
    if (id !== previousActiveId) {
      inspectorHandle?.clearSelection();
    }
    scratchBtn?.classList.toggle('is-active', id === 'scratchpad');

    const active = getActiveItem();
    if (!active) {
      activeId = 'scratchpad';
      activeLineOffset = 1;
      if (forceReplace) {
        editorEl.value = scratchCode;
        savedCode = scratchCode;
      }
      currentEol = '\n';
      currentEntityMap = null;
      if (filePathEl) filePathEl.textContent = 'Scratchpad (内存草稿，不修改磁盘文件)';
      setDraftBanner(findMatchingDraft(null));
    } else {
      activeLineOffset = parseLineOffsetFromSubtitle(active.subtitle, active.kind);
      if (forceReplace) {
        editorEl.value = active.code;
        savedCode = active.code;
      }
      if (filePathEl) {
        filePathEl.textContent = active.filePath
          ? `${active.filePath}${active.blockIndex !== undefined ? ` #${active.blockIndex + 1}` : ''}`
          : active.title;
      }
      setDraftBanner(findMatchingDraft(active));

      if (getCaps().canServerTools) {
        void callInternalRpc<GetItemResponse>(
          app,
          queue,
          PELE_INTERNAL_RPC.getItem,
          {
            itemId: active.id,
            filePath: active.filePath,
            blockIndex: active.blockIndex,
            includeEntityMap: true,
            workspaceRoots,
            conversationId: lastConversationId || undefined,
          },
          `item:${active.id}`
        ).then((res) => {
          if (destroyed || !res.ok || activeId !== active.id) return;
          if (res.data.item.eol) {
            currentEol = res.data.item.eol;
            if (eolBadgeEl) eolBadgeEl.textContent = currentEol === '\r\n' ? 'CRLF' : 'LF';
          }
          const parsedOffset = parseLineOffsetFromSubtitle(res.data.item.subtitle, active.kind);
          if (parsedOffset !== undefined) {
            activeLineOffset = parsedOffset;
          }
          if (!isDirty() && inspectorEnabled && currentErrorLine === null) {
            if (parsedOffset !== undefined || !res.data.item.entityMap) {
              currentEntityMap = recomputeEntityMap(editorEl.value);
            } else {
              currentEntityMap = {
                ...res.data.item.entityMap,
                filePath: res.data.item.entityMap.filePath ?? active.filePath,
                blockIndex: res.data.item.entityMap.blockIndex ?? active.blockIndex,
              };
            }
            mountOrUpdateInspector();
          }
        });
      }
    }

    if (eolBadgeEl) eolBadgeEl.textContent = currentEol === '\r\n' ? 'CRLF' : 'LF';
    renderNavLists();
    gutter?.sync(null);
    updateSaveUi();
    renderDiagramNow(editorEl.value);

    // Close overlay drawer on narrow panes after selecting an item
    if (appEl.clientWidth <= 760) {
      setSidebarCollapsed(true, false);
    }
  };

  const renderNavLists = () => {
    const convItems = items.filter((i) => i.source === 'conversation');
    const wsItems = items.filter((i) => i.source === 'workspace' || i.source === 'draft');

    if (convCountEl) convCountEl.textContent = String(convItems.length);
    if (wsCountEl) wsCountEl.textContent = String(wsItems.length + drafts.length);

    if (convListEl) {
      const frag = document.createDocumentFragment();
      if (convItems.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'pele-nav-sub';
        empty.textContent = '暂无会话图表';
        frag.append(empty);
      } else {
        for (const item of convItems) {
          frag.append(
            createNavButton(item.id, item.title, item.subtitle || item.diagramType || item.kind, () => {
              void selectEntry(item.id, true);
            })
          );
        }
      }
      convListEl.replaceChildren(frag);
    }

    if (wsListEl) {
      const frag = document.createDocumentFragment();
      if (wsItems.length === 0 && drafts.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'pele-nav-sub';
        empty.textContent = '当前工作区未发现图表';
        frag.append(empty);
      } else {
        for (const item of wsItems) {
          const suffix = item.source === 'draft' ? ' · 草稿' : '';
          frag.append(
            createNavButton(
              item.id,
              item.title,
              `${item.subtitle || item.diagramType || item.kind}${suffix}`,
              () => {
                void selectEntry(item.id, true);
              }
            )
          );
        }
        for (const draft of drafts) {
          const draftItemId = `draft:${draft.draftKey}`;
          if (wsItems.some((i) => i.id === draftItemId)) continue;
          frag.append(
            createNavButton(
              draftItemId,
              draft.title || `草稿 ${draft.draftKey.slice(0, 8)}`,
              `draft · ${draft.bytes} B`,
              async () => {
                let draftCode = draft.code;
                if (draftCode === undefined && getCaps().canServerTools) {
                  const res = await callInternalRpc<GetItemResponse>(
                    app,
                    queue,
                    PELE_INTERNAL_RPC.getItem,
                    { itemId: draft.draftKey, kind: 'draft' },
                    `draft-read:${draft.draftKey}`
                  );
                  if (res.ok && res.data?.item?.code !== undefined) {
                    draftCode = res.data.item.code;
                    draft.code = draftCode;
                  }
                }
                const synthetic: StudioTreeItem = {
                  id: draftItemId,
                  source: 'draft',
                  kind: 'draft',
                  title: draft.title || `草稿 ${draft.draftKey.slice(0, 8)}`,
                  filePath: draft.filePath,
                  blockIndex: draft.blockIndex,
                  code: draftCode ?? '',
                  sourceHash: draft.sourceHash,
                  canSave: false,
                  updatedAt: draft.updatedAt,
                };
                items = [synthetic, ...items.filter((x) => x.id !== draftItemId)];
                void selectEntry(draftItemId, true);
              }
            )
          );
        }
      }
      wsListEl.replaceChildren(frag);
    }
  };

  const fetchState = async (force = false, focusTargetId?: string) => {
    if (!getCaps().canServerTools) return;
    const res = await callInternalRpc<GetStateResponse>(
      app,
      queue,
      PELE_INTERNAL_RPC.getState,
      {
        conversationId: lastConversationId || undefined,
        workspaceRoots: workspaceRoots.length > 0 ? workspaceRoots : undefined,
        clientEtag: force ? undefined : lastEtag || undefined,
        includeDrafts: true,
      },
      'studio:getState'
    );
    if (!res.ok) {
      announce(res.message, 'error');
      return;
    }

    const data = res.data;
    if (Array.isArray(data.workspaceRoots)) {
      workspaceRoots = data.workspaceRoots;
    }
    if (data.preferences) {
      const prefs = data.preferences;
      if (prefs.theme) applyTheme(prefs.theme, false);
      if (typeof prefs.sidebarCollapsed === 'boolean') setSidebarCollapsed(prefs.sidebarCollapsed, false);
      if (typeof prefs.inspectorEnabled === 'boolean') {
        inspectorEnabled = prefs.inspectorEnabled;
        inspectorToggleBtn?.setAttribute('aria-pressed', inspectorEnabled ? 'true' : 'false');
        if (!inspectorEnabled) {
          currentEntityMap = null;
          inspectorHandle?.clearSelection();
          inspectorHandle?.updateEntityMap(null);
        } else if (currentErrorLine === null) {
          currentEntityMap = recomputeEntityMap(editorEl.value);
          mountOrUpdateInspector();
        }
        syncInspectorState(true);
      }
      if (pngScaleSelect && prefs.pngScale) {
        pngScaleSelect.value = String(prefs.pngScale);
      }
    }

    if (data.unchanged && !focusTargetId) {
      if (force) announce('已是最新状态');
      return;
    }

    lastEtag = data.etag || '';
    items = Array.isArray(data.items) ? data.items : [];
    drafts = Array.isArray(data.drafts) ? data.drafts : [];
    renderNavLists();

    const targetId = focusTargetId || data.focusedId;
    if (targetId && items.some((i) => i.id === targetId)) {
      await selectEntry(targetId, !isDirty(), true);
    } else if (activeId === 'scratchpad') {
      setDraftBanner(findMatchingDraft(null));
    }
    if (force) announce('列表已刷新', 'ok');
  };

  const applyOpenPayload = (raw: unknown) => {
    if (!isRecord(raw)) return;
    const payload = raw as unknown as PeleOpenStudioStructuredContent;
    if (payload.conversationId) lastConversationId = payload.conversationId;
    if (payload.theme) applyTheme(payload.theme, false);

    if (typeof payload.code === 'string' && payload.code.trim()) {
      scratchCode = payload.code;
      if (!payload.focusedId && !payload.itemId) {
        activeId = 'scratchpad';
        activeLineOffset = 1;
        inspectorHandle?.clearSelection();
        editorEl.value = payload.code;
        savedCode = payload.code;
        if (filePathEl) filePathEl.textContent = payload.filePath || payload.title || 'Scratchpad';
        gutter?.sync(null);
        updateSaveUi();
        renderDiagramNow(editorEl.value);
      }
    }

    void fetchState(false, payload.focusedId || payload.itemId);
  };

  const applyHostCtx = (ctx: McpUiHostContext | undefined) => {
    const synced = syncHostContext(appEl, ctx);
    if (synced.theme) hostTheme = synced.theme;
    if (activeTheme === 'host' && hostTheme) {
      appEl.setAttribute('data-resolved-theme', hostTheme);
    }
    inspectorHandle?.updateCapabilities(getCaps());
  };

  const performSave = async () => {
    if (saveBtn.getAttribute('aria-disabled') === 'true') return;
    const active = getActiveItem();
    if (!active || !active.filePath) return;

    announce('正在保存…');
    const clearDraftKey = getCurrentDraftKey();
    const res = await callInternalRpc<SaveBlockResponse>(
      app,
      queue,
      PELE_INTERNAL_RPC.saveBlock,
      {
        filePath: active.filePath,
        blockIndex: active.blockIndex,
        kind: active.kind === 'mmd-file' || active.kind === 'card-artifact' ? active.kind : 'markdown-block',
        expectedHash: active.sourceHash,
        newCode: editorEl.value,
        title: active.title,
        theme: activeTheme,
        workspaceRoots,
        conversationId: lastConversationId || undefined,
        clearDraftKey,
      },
      null
    );

    if (!res.ok) {
      if (res.envelope?.code === 'HASH_CONFLICT' && conflictDialog) {
        const choice = await openHashConflictDialog(conflictDialog, {
          localHash: active.sourceHash,
          localCode: editorEl.value,
          diskHash: res.envelope.diskHash || '',
          diskCode: res.envelope.diskCode || '',
        });
        if (choice === 'reload' && typeof res.envelope.diskCode === 'string') {
          active.code = res.envelope.diskCode;
          if (res.envelope.diskHash) active.sourceHash = res.envelope.diskHash;
          editorEl.value = res.envelope.diskCode;
          savedCode = res.envelope.diskCode;
          draftAutosave.cancel();
          gutter?.sync(null);
          updateSaveUi();
          renderDiagramNow(editorEl.value);
          announce('已载入磁盘最新版本', 'ok');
        } else if (choice === 'copy') {
          try {
            await navigator.clipboard?.writeText(editorEl.value);
            announce('已复制本地修改到剪贴板', 'ok');
          } catch {
            announce('剪贴板不可用，请手动复制编辑器内容', 'error');
          }
        } else {
          announce('已取消，保留当前编辑内容');
        }
        return;
      }
      announce(res.message, 'error');
      return;
    }

    active.code = editorEl.value;
    active.sourceHash = res.data.updatedHash;
    if (typeof res.data.codeStartLine === 'number' && res.data.codeStartLine >= 1) {
      activeLineOffset = Math.floor(res.data.codeStartLine);
    }
    savedCode = editorEl.value;
    draftAutosave.cancel();
    setDraftBanner(null);
    updateSaveUi();
    if (inspectorEnabled && currentErrorLine === null) {
      currentEntityMap = recomputeEntityMap(editorEl.value);
      mountOrUpdateInspector();
    }
    announce('已原子写回原文件', 'ok');
    lastEtag = '';
    void fetchState(false);
  };

  // Initialize controls
  if (themeSelect) buildThemeSelectOptions(themeSelect, 'host');
  applyTheme('host', false);
  if (toolbarEl) {
    wireToolbarRovingFallback(toolbarEl);
    stopSepObserver = wireToolbarSeparatorWrap(toolbarEl);
  }
  wireCopyButtons(statusEl);

  sidebarToggleBtn?.addEventListener(
    'click',
    () => {
      setSidebarCollapsed(!appEl.classList.contains('sidebar-collapsed'), true);
    },
    listenerOpts
  );
  sidebarBackdropEl?.addEventListener('click', () => setSidebarCollapsed(true, false), listenerOpts);

  scratchBtn?.addEventListener('click', () => void selectEntry('scratchpad', true), listenerOpts);

  templateSelect?.addEventListener(
    'change',
    async () => {
      const key = templateSelect.value;
      templateSelect.value = '';
      if (!key || !TEMPLATES[key]) return;
      const ok = await confirmDiscardIfDirty(`插入模板 ${key}`);
      if (!ok || destroyed) return;
      activeId = 'scratchpad';
      activeLineOffset = 1;
      inspectorHandle?.clearSelection();
      scratchBtn?.classList.add('is-active');
      scratchCode = TEMPLATES[key];
      editorEl.value = scratchCode;
      savedCode = scratchCode;
      currentEntityMap = null;
      if (filePathEl) filePathEl.textContent = `Scratchpad · 模板 ${key}`;
      renderNavLists();
      gutter?.sync(null);
      updateSaveUi();
      renderDiagramNow(editorEl.value);
      announce(`已加载模板：${key}`);
    },
    listenerOpts
  );

  themeSelect?.addEventListener(
    'change',
    () => {
      const mode = normalizeThemeMode(themeSelect.value);
      applyTheme(mode, true);
      const label = themeSelect.selectedOptions[0]?.textContent || mode;
      announce(`配色：${label}`);
    },
    listenerOpts
  );

  wrapToggleBtn?.addEventListener(
    'click',
    () => {
      const wrapped = editorEl.classList.toggle('is-wrapped');
      wrapToggleBtn.setAttribute('aria-pressed', wrapped ? 'true' : 'false');
    },
    listenerOpts
  );

  inspectorToggleBtn?.addEventListener(
    'click',
    () => {
      inspectorEnabled = !inspectorEnabled;
      inspectorToggleBtn.setAttribute('aria-pressed', inspectorEnabled ? 'true' : 'false');
      if (!inspectorEnabled) {
        currentEntityMap = null;
        inspectorHandle?.clearSelection();
        inspectorHandle?.updateEntityMap(null);
      } else if (currentErrorLine === null) {
        currentEntityMap = recomputeEntityMap(editorEl.value);
        mountOrUpdateInspector();
      }
      syncInspectorState(true);
      persistPref({ inspectorEnabled }, 'inspectorEnabled');
    },
    listenerOpts
  );

  const viewButtons = Array.from(appEl.querySelectorAll<HTMLButtonElement>('button[data-view]'));
  for (const btn of viewButtons) {
    btn.addEventListener(
      'click',
      () => {
        const mode = btn.dataset.view;
        if (!mode) return;
        currentViewMode = mode;
        appEl.setAttribute('data-view-mode', mode);
        viewButtons.forEach((b) =>
          b.setAttribute('aria-pressed', b.dataset.view === mode ? 'true' : 'false')
        );
        syncInspectorState(false);
        requestAnimationFrame(() => {
          if (!destroyed) mounted?.refresh();
        });
      },
      listenerOpts
    );
  }

  document.getElementById('zoom-in')?.addEventListener(
    'click',
    () => {
      mounted?.zoom?.zoomBy(1.2);
      updateZoomLabel();
    },
    listenerOpts
  );
  document.getElementById('zoom-out')?.addEventListener(
    'click',
    () => {
      mounted?.zoom?.zoomBy(1 / 1.2);
      updateZoomLabel();
    },
    listenerOpts
  );
  document.getElementById('zoom-reset')?.addEventListener(
    'click',
    () => {
      mounted?.zoom?.reset();
      updateZoomLabel();
    },
    listenerOpts
  );

  diagJumpBtn?.addEventListener(
    'click',
    () => {
      if (currentErrorLine !== null) {
        gutter?.jumpToLine(currentErrorLine);
      }
    },
    listenerOpts
  );

  draftRestoreBtn?.addEventListener(
    'click',
    async () => {
      if (!pendingDraftOffer) return;
      let code = pendingDraftOffer.code;
      if (code === undefined && getCaps().canServerTools) {
        const res = await callInternalRpc<GetItemResponse>(
          app,
          queue,
          PELE_INTERNAL_RPC.getItem,
          { itemId: pendingDraftOffer.draftKey, kind: 'draft' },
          `draft-read:${pendingDraftOffer.draftKey}`
        );
        if (destroyed) return;
        if (res.ok && res.data?.item?.code !== undefined) {
          code = res.data.item.code;
        }
      }
      if (code === undefined) {
        announce('未能读取草稿内容', 'error');
        return;
      }
      editorEl.value = code;
      setDraftBanner(null);
      gutter?.sync(null);
      updateSaveUi();
      renderDiagramNow(editorEl.value);
      announce('已恢复草稿', 'ok');
    },
    listenerOpts
  );

  draftDismissBtn?.addEventListener(
    'click',
    () => {
      const key = pendingDraftOffer?.draftKey;
      setDraftBanner(null);
      if (key && getCaps().canServerTools) {
        void callInternalRpc<SaveDraftResponse>(
          app,
          queue,
          PELE_INTERNAL_RPC.saveDraft,
          { draftKey: key, code: '', clear: true },
          `draft-clear:${key}`
        );
      }
    },
    listenerOpts
  );

  editorEl.addEventListener(
    'input',
    () => {
      if (activeId === 'scratchpad') {
        scratchCode = editorEl.value;
      }
      gutter?.sync(currentErrorLine);
      updateSaveUi();
      renderDiagramNow(editorEl.value);
      scheduleDraftForEditor();
    },
    listenerOpts
  );

  saveBtn.addEventListener('click', () => void performSave(), listenerOpts);
  document.getElementById('refresh-btn')?.addEventListener('click', () => void fetchState(true), listenerOpts);

  pngScaleSelect?.addEventListener(
    'change',
    () => {
      const scale = parseInt(pngScaleSelect.value || '2', 10);
      if (scale === 1 || scale === 2 || scale === 3) {
        persistPref({ pngScale: scale }, 'pngScale');
      }
    },
    listenerOpts
  );

  document.getElementById('export-svg')?.addEventListener(
    'click',
    () => {
      const svg = stageEl.querySelector('svg');
      if (!svg) return;
      const base = safeSlugify(getActiveItem()?.title || 'pele-diagram');
      downloadSvgFromElement(svg, appEl, base, true);
      announce('SVG 已导出', 'ok');
    },
    listenerOpts
  );

  document.getElementById('export-png')?.addEventListener(
    'click',
    () => {
      const svg = stageEl.querySelector('svg');
      if (!svg) return;
      const scale = parseInt(pngScaleSelect?.value || '2', 10) || 2;
      const base = safeSlugify(getActiveItem()?.title || 'pele-diagram');
      void downloadPngFromElement(svg, appEl, base, scale, true)
        .then(() => announce(`PNG (${scale}x) 已导出`, 'ok'))
        .catch(() => announce('PNG 导出失败', 'error'));
    },
    listenerOpts
  );

  // Draggable split divider (desktop horizontal / narrow vertical)
  if (resizerEl && workspaceEl) {
    let dragging = false;
    const applySplit = (pct: number) => {
      splitLeftPct = Math.min(72, Math.max(28, pct));
      workspaceEl.style.setProperty('--pele-split-left', `${splitLeftPct}%`);
      requestAnimationFrame(() => {
        if (!destroyed) mounted?.refresh();
      });
    };
    resizerEl.addEventListener(
      'pointerdown',
      (e) => {
        dragging = true;
        resizerEl.setPointerCapture(e.pointerId);
      },
      listenerOpts
    );
    resizerEl.addEventListener(
      'pointermove',
      (e) => {
        if (!dragging) return;
        const rect = workspaceEl.getBoundingClientRect();
        if (rect.width <= 0) return;
        applySplit(((e.clientX - rect.left) / rect.width) * 100);
      },
      listenerOpts
    );
    const stopResize = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      if (resizerEl.hasPointerCapture(e.pointerId)) {
        resizerEl.releasePointerCapture(e.pointerId);
      }
    };
    resizerEl.addEventListener('pointerup', stopResize, listenerOpts);
    resizerEl.addEventListener('pointercancel', stopResize, listenerOpts);
    resizerEl.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          applySplit(splitLeftPct - 3);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          applySplit(splitLeftPct + 3);
        }
      },
      listenerOpts
    );
  }

  // Flush pending draft eagerly when tab loses visibility (no ui/resource-teardown!)
  const onVisChange = () => {
    if (document.visibilityState === 'hidden') {
      void draftAutosave.flush();
    }
  };
  document.addEventListener('visibilitychange', onVisChange, listenerOpts);

  // Register listeners BEFORE app.connect()
  app.addEventListener('toolinput', (params) => {
    if (destroyed) return;
    const args = isRecord(params.arguments) ? params.arguments : undefined;
    if (typeof args?.code === 'string' && args.code.trim()) {
      scratchCode = args.code;
      activeLineOffset = 1;
      inspectorHandle?.clearSelection();
      editorEl.value = args.code;
      savedCode = args.code;
      gutter?.sync(null);
      updateSaveUi();
      renderDiagramNow(editorEl.value);
    }
  });

  app.addEventListener('toolresult', (result) => {
    if (destroyed || result.isError) return;
    applyOpenPayload(result.structuredContent);
  });

  app.addEventListener('hostcontextchanged', (ctx) => {
    if (destroyed) return;
    applyHostCtx(ctx);
  });

  // Boot immediately with Scratchpad so standalone global / aux_pane `{}` launch renders in <10ms
  editorEl.value = scratchCode;
  savedCode = scratchCode;
  gutter?.sync(null);
  updateSaveUi();
  renderDiagramNow(scratchCode);
  renderNavLists();

  void app
    .connect()
    .then(() => {
      if (destroyed) return;
      applyHostCtx(app.getHostContext());
      mountOrUpdateInspector();
      void fetchState(false);
    })
    .catch((err) => {
      if (destroyed) return;
      announce(err instanceof Error ? err.message : '宿主连接失败', 'error');
    });

  const handle: StudioAppHandle = {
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
      draftAutosave.dispose();
      stopThemeObserver?.();
      stopSepObserver?.();
      inspectorHandle?.destroy();
      inspectorHandle = null;
      activeInspectorFactory = null;
      lastInspectorActive = null;
      appEl.classList.remove('has-inspector');
      if (statusTimer !== null) clearTimeout(statusTimer);
      if (activeStudioHandles.get(appEl) === handle) {
        activeStudioHandles.delete(appEl);
      }
    },
  };

  activeStudioHandles.set(appEl, handle);
  options.onReady?.(handle);
  return handle;
}

if (typeof document !== 'undefined' && document.getElementById('studio-app')) {
  mountStudioApp();
}
