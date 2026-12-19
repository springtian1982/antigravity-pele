/*
 * Pele Diagrams MCP Apps — Semantic Node-to-Chat Inspector
 * SPDX-License-Identifier: MIT
 *
 * Pure browser-safe TypeScript (zero Node built-ins, zero browser storage APIs,
 * zero full-viewport height units, >=12px typography, zero external CDNs, zero unsafe casts).
 * Mounts into the reserved `#pele-inspector-bar` (`.pele-inspector-slot`) container.
 */
import type { DiagramEntityMap, DiagramEntityNode } from '../mcp/schemas.js';
import type {
  HostCapabilitiesSummary,
  InspectorAppClient,
  NodeInspectorHandle,
  NodeInspectorOptions,
} from './bridge.js';

export type {
  HostCapabilitiesSummary,
  InspectorAppClient,
  NodeInspectorHandle,
  NodeInspectorOptions,
};

const DEFAULT_DRAG_DEADZONE_PX = 5;
const COPY_FEEDBACK_MS = 1800;
const AUX_PANE_METHOD = 'com.google.antigravity/toggle-aux-pane';

interface PointerState {
  pointerId: number;
  startX: number;
  startY: number;
  moved: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isMethodNotFound(err: unknown): boolean {
  if (!isRecord(err)) return false;
  if (err.code === -32601) return true;
  return typeof err.message === 'string' && /-32601|method not found/i.test(err.message);
}

/** Browser-safe POSIX / Windows path to RFC-8089 `file://` URI conversion. */
export function toFileUriLike(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (trimmed.startsWith('file://') || trimmed.startsWith('antigravity-file://')) {
    return trimmed;
  }
  const normalized = trimmed.replace(/\\/g, '/');
  const prefixed = /^[A-Za-z]:\//.test(normalized)
    ? `/${normalized}`
    : normalized.startsWith('/')
      ? normalized
      : `/${normalized}`;
  return encodeURI(`file://${prefixed}`).replace(/#/g, '%23').replace(/\?/g, '%3F');
}

function getBaseFileName(filePath: string | undefined): string | undefined {
  if (!filePath) return undefined;
  const parts = filePath.replace(/\\/g, '/').split('/');
  const last = parts[parts.length - 1];
  return last || filePath;
}

function formatRef(entity: DiagramEntityNode, filePath: string | undefined): string {
  if (filePath) {
    return `${filePath}:${entity.sourceStartLine}`;
  }
  return entity.id;
}

function formatLineRange(entity: DiagramEntityNode): string {
  return entity.sourceEndLine > entity.sourceStartLine
    ? `L${entity.sourceStartLine}-L${entity.sourceEndLine}`
    : `L${entity.sourceStartLine}`;
}

function buildContextLabel(entities: DiagramEntityNode[], entityMap: DiagramEntityMap): string {
  const sourceLabel = getBaseFileName(entityMap.filePath) ?? entityMap.diagramType;
  if (entities.length === 1) {
    const first = entities[0];
    return `Diagram: ${first.label} (${sourceLabel}:L${first.sourceStartLine})`;
  }
  return `Diagram: ${entities.length} entities (${sourceLabel})`;
}

function buildContextPayloadText(entities: DiagramEntityNode[], entityMap: DiagramEntityMap): string {
  const headerLines = [`Diagram type: ${entityMap.diagramType}`];
  if (entityMap.filePath) {
    headerLines.push(`Source file: ${entityMap.filePath}`);
  }
  if (entityMap.blockIndex !== undefined) {
    headerLines.push(`Block index: ${entityMap.blockIndex}`);
  }

  const blocks = entities.map((entity) => {
    const parts = [
      `Entity: ${entity.label} (id="${entity.id}", kind=${entity.kind}${entity.role ? `, role=${entity.role}` : ''}, ${formatLineRange(entity)})`,
    ];
    if (entity.neighbors.length > 0) {
      parts.push(`Neighbors: ${entity.neighbors.join(', ')}`);
    }
    if (entity.snippet) {
      parts.push(`Snippet:\n${entity.snippet}`);
    }
    return parts.join('\n');
  });

  return `${headerLines.join('\n')}\n\n${blocks.join('\n\n')}`;
}

function buildPromptText(entities: DiagramEntityNode[], entityMap: DiagramEntityMap, isNewChat: boolean): string {
  const context = buildContextPayloadText(entities, entityMap);
  const lead =
    entities.length === 1
      ? isNewChat
        ? `请分析并评估以下图表实体及其上下文，提出重构或优化建议：`
        : `请解释以下图表实体及其上下游关系：`
      : isNewChat
        ? `请在新的会话中分析以下 ${entities.length} 个图表实体的交互边界，并给出重构建议：`
        : `请分析以下 ${entities.length} 个图表实体之间的关系：`;
  return `${lead}\n\n${context}`;
}

function hasClass(el: Element, cls: string): boolean {
  if (el.classList && typeof el.classList.contains === 'function') {
    return el.classList.contains(cls);
  }
  const attr = el.getAttribute('class') ?? '';
  return attr.split(/\s+/).includes(cls);
}

function isExcludedEdgeGroup(el: Element): boolean {
  return hasClass(el, 'pele-edge') || hasClass(el, 'pele-edge-label');
}

function findClosestEntityGroup(target: EventTarget | null, boundary: Element): Element | null {
  if (!target || typeof target !== 'object') return null;
  const candidate = target as Partial<Element>;
  if (typeof candidate.closest !== 'function') return null;

  let current: Element | null = candidate.closest('g[data-id]');
  while (current) {
    if (boundary !== current && typeof boundary.contains === 'function' && !boundary.contains(current)) {
      return null;
    }
    if (!isExcludedEdgeGroup(current)) {
      return current;
    }
    const parent = current.parentElement;
    current = parent && typeof parent.closest === 'function' ? parent.closest('g[data-id]') : null;
  }
  return null;
}

function clearElementChildren(el: HTMLElement): void {
  if (typeof el.replaceChildren === 'function') {
    el.replaceChildren();
    return;
  }
  while (el.firstChild) {
    el.removeChild(el.firstChild);
  }
}

function supportsNativeFocusGroup(): boolean {
  return typeof HTMLElement !== 'undefined' && 'focusGroup' in HTMLElement.prototype;
}

async function writeClipboardText(text: string, doc: Document | null): Promise<boolean> {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  if (nav?.clipboard && typeof nav.clipboard.writeText === 'function') {
    try {
      await nav.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback below.
    }
  }

  if (!doc || typeof doc.createElement !== 'function' || typeof doc.execCommand !== 'function') {
    return false;
  }
  const body = doc.body;
  if (!body || typeof body.appendChild !== 'function') return false;

  const previousFocus = doc.activeElement as { focus?: (opts?: { preventScroll?: boolean }) => void } | null;
  const field = doc.createElement('textarea');
  field.value = text;
  field.setAttribute('readonly', '');
  field.style.position = 'fixed';
  field.style.top = '0';
  field.style.opacity = '0';
  body.appendChild(field);
  try {
    if (typeof field.select === 'function') field.select();
    return Boolean(doc.execCommand('copy'));
  } catch {
    return false;
  } finally {
    if (typeof field.remove === 'function') {
      field.remove();
    } else if (field.parentNode) {
      field.parentNode.removeChild(field);
    }
    previousFocus?.focus?.({ preventScroll: true });
  }
}

function queryEntityElements(
  svg: SVGSVGElement | null,
  entity: DiagramEntityNode,
  fallbackEl?: Element | null
): Element[] {
  if (svg && typeof svg.querySelectorAll === 'function') {
    try {
      const matched = Array.from(svg.querySelectorAll(entity.svgSelector));
      if (matched.length > 0) return matched;
    } catch {
      // Invalid selector or minimal DOM mock — fall back to direct hit element.
    }
  }
  return fallbackEl ? [fallbackEl] : [];
}

function clearAttrOnSvg(svg: SVGSVGElement | null, attrName: string): void {
  if (!svg || typeof svg.querySelectorAll !== 'function') return;
  try {
    for (const el of Array.from(svg.querySelectorAll(`[${attrName}]`))) {
      el.removeAttribute(attrName);
    }
  } catch {
    // Ignore minimal mock errors during teardown.
  }
}

function isTargetInside(container: Element, target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  if (target === container) return true;
  if (typeof container.contains !== 'function') return false;
  try {
    return container.contains(target as Node);
  } catch {
    return false;
  }
}

/**
 * Mounts delegated hover/click hit-testing and a capability-gated floating
 * inspector toolbar into `#pele-inspector-bar` (`overlayMount`).
 */
export function mountNodeInspector(options: NodeInspectorOptions): NodeInspectorHandle {
  const {
    app,
    overlayMount,
    stageEl,
    getSvg,
    onStatus,
    onSelectionChange,
  } = options;
  const dragThresholdPx = options.dragThresholdPx ?? DEFAULT_DRAG_DEADZONE_PX;
  const ownerDoc: Document | null =
    stageEl.ownerDocument ?? (typeof document !== 'undefined' ? document : null);

  let enabled = options.enabled ?? true;
  let entityMap: DiagramEntityMap | null = options.getEntityMap();
  let caps: HostCapabilitiesSummary = { ...options.getCapabilities() };
  let auxPaneUnsupported = false;
  let destroyed = false;
  let hoveredId: string | null = null;
  let pointerState: PointerState | null = null;
  let entityById = new Map<string, DiagramEntityNode>();
  const selectedIds = new Set<string>();
  const feedbackTimers = new Map<Element, ReturnType<typeof setTimeout>>();

  let toolbarKeyCleanup: (() => void) | null = null;

  function rebuildIndex(map: DiagramEntityMap | null): void {
    entityById = new Map<string, DiagramEntityNode>();
    if (!map) return;
    for (const entity of map.entities) {
      if (entity.id && !entityById.has(entity.id)) {
        entityById.set(entity.id, entity);
      }
    }
  }

  function getSelected(): DiagramEntityNode[] {
    const out: DiagramEntityNode[] = [];
    for (const id of selectedIds) {
      const entity = entityById.get(id);
      if (entity) out.push(entity);
    }
    return out;
  }

  function clearHover(): void {
    hoveredId = null;
    clearAttrOnSvg(getSvg(), 'data-pele-hover');
  }

  function syncHover(id: string | null, fallbackEl?: Element | null): void {
    const svg = getSvg();
    clearAttrOnSvg(svg, 'data-pele-hover');
    hoveredId = id;
    if (!enabled || !id) return;
    const entity = entityById.get(id);
    if (!entity) return;
    for (const el of queryEntityElements(svg, entity, fallbackEl)) {
      el.setAttribute('data-pele-hover', 'true');
    }
  }

  function syncSelectedAttrs(fallbackEl?: Element | null): void {
    const svg = getSvg();
    clearAttrOnSvg(svg, 'data-pele-selected');
    if (!enabled) return;
    for (const id of selectedIds) {
      const entity = entityById.get(id);
      if (!entity) continue;
      for (const el of queryEntityElements(svg, entity, selectedIds.size === 1 ? fallbackEl : undefined)) {
        el.setAttribute('data-pele-selected', 'true');
      }
    }
  }

  function setCopyFeedback(button: HTMLElement, ok: boolean): void {
    const prev = feedbackTimers.get(button);
    if (prev !== undefined) clearTimeout(prev);
    button.removeAttribute('data-copied');
    button.removeAttribute('data-failed');
    button.setAttribute(ok ? 'data-copied' : 'data-failed', '');
    const timer = setTimeout(() => {
      button.removeAttribute('data-copied');
      button.removeAttribute('data-failed');
      feedbackTimers.delete(button);
    }, COPY_FEEDBACK_MS);
    feedbackTimers.set(button, timer);
  }

  async function copyRefForEntities(entities: DiagramEntityNode[], button?: HTMLElement): Promise<void> {
    const text = entities.map((e) => formatRef(e, entityMap?.filePath)).join('\n');
    if (!text) return;
    const ok = await writeClipboardText(text, ownerDoc);
    if (button) setCopyFeedback(button, ok);
    if (ok) {
      onStatus(`已复制引用：${text}`);
    } else {
      onStatus(`复制失败，请手动复制：${text}`);
    }
  }

  async function handleAttachContext(): Promise<void> {
    const selected = getSelected();
    if (!entityMap || selected.length === 0 || !caps.canUpdateModelContext) return;
    const label = buildContextLabel(selected, entityMap);
    const text = buildContextPayloadText(selected, entityMap);
    try {
      await app.updateModelContext({
        content: [
          {
            type: 'text',
            text,
            _meta: {
              'com.google.antigravity/ui': { label },
            },
          },
        ],
      });
      onStatus(`已附加到对话上下文：${label}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      onStatus(`附加到上下文失败：${msg}`);
    }
  }

  async function handleSendMessage(targetNewChat: boolean): Promise<void> {
    const selected = getSelected();
    if (!entityMap || selected.length === 0 || !caps.canMessage) return;
    const text = buildPromptText(selected, entityMap, targetNewChat);
    const payload: Record<string, unknown> = {
      role: 'user',
      content: [{ type: 'text', text }],
    };
    if (targetNewChat) {
      payload._meta = {
        'com.google.antigravity/message': { target: 'new' },
      };
    }
    try {
      await app.sendMessage(payload);
      onStatus(targetNewChat ? '已在新会话中发起分析' : '已发送至当前对话');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      onStatus(`发送消息失败：${msg}`);
    }
  }

  async function handleOpenSource(button: HTMLElement): Promise<void> {
    const selected = getSelected();
    const first = selected[0];
    const filePath = entityMap?.filePath;
    if (!first || !filePath) return;

    const fallbackRef = formatRef(first, filePath);
    if (!caps.canToggleAuxPane || auxPaneUnsupported || typeof app.request !== 'function') {
      const ok = await writeClipboardText(fallbackRef, ownerDoc);
      setCopyFeedback(button, ok);
      onStatus(
        ok
          ? `当前宿主不支持侧栏跳源，已复制路径：${fallbackRef}`
          : `当前宿主不支持侧栏跳源，请手动打开：${fallbackRef}`
      );
      return;
    }

    try {
      const res = await app.request({
        method: AUX_PANE_METHOD,
        params: {
          tabType: 'fileView',
          uri: toFileUriLike(filePath),
        },
      });
      if (isRecord(res) && res.isError === true) {
        if (res.code === -32601) {
          auxPaneUnsupported = true;
          caps = { ...caps, canToggleAuxPane: false };
        }
        const ok = await writeClipboardText(fallbackRef, ownerDoc);
        setCopyFeedback(button, ok);
        onStatus(
          ok
            ? `已降级复制路径，可在编辑器中打开：${fallbackRef}`
            : `无法打开侧栏文件，请手动打开：${fallbackRef}`
        );
        return;
      }
      onStatus(`已在侧栏打开源文件：${fallbackRef}`);
    } catch (err) {
      if (isMethodNotFound(err)) {
        auxPaneUnsupported = true;
        caps = { ...caps, canToggleAuxPane: false };
      }
      const ok = await writeClipboardText(fallbackRef, ownerDoc);
      setCopyFeedback(button, ok);
      onStatus(
        ok
          ? `已降级复制路径，可在编辑器中打开：${fallbackRef}`
          : `无法打开侧栏文件，请手动打开：${fallbackRef}`
      );
    }
  }

  function createActionButton(
    doc: Document,
    opts: {
      action: string;
      label: string;
      ariaLabel?: string;
      title?: string;
      className: string;
      onClick: (button: HTMLElement) => void;
    }
  ): HTMLButtonElement {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = opts.className;
    btn.setAttribute('data-action', opts.action);
    btn.textContent = opts.label;
    if (opts.ariaLabel) {
      btn.setAttribute('aria-label', opts.ariaLabel);
    }
    if (opts.title) {
      btn.setAttribute('title', opts.title);
    }
    btn.addEventListener('click', (event) => {
      event.stopPropagation?.();
      opts.onClick(btn);
    });
    return btn;
  }

  function teardownToolbarKeyboard(): void {
    toolbarKeyCleanup?.();
    toolbarKeyCleanup = null;
  }

  function installRovingTabindex(toolbar: HTMLElement, items: HTMLButtonElement[]): void {
    if (supportsNativeFocusGroup() || items.length === 0) return;

    const applyActive = (activeIdx: number) => {
      for (let i = 0; i < items.length; i += 1) {
        items[i].tabIndex = i === activeIdx ? 0 : -1;
      }
    };
    applyActive(0);

    const onFocusIn = (event: Event) => {
      const idx = items.indexOf(event.target as HTMLButtonElement);
      if (idx >= 0) applyActive(idx);
    };
    const onKeyDown = (event: Event) => {
      const keyEvent = event as KeyboardEvent;
      const currentIdx = items.findIndex((btn) => btn.tabIndex === 0);
      const baseIdx = currentIdx >= 0 ? currentIdx : 0;
      let nextIdx = -1;

      if (keyEvent.key === 'ArrowRight') {
        nextIdx = (baseIdx + 1) % items.length;
      } else if (keyEvent.key === 'ArrowLeft') {
        nextIdx = (baseIdx - 1 + items.length) % items.length;
      } else if (keyEvent.key === 'Home') {
        nextIdx = 0;
      } else if (keyEvent.key === 'End') {
        nextIdx = items.length - 1;
      } else {
        return;
      }

      keyEvent.preventDefault?.();
      applyActive(nextIdx);
      items[nextIdx].focus?.();
    };

    toolbar.addEventListener('focusin', onFocusIn);
    toolbar.addEventListener('keydown', onKeyDown);
    toolbarKeyCleanup = () => {
      toolbar.removeEventListener('focusin', onFocusIn);
      toolbar.removeEventListener('keydown', onKeyDown);
    };
  }

  function renderBar(): void {
    teardownToolbarKeyboard();
    const selected = getSelected();
    if (!enabled || !entityMap || selected.length === 0 || !ownerDoc) {
      overlayMount.hidden = true;
      clearElementChildren(overlayMount);
      return;
    }

    clearElementChildren(overlayMount);
    overlayMount.hidden = false;
    overlayMount.setAttribute('role', 'toolbar');
    overlayMount.setAttribute('focusgroup', 'toolbar wrap');
    overlayMount.setAttribute('aria-label', '节点检查器操作栏');

    const summary = ownerDoc.createElement('span');
    summary.className = 'pele-inspector-summary';
    summary.setAttribute('data-role', 'summary');
    summary.style.fontSize = '12px';
    summary.style.whiteSpace = 'nowrap';
    if (selected.length === 1) {
      const first = selected[0];
      summary.textContent = `${first.label} · L${first.sourceStartLine}`;
    } else {
      summary.textContent = `已选 ${selected.length} 项`;
    }
    overlayMount.appendChild(summary);

    const sep = ownerDoc.createElement('span');
    sep.setAttribute('role', 'separator');
    sep.setAttribute('aria-orientation', 'vertical');
    sep.style.borderInlineStart = '1px solid var(--pele-border, #cecdc3)';
    sep.style.blockSize = '16px';
    overlayMount.appendChild(sep);

    const group = ownerDoc.createElement('div');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', '节点操作');
    group.style.display = 'inline-flex';
    group.style.alignItems = 'center';
    group.style.gap = '4px';

    const buttons: HTMLButtonElement[] = [];

    if (caps.canUpdateModelContext === true) {
      buttons.push(
        createActionButton(ownerDoc, {
          action: 'attach-context',
          label: '附加到对话',
          title: '附加所选实体到下一条消息上下文',
          className: 'pele-btn pele-btn-primary',
          onClick: () => {
            void handleAttachContext();
          },
        })
      );
    }

    if (caps.canMessage === true) {
      buttons.push(
        createActionButton(ownerDoc, {
          action: 'ask',
          label: '提问',
          title: '在当前对话中询问所选实体',
          className: 'pele-btn pele-btn-outline',
          onClick: () => {
            void handleSendMessage(false);
          },
        })
      );
      buttons.push(
        createActionButton(ownerDoc, {
          action: 'ask-new',
          label: '新会话',
          title: '在新的后台会话中分析所选实体',
          className: 'pele-btn pele-btn-outline',
          onClick: () => {
            void handleSendMessage(true);
          },
        })
      );
    }

    if (entityMap.filePath) {
      buttons.push(
        createActionButton(ownerDoc, {
          action: 'open-source',
          label: '打开源',
          title: `跳转至 ${formatRef(selected[0], entityMap.filePath)}`,
          className: 'pele-btn pele-btn-outline',
          onClick: (btn) => {
            void handleOpenSource(btn);
          },
        })
      );
    }

    buttons.push(
      createActionButton(ownerDoc, {
        action: 'copy-ref',
        label: '复制引用',
        title: '复制实体位置引用或 ID',
        className: 'pele-btn pele-btn-outline',
        onClick: (btn) => {
          void copyRefForEntities(selected, btn);
        },
      })
    );

    buttons.push(
      createActionButton(ownerDoc, {
        action: 'clear',
        label: '清除',
        ariaLabel: '清除选区',
        title: '清除选区 (Esc)',
        className: 'pele-btn',
        onClick: () => {
          clearSelection();
        },
      })
    );

    for (const btn of buttons) {
      group.appendChild(btn);
    }
    overlayMount.appendChild(group);
    installRovingTabindex(overlayMount, buttons);
  }

  function emitSelection(): void {
    onSelectionChange?.(getSelected());
  }

  function clearSelection(): void {
    if (selectedIds.size === 0 && overlayMount.hidden) {
      clearAttrOnSvg(getSvg(), 'data-pele-selected');
      return;
    }
    selectedIds.clear();
    clearAttrOnSvg(getSvg(), 'data-pele-selected');
    renderBar();
    emitSelection();
  }

  const onPointerOver = (event: Event): void => {
    if (!enabled || destroyed || isTargetInside(overlayMount, event.target)) return;
    const svg = getSvg();
    const boundary = svg ?? stageEl;
    const group = findClosestEntityGroup(event.target, boundary);
    if (!group) return;
    const id = group.getAttribute('data-id');
    if (!id || !entityById.has(id) || id === hoveredId) return;
    syncHover(id, group);
  };

  const onPointerOut = (event: Event): void => {
    if (!enabled || destroyed || !hoveredId) return;
    const pe = event as PointerEvent;
    const svg = getSvg();
    const boundary = svg ?? stageEl;
    const fromGroup = findClosestEntityGroup(pe.target, boundary);
    if (!fromGroup) return;
    const toGroup = findClosestEntityGroup(pe.relatedTarget ?? null, boundary);
    if (toGroup && toGroup.getAttribute('data-id') === hoveredId) return;
    clearHover();
  };

  const onPointerDown = (event: Event): void => {
    if (!enabled || destroyed || isTargetInside(overlayMount, event.target)) return;
    const pe = event as PointerEvent;
    if (typeof pe.button === 'number' && pe.button !== 0) return;
    pointerState = {
      pointerId: pe.pointerId ?? 0,
      startX: pe.clientX ?? 0,
      startY: pe.clientY ?? 0,
      moved: false,
    };
  };

  const onPointerMove = (event: Event): void => {
    if (!pointerState || destroyed) return;
    const pe = event as PointerEvent;
    if ((pe.pointerId ?? 0) !== pointerState.pointerId) return;
    const dx = (pe.clientX ?? 0) - pointerState.startX;
    const dy = (pe.clientY ?? 0) - pointerState.startY;
    if (Math.hypot(dx, dy) > dragThresholdPx) {
      pointerState.moved = true;
    }
  };

  const onPointerUp = (event: Event): void => {
    if (!enabled || destroyed) return;
    const pe = event as PointerEvent;
    if (pointerState && (pe.pointerId ?? 0) === pointerState.pointerId) {
      const wasDrag = pointerState.moved;
      pointerState = null;
      if (wasDrag) return;
    }
    if (isTargetInside(overlayMount, event.target)) return;
    if (typeof pe.button === 'number' && pe.button !== 0) return;

    const svg = getSvg();
    const boundary = svg ?? stageEl;
    const group = findClosestEntityGroup(pe.target, boundary);
    const id = group?.getAttribute('data-id') ?? null;

    if (id && entityById.has(id)) {
      const multi = Boolean(pe.shiftKey || pe.metaKey || pe.ctrlKey);
      if (multi) {
        if (selectedIds.has(id)) {
          selectedIds.delete(id);
        } else {
          selectedIds.add(id);
        }
      } else {
        selectedIds.clear();
        selectedIds.add(id);
      }
      syncSelectedAttrs(group);
      renderBar();
      emitSelection();
      return;
    }

    clearSelection();
  };

  const onKeyDown = (event: Event): void => {
    if (!enabled || destroyed) return;
    const ke = event as KeyboardEvent;
    if (ke.key === 'Escape' && selectedIds.size > 0) {
      clearSelection();
    }
  };

  rebuildIndex(entityMap);
  overlayMount.hidden = true;
  clearElementChildren(overlayMount);

  stageEl.addEventListener('pointerover', onPointerOver);
  stageEl.addEventListener('pointerout', onPointerOut);
  stageEl.addEventListener('pointerdown', onPointerDown);
  stageEl.addEventListener('pointermove', onPointerMove);
  stageEl.addEventListener('pointerup', onPointerUp);
  ownerDoc?.addEventListener('keydown', onKeyDown);

  return {
    updateEntityMap(map: DiagramEntityMap | null): void {
      entityMap = map;
      rebuildIndex(map);
      for (const id of Array.from(selectedIds)) {
        if (!entityById.has(id)) selectedIds.delete(id);
      }
      if (hoveredId && !entityById.has(hoveredId)) {
        clearHover();
      }
      syncSelectedAttrs();
      renderBar();
      emitSelection();
    },

    updateCapabilities(nextCaps: HostCapabilitiesSummary): void {
      caps = {
        ...nextCaps,
        canToggleAuxPane: auxPaneUnsupported ? false : nextCaps.canToggleAuxPane,
      };
      renderBar();
    },

    setEnabled(nextEnabled: boolean): void {
      enabled = nextEnabled;
      if (!enabled) {
        clearHover();
        clearAttrOnSvg(getSvg(), 'data-pele-selected');
        overlayMount.hidden = true;
        teardownToolbarKeyboard();
        clearElementChildren(overlayMount);
      } else {
        syncSelectedAttrs();
        renderBar();
      }
    },

    clearSelection,

    getSelected,

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      stageEl.removeEventListener('pointerover', onPointerOver);
      stageEl.removeEventListener('pointerout', onPointerOut);
      stageEl.removeEventListener('pointerdown', onPointerDown);
      stageEl.removeEventListener('pointermove', onPointerMove);
      stageEl.removeEventListener('pointerup', onPointerUp);
      ownerDoc?.removeEventListener('keydown', onKeyDown);
      teardownToolbarKeyboard();
      for (const timer of feedbackTimers.values()) {
        clearTimeout(timer);
      }
      feedbackTimers.clear();
      clearHover();
      clearAttrOnSvg(getSvg(), 'data-pele-selected');
      selectedIds.clear();
      overlayMount.hidden = true;
      clearElementChildren(overlayMount);
    },
  };
}
