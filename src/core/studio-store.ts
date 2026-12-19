import fs from 'node:fs';
import path from 'node:path';
import { hashCode, writeFileAtomic } from './markdown.js';
import { normalizeThemeMode, type ThemeMode } from './palette.js';
import {
  getBlobsDir,
  getDraftsDir,
  getPreferencesPath,
  getStudioIndexPath,
  isValidConversationId,
  resolveBrainDir,
  resolveLegacySidecarFocusPath,
} from './platform.js';

export interface StudioItemRecord {
  id: string;
  kind: 'card-artifact' | 'svg-artifact' | 'markdown-block' | 'mmd-file' | 'draft';
  title: string;
  filePath?: string;
  blockIndex?: number;
  code: string;
  diagramType?: string;
  sourceHash: string;
  updatedAt: string;
}

export interface StudioStoreFile {
  focusedId?: string;
  items: StudioItemRecord[];
}

export interface StudioIndexFile {
  schemaVersion: 1;
  focusedId?: string;
  migratedFromLegacy?: boolean;
  items: StudioItemRecord[];
}

export interface PelePreferences {
  schemaVersion: 1;
  theme: ThemeMode;
  heightMode: 'auto' | 'compact' | 'fixed';
  fixedHeight?: number;
  maxHeight: number;
  pngScale: 1 | 2 | 3;
  inspectorEnabled: boolean;
  sidebarCollapsed: boolean;
  updatedAt: string;
}

export interface BlobPruneLimits {
  maxFiles?: number;
  maxTotalBytes?: number;
  maxAgeMs?: number;
}

export const DRAFT_KEY_HEX_RE = /^[0-9a-f]{16}$/;
export const BLOB_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
export const MAX_STUDIO_INDEX_ITEMS = 100;
export const DEFAULT_BLOB_LIMITS = {
  maxFiles: 50,
  maxTotalBytes: 100 * 1024 * 1024,
  maxAgeMs: 7 * 24 * 60 * 60 * 1000,
} as const;

function defaultPreferences(): PelePreferences {
  return {
    schemaVersion: 1,
    theme: 'flexoki',
    heightMode: 'auto',
    maxHeight: 10000,
    pngScale: 2,
    inspectorEnabled: true,
    sidebarCollapsed: false,
    updatedAt: new Date(0).toISOString(),
  };
}

function normalizePreferences(raw: Partial<PelePreferences>, fallback: PelePreferences): PelePreferences {
  const heightMode: PelePreferences['heightMode'] =
    raw.heightMode === 'compact' || raw.heightMode === 'fixed' || raw.heightMode === 'auto'
      ? raw.heightMode
      : fallback.heightMode;
  const maxHeightRaw =
    typeof raw.maxHeight === 'number' && Number.isFinite(raw.maxHeight)
      ? raw.maxHeight
      : fallback.maxHeight;
  const maxHeight = Math.min(10000, Math.max(200, Math.round(maxHeightRaw)));
  const pngScale: PelePreferences['pngScale'] =
    raw.pngScale === 1 || raw.pngScale === 2 || raw.pngScale === 3
      ? raw.pngScale
      : fallback.pngScale;
  const fixedHeight =
    typeof raw.fixedHeight === 'number' && Number.isFinite(raw.fixedHeight)
      ? Math.min(10000, Math.max(120, Math.round(raw.fixedHeight)))
      : raw.fixedHeight === undefined
        ? fallback.fixedHeight
        : undefined;

  const result: PelePreferences = {
    schemaVersion: 1,
    theme: raw.theme !== undefined ? normalizeThemeMode(raw.theme) : fallback.theme,
    heightMode,
    maxHeight,
    pngScale,
    inspectorEnabled:
      typeof raw.inspectorEnabled === 'boolean' ? raw.inspectorEnabled : fallback.inspectorEnabled,
    sidebarCollapsed:
      typeof raw.sidebarCollapsed === 'boolean' ? raw.sidebarCollapsed : fallback.sidebarCollapsed,
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : fallback.updatedAt,
  };
  if (fixedHeight !== undefined) {
    result.fixedHeight = fixedHeight;
  }
  return result;
}

function isValidStudioItem(value: unknown): value is StudioItemRecord {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<StudioItemRecord>;
  return (
    typeof item.id === 'string' &&
    item.id.length > 0 &&
    typeof item.title === 'string' &&
    typeof item.code === 'string' &&
    (item.kind === 'card-artifact' ||
      item.kind === 'svg-artifact' ||
      item.kind === 'markdown-block' ||
      item.kind === 'mmd-file' ||
      item.kind === 'draft')
  );
}

