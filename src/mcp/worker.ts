import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { renderAsciiDiagram } from '../core/ascii-renderer.js';
import { checkDiagramPaths } from '../core/checker.js';
import { extractMermaidBlocks, hashCode, writeFileAtomic } from '../core/markdown.js';
import { extractDiagramEntityMap } from '../core/node-map.js';
import { normalizeThemeMode, type ThemeMode } from '../core/palette.js';
import {
  isPathInsideAllowedRoots,
  isValidConversationId,
  resolveBrainDir,
  slugify,
} from '../core/platform.js';
import { renderDiagram, validateDiagram } from '../core/renderer.js';
import {
  BLOB_ID_RE,
  DEFAULT_BLOB_LIMITS,
  readDraft,
  upsertStudioItem,
} from '../core/studio-store.js';
import {
  buildWorkspaceStateSnapshot,
  collectAllowedRoots,
  getItemPayload,
  makeAppError,
  normalizeDraftKey,
  persistOversizedBlob,
  readEffectivePreferences,
  resolvePathOrUri,
  saveDiagramWithFourGates,
  saveDraftRecord,
  writeEffectivePreferences,
} from '../preview/studio-ops.js';
import {
  LEGACY_TOOL_ALIASES,
  MAX_INLINE_RESULT_BYTES,
  MAX_UI_RESOURCE_BYTES,
  MCP_APP_MIME_TYPE,
  MCP_APPS_SCHEMA_VERSION,
  MCP_INLINE_MAX_HEIGHT,
  RESOURCES,
  THEME_MODES,
  TOOLS,
  UI_CARD_URI,
  UI_FILE_VIEWER_URI,
  UI_RESOURCE_FILES,
  UI_STUDIO_URI,
  type AppRpcError,
  type GetStateResponse,
  type HeightMode,
  type PeleBlobRecord,
  type PeleOpenStudioStructuredContent,
  type PeleRenderCardStructuredContent,
  type SaveKind,
  type SetPrefRequest,
  type SetPrefResponse,
  type ToolDef,
  type UiResourceDef,
} from './schemas.js';

export { LEGACY_TOOL_ALIASES, RESOURCES, RESOURCES as UI_RESOURCES, TOOLS };
export type { ToolDef, UiResourceDef };

export interface ToolCallContext {
  conversationId?: string;
  hostSupportsUi?: boolean;
  workspaceRoots?: string[];
}

export interface SessionContext {
  hostSupportsUi: boolean;
  protocolVersion: string;
  workspaceRoots: string[];
}

export interface ResourceReadResult {
  result?: {
    contents: Array<{
      uri: string;
      mimeType: typeof MCP_APP_MIME_TYPE;
      text: string;
      _meta: UiResourceDef['_meta'];
    }>;
  };
  error?: {
    code: number;
    message: string;
  };
}

const VALID_THEME_SET: ReadonlySet<string> = new Set(THEME_MODES);

export function detectHostSupportsUi(params: Record<string, unknown> | undefined): boolean {
  const caps =
    typeof params?.capabilities === 'object' && params.capabilities !== null
      ? (params.capabilities as Record<string, unknown>)
      : undefined;
  const exts =
    typeof caps?.extensions === 'object' && caps.extensions !== null
      ? (caps.extensions as Record<string, unknown>)
      : undefined;
  return Boolean(exts && Object.prototype.hasOwnProperty.call(exts, 'io.modelcontextprotocol/ui'));
}

export function extractConversationId(params: Record<string, unknown> | undefined): string | undefined {
  if (!params) return process.env.ANTIGRAVITY_CONVERSATION_ID?.trim() || undefined;
  const meta =
    typeof params._meta === 'object' && params._meta !== null
      ? (params._meta as Record<string, unknown>)
      : undefined;
  const fromMeta = meta?.['antigravity.google/conversation_id'];
  if (typeof fromMeta === 'string' && fromMeta.trim()) return fromMeta.trim();

  const args =
    typeof params.arguments === 'object' && params.arguments !== null
      ? (params.arguments as Record<string, unknown>)
      : undefined;
  const fromArgs = args?.conversationId ?? args?.conversation_id;
  if (typeof fromArgs === 'string' && fromArgs.trim()) return fromArgs.trim();

  return process.env.ANTIGRAVITY_CONVERSATION_ID?.trim() || undefined;
}

function normalizeContext(context?: string | ToolCallContext): ToolCallContext {
  if (typeof context === 'string') {
    return {
      conversationId: context,
      hostSupportsUi: false,
      workspaceRoots: [],
    };
  }
  return {
    conversationId: context?.conversationId,
    hostSupportsUi: Boolean(context?.hostSupportsUi),
    workspaceRoots: Array.isArray(context?.workspaceRoots) ? context.workspaceRoots : [],
  };
}

function resolveWorkspaceRoots(argRoots: unknown, sessionRoots: string[] | undefined): string[] {
  const cleanSessionRoots: string[] = [];
  if (Array.isArray(sessionRoots)) {
    for (const entry of sessionRoots) {
      if (typeof entry !== 'string' || !entry.trim()) continue;
      try {
        const resolved = resolvePathOrUri(entry);
        if (resolved) cleanSessionRoots.push(resolved);
      } catch {
        // Ignore malformed session root URI entries
      }
    }
  }

  const parsed: string[] = [];
  if (Array.isArray(argRoots)) {
    for (const entry of argRoots) {
      if (typeof entry !== 'string' || !entry.trim()) continue;
      try {
        const resolved = resolvePathOrUri(entry);
        if (resolved) parsed.push(resolved);
      } catch {
        // Ignore malformed workspace URI entries
      }
    }
  }

  // P-003 guard: once the MCP session establishes authoritative workspace roots,
  // never allow untrusted caller-supplied args.workspaceRoots to widen access.
  if (cleanSessionRoots.length > 0) {
    if (parsed.length === 0) return cleanSessionRoots;
    const clamped = parsed.filter((candidate) =>
      isPathInsideAllowedRoots(candidate, cleanSessionRoots)
    );
    return clamped.length > 0 ? clamped : cleanSessionRoots;
  }

  return parsed;
}

