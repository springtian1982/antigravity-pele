import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { renderAsciiDiagram, renderTerminalGraphic } from '../core/ascii-renderer.js';
import { buildCardHtml, normalizeCardHeight, type CardHeightOption } from '../core/card.js';
import { checkDiagramPaths } from '../core/checker.js';
import { extractMermaidBlocks, hashCode, writeFileAtomic } from '../core/markdown.js';
import { normalizeThemeMode } from '../core/palette.js';
import { openInDefaultBrowser, resolveAppDataDir, slugify } from '../core/platform.js';
import { renderDiagram, validateDiagram, type DiagramDiagnostic } from '../core/renderer.js';
import { upgradeCardArtifacts } from '../core/upgrader.js';
import { startStandalonePreviewServer } from '../preview/server.js';

const VERSION = '1.0.0';

type CheckFormat = 'text' | 'json' | 'github-actions';
type RenderFormat = 'svg' | 'html' | 'ascii' | 'unicode' | 'kitty' | 'iterm2';

const DIAGRAM_FILE_EXTS = new Set(['.md', '.markdown', '.mmd', '.mermaid']);

function printHelp(): void {
  process.stdout.write(`pele-diagrams (alias: agy-pele) v${VERSION} — Cross-platform Mermaid 12.1 & Pele renderer

Usage:
  pele-diagrams render [input.mmd | -] [-o <out.svg|out.html|out.txt>] [-f svg|html|ascii|unicode|kitty|iterm2] [--width <n>] [--theme <mode>] [--title <str>] [--height auto|compact|<px>] [--max-height <px>]
  pele-diagrams check <paths...> [--strict-mermaid] [--json] [--format text|json|github-actions]
  pele-diagrams hook post-edit [file] [--strict-mermaid] [--json] [--soft]
  pele-diagrams mcp
  pele-diagrams extract <file.md> -o <out-dir> [-f svg|html] [--theme <mode>] [--height auto|compact|<px>] [--max-height <px>] [--json]
  pele-diagrams upgrade-cards [paths...] [--dry-run] [--json]
  pele-diagrams preview [target] [--port <num>] [--no-open] [--no-watch]
  pele-diagrams ai audit-drift [--since <git-ref>] [--docs <paths...>] [--config .pele-drift.json] [--model gemini-decision-2] [--format text|json|github-actions] [--dry-run]
  pele-diagrams ai from-image <imagePath> [-o <out.mmd|out.svg|out.html>] [-f mmd|svg|html] [--type <hint>] [--model gemini-4-hydrogen|gemini-4-neon|gemini-4-carbon] [--thinking-level low|medium|high|xhigh] [--theme <mode>] [--max-repairs 2] [--json]
  pele-diagrams ai --help
  pele-diagrams --help | --version

Themes:
  flexoki (default, light/dark auto) | flexoki-light | flexoki-dark
  gov (government clean auto) | gov-light (crisp light) | gov-dark
  github (GitHub Primer auto) | github-light | github-dark
  print-mono (monochrome print/publication with dashed series strokes)
  host (follow host CSS tokens with SEP-1865 & Flexoki fallbacks)
`);
}

function readAllStdin(): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    process.stdin.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c))));
    process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    process.stdin.on('error', reject);
  });
}

function takeFlagValue(args: string[], i: number, flag: string): string {
  const next = args[i + 1];
  if (next === undefined || next.startsWith('-') && next !== '-') {
    throw new Error(`Missing value for ${flag}`);
  }
  return next;
}

