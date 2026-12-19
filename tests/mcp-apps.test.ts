import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import test from 'node:test';
import { buildCardHtml } from '../src/core/card.js';
import { extractMermaidBlocks, hashCode } from '../src/core/markdown.js';
import { renderDiagram } from '../src/core/renderer.js';
import { getBlobsDir, getDraftsDir, getPreferencesPath } from '../src/core/platform.js';
import { DEFAULT_BLOB_LIMITS } from '../src/core/studio-store.js';
import {
  APP_INTERNAL_DESC_PREFIX,
  MAX_INLINE_RESULT_BYTES,
  MAX_TOOL_NAME_LENGTH,
  MCP_APP_MIME_TYPE,
  MCP_TOOL_PREFIX,
  UI_CARD_URI,
  UI_FILE_VIEWER_URI,
  UI_STUDIO_URI,
} from '../src/mcp/schemas.js';
import {
  detectHostSupportsUi,
  handleResourcesList,
  handleResourcesRead,
  handleToolCall,
  TOOLS,
} from '../src/mcp/worker.js';
import { MAX_PREVIEW_BODY_BYTES, startStandalonePreviewServer } from '../src/preview/server.js';

function withTempEnv<T>(
  fn: (ctx: { appDataDir: string; pluginDataDir: string; workspaceDir: string; outsideDir: string; convId: string }) => T | Promise<T>
): Promise<T> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pele-mcp-apps-'));
  const appDataDir = path.join(root, 'appdata');
  const pluginDataDir = path.join(root, 'plugin-data');
  const workspaceDir = path.join(root, 'workspace');
  const outsideDir = path.join(root, 'outside');
  const convId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  fs.mkdirSync(path.join(appDataDir, 'brain', convId), { recursive: true });
  fs.mkdirSync(pluginDataDir, { recursive: true });
  fs.mkdirSync(workspaceDir, { recursive: true });
  fs.mkdirSync(outsideDir, { recursive: true });

  const prevAppData = process.env.ANTIGRAVITY_APP_DATA_DIR;
  const prevPluginData = process.env.PLUGIN_DATA;
  const prevDevDir = process.env.PELE_UI_DEV_DIR;
  process.env.ANTIGRAVITY_APP_DATA_DIR = appDataDir;
  process.env.PLUGIN_DATA = pluginDataDir;
  delete process.env.PELE_UI_DEV_DIR;

  const restore = () => {
    if (prevAppData === undefined) delete process.env.ANTIGRAVITY_APP_DATA_DIR;
    else process.env.ANTIGRAVITY_APP_DATA_DIR = prevAppData;
    if (prevPluginData === undefined) delete process.env.PLUGIN_DATA;
    else process.env.PLUGIN_DATA = prevPluginData;
    if (prevDevDir === undefined) delete process.env.PELE_UI_DEV_DIR;
    else process.env.PELE_UI_DEV_DIR = prevDevDir;
    fs.rmSync(root, { recursive: true, force: true });
  };

  return Promise.resolve()
    .then(() => fn({ appDataDir, pluginDataDir, workspaceDir, outsideDir, convId }))
    .finally(restore);
}

function getStructured<T>(result: Record<string, unknown>): T {
  return result.structuredContent as T;
}

function createLargeFlowchart(): string {
  const lines = ['flowchart TD'];
  for (let i = 0; i < 400; i++) {
    lines.push(`N${i}["Item ${i} <br/> details alpha beta gamma delta"]`);
  }
  for (let i = 0; i < 400; i++) {
    for (let j = 1; j <= 5; j++) {
      lines.push(`N${i}-->N${(i + j) % 400}`);
    }
  }
  return lines.join('\n');
}

function createRpcClient(mcpEntry: string, env: NodeJS.ProcessEnv) {
  const child = spawn(process.execPath, [mcpEntry], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env,
  });
  let stderr = '';
  child.stderr.on('data', (chunk: Buffer) => {
    stderr += chunk.toString('utf8');
  });
  const pending = new Map<number, (msg: Record<string, unknown>) => void>();
  const rl = readline.createInterface({ input: child.stdout });
  rl.on('line', (line) => {
    const parsed = JSON.parse(line) as Record<string, unknown>;
    const id = parsed.id as number | undefined;
    if (id !== undefined && pending.has(id)) {
      const resolve = pending.get(id)!;
      pending.delete(id);
      resolve(parsed);
    }
  });
  const rpc = (id: number, method: string, params: Record<string, unknown> = {}) =>
    new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`RPC timeout for ${method} (stderr: ${stderr})`));
      }, 10_000);
      pending.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  const notify = (method: string, params: Record<string, unknown> = {}) => {
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
  };
  const close = () => {
    rl.close();
    child.kill();
  };
  return { rpc, notify, close, getStderr: () => stderr };
}