function resolveDefaultArtifactPath(
  convId: string | undefined,
  title: string,
  hash6: string,
  ext: 'svg'
): string {
  const filename = `pele-${slugify(title)}-${hash6}.${ext}`;
  if (isValidConversationId(convId)) {
    return path.join(resolveBrainDir(convId), filename);
  }
  return path.join(os.tmpdir(), 'pele-diagrams', filename);
}

function parseInlineHeight(value: unknown): { heightMode: HeightMode; fixedHeight?: number } {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return {
      heightMode: 'fixed',
      fixedHeight: Math.min(MCP_INLINE_MAX_HEIGHT, Math.max(120, Math.round(value))),
    };
  }
  if (typeof value === 'string') {
    const trimmed = value.trim().toLowerCase();
    if (trimmed === 'compact') {
      return { heightMode: 'compact' };
    }
    if (!trimmed || trimmed === 'auto') {
      return { heightMode: 'auto' };
    }
    const numeric = Number(trimmed.replace(/px$/i, ''));
    if (Number.isFinite(numeric) && numeric > 0) {
      return {
        heightMode: 'fixed',
        fixedHeight: Math.min(MCP_INLINE_MAX_HEIGHT, Math.max(120, Math.round(numeric))),
      };
    }
  }
  return { heightMode: 'auto' };
}

function parseInlineMaxHeight(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.min(MCP_INLINE_MAX_HEIGHT, Math.max(200, Math.round(value)));
  }
  return MCP_INLINE_MAX_HEIGHT;
}

export function textResult(data: unknown, isError = false): Record<string, unknown> {
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
    ...(isError ? { isError: true } : {}),
  };
}

function structuredResult<T extends object>(
  structuredContent: T,
  text: string,
  isError = false
): Record<string, unknown> {
  return {
    content: [{ type: 'text', text }],
    structuredContent,
    ...(isError ? { isError: true } : {}),
  };
}

function appErrorResult(err: AppRpcError): Record<string, unknown> {
  return structuredResult(err, JSON.stringify(err), true);
}

export function handleResourcesList(): { resources: readonly UiResourceDef[] } {
  return { resources: RESOURCES };
}

function readContainedFile(
  candidate: string,
  allowedRoot: string,
  uri: string,
  sourceLabel: string
): { html?: string; notFound?: boolean; error?: { code: number; message: string } } {
  if (!isPathInsideAllowedRoots(candidate, [allowedRoot])) {
    return {
      error: {
        code: -32603,
        message: `${sourceLabel} path for "${uri}" escapes allowed directory.`,
      },
    };
  }

  let lstat: fs.Stats;
  try {
    lstat = fs.lstatSync(candidate);
  } catch (err) {
    const errno = (err as NodeJS.ErrnoException).code;
    if (errno === 'ENOENT') {
      return { notFound: true };
    }
    return {
      error: {
        code: -32603,
        message: `Failed to stat ${sourceLabel} resource "${uri}": ${err instanceof Error ? err.message : String(err)}`,
      },
    };
  }

  let resolvedCandidate = candidate;
  if (lstat.isSymbolicLink()) {
    try {
      resolvedCandidate = fs.realpathSync(candidate);
    } catch {
      return {
        error: {
          code: -32603,
          message: `${sourceLabel} symlink for "${uri}" could not be resolved safely.`,
        },
      };
    }
    if (!isPathInsideAllowedRoots(resolvedCandidate, [allowedRoot])) {
      return {
        error: {
          code: -32603,
          message: `${sourceLabel} symlink for "${uri}" escapes allowed directory.`,
        },
      };
    }
  }

  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolvedCandidate);
  } catch (err) {
    return {
      error: {
        code: -32603,
        message: `Failed to stat ${sourceLabel} resource "${uri}": ${err instanceof Error ? err.message : String(err)}`,
      },
    };
  }

  if (!stat.isFile()) {
    return {
      error: {
        code: -32603,
        message: `${sourceLabel} resource "${uri}" is not a regular file.`,
      },
    };
  }

  if (stat.size > MAX_UI_RESOURCE_BYTES) {
    return {
      error: {
        code: -32603,
        message: `UI resource "${uri}" exceeds ${MAX_UI_RESOURCE_BYTES} bytes limit.`,
      },
    };
  }

  try {
    const html = fs.readFileSync(resolvedCandidate, 'utf8');
    if (!html.length) {
      return {
        error: {
          code: -32603,
          message: `UI resource "${uri}" is empty.`,
        },
      };
    }
    if (Buffer.byteLength(html, 'utf8') > MAX_UI_RESOURCE_BYTES) {
      return {
        error: {
          code: -32603,
          message: `UI resource "${uri}" exceeds ${MAX_UI_RESOURCE_BYTES} bytes limit.`,
        },
      };
    }
    return { html };
  } catch (err) {
    return {
      error: {
        code: -32603,
        message: `Failed to read ${sourceLabel} resource "${uri}": ${err instanceof Error ? err.message : String(err)}`,
      },
    };
  }
}

