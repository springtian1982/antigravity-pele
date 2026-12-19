/**
 * Frozen SEP-1865 MCP Apps interface contract shared by backend (`src/mcp/*`,
 * `src/preview/*`) and browser UI surfaces (`src/apps/*`).
 *
 * IMPORTANT: This module MUST remain pure TypeScript types + JSON schemas +
 * plain constants with ZERO runtime imports (no `zod`, no `node:*`, no `pele`)
 * so browser bundles such as `dist/ui/card.html` can import it with zero bloat.
 */
import type { ThemeMode } from '../core/palette.js';
import type { DiagramDiagnostic } from '../core/renderer.js';
import type { PelePreferences } from '../core/studio-store.js';

export type { DiagramDiagnostic, PelePreferences, ThemeMode };

export const UI_CARD_URI = 'ui://pele/card.html' as const;
export const UI_STUDIO_URI = 'ui://pele/studio.html' as const;
export const UI_FILE_VIEWER_URI = 'ui://pele/file-viewer.html' as const;
export const MCP_APP_MIME_TYPE = 'text/html;profile=mcp-app' as const;

/** Alias constants matching P2 §2.4 naming. */
export const MCP_APPS_MIME = MCP_APP_MIME_TYPE;
export const MCP_APPS_SCHEMA_VERSION = 1 as const;
export const MAX_INLINE_RESULT_BYTES = 800 * 1024; // 819,200 B UTF-8 (200 KiB below 1 MiB trajectory cap)
export const MAX_UI_RESOURCE_BYTES = 10 * 1024 * 1024; // 10 MiB host ceiling
export const MCP_INLINE_MAX_HEIGHT = 10_000; // Unlocked by scrollable: false
export const APP_INTERNAL_DESC_PREFIX = '[App-Internal RPC — do not call directly from model]' as const;

/** Tool-name ceiling enforced by Antigravity (64 chars total - 23-char prefix). */
export const MCP_TOOL_PREFIX = 'mcp_pele-diagrams_pele_' as const;
export const MAX_TOOL_NAME_LENGTH = 41 as const;

export const UI_RESOURCE_URIS = {
  card: UI_CARD_URI,
  studio: UI_STUDIO_URI,
  fileViewer: UI_FILE_VIEWER_URI,
} as const;

export const UI_RESOURCE_FILES: Readonly<Record<string, string>> = {
  [UI_CARD_URI]: 'card.html',
  [UI_STUDIO_URI]: 'studio.html',
  [UI_FILE_VIEWER_URI]: 'file-viewer.html',
};

/** Validation patterns mirrored from `src/core/studio-store.ts` without importing `node:fs`. */
export const BLOB_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
export const DRAFT_KEY_HEX_RE = /^[0-9a-f]{16}$/;

export const THEME_MODES = [
  'flexoki',
  'flexoki-light',
  'flexoki-dark',
  'gov',
  'gov-light',
  'gov-dark',
  'github',
  'github-light',
  'github-dark',
  'print-mono',
  'host',
] as const satisfies readonly ThemeMode[];

export const DEFAULT_MCP_PREFERENCES: PelePreferences = {
  schemaVersion: 1,
  theme: 'host',
  heightMode: 'auto',
  maxHeight: MCP_INLINE_MAX_HEIGHT,
  pngScale: 2,
  inspectorEnabled: true,
  sidebarCollapsed: false,
  updatedAt: '1970-01-01T00:00:00.000Z',
};

export const LEGACY_TOOL_ALIASES = {
  pele_open_in_studio: 'pele_open_studio',
} as const;

export type LegacyToolAlias = keyof typeof LEGACY_TOOL_ALIASES;

export type McpUiVisibility = 'model' | 'app';

export interface AntigravityUiEntrypoint {
  type: 'aux_pane' | 'global' | 'file';
  title: string;
  hideFloatingComposer?: boolean;
  extensions?: string[];
}

export interface UiResourceMeta {
  ui?: {
    prefersBorder?: boolean;
    availableDisplayModes?: Array<'inline' | 'fullscreen' | 'pip'>;
  };
  'com.google.antigravity/ui'?: {
    scrollable?: boolean;
  };
  [key: string]: unknown;
}

export interface UiResourceDef {
  uri: string;
  name: string;
  description: string;
  mimeType: typeof MCP_APP_MIME_TYPE;
  _meta: UiResourceMeta;
}