async function handleRender(args: string[]): Promise<number> {
  let inputPath: string | undefined;
  let outputPath: string | undefined;
  let format: RenderFormat | undefined;
  let maxWidth = 80;
  let themeRaw: string | undefined;
  let title: string | undefined;
  let heightOpt: CardHeightOption = 'auto';
  let maxHeight: number | undefined;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '-o' || arg === '--output') {
      outputPath = takeFlagValue(args, i, arg);
      i++;
    } else if (arg === '-f' || arg === '--format') {
      const v = takeFlagValue(args, i, arg).toLowerCase();
      if (
        v !== 'svg' &&
        v !== 'html' &&
        v !== 'ascii' &&
        v !== 'unicode' &&
        v !== 'kitty' &&
        v !== 'iterm2'
      ) {
        throw new Error(`Unsupported format: ${v}`);
      }
      format = v;
      i++;
    } else if (arg === '-w' || arg === '--width') {
      const n = Number(takeFlagValue(args, i, arg));
      if (!Number.isFinite(n) || n <= 0) throw new Error('Invalid --width value');
      maxWidth = Math.max(32, Math.floor(n));
      i++;
    } else if (arg === '--theme') {
      themeRaw = takeFlagValue(args, i, arg);
      i++;
    } else if (arg === '--title') {
      title = takeFlagValue(args, i, arg);
      i++;
    } else if (arg === '--height') {
      heightOpt = normalizeCardHeight(takeFlagValue(args, i, arg));
      i++;
    } else if (arg === '--max-height') {
      const n = Number(takeFlagValue(args, i, arg));
      if (!Number.isFinite(n) || n <= 0) throw new Error('Invalid --max-height value');
      maxHeight = n;
      i++;
    } else if (arg === '-' || !arg.startsWith('-')) {
      inputPath = arg;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  let source: string;
  if (!inputPath || inputPath === '-') {
    if (process.stdin.isTTY && !inputPath) {
      throw new Error('Provide an input file or pipe Mermaid source via stdin.');
    }
    source = await readAllStdin();
  } else {
    source = fs.readFileSync(path.resolve(inputPath), 'utf8');
  }

  const resolvedFormat: RenderFormat =
    format ?? (outputPath && outputPath.toLowerCase().endsWith('.html') ? 'html' : 'svg');
  const theme = normalizeThemeMode(themeRaw);

  let payload: string;
  if (resolvedFormat === 'ascii' || resolvedFormat === 'unicode') {
    payload = renderAsciiDiagram(source, { mode: resolvedFormat, maxWidth }).text;
  } else if (resolvedFormat === 'kitty' || resolvedFormat === 'iterm2') {
    const rendered = renderDiagram(source, {
      theme,
      standaloneSvg: true,
    });
    const fallback = renderAsciiDiagram(source, { mode: 'unicode', maxWidth });
    const graphic = renderTerminalGraphic(rendered.themedSvg, resolvedFormat, fallback.text);
    if (graphic.fallbackReason) {
      process.stderr.write(`${graphic.fallbackReason}\n`);
    }
    payload = graphic.payload;
  } else {
    const rendered = renderDiagram(source, {
      theme,
      standaloneSvg: resolvedFormat === 'svg',
    });

    payload =
      resolvedFormat === 'html'
        ? buildCardHtml({
            rendered,
            code: source.replace(/\r\n/g, '\n'),
            title: title || (inputPath && inputPath !== '-' ? path.basename(inputPath, path.extname(inputPath)) : 'Mermaid Diagram'),
            theme,
            standalonePage: true,
            height: heightOpt,
            maxHeight,
            sourceHash: hashCode(source),
          })
        : rendered.themedSvg;
  }

  if (outputPath) {
    writeFileAtomic(path.resolve(outputPath), payload);
  } else {
    process.stdout.write(payload);
    if (!payload.endsWith('\n')) process.stdout.write('\n');
  }
  return 0;
}