export function handleResourcesRead(
  uri: string,
  options: { workerDir?: string } = {}
): ResourceReadResult {
  if (typeof uri !== 'string' || !uri.trim()) {
    return {
      error: { code: -32602, message: 'Invalid params: uri must be a non-empty string' },
    };
  }

  if (!Object.prototype.hasOwnProperty.call(UI_RESOURCE_FILES, uri)) {
    return {
      error: { code: -32002, message: `Resource not found: ${uri}` },
    };
  }

  const fileName = UI_RESOURCE_FILES[uri];
  const resource = RESOURCES.find((r) => r.uri === uri);
  if (!resource) {
    return {
      error: { code: -32002, message: `Resource not found: ${uri}` },
    };
  }

  let html: string | undefined;

  // 1. Optional uncached dev hot-reload directory with realpath containment guard.
  const devDirRaw = process.env.PELE_UI_DEV_DIR?.trim();
  if (devDirRaw) {
    const devDir = path.resolve(devDirRaw);
    const devCandidate = path.join(devDir, fileName);
    const devRead = readContainedFile(devCandidate, devDir, uri, 'PELE_UI_DEV_DIR');
    if (devRead.error) {
      return { error: devRead.error };
    }
    if (devRead.notFound) {
      process.stderr.write(
        `[pele-mcp] PELE_UI_DEV_DIR missing ${fileName} at ${devCandidate}; falling back to built-in dist/ui/.\n`
      );
    } else {
      html = devRead.html;
    }
  }

  // 2. Built-in dist/ui/<name>.html bundle.
  if (html === undefined) {
    const workerDir =
      options.workerDir ??
      (typeof __dirname === 'string' ? __dirname : path.join(process.cwd(), 'dist'));
    const uiDir = path.join(workerDir, 'ui');
    const builtCandidate = path.join(uiDir, fileName);
    const builtRead = readContainedFile(builtCandidate, uiDir, uri, 'dist/ui');
    if (builtRead.error) {
      return { error: builtRead.error };
    }
    if (builtRead.notFound || builtRead.html === undefined) {
      return {
        error: {
          code: -32603,
          message: `UI resource "${uri}" is not built yet at ${builtCandidate}. Run the Stage 2.2 UI build (node scripts/build.mjs --require-ui).`,
        },
      };
    }
    html = builtRead.html;
  }

  return {
    result: {
      contents: [
        {
          uri: resource.uri,
          mimeType: MCP_APP_MIME_TYPE,
          text: html,
          _meta: resource._meta,
        },
      ],
    },
  };
}

export const readUiResource = handleResourcesRead;

