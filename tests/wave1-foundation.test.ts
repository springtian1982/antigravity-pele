import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import test from 'node:test';
import { buildCardHtml } from '../src/core/card.js';
import {
  buildInteractiveThemeCss,
  buildThemeCss,
  getFixedSchemeForTheme,
  GITHUB_DARK,
  GITHUB_LIGHT,
  HOST_BRIDGE_VARS,
  normalizeThemeMode,
  PRINT_MONO,
  type ThemeMode,
} from '../src/core/palette.js';
import {
  getBlobsDir,
  getDraftsDir,
  getPreferencesPath,
  getStudioIndexPath,
  resolveLegacySidecarFocusPath,
  resolvePluginDataDir,
} from '../src/core/platform.js';
import { renderDiagram } from '../src/core/renderer.js';
import {
  BLOB_ID_RE,
  DEFAULT_BLOB_LIMITS,
  deleteDraft,
  DRAFT_KEY_HEX_RE,
  listDraftHashes,
  MAX_STUDIO_INDEX_ITEMS,
  migrateLegacySidecarFocusIfNeeded,
  pruneBlobs,
  readBlob,
  readDraft,
  readPreferences,
  readStudioStore,
  saveDraft,
  upsertStudioItem,
  writeBlob,
  writePreferences,
} from '../src/core/studio-store.js';

const repoRoot = path.resolve(__dirname, '..');
const peleBin = path.join(repoRoot, 'bin', 'pele-diagrams');
const legacyBin = path.join(repoRoot, 'bin', 'agy-pele');
const cliPath = path.join(repoRoot, 'dist', 'cli.cjs');

test('dual plugin manifests, mcp_config.json, package.json, and templates satisfy Wave 1 compliance', () => {
  const rootManifestPath = path.join(repoRoot, 'plugin.json');
  const authManifestPath = path.join(repoRoot, '.antigravity-plugin', 'plugin.json');
  const rootRaw = fs.readFileSync(rootManifestPath, 'utf8');
  const authRaw = fs.readFileSync(authManifestPath, 'utf8');
  assert.equal(rootRaw, authRaw, '.antigravity-plugin/plugin.json and plugin.json must be byte-identical');

  const manifest = JSON.parse(authRaw) as {
    $schema?: string;
    name: string;
    displayName: string;
    version: string;
    license?: string;
    keywords?: string[];
    suggestedPrompts?: string[];
  };
  assert.equal(manifest.$schema, 'https://antigravity.google/schemas/v1/plugin.json');
  assert.equal(manifest.name, 'pele-diagrams');
  assert.equal(manifest.displayName, 'Pele Diagrams');
  assert.equal(manifest.version, '1.0.0');
  assert.equal(manifest.license, 'MIT');
  assert.ok(Array.isArray(manifest.keywords) && manifest.keywords.length > 0);
  assert.equal(manifest.suggestedPrompts?.length, 3);
  for (const forbidden of ['antigravity', 'gemini', 'claude', 'cursor']) {
    assert.ok(!manifest.name.toLowerCase().startsWith(forbidden));
    assert.ok(!manifest.displayName.toLowerCase().startsWith(forbidden));
  }

  const mcpCfg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'mcp_config.json'), 'utf8')) as {
    mcpServers: Record<string, { command: string; args: string[] }>;
  };
  assert.ok(mcpCfg.mcpServers.pele);
  assert.equal(mcpCfg.mcpServers.pele.command, 'node');
  assert.deepEqual(mcpCfg.mcpServers.pele.args, ['${PLUGIN_ROOT}/dist/mcp.cjs']);
  const prefix = `mcp_${manifest.name}_pele_`;
  assert.equal(prefix, 'mcp_pele-diagrams_pele_');
  assert.equal(prefix.length, 23);
  assert.ok(prefix.length <= 26);

  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as {
    name: string;
    version: string;
    bin: Record<string, string>;
    files: string[];
    dependencies: Record<string, string>;
    scripts: Record<string, string>;
  };
  assert.equal(pkg.name, 'pele-diagrams');
  assert.equal(pkg.version, '1.0.0');
  assert.equal(pkg.bin['pele-diagrams'], 'dist/cli.cjs');
  assert.equal(pkg.bin['agy-pele'], 'dist/cli.cjs');
  assert.ok(!pkg.bin['pele-diagrams'].startsWith('./'), 'bin.pele-diagrams must not have leading ./');
  assert.ok(!pkg.bin['agy-pele'].startsWith('./'), 'bin.agy-pele must not have leading ./');
  assert.deepEqual(Object.keys(pkg.dependencies), ['pele']);
  assert.ok(pkg.files.includes('.antigravity-plugin/'));
  assert.ok(pkg.files.includes('templates/'));
  assert.equal(pkg.scripts['validate:staging'], 'node scripts/validate-staging.mjs');

  assert.equal(fs.existsSync(path.join(repoRoot, 'hooks.json')), false, 'root hooks.json must not exist');
  for (const tpl of [
    'github-actions-pele-check.yml',
    'pre-commit-pele-check.sh',
    'workspace-hooks.json',
  ]) {
    assert.ok(fs.existsSync(path.join(repoRoot, 'templates', tpl)), `Missing template: ${tpl}`);
  }
  const tplHooks = JSON.parse(
    fs.readFileSync(path.join(repoRoot, 'templates', 'workspace-hooks.json'), 'utf8')
  ) as { hooks?: { PostToolUse?: unknown[] } };
  assert.ok(Array.isArray(tplHooks.hooks?.PostToolUse));

  // D4: zero @google/genai or external CDN hosts in core bundles
  for (const bundle of ['cli.cjs', 'mcp.cjs', 'mcp-worker.cjs', 'card-runtime.js']) {
    const content = fs.readFileSync(path.join(repoRoot, 'dist', bundle), 'utf8');
    assert.ok(!/@google\/genai|cdn\.jsdelivr|unpkg\.com|fonts\.googleapis/.test(content), `Forbidden dep in ${bundle}`);
  }
});