function normalizeStudioItem(item: StudioItemRecord): StudioItemRecord {
  return {
    ...item,
    sourceHash:
      typeof item.sourceHash === 'string' && item.sourceHash.length > 0
        ? item.sourceHash
        : hashCode(item.code),
    updatedAt:
      typeof item.updatedAt === 'string' && item.updatedAt.length > 0
        ? item.updatedAt
        : new Date().toISOString(),
  };
}

function resolveSafeChildPath(dir: string, filename: string): string {
  const baseDir = path.resolve(dir);
  const targetPath = path.resolve(baseDir, filename);
  const rel = path.relative(baseDir, targetPath);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Resolved path escapes storage directory: ${filename}`);
  }
  return targetPath;
}

function assertValidDraftKey(draftKey: string): string {
  if (typeof draftKey !== 'string' || !DRAFT_KEY_HEX_RE.test(draftKey)) {
    throw new Error(`Invalid draft key (expected 16 lowercase hex chars): ${String(draftKey)}`);
  }
  return draftKey;
}

function assertValidBlobId(itemId: string): string {
  if (typeof itemId !== 'string' || !BLOB_ID_RE.test(itemId)) {
    throw new Error(`Invalid blob itemId (expected ${BLOB_ID_RE.source}): ${String(itemId)}`);
  }
  return itemId;
}

export function getConversationStorePath(convId?: string): string | null {
  if (!isValidConversationId(convId)) return null;
  const brainDir = resolveBrainDir(convId);
  return path.join(brainDir, 'scratch', 'pele_studio', 'items.json');
}

export function getGlobalFocusPath(): string {
  return getStudioIndexPath();
}

export function readStudioStore(storePath: string | null): StudioStoreFile {
  if (!storePath) return { items: [] };
  try {
    if (!fs.existsSync(storePath)) return { items: [] };
    const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8')) as Partial<StudioStoreFile>;
    const items = Array.isArray(parsed.items) ? parsed.items.filter(isValidStudioItem) : [];
    return {
      focusedId: typeof parsed.focusedId === 'string' ? parsed.focusedId : undefined,
      items,
    };
  } catch {
    return { items: [] };
  }
}

function readStudioIndexFile(indexPath: string): StudioIndexFile | null {
  try {
    if (!fs.existsSync(indexPath)) return null;
    const parsed = JSON.parse(fs.readFileSync(indexPath, 'utf8')) as Partial<StudioIndexFile>;
    if (!parsed || typeof parsed !== 'object') return null;
    const items = Array.isArray(parsed.items) ? parsed.items.filter(isValidStudioItem) : [];
    return {
      schemaVersion: 1,
      focusedId: typeof parsed.focusedId === 'string' ? parsed.focusedId : undefined,
      migratedFromLegacy: parsed.migratedFromLegacy === true ? true : undefined,
      items: items.map(normalizeStudioItem).slice(0, MAX_STUDIO_INDEX_ITEMS),
    };
  } catch {
    return null;
  }
}

/**
 * Performs a one-way, idempotent, read-only import from the legacy v0.1
 * `sidecar_data/antigravity-pele/pele_studio/focus.json` into `${PLUGIN_DATA}/studio-index.json`.
 * Never writes, renames, or deletes any file in the legacy directory.
 */
export function migrateLegacySidecarFocusIfNeeded(
  targetIndexPath = getStudioIndexPath(),
  legacyFocusPath = resolveLegacySidecarFocusPath()
): { migrated: boolean; itemCount: number; sourcePath: string; targetPath: string } {
  const existing = readStudioIndexFile(targetIndexPath);
  if (existing && (existing.migratedFromLegacy || existing.items.length > 0)) {
    return {
      migrated: false,
      itemCount: existing.items.length,
      sourcePath: legacyFocusPath,
      targetPath: targetIndexPath,
    };
  }

  let legacyRaw: string;
  try {
    if (!fs.existsSync(legacyFocusPath)) {
      return {
        migrated: false,
        itemCount: 0,
        sourcePath: legacyFocusPath,
        targetPath: targetIndexPath,
      };
    }
    legacyRaw = fs.readFileSync(legacyFocusPath, 'utf8');
  } catch {
    return {
      migrated: false,
      itemCount: 0,
      sourcePath: legacyFocusPath,
      targetPath: targetIndexPath,
    };
  }

  let parsed: Partial<StudioStoreFile>;
  try {
    const json: unknown = JSON.parse(legacyRaw);
    if (!json || typeof json !== 'object') {
      return {
        migrated: false,
        itemCount: 0,
        sourcePath: legacyFocusPath,
        targetPath: targetIndexPath,
      };
    }
    parsed = json as Partial<StudioStoreFile>;
  } catch {
    return {
      migrated: false,
      itemCount: 0,
      sourcePath: legacyFocusPath,
      targetPath: targetIndexPath,
    };
  }

  const normalizedItems = Array.isArray(parsed.items)
    ? parsed.items.filter(isValidStudioItem).map(normalizeStudioItem).slice(0, MAX_STUDIO_INDEX_ITEMS)
    : [];
  const nextIndex: StudioIndexFile = {
    schemaVersion: 1,
    focusedId: typeof parsed.focusedId === 'string' ? parsed.focusedId : normalizedItems[0]?.id,
    migratedFromLegacy: true,
    items: normalizedItems,
  };
  writeFileAtomic(targetIndexPath, JSON.stringify(nextIndex, null, 2));

  return {
    migrated: true,
    itemCount: normalizedItems.length,
    sourcePath: legacyFocusPath,
    targetPath: targetIndexPath,
  };
}

export function upsertStudioItem(
  convId: string | undefined,
  item: Omit<StudioItemRecord, 'sourceHash' | 'updatedAt'> & { sourceHash?: string },
  focus = true
): StudioItemRecord {
  const fullItem: StudioItemRecord = {
    ...item,
    sourceHash: item.sourceHash || hashCode(item.code),
    updatedAt: new Date().toISOString(),
  };

  const convStorePath = getConversationStorePath(convId);
  if (convStorePath) {
    const convStore = readStudioStore(convStorePath);
    const filtered = convStore.items.filter((existing) => existing.id !== fullItem.id);
    filtered.unshift(fullItem);
    const nextConv: StudioStoreFile = {
      focusedId: focus ? fullItem.id : convStore.focusedId,
      items: filtered.slice(0, MAX_STUDIO_INDEX_ITEMS),
    };
    writeFileAtomic(convStorePath, JSON.stringify(nextConv, null, 2));
  }

  const indexPath = getStudioIndexPath();
  migrateLegacySidecarFocusIfNeeded(indexPath);
  const existingIndex = readStudioIndexFile(indexPath);
  const filteredIndex = (existingIndex?.items ?? []).filter((existing) => existing.id !== fullItem.id);
  filteredIndex.unshift(fullItem);
  const nextIndex: StudioIndexFile = {
    schemaVersion: 1,
    focusedId: focus ? fullItem.id : existingIndex?.focusedId,
    ...(existingIndex?.migratedFromLegacy ? { migratedFromLegacy: true } : {}),
    items: filteredIndex.slice(0, MAX_STUDIO_INDEX_ITEMS),
  };
  writeFileAtomic(indexPath, JSON.stringify(nextIndex, null, 2));

  return fullItem;
}

export function readPreferences(prefsPath = getPreferencesPath()): PelePreferences {
  const defaults = defaultPreferences();
  try {
    if (!fs.existsSync(prefsPath)) return defaults;
    const parsed = JSON.parse(fs.readFileSync(prefsPath, 'utf8')) as Partial<PelePreferences>;
    if (!parsed || typeof parsed !== 'object') return defaults;
    return normalizePreferences(parsed, defaults);
  } catch {
    return defaults;
  }
}

export function writePreferences(
  patch: Partial<Omit<PelePreferences, 'schemaVersion' | 'updatedAt'>>,
  prefsPath = getPreferencesPath()
): PelePreferences {
  const current = readPreferences(prefsPath);
  const next = normalizePreferences(
    {
      ...patch,
      updatedAt: new Date().toISOString(),
    },
    current
  );
  writeFileAtomic(prefsPath, JSON.stringify(next, null, 2));
  return next;
}

export function saveDraft(draftKey: string, code: string, draftsDir = getDraftsDir()): string {
  const key = assertValidDraftKey(draftKey);
  const mmdPath = resolveSafeChildPath(draftsDir, `${key}.mmd`);
  const metaPath = resolveSafeChildPath(draftsDir, `${key}.meta.json`);
  const normalizedCode = code.replace(/\r\n/g, '\n');

  writeFileAtomic(mmdPath, normalizedCode);
  writeFileAtomic(
    metaPath,
    JSON.stringify(
      {
        draftKey: key,
        codeHash: hashCode(normalizedCode),
        bytes: Buffer.byteLength(normalizedCode, 'utf8'),
        updatedAt: new Date().toISOString(),
      },
      null,
      2
    )
  );
  return mmdPath;
}

export function readDraft(draftKey: string, draftsDir = getDraftsDir()): string | null {
  const key = assertValidDraftKey(draftKey);
  const mmdPath = resolveSafeChildPath(draftsDir, `${key}.mmd`);
  try {
    if (!fs.existsSync(mmdPath)) return null;
    return fs.readFileSync(mmdPath, 'utf8');
  } catch {
    return null;
  }
}

export function listDraftHashes(draftsDir = getDraftsDir()): string[] {
  try {
    if (!fs.existsSync(draftsDir)) return [];
    return fs
      .readdirSync(draftsDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.mmd'))
      .map((entry) => entry.name.slice(0, -4))
      .filter((stem) => DRAFT_KEY_HEX_RE.test(stem))
      .sort();
  } catch {
    return [];
  }
}

export function deleteDraft(draftKey: string, draftsDir = getDraftsDir()): boolean {
  const key = assertValidDraftKey(draftKey);
  const mmdPath = resolveSafeChildPath(draftsDir, `${key}.mmd`);
  const metaPath = resolveSafeChildPath(draftsDir, `${key}.meta.json`);
  let deleted = false;
  for (const target of [mmdPath, metaPath]) {
    if (fs.existsSync(target)) {
      fs.rmSync(target, { force: true });
      deleted = true;
    }
  }
  return deleted;
}

export function writeBlob(itemId: string, payload: unknown, blobsDir = getBlobsDir()): string {
  const id = assertValidBlobId(itemId);
  const blobPath = resolveSafeChildPath(blobsDir, `${id}.json`);
  writeFileAtomic(blobPath, JSON.stringify(payload));
  return blobPath;
}

export function readBlob<T = unknown>(itemId: string, blobsDir = getBlobsDir()): T | null {
  const id = assertValidBlobId(itemId);
  const blobPath = resolveSafeChildPath(blobsDir, `${id}.json`);
  try {
    if (!fs.existsSync(blobPath)) return null;
    return JSON.parse(fs.readFileSync(blobPath, 'utf8')) as T;
  } catch {
    return null;
  }
}

export function pruneBlobs(blobsDir = getBlobsDir(), limits: BlobPruneLimits = {}): number {
  const maxFiles = limits.maxFiles ?? DEFAULT_BLOB_LIMITS.maxFiles;
  const maxTotalBytes = limits.maxTotalBytes ?? DEFAULT_BLOB_LIMITS.maxTotalBytes;
  const maxAgeMs = limits.maxAgeMs ?? DEFAULT_BLOB_LIMITS.maxAgeMs;

  if (!fs.existsSync(blobsDir)) return 0;

  interface BlobEntry {
    filePath: string;
    name: string;
    size: number;
    mtimeMs: number;
  }

  const now = Date.now();
  const entries: BlobEntry[] = [];
  for (const dirent of fs.readdirSync(blobsDir, { withFileTypes: true })) {
    if (!dirent.isFile() || !dirent.name.endsWith('.json')) continue;
    const filePath = resolveSafeChildPath(blobsDir, dirent.name);
    try {
      const stat = fs.statSync(filePath);
      entries.push({
        filePath,
        name: dirent.name,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
      });
    } catch {
      // Ignore files removed concurrently
    }
  }

  let removed = 0;
  const fresh: BlobEntry[] = [];
  for (const entry of entries) {
    if (now - entry.mtimeMs > maxAgeMs) {
      fs.rmSync(entry.filePath, { force: true });
      removed += 1;
    } else {
      fresh.push(entry);
    }
  }

  fresh.sort((a, b) => (b.mtimeMs !== a.mtimeMs ? b.mtimeMs - a.mtimeMs : b.name.localeCompare(a.name)));
  let totalBytes = fresh.reduce((sum, entry) => sum + entry.size, 0);

  while (fresh.length > 0 && (fresh.length > maxFiles || totalBytes > maxTotalBytes)) {
    const oldest = fresh.pop()!;
    fs.rmSync(oldest.filePath, { force: true });
    totalBytes -= oldest.size;
    removed += 1;
  }

  return removed;
}
