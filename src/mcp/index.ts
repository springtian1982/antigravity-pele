import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

interface SessionContext {
  hostSupportsUi: boolean;
  protocolVersion: string;
  workspaceRoots: string[];
}

interface ToolCallContext {
  conversationId?: string;
  hostSupportsUi?: boolean;
  workspaceRoots?: string[];
}

interface ResourceReadResult {
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
}

interface WorkerExports {
  TOOLS: unknown[];
  UI_RESOURCES?: unknown[];
  handleResourcesList?: () => Record<string, unknown>;
  handleResourcesRead?: (uri: string, options?: { workerDir?: string }) => ResourceReadResult;
  detectHostSupportsUi?: (params?: Record<string, unknown>) => boolean;
  handleToolCall: (
    name: string,
    args: Record<string, unknown>,
    context?: string | ToolCallContext
  ) => Record<string, unknown>;
  extractConversationId: (params: Record<string, unknown> | undefined) => string | undefined;
  textResult: (data: unknown, isError?: boolean) => Record<string, unknown>;
}

const SERVER_INFO = {
  name: 'pele-diagrams',
  version: '0.5.0',
} as const;

const localRequire = createRequire(
  typeof __filename === 'string'
    ? __filename
    : path.join(process.cwd(), 'dist', 'mcp.cjs')
);

let cachedWorker: WorkerExports | null = null;
let cachedWorkerPath = '';
let cachedMtimeMs = -1;
let watchedPath: string | null = null;

const sessionContext: SessionContext = {
  hostSupportsUi: false,
  protocolVersion: '2024-11-05',
  workspaceRoots: [],
};

function detectHostSupportsUi(params: Record<string, unknown>): boolean {
  const caps = params.capabilities;
  if (!caps || typeof caps !== 'object') return false;
  const exts = (caps as Record<string, unknown>).extensions;
  if (!exts || typeof exts !== 'object') return false;
  return Object.prototype.hasOwnProperty.call(exts, 'io.modelcontextprotocol/ui');
}

function toLocalPath(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    if (trimmed.startsWith('file://')) {
      return fileURLToPath(trimmed);
    }
    return path.resolve(trimmed);
  } catch {
    return null;
  }
}

function extractWorkspaceRoots(params: Record<string, unknown>): string[] {
  const roots: string[] = [];
  const seen = new Set<string>();
  const add = (value: unknown) => {
    if (typeof value !== 'string') return;
    const local = toLocalPath(value);
    if (!local || seen.has(local)) return;
    seen.add(local);
    roots.push(local);
  };

  add(params.rootUri);
  add(params.rootPath);

  if (Array.isArray(params.workspaceFolders)) {
    for (const folder of params.workspaceFolders) {
      if (folder && typeof folder === 'object') {
        const entry = folder as Record<string, unknown>;
        add(entry.uri);
        add(entry.path);
      } else {
        add(folder);
      }
    }
  }
  return roots;
}

function resolveWorkerPath(): string {
  const localDir =
    typeof __dirname === 'string' ? __dirname : path.join(process.cwd(), 'dist');
  const primary = path.join(localDir, 'mcp-worker.cjs');
  if (fs.existsSync(primary)) {
    return primary;
  }
  const pluginsRoot = path.join(os.homedir(), '.gemini', 'config', 'plugins');
  const canonical = path.join(pluginsRoot, 'pele-diagrams', 'dist', 'mcp-worker.cjs');
  if (fs.existsSync(canonical)) {
    return canonical;
  }
  return path.join(pluginsRoot, 'antigravity-pele', 'dist', 'mcp-worker.cjs');
}

function loadWorker(): WorkerExports {
  const workerPath = resolveWorkerPath();
  const stat = fs.statSync(workerPath);
  if (!cachedWorker || workerPath !== cachedWorkerPath || stat.mtimeMs !== cachedMtimeMs) {
    const resolved = localRequire.resolve(workerPath);
    if (localRequire.cache && localRequire.cache[resolved]) {
      delete localRequire.cache[resolved];
    }
    const mod = localRequire(resolved) as WorkerExports;
    cachedWorker = mod;
    cachedWorkerPath = workerPath;
    cachedMtimeMs = stat.mtimeMs;
  }
  return cachedWorker;
}

