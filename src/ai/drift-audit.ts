import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { extractMermaidBlocks } from '../core/markdown.js';
import {
  assertSupportedModel,
  geminiPostJson,
  isPlainObject,
  type GeminiClientOptions,
} from './client.js';

export const DECISIONS_ENDPOINT = '/v1beta/decisions' as const;
export const DEFAULT_DECISION_MODEL = 'gemini-decision-2' as const;
export const MAX_DIAGRAMS_PER_CHUNK = 1000;

export type DecisionModel = 'gemini-decision-2' | 'gemini-decision-1';
export type DriftOutputFormat = 'text' | 'json' | 'github-actions';

export interface DriftCalibrationConfig {
  schemaVersion: 1;
  model: DecisionModel;
  noulDriftThreshold: number;
  minFidelityScore: number;
  minChoiceConfidence: number;
  ignorePaths: string[];
}

export const DEFAULT_DRIFT_CONFIG: DriftCalibrationConfig = {
  schemaVersion: 1,
  model: DEFAULT_DECISION_MODEL,
  noulDriftThreshold: 0.65,
  minFidelityScore: 3.5,
  minChoiceConfidence: 0.5,
  ignorePaths: [],
};

export interface DriftDiagramTarget {
  filePath: string;
  line: number;
  blockIndex: number;
  title: string;
  code: string;
}

export interface NoulDecisionAnswer {
  type: 'noul';
  noul: number;
  confidence?: number;
}

export interface ChoiceDecisionAnswer {
  type: 'choice';
  choice: string;
  confidence?: number;
  probabilities?: Record<string, number>;
}

export interface ScoreDecisionAnswer {
  type: 'score';
  score: number;
  confidence?: number;
  probabilities?: Record<string, number>;
}

export interface DecisionsApiResponse {
  answers?: Record<string, NoulDecisionAnswer | ChoiceDecisionAnswer | ScoreDecisionAnswer | Record<string, unknown>>;
}

export interface DriftDiagramFinding {
  filePath: string;
  line: number;
  blockIndex: number;
  title: string;
  model: string;
  isDrifted: boolean;
  flaggedByNoul: boolean;
  flaggedByFidelity: boolean;
  noul: number;
  noulConfidence: number;
  driftType: string;
  choiceConfidence: number;
  fidelityScore: number;
  /** Probability mass clustering around `fidelityScore` on gemini-decision-2. */
  scoreClusterConfidence: number | undefined;
  /** Top single-class probability: `Math.max(...Object.values(answer.probabilities))`. */
  topProbability: number | undefined;
  reasons: string[];
}

export interface DriftAuditSummary {
  ok: boolean;
  dryRun: boolean;
  model: string;
  configPath: string | null;
  thresholds: {
    noulDriftThreshold: number;
    minFidelityScore: number;
    minChoiceConfidence: number;
  };
  diffBytes: number;
  diagramsScanned: number;
  chunksPlanned: number;
  requestsSent: number;
  driftedCount: number;
  findings: DriftDiagramFinding[];
}

