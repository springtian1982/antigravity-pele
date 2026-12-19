import path from 'node:path';
import { writeFileAtomic } from '../core/markdown.js';
import { normalizeThemeMode } from '../core/palette.js';
import { MissingApiKeyError, redactApiKey } from './client.js';
import {
  auditDiagramsDrift,
  formatDriftSummary,
  type DriftOutputFormat,
} from './drift-audit.js';
import {
  generateDiagramFromImage,
  renderFromImageOutput,
  type FromImageOutputFormat,
} from './from-image.js';

export {
  DEFAULT_GEMINI_BASE_URL,
  DEPRECATED_MODELS,
  FORBIDDEN_GEMINI4_PARAMS,
  GEMINI_API_REVISION,
  GeminiApiError,
  MissingApiKeyError,
  NB3_MIN_TIMEOUT_MS,
  assertNoForbiddenParams,
  assertSupportedModel,
  geminiPostJson,
  redactApiKey,
  resolveGeminiConfig,
} from './client.js';
export {
  DECISIONS_ENDPOINT,
  DEFAULT_DECISION_MODEL,
  DEFAULT_DRIFT_CONFIG,
  MAX_DIAGRAMS_PER_CHUNK,
  auditDiagramsDrift,
  chunkDiagrams,
  collectDiagramTargets,
  collectGitDiff,
  formatDriftSummary,
  loadDriftConfig,
  parseDriftDecisionResponse,
} from './drift-audit.js';
export {
  DEFAULT_IMAGE_MODEL,
  INTERACTIONS_ENDPOINT,
  MAX_REPAIR_TURNS_CAP,
  detectImageMimeType,
  extractDiagramCode,
  extractInteractionOutputText,
  generateDiagramFromImage,
  renderFromImageOutput,
  resolveDefaultThinkingLevel,
  validateImageModelAndThinking,
} from './from-image.js';

export interface AiCommandIo {
  stdout?: (text: string) => void;
  stderr?: (text: string) => void;
}

function resolveIo(io?: AiCommandIo): { stdout: (text: string) => void; stderr: (text: string) => void } {
  return {
    stdout: io?.stdout ?? ((text: string) => { process.stdout.write(text); }),
    stderr: io?.stderr ?? ((text: string) => { process.stderr.write(text); }),
  };
}

function printAiHelp(stdout: (text: string) => void): void {
  stdout(`pele-diagrams ai — Optional BYOK Gemini API commands (isolated dist/ai-cli.cjs)

Requires GEMINI_API_KEY (except --dry-run / --help). Core rendering remains 100% offline.

Usage:
  pele-diagrams ai audit-drift [--since <git-ref>] [--docs <paths...>] [--config .pele-drift.json] [--model gemini-decision-2] [--format text|json|github-actions] [--dry-run]
  pele-diagrams ai from-image <imagePath> [-o <out.mmd|out.svg|out.html>] [-f mmd|svg|html] [--type <diagramTypeHint>] [--model gemini-4-hydrogen|gemini-4-neon|gemini-4-carbon] [--thinking-level low|medium|high|xhigh] [--theme <mode>] [--max-repairs 2] [--json]
  pele-diagrams ai --help
`);
}

function takeFlagValue(args: string[], i: number, flag: string): string {
  const next = args[i + 1];
  if (next === undefined || (next.startsWith('-') && next !== '-')) {
    throw new Error(`Missing value for ${flag}`);
  }
  return next;
}