test('Canonical tools, P-003 guards, and UI resource contracts', () => {
  assert.equal(TOOLS.length, 10);
  const names = TOOLS.map((t) => t.name);
  assert.ok(!names.includes('pele_open_in_studio'), 'alias must not be listed in tools/list');

  for (const tool of TOOLS) {
    assert.ok(
      tool.name.length <= MAX_TOOL_NAME_LENGTH,
      `${tool.name} exceeds ${MAX_TOOL_NAME_LENGTH} chars`
    );
    assert.ok(
      `${MCP_TOOL_PREFIX}${tool.name}`.length <= 64,
      `${MCP_TOOL_PREFIX}${tool.name} exceeds 64 chars`
    );
  }

  const card = TOOLS.find((t) => t.name === 'pele_render_card')!;
  assert.equal(card._meta?.ui?.resourceUri, UI_CARD_URI);
  assert.equal(card._meta?.['com.google.antigravity/ui']?.entrypoints, undefined);

  const studio = TOOLS.find((t) => t.name === 'pele_open_studio')!;
  const studioEntrypoints = studio._meta?.['com.google.antigravity/ui']?.entrypoints ?? [];
  assert.ok(studioEntrypoints.some((e) => e.type === 'aux_pane' && e.hideFloatingComposer === true));
  assert.ok(studioEntrypoints.some((e) => e.type === 'global'));

  const viewer = TOOLS.find((t) => t.name === 'pele_file_viewer')!;
  const viewerEntrypoints = viewer._meta?.['com.google.antigravity/ui']?.entrypoints ?? [];
  assert.ok(
    viewerEntrypoints.some(
      (e) => e.type === 'file' && e.extensions?.includes('.mmd') && e.extensions?.includes('.mermaid')
    )
  );

  const internalTools = TOOLS.filter((t) => t.name.startsWith('pele_app_'));
  assert.equal(internalTools.length, 5);
  for (const tool of internalTools) {
    assert.ok(
      tool.description.startsWith(APP_INTERNAL_DESC_PREFIX),
      `${tool.name} missing P-003 prefix`
    );
    assert.deepEqual(tool._meta?.ui?.visibility, ['app']);
  }

  const { resources } = handleResourcesList();
  assert.equal(resources.length, 3);
  for (const res of resources) {
    assert.equal(res.mimeType, MCP_APP_MIME_TYPE);
    assert.equal((res._meta.ui as Record<string, unknown> | undefined)?.csp, undefined);
  }
  const cardRes = resources.find((r) => r.uri === UI_CARD_URI)!;
  assert.equal(cardRes._meta['com.google.antigravity/ui']?.scrollable, false);
  assert.ok(resources.some((r) => r.uri === UI_STUDIO_URI));
  assert.ok(resources.some((r) => r.uri === UI_FILE_VIEWER_URI));
});

