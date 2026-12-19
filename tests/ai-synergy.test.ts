import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  assertNoForbiddenParams,
  assertSupportedModel,
  auditDiagramsDrift,
  chunkDiagrams,
  FORBIDDEN_GEMINI4_PARAMS,
  formatDriftSummary,
  GEMINI_API_REVISION,
  geminiPostJson,
  MAX_DIAGRAMS_PER_CHUNK,
  redactApiKey,
  runAiCli,
  runAiCommand,
  validateImageModelAndThinking,
} from '../src/ai/index.js';

interface CapturedRequest {
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
  rawBody: string;
  body: Record<string, unknown>;
}

interface MockServerHandle {
  baseUrl: string;
  requests: CapturedRequest[];
  close: () => Promise<void>;
}

function assertNoForbiddenKeysDeep(value: unknown, trail = ''): void {
  if (typeof value !== 'object' || value === null) return;
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertNoForbiddenKeysDeep(item, `${trail}[${idx}]`));
    return;
  }
  const forbidden = new Set<string>(FORBIDDEN_GEMINI4_PARAMS);
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    const nextTrail = trail ? `${trail}.${key}` : key;
    assert.equal(forbidden.has(key), false, `Unexpected forbidden field "${nextTrail}" in request payload`);
    assertNoForbiddenKeysDeep(entry, nextTrail);
  }
}