async function handleAuditDriftCommand(
  args: string[],
  io: { stdout: (text: string) => void; stderr: (text: string) => void }
): Promise<number> {
  let since: string | undefined;
  let configPath: string | undefined;
  let model: string | undefined;
  let format: DriftOutputFormat = 'text';
  let dryRun = false;
  const docs: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--help' || arg === '-h') {
      printAiHelp(io.stdout);
      return 0;
    } else if (arg === '--since') {
      since = takeFlagValue(args, i, arg);
      i++;
    } else if (arg === '--config') {
      configPath = takeFlagValue(args, i, arg);
      i++;
    } else if (arg === '--model') {
      model = takeFlagValue(args, i, arg);
      i++;
    } else if (arg === '--docs') {
      while (i + 1 < args.length && !args[i + 1].startsWith('-')) {
        docs.push(args[i + 1]);
        i++;
      }
      if (docs.length === 0) {
        throw new Error('Missing path value(s) for --docs');
      }
    } else if (arg === '--format' || arg === '-f') {
      const raw = takeFlagValue(args, i, arg).toLowerCase();
      if (raw !== 'text' && raw !== 'json' && raw !== 'github-actions') {
        throw new Error(`Unsupported format "${raw}" (expected text, json, or github-actions).`);
      }
      format = raw;
      i++;
    } else if (arg === '--json') {
      format = 'json';
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (!arg.startsWith('-')) {
      docs.push(arg);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  const summary = await auditDiagramsDrift({
    since,
    docs: docs.length > 0 ? docs : undefined,
    configPath,
    model,
    dryRun,
  });
  io.stdout(formatDriftSummary(summary, format));
  return summary.ok ? 0 : 1;
}

function inferOutputFormat(outputPath?: string, explicit?: FromImageOutputFormat): FromImageOutputFormat {
  if (explicit) return explicit;
  if (!outputPath) return 'mmd';
  const ext = path.extname(outputPath).toLowerCase();
  if (ext === '.svg') return 'svg';
  if (ext === '.html' || ext === '.htm') return 'html';
  return 'mmd';
}

async function handleFromImageCommand(
  args: string[],
  io: { stdout: (text: string) => void; stderr: (text: string) => void }
): Promise<number> {
  let imagePath: string | undefined;
  let outputPath: string | undefined;
  let formatFlag: FromImageOutputFormat | undefined;
  let diagramTypeHint: string | undefined;
  let model: string | undefined;
  let thinkingLevel: string | undefined;
  let themeRaw: string | undefined;
  let maxRepairs: number | undefined;
  let jsonOutput = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--help' || arg === '-h') {
      printAiHelp(io.stdout);
      return 0;
    } else if (arg === '-o' || arg === '--output') {
      outputPath = takeFlagValue(args, i, arg);
      i++;
    } else if (arg === '-f' || arg === '--format') {
      const raw = takeFlagValue(args, i, arg).toLowerCase();
      if (raw !== 'mmd' && raw !== 'svg' && raw !== 'html') {
        throw new Error(`Unsupported format "${raw}" (expected mmd, svg, or html).`);
      }
      formatFlag = raw;
      i++;
    } else if (arg === '--type') {
      diagramTypeHint = takeFlagValue(args, i, arg);
      i++;
    } else if (arg === '--model') {
      model = takeFlagValue(args, i, arg);
      i++;
    } else if (arg === '--thinking-level') {
      thinkingLevel = takeFlagValue(args, i, arg);
      i++;
    } else if (arg === '--theme') {
      themeRaw = takeFlagValue(args, i, arg);
      i++;
    } else if (arg === '--max-repairs') {
      const n = Number(takeFlagValue(args, i, arg));
      if (!Number.isFinite(n) || n < 0) {
        throw new Error('Invalid --max-repairs value (expected 0, 1, or 2).');
      }
      maxRepairs = Math.floor(n);
      i++;
    } else if (arg === '--json') {
      jsonOutput = true;
    } else if (!arg.startsWith('-') && !imagePath) {
      imagePath = arg;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (!imagePath) {
    throw new Error('Provide an image file path: pele-diagrams ai from-image <imagePath>');
  }

  const result = await generateDiagramFromImage({
    imagePath,
    model,
    thinkingLevel,
    diagramTypeHint,
    maxRepairs,
  });

  if (jsonOutput) {
    io.stdout(`${JSON.stringify(result, null, 2)}\n`);
    return result.ok ? 0 : 1;
  }

  if (!result.ok) {
    const diagText = result.diagnostics
      .map((d) => `line ${d.line}:${d.column} [${d.code}] ${d.message}`)
      .join('; ');
    io.stderr(
      `Failed to generate valid Mermaid after ${result.attempts} attempt(s) (${result.repairsUsed} repair turn(s)): ${diagText}\n`
    );
    return 1;
  }

  const format = inferOutputFormat(outputPath, formatFlag);
  const theme = normalizeThemeMode(themeRaw);
  const title = path.basename(imagePath, path.extname(imagePath));
  const payload = renderFromImageOutput(result, format, theme, title);

  if (outputPath) {
    writeFileAtomic(path.resolve(outputPath), payload);
    io.stdout(
      `Saved ${format} diagram to ${path.resolve(outputPath)} (${result.attempts} attempt(s), model=${result.model}).\n`
    );
  } else {
    io.stdout(payload.endsWith('\n') ? payload : `${payload}\n`);
  }
  return 0;
}

/**
 * Lazy-loaded CLI entrypoint bundled into isolated `dist/ai-cli.cjs`.
 */
export async function runAiCommand(args: string[], ioOverride?: AiCommandIo): Promise<number> {
  const io = resolveIo(ioOverride);
  const [sub, ...rest] = args;
  if (!sub || sub === '--help' || sub === '-h' || sub === 'help') {
    printAiHelp(io.stdout);
    return 0;
  }

  try {
    if (sub === 'audit-drift') {
      return await handleAuditDriftCommand(rest, io);
    }
    if (sub === 'from-image') {
      return await handleFromImageCommand(rest, io);
    }
    io.stderr(`Unknown ai subcommand: ${sub}\n`);
    printAiHelp(io.stdout);
    return 1;
  } catch (err) {
    const rawKey = process.env.GEMINI_API_KEY ?? '';
    if (err instanceof MissingApiKeyError) {
      io.stderr(`${err.message}\n`);
      return 2;
    }
    const message = err instanceof Error ? err.message : String(err);
    io.stderr(`${redactApiKey(message, rawKey)}\n`);
    return 1;
  }
}

/** Backward-compatible alias matching P5 Dossier draft naming. */
export const runAiCli = runAiCommand;