function handleRenderCard(args: Record<string, unknown>, ctx: ToolCallContext): Record<string, unknown> {
  const code = typeof args.code === 'string' ? args.code : '';
  if (!code.trim()) {
    return appErrorResult(makeAppError('INVALID_INPUT', 400, 'code must be a non-empty string.'));
  }

  const title =
    typeof args.title === 'string' && args.title.trim() ? args.title.trim() : 'Mermaid Diagram';
  const slug = slugify(title);
  const explicitTheme = typeof args.theme === 'string' && args.theme.trim() ? args.theme : undefined;
  const theme = explicitTheme
    ? normalizeThemeMode(explicitTheme)
    : readEffectivePreferences(ctx.hostSupportsUi).theme;
  const { heightMode, fixedHeight } = parseInlineHeight(args.height);
  const maxHeight = parseInlineMaxHeight(args.maxHeight);

  const sourceFile =
    typeof args.sourceFile === 'string' && args.sourceFile.trim()
      ? resolvePathOrUri(args.sourceFile)
      : undefined;
  let blockIndex: number | undefined;
  if (args.blockIndex !== undefined) {
    if (
      typeof args.blockIndex !== 'number' ||
      !Number.isInteger(args.blockIndex) ||
      args.blockIndex < 0
    ) {
      return appErrorResult(
        makeAppError('INVALID_INPUT', 400, 'blockIndex must be a non-negative integer.')
      );
    }
    blockIndex = args.blockIndex;
  }

  const validation = validateDiagram(code, { filePath: sourceFile });
  if (!validation.valid) {
    return appErrorResult(
      makeAppError(
        'SYNTAX_ERROR',
        400,
        validation.diagnostics[0]?.message || 'Diagram syntax validation failed.',
        { filePath: sourceFile, blockIndex, diagnostics: validation.diagnostics }
      )
    );
  }

  let rendered: ReturnType<typeof renderDiagram>;
  try {
    rendered = renderDiagram(code, { theme });
  } catch (err) {
    return appErrorResult(
      makeAppError('SYNTAX_ERROR', 400, err instanceof Error ? err.message : String(err), {
        filePath: sourceFile,
        blockIndex,
      })
    );
  }

  const normalizedCode = code.replace(/\r\n/g, '\n');
  let lineOffset = 1;
  if (sourceFile && blockIndex !== undefined) {
    const workspaceRoots = resolveWorkspaceRoots(args.workspaceRoots, ctx.workspaceRoots);
    const allowedRoots = [
      ...workspaceRoots,
      ...(ctx.conversationId && isValidConversationId(ctx.conversationId)
        ? [resolveBrainDir(ctx.conversationId)]
        : []),
    ];
    if (allowedRoots.length > 0 && isPathInsideAllowedRoots(sourceFile, allowedRoots)) {
      const ext = path.extname(sourceFile).toLowerCase();
      if (ext === '.md' || ext === '.markdown') {
        try {
          if (fs.existsSync(sourceFile) && fs.statSync(sourceFile).isFile()) {
            const { blocks } = extractMermaidBlocks(fs.readFileSync(sourceFile, 'utf8'));
            const block = blocks[blockIndex];
            if (block && block.codeStartLine >= 1) {
              lineOffset = block.codeStartLine;
            }
          }
        } catch {
          // Non-fatal: keep lineOffset = 1 when source metadata cannot be read
        }
      }
    }
  }
  const entityMap = extractDiagramEntityMap(normalizedCode, {
    filePath: sourceFile,
    blockIndex,
    lineOffset,
  });

  const sourceHash = hashCode(normalizedCode);
  const blobHash = hashCode(
    `${sourceHash}|${theme}|${title}|${heightMode}|${fixedHeight ?? ''}|${maxHeight}|${sourceFile ?? ''}|${blockIndex ?? ''}`
  );
  const itemId = `blob-${blobHash}`;

  const fullPayload: PeleRenderCardStructuredContent = {
    schemaVersion: MCP_APPS_SCHEMA_VERSION,
    ok: true,
    oversized: false,
    itemId,
    title,
    slug,
    diagramType: rendered.type,
    mermaidType: rendered.mermaidType,
    isNativeSupported: rendered.isNativeSupported,
    isPeleExclusive: rendered.isPeleExclusive,
    theme,
    heightMode,
    ...(fixedHeight !== undefined ? { fixedHeight } : {}),
    maxHeight,
    width: rendered.width,
    height: rendered.height,
    svg: rendered.svg,
    code: normalizedCode,
    sourceHash,
    ...(sourceFile !== undefined ? { sourceFile } : {}),
    ...(blockIndex !== undefined ? { blockIndex } : {}),
    entityMap,
  };

  let contentText: string;
  if (ctx.hostSupportsUi) {
    const lines = [
      `Rendered "${title}" (${rendered.type} / ${rendered.mermaidType}, ${rendered.width}x${rendered.height}px, theme=${theme}) in the inline interactive Pele card (${UI_CARD_URI}).`,
    ];
    if (rendered.isPeleExclusive) {
      lines.push(
        'Note: This is a Pele-exclusive extended diagram type (not supported by standard GitHub Mermaid renderers).'
      );
    }
    lines.push(
      'Do not emit <agent-embed> tags, raw HTML, or duplicate fenced Mermaid code in the chat reply.'
    );
    contentText = lines.join('\n');
  } else {
    const srcLines = normalizedCode.split('\n');
    const previewLines = srcLines.slice(0, 12);
    const lines = [
      `Diagram: ${title}`,
      `Type: ${rendered.type} (${rendered.mermaidType}) | Size: ${rendered.width}x${rendered.height}px | Theme: ${theme}`,
    ];
    if (rendered.isPeleExclusive) {
      lines.push(
        'Note: Pele-exclusive extended diagram type (not natively supported by GitHub Mermaid).'
      );
    }
    let renderedUnicode: string | undefined;
    try {
      renderedUnicode = renderAsciiDiagram(normalizedCode, { mode: 'unicode', maxWidth: 80 }).text;
    } catch {
      // Non-fatal: fall back to source preview summary below
    }
    if (renderedUnicode) {
      lines.push('', renderedUnicode);
    } else {
      lines.push(`Source (${srcLines.length} lines):`, ...previewLines);
      if (srcLines.length > 12) {
        lines.push(`... (${srcLines.length - 12} more lines)`);
      }
    }
    contentText = lines.join('\n');
  }

  const candidateResult = {
    content: [{ type: 'text', text: contentText }],
    structuredContent: fullPayload,
  };
  const payloadBytes = Buffer.byteLength(JSON.stringify(candidateResult), 'utf8');

  if (payloadBytes > MAX_INLINE_RESULT_BYTES) {
    const blobRecord: PeleBlobRecord = {
      schemaVersion: MCP_APPS_SCHEMA_VERSION,
      itemId,
      createdAt: new Date().toISOString(),
      payloadBytes,
      payload: fullPayload,
    };
    persistOversizedBlob(blobRecord);

    const oversizedText = ctx.hostSupportsUi
      ? [
          `Rendered "${title}" (${rendered.type} / ${rendered.mermaidType}, ${rendered.width}x${rendered.height}px, theme=${theme}).`,
          `Payload (${payloadBytes} B) exceeded the ${MAX_INLINE_RESULT_BYTES} B inline limit and was persisted as blob "${itemId}" for lazy hydration via pele_app_get_item.`,
          'Do not emit <agent-embed> tags or raw HTML in the chat reply.',
        ].join('\n')
      : `${contentText}\n[Stored oversized payload ${payloadBytes} B as blob "${itemId}".]`;

    const stubPayload: PeleRenderCardStructuredContent = {
      schemaVersion: MCP_APPS_SCHEMA_VERSION,
      ok: true,
      oversized: true,
      itemId,
      title,
      slug,
      diagramType: rendered.type,
      mermaidType: rendered.mermaidType,
      isNativeSupported: rendered.isNativeSupported,
      isPeleExclusive: rendered.isPeleExclusive,
      theme,
      heightMode,
      ...(fixedHeight !== undefined ? { fixedHeight } : {}),
      maxHeight,
      width: rendered.width,
      height: rendered.height,
      svg: '',
      code: '',
      sourceHash,
      ...(sourceFile !== undefined ? { sourceFile } : {}),
      ...(blockIndex !== undefined ? { blockIndex } : {}),
      payloadBytes,
    };
    return structuredResult(stubPayload, oversizedText);
  }

  // Record inline diagram in PLUGIN_DATA studio index without creating brain/pele-*.html files.
  try {
    upsertStudioItem(
      ctx.conversationId,
      {
        id: `card-inline:${itemId}`,
        kind: sourceFile ? (blockIndex !== undefined ? 'markdown-block' : 'mmd-file') : 'draft',
        title,
        ...(sourceFile !== undefined ? { filePath: sourceFile } : {}),
        ...(blockIndex !== undefined ? { blockIndex } : {}),
        code: normalizedCode,
        diagramType: rendered.type,
        sourceHash,
      },
      false
    );
  } catch {
    // Non-fatal: inline card delivery must not fail if studio index cannot be written
  }

  return structuredResult(fullPayload, contentText);
}