function escapeWorkflowData(value: string): string {
  return value.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

function escapeWorkflowProperty(value: string): string {
  return escapeWorkflowData(value).replace(/:/g, '%3A').replace(/,/g, '%2C');
}

function formatDiagnosticFilePath(filePath?: string): string {
  if (!filePath) return '<input>';
  const rel = path.relative(process.cwd(), filePath);
  const chosen = rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : filePath;
  return chosen.replace(/\\/g, '/');
}

function handleCheck(args: string[]): number {
  let strictMermaid = false;
  let hasJsonFlag = false;
  let formatFlag: CheckFormat | undefined;
  const targets: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--strict-mermaid') {
      strictMermaid = true;
    } else if (arg === '--json') {
      hasJsonFlag = true;
    } else if (arg === '--format' || arg === '-f') {
      const raw = takeFlagValue(args, i, arg).toLowerCase();
      if (raw !== 'text' && raw !== 'json' && raw !== 'github-actions') {
        throw new Error(`Unsupported check format: ${raw} (expected text, json, or github-actions)`);
      }
      formatFlag = raw;
      i++;
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      targets.push(arg);
    }
  }

  if (hasJsonFlag && formatFlag && formatFlag !== 'json') {
    throw new Error(`Conflicting flags: --json cannot be combined with --format ${formatFlag}`);
  }
  const format: CheckFormat = formatFlag ?? (hasJsonFlag ? 'json' : 'text');

  if (targets.length === 0) targets.push('.');

  const summary = checkDiagramPaths(targets, { strictMermaid });
  if (format === 'json') {
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  } else if (format === 'github-actions') {
    for (const d of summary.diagnostics) {
      const level = d.severity === 'error' ? 'error' : 'warning';
      const file = escapeWorkflowProperty(formatDiagnosticFilePath(d.filePath));
      const title = escapeWorkflowProperty(d.code);
      const message = escapeWorkflowData(d.message);
      process.stdout.write(
        `::${level} file=${file},line=${d.line},col=${d.column},title=${title}::${message}\n`
      );
    }
    process.stdout.write(
      `Checked ${summary.blocksChecked} diagram(s) across ${summary.filesScanned} file(s): ${summary.errorCount} error(s), ${summary.warningCount} warning(s).\n`
    );
  } else {
    for (const d of summary.diagnostics) {
      const loc = `${d.filePath ?? '<input>'}:${d.line}:${d.column}`;
      process.stdout.write(`${loc}: ${d.severity} [${d.code}] ${d.message}\n`);
      if (d.snippet) {
        process.stdout.write(`  ${d.snippet.replace(/\n/g, '\n  ')}\n`);
      }
    }
    process.stdout.write(
      `Checked ${summary.blocksChecked} diagram(s) across ${summary.filesScanned} file(s): ${summary.errorCount} error(s), ${summary.warningCount} warning(s).\n`
    );
  }
  return summary.ok ? 0 : 1;
}

function extractHookFileFromStdin(rawStdin: string): string | undefined {
  const trimmed = rawStdin.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = JSON.parse(trimmed) as {
      tool_input?: { file_path?: unknown };
      file_path?: unknown;
      path?: unknown;
    };
    if (typeof parsed.tool_input?.file_path === 'string' && parsed.tool_input.file_path.trim()) {
      return parsed.tool_input.file_path.trim();
    }
    if (typeof parsed.file_path === 'string' && parsed.file_path.trim()) {
      return parsed.file_path.trim();
    }
    if (typeof parsed.path === 'string' && parsed.path.trim()) {
      return parsed.path.trim();
    }
  } catch {
    // Ignore non-JSON stdin payloads
  }
  return undefined;
}

function validateSingleFileDirect(
  filePath: string,
  strictMermaid: boolean
): { blocksChecked: number; diagnostics: DiagramDiagnostic[] } {
  const raw = fs.readFileSync(filePath, 'utf8');
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.mmd' || ext === '.mermaid') {
    const res = validateDiagram(raw, {
      strictMermaid,
      lineOffset: 1,
      filePath,
    });
    return { blocksChecked: 1, diagnostics: res.diagnostics };
  }

  const diagnostics: DiagramDiagnostic[] = [];
  const { blocks } = extractMermaidBlocks(raw);
  for (const block of blocks) {
    const res = validateDiagram(block.code, {
      strictMermaid,
      lineOffset: block.codeStartLine,
      filePath,
    });
    diagnostics.push(...res.diagnostics);
  }
  return { blocksChecked: blocks.length, diagnostics };
}

