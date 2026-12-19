import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const requireUi = process.argv.includes('--require-ui');

const OWN_LICENSE_BANNER =
  '/*! pele-diagrams | SPDX-License-Identifier: MIT | Copyright (c) 2026 springtian <springtian@gmail.com> */';

const BUNDLE_LICENSE_LINES = [
  'pele-diagrams (https://github.com/springtian1982/antigravity-pele)',
  'SPDX-License-Identifier: MIT',
  'Copyright (c) 2026 springtian <springtian@gmail.com>',
  'Bundles pele v1.13.0 — Copyright (c) 2026 kepano (MIT) & Lucide Icons (ISC).',
  'See LICENSE and THIRD_PARTY_NOTICES.md for full license texts.',
];

const UI_CARD_LICENSE_LINES = [
  'pele-diagrams (https://github.com/springtian1982/antigravity-pele)',
  'SPDX-License-Identifier: MIT',
  'Copyright (c) 2026 springtian <springtian@gmail.com>',
  'Bundles @modelcontextprotocol/ext-apps v2.2.0 (MIT / Apache-2.0), @modelcontextprotocol/client & core (Apache-2.0), @standard-schema/spec (MIT), and zod v4 (MIT).',
  'See LICENSE and THIRD_PARTY_NOTICES.md for full license texts.',
];

const UI_PELE_LICENSE_LINES = [
  'pele-diagrams (https://github.com/springtian1982/antigravity-pele)',
  'SPDX-License-Identifier: MIT',
  'Copyright (c) 2026 springtian <springtian@gmail.com>',
  'Bundles pele v1.13.0 — Copyright (c) 2026 kepano (MIT) & Lucide Icons (ISC).',
  'Bundles @modelcontextprotocol/ext-apps v2.2.0 (MIT / Apache-2.0), @modelcontextprotocol/client & core (Apache-2.0), @standard-schema/spec (MIT), and zod v4 (MIT).',
  'See LICENSE and THIRD_PARTY_NOTICES.md for full license texts.',
];

function toJsBanner(lines) {
  return ['/*!', ...lines.map((line) => ` * ${line}`), ' */'].join('\n');
}

function toHtmlComment(lines) {
  return ['<!--', ...lines.map((line) => `  ${line}`), '-->'].join('\n');
}

const BUNDLE_LICENSE_BANNER = toJsBanner(BUNDLE_LICENSE_LINES);

const UI_APPS = [
  {
    name: 'card',
    template: 'card.html',
    css: 'card.css',
    entry: 'card-app.ts',
    out: 'card.html',
    licenseLines: UI_CARD_LICENSE_LINES,
    maxRawBytes: 358_400, // 350 KiB (ADR-009)
    maxGzipBytes: 102_400, // 100 KiB gzipped (ADR-009)
  },
  {
    name: 'studio',
    template: 'studio.html',
    css: 'studio.css',
    entry: 'studio-app.ts',
    out: 'studio.html',
    licenseLines: UI_PELE_LICENSE_LINES,
    maxRawBytes: 1_887_436, // 1.8 MiB
  },
  {
    name: 'file-viewer',
    template: 'file-viewer.html',
    css: 'file-viewer.css',
    entry: 'file-viewer-app.ts',
    out: 'file-viewer.html',
    licenseLines: UI_PELE_LICENSE_LINES,
    maxRawBytes: 1_887_436, // 1.8 MiB
  },
];

async function buildUiApps() {
  const appsRoot = path.join(rootDir, 'src', 'apps');
  const uiOutDir = path.join(rootDir, 'dist', 'ui');
  fs.mkdirSync(uiOutDir, { recursive: true });

  const tokensCssPath = path.join(appsRoot, 'styles', 'tokens.css');
  if (!fs.existsSync(tokensCssPath)) {
    throw new Error(`Missing shared UI stylesheet: ${tokensCssPath}`);
  }
  const tokensCss = fs.readFileSync(tokensCssPath, 'utf8');

  const summaries = [];
  for (const app of UI_APPS) {
    const templatePath = path.join(appsRoot, 'templates', app.template);
    const appCssPath = path.join(appsRoot, 'styles', app.css);
    const entryPath = path.join(appsRoot, app.entry);
    for (const reqPath of [templatePath, appCssPath, entryPath]) {
      if (!fs.existsSync(reqPath)) {
        throw new Error(`Missing MCP App source file for "${app.name}": ${reqPath}`);
      }
    }

    const template = fs.readFileSync(templatePath, 'utf8');
    if (!template.includes('<!-- __PELE_CSS__ -->') || !template.includes('<!-- __PELE_JS__ -->')) {
      throw new Error(`Template ${app.template} must contain <!-- __PELE_CSS__ --> and <!-- __PELE_JS__ --> slots.`);
    }

    const combinedCss = `${tokensCss}\n${fs.readFileSync(appCssPath, 'utf8')}`;
    const cssRes = await esbuild.transform(combinedCss, {
      loader: 'css',
      minify: true,
    });
    const safeCss = cssRes.code.replace(/<\/style/gi, '<\\/style');
    const cssTag = `<style>${safeCss}</style>`;

    const jsRes = await esbuild.build({
      entryPoints: [entryPath],
      bundle: true,
      write: false,
      platform: 'browser',
      format: 'iife',
      target: 'es2022',
      minify: true,
      legalComments: 'inline',
      banner: { js: toJsBanner(app.licenseLines) },
      logOverride: { 'empty-import-meta': 'silent' },
    });
    const safeJs = jsRes.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
    const jsTag = `<script>${safeJs}</script>`;

    // Always use replacer functions so `$'`, `$&`, `$$` inside bundled ext-apps are never expanded.
    let html = template
      .replace('<!-- __PELE_CSS__ -->', () => cssTag)
      .replace('<!-- __PELE_JS__ -->', () => jsTag);

    if (html.includes('__PELE_CSS__') || html.includes('__PELE_JS__')) {
      throw new Error(`Unreplaced injection slot remained in ${app.out}.`);
    }

    // Place SPDX comment after DOCTYPE to preserve HTML5 standards mode.
    const htmlComment = toHtmlComment(app.licenseLines);
    html = html.replace(/^<!DOCTYPE html>\s*/i, (match) => `${match}${htmlComment}\n`);

    const outPath = path.join(uiOutDir, app.out);
    fs.writeFileSync(outPath, html, 'utf8');

    const rawBytes = Buffer.byteLength(html, 'utf8');
    const gzipBytes = zlib.gzipSync(html).length;
    if (rawBytes > app.maxRawBytes) {
      throw new Error(
        `dist/ui/${app.out} exceeded raw size budget: ${rawBytes} B > ${app.maxRawBytes} B`
      );
    }
    if (app.maxGzipBytes !== undefined && gzipBytes > app.maxGzipBytes) {
      throw new Error(
        `dist/ui/${app.out} exceeded gzip size budget: ${gzipBytes} B > ${app.maxGzipBytes} B`
      );
    }
    summaries.push(`${app.out} (${rawBytes} B raw, ${gzipBytes} B gzip)`);
  }

  if (requireUi) {
    for (const app of UI_APPS) {
      const outPath = path.join(uiOutDir, app.out);
      if (!fs.existsSync(outPath) || fs.statSync(outPath).size === 0) {
        throw new Error(`--require-ui check failed: missing or empty ${outPath}`);
      }
    }
  }

  return summaries;
}

