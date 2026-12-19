/*
 * Pele Diagrams MCP Apps — Shared SEP-1865 Bridge & UI Primitives
 * SPDX-License-Identifier: MIT
 *
 * ZERO `pele` engine imports, ZERO `node:*` imports, ZERO browser persistence APIs.
 * Pure DOM helpers used only by Studio / File Viewer are tree-shaken cleanly
 * out of `dist/ui/card.html`.
 */
import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
  type McpUiHostCapabilities,
  type McpUiHostContext,
  type McpUiStyles,
  type McpUiTheme,
  type StandardSchemaV1,
} from '@modelcontextprotocol/ext-apps/app-with-deps';
import { getFixedSchemeForTheme, normalizeThemeMode, type ThemeMode } from '../core/palette.js';
import { observeHostAndSystemTheme } from '../core/svg-export-client.js';
import type {
  DiagramEntityMap,
  DiagramEntityNode,
  HeightMode,
  PeleErrorEnvelope,
  SaveDraftRequest,
  SaveDraftResponse,
} from '../mcp/schemas.js';

export const PELE_INTERNAL_RPC = {
  getState: 'pele_app_get_state',
  getItem: 'pele_app_get_item',
  saveBlock: 'pele_app_save_block',
  saveDraft: 'pele_app_save_draft',
  setPref: 'pele_app_set_pref',
} as const;

export const MAX_INLINE_RESULT_BYTES = 800 * 1024;
export const MCP_INLINE_MAX_HEIGHT = 10_000;
export const RPC_MAX_CONCURRENCY = 4;
export const DRAFT_DEBOUNCE_MS = 300;
export const DRAG_DEADZONE_PX = 5;

export interface HostCapabilitiesSummary {
  canServerTools: boolean;
  canMessage: boolean;
  canUpdateModelContext: boolean;
  canOpenLink: boolean;
  canToggleAuxPane: boolean;
  canWriteOpaqueResource: boolean;
}

export interface InspectorAppClient {
  updateModelContext(params: Record<string, unknown>): Promise<unknown>;
  sendMessage(params: Record<string, unknown>): Promise<unknown>;
  request?(
    params: { method: string; params?: Record<string, unknown> },
    schema?: unknown
  ): Promise<unknown>;
  openLink?(params: { url: string }): Promise<unknown>;
}

export interface NodeInspectorOptions {
  app: InspectorAppClient;
  overlayMount: HTMLElement;
  stageEl: HTMLElement;
  getSvg: () => SVGSVGElement | null;
  getEntityMap: () => DiagramEntityMap | null;
  getCapabilities: () => HostCapabilitiesSummary;
  onStatus: (message: string) => void;
  onSelectionChange?: (selected: DiagramEntityNode[]) => void;
  enabled?: boolean;
  dragThresholdPx?: number;
}

export interface NodeInspectorHandle {
  updateEntityMap(map: DiagramEntityMap | null): void;
  updateCapabilities(caps: HostCapabilitiesSummary): void;
  setEnabled(enabled: boolean): void;
  clearSelection(): void;
  getSelected(): DiagramEntityNode[];
  destroy(): void;
}

export type NodeInspectorFactory = (options: NodeInspectorOptions) => NodeInspectorHandle;

export interface ThemeOptionSpec {
  group?: string;
  value: ThemeMode;
  label: string;
}

/** Compact theme labels prevent toolbar bloat on narrow 820px cards (DESIGN.md §7.1 #1). */
export const THEME_OPTION_SPECS: readonly ThemeOptionSpec[] = [
  { value: 'host', label: 'Host' },
  { group: 'Flexoki 暖墨', value: 'flexoki', label: 'Flexoki 自动' },
  { group: 'Flexoki 暖墨', value: 'flexoki-light', label: 'Flexoki 浅' },
  { group: 'Flexoki 暖墨', value: 'flexoki-dark', label: 'Flexoki 深' },
  { group: 'Gov 政务', value: 'gov', label: 'Gov 自动' },
  { group: 'Gov 政务', value: 'gov-light', label: 'Gov 浅' },
  { group: 'Gov 政务', value: 'gov-dark', label: 'Gov 深' },
  { group: 'GitHub Primer', value: 'github', label: 'GitHub 自动' },
  { group: 'GitHub Primer', value: 'github-light', label: 'GitHub 浅' },
  { group: 'GitHub Primer', value: 'github-dark', label: 'GitHub 深' },
  { value: 'print-mono', label: 'Mono 打印' },
];