export interface ToolMeta {
  ui?: {
    resourceUri?: string;
    visibility?: McpUiVisibility[];
  };
  'com.google.antigravity/ui'?: {
    entrypoints?: AntigravityUiEntrypoint[];
  };
  [key: string]: unknown;
}

export interface ToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  _meta?: ToolMeta;
}

/**
 * MCP Apps UI resources exposed via `resources/list` and `resources/read`.
 * `_meta.ui.csp` is intentionally omitted so hosts enforce `default-src 'none'`.
 */
export const RESOURCES: readonly UiResourceDef[] = [
  {
    uri: UI_CARD_URI,
    name: 'Pele Inline Card',
    description: 'Zero-engine inline interactive diagram card (unclipped up to 10,000px height).',
    mimeType: MCP_APP_MIME_TYPE,
    _meta: {
      ui: { prefersBorder: false },
      'com.google.antigravity/ui': { scrollable: false },
    },
  },
  {
    uri: UI_STUDIO_URI,
    name: 'Pele Studio',
    description: 'Full interactive Mermaid 12.1 & Pele extended diagram workbench.',
    mimeType: MCP_APP_MIME_TYPE,
    _meta: {
      ui: { prefersBorder: false },
    },
  },
  {
    uri: UI_FILE_VIEWER_URI,
    name: 'Pele Diagram Editor',
    description: 'Native .mmd and .mermaid file viewer and editor.',
    mimeType: MCP_APP_MIME_TYPE,
    _meta: {
      ui: { prefersBorder: false },
    },
  },
];

/**
 * Canonical 10 MCP tools exposed in `tools/list`.
 * Note: `pele_open_in_studio` is intentionally NOT listed here to avoid
 * duplicate "Pele Studio" entries in Antigravity menus (see ADR-007 §4).
 */