async function handleHook(args: string[]): Promise<number> {
  const [sub, ...rest] = args;
  if (sub !== 'post-edit') {
    throw new Error(`Unknown hook subcommand: ${sub ?? '(missing)'} (expected "post-edit")`);
  }

  let strictMermaid = false;
  let json = false;
  let soft = false;
  let targetFile: string | undefined;

  for (const arg of rest) {
    if (arg === '--strict-mermaid') strictMermaid = true;
    else if (arg === '--json') json = true;
    else if (arg === '--soft') soft = true;
    else if (arg.startsWith('-')) throw new Error(`Unknown option: ${arg}`);
    else targetFile = arg;
  }

  if (!targetFile && !process.stdin.isTTY) {
    targetFile = extractHookFileFromStdin(await readAllStdin());
  }

  if (!targetFile) {
    if (json) {
      process.stdout.write(
        `${JSON.stringify({ ok: true, skipped: true, filePath: null, blocksChecked: 0, diagnostics: [] })}\n`
      );
    }
    return 0;
  }

  const absPath = path.resolve(targetFile);
  const ext = path.extname(absPath).toLowerCase();
  if (!DIAGRAM_FILE_EXTS.has(ext) || !fs.existsSync(absPath)) {
    if (json) {
      process.stdout.write(
        `${JSON.stringify({ ok: true, skipped: true, filePath: absPath, blocksChecked: 0, diagnostics: [] })}\n`
      );
    }
    return 0;
  }

  try {
    if (!fs.statSync(absPath).isFile()) {
      if (json) {
        process.stdout.write(
          `${JSON.stringify({ ok: true, skipped: true, filePath: absPath, blocksChecked: 0, diagnostics: [] })}\n`
        );
      }
      return 0;
    }
  } catch {
    return 0;
  }

  const { blocksChecked, diagnostics } = validateSingleFileDirect(absPath, strictMermaid);
  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warningCount = diagnostics.filter((d) => d.severity === 'warning').length;
  const ok = errorCount === 0 && (!strictMermaid || warningCount === 0);

  if (json) {
    process.stdout.write(
      `${JSON.stringify({ ok, skipped: false, filePath: absPath, blocksChecked, diagnostics })}\n`
    );
  } else if (!ok) {
    for (const d of diagnostics) {
      process.stderr.write(`${absPath}:${d.line}:${d.column}: ${d.severity} [${d.code}] ${d.message}\n`);
    }
  }
  return ok || soft ? 0 : 1;
}

function handleMcp(args: string[]): Promise<number> {
  const mcpEntry = path.join(path.dirname(__filename), 'mcp.cjs');
  if (!fs.existsSync(mcpEntry)) {
    return Promise.reject(new Error(`Missing MCP server bundle: ${mcpEntry}`));
  }
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [mcpEntry, ...args], {
      stdio: 'inherit',
    });

    const forwardSigint = () => {
      if (!child.killed) child.kill('SIGINT');
    };
    const forwardSigterm = () => {
      if (!child.killed) child.kill('SIGTERM');
    };
    const cleanup = () => {
      process.removeListener('SIGINT', forwardSigint);
      process.removeListener('SIGTERM', forwardSigterm);
    };

    process.on('SIGINT', forwardSigint);
    process.on('SIGTERM', forwardSigterm);

    child.once('error', (err) => {
      cleanup();
      reject(err);
    });
    child.once('close', (code, signal) => {
      cleanup();
      resolve(code ?? (signal ? 1 : 0));
    });
  });
}