test('initialize negotiation and stdio resources/tools dispatch (UI vs CLI host)', async () => {
  await withTempEnv(async ({ appDataDir, pluginDataDir, convId }) => {
    const devDir = path.join(pluginDataDir, 'ui-dev');
    fs.mkdirSync(devDir, { recursive: true });
    fs.writeFileSync(path.join(devDir, 'card.html'), '<!doctype html><title>Card v1</title>', 'utf8');

    const defaultEntry = path.resolve(process.cwd(), 'dist', 'mcp.cjs');
    const mcpEntry = process.env.PELE_MCP_ENTRY || defaultEntry;

    // 1. UI-capable host
    const uiClient = createRpcClient(mcpEntry, {
      ...process.env,
      ANTIGRAVITY_APP_DATA_DIR: appDataDir,
      PLUGIN_DATA: pluginDataDir,
      PELE_UI_DEV_DIR: devDir,
    });
    try {
      const init = await uiClient.rpc(1, 'initialize', {
        protocolVersion: '2024-11-05',
        capabilities: { extensions: { 'io.modelcontextprotocol/ui': {} } },
      });
      const initResult = init.result as {
        capabilities: { tools: { listChanged: boolean }; resources: { listChanged: boolean } };
        serverInfo: { name: string; version: string };
      };
      assert.equal(initResult.serverInfo.name, 'pele-diagrams');
      assert.equal(initResult.serverInfo.version, '1.0.0');
      assert.equal(initResult.capabilities.tools.listChanged, true);
      assert.equal(initResult.capabilities.resources.listChanged, true);

      uiClient.notify('notifications/initialized');
      const ping = await uiClient.rpc(2, 'ping');
      assert.deepEqual(ping.result, {});

      const unknown = await uiClient.rpc(3, 'nonexistent/method');
      assert.equal((unknown.error as { code: number }).code, -32601);

      const resList = await uiClient.rpc(4, 'resources/list');
      assert.equal(((resList.result as { resources: unknown[] }).resources).length, 3);

      const read1 = await uiClient.rpc(5, 'resources/read', { uri: UI_CARD_URI });
      const text1 = ((read1.result as { contents: Array<{ text: string; mimeType: string }> }).contents[0]);
      assert.equal(text1.mimeType, MCP_APP_MIME_TYPE);
      assert.equal(text1.text, '<!doctype html><title>Card v1</title>');

      // Uncached hot reload check
      fs.writeFileSync(path.join(devDir, 'card.html'), '<!doctype html><title>Card v2</title>', 'utf8');
      const read2 = await uiClient.rpc(6, 'resources/read', { uri: UI_CARD_URI });
      assert.equal(
        ((read2.result as { contents: Array<{ text: string }> }).contents[0]).text,
        '<!doctype html><title>Card v2</title>'
      );

      const cardRes = await uiClient.rpc(7, 'tools/call', {
        name: 'pele_render_card',
        arguments: { title: 'UI Flow', code: 'flowchart LR\n  A[Start] --> B[End]' },
        _meta: { 'antigravity.google/conversation_id': convId },
      });
      const cardStructured = getStructured<{
        ok: boolean;
        oversized: boolean;
        theme: string;
        maxHeight: number;
        slug: string;
        width: number;
        height: number;
        svg: string;
        entityMap?: {
          diagramType: string;
          filePath?: string;
          entities: Array<{ id: string }>;
        };
      }>(cardRes.result as Record<string, unknown>);
      assert.equal(cardStructured.ok, true);
      assert.equal(cardStructured.oversized, false);
      assert.equal(cardStructured.theme, 'host');
      assert.equal(cardStructured.maxHeight, 10_000);
      assert.equal(cardStructured.slug, 'ui-flow');
      assert.ok(cardStructured.width > 0 && cardStructured.height > 0);
      assert.ok(cardStructured.svg.includes('<svg'));
      assert.ok(cardStructured.entityMap);
      assert.equal(cardStructured.entityMap.diagramType, 'flowchart');
      assert.equal(cardStructured.entityMap.filePath, undefined);
      assert.ok(cardStructured.entityMap.entities.length >= 2);

      // Ensure brain/<convId> is NOT cluttered with pele-*.html files
      const brainEntries = fs.readdirSync(path.join(appDataDir, 'brain', convId));
      assert.ok(
        !brainEntries.some((f) => f.startsWith('pele-') && f.endsWith('.html')),
        `Unexpected HTML clutter in brain dir: ${brainEntries.join(', ')}`
      );
    } finally {
      uiClient.close();
    }

    // 2. Non-UI CLI host
    const cliClient = createRpcClient(mcpEntry, {
      ...process.env,
      ANTIGRAVITY_APP_DATA_DIR: appDataDir,
      PLUGIN_DATA: pluginDataDir,
    });
    try {
      await cliClient.rpc(1, 'initialize', { protocolVersion: '2024-11-05', capabilities: {} });
      const cardRes = await cliClient.rpc(2, 'tools/call', {
        name: 'pele_render_card',
        arguments: { title: 'CLI Flow', code: 'flowchart LR\n  A --> B' },
      });
      const result = cardRes.result as {
        content: Array<{ type: string; text: string }>;
        structuredContent: { theme: string };
      };
      const text = result.content[0].text;
      assert.ok(text.includes('CLI Flow'));
      assert.ok(text.includes('╭'), `Expected Unicode box top-left in CLI output:\n${text}`);
      assert.ok(text.includes('│'), `Expected Unicode box vertical bar in CLI output:\n${text}`);
      assert.ok(text.includes('▶'), `Expected Unicode arrow in CLI output:\n${text}`);
      assert.ok(!text.includes('<agent-embed'));
      assert.ok(!text.includes('sidecar://'));
      assert.ok(!text.includes('<html'));
      assert.equal(result.structuredContent.theme, 'flexoki');
    } finally {
      cliClient.close();
    }
  });
});

test('detectHostSupportsUi and resources/read containment guards', async () => {
  assert.equal(detectHostSupportsUi(undefined), false);
  assert.equal(detectHostSupportsUi({ capabilities: {} }), false);
  assert.equal(
    detectHostSupportsUi({ capabilities: { extensions: { 'io.modelcontextprotocol/ui': {} } } }),
    true
  );

  await withTempEnv(async ({ pluginDataDir, outsideDir }) => {
    const devDir = path.join(pluginDataDir, 'dev-ui');
    const builtDir = path.join(pluginDataDir, 'built-worker');
    const builtUiDir = path.join(builtDir, 'ui');
    fs.mkdirSync(devDir, { recursive: true });
    fs.mkdirSync(builtUiDir, { recursive: true });

    const secretPath = path.join(outsideDir, 'secret.html');
    fs.writeFileSync(secretPath, '<p>SECRET</p>', 'utf8');
    fs.symlinkSync(secretPath, path.join(devDir, 'card.html'));
    fs.writeFileSync(path.join(builtUiDir, 'studio.html'), '<!doctype html><title>Studio</title>', 'utf8');

    process.env.PELE_UI_DEV_DIR = devDir;

    // Unknown & traversal URIs -> -32002
    assert.equal(handleResourcesRead('ui://pele/unknown.html', { workerDir: builtDir }).error?.code, -32002);
    assert.equal(handleResourcesRead('ui://pele/card.html?foo=1', { workerDir: builtDir }).error?.code, -32002);
    assert.equal(handleResourcesRead('ui://pele/../secret.html', { workerDir: builtDir }).error?.code, -32002);

    // Symlink escape in PELE_UI_DEV_DIR -> rejected with -32603 (must NOT read secret)
    const escaped = handleResourcesRead(UI_CARD_URI, { workerDir: builtDir });
    assert.equal(escaped.error?.code, -32603);
    assert.equal(escaped.result, undefined);

    // Missing file in PELE_UI_DEV_DIR -> falls back cleanly to built-in workerDir/ui/studio.html
    const fallback = handleResourcesRead(UI_STUDIO_URI, { workerDir: builtDir });
    assert.equal(fallback.result?.contents[0].text, '<!doctype html><title>Studio</title>');

    // Missing file in both PELE_UI_DEV_DIR and built-in dist/ui/ -> clear error
    const unbuilt = handleResourcesRead(UI_FILE_VIEWER_URI, { workerDir: builtDir });
    assert.equal(unbuilt.error?.code, -32603);
    assert.ok(unbuilt.error?.message.includes('not built yet'));
  });
});