function handleOpenStudio(args: Record<string, unknown>, ctx: ToolCallContext): Record<string, unknown> {
  const convId = ctx.conversationId;
  const filePathRaw = typeof args.filePath === 'string' && args.filePath.trim() ? args.filePath : undefined;
  const filePath = filePathRaw ? resolvePathOrUri(filePathRaw) : undefined;
  const codeArg = typeof args.code === 'string' ? args.code : undefined;
  const titleArg = typeof args.title === 'string' && args.title.trim() ? args.title.trim() : undefined;
  const themeArg =
    typeof args.theme === 'string' && args.theme.trim() ? normalizeThemeMode(args.theme) : undefined;
  const itemIdArg = typeof args.itemId === 'string' && args.itemId.trim() ? args.itemId.trim() : undefined;
  const draftKeyArg =
    typeof args.draftKey === 'string' && args.draftKey.trim() ? args.draftKey.trim() : undefined;

  let blockIndexArg: number | undefined;
  if (args.blockIndex !== undefined) {
    if (
      typeof args.blockIndex !== 'number' ||
      !Number.isInteger(args.blockIndex) ||
      args.blockIndex < 0
    ) {
      return appErrorResult(
        makeAppError('INVALID_INPUT', 400, 'blockIndex must be a non-negative integer.')
      );
    }
    blockIndexArg = args.blockIndex;
  }

  const baseFields = {
    schemaVersion: MCP_APPS_SCHEMA_VERSION as 1,
    ok: true as const,
    ...(themeArg !== undefined ? { theme: themeArg } : {}),
    ...(convId ? { conversationId: convId } : {}),
  };

  if (filePath) {
    const workspaceRoots = resolveWorkspaceRoots(args.workspaceRoots, ctx.workspaceRoots);
    const allowedRoots =
      workspaceRoots.length > 0
        ? [
            ...workspaceRoots,
            ...(convId && isValidConversationId(convId) ? [resolveBrainDir(convId)] : []),
          ]
        : [];
    if (allowedRoots.length > 0 && !isPathInsideAllowedRoots(filePath, allowedRoots)) {
      return appErrorResult(
        makeAppError(
          'FORBIDDEN',
          403,
          'Target path is outside allowed workspace or brain directories.',
          { filePath }
        )
      );
    }
    if (!fs.existsSync(filePath)) {
      return appErrorResult(makeAppError('NOT_FOUND', 404, `File not found: ${filePath}`, { filePath }));
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.mmd' || ext === '.mermaid') {
      const normalized = raw.replace(/\r\n/g, '\n');
      const item = upsertStudioItem(convId, {
        id: `workspace:mmd:${filePath}`,
        kind: 'mmd-file',
        title: titleArg || path.basename(filePath),
        filePath,
        code: normalized,
      });
      const payload: PeleOpenStudioStructuredContent = {
        ...baseFields,
        focusedId: item.id,
        filePath,
        code: normalized,
        title: item.title,
      };
      return structuredResult(
        payload,
        `Focused "${item.title}" in Pele Studio (${UI_STUDIO_URI}).`
      );
    }

    const { blocks } = extractMermaidBlocks(raw);
    if (blocks.length === 0) {
      return appErrorResult(
        makeAppError('NOT_FOUND', 404, `No Mermaid blocks found in ${filePath}`, { filePath })
      );
    }
    const targetIndex = blockIndexArg ?? 0;
    const block = blocks[targetIndex];
    if (!block) {
      return appErrorResult(
        makeAppError('NOT_FOUND', 404, `Mermaid block #${targetIndex} not found in ${filePath}`, {
          filePath,
          blockIndex: targetIndex,
        })
      );
    }
    const item = upsertStudioItem(convId, {
      id: `workspace:md:${filePath}#${block.index}`,
      kind: 'markdown-block',
      title: titleArg || block.title,
      filePath,
      blockIndex: block.index,
      code: block.code,
      sourceHash: block.blockHash,
    });
    const payload: PeleOpenStudioStructuredContent = {
      ...baseFields,
      focusedId: item.id,
      filePath,
      blockIndex: block.index,
      blocksFound: blocks.length,
      code: block.code,
      title: item.title,
    };
    return structuredResult(
      payload,
      `Focused "${item.title}" (block #${block.index} of ${blocks.length}) in Pele Studio (${UI_STUDIO_URI}).`
    );
  }

  if (draftKeyArg) {
    let draftKey: string;
    try {
      draftKey = normalizeDraftKey(draftKeyArg);
    } catch (err) {
      return appErrorResult(
        makeAppError('INVALID_INPUT', 400, err instanceof Error ? err.message : String(err))
      );
    }
    const draftCode = readDraft(draftKey);
    const payload: PeleOpenStudioStructuredContent = {
      ...baseFields,
      focusedId: `draft:${draftKey}`,
      draftKey,
      ...(draftCode !== null ? { code: draftCode } : {}),
      ...(titleArg ? { title: titleArg } : {}),
    };
    return structuredResult(
      payload,
      `Opened draft "${draftKey}" in Pele Studio (${UI_STUDIO_URI}).`
    );
  }

  if (itemIdArg) {
    const payload: PeleOpenStudioStructuredContent = {
      ...baseFields,
      focusedId: itemIdArg,
      itemId: itemIdArg,
      ...(titleArg ? { title: titleArg } : {}),
    };
    return structuredResult(
      payload,
      `Focused item "${itemIdArg}" in Pele Studio (${UI_STUDIO_URI}).`
    );
  }

  if (codeArg && codeArg.trim()) {
    const normalized = codeArg.replace(/\r\n/g, '\n');
    const draftKey = hashCode(normalized);
    const item = upsertStudioItem(convId, {
      id: `draft:${draftKey}`,
      kind: 'draft',
      title: titleArg || 'Session Draft',
      code: normalized,
      sourceHash: draftKey,
    });
    const payload: PeleOpenStudioStructuredContent = {
      ...baseFields,
      focusedId: item.id,
      draftKey,
      code: normalized,
      title: item.title,
    };
    return structuredResult(
      payload,
      `Loaded draft "${item.title}" in Pele Studio (${UI_STUDIO_URI}).`
    );
  }

  const payload: PeleOpenStudioStructuredContent = baseFields;
  return structuredResult(payload, `Opened Pele Studio (${UI_STUDIO_URI}).`);
}

