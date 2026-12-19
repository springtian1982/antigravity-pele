import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { buildCardHtml, normalizeCardHeight } from '../core/card.js';
import {
  extractMermaidBlocks,
  HashConflictError,
  hashCode,
  replaceMermaidBlockInFile,
  writeFileAtomic,
} from '../core/markdown.js';
import { normalizeThemeMode, type ThemeMode } from '../core/palette.js';
import {
  fromFileUri,
  getBlobsDir,
  getDraftsDir,
  getPreferencesPath,
  isPathInsideAllowedRoots,
  isValidConversationId,
  resolveAppDataDir,
  resolveBrainDir,
} from '../core/platform.js';
import { renderDiagram, validateDiagram } from '../core/renderer.js';
import {
  BLOB_ID_RE,
  DEFAULT_BLOB_LIMITS,
  deleteDraft,
  DRAFT_KEY_HEX_RE,
  getConversationStorePath,
  getGlobalFocusPath,
  listDraftHashes,
  pruneBlobs,
  readBlob,
  readDraft,
  readPreferences,
  readStudioStore,
  saveDraft,
  upsertStudioItem,
  writeBlob,
  writePreferences,
  type PelePreferences,
  type StudioItemRecord,
} from '../core/studio-store.js';
import { parseCardHtml } from '../core/upgrader.js';
import {
  MCP_APPS_SCHEMA_VERSION,
  type AppRpcError,
  type DraftSummary,
  type GetItemRequest,
  type GetItemResponse,
  type PeleBlobRecord,
  type SaveBlockRequest,
  type SaveBlockResponse,
  type SaveDraftRequest,
  type SaveDraftResponse,
  type SaveKind,
  type SetPrefRequest,
  type StudioTreeItem,
} from '../mcp/schemas.js';

export {
  BLOB_ID_RE,
  DEFAULT_BLOB_LIMITS,
  deleteDraft,
  DRAFT_KEY_HEX_RE,
  getConversationStorePath,
  getGlobalFocusPath,
  listDraftHashes,
  pruneBlobs,
  readBlob,
  readDraft,
  readPreferences,
  readStudioStore,
  saveDraft,
  upsertStudioItem,
  writeBlob,
  writePreferences,
};

export interface WorkspaceStateSnapshot {
  unchanged: boolean;
  etag: string;
  focusedId?: string;
  items: StudioTreeItem[];
  drafts: DraftSummary[];
  preferences: PelePreferences;
}

export interface SaveGateResult {
  status: 200 | 400 | 403 | 404 | 409 | 500;
  payload: SaveBlockResponse | AppRpcError;
}

export interface GetItemResult {
  status: 200 | 400 | 403 | 404 | 410 | 500;
  payload: GetItemResponse | AppRpcError;
}

interface ParsedCardArtifact extends StudioItemRecord {
  standalonePage?: boolean;
  heightMode?: 'auto' | 'compact' | 'fixed';
  fixedHeight?: number;
  maxHeight?: number;
}

interface DraftMetaFile {
  draftKey: string;
  codeHash?: string;
  bytes?: number;
  updatedAt?: string;
  title?: string;
  filePath?: string;
  blockIndex?: number;
  baseHash?: string;
  theme?: ThemeMode;
}

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  '.test-dist',
  '.next',
  '.turbo',
  'coverage',
]);

export function makeAppError(
  code: AppRpcError['code'],
  status: AppRpcError['status'],
  error: string,
  extra: Partial<Omit<AppRpcError, 'schemaVersion' | 'ok' | 'code' | 'status' | 'error'>> = {}
): AppRpcError {
  return {
    schemaVersion: MCP_APPS_SCHEMA_VERSION,
    ok: false,
    code,
    status,
    error,
    ...extra,
  };
}

export function normalizeDraftKey(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (!trimmed) {
    throw new Error('draftKey must be a non-empty string.');
  }
  if (DRAFT_KEY_HEX_RE.test(trimmed)) {
    return trimmed;
  }
  return hashCode(trimmed);
}

export function resolvePathOrUri(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('file://')) {
    return fromFileUri(trimmed);
  }
  return path.resolve(trimmed);
}

export function inferSaveKind(filePath: string): SaveKind {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.mmd' || ext === '.mermaid') return 'mmd-file';
  if (ext === '.html' || ext === '.htm') return 'card-artifact';
  return 'markdown-block';
}

export function collectAllowedRoots(workspaceRoots: string[], conversationId?: string): string[] {
  const roots: string[] = [];
  const seen = new Set<string>();
  const add = (candidate: string | undefined) => {
    if (!candidate) return;
    const resolved = path.resolve(candidate);
    if (!seen.has(resolved)) {
      seen.add(resolved);
      roots.push(resolved);
    }
  };
  for (const root of workspaceRoots) {
    add(root);
  }
  const appData = resolveAppDataDir(conversationId);
  add(path.join(appData, 'brain'));
  if (conversationId && isValidConversationId(conversationId)) {
    add(resolveBrainDir(conversationId));
  }
  return roots;
}