test('pele_render_card >800 KiB blob chunking, hydration, traversal reject, and TTL expiry', async () => {
  await withTempEnv(async ({ convId }) => {
    const hugeCode = createLargeFlowchart();
    const res = handleToolCall(
      'pele_render_card',
      { title: 'Huge Arch', code: hugeCode },
      { conversationId: convId, hostSupportsUi: true }
    );
    const serializedBytes = Buffer.byteLength(JSON.stringify(res), 'utf8');
    assert.ok(
      serializedBytes <= MAX_INLINE_RESULT_BYTES,
      `CallToolResult exceeded 800 KiB cap: ${serializedBytes}`
    );

    const payload = getStructured<{
      ok: boolean;
      oversized: boolean;
      itemId: string;
      svg: string;
      code: string;
      width: number;
      height: number;
      payloadBytes: number;
      entityMap?: unknown;
    }>(res);
    assert.equal(payload.ok, true);
    assert.equal(payload.oversized, true);
    assert.equal(payload.svg, '');
    assert.equal(payload.code, '');
    assert.equal(payload.entityMap, undefined);
    assert.ok(payload.width > 0 && payload.height > 0);
    assert.ok(payload.payloadBytes > MAX_INLINE_RESULT_BYTES);

    // Hydrate full payload via pele_app_get_item
    const hydratedRes = handleToolCall(
      'pele_app_get_item',
      { itemId: payload.itemId },
      { conversationId: convId, hostSupportsUi: true }
    );
    assert.equal(hydratedRes.isError, undefined);
    const hydrated = getStructured<{
      ok: boolean;
      item: {
        svg: string;
        code: string;
        entityMap?: { diagramType: string; entities: Array<{ id: string }> };
      };
    }>(hydratedRes);
    assert.equal(hydrated.ok, true);
    assert.ok(hydrated.item.svg.includes('<svg'));
    assert.equal(hydrated.item.code, hugeCode);
    assert.ok(hydrated.item.entityMap);
    assert.equal(hydrated.item.entityMap.diagramType, 'flowchart');
    assert.ok(hydrated.item.entityMap.entities.length >= 400);

    // Reject path traversal itemId
    const badIdRes = handleToolCall('pele_app_get_item', { itemId: '../etc/passwd' });
    assert.equal(badIdRes.isError, true);
    assert.equal(getStructured<{ code: string; status: number }>(badIdRes).code, 'INVALID_INPUT');

    // TTL expiry -> 410 EXPIRED
    const blobFile = path.join(getBlobsDir(), `${payload.itemId}.json`);
    const record = JSON.parse(fs.readFileSync(blobFile, 'utf8')) as { createdAt: string };
    const staleDate = new Date(Date.now() - DEFAULT_BLOB_LIMITS.maxAgeMs - 60_000);
    record.createdAt = staleDate.toISOString();
    fs.writeFileSync(blobFile, JSON.stringify(record), 'utf8');
    fs.utimesSync(blobFile, staleDate, staleDate);

    const expiredRes = handleToolCall('pele_app_get_item', { itemId: payload.itemId });
    assert.equal(expiredRes.isError, true);
    const expiredErr = getStructured<{ code: string; status: number }>(expiredRes);
    assert.equal(expiredErr.code, 'EXPIRED');
    assert.equal(expiredErr.status, 410);
  });
});