test('PLUGIN_DATA paths, preferences, drafts, blobs, LRU pruning, and read-only legacy migration', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pele-wave1-data-'));
  const prevAppData = process.env.ANTIGRAVITY_APP_DATA_DIR;
  const prevPluginData = process.env.PLUGIN_DATA;
  try {
    process.env.ANTIGRAVITY_APP_DATA_DIR = tmpRoot;
    delete process.env.PLUGIN_DATA;

    const defaultDataDir = resolvePluginDataDir();
    assert.equal(defaultDataDir, path.join(tmpRoot, 'plugin_data', 'pele-diagrams'));
    assert.equal(getPreferencesPath(), path.join(defaultDataDir, 'preferences.json'));
    assert.equal(getStudioIndexPath(), path.join(defaultDataDir, 'studio-index.json'));
    assert.equal(getDraftsDir(), path.join(defaultDataDir, 'drafts'));
    assert.equal(getBlobsDir(), path.join(defaultDataDir, 'blobs'));

    const customPluginData = path.join(tmpRoot, 'custom-plugin-data');
    process.env.PLUGIN_DATA = customPluginData;
    assert.equal(resolvePluginDataDir(), path.resolve(customPluginData));
    delete process.env.PLUGIN_DATA;

    // Preferences defaults, patch, clamping, and alias normalization
    const initialPrefs = readPreferences();
    assert.equal(initialPrefs.schemaVersion, 1);
    assert.equal(initialPrefs.theme, 'flexoki');
    assert.equal(initialPrefs.heightMode, 'auto');
    assert.equal(initialPrefs.maxHeight, 10000);
    assert.equal(initialPrefs.pngScale, 2);
    assert.equal(initialPrefs.inspectorEnabled, true);
    assert.equal(initialPrefs.sidebarCollapsed, false);

    const updatedPrefs = writePreferences({
      theme: 'primer-dark' as ThemeMode,
      maxHeight: 99999,
      pngScale: 3,
      sidebarCollapsed: true,
    });
    assert.equal(updatedPrefs.theme, 'github-dark');
    assert.equal(updatedPrefs.maxHeight, 10000);
    assert.equal(updatedPrefs.pngScale, 3);
    assert.equal(updatedPrefs.sidebarCollapsed, true);
    assert.equal(readPreferences().theme, 'github-dark');

    // Draft CRUD & traversal guards
    assert.equal(DRAFT_KEY_HEX_RE.test('0123456789abcdef'), true);
    assert.equal(DRAFT_KEY_HEX_RE.test('../escape'), false);
    const key = '0123456789abcdef';
    const mmdPath = saveDraft(key, 'flowchart LR\n  A --> B\r\n');
    assert.equal(mmdPath, path.join(getDraftsDir(), `${key}.mmd`));
    assert.equal(readDraft(key), 'flowchart LR\n  A --> B\n');
    assert.ok(fs.existsSync(path.join(getDraftsDir(), `${key}.meta.json`)));
    assert.deepEqual(listDraftHashes(), [key]);
    assert.throws(() => saveDraft('../evil123456789', 'flowchart LR\n A --> B'));
    assert.throws(() => readDraft('UPPERCASE1234567'));
    assert.throws(() => deleteDraft('short'));
    assert.equal(deleteDraft(key), true);
    assert.equal(readDraft(key), null);
    assert.equal(fs.existsSync(path.join(getDraftsDir(), `${key}.meta.json`)), false);

    // Blob CRUD, traversal guards, and LRU / TTL pruning
    assert.equal(BLOB_ID_RE.test('item_01-valid'), true);
    assert.equal(DEFAULT_BLOB_LIMITS.maxFiles, 50);
    assert.equal(DEFAULT_BLOB_LIMITS.maxTotalBytes, 100 * 1024 * 1024);
    assert.equal(DEFAULT_BLOB_LIMITS.maxAgeMs, 7 * 24 * 60 * 60 * 1000);
    assert.throws(() => writeBlob('../bad_id', { a: 1 }));
    assert.throws(() => readBlob('short'));

    const blobsDir = getBlobsDir();
    const nowSec = Math.floor(Date.now() / 1000);
    const b1 = writeBlob('blob_item_01', { data: 'x'.repeat(100) }, blobsDir);
    const b2 = writeBlob('blob_item_02', { data: 'y'.repeat(100) }, blobsDir);
    const b3 = writeBlob('blob_item_03', { data: 'z'.repeat(100) }, blobsDir);
    const bOld = writeBlob('blob_item_old', { data: 'old' }, blobsDir);
    fs.utimesSync(b1, nowSec - 300, nowSec - 300);
    fs.utimesSync(b2, nowSec - 200, nowSec - 200);
    fs.utimesSync(b3, nowSec - 100, nowSec - 100);
    fs.utimesSync(bOld, nowSec - 8 * 24 * 3600, nowSec - 8 * 24 * 3600);

    assert.deepEqual(readBlob<{ data: string }>('blob_item_03', blobsDir), { data: 'z'.repeat(100) });
    const pruned = pruneBlobs(blobsDir, { maxFiles: 2 });
    assert.equal(pruned, 2); // bOld (age) + b1 (count)
    assert.equal(readBlob('blob_item_old', blobsDir), null);
    assert.equal(readBlob('blob_item_01', blobsDir), null);
    assert.ok(readBlob('blob_item_02', blobsDir));
    assert.ok(readBlob('blob_item_03', blobsDir));

    // Read-only legacy migration (D2) + 100-item cap
    const legacyPath = resolveLegacySidecarFocusPath();
    fs.mkdirSync(path.dirname(legacyPath), { recursive: true });
    const legacyPayload = JSON.stringify({
      focusedId: 'legacy-1',
      items: [
        {
          id: 'legacy-1',
          kind: 'markdown-block',
          title: 'Legacy Flow',
          code: 'flowchart LR\n  L1 --> L2',
          sourceHash: 'abc1234567890000',
          updatedAt: '2026-12-01T00:00:00.000Z',
        },
      ],
    });
    fs.writeFileSync(legacyPath, legacyPayload, 'utf8');
    const legacyStatBefore = fs.statSync(legacyPath);

    const mig1 = migrateLegacySidecarFocusIfNeeded();
    assert.equal(mig1.migrated, true);
    assert.equal(mig1.itemCount, 1);
    const mig2 = migrateLegacySidecarFocusIfNeeded();
    assert.equal(mig2.migrated, false);

    // Legacy file must remain byte- and mtime-identical
    assert.equal(fs.readFileSync(legacyPath, 'utf8'), legacyPayload);
    assert.equal(fs.statSync(legacyPath).mtimeMs, legacyStatBefore.mtimeMs);

    const migratedStore = readStudioStore(getStudioIndexPath());
    assert.equal(migratedStore.focusedId, 'legacy-1');
    assert.equal(migratedStore.items[0].id, 'legacy-1');

    // Verify upsertStudioItem caps at MAX_STUDIO_INDEX_ITEMS (100)
    assert.equal(MAX_STUDIO_INDEX_ITEMS, 100);
    for (let i = 0; i < 105; i++) {
      upsertStudioItem(undefined, {
        id: `item-${i}`,
        kind: 'draft',
        title: `Item ${i}`,
        code: `flowchart LR\n  A${i} --> B${i}`,
      });
    }
    const cappedStore = readStudioStore(getStudioIndexPath());
    assert.equal(cappedStore.items.length, 100);
    assert.equal(cappedStore.items[0].id, 'item-104');
    assert.equal(fs.readFileSync(legacyPath, 'utf8'), legacyPayload);
  } finally {
    if (prevAppData === undefined) delete process.env.ANTIGRAVITY_APP_DATA_DIR;
    else process.env.ANTIGRAVITY_APP_DATA_DIR = prevAppData;
    if (prevPluginData === undefined) delete process.env.PLUGIN_DATA;
    else process.env.PLUGIN_DATA = prevPluginData;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('5 theme families (11 variants) generate container-scoped CSS, host SEP-1865 tokens, and print-mono dashes', () => {
  const modes: ThemeMode[] = [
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
  ];

  assert.equal(normalizeThemeMode('gh'), 'github');
  assert.equal(normalizeThemeMode('primer-light'), 'github-light');
  assert.equal(normalizeThemeMode('primer-dark'), 'github-dark');
  assert.equal(normalizeThemeMode('mono'), 'print-mono');
  assert.equal(normalizeThemeMode('bw'), 'print-mono');
  assert.equal(getFixedSchemeForTheme('github-light'), 'light');
  assert.equal(getFixedSchemeForTheme('github-dark'), 'dark');
  assert.equal(getFixedSchemeForTheme('print-mono'), 'light');
  assert.equal(getFixedSchemeForTheme('github'), null);

  for (const mode of modes) {
    const css = buildThemeCss('#pele-card', mode);
    assert.ok(css.includes('--pele-bg'), `Missing --pele-bg for ${mode}`);
    assert.ok(!/:root\s*\{/.test(css), `Must not write to :root for ${mode}`);
  }

  const interactiveCss = buildInteractiveThemeCss('#pele-card');
  assert.ok(!/:root\s*\{/.test(interactiveCss), 'Interactive CSS must not write to :root');
  assert.ok(interactiveCss.includes(GITHUB_LIGHT['--pele-accent']));
  assert.ok(interactiveCss.includes(GITHUB_DARK['--pele-bg']));
  assert.ok(interactiveCss.includes(PRINT_MONO['--pele-series-1']));
  assert.ok(interactiveCss.includes('stroke-dasharray: 6 3;'));
  assert.ok(interactiveCss.includes('stroke-dasharray: 8 3 2 3;'));

  assert.equal(HOST_BRIDGE_VARS['--pele-critical'], 'var(--color-text-danger, var(--destructive, #af3029))');
  assert.equal(HOST_BRIDGE_VARS['--pele-error'], 'var(--color-text-danger, var(--destructive, #af3029))');
  for (const token of [
    '--color-background-primary',
    '--color-background-secondary',
    '--color-background-tertiary',
    '--color-text-primary',
    '--color-text-secondary',
    '--color-text-danger',
    '--color-border-primary',
    '--color-ring-primary',
    '--font-sans',
  ]) {
    assert.ok(Object.values(HOST_BRIDGE_VARS).some((v) => v.includes(token)), `HOST_BRIDGE_VARS missing ${token}`);
  }

  const rendered = renderDiagram('flowchart LR\n  A[Start] --> B[End]', {
    theme: 'print-mono',
    standaloneSvg: true,
  });
  assert.ok(rendered.themedSvg.includes('stroke-dasharray'));

  const cardHtml = buildCardHtml({
    rendered,
    code: 'flowchart LR\n  A[Start] --> B[End]',
    title: 'Mono Card',
    theme: 'github-dark',
    standalonePage: true,
  });
  assert.ok(cardHtml.includes('label="GitHub Primer"'));
  assert.ok(cardHtml.includes('<option value="github-dark" selected>'));
  assert.ok(cardHtml.includes('<option value="print-mono">'));
  assert.ok(cardHtml.includes('data-theme-mode="github-dark"'));
  assert.ok(!/100vh/.test(cardHtml));
  assert.ok(!/font-size:\s*(?:[0-9]|10|11)px/.test(cardHtml));
});

test('CLI parity (D2), github-actions format, hook post-edit, and pele-diagrams mcp bridge', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pele-wave1-cli-'));
  try {
    // D2: pele-diagrams vs agy-pele render byte equality
    const source = 'flowchart LR\n  A[CLI] --> B[Parity]';
    const svgNew = execFileSync(peleBin, ['render', '-'], { input: source, encoding: 'utf8' });
    const svgOld = execFileSync(legacyBin, ['render', '-'], { input: source, encoding: 'utf8' });
    assert.equal(svgNew, svgOld);

    // D2: check --json deep-equals check --format json
    const validMd = path.join(tmpDir, 'valid.md');
    fs.writeFileSync(validMd, '# Ok\n\n```mermaid\nflowchart LR\n  A --> B\n```\n', 'utf8');
    const json1 = JSON.parse(execFileSync(process.execPath, [cliPath, 'check', validMd, '--json'], { encoding: 'utf8' }));
    const json2 = JSON.parse(execFileSync(process.execPath, [cliPath, 'check', validMd, '--format', 'json'], { encoding: 'utf8' }));
    assert.deepEqual(json1, json2);

    // Conflicting flags rejected
    let conflictFailed = false;
    try {
      execFileSync(process.execPath, [cliPath, 'check', validMd, '--json', '--format', 'github-actions'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      conflictFailed = true;
      assert.equal((err as { status?: number }).status, 1);
    }
    assert.equal(conflictFailed, true);

    // github-actions format annotation output (error & warning)
    const badMd = path.join(tmpDir, 'a:b,c.md');
    fs.writeFileSync(badMd, '# Bad\n\n```mermaid\nflowchart TD\n  A --> --> B\n```\n', 'utf8');
    let ghaOut = '';
    let ghaStatus = 0;
    try {
      ghaOut = execFileSync(process.execPath, [cliPath, 'check', badMd, '--format', 'github-actions'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      const e = err as { status?: number; stdout?: string };
      ghaStatus = e.status ?? 0;
      ghaOut = e.stdout ?? '';
    }
    assert.equal(ghaStatus, 1);
    assert.match(ghaOut, /^::error file=.*a%3Ab%2Cc\.md,line=5,col=\d+,title=[^:]+::.+/m);

    // github-actions warning output under --strict-mermaid for Pele-exclusive diagram
    const extMd = path.join(tmpDir, 'ext.md');
    fs.writeFileSync(extMd, '# Ext\n\n```mermaid\nswimlane-beta LR\n  subgraph User\n    A --> B\n  end\n```\n', 'utf8');
    let ghaWarnOut = '';
    let ghaWarnStatus = 0;
    try {
      ghaWarnOut = execFileSync(process.execPath, [cliPath, 'check', extMd, '--strict-mermaid', '--format', 'github-actions'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      const e = err as { status?: number; stdout?: string };
      ghaWarnStatus = e.status ?? 0;
      ghaWarnOut = e.stdout ?? '';
    }
    assert.equal(ghaWarnStatus, 1);
    assert.match(ghaWarnOut, /^::warning file=.*ext\.md,line=4,col=1,title=pele-exclusive-diagram::.+/m);

    // hook post-edit ignores non-diagram files and validates diagram files quickly
    const tsFile = path.join(tmpDir, 'ignore.ts');
    fs.writeFileSync(tsFile, 'export const x = 1;\n', 'utf8');
    const skippedJson = JSON.parse(
      execFileSync(process.execPath, [cliPath, 'hook', 'post-edit', tsFile, '--json'], { encoding: 'utf8' })
    ) as { ok: boolean; skipped: boolean };
    assert.equal(skippedJson.ok, true);
    assert.equal(skippedJson.skipped, true);

    const startMs = Date.now();
    const okHookOut = execFileSync(process.execPath, [cliPath, 'hook', 'post-edit', validMd], {
      encoding: 'utf8',
    });
    const elapsedMs = Date.now() - startMs;
    assert.equal(okHookOut, '');
    assert.ok(elapsedMs < 500, `hook post-edit took too long: ${elapsedMs}ms`);

    let hookFailStatus = 0;
    let hookFailStderr = '';
    try {
      execFileSync(process.execPath, [cliPath, 'hook', 'post-edit', badMd], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      const e = err as { status?: number; stderr?: string };
      hookFailStatus = e.status ?? 0;
      hookFailStderr = e.stderr ?? '';
    }
    assert.equal(hookFailStatus, 1);
    assert.ok(hookFailStderr.includes('error'));

    // --soft returns exit 0
    execFileSync(process.execPath, [cliPath, 'hook', 'post-edit', badMd, '--soft'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    // stdin JSON payload support
    const stdinHookOut = execFileSync(process.execPath, [cliPath, 'hook', 'post-edit', '--json'], {
      input: JSON.stringify({ tool_input: { file_path: validMd } }),
      encoding: 'utf8',
    });
    const stdinHookJson = JSON.parse(stdinHookOut) as { ok: boolean; skipped: boolean; blocksChecked: number };
    assert.equal(stdinHookJson.ok, true);
    assert.equal(stdinHookJson.skipped, false);
    assert.equal(stdinHookJson.blocksChecked, 1);

    // pele-diagrams mcp bridge responds to initialize + ping
    const child = spawn(peleBin, ['mcp'], { stdio: ['pipe', 'pipe', 'pipe'] });
    const rl = readline.createInterface({ input: child.stdout });
    const pending = new Map<number, (msg: Record<string, unknown>) => void>();
    rl.on('line', (line) => {
      const parsed = JSON.parse(line) as Record<string, unknown>;
      if (typeof parsed.id === 'number' && pending.has(parsed.id)) {
        const resolve = pending.get(parsed.id)!;
        pending.delete(parsed.id);
        resolve(parsed);
      }
    });
    const rpc = (id: number, method: string, params: Record<string, unknown> = {}) =>
      new Promise<Record<string, unknown>>((resolve) => {
        pending.set(id, resolve);
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      });
    try {
      const initRes = await rpc(1, 'initialize', { protocolVersion: '2024-11-05' });
      assert.ok((initRes.result as { serverInfo?: { name?: string } })?.serverInfo?.name);
      const pingRes = await rpc(2, 'ping');
      assert.deepEqual(pingRes.result, {});
    } finally {
      rl.close();
      child.kill('SIGTERM');
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('launcher shims forward NODE_USE_ENV_PROXY=1 when proxy env vars are set without clobbering 0', () => {
  const proxyVars = ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy', 'ALL_PROXY', 'all_proxy'];
  const stubDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pele-proxy-stub-'));
  try {
    if (process.platform !== 'win32') {
      const stubNode = path.join(stubDir, 'node');
      fs.writeFileSync(stubNode, '#!/bin/sh\nprintf "%s" "${NODE_USE_ENV_PROXY-<UNSET>}"\n', { mode: 0o755 });
      fs.chmodSync(stubNode, 0o755);

      const makeEnv = (overrides: Record<string, string | undefined>): NodeJS.ProcessEnv => {
        const env: NodeJS.ProcessEnv = {
          ...process.env,
          PATH: `${stubDir}${path.delimiter}${process.env.PATH ?? ''}`,
        };
        delete env.NODE_USE_ENV_PROXY;
        for (const name of proxyVars) {
          delete env[name];
        }
        for (const [k, v] of Object.entries(overrides)) {
          if (v === undefined) delete env[k];
          else env[k] = v;
        }
        return env;
      };

      for (const binPath of [peleBin, legacyBin]) {
        const mode = fs.statSync(binPath).mode & 0o777;
        assert.equal(mode & 0o111, 0o111, `${binPath} must remain executable`);

        const withProxy = execFileSync(binPath, ['--version'], {
          env: makeEnv({ HTTPS_PROXY: 'http://127.0.0.1:10808' }),
          encoding: 'utf8',
        });
        assert.equal(withProxy, '1', `${path.basename(binPath)} must export NODE_USE_ENV_PROXY=1 for HTTPS_PROXY`);

        const preservedZero = execFileSync(binPath, ['--version'], {
          env: makeEnv({ HTTPS_PROXY: 'http://127.0.0.1:10808', NODE_USE_ENV_PROXY: '0' }),
          encoding: 'utf8',
        });
        assert.equal(preservedZero, '0', `${path.basename(binPath)} must preserve explicit NODE_USE_ENV_PROXY=0`);

        const withEmptyAndAllProxy = execFileSync(binPath, ['--version'], {
          env: makeEnv({ all_proxy: 'socks5://127.0.0.1:10809', NODE_USE_ENV_PROXY: '' }),
          encoding: 'utf8',
        });
        assert.equal(
          withEmptyAndAllProxy,
          '1',
          `${path.basename(binPath)} must export NODE_USE_ENV_PROXY=1 when NODE_USE_ENV_PROXY is empty and all_proxy is set`
        );

        const withoutProxy = execFileSync(binPath, ['--version'], {
          env: makeEnv({}),
          encoding: 'utf8',
        });
        assert.equal(withoutProxy, '<UNSET>', `${path.basename(binPath)} must leave NODE_USE_ENV_PROXY unset when no proxy vars are set`);
      }
    }

    for (const file of ['pele-diagrams.cmd', 'agy-pele.cmd']) {
      const content = fs.readFileSync(path.join(repoRoot, 'bin', file), 'utf8');
      assert.ok(content.includes('if not defined NODE_USE_ENV_PROXY'), `${file} missing NODE_USE_ENV_PROXY guard`);
      for (const name of proxyVars) {
        assert.ok(content.includes(`if defined ${name} set "NODE_USE_ENV_PROXY=1"`), `${file} missing ${name} check`);
      }
    }

    for (const file of ['pele-diagrams.ps1', 'agy-pele.ps1']) {
      const content = fs.readFileSync(path.join(repoRoot, 'bin', file), 'utf8');
      assert.ok(content.includes('[string]::IsNullOrEmpty($env:NODE_USE_ENV_PROXY)'), `${file} missing NODE_USE_ENV_PROXY guard`);
      for (const name of proxyVars) {
        assert.ok(content.includes(`$env:${name}`), `${file} missing ${name} check`);
      }
    }

    const installSrc = fs.readFileSync(path.join(repoRoot, 'scripts', 'install.mjs'), 'utf8');
    assert.ok(installSrc.includes('if not defined NODE_USE_ENV_PROXY'), 'install.mjs buildWindowsCmd missing guard');
    assert.ok(installSrc.includes('[string]::IsNullOrEmpty($env:NODE_USE_ENV_PROXY)'), 'install.mjs buildWindowsPs1 missing guard');
    for (const name of proxyVars) {
      assert.ok(installSrc.includes(`if defined ${name} set "NODE_USE_ENV_PROXY=1"`), `install.mjs cmd missing ${name}`);
      assert.ok(installSrc.includes(`$env:${name}`), `install.mjs ps1 missing ${name}`);
    }
  } finally {
    fs.rmSync(stubDir, { recursive: true, force: true });
  }
});

test('scripts/install.mjs enforces manifest parity and installs single authoritative manifest', () => {
  const installScript = path.join(repoRoot, 'scripts', 'install.mjs');
  const installSrc = fs.readFileSync(installScript, 'utf8');
  assert.ok(
    installSrc.includes('Manifest drift detected: .antigravity-plugin/plugin.json and plugin.json must be byte-identical.'),
    'install.mjs must enforce byte-identical dual manifests'
  );

  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'pele-install-home-'));
  try {
    const pluginDest = path.join(tmpHome, '.gemini', 'config', 'plugins', 'pele-diagrams');
    const staleRootManifest = path.join(pluginDest, 'plugin.json');
    fs.mkdirSync(pluginDest, { recursive: true });
    fs.writeFileSync(staleRootManifest, '{"name":"stale"}\n', 'utf8');

    execFileSync(process.execPath, [installScript, '--no-upgrade-cards'], {
      env: { ...process.env, HOME: tmpHome, USERPROFILE: tmpHome },
      encoding: 'utf8',
    });

    const installedAuth = path.join(pluginDest, '.antigravity-plugin', 'plugin.json');
    assert.equal(fs.existsSync(installedAuth), true, 'installed .antigravity-plugin/plugin.json must exist');
    assert.deepEqual(
      fs.readFileSync(installedAuth),
      fs.readFileSync(path.join(repoRoot, '.antigravity-plugin', 'plugin.json')),
      'installed manifest must be byte-identical to repo .antigravity-plugin/plugin.json'
    );
    assert.equal(
      fs.existsSync(staleRootManifest),
      false,
      'install.mjs must omit and clean up shadowed root plugin.json in pluginDest'
    );
    assert.equal(
      fs.existsSync(path.join(repoRoot, 'plugin.json')),
      true,
      'repo root plugin.json must remain untouched'
    );
    if (process.platform !== 'win32') {
      for (const name of ['pele-diagrams', 'agy-pele']) {
        const mode = fs.statSync(path.join(pluginDest, 'bin', name)).mode & 0o777;
        assert.equal(mode & 0o111, 0o111, `installed bin/${name} must remain executable`);
      }
    }
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});