export function buildThemeSelectOptions(
  selectEl: HTMLSelectElement,
  currentTheme: ThemeMode
): void {
  const normalized = normalizeThemeMode(currentTheme);
  selectEl.replaceChildren();

  const groups = new Map<string, HTMLOptGroupElement>();
  for (const spec of THEME_OPTION_SPECS) {
    const opt = document.createElement('option');
    opt.value = spec.value;
    opt.textContent = spec.label;
    opt.selected = spec.value === normalized;

    if (spec.group) {
      let optGroup = groups.get(spec.group);
      if (!optGroup) {
        optGroup = document.createElement('optgroup');
        optGroup.label = spec.group;
        groups.set(spec.group, optGroup);
        selectEl.append(optGroup);
      }
      optGroup.append(opt);
    } else {
      selectEl.append(opt);
    }
  }
  selectEl.value = normalized;
}

/** Zero-dependency @standard-schema/spec v1 passthrough validator (avoids extra zod schemas). */
export function createPassthroughSchema<T>(): StandardSchemaV1<unknown, T> {
  return {
    '~standard': {
      version: 1,
      vendor: 'pele-diagrams',
      validate: (value: unknown) => ({ value: value as T }),
    },
  };
}

/** FIFO queue with max concurrency ceiling (4) and in-flight request deduplication. */
export class RpcQueue {
  private active = 0;
  private readonly queue: Array<() => void> = [];
  private readonly inflight = new Map<string, Promise<unknown>>();

  constructor(private readonly maxConcurrency = RPC_MAX_CONCURRENCY) {
    if (!Number.isInteger(maxConcurrency) || maxConcurrency < 1) {
      throw new RangeError(`maxConcurrency must be a positive integer, got ${maxConcurrency}`);
    }
  }

  enqueue<T>(dedupKey: string | null, task: () => Promise<T>): Promise<T> {
    if (dedupKey !== null) {
      const existing = this.inflight.get(dedupKey);
      if (existing) return existing as Promise<T>;
    }

    const promise = new Promise<T>((resolve, reject) => {
      const run = () => {
        this.active += 1;
        let resultPromise: Promise<T>;
        try {
          resultPromise = Promise.resolve(task());
        } catch (err) {
          resultPromise = Promise.reject(err);
        }
        resultPromise.then(resolve, reject).finally(() => {
          this.active -= 1;
          if (dedupKey !== null) {
            this.inflight.delete(dedupKey);
          }
          this.drain();
        });
      };

      if (this.active < this.maxConcurrency) {
        run();
      } else {
        this.queue.push(run);
      }
    });

    if (dedupKey !== null) {
      this.inflight.set(dedupKey, promise);
    }
    return promise;
  }

  private drain(): void {
    while (this.active < this.maxConcurrency && this.queue.length > 0) {
      const next = this.queue.shift();
      next?.();
    }
  }

  get pendingCount(): number {
    return this.queue.length;
  }

  get activeCount(): number {
    return this.active;
  }

  get inflightCount(): number {
    return this.inflight.size;
  }
}

/** 300ms debounced eager draft persistence controller (server-backed, zero client persistence). */
export class DraftAutosaveController {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending: SaveDraftRequest | null = null;
  private disposed = false;

  constructor(
    private readonly saveFn: (payload: SaveDraftRequest) => Promise<SaveDraftResponse | null>,
    private readonly delayMs = DRAFT_DEBOUNCE_MS
  ) {}