test('pele_open_studio, legacy alias pele_open_in_studio, and pele_file_viewer', async () => {
  await withTempEnv(async ({ workspaceDir, convId }) => {
    const mdPath = path.join(workspaceDir, 'multi.md');
    fs.writeFileSync(
      mdPath,
      '# One\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\n# Two\n\n```mermaid\nsequenceDiagram\n  Alice->>Bob: Hi\n```\n',
      'utf8'
    );

    const emptyRes = handleToolCall('pele_open_studio', {}, { conversationId: convId, hostSupportsUi: true });
    assert.equal(emptyRes.isError, undefined);
    assert.equal(getStructured<{ ok: boolean }>(emptyRes).ok, true);

    const aliasRes = handleToolCall(
      'pele_open_in_studio',
      { filePath: mdPath, blockIndex: 1 },
      { conversationId: convId, hostSupportsUi: true }
    );
    const aliasData = getStructured<{
      ok: boolean;
      focusedId: string;
      blockIndex: number;
      blocksFound: number;
      code: string;
    }>(aliasRes);
    assert.equal(aliasData.ok, true);
    assert.equal(aliasData.blockIndex, 1);
    assert.equal(aliasData.blocksFound, 2);
    assert.ok(aliasData.code.includes('Alice->>Bob: Hi'));
    assert.ok(!((aliasRes.content as Array<{ text: string }>)[0].text).includes('sidecar://'));

    const viewerRes = handleToolCall('pele_file_viewer', {
      file: { name: 'arch.mmd', resourceUri: 'antigravity-file://uuid-1/arch.mmd' },
    });
    const viewerData = getStructured<{ ok: boolean; name: string; resourceUri: string }>(viewerRes);
    assert.equal(viewerData.ok, true);
    assert.equal(viewerData.name, 'arch.mmd');
    assert.equal(viewerData.resourceUri, 'antigravity-file://uuid-1/arch.mmd');
  });
});