export function readEffectivePreferences(hostSupportsUi = false): PelePreferences {
  const prefsPath = getPreferencesPath();
  if (!fs.existsSync(prefsPath) && hostSupportsUi) {
    return { ...readPreferences(prefsPath), theme: 'host' };
  }
  return readPreferences(prefsPath);
}

export function writeEffectivePreferences(
  patch: SetPrefRequest,
  hostSupportsUi = false
): PelePreferences {
  const prefsPath = getPreferencesPath();
  if (!fs.existsSync(prefsPath) && hostSupportsUi && patch.theme === undefined) {
    return writePreferences({ theme: 'host', ...patch }, prefsPath);
  }
  return writePreferences(patch, prefsPath);
}

export function walkDiagramFiles(rootPath: string, maxFiles = 200, maxDepth = 5): string[] {
  const results: string[] = [];
  if (!rootPath || !fs.existsSync(rootPath)) return results;

  const stat = fs.statSync(rootPath);
  if (stat.isFile()) {
    const ext = path.extname(rootPath).toLowerCase();
    if (ext === '.md' || ext === '.markdown' || ext === '.mmd' || ext === '.mermaid') {
      return [path.resolve(rootPath)];
    }
    return results;
  }

  function visit(dir: string, depth: number): void {
    if (depth > maxDepth || results.length >= maxFiles) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (results.length >= maxFiles) return;
      if (entry.name.startsWith('.') && entry.name !== '.agents') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) visit(full, depth + 1);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (ext === '.md' || ext === '.markdown' || ext === '.mmd' || ext === '.mermaid') {
          results.push(full);
        }
      }
    }
  }

  visit(path.resolve(rootPath), 0);
  return results;
}

function parseCardArtifact(filePath: string): ParsedCardArtifact | null {
  try {
    const html = fs.readFileSync(filePath, 'utf8');
    const parsed = parseCardHtml(html, path.basename(filePath, '.html'));
    if (!parsed) return null;

    return {
      id: `card:${filePath}`,
      kind: 'card-artifact',
      title: parsed.title,
      filePath,
      code: parsed.code,
      diagramType: parsed.diagramType,
      sourceHash: parsed.sourceHash,
      updatedAt: fs.statSync(filePath).mtime.toISOString(),
      standalonePage: parsed.standalonePage,
      heightMode: parsed.heightMode,
      fixedHeight: parsed.fixedHeight,
      maxHeight: parsed.maxHeight,
    };
  } catch {
    return null;
  }
}

function collectMarkdownItems(
  filePath: string,
  source: 'conversation' | 'workspace',
  displayBase?: string
): StudioTreeItem[] {
  const rel = displayBase
    ? path.relative(displayBase, filePath) || path.basename(filePath)
    : path.basename(filePath);
  const ext = path.extname(filePath).toLowerCase();
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    if (ext === '.mmd' || ext === '.mermaid') {
      const normalized = raw.replace(/\r\n/g, '\n');
      return [
        {
          id: `${source}:mmd:${filePath}`,
          source,
          kind: 'mmd-file',
          title: path.basename(filePath),
          filePath,
          code: normalized,
          sourceHash: hashCode(normalized),
          subtitle: rel,
          canSave: true,
        },
      ];
    }

    const { blocks } = extractMermaidBlocks(raw);
    return blocks.map((b) => ({
      id: `${source}:md:${filePath}#${b.index}`,
      source,
      kind: 'markdown-block' as const,
      title: b.title,
      filePath,
      blockIndex: b.index,
      code: b.code,
      sourceHash: b.blockHash,
      subtitle: `${rel}:${b.codeStartLine}`,
      canSave: true,
    }));
  } catch {
    return [];
  }
}

function readDraftMeta(draftKey: string): DraftMetaFile | null {
  const metaPath = path.join(getDraftsDir(), `${draftKey}.meta.json`);
  try {
    if (!fs.existsSync(metaPath)) return null;
    const parsed = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as Partial<DraftMetaFile>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      draftKey,
      codeHash: typeof parsed.codeHash === 'string' ? parsed.codeHash : undefined,
      bytes: typeof parsed.bytes === 'number' && Number.isFinite(parsed.bytes) ? parsed.bytes : undefined,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : undefined,
      title: typeof parsed.title === 'string' ? parsed.title : undefined,
      filePath: typeof parsed.filePath === 'string' ? parsed.filePath : undefined,
      blockIndex:
        typeof parsed.blockIndex === 'number' && Number.isInteger(parsed.blockIndex) && parsed.blockIndex >= 0
          ? parsed.blockIndex
          : undefined,
      baseHash: typeof parsed.baseHash === 'string' ? parsed.baseHash : undefined,
      theme: typeof parsed.theme === 'string' ? normalizeThemeMode(parsed.theme) : undefined,
    };
  } catch {
    return null;
  }
}