function handleFileViewer(args: Record<string, unknown>): Record<string, unknown> {
  const fileObj =
    typeof args.file === 'object' && args.file !== null
      ? (args.file as Record<string, unknown>)
      : undefined;
  const name = typeof fileObj?.name === 'string' && fileObj.name.trim() ? fileObj.name.trim() : undefined;
  const resourceUri =
    typeof fileObj?.resourceUri === 'string' && fileObj.resourceUri.trim()
      ? fileObj.resourceUri.trim()
      : typeof fileObj?.uri === 'string' && fileObj.uri.trim()
        ? fileObj.uri.trim()
        : undefined;

  const payload = {
    schemaVersion: MCP_APPS_SCHEMA_VERSION,
    ok: true,
    ...(name ? { name } : {}),
    ...(resourceUri ? { resourceUri } : {}),
  };
  return structuredResult(
    payload,
    `Opened ${name || resourceUri || 'diagram file'} in Pele Diagram Editor (${UI_FILE_VIEWER_URI}).`
  );
}

function handleAppGetState(args: Record<string, unknown>, ctx: ToolCallContext): Record<string, unknown> {
  const convId =
    typeof args.conversationId === 'string' && args.conversationId.trim()
      ? args.conversationId.trim()
      : ctx.conversationId;
  const workspaceRoots = resolveWorkspaceRoots(args.workspaceRoots, ctx.workspaceRoots);
  const clientEtag = typeof args.clientEtag === 'string' ? args.clientEtag : undefined;
  const includeDrafts = typeof args.includeDrafts === 'boolean' ? args.includeDrafts : true;
  const focusFilePath =
    typeof args.filePath === 'string' && args.filePath.trim() ? args.filePath : undefined;
  let focusBlockIndex: number | undefined;
  if (args.blockIndex !== undefined) {
    if (
      typeof args.blockIndex !== 'number' ||
      !Number.isInteger(args.blockIndex) ||
      args.blockIndex < 0
    ) {
      return appErrorResult(
        makeAppError('INVALID_INPUT', 400, 'blockIndex must be a non-negative integer.')
      );
    }
    focusBlockIndex = args.blockIndex;
  }

  const snapshot = buildWorkspaceStateSnapshot({
    conversationId: convId,
    workspaceRoots,
    clientEtag,
    includeDrafts,
    hostSupportsUi: ctx.hostSupportsUi,
    focusFilePath,
    focusBlockIndex,
  });

  const payload: GetStateResponse = {
    schemaVersion: MCP_APPS_SCHEMA_VERSION,
    ok: true,
    unchanged: snapshot.unchanged,
    etag: snapshot.etag,
    ...(snapshot.focusedId ? { focusedId: snapshot.focusedId } : {}),
    items: snapshot.items,
    drafts: snapshot.drafts,
    preferences: snapshot.preferences,
    workspaceRoots,
    serverVersion: '1.0.0',
  };
  return structuredResult(payload, JSON.stringify(payload));
}

function handleAppGetItem(args: Record<string, unknown>, ctx: ToolCallContext): Record<string, unknown> {
  const convId =
    typeof args.conversationId === 'string' && args.conversationId.trim()
      ? args.conversationId.trim()
      : ctx.conversationId;
  const workspaceRoots = resolveWorkspaceRoots(args.workspaceRoots, ctx.workspaceRoots);
  const allowedRoots = collectAllowedRoots(workspaceRoots, convId);

  const kindRaw = typeof args.kind === 'string' ? args.kind : undefined;
  const validKinds = new Set(['blob', 'markdown-block', 'mmd-file', 'card-artifact', 'draft']);
  if (kindRaw !== undefined && !validKinds.has(kindRaw)) {
    return appErrorResult(makeAppError('INVALID_INPUT', 400, `Unsupported item kind: ${kindRaw}`));
  }

  let blockIndex: number | undefined;
  if (args.blockIndex !== undefined) {
    if (
      typeof args.blockIndex !== 'number' ||
      !Number.isInteger(args.blockIndex) ||
      args.blockIndex < 0
    ) {
      return appErrorResult(
        makeAppError('INVALID_INPUT', 400, 'blockIndex must be a non-negative integer.')
      );
    }
    blockIndex = args.blockIndex;
  }

  const res = getItemPayload(
    {
      itemId: typeof args.itemId === 'string' ? args.itemId : undefined,
      filePath: typeof args.filePath === 'string' ? args.filePath : undefined,
      blockIndex,
      kind: kindRaw as 'blob' | SaveKind | 'draft' | undefined,
      includeEntityMap: Boolean(args.includeEntityMap),
      workspaceRoots,
      conversationId: convId,
    },
    allowedRoots,
    convId,
    ctx.hostSupportsUi
  );

  if (!res.payload.ok) {
    return appErrorResult(res.payload);
  }
  return structuredResult(res.payload, JSON.stringify(res.payload));
}