test('pele_app_save_block 4-gate safety, drafts, prefs, and ETag state snapshots', async () => {
  await withTempEnv(async ({ workspaceDir, outsideDir, convId }) => {
    const mdPath = path.join(workspaceDir, 'crlf.md');
    const origCode = 'flowchart LR\n  A --> B';
    const origHash = hashCode(origCode);
    fs.writeFileSync(
      mdPath,
      '# Title\r\n\r\n  ```mermaid\r\n  flowchart LR\r\n    A --> B\r\n  ```\r\n',
      'utf8'
    );

    const mmdPath = path.join(workspaceDir, 'flow.mmd');
    fs.writeFileSync(mmdPath, 'flowchart LR\r\n  X --> Y\r\n', 'utf8');
    const mmdHash = hashCode('flowchart LR\n  X --> Y\n');

    const cardPath = path.join(workspaceDir, 'card.html');
    const cardCode = 'flowchart LR\n  C1 --> C2';
    fs.writeFileSync(
      cardPath,
      buildCardHtml({
        rendered: renderDiagram(cardCode),
        code: cardCode,
        title: 'Card Save Test',
        sourceHash: hashCode(cardCode),
      }),
      'utf8'
    );

    const outsideSecret = path.join(outsideDir, 'target.mmd');
    fs.writeFileSync(outsideSecret, 'flowchart LR\n  S --> T\n', 'utf8');
    const escapeLink = path.join(workspaceDir, 'escape.mmd');
    fs.symlinkSync(outsideSecret, escapeLink);

    const ctx = { conversationId: convId, hostSupportsUi: true, workspaceRoots: [workspaceDir] };

    // 1. Symlink escape -> 403 FORBIDDEN
    const escapeRes = handleToolCall(
      'pele_app_save_block',
      { filePath: escapeLink, expectedHash: hashCode('flowchart LR\n  S --> T\n'), newCode: 'flowchart LR\n  P --> Q' },
      ctx
    );
    assert.equal(escapeRes.isError, true);
    assert.equal(getStructured<{ code: string; status: number }>(escapeRes).status, 403);

    // 1b. SEC-01: caller-supplied args.workspaceRoots cannot widen sessionContext.workspaceRoots
    const widenSaveRes = handleToolCall(
      'pele_app_save_block',
      {
        filePath: outsideSecret,
        workspaceRoots: [outsideDir],
        expectedHash: hashCode('flowchart LR\n  S --> T\n'),
        newCode: 'flowchart LR\n  P --> Q',
      },
      ctx
    );
    assert.equal(widenSaveRes.isError, true);
    assert.deepEqual(
      {
        code: getStructured<{ code: string; status: number }>(widenSaveRes).code,
        status: getStructured<{ code: string; status: number }>(widenSaveRes).status,
      },
      { code: 'FORBIDDEN', status: 403 }
    );

    // 1c. SEC-02: pele_open_studio rejects filePath outside sessionContext.workspaceRoots
    const openOutsideRes = handleToolCall(
      'pele_open_studio',
      { filePath: outsideSecret },
      ctx
    );
    assert.equal(openOutsideRes.isError, true);
    assert.deepEqual(
      {
        code: getStructured<{ code: string; status: number }>(openOutsideRes).code,
        status: getStructured<{ code: string; status: number }>(openOutsideRes).status,
      },
      { code: 'FORBIDDEN', status: 403 }
    );

    // 2. Empty expectedHash rejected for markdown-block, mmd-file, and card-artifact -> 400
    for (const target of [mdPath, mmdPath, cardPath]) {
      const emptyHashRes = handleToolCall(
        'pele_app_save_block',
        { filePath: target, expectedHash: '', newCode: 'flowchart LR\n  A --> Z' },
        ctx
      );
      assert.equal(emptyHashRes.isError, true);
      const err = getStructured<{ code: string; status: number }>(emptyHashRes);
      assert.equal(err.code, 'INVALID_INPUT');
      assert.equal(err.status, 400);
    }

    // 3. Invalid syntax -> 400 SYNTAX_ERROR with diagnostics
    const syntaxRes = handleToolCall(
      'pele_app_save_block',
      { filePath: mmdPath, expectedHash: mmdHash, newCode: 'flowchart LR\n  A -->' },
      ctx
    );
    assert.equal(syntaxRes.isError, true);
    const syntaxErr = getStructured<{ code: string; status: number; diagnostics: unknown[] }>(syntaxRes);
    assert.equal(syntaxErr.code, 'SYNTAX_ERROR');
    assert.equal(syntaxErr.status, 400);
    assert.ok(Array.isArray(syntaxErr.diagnostics) && syntaxErr.diagnostics.length > 0);

    // 4. Draft save + clearDraftKey atomic cleanup on save
    const draftRes = handleToolCall(
      'pele_app_save_draft',
      { draftKey: 'raw-key-for-crlf', code: 'flowchart LR\n  A --> Saved', title: 'CRLF Draft', filePath: mdPath, blockIndex: 0 },
      ctx
    );
    const draftData = getStructured<{ ok: boolean; draftKey: string; cleared: boolean }>(draftRes);
    assert.equal(draftData.ok, true);
    assert.match(draftData.draftKey, /^[0-9a-f]{16}$/);
    assert.ok(fs.existsSync(path.join(getDraftsDir(), `${draftData.draftKey}.mmd`)));

    // 5. Valid CRLF + indented markdown-block save + clearDraftKey
    const saveRes = handleToolCall(
      'pele_app_save_block',
      {
        filePath: mdPath,
        blockIndex: 0,
        expectedHash: origHash,
        newCode: 'flowchart LR\n  A --> Saved',
        clearDraftKey: draftData.draftKey,
      },
      ctx
    );
    assert.equal(saveRes.isError, undefined);
    const saveData = getStructured<{ ok: boolean; updatedHash: string; draftCleared: boolean }>(saveRes);
    assert.equal(saveData.ok, true);
    assert.equal(saveData.draftCleared, true);
    assert.equal(fs.existsSync(path.join(getDraftsDir(), `${draftData.draftKey}.mmd`)), false);
    const updatedMd = fs.readFileSync(mdPath, 'utf8');
    assert.ok(updatedMd.includes('\r\n'));
    assert.ok(updatedMd.includes('  flowchart LR\r\n    A --> Saved\r\n'));
    assert.equal(extractMermaidBlocks(updatedMd).blocks[0].blockHash, saveData.updatedHash);

    // 6. Stale hash -> 409 HASH_CONFLICT with diskHash and diskCode
    const conflictRes = handleToolCall(
      'pele_app_save_block',
      { filePath: mdPath, blockIndex: 0, expectedHash: origHash, newCode: 'flowchart LR\n  A --> Stale' },
      ctx
    );
    assert.equal(conflictRes.isError, true);
    const conflict = getStructured<{ code: string; status: number; diskHash: string; diskCode: string }>(conflictRes);
    assert.equal(conflict.code, 'HASH_CONFLICT');
    assert.equal(conflict.status, 409);
    assert.equal(conflict.diskHash, saveData.updatedHash);
    assert.equal(conflict.diskCode, 'flowchart LR\n  A --> Saved');

    // 7. mmd-file stale hash -> 409 with diskHash + diskCode
    const mmdConflict = handleToolCall(
      'pele_app_save_block',
      { filePath: mmdPath, kind: 'mmd-file', expectedHash: '0000000000000000', newCode: 'flowchart LR\n  M --> N' },
      ctx
    );
    const mmdErr = getStructured<{ code: string; status: number; diskHash: string; diskCode: string }>(mmdConflict);
    assert.equal(mmdErr.code, 'HASH_CONFLICT');
    assert.equal(mmdErr.diskHash, mmdHash);
    assert.ok(mmdErr.diskCode.includes('X --> Y'));

    // 8. Preferences validation & persistence (UI host keeps 'host' default before explicit override)
    const badPref = handleToolCall('pele_app_set_pref', { pngScale: 9 }, ctx);
    assert.equal(badPref.isError, true);
    assert.equal(getStructured<{ code: string }>(badPref).code, 'INVALID_INPUT');

    const badTheme = handleToolCall('pele_app_set_pref', { theme: 'neon-pink' }, ctx);
    assert.equal(badTheme.isError, true);

    const prefRes = handleToolCall('pele_app_set_pref', { pngScale: 3, sidebarCollapsed: true }, ctx);
    const prefData = getStructured<{ ok: boolean; preferences: { theme: string; pngScale: number; sidebarCollapsed: boolean } }>(prefRes);
    assert.equal(prefData.ok, true);
    assert.equal(prefData.preferences.theme, 'host');
    assert.equal(prefData.preferences.pngScale, 3);
    assert.equal(prefData.preferences.sidebarCollapsed, true);
    assert.ok(fs.existsSync(getPreferencesPath()));

    // 9. ETag short-circuit on pele_app_get_state
    const state1 = getStructured<{ unchanged: boolean; etag: string; items: unknown[] }>(
      handleToolCall('pele_app_get_state', { workspaceRoots: [workspaceDir] }, ctx)
    );
    assert.equal(state1.unchanged, false);
    assert.ok(state1.items.length >= 2);
    const state2 = getStructured<{ unchanged: boolean; etag: string; items: unknown[] }>(
      handleToolCall('pele_app_get_state', { workspaceRoots: [workspaceDir], clientEtag: state1.etag }, ctx)
    );
    assert.equal(state2.unchanged, true);
    assert.equal(state2.items.length, 0);
  });
});

