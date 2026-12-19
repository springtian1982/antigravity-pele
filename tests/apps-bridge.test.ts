import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  computeCardFrameHeight,
  computeDraftKeyHex,
  createLineDiffSummary,
  createPassthroughSchema,
  decodeBase64Utf8,
  DraftAutosaveController,
  isMethodNotFoundError,
  isRpcErrorEnvelope,
  MCP_INLINE_MAX_HEIGHT,
  RpcQueue,
  safeSlugify,
  summarizeHostCapabilities,
} from '../src/apps/bridge.js';
import { DRAFT_KEY_HEX_RE, type SaveDraftRequest } from '../src/mcp/schemas.js';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test('RpcQueue enforces max-4 concurrency ceiling and FIFO ordering', async () => {
  const queue = new RpcQueue(4);
  let running = 0;
  let maxObserved = 0;
  const started: number[] = [];

  const tasks = Array.from({ length: 12 }, (_, idx) =>
    queue.enqueue(null, async () => {
      started.push(idx);
      running += 1;
      maxObserved = Math.max(maxObserved, running);
      await delay(20);
      running -= 1;
      return idx * 2;
    })
  );

  const results = await Promise.all(tasks);
  assert.equal(maxObserved, 4, `Expected peak concurrency 4, got ${maxObserved}`);
  assert.deepEqual(started, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.deepEqual(
    results,
    Array.from({ length: 12 }, (_, idx) => idx * 2)
  );
  assert.equal(queue.activeCount, 0);
  assert.equal(queue.pendingCount, 0);
  assert.equal(queue.inflightCount, 0);
});

test('RpcQueue deduplicates in-flight requests with same key and clears on completion', async () => {
  const queue = new RpcQueue(4);
  let calls = 0;

  const task = async () => {
    calls += 1;
    await delay(25);
    return `run-${calls}`;
  };

  const [a, b, c] = await Promise.all([
    queue.enqueue('blob:abc', task),
    queue.enqueue('blob:abc', task),
    queue.enqueue('blob:abc', task),
  ]);
  assert.equal(calls, 1);
  assert.equal(a, 'run-1');
  assert.equal(b, 'run-1');
  assert.equal(c, 'run-1');

  const d = await queue.enqueue('blob:abc', task);
  assert.equal(calls, 2);
  assert.equal(d, 'run-2');
});

test('DraftAutosaveController debounces at 300ms, supports flush() and cancel()', async () => {
  const saved: SaveDraftRequest[] = [];
  const ctrl = new DraftAutosaveController(async (payload) => {
    saved.push(payload);
    return {
      schemaVersion: 1,
      ok: true,
      draftKey: payload.draftKey,
      sourceHash: '0123456789abcdef',
      savedAt: new Date().toISOString(),
      bytes: payload.code.length,
      cleared: Boolean(payload.clear),
    };
  }, 60);

  const key = computeDraftKeyHex('docs/design.md#0');
  ctrl.schedule({ draftKey: key, code: 'flowchart LR\n  A --> B' });
  ctrl.schedule({ draftKey: key, code: 'flowchart LR\n  A --> C' });
  ctrl.schedule({ draftKey: key, code: 'flowchart LR\n  A --> D' });
  assert.equal(saved.length, 0);
  assert.equal(ctrl.hasPending, true);

  await delay(100);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].code, 'flowchart LR\n  A --> D');
  assert.equal(ctrl.hasPending, false);

  // Flush sends immediately
  ctrl.schedule({ draftKey: key, code: 'flowchart LR\n  A --> E' });
  await ctrl.flush();
  assert.equal(saved.length, 2);
  assert.equal(saved[1].code, 'flowchart LR\n  A --> E');

  // Cancel prevents send
  ctrl.schedule({ draftKey: key, code: 'flowchart LR\n  A --> F' });
  ctrl.cancel();
  await delay(90);
  assert.equal(saved.length, 2);
  ctrl.dispose();
});

test('createPassthroughSchema satisfies @standard-schema/spec v1 without zod bloat', () => {
  const schema = createPassthroughSchema<{ isError?: boolean; value: number }>();
  assert.equal(schema['~standard'].version, 1);
  assert.equal(schema['~standard'].vendor, 'pele-diagrams');
  const sample = { isError: false, value: 42 };
  const result = schema['~standard'].validate(sample);
  assert.ok('value' in result);
  assert.deepEqual(result.value, sample);
});

test('summarizeHostCapabilities gates global view and Antigravity resources.write', () => {
  const globalCaps = summarizeHostCapabilities(
    { serverTools: {}, openLinks: {} },
    { theme: 'dark' }
  );
  assert.equal(globalCaps.canServerTools, true);
  assert.equal(globalCaps.canMessage, false);
  assert.equal(globalCaps.canUpdateModelContext, false);
  assert.equal(globalCaps.canOpenLink, true);
  assert.equal(globalCaps.canWriteOpaqueResource, false);

  const writableCaps = summarizeHostCapabilities(
    { serverTools: {}, message: { text: {} }, updateModelContext: { text: {} } },
    { 'com.google.antigravity/resources': { write: true } }
  );
  assert.equal(writableCaps.canMessage, true);
  assert.equal(writableCaps.canUpdateModelContext, true);
  assert.equal(writableCaps.canWriteOpaqueResource, true);
});