function handleExtract(args: string[]): number {
  let inputFile: string | undefined;
  let outDir = './pele-diagrams';
  let format: 'svg' | 'html' = 'svg';
  let themeRaw: string | undefined;
  let heightOpt: CardHeightOption = 'auto';
  let maxHeight: number | undefined;
  let json = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '-o' || arg === '--out-dir') {
      outDir = takeFlagValue(args, i, arg);
      i++;
    } else if (arg === '-f' || arg === '--format') {
      const v = takeFlagValue(args, i, arg).toLowerCase();
      if (v !== 'svg' && v !== 'html') throw new Error(`Unsupported format: ${v}`);
      format = v;
      i++;
    } else if (arg === '--theme') {
      themeRaw = takeFlagValue(args, i, arg);
      i++;
    } else if (arg === '--height') {
      heightOpt = normalizeCardHeight(takeFlagValue(args, i, arg));
      i++;
    } else if (arg === '--max-height') {
      const n = Number(takeFlagValue(args, i, arg));
      if (!Number.isFinite(n) || n <= 0) throw new Error('Invalid --max-height value');
      maxHeight = n;
      i++;
    } else if (arg === '--json') {
      json = true;
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      inputFile = arg;
    }
  }

  if (!inputFile) throw new Error('extract requires an input Markdown file path.');
  const absInput = path.resolve(inputFile);
  const raw = fs.readFileSync(absInput, 'utf8');
  const { blocks } = extractMermaidBlocks(raw);
  const absOutDir = path.resolve(outDir);
  fs.mkdirSync(absOutDir, { recursive: true });

  const theme = normalizeThemeMode(themeRaw);
  const manifest: Array<{
    index: number;
    title: string;
    diagramType: string;
    width: number;
    height: number;
    codeStartLine: number;
    file: string;
    outputPath: string;
  }> = [];

  for (const block of blocks) {
    const rendered = renderDiagram(block.code, {
      theme,
      standaloneSvg: format === 'svg',
    });
    const num = String(block.index + 1).padStart(2, '0');
    const filename = `${num}-${rendered.type}-${slugify(block.title)}.${format}`;
    const outPath = path.join(absOutDir, filename);
    const content =
      format === 'html'
        ? buildCardHtml({
            rendered,
            code: block.code,
            title: block.title,
            theme,
            standalonePage: true,
            height: heightOpt,
            maxHeight,
            sourceHash: block.blockHash,
          })
        : rendered.themedSvg;
    writeFileAtomic(outPath, content);
    manifest.push({
      index: block.index,
      title: block.title,
      diagramType: rendered.type,
      width: rendered.width,
      height: rendered.height,
      codeStartLine: block.codeStartLine,
      file: filename,
      outputPath: outPath,
    });
  }

  const manifestPath = path.join(absOutDir, 'manifest.json');
  writeFileAtomic(manifestPath, JSON.stringify({ source: absInput, format, count: manifest.length, items: manifest }, null, 2));

  if (json) {
    process.stdout.write(`${JSON.stringify({ ok: true, outDir: absOutDir, manifestPath, items: manifest }, null, 2)}\n`);
  } else {
    process.stdout.write(`Extracted ${manifest.length} diagram(s) to ${absOutDir}\n`);
    for (const item of manifest) {
      process.stdout.write(`  - ${item.file} (${item.diagramType}, line ${item.codeStartLine})\n`);
    }
  }
  return 0;
}

async function handlePreview(args: string[]): Promise<number> {
  let targetPath = process.cwd();
  let port = 0;
  let open = true;
  let watch = true;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--port' || arg === '-p') {
      port = parseInt(takeFlagValue(args, i, arg), 10);
      if (!Number.isFinite(port) || port < 0) throw new Error('Invalid port');
      i++;
    } else if (arg === '--no-open') {
      open = false;
    } else if (arg === '--watch') {
      watch = true;
    } else if (arg === '--no-watch') {
      watch = false;
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      targetPath = arg;
    }
  }

  const handle = await startStandalonePreviewServer({ targetPath, port, watch });
  process.stdout.write(`Pele Studio listening at ${handle.url}\n`);
  if (open) openInDefaultBrowser(handle.url);

  await new Promise<void>((resolve) => {
    const shutdown = () => {
      void handle.close().then(resolve);
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  });
  return 0;
}