function sendResponse(obj: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

function startWatchingWorker(): void {
  const workerPath = resolveWorkerPath();
  if (watchedPath === workerPath) return;
  if (watchedPath) {
    fs.unwatchFile(watchedPath);
  }
  watchedPath = workerPath;
  fs.watchFile(workerPath, { interval: 1500, persistent: false }, (curr, prev) => {
    if (curr.mtimeMs > 0 && curr.mtimeMs !== prev.mtimeMs) {
      cachedMtimeMs = -1;
      sendResponse({
        jsonrpc: '2.0',
        method: 'notifications/tools/list_changed',
      });
      sendResponse({
        jsonrpc: '2.0',
        method: 'notifications/resources/list_changed',
      });
    }
  });
}

function handleRpcLine(line: string): void {
  let req: JsonRpcRequest;
  try {
    req = JSON.parse(line) as JsonRpcRequest;
  } catch {
    return;
  }
  if (!req || typeof req !== 'object') return;

  const id = req.id ?? null;
  const method = typeof req.method === 'string' ? req.method : '';
  const params =
    typeof req.params === 'object' && req.params !== null ? req.params : {};

  if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
    return;
  }

  if (method === 'initialize') {
    const requestedVersion =
      typeof params.protocolVersion === 'string' ? params.protocolVersion : '2024-11-05';
    sessionContext.protocolVersion = requestedVersion;
    sessionContext.hostSupportsUi = detectHostSupportsUi(params);
    sessionContext.workspaceRoots = extractWorkspaceRoots(params);

    sendResponse({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: requestedVersion,
        capabilities: {
          tools: { listChanged: true },
          resources: { listChanged: true },
        },
        serverInfo: SERVER_INFO,
      },
    });
    startWatchingWorker();
    return;
  }

  if (method === 'ping') {
    sendResponse({ jsonrpc: '2.0', id, result: {} });
    return;
  }

  if (method === 'tools/list') {
    try {
      const worker = loadWorker();
      sendResponse({
        jsonrpc: '2.0',
        id,
        result: { tools: worker.TOOLS },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      sendResponse({
        jsonrpc: '2.0',
        id,
        error: { code: -32603, message: `Failed to load Pele worker: ${message}` },
      });
    }
    return;
  }

  if (method === 'resources/list') {
    try {
      const worker = loadWorker();
      const result = worker.handleResourcesList
        ? worker.handleResourcesList()
        : { resources: worker.UI_RESOURCES ?? [] };
      sendResponse({
        jsonrpc: '2.0',
        id,
        result,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      sendResponse({
        jsonrpc: '2.0',
        id,
        error: { code: -32603, message: `Failed to list Pele UI resources: ${message}` },
      });
    }
    return;
  }

  if (method === 'resources/read') {
    const uri = typeof params.uri === 'string' ? params.uri : '';
    let worker: WorkerExports;
    try {
      worker = loadWorker();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      sendResponse({
        jsonrpc: '2.0',
        id,
        error: { code: -32603, message: `Failed to load Pele worker: ${message}` },
      });
      return;
    }

    if (!worker.handleResourcesRead) {
      sendResponse({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: 'Worker does not implement resources/read' },
      });
      return;
    }

    try {
      const workerDir = path.dirname(cachedWorkerPath || resolveWorkerPath());
      const outcome = worker.handleResourcesRead(uri, { workerDir });
      if (outcome.error) {
        sendResponse({
          jsonrpc: '2.0',
          id,
          error: outcome.error,
        });
      } else {
        sendResponse({
          jsonrpc: '2.0',
          id,
          result: outcome.result ?? { contents: [] },
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      sendResponse({
        jsonrpc: '2.0',
        id,
        error: { code: -32603, message: `Failed to read UI resource: ${message}` },
      });
    }
    return;
  }

  if (method === 'tools/call') {
    const toolName = typeof params.name === 'string' ? params.name : '';
    const args =
      typeof params.arguments === 'object' && params.arguments !== null
        ? (params.arguments as Record<string, unknown>)
        : {};
    let worker: WorkerExports;
    try {
      worker = loadWorker();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      sendResponse({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify({ ok: false, error: message }) }],
          isError: true,
        },
      });
      return;
    }

    const convId = worker.extractConversationId(params);
    try {
      const result = worker.handleToolCall(toolName, args, {
        conversationId: convId,
        hostSupportsUi: sessionContext.hostSupportsUi,
        workspaceRoots: sessionContext.workspaceRoots,
      });
      sendResponse({ jsonrpc: '2.0', id, result });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      sendResponse({
        jsonrpc: '2.0',
        id,
        result: worker.textResult({ ok: false, error: message }, true),
      });
    }
    return;
  }

  if (id !== null) {
    sendResponse({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    });
  }
}

const rl = readline.createInterface({
  input: process.stdin,
  terminal: false,
});

rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  handleRpcLine(trimmed);
});

rl.on('close', () => {
  if (watchedPath) {
    fs.unwatchFile(watchedPath);
    watchedPath = null;
  }
});