async function buildAll() {
  fs.mkdirSync(path.join(rootDir, 'dist'), { recursive: true });
  fs.mkdirSync(path.join(rootDir, 'sidecars', 'pele_studio', 'dist'), { recursive: true });

  // 1. Build inline card client runtime into memory (~7KB)
  const cardRuntimeRes = await esbuild.build({
    entryPoints: [path.join(rootDir, 'src', 'card', 'runtime.ts')],
    bundle: true,
    write: false,
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
    minify: true,
    legalComments: 'inline',
    banner: { js: OWN_LICENSE_BANNER },
  });
  const cardRuntimeCode = cardRuntimeRes.outputFiles[0].text;
  fs.writeFileSync(path.join(rootDir, 'dist', 'card-runtime.js'), cardRuntimeCode, 'utf8');

  const commonDefine = {
    __CARD_RUNTIME_CODE__: JSON.stringify(cardRuntimeCode),
  };

  // 2. CLI bundle
  const cliOut = path.join(rootDir, 'dist', 'cli.cjs');
  await esbuild.build({
    entryPoints: [path.join(rootDir, 'src', 'cli', 'index.ts')],
    bundle: true,
    outfile: cliOut,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    legalComments: 'inline',
    banner: { js: `#!/usr/bin/env node\n${BUNDLE_LICENSE_BANNER}` },
    define: commonDefine,
    logOverride: { 'empty-import-meta': 'silent' },
  });
  fs.chmodSync(cliOut, 0o755);

  for (const shimName of ['pele-diagrams', 'agy-pele']) {
    const binShim = path.join(rootDir, 'bin', shimName);
    if (fs.existsSync(binShim)) fs.chmodSync(binShim, 0o755);
  }

  // 3. MCP hot-reloading router + worker bundle
  await esbuild.build({
    entryPoints: [path.join(rootDir, 'src', 'mcp', 'index.ts')],
    bundle: true,
    outfile: path.join(rootDir, 'dist', 'mcp.cjs'),
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    legalComments: 'inline',
    banner: { js: OWN_LICENSE_BANNER },
  });

  await esbuild.build({
    entryPoints: [path.join(rootDir, 'src', 'mcp', 'worker.ts')],
    bundle: true,
    outfile: path.join(rootDir, 'dist', 'mcp-worker.cjs'),
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    legalComments: 'inline',
    banner: { js: BUNDLE_LICENSE_BANNER },
    define: commonDefine,
  });

  // 4. Single-file SEP-1865 MCP Apps UI bundles (dist/ui/*.html)
  const uiSummaries = await buildUiApps();

  // 5. Legacy sidecar backend bundle (retained until Wave 4 / P5 per ADR-006)
  await esbuild.build({
    entryPoints: [path.join(rootDir, 'src', 'sidecar', 'server.ts')],
    bundle: true,
    outfile: path.join(rootDir, 'sidecars', 'pele_studio', 'dist', 'server.mjs'),
    platform: 'node',
    format: 'esm',
    target: 'node20',
    external: ['sidecar_sdk'],
    legalComments: 'inline',
    banner: {
      js: `${BUNDLE_LICENSE_BANNER}\nimport { createRequire as __peleCreateRequire } from "node:module"; const require = __peleCreateRequire(import.meta.url);`,
    },
    define: commonDefine,
  });

  // 6. Legacy sidecar UI frontend bundle (retained until Wave 4 / P5 per ADR-006)
  await esbuild.build({
    entryPoints: [path.join(rootDir, 'src', 'sidecar', 'ui-client.ts')],
    bundle: true,
    outfile: path.join(rootDir, 'sidecars', 'pele_studio', 'dist', 'ui.js'),
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
    minify: true,
    legalComments: 'inline',
    banner: { js: BUNDLE_LICENSE_BANNER },
  });

  console.log(`Built pele-diagrams artifacts successfully. UI: ${uiSummaries.join(', ')}`);
}

buildAll().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