test('pele_render_artifact_svg and pele_check_markdown omit sidecar:// links', async () => {
  await withTempEnv(async ({ workspaceDir, convId }) => {
    const svgRes = handleToolCall(
      'pele_render_artifact_svg',
      { title: 'Clean SVG', code: 'flowchart LR\n  A --> B', theme: 'github-light' },
      { conversationId: convId }
    );
    const svgPayload = JSON.parse(((svgRes.content as Array<{ text: string }>)[0]).text) as {
      ok: boolean;
      outputPath: string;
      studioPill?: string;
    };
    assert.equal(svgPayload.ok, true);
    assert.equal(svgPayload.studioPill, undefined);
    assert.ok(fs.existsSync(svgPayload.outputPath));

    const mdPath = path.join(workspaceDir, 'strict.md');
    fs.writeFileSync(mdPath, '```mermaid\nswimlane-beta LR\n  subgraph U\n    A --> B\n  end\n```\n', 'utf8');
    const checkRes = handleToolCall('pele_check_markdown', { paths: [mdPath], strictMermaid: true });
    const summary = JSON.parse(((checkRes.content as Array<{ text: string }>)[0]).text) as {
      ok: boolean;
      warningCount: number;
      errorCount: number;
    };
    assert.equal(summary.ok, false);
    assert.equal(summary.errorCount, 0);
    assert.equal(summary.warningCount, 1);
    assert.equal(checkRes.isError, true);
  });
});