export const TOOLS: readonly ToolDef[] = [
  {
    name: 'pele_render_card',
    description:
      'Render any of the 33 Mermaid 12.1 & Pele extended diagram types into an inline interactive MCP App card (`ui://pele/card.html`) with unclipped height up to 10,000px. On non-UI hosts (e.g. CLI), returns a concise text summary.',
    inputSchema: {
      type: 'object',
      properties: {
        code: {
          type: 'string',
          description: 'Mermaid or Pele extended diagram source code.',
        },
        title: {
          type: 'string',
          description: 'Human-readable diagram title shown in the card header.',
        },
        theme: {
          type: 'string',
          enum: [...THEME_MODES],
          description:
            'Color palette preset (5 families, 11 modes; default: "host" in MCP App hosts, "flexoki" otherwise).',
        },
        height: {
          type: 'string',
          description:
            'Card height mode: "auto" (default), "compact" (<= 416px), or a pixel height string such as "680".',
        },
        maxHeight: {
          type: 'number',
          minimum: 200,
          maximum: MCP_INLINE_MAX_HEIGHT,
          description: `Maximum inline card height in pixels when height is "auto" (default: ${MCP_INLINE_MAX_HEIGHT}).`,
        },
        sourceFile: {
          type: 'string',
          description: 'Optional workspace source file path associated with this diagram.',
        },
        blockIndex: {
          type: 'integer',
          minimum: 0,
          description: 'Optional zero-based Mermaid fence index within sourceFile.',
        },
        outputPath: {
          type: 'string',
          description:
            'Deprecated legacy option retained for backward compatibility; ignored for inline MCP App rendering.',
        },
      },
      required: ['code'],
    },
    _meta: {
      ui: {
        resourceUri: UI_CARD_URI,
        visibility: ['model', 'app'],
      },
    },
  },
  {
    name: 'pele_open_studio',
    description:
      'Open Pele Studio (`ui://pele/studio.html`) in the side pane or global view, optionally focused on a Markdown/Mermaid file block, draft key, or raw source snippet. All parameters are optional so manual launches pass {}.',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: {
          type: 'string',
          description: 'Optional path to an existing .md, .mmd, or .mermaid file to focus.',
        },
        blockIndex: {
          type: 'integer',
          minimum: 0,
          description: 'Optional zero-based Mermaid fence index within filePath.',
        },
        code: {
          type: 'string',
          description: 'Optional Mermaid draft source when opening without a file.',
        },
        title: {
          type: 'string',
          description: 'Optional display title for the focused item.',
        },
        theme: {
          type: 'string',
          enum: [...THEME_MODES],
          description: 'Optional initial color palette preset.',
        },
        itemId: {
          type: 'string',
          description: 'Optional stored item or blob identifier to focus.',
        },
        draftKey: {
          type: 'string',
          description: 'Optional draft key (raw string or 16-char lowercase hex) to restore.',
        },
      },
    },
    _meta: {
      ui: {
        resourceUri: UI_STUDIO_URI,
        visibility: ['model', 'app'],
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          {
            type: 'aux_pane',
            title: 'Pele Studio',
            hideFloatingComposer: true,
          },
          {
            type: 'global',
            title: 'Pele Studio',
          },
        ],
      },
    },
  },
  {
    name: 'pele_file_viewer',
    description:
      'Open a standalone .mmd or .mermaid file inside the Pele Diagram Editor (`ui://pele/file-viewer.html`).',
    inputSchema: {
      type: 'object',
      properties: {
        file: {
          type: 'object',
          description: 'Optional opaque host file descriptor supplied by file entrypoints.',
          properties: {
            name: { type: 'string' },
            resourceUri: { type: 'string' },
            uri: { type: 'string' },
          },
        },
      },
    },
    _meta: {
      ui: {
        resourceUri: UI_FILE_VIEWER_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          {
            type: 'file',
            title: 'Pele Diagram Editor',
            extensions: ['.mmd', '.mermaid'],
          },
        ],
      },
    },
  },
  {
    name: 'pele_render_artifact_svg',
    description:
      'Render a Mermaid or Pele extended diagram into a standalone Light/Dark adaptive .svg file (Flexoki, Government Clean, GitHub Primer, or Print Mono) for embedding inside session .md artifacts.',
    inputSchema: {
      type: 'object',
      properties: {
        code: {
          type: 'string',
          description: 'Mermaid or Pele extended diagram source code.',
        },
        title: {
          type: 'string',
          description: 'Caption/alt text and filename slug for the SVG artifact.',
        },
        outputPath: {
          type: 'string',
          description:
            'Optional absolute target .svg path. Defaults to the active conversation artifact directory.',
        },
        theme: {
          type: 'string',
          enum: [...THEME_MODES],
          description: 'Color palette preset (default: flexoki).',
        },
      },
      required: ['code'],
    },
  },
  {
    name: 'pele_check_markdown',
    description:
      'Validate all Mermaid fenced blocks in one or more .md / .mmd / .mermaid files or directories with exact file line/column diagnostics.',
    inputSchema: {
      type: 'object',
      properties: {
        paths: {
          type: 'array',
          items: { type: 'string' },
          description: 'File or directory paths to scan.',
        },
        strictMermaid: {
          type: 'boolean',
          description:
            'When true, flag Pele-exclusive extended diagram types (e.g. swimlane-beta, agentflow-beta) as warnings for GitHub compatibility.',
        },
      },
      required: ['paths'],
    },
  },
  {
    name: 'pele_app_get_state',
    description: `${APP_INTERNAL_DESC_PREFIX} Return ETag-aware Studio tree state, saved drafts, preferences, and workspace roots.`,
    inputSchema: {
      type: 'object',
      properties: {
        conversationId: { type: 'string' },
        workspaceRoots: { type: 'array', items: { type: 'string' } },
        filePath: { type: 'string' },
        blockIndex: { type: 'integer', minimum: 0 },
        clientEtag: { type: 'string' },
        includeDrafts: { type: 'boolean' },
      },
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  {
    name: 'pele_app_get_item',
    description: `${APP_INTERNAL_DESC_PREFIX} Fetch a diagram item or oversized blob payload by itemId or filePath/blockIndex.`,
    inputSchema: {
      type: 'object',
      properties: {
        itemId: { type: 'string' },
        filePath: { type: 'string' },
        blockIndex: { type: 'integer', minimum: 0 },
        kind: {
          type: 'string',
          enum: ['blob', 'markdown-block', 'mmd-file', 'card-artifact', 'draft'],
        },
        includeEntityMap: { type: 'boolean' },
        workspaceRoots: { type: 'array', items: { type: 'string' } },
        conversationId: { type: 'string' },
      },
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  {
    name: 'pele_app_save_block',
    description: `${APP_INTERNAL_DESC_PREFIX} Atomically write edited diagram source back to disk using 4-gate safety (root containment, syntax check, 16-char SHA-256 optimistic lock, EOL-preserving atomic rename).`,
    inputSchema: {
      type: 'object',
      properties: {
        filePath: { type: 'string' },
        blockIndex: { type: 'integer', minimum: 0 },
        kind: {
          type: 'string',
          enum: ['markdown-block', 'mmd-file', 'card-artifact'],
        },
        expectedHash: { type: 'string' },
        newCode: { type: 'string' },
        title: { type: 'string' },
        theme: { type: 'string', enum: [...THEME_MODES] },
        workspaceRoots: { type: 'array', items: { type: 'string' } },
        conversationId: { type: 'string' },
        clearDraftKey: { type: 'string' },
      },
      required: ['filePath', 'expectedHash', 'newCode'],
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  {
    name: 'pele_app_save_draft',
    description: `${APP_INTERNAL_DESC_PREFIX} Persist or clear an editor draft under PLUGIN_DATA/drafts/ (debounced at 300ms; replaces localStorage).`,
    inputSchema: {
      type: 'object',
      properties: {
        draftKey: { type: 'string' },
        code: { type: 'string' },
        title: { type: 'string' },
        filePath: { type: 'string' },
        blockIndex: { type: 'integer', minimum: 0 },
        baseHash: { type: 'string' },
        theme: { type: 'string', enum: [...THEME_MODES] },
        clear: { type: 'boolean' },
      },
      required: ['draftKey', 'code'],
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  {
    name: 'pele_app_set_pref',
    description: `${APP_INTERNAL_DESC_PREFIX} Persist user UI preferences under PLUGIN_DATA/preferences.json.`,
    inputSchema: {
      type: 'object',
      properties: {
        theme: { type: 'string', enum: [...THEME_MODES] },
        heightMode: { type: 'string', enum: ['auto', 'compact', 'fixed'] },
        fixedHeight: { type: 'number', minimum: 120, maximum: MCP_INLINE_MAX_HEIGHT },
        maxHeight: { type: 'number', minimum: 200, maximum: MCP_INLINE_MAX_HEIGHT },
        pngScale: { type: 'number', enum: [1, 2, 3] },
        inspectorEnabled: { type: 'boolean' },
        sidebarCollapsed: { type: 'boolean' },
      },
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
];

export type HeightMode = PelePreferences['heightMode'];
export type SaveKind = 'markdown-block' | 'mmd-file' | 'card-artifact';
export type StudioItemKind = 'card-artifact' | 'svg-artifact' | 'markdown-block' | 'mmd-file' | 'draft';
export type StudioItemSource = 'conversation' | 'workspace' | 'draft';

export type PeleErrorCode =
  | 'HASH_CONFLICT'
  | 'SYNTAX_ERROR'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'INVALID_INPUT'
  | 'EXPIRED'
  | 'IO_ERROR';

export interface PeleErrorEnvelope {
  schemaVersion: 1;
  ok: false;
  code: PeleErrorCode;
  status: 400 | 403 | 404 | 409 | 410 | 500;
  error: string;
  filePath?: string;
  blockIndex?: number;
  diskHash?: string;
  diskCode?: string;
  diagnostics?: DiagramDiagnostic[];
}

/** Alias matching P2 §2.4 naming. */
export type AppRpcErrorCode = PeleErrorCode;
export type AppRpcError = PeleErrorEnvelope;

/** Wave 3 (`src/core/node-map.ts`) semantic entity contract frozen in ADR-007. */
export type DiagramEntityKind =
  | 'node'
  | 'subgraph'
  | 'participant'
  | 'state'
  | 'class'
  | 'erEntity'
  | 'lane';

export interface DiagramEntityNode {
  id: string;
  label: string;
  kind: DiagramEntityKind;
  role?: string;
  svgSelector: string;
  sourceStartLine: number;
  sourceEndLine: number;
  neighbors: string[];
  snippet: string;
}

export interface DiagramEntityMap {
  schemaVersion?: 1;
  diagramType: string;
  /** Mapped explicitly from `PeleRenderCardStructuredContent.sourceFile` (ADR-007 §2). */
  filePath?: string;
  blockIndex?: number;
  entities: DiagramEntityNode[];
}

export interface PeleRenderCardStructuredContent {
  schemaVersion: 1;
  ok: true;
  oversized: boolean;
  itemId: string;
  title: string;
  slug: string;
  diagramType: string;
  mermaidType: string;
  isNativeSupported: boolean;
  isPeleExclusive: boolean;
  theme: ThemeMode;
  heightMode: HeightMode;
  fixedHeight?: number;
  /** Default 10000, clamped [200, 10000] (dual-track with legacy `card.ts` 4000, ADR-007 §5). */
  maxHeight: number;
  /** Always populated (even when oversized=true) for <10ms `size-changed` reporting. */
  width: number;
  height: number;
  /** Empty string when oversized=true; hydrated via `pele_app_get_item`. */
  svg: string;
  /** Empty string when oversized=true; hydrated via `pele_app_get_item`. */
  code: string;
  sourceHash: string;
  /** Mapped explicitly to `DiagramEntityMap.filePath` (ADR-007 §2). */
  sourceFile?: string;
  blockIndex?: number;
  entityMap?: DiagramEntityMap;
  /** UTF-8 byte length of full persisted payload when oversized=true. */
  payloadBytes?: number;
}

export interface PeleOpenStudioStructuredContent {
  schemaVersion: 1;
  ok: true;
  focusedId?: string;
  itemId?: string;
  filePath?: string;
  blockIndex?: number;
  code?: string;
  title?: string;
  theme?: ThemeMode;
  conversationId?: string;
  blocksFound?: number;
  draftKey?: string;
}

export interface StudioTreeItem {
  id: string;
  source: StudioItemSource;
  kind: StudioItemKind;
  title: string;
  filePath?: string;
  blockIndex?: number;
  code: string;
  sourceHash: string;
  diagramType?: string;
  subtitle?: string;
  canSave: boolean;
  updatedAt?: string;
}

export interface DraftSummary {
  draftKey: string;
  filePath?: string;
  blockIndex?: number;
  title?: string;
  baseHash?: string;
  sourceHash: string;
  theme?: ThemeMode;
  updatedAt: string;
  bytes: number;
  code?: string;
}

// 1) pele_app_get_state
export interface GetStateRequest {
  conversationId?: string;
  workspaceRoots?: string[];
  filePath?: string;
  blockIndex?: number;
  clientEtag?: string;
  includeDrafts?: boolean;
}

export interface GetStateResponse {
  schemaVersion: 1;
  ok: true;
  unchanged: boolean;
  etag: string;
  focusedId?: string;
  items: StudioTreeItem[];
  drafts: DraftSummary[];
  preferences: PelePreferences;
  workspaceRoots: string[];
  serverVersion: string;
}

// 2) pele_app_get_item
export interface GetItemRequest {
  itemId?: string;
  filePath?: string;
  blockIndex?: number;
  kind?: 'blob' | SaveKind | 'draft';
  includeEntityMap?: boolean;
  workspaceRoots?: string[];
  conversationId?: string;
}

export interface GetItemResponse {
  schemaVersion: 1;
  ok: true;
  item: StudioTreeItem & {
    svg?: string;
    width?: number;
    height?: number;
    mermaidType?: string;
    slug?: string;
    isNativeSupported?: boolean;
    isPeleExclusive?: boolean;
    theme?: ThemeMode;
    heightMode?: HeightMode;
    fixedHeight?: number;
    maxHeight?: number;
    entityMap?: DiagramEntityMap;
    eol?: '\r\n' | '\n';
  };
}

// 3) pele_app_save_block
export interface SaveBlockRequest {
  filePath: string;
  blockIndex?: number;
  kind?: SaveKind;
  expectedHash: string;
  newCode: string;
  title?: string;
  theme?: ThemeMode;
  workspaceRoots?: string[];
  conversationId?: string;
  clearDraftKey?: string;
}

export interface SaveBlockResponse {
  schemaVersion: 1;
  ok: true;
  filePath: string;
  blockIndex?: number;
  updatedHash: string;
  codeStartLine?: number;
  fenceEndLine?: number;
  savedAt: string;
  draftCleared: boolean;
}

// 4) pele_app_save_draft
export interface SaveDraftRequest {
  draftKey: string;
  code: string;
  title?: string;
  filePath?: string;
  blockIndex?: number;
  baseHash?: string;
  theme?: ThemeMode;
  clear?: boolean;
}

export interface SaveDraftResponse {
  schemaVersion: 1;
  ok: true;
  draftKey: string;
  sourceHash: string;
  savedAt: string;
  bytes: number;
  cleared: boolean;
}

// 5) pele_app_set_pref
export type SetPrefRequest = Partial<Omit<PelePreferences, 'schemaVersion' | 'updatedAt'>>;

export interface SetPrefResponse {
  schemaVersion: 1;
  ok: true;
  preferences: PelePreferences;
}

/** Envelope stored at `${PLUGIN_DATA}/blobs/<itemId>.json` when payloads exceed 800 KiB. */
export interface PeleBlobRecord {
  schemaVersion: 1;
  itemId: string;
  createdAt: string;
  payloadBytes: number;
  payload: PeleRenderCardStructuredContent;
}