export function listDraftSummaries(includeCode = false): DraftSummary[] {
  const keys = listDraftHashes();
  const summaries: DraftSummary[] = [];
  for (const draftKey of keys) {
    const code = readDraft(draftKey);
    if (code === null) continue;
    const meta = readDraftMeta(draftKey);
    const bytes = meta?.bytes ?? Buffer.byteLength(code, 'utf8');
    const sourceHash = meta?.codeHash || hashCode(code);
    const updatedAt = meta?.updatedAt ?? new Date(0).toISOString();
    summaries.push({
      draftKey,
      ...(meta?.filePath ? { filePath: meta.filePath } : {}),
      ...(meta?.blockIndex !== undefined ? { blockIndex: meta.blockIndex } : {}),
      ...(meta?.title ? { title: meta.title } : {}),
      ...(meta?.baseHash ? { baseHash: meta.baseHash } : {}),
      sourceHash,
      ...(meta?.theme ? { theme: meta.theme } : {}),
      updatedAt,
      bytes,
      ...(includeCode ? { code } : {}),
    });
  }
  summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.draftKey.localeCompare(b.draftKey));
  return summaries;
}

export function saveDraftRecord(req: SaveDraftRequest): SaveDraftResponse {
  const draftKey = normalizeDraftKey(req.draftKey);
  if (req.clear) {
    const cleared = deleteDraft(draftKey);
    return {
      schemaVersion: MCP_APPS_SCHEMA_VERSION,
      ok: true,
      draftKey,
      sourceHash: hashCode(''),
      savedAt: new Date().toISOString(),
      bytes: 0,
      cleared,
    };
  }

  const normalizedCode = req.code.replace(/\r\n/g, '\n');
  saveDraft(draftKey, normalizedCode);
  const existingMeta = readDraftMeta(draftKey);
  const savedAt = existingMeta?.updatedAt ?? new Date().toISOString();
  const sourceHash = existingMeta?.codeHash ?? hashCode(normalizedCode);
  const bytes = existingMeta?.bytes ?? Buffer.byteLength(normalizedCode, 'utf8');

  const hasExtraMeta =
    req.title !== undefined ||
    req.filePath !== undefined ||
    req.blockIndex !== undefined ||
    req.baseHash !== undefined ||
    req.theme !== undefined;

  if (hasExtraMeta) {
    const mergedMeta: DraftMetaFile = {
      draftKey,
      codeHash: sourceHash,
      bytes,
      updatedAt: savedAt,
      ...(req.title !== undefined ? { title: req.title } : existingMeta?.title ? { title: existingMeta.title } : {}),
      ...(req.filePath !== undefined
        ? { filePath: req.filePath }
        : existingMeta?.filePath
          ? { filePath: existingMeta.filePath }
          : {}),
      ...(req.blockIndex !== undefined
        ? { blockIndex: req.blockIndex }
        : existingMeta?.blockIndex !== undefined
          ? { blockIndex: existingMeta.blockIndex }
          : {}),
      ...(req.baseHash !== undefined
        ? { baseHash: req.baseHash }
        : existingMeta?.baseHash
          ? { baseHash: existingMeta.baseHash }
          : {}),
      ...(req.theme !== undefined
        ? { theme: normalizeThemeMode(req.theme) }
        : existingMeta?.theme
          ? { theme: existingMeta.theme }
          : {}),
    };
    const metaPath = path.join(getDraftsDir(), `${draftKey}.meta.json`);
    writeFileAtomic(metaPath, JSON.stringify(mergedMeta, null, 2));
  }

  return {
    schemaVersion: MCP_APPS_SCHEMA_VERSION,
    ok: true,
    draftKey,
    sourceHash,
    savedAt,
    bytes,
    cleared: false,
  };
}

export function persistOversizedBlob(record: PeleBlobRecord): string {
  const blobPath = writeBlob(record.itemId, record);
  pruneBlobs(undefined, DEFAULT_BLOB_LIMITS);
  return blobPath;
}