export interface AuditDriftOptions extends GeminiClientOptions {
  since?: string;
  docs?: string[];
  configPath?: string;
  model?: string;
  dryRun?: boolean;
  cwd?: string;
  /** Optional explicit diff override (primarily for programmatic/testing use). */
  diffOverride?: string;
  /** Optional explicit diagram list override (primarily for programmatic/testing use). */
  diagramsOverride?: DriftDiagramTarget[];
  /** Optional cap per sequential chunk, clamped to [1, MAX_DIAGRAMS_PER_CHUNK]. */
  maxChunkSize?: number;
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

export function chunkDiagrams<T>(items: T[], maxChunkSize = MAX_DIAGRAMS_PER_CHUNK): T[][] {
  const safeSize = Math.min(MAX_DIAGRAMS_PER_CHUNK, Math.max(1, Math.floor(maxChunkSize)));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    chunks.push(items.slice(i, i + safeSize));
  }
  return chunks;
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function globToRegExp(pattern: string): RegExp {
  const normalized = pattern.replace(/\\/g, '/').replace(/^\.\//, '');
  let regexStr = '^';
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (ch === '*') {
      if (normalized[i + 1] === '*') {
        if (normalized[i + 2] === '/') {
          regexStr += '(?:.*/)?';
          i += 2;
        } else {
          regexStr += '.*';
          i += 1;
        }
      } else {
        regexStr += '[^/]*';
      }
    } else if (ch === '?') {
      regexStr += '[^/]';
    } else {
      regexStr += escapeRegExp(ch);
    }
  }
  regexStr += '$';
  return new RegExp(regexStr);
}

function isIgnoredPath(filePath: string, cwd: string, ignorePaths: string[]): boolean {
  if (ignorePaths.length === 0) return false;
  const rel = path.relative(cwd, filePath).replace(/\\/g, '/');
  const normAbs = filePath.replace(/\\/g, '/');
  for (const rawPattern of ignorePaths) {
    const pattern = rawPattern.trim();
    if (!pattern) continue;
    const re = globToRegExp(pattern);
    if (re.test(rel) || re.test(normAbs) || rel.startsWith(pattern.replace(/\/+$/, '') + '/')) {
      return true;
    }
  }
  return false;
}

export function loadDriftConfig(
  explicitPath?: string,
  cwd = process.cwd()
): { config: DriftCalibrationConfig; loadedPath: string | null } {
  const candidate = explicitPath ? path.resolve(cwd, explicitPath) : path.resolve(cwd, '.pele-drift.json');
  if (!fs.existsSync(candidate)) {
    if (explicitPath) {
      throw new Error(`Drift calibration config not found: ${explicitPath}`);
    }
    return { config: { ...DEFAULT_DRIFT_CONFIG, ignorePaths: [] }, loadedPath: null };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(candidate, 'utf8'));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to parse drift config ${candidate}: ${msg}`);
  }
  if (!isPlainObject(parsed)) {
    throw new Error(`Drift config ${candidate} must be a JSON object.`);
  }

  const schemaVersion = parsed.schemaVersion ?? 1;
  if (schemaVersion !== 1) {
    throw new Error(`Unsupported drift config schemaVersion: ${String(schemaVersion)} (expected 1).`);
  }

  const modelRaw = parsed.model ?? DEFAULT_DRIFT_CONFIG.model;
  if (modelRaw !== 'gemini-decision-2' && modelRaw !== 'gemini-decision-1') {
    throw new Error(
      `Unsupported decision model in ${candidate}: "${String(modelRaw)}" (expected "gemini-decision-2" or "gemini-decision-1").`
    );
  }

  const noulDriftThreshold = parsed.noulDriftThreshold ?? DEFAULT_DRIFT_CONFIG.noulDriftThreshold;
  if (
    typeof noulDriftThreshold !== 'number' ||
    !Number.isFinite(noulDriftThreshold) ||
    noulDriftThreshold < 0 ||
    noulDriftThreshold > 1
  ) {
    throw new Error(`noulDriftThreshold in ${candidate} must be a number in [0, 1].`);
  }

  const minFidelityScore = parsed.minFidelityScore ?? DEFAULT_DRIFT_CONFIG.minFidelityScore;
  if (
    typeof minFidelityScore !== 'number' ||
    !Number.isFinite(minFidelityScore) ||
    minFidelityScore < 0 ||
    minFidelityScore > 5
  ) {
    throw new Error(`minFidelityScore in ${candidate} must be a number in [0, 5].`);
  }

  const minChoiceConfidence = parsed.minChoiceConfidence ?? DEFAULT_DRIFT_CONFIG.minChoiceConfidence;
  if (
    typeof minChoiceConfidence !== 'number' ||
    !Number.isFinite(minChoiceConfidence) ||
    minChoiceConfidence < 0 ||
    minChoiceConfidence > 1
  ) {
    throw new Error(`minChoiceConfidence in ${candidate} must be a number in [0, 1].`);
  }

  const ignorePathsRaw = parsed.ignorePaths ?? [];
  if (!Array.isArray(ignorePathsRaw) || ignorePathsRaw.some((item) => typeof item !== 'string')) {
    throw new Error(`ignorePaths in ${candidate} must be an array of strings.`);
  }

  return {
    config: {
      schemaVersion: 1,
      model: modelRaw,
      noulDriftThreshold,
      minFidelityScore,
      minChoiceConfidence,
      ignorePaths: ignorePathsRaw,
    },
    loadedPath: candidate,
  };
}

export function collectGitDiff(since?: string, cwd = process.cwd()): string {
  const args = since ? ['diff', since] : ['diff', 'HEAD'];
  const res = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  });
  if (res.error) {
    throw new Error(`Failed to execute git diff: ${res.error.message}`);
  }
  if (res.status !== 0 && !since) {
    const fallback = spawnSync('git', ['diff'], {
      cwd,
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
    });
    if (fallback.status === 0) {
      return fallback.stdout ?? '';
    }
  }
  if (res.status !== 0) {
    const detail = (res.stderr || res.stdout || '').trim();
    throw new Error(`git ${args.join(' ')} failed: ${detail || `exit ${String(res.status)}`}`);
  }
  return res.stdout ?? '';
}

export function collectDiagramTargets(
  docPaths: string[],
  ignorePaths: string[],
  cwd = process.cwd()
): DriftDiagramTarget[] {
  const files: string[] = [];
  const seen = new Set<string>();

  function addFile(filePath: string): void {
    const abs = path.resolve(cwd, filePath);
    if (seen.has(abs) || isIgnoredPath(abs, cwd, ignorePaths)) return;
    seen.add(abs);
    files.push(abs);
  }

  function walkDir(dir: string): void {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name.startsWith('.') && entry.name !== '.agents') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walkDir(full);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (ext === '.md' || ext === '.markdown' || ext === '.mmd' || ext === '.mermaid') {
          addFile(full);
        }
      }
    }
  }

  for (const rawTarget of docPaths) {
    const abs = path.resolve(cwd, rawTarget);
    if (!fs.existsSync(abs)) {
      throw new Error(`Path not found: ${rawTarget}`);
    }
    const stat = fs.statSync(abs);
    if (stat.isDirectory()) {
      walkDir(abs);
    } else if (stat.isFile()) {
      addFile(abs);
    }
  }

  const targets: DriftDiagramTarget[] = [];
  for (const filePath of files) {
    const raw = fs.readFileSync(filePath, 'utf8');
    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.mmd' || ext === '.mermaid') {
      targets.push({
        filePath,
        line: 1,
        blockIndex: 0,
        title: path.basename(filePath, ext),
        code: raw.replace(/\r\n/g, '\n'),
      });
      continue;
    }
    const { blocks } = extractMermaidBlocks(raw);
    for (const block of blocks) {
      targets.push({
        filePath,
        line: block.codeStartLine,
        blockIndex: block.index,
        title: block.title,
        code: block.code,
      });
    }
  }
  return targets;
}

function buildDecisionPayload(
  model: string,
  codeDiff: string,
  target: DriftDiagramTarget,
  cwd: string
): Record<string, unknown> {
  const relPath = path.relative(cwd, target.filePath).replace(/\\/g, '/');
  const displayPath = relPath && !relPath.startsWith('..') && !path.isAbsolute(relPath)
    ? relPath
    : target.filePath;
  const diffSection = codeDiff.trim() || '(no diff changes detected)';
  return {
    model,
    input: [
      {
        type: 'text',
        text: `=== CODE DIFF ===\n${diffSection}\n\n=== MERMAID DIAGRAM (${displayPath}:L${target.line}) ===\n${target.code}`,
      },
    ],
    questions: {
      is_drifted: {
        type: 'noul',
        instructions:
          'Does the Mermaid diagram materially contradict or omit architectural changes present in the code diff?',
      },
      drift_type: {
        type: 'choice',
        instructions: 'Classify the primary discrepancy if drifted.',
        criteria: {
          none: 'Diagram still accurately reflects the code',
          added_removed_component: 'Module, service, or data store added or deleted',
          changed_flow: 'Call sequence, dependency direction, or state transition changed',
          renamed_interface: 'API path, class, or event name changed',
        },
      },
      fidelity_score: {
        type: 'score',
        // OpenAPI ScoreQuestion uses 0-based indexing: index i = numeric score i (6 items cover 0..5).
        instructions:
          'Rate how faithfully the diagram matches the updated code from 0 (completely obsolete) to 5 (fully accurate).',
        criteria: [
          '0 - Completely obsolete or contradicts core architecture',
          '1 - Severe gaps or wrong components',
          '2 - Major missing or removed components',
          '3 - Partially outdated flow or interfaces',
          '4 - Minor non-material drift',
          '5 - Fully accurate and aligned with the code',
        ],
      },
    },
  };
}

function computeTopProbability(probabilities: unknown): number | undefined {
  if (!isPlainObject(probabilities)) return undefined;
  const values = Object.values(probabilities).filter(
    (v): v is number => typeof v === 'number' && Number.isFinite(v)
  );
  if (values.length === 0) return undefined;
  return Math.max(...values);
}

/**
 * Parses a Decisions API response for `gemini-decision-2` (or `gemini-decision-1`).
 * Explicitly accepts the full closed interval `[0, 1]` for `noul` (never clamping or
 * asserting legacy `[0.01, 0.99]` bounds) and keeps score clustering `confidence`
 * distinct from `topProbability`.
 */
export function parseDriftDecisionResponse(
  response: DecisionsApiResponse,
  target: DriftDiagramTarget,
  config: DriftCalibrationConfig,
  model: string
): DriftDiagramFinding {
  const answers = response.answers;
  if (!isPlainObject(answers)) {
    throw new Error('Decisions API response is missing the "answers" object.');
  }

  const noulAns = answers.is_drifted;
  if (!isPlainObject(noulAns) || typeof noulAns.noul !== 'number' || !Number.isFinite(noulAns.noul)) {
    throw new Error('Decisions API response is missing numeric answers.is_drifted.noul.');
  }
  const noul = noulAns.noul;
  if (noul < 0 || noul > 1) {
    throw new Error(`Decisions API returned out-of-range noul value ${String(noul)} (expected [0, 1]).`);
  }
  const noulConfidence =
    typeof noulAns.confidence === 'number' && Number.isFinite(noulAns.confidence)
      ? noulAns.confidence
      : Math.max(noul, 1 - noul);

  const choiceAns = answers.drift_type;
  const driftType =
    isPlainObject(choiceAns) && typeof choiceAns.choice === 'string' && choiceAns.choice
      ? choiceAns.choice
      : 'none';
  const choiceConfidence =
    isPlainObject(choiceAns) &&
    typeof choiceAns.confidence === 'number' &&
    Number.isFinite(choiceAns.confidence)
      ? choiceAns.confidence
      : (computeTopProbability(isPlainObject(choiceAns) ? choiceAns.probabilities : undefined) ?? 0);

  const scoreAns = answers.fidelity_score;
  if (!isPlainObject(scoreAns) || typeof scoreAns.score !== 'number' || !Number.isFinite(scoreAns.score)) {
    throw new Error('Decisions API response is missing numeric answers.fidelity_score.score.');
  }
  const fidelityScore = scoreAns.score;
  const scoreClusterConfidence =
    typeof scoreAns.confidence === 'number' && Number.isFinite(scoreAns.confidence)
      ? scoreAns.confidence
      : undefined;
  const topProbability = computeTopProbability(scoreAns.probabilities);

  const flaggedByNoul = noul >= config.noulDriftThreshold;
  const flaggedByFidelity =
    fidelityScore < config.minFidelityScore &&
    driftType !== 'none' &&
    choiceConfidence >= config.minChoiceConfidence;

  const reasons: string[] = [];
  if (flaggedByNoul) {
    reasons.push(
      `is_drifted=${noul.toFixed(3)} >= threshold ${config.noulDriftThreshold.toFixed(2)}`
    );
  }
  if (flaggedByFidelity) {
    reasons.push(
      `fidelity_score=${fidelityScore.toFixed(2)} < min ${config.minFidelityScore.toFixed(2)} (drift_type=${driftType}, choice_conf=${choiceConfidence.toFixed(2)})`
    );
  }

  return {
    filePath: target.filePath,
    line: target.line,
    blockIndex: target.blockIndex,
    title: target.title,
    model,
    isDrifted: flaggedByNoul || flaggedByFidelity,
    flaggedByNoul,
    flaggedByFidelity,
    noul,
    noulConfidence,
    driftType,
    choiceConfidence,
    fidelityScore,
    scoreClusterConfidence,
    topProbability,
    reasons,
  };
}

export async function auditDiagramsDrift(opts: AuditDriftOptions = {}): Promise<DriftAuditSummary> {
  const cwd = opts.cwd ?? process.cwd();
  const { config, loadedPath } = loadDriftConfig(opts.configPath, cwd);
  const model = (opts.model ?? config.model).trim();
  assertSupportedModel(model);

  const docPaths = opts.docs && opts.docs.length > 0 ? opts.docs : ['docs', 'README.md'].filter((p) => fs.existsSync(path.resolve(cwd, p)));
  const targets = opts.diagramsOverride ?? collectDiagramTargets(docPaths, config.ignorePaths, cwd);
  const codeDiff = opts.diffOverride !== undefined ? opts.diffOverride : collectGitDiff(opts.since, cwd);
  const diffBytes = Buffer.byteLength(codeDiff, 'utf8');
  const chunks = chunkDiagrams(targets, opts.maxChunkSize ?? MAX_DIAGRAMS_PER_CHUNK);

  if (opts.dryRun) {
    return {
      ok: true,
      dryRun: true,
      model,
      configPath: loadedPath,
      thresholds: {
        noulDriftThreshold: config.noulDriftThreshold,
        minFidelityScore: config.minFidelityScore,
        minChoiceConfidence: config.minChoiceConfidence,
      },
      diffBytes,
      diagramsScanned: targets.length,
      chunksPlanned: chunks.length,
      requestsSent: 0,
      driftedCount: 0,
      findings: [],
    };
  }

  const findings: DriftDiagramFinding[] = [];
  let requestsSent = 0;

  for (const chunk of chunks) {
    for (const target of chunk) {
      const payload = buildDecisionPayload(model, codeDiff, target, cwd);
      const response = await geminiPostJson<DecisionsApiResponse>(
        DECISIONS_ENDPOINT,
        payload,
        opts
      );
      requestsSent += 1;
      findings.push(parseDriftDecisionResponse(response, target, config, model));
    }
  }

  const driftedCount = findings.filter((f) => f.isDrifted).length;
  return {
    ok: driftedCount === 0,
    dryRun: false,
    model,
    configPath: loadedPath,
    thresholds: {
      noulDriftThreshold: config.noulDriftThreshold,
      minFidelityScore: config.minFidelityScore,
      minChoiceConfidence: config.minChoiceConfidence,
    },
    diffBytes,
    diagramsScanned: targets.length,
    chunksPlanned: chunks.length,
    requestsSent,
    driftedCount,
    findings,
  };
}

function escapeWorkflowData(value: string): string {
  return value.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

function escapeWorkflowProperty(value: string): string {
  return escapeWorkflowData(value).replace(/:/g, '%3A').replace(/,/g, '%2C');
}

function formatDisplayPath(filePath: string, cwd = process.cwd()): string {
  const rel = path.relative(cwd, filePath);
  const chosen = rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : filePath;
  return chosen.replace(/\\/g, '/');
}

export function formatDriftSummary(
  summary: DriftAuditSummary,
  format: DriftOutputFormat,
  cwd = process.cwd()
): string {
  if (format === 'json') {
    return `${JSON.stringify(summary, null, 2)}\n`;
  }

  if (format === 'github-actions') {
    const lines: string[] = [];
    for (const finding of summary.findings) {
      if (!finding.isDrifted) continue;
      const file = escapeWorkflowProperty(formatDisplayPath(finding.filePath, cwd));
      const detail = `Diagram "${finding.title}" may have drifted (type=${finding.driftType}, noul=${finding.noul.toFixed(3)}, fidelity=${finding.fidelityScore.toFixed(2)}, cluster_conf=${finding.scoreClusterConfidence?.toFixed(3) ?? 'n/a'}, top_prob=${finding.topProbability?.toFixed(3) ?? 'n/a'}): ${finding.reasons.join('; ')}`;
      lines.push(
        `::warning file=${file},line=${finding.line},col=1,title=pele-drift-audit::${escapeWorkflowData(detail)}`
      );
    }
    lines.push(
      summary.dryRun
        ? `Dry run (${summary.model}): ${summary.diagramsScanned} diagram(s), ${summary.chunksPlanned} chunk(s), ${summary.diffBytes} diff byte(s).`
        : `Drift audit (${summary.model}): ${summary.diagramsScanned} diagram(s) checked, ${summary.driftedCount} drifted.`
    );
    return `${lines.join('\n')}\n`;
  }

  const lines: string[] = [];
  if (summary.dryRun) {
    lines.push(
      `Dry run (${summary.model}): ${summary.diagramsScanned} diagram(s), ${summary.chunksPlanned} chunk(s), ${summary.diffBytes} diff byte(s).`
    );
    if (summary.configPath) {
      lines.push(`Config: ${summary.configPath}`);
    }
    return `${lines.join('\n')}\n`;
  }

  for (const finding of summary.findings) {
    const loc = `${formatDisplayPath(finding.filePath, cwd)}:${finding.line}`;
    const status = finding.isDrifted ? 'DRIFTED' : 'OK';
    const clusterText = finding.scoreClusterConfidence !== undefined
      ? finding.scoreClusterConfidence.toFixed(3)
      : 'n/a';
    const topProbText = finding.topProbability !== undefined
      ? finding.topProbability.toFixed(3)
      : 'n/a';
    lines.push(
      `${loc} [${status}] noul=${finding.noul.toFixed(3)} type=${finding.driftType} (${finding.choiceConfidence.toFixed(2)}) fidelity=${finding.fidelityScore.toFixed(2)} cluster_conf=${clusterText} top_prob=${topProbText}`
    );
  }
  lines.push(
    `Drift audit (${summary.model}): ${summary.diagramsScanned} diagram(s) checked, ${summary.driftedCount} drifted.`
  );
  return `${lines.join('\n')}\n`;
}