function handleUpgradeCards(args: string[]): number {
  let dryRun = false;
  let json = false;
  const explicitTargets: string[] = [];

  for (const arg of args) {
    if (arg === '--dry-run') dryRun = true;
    else if (arg === '--json') json = true;
    else if (arg.startsWith('-')) throw new Error(`Unknown option: ${arg}`);
    else explicitTargets.push(arg);
  }

  let targets: string[];
  if (explicitTargets.length > 0) {
    for (const t of explicitTargets) {
      if (!fs.existsSync(path.resolve(t))) {
        throw new Error(`Path not found: ${t}`);
      }
    }
    targets = explicitTargets;
  } else {
    const defaultBrainDir = path.join(resolveAppDataDir(), 'brain');
    targets = fs.existsSync(defaultBrainDir) ? [defaultBrainDir] : [];
  }

  const summary = upgradeCardArtifacts(targets, { dryRun });
  if (json) {
    process.stdout.write(`${JSON.stringify({ ...summary, dryRun }, null, 2)}\n`);
  } else {
    const verb = dryRun ? 'Would upgrade' : 'Upgraded';
    process.stdout.write(
      `${verb} ${summary.cardsUpgraded} of ${summary.cardsFound} Pele card artifact(s) (${summary.cardsUnchanged} already up to date).\n`
    );
    for (const item of summary.items) {
      if (item.changed) {
        process.stdout.write(`  - ${item.filePath} (${item.diagramType}, height=${item.heightMode})\n`);
      }
    }
    for (const err of summary.errors) {
      process.stderr.write(`  ! ${err.filePath}: ${err.error}\n`);
    }
  }
  return summary.ok ? 0 : 1;
}

async function handleAi(args: string[]): Promise<number> {
  // Strictly lazy-load optional isolated AI CLI bundle (ADR-004); never imported on non-AI paths.
  const aiEntry = path.join(path.dirname(__filename), 'ai-cli.cjs');
  if (!fs.existsSync(aiEntry)) {
    throw new Error(`Missing optional AI CLI bundle: ${aiEntry}`);
  }
  const localRequire = createRequire(__filename);
  const aiMod = localRequire('./ai-cli.cjs') as {
    runAiCommand?: (argv: string[]) => Promise<number>;
    runAiCli?: (argv: string[]) => Promise<number>;
  };
  const runner = aiMod.runAiCommand ?? aiMod.runAiCli;
  if (typeof runner !== 'function') {
    throw new Error('Invalid ai-cli.cjs bundle: missing runAiCommand export.');
  }
  return runner(args);
}

export async function runCli(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === '-h' || cmd === '--help' || cmd === 'help') {
    printHelp();
    return 0;
  }
  if (cmd === '-v' || cmd === '--version' || cmd === 'version') {
    process.stdout.write(`pele-diagrams ${VERSION}\n`);
    return 0;
  }
  if (cmd === 'render') return handleRender(rest);
  if (cmd === 'check') return handleCheck(rest);
  if (cmd === 'hook') return handleHook(rest);
  if (cmd === 'mcp') return handleMcp(rest);
  if (cmd === 'extract') return handleExtract(rest);
  if (cmd === 'upgrade-cards') return handleUpgradeCards(rest);
  if (cmd === 'preview') return handlePreview(rest);
  if (cmd === 'ai') return handleAi(rest);

  throw new Error(`Unknown command: ${cmd}. Run "pele-diagrams --help" for usage.`);
}

runCli(process.argv.slice(2))
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err) => {
    console.error(`pele-diagrams error: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  });