async function startMockGeminiServer(
  handler: (req: CapturedRequest, index: number) => { status?: number; body: unknown }
): Promise<MockServerHandle> {
  const requests: CapturedRequest[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      const parsed = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
      const captured: CapturedRequest = {
        method: req.method ?? '',
        url: req.url ?? '',
        headers: req.headers,
        rawBody,
        body: parsed,
      };
      const idx = requests.length;
      requests.push(captured);
      const reply = handler(captured, idx);
      const status = reply.status ?? 200;
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(reply.body));
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    requests,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

async function withEnv(
  vars: Record<string, string | undefined>,
  fn: () => Promise<void>
): Promise<void> {
  const previous: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(vars)) {
    previous[key] = process.env[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  try {
    await fn();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

async function runAiCaptured(
  args: string[]
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  let stdout = '';
  let stderr = '';
  const exitCode = await runAiCommand(args, {
    stdout: (text) => { stdout += text; },
    stderr: (text) => { stderr += text; },
  });
  return { exitCode, stdout, stderr };
}

function makeTempFixtureDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'pele-ai-test-'));
}

function writeTinyPng(filePath: string): void {
  // Minimal valid 1x1 PNG pixel
  const pngBase64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  fs.writeFileSync(filePath, Buffer.from(pngBase64, 'base64'));
}

test('audit-drift hits /v1beta/decisions with Api-Revision, accepts full [0,1] noul, and separates score clustering confidence from topProbability', async () => {
  const tmpDir = makeTempFixtureDir();
  const mockKey = 'test-secret-key-decisions-001';
  const docPath = path.join(tmpDir, 'arch.md');
  fs.writeFileSync(
    docPath,
    [
      '# Architecture',
      '',
      '```mermaid',
      'flowchart LR',
      '  A[Client] --> B[API]',
      '```',
      '',
      '## Queue Flow',
      '',
      '```mermaid',
      'flowchart LR',
      '  B[API] --> C[Worker]',
      '```',
      '',
    ].join('\n'),
    'utf8'
  );

  // Full [0, 1] noul boundary values including 0.002 and 0.998 (outside legacy decision-1 [0.01, 0.99] bounds)
  const cannedResponses = [
    {
      answers: {
        is_drifted: { type: 'noul', noul: 0.002 },
        drift_type: { type: 'choice', choice: 'none', confidence: 0.99 },
        fidelity_score: {
          type: 'score',
          score: 4.9,
          // Deliberately distinct from max(probabilities) = 0.72!
          confidence: 0.93,
          probabilities: { '1': 0.0, '2': 0.0, '3': 0.02, '4': 0.26, '5': 0.72 },
        },
      },
    },
    {
      answers: {
        is_drifted: { type: 'noul', noul: 0.998 },
        drift_type: { type: 'choice', choice: 'changed_flow', confidence: 0.91 },
        fidelity_score: {
          type: 'score',
          score: 1.8,
          // Deliberately distinct from max(probabilities) = 0.54!
          confidence: 0.84,
          probabilities: { '1': 0.36, '2': 0.54, '3': 0.09, '4': 0.01, '5': 0.0 },
        },
      },
    },
  ];

  const server = await startMockGeminiServer((_req, idx) => ({
    body: cannedResponses[idx] ?? cannedResponses[0],
  }));

  try {
    await withEnv(
      { GEMINI_API_KEY: mockKey, PELE_GEMINI_API_BASE: server.baseUrl },
      async () => {
        const summary = await auditDiagramsDrift({
          cwd: tmpDir,
          docs: [docPath],
          diffOverride: 'diff --git a/src/worker.ts b/src/worker.ts\n+added queue retry',
        });

        assert.equal(summary.requestsSent, 2);
        assert.equal(summary.diagramsScanned, 2);
        assert.equal(summary.driftedCount, 1);
        assert.equal(summary.ok, false);
        assert.equal(summary.model, 'gemini-decision-2');

        // Verify exact endpoint, headers, and zero forbidden fields on every request
        for (const req of server.requests) {
          assert.equal(req.method, 'POST');
          assert.equal(req.url, '/v1beta/decisions');
          assert.equal(req.headers['api-revision'], GEMINI_API_REVISION);
          assert.equal(req.headers['x-goog-api-key'], mockKey);
          assert.equal(req.headers['content-type'], 'application/json');
          assert.equal(req.body.model, 'gemini-decision-2');
          assertNoForbiddenKeysDeep(req.body);

          // OpenAPI ScoreQuestion is 0-based: 6 criteria cover numeric levels 0..5.
          const questions = req.body.questions as Record<string, Record<string, unknown>>;
          assert.equal(
            questions.fidelity_score.instructions,
            'Rate how faithfully the diagram matches the updated code from 0 (completely obsolete) to 5 (fully accurate).'
          );
          assert.deepEqual(questions.fidelity_score.criteria, [
            '0 - Completely obsolete or contradicts core architecture',
            '1 - Severe gaps or wrong components',
            '2 - Major missing or removed components',
            '3 - Partially outdated flow or interfaces',
            '4 - Minor non-material drift',
            '5 - Fully accurate and aligned with the code',
          ]);
        }

        // First finding: noul 0.002 (< 0.01 accepted!) and distinct clustering confidence vs topProbability
        const first = summary.findings[0];
        assert.equal(first.noul, 0.002);
        assert.equal(first.noulConfidence, 0.998);
        assert.equal(first.isDrifted, false);
        assert.equal(first.scoreClusterConfidence, 0.93);
        assert.equal(first.topProbability, 0.72);
        assert.notEqual(first.scoreClusterConfidence, first.topProbability);

        // Second finding: noul 0.998 (> 0.99 accepted!) and distinct clustering confidence vs topProbability
        const second = summary.findings[1];
        assert.equal(second.noul, 0.998);
        assert.equal(second.noulConfidence, 0.998);
        assert.equal(second.isDrifted, true);
        assert.equal(second.driftType, 'changed_flow');
        assert.equal(second.scoreClusterConfidence, 0.84);
        assert.equal(second.topProbability, 0.54);
        assert.notEqual(second.scoreClusterConfidence, second.topProbability);

        const gha = formatDriftSummary(summary, 'github-actions', tmpDir);
        assert.ok(gha.includes('::warning file=arch.md,line=11,col=1,title=pele-drift-audit::'));
        assert.ok(gha.includes('cluster_conf=0.840'));
        assert.ok(gha.includes('top_prob=0.540'));
      }
    );

    // Exact endpoints 0 and 1 must also be accepted cleanly.
    const edgeServer = await startMockGeminiServer((_req, idx) => ({
      body: {
        answers: {
          is_drifted: { type: 'noul', noul: idx === 0 ? 0 : 1 },
          drift_type: { type: 'choice', choice: idx === 0 ? 'none' : 'renamed_interface', confidence: 1 },
          fidelity_score: { type: 'score', score: idx === 0 ? 5 : 1, confidence: 1, probabilities: { '1': idx === 0 ? 0 : 1, '5': idx === 0 ? 1 : 0 } },
        },
      },
    }));
    try {
      await withEnv(
        { GEMINI_API_KEY: mockKey, PELE_GEMINI_API_BASE: edgeServer.baseUrl },
        async () => {
          const edgeSummary = await auditDiagramsDrift({
            cwd: tmpDir,
            docs: [docPath],
            diffOverride: 'diff --git a/x.ts b/x.ts',
          });
          assert.equal(edgeSummary.findings[0].noul, 0);
          assert.equal(edgeSummary.findings[1].noul, 1);
          assert.equal(edgeSummary.findings[0].isDrifted, false);
          assert.equal(edgeSummary.findings[1].isDrifted, true);
        }
      );
    } finally {
      await edgeServer.close();
    }
  } finally {
    await server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('audit-drift honors .pele-drift.json threshold overrides, ignorePaths, and batch chunk cap', async () => {
  const tmpDir = makeTempFixtureDir();
  const docKeep = path.join(tmpDir, 'keep.md');
  const docIgnoreDir = path.join(tmpDir, 'archive');
  fs.mkdirSync(docIgnoreDir, { recursive: true });
  const docIgnore = path.join(docIgnoreDir, 'old.md');
  const cfgPath = path.join(tmpDir, '.pele-drift.json');

  const sampleMd = '```mermaid\nflowchart LR\n  A --> B\n```\n';
  fs.writeFileSync(docKeep, sampleMd, 'utf8');
  fs.writeFileSync(docIgnore, sampleMd, 'utf8');

  // Same mock response (noul=0.70, fidelity=4.0) should flip solely based on .pele-drift.json noulDriftThreshold
  const server = await startMockGeminiServer(() => ({
    body: {
      answers: {
        is_drifted: { type: 'noul', noul: 0.7 },
        drift_type: { type: 'choice', choice: 'none', confidence: 0.6 },
        fidelity_score: {
          type: 'score',
          score: 4.0,
          confidence: 0.8,
          probabilities: { '4': 0.8, '5': 0.2 },
        },
      },
    },
  }));

  try {
    await withEnv(
      { GEMINI_API_KEY: 'test-key-drift-cfg', PELE_GEMINI_API_BASE: server.baseUrl },
      async () => {
        // Strict threshold 0.60 -> noul 0.70 triggers drift
        fs.writeFileSync(
          cfgPath,
          JSON.stringify({
            schemaVersion: 1,
            model: 'gemini-decision-2',
            noulDriftThreshold: 0.6,
            minFidelityScore: 3.5,
            minChoiceConfidence: 0.5,
            ignorePaths: ['archive/**'],
          }),
          'utf8'
        );
        const strictRes = await auditDiagramsDrift({
          cwd: tmpDir,
          docs: [tmpDir],
          configPath: cfgPath,
          diffOverride: 'diff --git a/a.ts b/a.ts',
        });
        assert.equal(strictRes.diagramsScanned, 1);
        assert.equal(strictRes.driftedCount, 1);
        assert.equal(strictRes.findings[0].flaggedByNoul, true);
        assert.equal(strictRes.thresholds.noulDriftThreshold, 0.6);

        // Relaxed threshold 0.80 -> same noul 0.70 passes cleanly
        fs.writeFileSync(
          cfgPath,
          JSON.stringify({
            schemaVersion: 1,
            model: 'gemini-decision-2',
            noulDriftThreshold: 0.8,
            minFidelityScore: 3.5,
            minChoiceConfidence: 0.5,
            ignorePaths: ['archive/**'],
          }),
          'utf8'
        );
        const relaxedRes = await auditDiagramsDrift({
          cwd: tmpDir,
          docs: [tmpDir],
          configPath: cfgPath,
          diffOverride: 'diff --git a/a.ts b/a.ts',
        });
        assert.equal(relaxedRes.diagramsScanned, 1);
        assert.equal(relaxedRes.driftedCount, 0);
        assert.equal(relaxedRes.ok, true);
      }
    );

    // Chunk helper enforces MAX_DIAGRAMS_PER_CHUNK === 1000
    const many = Array.from({ length: 2050 }, (_, i) => i);
    const chunks = chunkDiagrams(many, 5000);
    assert.equal(MAX_DIAGRAMS_PER_CHUNK, 1000);
    assert.deepEqual(
      chunks.map((c) => c.length),
      [1000, 1000, 50]
    );
  } finally {
    await server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('from-image runs /v1/interactions repair loop via previous_interaction_id and supports gemini-4-neon', async () => {
  const tmpDir = makeTempFixtureDir();
  const imgPath = path.join(tmpDir, 'whiteboard.png');
  const outPath = path.join(tmpDir, 'diagram.mmd');
  writeTinyPng(imgPath);
  const mockKey = 'test-secret-key-interactions';

  const server = await startMockGeminiServer((_req, idx) => {
    if (idx === 0) {
      return {
        body: {
          id: 'int-turn-0',
          steps: [
            {
              type: 'model_output',
              content: [
                {
                  type: 'text',
                  text: '```mermaid\nflowchart LR\n  A --> --> B\n```',
                },
              ],
            },
          ],
        },
      };
    }
    return {
      body: {
        id: 'int-turn-1',
        steps: [
          {
            type: 'model_output',
            content: [
              {
                type: 'text',
                text: '```mermaid\nflowchart LR\n  A["Start"] --> B["End"]\n```',
              },
            ],
          },
        ],
      },
    };
  });

  try {
    await withEnv(
      { GEMINI_API_KEY: mockKey, PELE_GEMINI_API_BASE: server.baseUrl },
      async () => {
        const res = await runAiCaptured([
          'from-image', imgPath, '-o', outPath, '--model', 'gemini-4-neon',
        ]);
        assert.equal(res.exitCode, 0, res.stderr);
        assert.equal(server.requests.length, 2);

        // Turn 0 contract assertions
        const req0 = server.requests[0];
        assert.equal(req0.method, 'POST');
        assert.equal(req0.url, '/v1/interactions');
        assert.equal(req0.headers['api-revision'], GEMINI_API_REVISION);
        assert.equal(req0.headers['x-goog-api-key'], mockKey);
        assert.equal(req0.body.model, 'gemini-4-neon');
        assert.equal(req0.body.store, true);
        assert.deepEqual(req0.body.generation_config, { thinking_level: 'high' });
        assert.equal(req0.body.previous_interaction_id, undefined);
        assertNoForbiddenKeysDeep(req0.body);

        // Turn 1 stateful repair assertions
        const req1 = server.requests[1];
        assert.equal(req1.method, 'POST');
        assert.equal(req1.url, '/v1/interactions');
        assert.equal(req1.headers['api-revision'], GEMINI_API_REVISION);
        assert.equal(req1.body.model, 'gemini-4-neon');
        assert.equal(req1.body.store, true);
        assert.equal(req1.body.previous_interaction_id, 'int-turn-0');
        // Interaction-scoped generation_config must be re-sent on repair turns
        assert.deepEqual(req1.body.generation_config, { thinking_level: 'high' });
        assertNoForbiddenKeysDeep(req1.body);

        const repairText = JSON.stringify(req1.body.input);
        assert.match(repairText, /line \d+, column \d+/);
        assert.match(repairText, /A --> --> B/);

        const saved = fs.readFileSync(outPath, 'utf8');
        assert.equal(saved, 'flowchart LR\n  A["Start"] --> B["End"]\n');
      }
    );
  } finally {
    await server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('from-image caps repair loop at max 2 turns (3 total requests) on persistent invalid output', async () => {
  const tmpDir = makeTempFixtureDir();
  const imgPath = path.join(tmpDir, 'broken.png');
  writeTinyPng(imgPath);

  const server = await startMockGeminiServer((_req, idx) => ({
    body: {
      id: `int-fail-${idx}`,
      steps: [
        {
          type: 'model_output',
          content: [
            {
              type: 'text',
              text: '```mermaid\nflowchart LR\n  X --> --> Y\n```',
            },
          ],
        },
      ],
    },
  }));

  try {
    await withEnv(
      { GEMINI_API_KEY: 'test-key-cap', PELE_GEMINI_API_BASE: server.baseUrl },
      async () => {
        // Also verify runAiCli backward-compatible alias and default gemini-4-hydrogen model
        assert.equal(runAiCli, runAiCommand);
        const res = await runAiCaptured([
          'from-image', imgPath, '--max-repairs', '9', '--json',
        ]);
        assert.equal(res.exitCode, 1);
        assert.equal(server.requests.length, 3);
        assert.equal(server.requests[0].body.model, 'gemini-4-hydrogen');
        assert.equal(server.requests[0].body.previous_interaction_id, undefined);
        assert.equal(server.requests[1].body.previous_interaction_id, 'int-fail-0');
        assert.equal(server.requests[2].body.previous_interaction_id, 'int-fail-1');

        for (const req of server.requests) {
          assert.deepEqual(req.body.generation_config, { thinking_level: 'high' });
          assertNoForbiddenKeysDeep(req.body);
        }

        const parsed = JSON.parse(res.stdout) as {
          ok: boolean;
          attempts: number;
          repairsUsed: number;
          maxRepairs: number;
          interactionIds: string[];
        };
        assert.equal(parsed.ok, false);
        assert.equal(parsed.attempts, 3);
        assert.equal(parsed.repairsUsed, 2);
        assert.equal(parsed.maxRepairs, 2);
        assert.deepEqual(parsed.interactionIds, ['int-fail-0', 'int-fail-1', 'int-fail-2']);
      }
    );
  } finally {
    await server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('enforces missing GEMINI_API_KEY exit code 2, dry-run zero-network mode, model/thinking validation, and key redaction', async () => {
  const tmpDir = makeTempFixtureDir();
  const imgPath = path.join(tmpDir, 'sample.png');
  const docPath = path.join(tmpDir, 'readme.md');
  writeTinyPng(imgPath);
  fs.writeFileSync(docPath, '```mermaid\nflowchart LR\n  A --> B\n```\n', 'utf8');

  let requestCount = 0;
  const server = await startMockGeminiServer((req) => {
    requestCount += 1;
    return {
      status: 400,
      body: {
        error: `Rejected key ${String(req.headers['x-goog-api-key'] ?? '')} for testing`,
      },
    };
  });

  try {
    // 1. Missing GEMINI_API_KEY returns exit code 2 with zero network calls
    await withEnv(
      { GEMINI_API_KEY: undefined, PELE_GEMINI_API_BASE: server.baseUrl },
      async () => {
        const res = await runAiCaptured(['from-image', imgPath]);
        assert.equal(res.exitCode, 2);
        assert.match(res.stderr, /GEMINI_API_KEY/);
        assert.equal(requestCount, 0);

        // 2. --dry-run succeeds without GEMINI_API_KEY and sends zero HTTP requests
        const dryRes = await runAiCaptured([
          'audit-drift', '--docs', docPath, '--dry-run', '--format', 'json',
        ]);
        assert.equal(dryRes.exitCode, 0, dryRes.stderr);
        const dryParsed = JSON.parse(dryRes.stdout) as {
          dryRun: boolean;
          requestsSent: number;
          diagramsScanned: number;
        };
        assert.equal(dryParsed.dryRun, true);
        assert.equal(dryParsed.requestsSent, 0);
        assert.equal(dryParsed.diagramsScanned, 1);
        assert.equal(requestCount, 0);
      }
    );

    // 3. API key redaction in HTTP error responses
    const secret = 'AIza-SUPER-SECRET-TEST-VALUE-999';
    assert.equal(redactApiKey(`boom ${secret} ${encodeURIComponent(secret)}`, secret), 'boom [REDACTED] [REDACTED]');
    await withEnv(
      { GEMINI_API_KEY: secret, PELE_GEMINI_API_BASE: server.baseUrl },
      async () => {
        await assert.rejects(
          () => geminiPostJson('/v1/interactions', { model: 'gemini-4-hydrogen', input: 'hi' }),
          (err: Error) => {
            assert.equal(err.message.includes(secret), false);
            assert.ok(err.message.includes('[REDACTED]'));
            return true;
          }
        );
      }
    );

    // 4. Reject deprecated models, invalid thinking levels, and forbidden fields
    assert.throws(() => assertSupportedModel('gemini-4-argon'), /deprecated/i);
    assert.throws(() => assertSupportedModel('gemini-2.5-flash'), /deprecated/i);
    assert.throws(() => assertSupportedModel('gemini-1.5-pro'), /deprecated/i);
    assert.throws(() => validateImageModelAndThinking('gemini-4-hydrogen', 'minimal'), /minimal/i);
    assert.throws(() => validateImageModelAndThinking('gemini-4-neon', 'minimal'), /minimal/i);
    assert.throws(() => validateImageModelAndThinking('gemini-4-carbon', 'xhigh'), /xhigh/i);
    assert.deepEqual(validateImageModelAndThinking('gemini-4-carbon'), {
      model: 'gemini-4-carbon',
      thinkingLevel: 'medium',
    });

    for (const key of FORBIDDEN_GEMINI4_PARAMS) {
      assert.throws(
        () => assertNoForbiddenParams({ model: 'gemini-4-hydrogen', [key]: 0.5 }),
        new RegExp(key)
      );
      assert.throws(
        () =>
          assertNoForbiddenParams({
            model: 'gemini-4-hydrogen',
            generation_config: { thinking_level: 'high', [key]: 1 },
          }),
        new RegExp(`generation_config\\.${key}`)
      );
    }
  } finally {
    await server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('geminiPostJson appends proxy diagnostic hint on network and timeout errors when HTTP(S)/ALL_PROXY is set without NODE_USE_ENV_PROXY', async () => {
  const expectedHint =
    " (Hint: HTTP(S)/ALL_PROXY is set; invoke via 'pele-diagrams ai ...' or set NODE_USE_ENV_PROXY=1 when running node directly.)";
  const secret = 'AIza-PROXY-HINT-SECRET-42';

  const failingFetch: typeof fetch = async () => {
    throw new TypeError(`fetch failed for ${secret}`);
  };
  const abortingFetch: typeof fetch = async (_url, init) =>
    new Promise<Response>((_resolve, reject) => {
      const onAbort = () => {
        const err = new Error('The operation was aborted.');
        err.name = 'AbortError';
        reject(err);
      };
      if (init?.signal?.aborted) {
        onAbort();
        return;
      }
      init?.signal?.addEventListener('abort', onAbort, { once: true });
    });

  const clearedProxyEnv = {
    GEMINI_API_KEY: secret,
    HTTPS_PROXY: undefined,
    HTTP_PROXY: undefined,
    https_proxy: undefined,
    http_proxy: undefined,
    ALL_PROXY: undefined,
    all_proxy: undefined,
    NODE_USE_ENV_PROXY: undefined,
  };

  // 1. Network error with HTTPS_PROXY set and NODE_USE_ENV_PROXY unset -> hint included + key redacted
  await withEnv(
    { ...clearedProxyEnv, HTTPS_PROXY: 'http://127.0.0.1:7890' },
    async () => {
      await assert.rejects(
        () =>
          geminiPostJson(
            '/v1/interactions',
            { model: 'gemini-4-hydrogen', input: 'hi' },
            { baseUrl: 'http://127.0.0.1:9', fetchImpl: failingFetch }
          ),
        (err: Error) => {
          assert.equal(err.message.includes(secret), false);
          assert.ok(err.message.includes('[REDACTED]'));
          assert.ok(err.message.includes(expectedHint));
          return true;
        }
      );
    }
  );

  // 2. Timeout AbortError with HTTPS_PROXY set and NODE_USE_ENV_PROXY='' -> hint included
  await withEnv(
    { ...clearedProxyEnv, HTTPS_PROXY: 'http://127.0.0.1:7890', NODE_USE_ENV_PROXY: '' },
    async () => {
      await assert.rejects(
        () =>
          geminiPostJson(
            '/v1/interactions',
            { model: 'gemini-4-hydrogen', input: 'hi' },
            { baseUrl: 'http://127.0.0.1:9', timeoutMs: 20, fetchImpl: abortingFetch }
          ),
        (err: Error) => {
          assert.match(err.message, /timed out after 20ms\./);
          assert.ok(err.message.includes(expectedHint));
          return true;
        }
      );
    }
  );

  // 3. Network error and timeout with HTTPS_PROXY set and NODE_USE_ENV_PROXY='1' -> hint omitted
  await withEnv(
    { ...clearedProxyEnv, HTTPS_PROXY: 'http://127.0.0.1:7890', NODE_USE_ENV_PROXY: '1' },
    async () => {
      await assert.rejects(
        () =>
          geminiPostJson(
            '/v1/interactions',
            { model: 'gemini-4-hydrogen', input: 'hi' },
            { baseUrl: 'http://127.0.0.1:9', fetchImpl: failingFetch }
          ),
        (err: Error) => {
          assert.equal(err.message.includes(expectedHint), false);
          assert.equal(err.message.includes(secret), false);
          assert.ok(err.message.includes('[REDACTED]'));
          return true;
        }
      );
      await assert.rejects(
        () =>
          geminiPostJson(
            '/v1/interactions',
            { model: 'gemini-4-hydrogen', input: 'hi' },
            { baseUrl: 'http://127.0.0.1:9', timeoutMs: 20, fetchImpl: abortingFetch }
          ),
        (err: Error) => {
          assert.match(err.message, /timed out after 20ms\./);
          assert.equal(err.message.includes(expectedHint), false);
          return true;
        }
      );
    }
  );

  // 4. Network error with no proxy env vars -> hint omitted
  await withEnv(clearedProxyEnv, async () => {
    await assert.rejects(
      () =>
        geminiPostJson(
          '/v1/interactions',
          { model: 'gemini-4-hydrogen', input: 'hi' },
          { baseUrl: 'http://127.0.0.1:9', fetchImpl: failingFetch }
        ),
      (err: Error) => {
        assert.equal(err.message.includes(expectedHint), false);
        return true;
      }
    );
  });

  // 5. Network error with ALL_PROXY set and NODE_USE_ENV_PROXY unset -> hint included
  await withEnv(
    { ...clearedProxyEnv, ALL_PROXY: 'socks5://127.0.0.1:7890' },
    async () => {
      await assert.rejects(
        () =>
          geminiPostJson(
            '/v1/interactions',
            { model: 'gemini-4-hydrogen', input: 'hi' },
            { baseUrl: 'http://127.0.0.1:9', fetchImpl: failingFetch }
          ),
        (err: Error) => {
          assert.equal(err.message.includes(secret), false);
          assert.ok(err.message.includes('[REDACTED]'));
          assert.ok(err.message.includes(expectedHint));
          return true;
        }
      );
    }
  );
});