  schedule(payload: SaveDraftRequest): void {
    if (this.disposed) return;
    this.pending = payload;
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.delayMs);
  }

  async flush(): Promise<void> {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const payload = this.pending;
    this.pending = null;
    if (!payload || this.disposed) return;
    try {
      await this.saveFn(payload);
    } catch {
      // Best-effort draft save; callers may inspect server responses directly inside saveFn.
    }
  }

  cancel(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.pending = null;
  }

  dispose(): void {
    this.cancel();
    this.disposed = true;
  }

  get hasPending(): boolean {
    return this.pending !== null;
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readResourceWriteCapability(ctx: McpUiHostContext | Record<string, unknown> | undefined): boolean {
  if (!ctx || !isRecord(ctx)) return false;
  const agyResources = ctx['com.google.antigravity/resources'];
  if (!isRecord(agyResources)) return false;
  return agyResources.write === true;
}

export function summarizeHostCapabilities(
  caps: McpUiHostCapabilities | undefined,
  hostContext?: McpUiHostContext | Record<string, unknown>,
  auxPaneSupported = true
): HostCapabilitiesSummary {
  return {
    canServerTools: Boolean(caps?.serverTools),
    canMessage: Boolean(caps?.message),
    canUpdateModelContext: Boolean(caps?.updateModelContext),
    canOpenLink: Boolean(caps?.openLinks),
    canToggleAuxPane: auxPaneSupported,
    canWriteOpaqueResource: readResourceWriteCapability(hostContext),
  };
}

export function readHostMaxHeight(ctx: McpUiHostContext | Record<string, unknown> | undefined): number | undefined {
  if (!ctx || !isRecord(ctx)) return undefined;
  const dims = ctx.containerDimensions;
  if (!isRecord(dims)) return undefined;
  const maxH = typeof dims.maxHeight === 'number' && Number.isFinite(dims.maxHeight) ? dims.maxHeight : undefined;
  if (maxH !== undefined && maxH > 0) return Math.round(maxH);
  const fixedH = typeof dims.height === 'number' && Number.isFinite(dims.height) ? dims.height : undefined;
  return fixedH !== undefined && fixedH > 0 ? Math.round(fixedH) : undefined;
}

/**
 * Syncs host theme and SEP-1865 `styles.variables` strictly onto `containerEl`
 * (never writes `--pele-*` tokens onto host root selector).
 */
export function syncHostContext(
  containerEl: HTMLElement | null,
  ctx: McpUiHostContext | Record<string, unknown> | undefined
): { theme?: McpUiTheme; maxHeight?: number; canWriteResource: boolean } {
  const rawTheme = ctx && isRecord(ctx) && (ctx.theme === 'light' || ctx.theme === 'dark') ? ctx.theme : undefined;
  const styles = ctx && isRecord(ctx) && isRecord(ctx.styles) ? ctx.styles : undefined;
  const variables = styles && isRecord(styles.variables) ? (styles.variables as McpUiStyles) : undefined;

  if (rawTheme && typeof document !== 'undefined') {
    applyDocumentTheme(rawTheme);
  }
  if (containerEl && variables) {
    applyHostStyleVariables(variables, containerEl);
  }
  if (containerEl && rawTheme) {
    const activeMode = containerEl.getAttribute('data-theme-mode') || 'host';
    if (activeMode === 'host') {
      containerEl.setAttribute('data-resolved-theme', rawTheme);
    }
  }

  return {
    theme: rawTheme,
    maxHeight: readHostMaxHeight(ctx),
    canWriteResource: readResourceWriteCapability(ctx),
  };
}

/** Applies one of the 11 Pele theme modes onto a scoped container element. */
export function applyPeleThemeMode(
  rootEl: HTMLElement,
  rawMode: string,
  prevStopObserver: (() => void) | null,
  hostTheme?: McpUiTheme
): { mode: ThemeMode; stopObserver: (() => void) | null } {
  prevStopObserver?.();
  const mode = normalizeThemeMode(rawMode);
  rootEl.setAttribute('data-theme-mode', mode);

  if (mode === 'host') {
    if (hostTheme === 'light' || hostTheme === 'dark') {
      rootEl.setAttribute('data-resolved-theme', hostTheme);
      return { mode, stopObserver: null };
    }
    const stop = observeHostAndSystemTheme(rootEl, null);
    return { mode, stopObserver: stop };
  }

  const fixed = getFixedSchemeForTheme(mode);
  const stop = observeHostAndSystemTheme(rootEl, fixed);
  return { mode, stopObserver: stop };
}

export interface ComputeCardHeightInput {
  diagramWidth: number;
  diagramHeight: number;
  containerWidth?: number;
  heightMode?: HeightMode;
  fixedHeight?: number;
  payloadMaxHeight?: number;
  hostMaxHeight?: number;
  headerHeight?: number;
  /** Optional vertical chrome outside header + diagram canvas (body padding, card border, docked inspector bar). */
  chromeHeight?: number;
  padding?: number;
}

/** Pure `<10ms` initial sizing calculation for inline `card.html`. */
export function computeCardFrameHeight(input: ComputeCardHeightInput): {
  canvasHeight: number;
  totalHeight: number;
  effectiveMaxHeight: number;
} {
  const hostCap =
    typeof input.hostMaxHeight === 'number' && Number.isFinite(input.hostMaxHeight) && input.hostMaxHeight > 0
      ? Math.round(input.hostMaxHeight)
      : MCP_INLINE_MAX_HEIGHT;
  const payloadCap =
    typeof input.payloadMaxHeight === 'number' &&
    Number.isFinite(input.payloadMaxHeight) &&
    input.payloadMaxHeight > 0
      ? Math.min(MCP_INLINE_MAX_HEIGHT, Math.max(200, Math.round(input.payloadMaxHeight)))
      : hostCap;
  const effectiveMaxHeight = Math.min(hostCap, payloadCap);

  const stageWidth = Math.max(240, Math.round(input.containerWidth || 720));
  const safeW = Math.max(1, input.diagramWidth || 640);
  const safeH = Math.max(1, input.diagramHeight || 360);
  const fitScale = Math.min(1, Math.max(0.2, (stageWidth - 24) / safeW));
  const pad = input.padding ?? 28;
  const naturalCanvas = Math.ceil(safeH * fitScale + pad);

  let canvasHeight: number;
  if (input.heightMode === 'fixed' && typeof input.fixedHeight === 'number' && Number.isFinite(input.fixedHeight)) {
    canvasHeight = Math.min(effectiveMaxHeight, Math.max(120, Math.round(input.fixedHeight)));
  } else if (input.heightMode === 'compact') {
    canvasHeight = Math.min(416, Math.max(140, naturalCanvas));
  } else {
    canvasHeight = Math.min(effectiveMaxHeight, Math.max(120, naturalCanvas));
  }

  const headerH = input.headerHeight ?? 44;
  const chromeH =
    typeof input.chromeHeight === 'number' && Number.isFinite(input.chromeHeight) && input.chromeHeight > 0
      ? Math.ceil(input.chromeHeight)
      : 0;
  return {
    canvasHeight,
    totalHeight: canvasHeight + headerH + chromeH,
    effectiveMaxHeight,
  };
}

/** Browser-safe and Node-safe UTF-8 base64 decoder (zero mojibake on CJK). */
export function decodeBase64Utf8(base64: string): string {
  const normalized = base64.replace(/\s+/g, '');
  if (!normalized) return '';
  if (typeof Buffer !== 'undefined' && typeof Buffer.from === 'function') {
    return Buffer.from(normalized, 'base64').toString('utf8');
  }
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

/** Browser-safe deterministic 16-char lowercase hex hash matching DRAFT_KEY_HEX_RE. */
export function computeDraftKeyHex(input: string): string {
  const data = new TextEncoder().encode(input);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ 0x9e3779b9;
  for (let i = 0; i < data.length; i += 1) {
    const byte = data[i];
    h1 ^= byte;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= byte + i;
    h2 = Math.imul(h2, 0x85ebca6b);
    h2 ^= h2 >>> 13;
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${part1}${part2}`;
}

export function safeSlugify(text: string): string {
  const cleaned = text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_-]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'diagram';
}

export interface LineDiffSummary {
  localLines: number;
  diskLines: number;
  firstDiffLine: number | null;
}

export function createLineDiffSummary(localCode: string, diskCode: string): LineDiffSummary {
  const localArr = localCode.replace(/\r\n/g, '\n').split('\n');
  const diskArr = diskCode.replace(/\r\n/g, '\n').split('\n');
  const maxLen = Math.max(localArr.length, diskArr.length);
  let firstDiffLine: number | null = null;
  for (let i = 0; i < maxLen; i += 1) {
    if (localArr[i] !== diskArr[i]) {
      firstDiffLine = i + 1;
      break;
    }
  }
  return {
    localLines: localArr.length,
    diskLines: diskArr.length,
    firstDiffLine,
  };
}

export function isMethodNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { code?: unknown; message?: unknown };
  if (rec.code === -32601) return true;
  if (typeof rec.message === 'string' && /-32601|method not found/i.test(rec.message)) return true;
  return false;
}

export function isRpcErrorEnvelope(value: unknown): value is PeleErrorEnvelope {
  return (
    isRecord(value) &&
    value.ok === false &&
    typeof value.code === 'string' &&
    typeof value.status === 'number' &&
    typeof value.error === 'string'
  );
}

export async function callInternalRpc<T>(
  app: App,
  queue: RpcQueue,
  toolName: string,
  args: Record<string, unknown>,
  dedupKey: string | null = null
): Promise<
  | { ok: true; data: T }
  | { ok: false; envelope: PeleErrorEnvelope | null; message: string }
> {
  try {
    const result = await queue.enqueue(dedupKey, () =>
      app.callServerTool({
        name: toolName,
        arguments: args,
      })
    );
    const structured = result.structuredContent;
    if (result.isError || isRpcErrorEnvelope(structured)) {
      const envelope = isRpcErrorEnvelope(structured) ? structured : null;
      const textBlock = Array.isArray(result.content)
        ? result.content.find(
            (c): c is { type: 'text'; text: string } =>
              isRecord(c) && c.type === 'text' && typeof c.text === 'string'
          )
        : undefined;
      return {
        ok: false,
        envelope,
        message: envelope?.error || textBlock?.text || `RPC ${toolName} failed`,
      };
    }
    return {
      ok: true,
      data: structured as T,
    };
  } catch (err) {
    return {
      ok: false,
      envelope: null,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

interface ResourceReadWireResult {
  contents?: Array<{
    uri?: string;
    mimeType?: string;
    text?: string;
    blob?: string;
  }>;
}

export async function readOpaqueFileResource(
  app: App,
  uri: string
): Promise<{ text: string; mimeType?: string; encoding: 'text' | 'blob' }> {
  const schema = createPassthroughSchema<ResourceReadWireResult>();
  const raw = await app.request(
    {
      method: 'resources/read',
      params: { uri },
    },
    schema
  );
  const first = Array.isArray(raw.contents) ? raw.contents[0] : undefined;
  if (!first) {
    throw new Error(`Empty resources/read response for ${uri}`);
  }
  if (typeof first.text === 'string') {
    return { text: first.text, mimeType: first.mimeType, encoding: 'text' };
  }
  if (typeof first.blob === 'string') {
    return { text: decodeBase64Utf8(first.blob), mimeType: first.mimeType, encoding: 'blob' };
  }
  throw new Error(`Resource ${uri} contains neither text nor blob payload`);
}

export async function writeOpaqueFileResource(
  app: App,
  uri: string,
  text: string,
  canWrite: boolean
): Promise<
  | { ok: true }
  | { ok: false; code: 'UNSUPPORTED' | 'METHOD_NOT_FOUND' | 'WRITE_ERROR'; message: string }
> {
  if (!canWrite) {
    return {
      ok: false,
      code: 'UNSUPPORTED',
      message: 'Host does not advertise com.google.antigravity/resources.write',
    };
  }
  try {
    const schema = createPassthroughSchema<{ isError?: boolean; error?: string }>();
    const res = await app.request(
      {
        method: 'com.google.antigravity/resources/write',
        params: { uri, text },
      },
      schema
    );
    if (res && res.isError) {
      return {
        ok: false,
        code: 'WRITE_ERROR',
        message: typeof res.error === 'string' ? res.error : 'Host rejected file write',
      };
    }
    return { ok: true };
  } catch (err) {
    if (isMethodNotFoundError(err)) {
      return {
        ok: false,
        code: 'METHOD_NOT_FOUND',
        message: 'Host returned -32601 (resources/write not implemented)',
      };
    }
    return {
      ok: false,
      code: 'WRITE_ERROR',
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

export function createInspectorClient(
  app: App,
  onAuxPaneUnsupported: () => void
): InspectorAppClient {
  return {
    updateModelContext: (params) =>
      app.updateModelContext(params as Parameters<App['updateModelContext']>[0]),
    sendMessage: (params) => app.sendMessage(params as Parameters<App['sendMessage']>[0]),
    request: async (req, schema) => {
      try {
        const resultSchema = (schema ?? createPassthroughSchema<Record<string, unknown>>()) as StandardSchemaV1;
        return await app.request(
          { method: req.method, params: req.params },
          resultSchema
        );
      } catch (err) {
        if (req.method === 'com.google.antigravity/toggle-aux-pane' && isMethodNotFoundError(err)) {
          onAuxPaneUnsupported();
          return { isError: true, code: -32601 };
        }
        throw err;
      }
    },
    openLink: (params) => app.openLink(params),
  };
}

export function createMcpApp(name: string, version = '1.0.0'): App {
  return new App({ name, version }, {}, { autoResize: true });
}

/** Hides wrapped orphan vertical separators with opacity: 0 (keeps a11y tree intact). */
export function wireToolbarSeparatorWrap(toolbar: HTMLElement): () => void {
  const update = () => {
    const seps = Array.from(toolbar.querySelectorAll<HTMLElement>('[role="separator"]'));
    for (const sep of seps) {
      sep.classList.remove('is-wrapped');
    }
    for (const sep of seps) {
      const prev = sep.previousElementSibling as HTMLElement | null;
      const next = sep.nextElementSibling as HTMLElement | null;
      if (!prev || !next) {
        sep.classList.add('is-wrapped');
        continue;
      }
      const sr = sep.getBoundingClientRect();
      const pr = prev.getBoundingClientRect();
      const nr = next.getBoundingClientRect();
      const sameRowPrev = Math.abs(sr.top - pr.top) < 12;
      const sameRowNext = Math.abs(sr.top - nr.top) < 12;
      if (!sameRowPrev || !sameRowNext) {
        sep.classList.add('is-wrapped');
      }
    }
  };
  update();
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => requestAnimationFrame(update));
    ro.observe(toolbar);
    return () => ro.disconnect();
  }
  return () => {};
}

/* =========================================================================
 * Shared Studio / File Viewer DOM Helpers (tree-shaken out of card.html)
 * ========================================================================= */

export interface EditorGutterController {
  sync(errorLine?: number | null): void;
  jumpToLine(line: number): void;
}

export function attachEditorGutter(
  textarea: HTMLTextAreaElement,
  gutterEl: HTMLElement,
  highlightEl: HTMLElement
): EditorGutterController {
  const LINE_HEIGHT = 20;
  const PAD_TOP = 10;
  let currentErrorLine: number | null = null;

  const syncScroll = () => {
    gutterEl.scrollTop = textarea.scrollTop;
    if (currentErrorLine !== null && currentErrorLine >= 1) {
      const top = PAD_TOP + (currentErrorLine - 1) * LINE_HEIGHT - textarea.scrollTop;
      highlightEl.style.top = `${top}px`;
      highlightEl.hidden = false;
    } else {
      highlightEl.hidden = true;
    }
  };

  const sync = (errorLine: number | null = currentErrorLine) => {
    currentErrorLine = errorLine && errorLine > 0 ? Math.floor(errorLine) : null;
    const count = Math.max(1, textarea.value.split('\n').length);
    const frag = document.createDocumentFragment();
    for (let i = 1; i <= count; i += 1) {
      const span = document.createElement('span');
      span.className = i === currentErrorLine ? 'pele-gutter-row is-error' : 'pele-gutter-row';
      span.textContent = String(i);
      frag.append(span);
    }
    gutterEl.replaceChildren(frag);
    syncScroll();
  };

  const jumpToLine = (line: number) => {
    const lines = textarea.value.split('\n');
    const targetIdx = Math.min(Math.max(0, Math.floor(line) - 1), Math.max(0, lines.length - 1));
    let offset = 0;
    for (let i = 0; i < targetIdx; i += 1) {
      offset += lines[i].length + 1;
    }
    const endOffset = offset + (lines[targetIdx]?.length ?? 0);
    textarea.focus();
    textarea.setSelectionRange(offset, endOffset);
    const targetTop = Math.max(0, targetIdx * LINE_HEIGHT - textarea.clientHeight / 3);
    textarea.scrollTop = targetTop;
    syncScroll();
  };

  textarea.addEventListener('scroll', syncScroll, { passive: true });
  sync(null);
  return { sync, jumpToLine };
}

export type HashConflictChoice = 'reload' | 'copy' | 'cancel';

export interface HashConflictDialogInfo {
  localHash: string;
  localCode: string;
  diskHash: string;
  diskCode: string;
}

export function openHashConflictDialog(
  dialog: HTMLDialogElement,
  info: HashConflictDialogInfo
): Promise<HashConflictChoice> {
  const diff = createLineDiffSummary(info.localCode, info.diskCode);
  const localHashEl = dialog.querySelector('#conflict-local-hash');
  const localLinesEl = dialog.querySelector('#conflict-local-lines');
  const diskHashEl = dialog.querySelector('#conflict-disk-hash');
  const diskLinesEl = dialog.querySelector('#conflict-disk-lines');
  const noteEl = dialog.querySelector('#conflict-diff-note');

  if (localHashEl) localHashEl.textContent = `hash: ${info.localHash || '-'}`;
  if (localLinesEl) localLinesEl.textContent = `${diff.localLines} 行`;
  if (diskHashEl) diskHashEl.textContent = `hash: ${info.diskHash || '-'}`;
  if (diskLinesEl) diskLinesEl.textContent = `${diff.diskLines} 行`;
  if (noteEl) {
    noteEl.textContent =
      diff.firstDiffLine !== null
        ? `首处差异：第 ${diff.firstDiffLine} 行（本地 ${diff.localLines} 行 vs 磁盘 ${diff.diskLines} 行）`
        : `内容哈希不同（本地 ${diff.localLines} 行 vs 磁盘 ${diff.diskLines} 行）`;
  }

  return new Promise((resolve) => {
    const onClose = () => {
      const value = dialog.returnValue;
      dialog.returnValue = '';
      dialog.removeEventListener('close', onClose);
      if (value === 'reload' || value === 'copy') {
        resolve(value);
      } else {
        resolve('cancel');
      }
    };
    dialog.addEventListener('close', onClose);
    dialog.showModal();
  });
}

export function openConfirmDiscardDialog(
  dialog: HTMLDialogElement,
  message?: string
): Promise<boolean> {
  if (message) {
    const bodyEl = dialog.querySelector('.pele-dialog-body');
    if (bodyEl) bodyEl.textContent = message;
  }
  return new Promise((resolve) => {
    const onClose = () => {
      const value = dialog.returnValue;
      dialog.returnValue = '';
      dialog.removeEventListener('close', onClose);
      resolve(value === 'discard');
    };
    dialog.addEventListener('close', onClose);
    dialog.showModal();
  });
}