test('computeCardFrameHeight unlocks unclipped 10,000px auto height and clamps compact/fixed', () => {
  const t0 = performance.now();
  const tall = computeCardFrameHeight({
    diagramWidth: 400,
    diagramHeight: 1650,
    containerWidth: 720,
    heightMode: 'auto',
    payloadMaxHeight: MCP_INLINE_MAX_HEIGHT,
    hostMaxHeight: MCP_INLINE_MAX_HEIGHT,
    headerHeight: 44,
  });
  const elapsed = performance.now() - t0;
  assert.ok(elapsed < 10, `Sizing math took ${elapsed}ms (expected < 10ms)`);
  assert.ok(tall.canvasHeight > 1200, `Expected tall auto canvasHeight > 1200, got ${tall.canvasHeight}`);
  assert.equal(tall.totalHeight, tall.canvasHeight + 44);

  const compact = computeCardFrameHeight({
    diagramWidth: 400,
    diagramHeight: 1650,
    containerWidth: 720,
    heightMode: 'compact',
  });
  assert.ok(compact.canvasHeight <= 416);

  const fixed = computeCardFrameHeight({
    diagramWidth: 400,
    diagramHeight: 1650,
    heightMode: 'fixed',
    fixedHeight: 620,
    hostMaxHeight: 500,
  });
  assert.equal(fixed.canvasHeight, 500);
});

test('decodeBase64Utf8 decodes multi-byte CJK UTF-8 without mojibake', () => {
  const source = 'sequenceDiagram\n  participant A as 架构网关\n  A->>B: 握手成功 (OK)';
  const b64 = Buffer.from(source, 'utf8').toString('base64');
  assert.equal(decodeBase64Utf8(b64), source);
  assert.equal(decodeBase64Utf8(''), '');
});

test('computeDraftKeyHex, safeSlugify, createLineDiffSummary, and error helpers behave deterministically', () => {
  const k1 = computeDraftKeyHex('viewer:antigravity-file://abc/test.mmd');
  const k2 = computeDraftKeyHex('viewer:antigravity-file://abc/test.mmd');
  const k3 = computeDraftKeyHex('viewer:antigravity-file://abc/other.mmd');
  assert.equal(k1, k2);
  assert.notEqual(k1, k3);
  assert.match(k1, DRAFT_KEY_HEX_RE);

  assert.equal(safeSlugify('MCP Apps 架构图 #1'), 'mcp-apps-架构图-1');
  assert.equal(safeSlugify('!!!'), 'diagram');

  const diff = createLineDiffSummary('a\nb\nc\nd', 'a\nb\nX\nd\ne');
  assert.equal(diff.localLines, 4);
  assert.equal(diff.diskLines, 5);
  assert.equal(diff.firstDiffLine, 3);

  assert.equal(isMethodNotFoundError({ code: -32601, message: 'Method not found' }), true);
  assert.equal(isMethodNotFoundError(new Error('RPC -32601 unsupported')), true);
  assert.equal(isMethodNotFoundError(new Error('Network timeout')), false);

  assert.equal(
    isRpcErrorEnvelope({
      schemaVersion: 1,
      ok: false,
      code: 'HASH_CONFLICT',
      status: 409,
      error: 'Hash mismatch',
      diskHash: '0123456789abcdef',
      diskCode: 'flowchart LR\n  A --> B',
    }),
    true
  );
  assert.equal(isRpcErrorEnvelope({ ok: true }), false);
});

test('src/apps/ static ratchet enforces zero 100vh, <12px, :root --pele-*, browser storage, or CDN URLs', () => {
  const root = path.resolve(process.cwd(), 'src', 'apps');
  const files: string[] = [];
  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|css|html)$/.test(entry.name)) files.push(full);
    }
  }
  walk(root);
  assert.ok(files.length >= 11, `Expected at least 11 src/apps files, got ${files.length}`);

  const forbidden: Array<[string, RegExp]> = [
    ['100vh', /100vh/],
    ['font-size <12px', /font-size:\s*(?:[0-9]|10|11)(?:\.\d+)?px/],
    [':root --pele-* write', /:root\s*\{[^}]*--pele-/s],
    ['browser storage', /\b(localStorage|indexedDB|document\.cookie)\b/],
    ['external resource URL', /(?:src|href)\s*=\s*["']https?:\/\/|url\(\s*["']?https?:\/\//i],
    ['@google/genai leak', /@google\/genai/],
    ['legacy agent-embed', /<agent-embed\b/i],
  ];

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    for (const [label, re] of forbidden) {
      assert.ok(!re.test(content), `Forbidden pattern [${label}] found in ${path.relative(process.cwd(), file)}`);
    }
  }

  for (const tpl of ['card.html', 'studio.html', 'file-viewer.html']) {
    const html = fs.readFileSync(path.join(root, 'templates', tpl), 'utf8');
    assert.ok(html.includes('<meta name="color-scheme" content="light dark">'), `${tpl} missing color-scheme meta`);
    assert.ok(html.includes('role="toolbar"'), `${tpl} missing role="toolbar"`);
    assert.ok(html.includes('focusgroup="toolbar wrap"'), `${tpl} missing focusgroup="toolbar wrap"`);
    assert.ok(html.includes('role="status"'), `${tpl} missing role="status"`);
    assert.ok(html.includes('command="--copy"'), `${tpl} missing command="--copy"`);
    assert.ok(html.includes('<!-- __PELE_CSS__ -->'), `${tpl} missing CSS injection slot`);
    assert.ok(html.includes('<!-- __PELE_JS__ -->'), `${tpl} missing JS injection slot`);
    assert.ok(!html.includes('role="dialog"'), `${tpl} must omit role="dialog" on native <dialog>`);
    assert.ok(!html.includes('aria-modal'), `${tpl} must omit aria-modal on native <dialog>`);
  }
});