export function buildWorkspaceStateSnapshot(params: {
  conversationId?: string;
  workspaceRoots: string[];
  clientEtag?: string;
  watchBump?: number;
  includeDrafts?: boolean;
  hostSupportsUi?: boolean;
  focusFilePath?: string;
  focusBlockIndex?: number;
}): WorkspaceStateSnapshot {
  const items: StudioTreeItem[] = [];
  const seenCardPaths = new Set<string>();
  let focusedId: string | undefined;

  const convStorePath = getConversationStorePath(params.conversationId);
  const convStore = readStudioStore(convStorePath);
  const globalStore = readStudioStore(getGlobalFocusPath());
  focusedId = convStore.focusedId || globalStore.focusedId;

  for (const rec of [...convStore.items, ...globalStore.items]) {
    if (rec.filePath) {
      const dedupeKey = `${rec.kind}:${rec.filePath}:${rec.blockIndex ?? ''}`;
      if (seenCardPaths.has(dedupeKey)) continue;
      seenCardPaths.add(dedupeKey);
    }
    if (rec.kind === 'card-artifact' && rec.filePath && fs.existsSync(rec.filePath)) {
      const parsed = parseCardArtifact(rec.filePath);
      if (parsed) {
        items.push({
          id: rec.id,
          source: 'conversation',
          kind: 'card-artifact',
          title: parsed.title,
          filePath: rec.filePath,
          code: parsed.code,
          sourceHash: parsed.sourceHash,
          diagramType: parsed.diagramType,
          subtitle: path.basename(rec.filePath),
          canSave: true,
          updatedAt: parsed.updatedAt,
        });
        continue;
      }
    }
    items.push({
      id: rec.id,
      source: 'conversation',
      kind: rec.kind,
      title: rec.title,
      filePath: rec.filePath,
      blockIndex: rec.blockIndex,
      code: rec.code,
      sourceHash: rec.sourceHash,
      diagramType: rec.diagramType,
      subtitle: rec.filePath ? path.basename(rec.filePath) : 'Session Draft',
      canSave: Boolean(
        rec.filePath &&
          (rec.kind === 'markdown-block' || rec.kind === 'mmd-file' || rec.kind === 'card-artifact')
      ),
      updatedAt: rec.updatedAt,
    });
  }

  if (params.conversationId && isValidConversationId(params.conversationId)) {
    const brainDir = resolveBrainDir(params.conversationId);
    if (fs.existsSync(brainDir)) {
      for (const entry of fs.readdirSync(brainDir, { withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const full = path.join(brainDir, entry.name);
        if (entry.name.endsWith('.html') && entry.name.startsWith('pele-')) {
          if (seenCardPaths.has(`card-artifact:${full}:`)) continue;
          const parsed = parseCardArtifact(full);
          if (parsed) {
            seenCardPaths.add(`card-artifact:${full}:`);
            items.push({
              id: parsed.id,
              source: 'conversation',
              kind: 'card-artifact',
              title: parsed.title,
              filePath: full,
              code: parsed.code,
              sourceHash: parsed.sourceHash,
              diagramType: parsed.diagramType,
              subtitle: entry.name,
              canSave: true,
              updatedAt: parsed.updatedAt,
            });
          }
        } else if (entry.name.endsWith('.md')) {
          items.push(...collectMarkdownItems(full, 'conversation', brainDir));
        }
      }
    }
  }

  for (const root of params.workspaceRoots) {
    const resolvedRoot = resolvePathOrUri(root);
    if (!resolvedRoot) continue;
    const baseForRel =
      fs.existsSync(resolvedRoot) && fs.statSync(resolvedRoot).isFile()
        ? path.dirname(resolvedRoot)
        : resolvedRoot;
    const files = walkDiagramFiles(resolvedRoot);
    for (const file of files) {
      items.push(...collectMarkdownItems(file, 'workspace', baseForRel));
    }
  }

  if (params.focusFilePath) {
    const targetPath = resolvePathOrUri(params.focusFilePath);
    const matched = items.find(
      (item) =>
        item.filePath &&
        path.resolve(item.filePath) === targetPath &&
        (params.focusBlockIndex === undefined || item.blockIndex === params.focusBlockIndex)
    );
    if (matched) {
      focusedId = matched.id;
    }
  }

  const includeDrafts = params.includeDrafts !== false;
  const drafts = includeDrafts ? listDraftSummaries(false) : [];
  const preferences = readEffectivePreferences(params.hostSupportsUi);

  const digestSource = JSON.stringify({
    watchBump: params.watchBump ?? 0,
    focusedId,
    items: items.map((i) => [i.id, i.sourceHash, i.title]),
    drafts: drafts.map((d) => [d.draftKey, d.sourceHash, d.updatedAt]),
    prefUpdatedAt: preferences.updatedAt,
    prefTheme: preferences.theme,
  });
  const etag = crypto.createHash('sha1').update(digestSource).digest('hex').slice(0, 16);
  if (params.clientEtag && params.clientEtag === etag) {
    return {
      unchanged: true,
      etag,
      focusedId,
      items: [],
      drafts,
      preferences,
    };
  }
  return {
    unchanged: false,
    etag,
    focusedId,
    items,
    drafts,
    preferences,
  };
}

function tryRenderForItem(code: string, theme: ThemeMode): {
  svg?: string;
  width?: number;
  height?: number;
  diagramType?: string;
  mermaidType?: string;
  isNativeSupported?: boolean;
  isPeleExclusive?: boolean;
} {
  try {
    const rendered = renderDiagram(code, { theme });
    return {
      svg: rendered.svg,
      width: rendered.width,
      height: rendered.height,
      diagramType: rendered.type,
      mermaidType: rendered.mermaidType,
      isNativeSupported: rendered.isNativeSupported,
      isPeleExclusive: rendered.isPeleExclusive,
    };
  } catch {
    return {};
  }
}

export function readDiskItem(params: {
  filePath: string;
  blockIndex?: number;
  kind?: SaveKind;
  allowedRoots: string[];
  theme?: ThemeMode;
}): GetItemResult {
  const filePath = resolvePathOrUri(params.filePath);
  if (!filePath) {
    return {
      status: 400,
      payload: makeAppError('INVALID_INPUT', 400, 'filePath must be a non-empty path.'),
    };
  }
  if (!isPathInsideAllowedRoots(filePath, params.allowedRoots)) {
    return {
      status: 403,
      payload: makeAppError(
        'FORBIDDEN',
        403,
        'Target path is outside allowed workspace or brain directories.',
        { filePath }
      ),
    };
  }
  if (!fs.existsSync(filePath)) {
    return {
      status: 404,
      payload: makeAppError('NOT_FOUND', 404, `File not found: ${filePath}`, { filePath }),
    };
  }
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) {
    return {
      status: 400,
      payload: makeAppError('INVALID_INPUT', 400, `Path is not a file: ${filePath}`, { filePath }),
    };
  }

  const kind = params.kind ?? inferSaveKind(filePath);
  const effectiveTheme = params.theme ?? 'flexoki';

  try {
    if (kind === 'card-artifact') {
      const parsed = parseCardArtifact(filePath);
      if (!parsed) {
        return {
          status: 400,
          payload: makeAppError(
            'INVALID_INPUT',
            400,
            'Target HTML file is not a valid Pele card artifact.',
            { filePath }
          ),
        };
      }
      const rendered = tryRenderForItem(parsed.code, effectiveTheme);
      return {
        status: 200,
        payload: {
          schemaVersion: MCP_APPS_SCHEMA_VERSION,
          ok: true,
          item: {
            id: parsed.id,
            source: 'conversation',
            kind: 'card-artifact',
            title: parsed.title,
            filePath,
            code: parsed.code,
            sourceHash: parsed.sourceHash,
            diagramType: rendered.diagramType ?? parsed.diagramType,
            subtitle: path.basename(filePath),
            canSave: true,
            updatedAt: parsed.updatedAt,
            ...rendered,
            theme: effectiveTheme,
            heightMode: parsed.heightMode,
            fixedHeight: parsed.fixedHeight,
            maxHeight: parsed.maxHeight,
          },
        },
      };
    }

    const raw = fs.readFileSync(filePath, 'utf8');
    const eol: '\r\n' | '\n' = raw.includes('\r\n') ? '\r\n' : '\n';

    if (kind === 'mmd-file') {
      const normalized = raw.replace(/\r\n/g, '\n');
      const rendered = tryRenderForItem(normalized, effectiveTheme);
      return {
        status: 200,
        payload: {
          schemaVersion: MCP_APPS_SCHEMA_VERSION,
          ok: true,
          item: {
            id: `workspace:mmd:${filePath}`,
            source: 'workspace',
            kind: 'mmd-file',
            title: path.basename(filePath),
            filePath,
            code: normalized,
            sourceHash: hashCode(normalized),
            subtitle: path.basename(filePath),
            canSave: true,
            updatedAt: stat.mtime.toISOString(),
            ...rendered,
            theme: effectiveTheme,
            eol,
          },
        },
      };
    }

    const blockIndex = params.blockIndex ?? 0;
    if (!Number.isInteger(blockIndex) || blockIndex < 0) {
      return {
        status: 400,
        payload: makeAppError('INVALID_INPUT', 400, 'blockIndex must be a non-negative integer.', {
          filePath,
        }),
      };
    }
    const { blocks } = extractMermaidBlocks(raw);
    const block = blocks[blockIndex];
    if (!block) {
      return {
        status: 404,
        payload: makeAppError(
          'NOT_FOUND',
          404,
          `Mermaid block #${blockIndex} not found in ${filePath}`,
          { filePath, blockIndex }
        ),
      };
    }
    const rendered = tryRenderForItem(block.code, effectiveTheme);
    return {
      status: 200,
      payload: {
        schemaVersion: MCP_APPS_SCHEMA_VERSION,
        ok: true,
        item: {
          id: `workspace:md:${filePath}#${block.index}`,
          source: 'workspace',
          kind: 'markdown-block',
          title: block.title,
          filePath,
          blockIndex: block.index,
          code: block.code,
          sourceHash: block.blockHash,
          subtitle: `${path.basename(filePath)}:${block.codeStartLine}`,
          canSave: true,
          updatedAt: stat.mtime.toISOString(),
          ...rendered,
          theme: effectiveTheme,
          eol,
        },
      },
    };
  } catch (err) {
    return {
      status: 500,
      payload: makeAppError(
        'IO_ERROR',
        500,
        err instanceof Error ? err.message : String(err),
        { filePath }
      ),
    };
  }
}

export function readBlobItem(itemId: string): GetItemResult {
  if (!BLOB_ID_RE.test(itemId)) {
    return {
      status: 400,
      payload: makeAppError(
        'INVALID_INPUT',
        400,
        `Invalid blob itemId (expected ${BLOB_ID_RE.source}).`
      ),
    };
  }

  const blobsDir = getBlobsDir();
  const blobPath = path.join(blobsDir, `${itemId}.json`);
  if (!isPathInsideAllowedRoots(blobPath, [blobsDir])) {
    return {
      status: 403,
      payload: makeAppError('FORBIDDEN', 403, 'Blob path escapes PLUGIN_DATA/blobs directory.'),
    };
  }
  if (!fs.existsSync(blobPath)) {
    return {
      status: 404,
      payload: makeAppError('NOT_FOUND', 404, `Blob item not found: ${itemId}`),
    };
  }

  let stat: fs.Stats;
  try {
    stat = fs.statSync(blobPath);
  } catch (err) {
    return {
      status: 500,
      payload: makeAppError('IO_ERROR', 500, err instanceof Error ? err.message : String(err)),
    };
  }

  const record = readBlob<PeleBlobRecord>(itemId, blobsDir);
  if (!record || !record.payload) {
    return {
      status: 404,
      payload: makeAppError('NOT_FOUND', 404, `Blob item unreadable or missing: ${itemId}`),
    };
  }

  const createdAtMs = Date.parse(record.createdAt);
  const now = Date.now();
  const expiredByCreatedAt =
    !Number.isFinite(createdAtMs) || now - createdAtMs > DEFAULT_BLOB_LIMITS.maxAgeMs;
  const expiredByMtime = now - stat.mtimeMs > DEFAULT_BLOB_LIMITS.maxAgeMs;
  if (expiredByCreatedAt || expiredByMtime) {
    return {
      status: 410,
      payload: makeAppError('EXPIRED', 410, `Blob item expired: ${itemId}`),
    };
  }

  const p = record.payload;
  return {
    status: 200,
    payload: {
      schemaVersion: MCP_APPS_SCHEMA_VERSION,
      ok: true,
      item: {
        id: p.itemId,
        source: p.sourceFile ? 'workspace' : 'conversation',
        kind: p.sourceFile
          ? p.blockIndex !== undefined
            ? 'markdown-block'
            : 'mmd-file'
          : 'draft',
        title: p.title,
        filePath: p.sourceFile,
        blockIndex: p.blockIndex,
        code: p.code,
        sourceHash: p.sourceHash,
        diagramType: p.diagramType,
        subtitle: p.sourceFile ? path.basename(p.sourceFile) : 'Inline Card',
        canSave: Boolean(p.sourceFile),
        updatedAt: record.createdAt,
        svg: p.svg,
        width: p.width,
        height: p.height,
        mermaidType: p.mermaidType,
        slug: p.slug,
        isNativeSupported: p.isNativeSupported,
        isPeleExclusive: p.isPeleExclusive,
        theme: p.theme,
        heightMode: p.heightMode,
        fixedHeight: p.fixedHeight,
        maxHeight: p.maxHeight,
        entityMap: p.entityMap,
      },
    },
  };
}

export function getItemPayload(
  req: GetItemRequest,
  allowedRoots: string[],
  conversationId?: string,
  hostSupportsUi = false
): GetItemResult {
  const effectiveTheme = readEffectivePreferences(hostSupportsUi).theme;

  if (req.kind === 'blob') {
    if (!req.itemId || typeof req.itemId !== 'string') {
      return {
        status: 400,
        payload: makeAppError('INVALID_INPUT', 400, 'itemId is required for kind="blob".'),
      };
    }
    return readBlobItem(req.itemId);
  }

  if (req.kind === 'draft') {
    if (!req.itemId || typeof req.itemId !== 'string') {
      return {
        status: 400,
        payload: makeAppError('INVALID_INPUT', 400, 'itemId is required for kind="draft".'),
      };
    }
    const rawKey = req.itemId.startsWith('draft:') ? req.itemId.slice('draft:'.length) : req.itemId;
    let draftKey: string;
    try {
      draftKey = normalizeDraftKey(rawKey);
    } catch (err) {
      return {
        status: 400,
        payload: makeAppError('INVALID_INPUT', 400, err instanceof Error ? err.message : String(err)),
      };
    }
    const code = readDraft(draftKey);
    if (code !== null) {
      const meta = readDraftMeta(draftKey);
      const theme = meta?.theme ?? effectiveTheme;
      const rendered = tryRenderForItem(code, theme);
      return {
        status: 200,
        payload: {
          schemaVersion: MCP_APPS_SCHEMA_VERSION,
          ok: true,
          item: {
            id: `draft:${draftKey}`,
            source: 'draft',
            kind: 'draft',
            title: meta?.title || 'Draft Diagram',
            filePath: meta?.filePath,
            blockIndex: meta?.blockIndex,
            code,
            sourceHash: meta?.codeHash || hashCode(code),
            diagramType: rendered.diagramType,
            subtitle: meta?.filePath ? `Draft: ${path.basename(meta.filePath)}` : 'Draft',
            canSave: Boolean(meta?.filePath),
            updatedAt: meta?.updatedAt,
            ...rendered,
            theme,
          },
        },
      };
    }
    return {
      status: 404,
      payload: makeAppError('NOT_FOUND', 404, `Draft not found: ${draftKey}`),
    };
  }

  if (req.filePath && typeof req.filePath === 'string' && req.filePath.trim()) {
    return readDiskItem({
      filePath: req.filePath,
      blockIndex: req.blockIndex,
      kind: req.kind,
      allowedRoots,
      theme: effectiveTheme,
    });
  }

  if (req.itemId && typeof req.itemId === 'string' && req.itemId.trim()) {
    const itemId = req.itemId.trim();
    if (BLOB_ID_RE.test(itemId)) {
      const blobRes = readBlobItem(itemId);
      if (blobRes.status !== 404) {
        return blobRes;
      }
    }
    if (itemId.startsWith('draft:')) {
      return getItemPayload(
        { ...req, kind: 'draft', itemId },
        allowedRoots,
        conversationId,
        hostSupportsUi
      );
    }

    const convStore = readStudioStore(getConversationStorePath(conversationId));
    const globalStore = readStudioStore(getGlobalFocusPath());
    const found = [...convStore.items, ...globalStore.items].find((rec) => rec.id === itemId);
    if (found) {
      const rendered = tryRenderForItem(found.code, effectiveTheme);
      return {
        status: 200,
        payload: {
          schemaVersion: MCP_APPS_SCHEMA_VERSION,
          ok: true,
          item: {
            id: found.id,
            source: found.kind === 'draft' ? 'draft' : 'conversation',
            kind: found.kind,
            title: found.title,
            filePath: found.filePath,
            blockIndex: found.blockIndex,
            code: found.code,
            sourceHash: found.sourceHash,
            diagramType: rendered.diagramType ?? found.diagramType,
            subtitle: found.filePath ? path.basename(found.filePath) : 'Session Draft',
            canSave: Boolean(
              found.filePath &&
                (found.kind === 'markdown-block' ||
                  found.kind === 'mmd-file' ||
                  found.kind === 'card-artifact')
            ),
            updatedAt: found.updatedAt,
            ...rendered,
            theme: effectiveTheme,
          },
        },
      };
    }

    if (!BLOB_ID_RE.test(itemId)) {
      return {
        status: 400,
        payload: makeAppError(
          'INVALID_INPUT',
          400,
          `Invalid itemId format (expected ${BLOB_ID_RE.source}).`
        ),
      };
    }
    return {
      status: 404,
      payload: makeAppError('NOT_FOUND', 404, `Item not found: ${itemId}`),
    };
  }

  return {
    status: 400,
    payload: makeAppError('INVALID_INPUT', 400, 'Either itemId or filePath is required.'),
  };
}

/**
 * Shared 4-gate writeback safety pipeline used by both `pele_app_save_block`
 * and standalone preview `POST /api/save`:
 * 1. Realpath root containment (403 FORBIDDEN)
 * 2. Pre-write diagram syntax validation (400 SYNTAX_ERROR)
 * 3. Non-empty SHA-256 optimistic lock (400 INVALID_INPUT / 409 HASH_CONFLICT with diskHash + diskCode)
 * 4. EOL- & indentation-preserving atomic renameSync write
 */
export function saveDiagramWithFourGates(
  req: SaveBlockRequest,
  allowedRoots: string[]
): SaveGateResult {
  const filePath = typeof req.filePath === 'string' ? resolvePathOrUri(req.filePath) : '';
  const newCode = typeof req.newCode === 'string' ? req.newCode : '';
  const expectedHash = typeof req.expectedHash === 'string' ? req.expectedHash.trim() : '';

  if (!filePath || !newCode.trim()) {
    return {
      status: 400,
      payload: makeAppError('INVALID_INPUT', 400, 'filePath and non-empty newCode are required.'),
    };
  }

  // Gate 1: Realpath root containment (checked before fs.existsSync to avoid leaking host paths)
  if (!isPathInsideAllowedRoots(filePath, allowedRoots)) {
    return {
      status: 403,
      payload: makeAppError(
        'FORBIDDEN',
        403,
        'Target path is outside allowed workspace or brain directories.',
        { filePath }
      ),
    };
  }

  if (!expectedHash) {
    return {
      status: 400,
      payload: makeAppError(
        'INVALID_INPUT',
        400,
        'expectedHash is required and must be a non-empty 16-char SHA-256 hex digest.',
        { filePath }
      ),
    };
  }

  if (!fs.existsSync(filePath)) {
    return {
      status: 404,
      payload: makeAppError('NOT_FOUND', 404, `File not found: ${filePath}`, { filePath }),
    };
  }

  if (!fs.statSync(filePath).isFile()) {
    return {
      status: 400,
      payload: makeAppError('INVALID_INPUT', 400, `Target path is not a file: ${filePath}`, {
        filePath,
      }),
    };
  }

  const kind: SaveKind | string = req.kind ?? inferSaveKind(filePath);
  if (kind !== 'markdown-block' && kind !== 'mmd-file' && kind !== 'card-artifact') {
    return {
      status: 400,
      payload: makeAppError('INVALID_INPUT', 400, `Unsupported save kind: ${String(kind)}`, {
        filePath,
      }),
    };
  }

  if (
    kind === 'markdown-block' &&
    req.blockIndex !== undefined &&
    (!Number.isInteger(req.blockIndex) || req.blockIndex < 0)
  ) {
    return {
      status: 400,
      payload: makeAppError('INVALID_INPUT', 400, 'blockIndex must be a non-negative integer.', {
        filePath,
      }),
    };
  }

  // Gate 2: Pre-write syntax validation before touching disk
  const validation = validateDiagram(newCode, { filePath });
  if (!validation.valid) {
    return {
      status: 400,
      payload: makeAppError(
        'SYNTAX_ERROR',
        400,
        validation.diagnostics[0]?.message || 'Diagram syntax validation failed.',
        { filePath, diagnostics: validation.diagnostics }
      ),
    };
  }
  try {
    renderDiagram(newCode);
  } catch (err) {
    return {
      status: 400,
      payload: makeAppError(
        'SYNTAX_ERROR',
        400,
        err instanceof Error ? err.message : String(err),
        { filePath }
      ),
    };
  }

  const clearOptionalDraft = (): boolean => {
    if (!req.clearDraftKey || !req.clearDraftKey.trim()) return false;
    try {
      return deleteDraft(normalizeDraftKey(req.clearDraftKey));
    } catch {
      return false;
    }
  };

  try {
    if (kind === 'markdown-block') {
      const blockIndex = req.blockIndex ?? 0;
      const rawBefore = fs.readFileSync(filePath, 'utf8');
      const existingBlock = extractMermaidBlocks(rawBefore).blocks[blockIndex];
      if (!existingBlock) {
        return {
          status: 404,
          payload: makeAppError(
            'NOT_FOUND',
            404,
            `Mermaid block #${blockIndex} not found in ${filePath}`,
            { filePath, blockIndex }
          ),
        };
      }

      // Gates 3 & 4: Optimistic SHA-256 lock + EOL/indent-preserving atomic replace
      const res = replaceMermaidBlockInFile(filePath, blockIndex, expectedHash, newCode);
      const draftCleared = clearOptionalDraft();
      return {
        status: 200,
        payload: {
          schemaVersion: MCP_APPS_SCHEMA_VERSION,
          ok: true,
          filePath,
          blockIndex,
          updatedHash: res.updatedHash,
          codeStartLine: res.codeStartLine,
          fenceEndLine: res.fenceEndLine,
          savedAt: new Date().toISOString(),
          draftCleared,
        },
      };
    }

    if (kind === 'mmd-file') {
      const currentRaw = fs.readFileSync(filePath, 'utf8');
      const eol = currentRaw.includes('\r\n') ? '\r\n' : '\n';
      const diskCode = currentRaw.replace(/\r\n/g, '\n');
      const diskHash = hashCode(diskCode);
      if (diskHash !== expectedHash) {
        return {
          status: 409,
          payload: makeAppError(
            'HASH_CONFLICT',
            409,
            `File changed on disk (expected ${expectedHash}, found ${diskHash}).`,
            { filePath, diskHash, diskCode }
          ),
        };
      }
      const normalized = newCode.replace(/\r\n/g, '\n');
      const output = eol === '\r\n' ? normalized.replace(/\n/g, '\r\n') : normalized;
      writeFileAtomic(filePath, output);
      const draftCleared = clearOptionalDraft();
      return {
        status: 200,
        payload: {
          schemaVersion: MCP_APPS_SCHEMA_VERSION,
          ok: true,
          filePath,
          updatedHash: hashCode(normalized),
          savedAt: new Date().toISOString(),
          draftCleared,
        },
      };
    }

    // kind === 'card-artifact'
    const existing = parseCardArtifact(filePath);
    if (!existing) {
      return {
        status: 400,
        payload: makeAppError(
          'INVALID_INPUT',
          400,
          'Target HTML file is not a valid Pele card artifact.',
          { filePath }
        ),
      };
    }
    if (existing.sourceHash !== expectedHash) {
      return {
        status: 409,
        payload: makeAppError(
          'HASH_CONFLICT',
          409,
          `Card artifact changed on disk (expected ${expectedHash}, found ${existing.sourceHash}).`,
          { filePath, diskHash: existing.sourceHash, diskCode: existing.code }
        ),
      };
    }
    const theme = normalizeThemeMode(req.theme);
    const rendered = renderDiagram(newCode, { theme });
    const normalized = newCode.replace(/\r\n/g, '\n');
    const updatedHash = hashCode(normalized);
    const preservedHeight =
      existing.heightMode === 'fixed' && existing.fixedHeight
        ? existing.fixedHeight
        : normalizeCardHeight(existing.heightMode);
    const html = buildCardHtml({
      rendered,
      code: normalized,
      title: req.title || existing.title,
      theme,
      standalonePage: existing.standalonePage,
      height: preservedHeight,
      maxHeight: existing.maxHeight,
      sourceHash: updatedHash,
    });
    writeFileAtomic(filePath, html);
    const draftCleared = clearOptionalDraft();
    return {
      status: 200,
      payload: {
        schemaVersion: MCP_APPS_SCHEMA_VERSION,
        ok: true,
        filePath,
        updatedHash,
        savedAt: new Date().toISOString(),
        draftCleared,
      },
    };
  } catch (err) {
    if (err instanceof HashConflictError) {
      const blockIndex = req.blockIndex ?? 0;
      let diskHash: string | undefined;
      let diskCode: string | undefined;
      try {
        const currentRaw = fs.readFileSync(filePath, 'utf8');
        const currentBlock = extractMermaidBlocks(currentRaw).blocks[blockIndex];
        if (currentBlock) {
          diskHash = currentBlock.blockHash;
          diskCode = currentBlock.code;
        }
      } catch {
        // Ignore secondary read failure
      }
      return {
        status: 409,
        payload: makeAppError('HASH_CONFLICT', 409, err.message, {
          filePath,
          blockIndex,
          ...(diskHash !== undefined ? { diskHash } : {}),
          ...(diskCode !== undefined ? { diskCode } : {}),
        }),
      };
    }
    return {
      status: 500,
      payload: makeAppError(
        'IO_ERROR',
        500,
        err instanceof Error ? err.message : String(err),
        { filePath }
      ),
    };
  }
}