test('Standalone preview server serves self-contained UI, enforces timing-safe token, 403/400/409/413', async () => {
  await withTempEnv(async ({ workspaceDir, outsideDir }) => {
    const mdFile = path.join(workspaceDir, 'README.md');
    fs.writeFileSync(mdFile, '# Demo\n\n```mermaid\nflowchart LR\n  A --> B\n```\n', 'utf8');
    const outsideFile = path.join(outsideDir, 'outside.md');
    fs.writeFileSync(outsideFile, '# Out\n\n```mermaid\nflowchart LR\n  A --> B\n```\n', 'utf8');

    const server = await startStandalonePreviewServer({
      targetPath: workspaceDir,
      port: 0,
      watch: false,
    });

    try {
      // Built-in HTML/CSS/JS (no sidecars/pele_studio dependency)
      const html = await (await fetch(server.url)).text();
      assert.ok(html.includes('Pele Studio'));
      assert.ok(html.includes('value="gov-light"'));
      assert.ok(!html.includes('100vh'));
      assert.ok(!/https?:\/\//i.test(html));

      const css = await (await fetch(`${server.url}styles.css`)).text();
      assert.ok(!css.includes('100vh'));
      assert.ok(!/font-size:\s*(?:[0-9]|10|11)px/i.test(css));

      const state = (await (await fetch(`${server.url}api/state`)).json()) as {
        items: Array<{ filePath: string; blockIndex: number; sourceHash: string }>;
      };
      const item = state.items.find((i) => i.filePath === mdFile)!;
      assert.ok(item);

      // Token auth on /api/render and /api/save
      const badRender = await fetch(`${server.url}api/render`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-pele-preview-token': 'wrong' },
        body: JSON.stringify({ code: 'flowchart LR\n  A --> B' }),
      });
      assert.equal(badRender.status, 401);

      const goodRender = await fetch(`${server.url}api/render`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-pele-preview-token': server.token },
        body: JSON.stringify({ code: 'flowchart LR\n  A --> B', theme: 'github-dark' }),
      });
      assert.equal(goodRender.status, 200);
      assert.ok(((await goodRender.json()) as { svg: string }).svg.includes('<svg'));

      // Outside root rejected even when body tries to widen workspaces
      const escapeRes = await fetch(`${server.url}api/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-pele-preview-token': server.token },
        body: JSON.stringify({
          kind: 'markdown-block',
          filePath: outsideFile,
          workspaces: [outsideDir],
          blockIndex: 0,
          expectedHash: hashCode('flowchart LR\n  A --> B'),
          newCode: 'flowchart LR\n  A --> Hacked',
        }),
      });
      assert.equal(escapeRes.status, 403);

      // Empty expectedHash -> 400
      const emptyHashRes = await fetch(`${server.url}api/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-sidecar-token': server.token },
        body: JSON.stringify({
          kind: 'markdown-block',
          filePath: mdFile,
          blockIndex: item.blockIndex,
          expectedHash: '',
          newCode: 'flowchart LR\n  A --> C',
        }),
      });
      assert.equal(emptyHashRes.status, 400);

      // Valid save via new header
      const okSave = await fetch(`${server.url}api/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-pele-preview-token': server.token },
        body: JSON.stringify({
          kind: 'markdown-block',
          filePath: mdFile,
          blockIndex: item.blockIndex,
          expectedHash: item.sourceHash,
          newCode: 'flowchart LR\n  A --> Updated',
        }),
      });
      assert.equal(okSave.status, 200);
      const okBody = (await okSave.json()) as { updatedHash: string };

      // Stale hash via legacy header -> 409 with diskHash + diskCode
      const staleSave = await fetch(`${server.url}api/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-sidecar-token': server.token },
        body: JSON.stringify({
          kind: 'markdown-block',
          filePath: mdFile,
          blockIndex: item.blockIndex,
          expectedHash: item.sourceHash,
          newCode: 'flowchart LR\n  A --> Stale',
        }),
      });
      assert.equal(staleSave.status, 409);
      const conflictBody = (await staleSave.json()) as {
        code: string;
        diskHash: string;
        diskCode: string;
      };
      assert.equal(conflictBody.code, 'HASH_CONFLICT');
      assert.equal(conflictBody.diskHash, okBody.updatedHash);
      assert.equal(conflictBody.diskCode, 'flowchart LR\n  A --> Updated');

      // Oversized > 10 MiB payload -> 413
      const hugeBody = Buffer.alloc(MAX_PREVIEW_BODY_BYTES + 1024, 'x');
      const tooLarge = await fetch(`${server.url}api/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-pele-preview-token': server.token },
        body: hugeBody,
      });
      assert.equal(tooLarge.status, 413);
    } finally {
      await server.close();
    }
  });
});

test('Zero legacy sidecar_sdk / sidecar:// / @google/genai tokens in src/preview and src/mcp', () => {
  const forbidden = ['sidecar_sdk', 'sidecar://', 'ANTIGRAVITY_SIDECAR_WEB_PORT', '@google/genai'];
  const dirs = ['src/preview', 'src/mcp'];
  for (const relDir of dirs) {
    const absDir = path.resolve(process.cwd(), relDir);
    for (const file of fs.readdirSync(absDir)) {
      if (!file.endsWith('.ts')) continue;
      const content = fs.readFileSync(path.join(absDir, file), 'utf8');
      for (const token of forbidden) {
        assert.ok(
          !content.includes(token),
          `Forbidden token "${token}" found in ${relDir}/${file}`
        );
      }
    }
  }
});

test('pele_render_card maps entityMap.filePath === sourceFile and Markdown lineOffset', async () => {
  await withTempEnv(async ({ workspaceDir, convId }) => {
    const mdPath = path.join(workspaceDir, 'arch.md');
    const code = 'flowchart LR\n  Alpha["Alpha"] --> Beta["Beta"]';
    fs.writeFileSync(mdPath, `# Header\n\nIntro line.\n\n\`\`\`mermaid\n${code}\n\`\`\`\n`, 'utf8');

    const res = handleToolCall(
      'pele_render_card',
      { title: 'Mapped Flow', code, sourceFile: mdPath, blockIndex: 0 },
      { conversationId: convId, hostSupportsUi: true, workspaceRoots: [workspaceDir] }
    );
    const structured = getStructured<{
      ok: boolean;
      sourceFile?: string;
      blockIndex?: number;
      entityMap?: {
        diagramType: string;
        filePath?: string;
        blockIndex?: number;
        entities: Array<{ id: string; sourceStartLine: number }>;
      };
    }>(res);
    assert.equal(structured.ok, true);
    assert.equal(structured.sourceFile, mdPath);
    assert.equal(structured.blockIndex, 0);
    assert.ok(structured.entityMap);
    assert.equal(structured.entityMap.diagramType, 'flowchart');
    assert.equal(structured.entityMap.filePath, structured.sourceFile);
    assert.equal(structured.entityMap.blockIndex, 0);
    const beta = structured.entityMap.entities.find((e) => e.id === 'Beta');
    assert.ok(beta);
    // Line 6 is `flowchart LR`, line 7 is `  Alpha["Alpha"] --> Beta["Beta"]`
    assert.equal(beta.sourceStartLine, 7);
  });
});