function handleAppSaveBlock(args: Record<string, unknown>, ctx: ToolCallContext): Record<string, unknown> {
  const convId =
    typeof args.conversationId === 'string' && args.conversationId.trim()
      ? args.conversationId.trim()
      : ctx.conversationId;
  const workspaceRoots = resolveWorkspaceRoots(args.workspaceRoots, ctx.workspaceRoots);
  const allowedRoots = collectAllowedRoots(workspaceRoots, convId);

  let theme: ThemeMode | undefined;
  if (args.theme !== undefined) {
    if (typeof args.theme !== 'string' || !VALID_THEME_SET.has(args.theme.trim().toLowerCase())) {
      return appErrorResult(
        makeAppError('INVALID_INPUT', 400, `Invalid theme preset: ${String(args.theme)}`)
      );
    }
    theme = normalizeThemeMode(args.theme);
  }

  const kindRaw = typeof args.kind === 'string' ? args.kind : undefined;
  if (
    kindRaw !== undefined &&
    kindRaw !== 'markdown-block' &&
    kindRaw !== 'mmd-file' &&
    kindRaw !== 'card-artifact'
  ) {
    return appErrorResult(makeAppError('INVALID_INPUT', 400, `Unsupported save kind: ${kindRaw}`));
  }

  const res = saveDiagramWithFourGates(
    {
      filePath: typeof args.filePath === 'string' ? args.filePath : '',
      blockIndex: typeof args.blockIndex === 'number' ? args.blockIndex : undefined,
      kind: kindRaw,
      expectedHash: typeof args.expectedHash === 'string' ? args.expectedHash : '',
      newCode: typeof args.newCode === 'string' ? args.newCode : '',
      title: typeof args.title === 'string' ? args.title : undefined,
      theme,
      workspaceRoots,
      conversationId: convId,
      clearDraftKey: typeof args.clearDraftKey === 'string' ? args.clearDraftKey : undefined,
    },
    allowedRoots
  );

  if (!res.payload.ok) {
    return appErrorResult(res.payload);
  }
  return structuredResult(res.payload, JSON.stringify(res.payload));
}

function handleAppSaveDraft(args: Record<string, unknown>): Record<string, unknown> {
  const draftKeyRaw = typeof args.draftKey === 'string' ? args.draftKey : '';
  if (!draftKeyRaw.trim()) {
    return appErrorResult(makeAppError('INVALID_INPUT', 400, 'draftKey must be a non-empty string.'));
  }

  const clear = Boolean(args.clear);
  if (!clear && typeof args.code !== 'string') {
    return appErrorResult(makeAppError('INVALID_INPUT', 400, 'code must be a string.'));
  }

  let blockIndex: number | undefined;
  if (args.blockIndex !== undefined) {
    if (
      typeof args.blockIndex !== 'number' ||
      !Number.isInteger(args.blockIndex) ||
      args.blockIndex < 0
    ) {
      return appErrorResult(
        makeAppError('INVALID_INPUT', 400, 'blockIndex must be a non-negative integer.')
      );
    }
    blockIndex = args.blockIndex;
  }

  let theme: ThemeMode | undefined;
  if (args.theme !== undefined) {
    if (typeof args.theme !== 'string' || !VALID_THEME_SET.has(args.theme.trim().toLowerCase())) {
      return appErrorResult(
        makeAppError('INVALID_INPUT', 400, `Invalid theme preset: ${String(args.theme)}`)
      );
    }
    theme = normalizeThemeMode(args.theme);
  }

  try {
    const res = saveDraftRecord({
      draftKey: draftKeyRaw,
      code: typeof args.code === 'string' ? args.code : '',
      title: typeof args.title === 'string' ? args.title : undefined,
      filePath: typeof args.filePath === 'string' ? args.filePath : undefined,
      blockIndex,
      baseHash: typeof args.baseHash === 'string' ? args.baseHash : undefined,
      theme,
      clear,
    });
    return structuredResult(res, JSON.stringify(res));
  } catch (err) {
    return appErrorResult(
      makeAppError('IO_ERROR', 500, err instanceof Error ? err.message : String(err))
    );
  }
}

function handleAppSetPref(args: Record<string, unknown>, ctx: ToolCallContext): Record<string, unknown> {
  const patch: SetPrefRequest = {};

  if (args.theme !== undefined) {
    if (typeof args.theme !== 'string' || !VALID_THEME_SET.has(args.theme.trim().toLowerCase())) {
      return appErrorResult(
        makeAppError('INVALID_INPUT', 400, `Invalid theme preset: ${String(args.theme)}`)
      );
    }
    patch.theme = normalizeThemeMode(args.theme);
  }

  if (args.heightMode !== undefined) {
    if (args.heightMode !== 'auto' && args.heightMode !== 'compact' && args.heightMode !== 'fixed') {
      return appErrorResult(
        makeAppError('INVALID_INPUT', 400, `Invalid heightMode: ${String(args.heightMode)}`)
      );
    }
    patch.heightMode = args.heightMode;
  }

  if (args.fixedHeight !== undefined) {
    if (
      typeof args.fixedHeight !== 'number' ||
      !Number.isFinite(args.fixedHeight) ||
      args.fixedHeight < 120 ||
      args.fixedHeight > MCP_INLINE_MAX_HEIGHT
    ) {
      return appErrorResult(
        makeAppError('INVALID_INPUT', 400, `fixedHeight must be within [120, ${MCP_INLINE_MAX_HEIGHT}].`)
      );
    }
    patch.fixedHeight = Math.round(args.fixedHeight);
  }

  if (args.maxHeight !== undefined) {
    if (
      typeof args.maxHeight !== 'number' ||
      !Number.isFinite(args.maxHeight) ||
      args.maxHeight < 200 ||
      args.maxHeight > MCP_INLINE_MAX_HEIGHT
    ) {
      return appErrorResult(
        makeAppError('INVALID_INPUT', 400, `maxHeight must be within [200, ${MCP_INLINE_MAX_HEIGHT}].`)
      );
    }
    patch.maxHeight = Math.round(args.maxHeight);
  }

  if (args.pngScale !== undefined) {
    if (args.pngScale !== 1 && args.pngScale !== 2 && args.pngScale !== 3) {
      return appErrorResult(
        makeAppError('INVALID_INPUT', 400, `pngScale must be 1, 2, or 3 (received ${String(args.pngScale)}).`)
      );
    }
    patch.pngScale = args.pngScale;
  }

  if (args.inspectorEnabled !== undefined) {
    if (typeof args.inspectorEnabled !== 'boolean') {
      return appErrorResult(
        makeAppError('INVALID_INPUT', 400, 'inspectorEnabled must be a boolean.')
      );
    }
    patch.inspectorEnabled = args.inspectorEnabled;
  }

  if (args.sidebarCollapsed !== undefined) {
    if (typeof args.sidebarCollapsed !== 'boolean') {
      return appErrorResult(
        makeAppError('INVALID_INPUT', 400, 'sidebarCollapsed must be a boolean.')
      );
    }
    patch.sidebarCollapsed = args.sidebarCollapsed;
  }

  const preferences = writeEffectivePreferences(patch, ctx.hostSupportsUi);
  const payload: SetPrefResponse = {
    schemaVersion: MCP_APPS_SCHEMA_VERSION,
    ok: true,
    preferences,
  };
  return structuredResult(payload, JSON.stringify(payload));
}

export function handleToolCall(
  name: string,
  args: Record<string, unknown>,
  context?: string | ToolCallContext
): Record<string, unknown> {
  const ctx = normalizeContext(context);
  const canonicalName = Object.prototype.hasOwnProperty.call(LEGACY_TOOL_ALIASES, name)
    ? LEGACY_TOOL_ALIASES[name as keyof typeof LEGACY_TOOL_ALIASES]
    : name;

  if (canonicalName === 'pele_render_card') {
    return handleRenderCard(args, ctx);
  }

  if (canonicalName === 'pele_open_studio') {
    return handleOpenStudio(args, ctx);
  }

  if (canonicalName === 'pele_file_viewer') {
    return handleFileViewer(args);
  }

  if (canonicalName === 'pele_render_artifact_svg') {
    const code = typeof args.code === 'string' ? args.code : '';
    if (!code.trim()) {
      return textResult({ ok: false, error: 'code must be a non-empty string' }, true);
    }
    const title =
      typeof args.title === 'string' && args.title.trim() ? args.title.trim() : 'Mermaid Diagram';
    const theme = normalizeThemeMode(typeof args.theme === 'string' ? args.theme : undefined);
    const rendered = renderDiagram(code, { theme, standaloneSvg: true });
    const sourceHash = hashCode(code);
    const targetPath =
      typeof args.outputPath === 'string' && args.outputPath.trim()
        ? path.resolve(args.outputPath.trim())
        : resolveDefaultArtifactPath(ctx.conversationId, title, sourceHash.slice(0, 6), 'svg');

    writeFileAtomic(targetPath, rendered.themedSvg);

    upsertStudioItem(ctx.conversationId, {
      id: `svg:${targetPath}`,
      kind: 'svg-artifact',
      title,
      filePath: targetPath,
      code: code.replace(/\r\n/g, '\n'),
      diagramType: rendered.type,
      sourceHash,
    });

    const posixPath = targetPath.replace(/\\/g, '/');
    return textResult({
      ok: true,
      diagramType: rendered.type,
      mermaidType: rendered.mermaidType,
      width: rendered.width,
      height: rendered.height,
      theme,
      outputPath: targetPath,
      markdownImage: `![${title.replace(/[\[\]]/g, '')}](${posixPath})`,
    });
  }

  if (canonicalName === 'pele_check_markdown') {
    const paths = Array.isArray(args.paths)
      ? args.paths.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      : [];
    if (paths.length === 0) {
      return textResult({ ok: false, error: 'paths must be a non-empty array of strings' }, true);
    }
    const strictMermaid = Boolean(args.strictMermaid);
    const summary = checkDiagramPaths(paths, { strictMermaid });
    return textResult(summary, !summary.ok);
  }

  if (canonicalName === 'pele_app_get_state') {
    return handleAppGetState(args, ctx);
  }

  if (canonicalName === 'pele_app_get_item') {
    return handleAppGetItem(args, ctx);
  }

  if (canonicalName === 'pele_app_save_block') {
    return handleAppSaveBlock(args, ctx);
  }

  if (canonicalName === 'pele_app_save_draft') {
    return handleAppSaveDraft(args);
  }

  if (canonicalName === 'pele_app_set_pref') {
    return handleAppSetPref(args, ctx);
  }

  throw new Error(`Unknown tool: ${name}`);
}

export { BLOB_ID_RE, DEFAULT_BLOB_LIMITS };
