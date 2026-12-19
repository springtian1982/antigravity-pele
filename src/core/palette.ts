export type ThemeMode =
  | 'flexoki'
  | 'flexoki-light'
  | 'flexoki-dark'
  | 'gov'
  | 'gov-light'
  | 'gov-dark'
  | 'github'
  | 'github-light'
  | 'github-dark'
  | 'print-mono'
  | 'host';

export const FLEXOKI_LIGHT: Record<string, string> = {
  '--pele-bg': '#fffcf0',
  '--pele-fg': '#100f0f',
  '--pele-muted': '#6f6e69',
  '--pele-line': '#100f0f',
  '--pele-surface': '#f2f0e5',
  '--pele-surface-alt': '#e6e4d9',
  '--pele-border': '#cecdc3',
  '--pele-accent': '#205ea6',
  '--pele-critical': '#af3029',
  '--pele-error': '#af3029',
  '--pele-fg-on-dark': '#fffcf0',
  '--pele-fg-on-light': '#100f0f',
  '--pele-radius': '6px',
  '--pele-series-1': '#205ea6',
  '--pele-series-2': '#24837b',
  '--pele-series-3': '#66800b',
  '--pele-series-4': '#ad8301',
  '--pele-series-5': '#bc5215',
  '--pele-series-6': '#af3029',
  '--pele-series-7': '#5e409d',
  '--pele-series-8': '#a02f6f',
};

export const FLEXOKI_DARK: Record<string, string> = {
  '--pele-bg': '#100f0f',
  '--pele-fg': '#cecdc3',
  '--pele-muted': '#878580',
  '--pele-line': '#cecdc3',
  '--pele-surface': '#1c1b1a',
  '--pele-surface-alt': '#282726',
  '--pele-border': '#403e3c',
  '--pele-accent': '#4385be',
  '--pele-critical': '#d14d41',
  '--pele-error': '#d14d41',
  '--pele-fg-on-dark': '#fffcf0',
  '--pele-fg-on-light': '#100f0f',
  '--pele-radius': '6px',
  '--pele-series-1': '#4385be',
  '--pele-series-2': '#3aa99f',
  '--pele-series-3': '#879a39',
  '--pele-series-4': '#d0a215',
  '--pele-series-5': '#da702c',
  '--pele-series-6': '#d14d41',
  '--pele-series-7': '#8b7ec8',
  '--pele-series-8': '#ce5d97',
};

export const GOV_LIGHT: Record<string, string> = {
  '--pele-bg': '#ffffff',
  '--pele-fg': '#0f2744',
  '--pele-muted': '#415a77',
  '--pele-line': '#1e4e8c',
  '--pele-surface': '#f0f6ff',
  '--pele-surface-alt': '#e0ecff',
  '--pele-border': '#6488b8',
  '--pele-accent': '#0f5ec7',
  '--pele-critical': '#c92a2a',
  '--pele-error': '#c92a2a',
  '--pele-fg-on-dark': '#ffffff',
  '--pele-fg-on-light': '#0f2744',
  '--pele-radius': '4px',
  '--pele-series-1': '#0f5ec7',
  '--pele-series-2': '#0d9488',
  '--pele-series-3': '#15803d',
  '--pele-series-4': '#0284c7',
  '--pele-series-5': '#b45309',
  '--pele-series-6': '#c92a2a',
  '--pele-series-7': '#4338ca',
  '--pele-series-8': '#0f766e',
};

export const GOV_DARK: Record<string, string> = {
  '--pele-bg': '#0b1526',
  '--pele-fg': '#e6f0ff',
  '--pele-muted': '#94afd3',
  '--pele-line': '#7cb3ff',
  '--pele-surface': '#13233d',
  '--pele-surface-alt': '#1c3257',
  '--pele-border': '#4772ad',
  '--pele-accent': '#2f7de1',
  '--pele-critical': '#f87171',
  '--pele-error': '#f87171',
  '--pele-fg-on-dark': '#ffffff',
  '--pele-fg-on-light': '#0f2744',
  '--pele-radius': '4px',
  '--pele-series-1': '#529bff',
  '--pele-series-2': '#2dd4bf',
  '--pele-series-3': '#4ade80',
  '--pele-series-4': '#38bdf8',
  '--pele-series-5': '#fbbf24',
  '--pele-series-6': '#f87171',
  '--pele-series-7': '#818cf8',
  '--pele-series-8': '#34d399',
};

export const GITHUB_LIGHT: Record<string, string> = {
  '--pele-bg': '#ffffff',
  '--pele-fg': '#1f2328',
  '--pele-muted': '#59636e',
  '--pele-line': '#59636e',
  '--pele-surface': '#f6f8fa',
  '--pele-surface-alt': '#eaeef2',
  '--pele-border': '#d1d9e0',
  '--pele-accent': '#0969da',
  '--pele-critical': '#cf222e',
  '--pele-error': '#cf222e',
  '--pele-fg-on-dark': '#ffffff',
  '--pele-fg-on-light': '#1f2328',
  '--pele-radius': '6px',
  '--pele-series-1': '#0969da',
  '--pele-series-2': '#1a7f37',
  '--pele-series-3': '#9a6700',
  '--pele-series-4': '#bc4c00',
  '--pele-series-5': '#cf222e',
  '--pele-series-6': '#8250df',
  '--pele-series-7': '#bf3989',
  '--pele-series-8': '#0a7f78',
};

export const GITHUB_DARK: Record<string, string> = {
  '--pele-bg': '#0d1117',
  '--pele-fg': '#f0f6fc',
  '--pele-muted': '#9198a1',
  '--pele-line': '#9198a1',
  '--pele-surface': '#151b23',
  '--pele-surface-alt': '#212830',
  '--pele-border': '#3d444d',
  '--pele-accent': '#4493f8',
  '--pele-critical': '#f85149',
  '--pele-error': '#f85149',
  '--pele-fg-on-dark': '#f0f6fc',
  '--pele-fg-on-light': '#0d1117',
  '--pele-radius': '6px',
  '--pele-series-1': '#4493f8',
  '--pele-series-2': '#3fb950',
  '--pele-series-3': '#d29922',
  '--pele-series-4': '#f0883e',
  '--pele-series-5': '#f85149',
  '--pele-series-6': '#ab7df8',
  '--pele-series-7': '#db61a2',
  '--pele-series-8': '#39c5cf',
};

export const PRINT_MONO: Record<string, string> = {
  '--pele-bg': '#ffffff',
  '--pele-fg': '#000000',
  '--pele-muted': '#404040',
  '--pele-line': '#000000',
  '--pele-surface': '#f5f5f5',
  '--pele-surface-alt': '#e5e5e5',
  '--pele-border': '#262626',
  '--pele-accent': '#000000',
  '--pele-critical': '#000000',
  '--pele-error': '#000000',
  '--pele-fg-on-dark': '#ffffff',
  '--pele-fg-on-light': '#000000',
  '--pele-radius': '2px',
  '--pele-series-1': '#111111',
  '--pele-series-2': '#333333',
  '--pele-series-3': '#525252',
  '--pele-series-4': '#6b6b6b',
  '--pele-series-5': '#808080',
  '--pele-series-6': '#949494',
  '--pele-series-7': '#adadad',
  '--pele-series-8': '#c4c4c4',
};

export const HOST_BRIDGE_VARS: Record<string, string> = {
  '--pele-bg': 'var(--color-background-primary, var(--card, #fffcf0))',
  '--pele-fg': 'var(--color-text-primary, var(--foreground, #100f0f))',
  '--pele-muted': 'var(--color-text-secondary, var(--muted-foreground, #6f6e69))',
  '--pele-line': 'var(--color-text-primary, var(--foreground, #100f0f))',
  '--pele-surface': 'var(--color-background-secondary, var(--secondary, #f2f0e5))',
  '--pele-surface-alt': 'var(--color-background-tertiary, var(--background, #e6e4d9))',
  '--pele-border': 'var(--color-border-primary, var(--border, #cecdc3))',
  '--pele-accent': 'var(--color-ring-primary, var(--primary, #205ea6))',
  '--pele-critical': 'var(--color-text-danger, var(--destructive, #af3029))',
  '--pele-error': 'var(--color-text-danger, var(--destructive, #af3029))',
  '--pele-fg-on-dark': '#fffcf0',
  '--pele-fg-on-light': '#100f0f',
  '--pele-radius': '6px',
  '--pele-font': 'var(--font-sans, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif)',
  '--pele-series-1': '#205ea6',
  '--pele-series-2': '#24837b',
  '--pele-series-3': '#66800b',
  '--pele-series-4': '#ad8301',
  '--pele-series-5': '#bc5215',
  '--pele-series-6': '#af3029',
  '--pele-series-7': '#5e409d',
  '--pele-series-8': '#a02f6f',
};

export function normalizeThemeMode(raw?: string): ThemeMode {
  const normalized = raw?.trim().toLowerCase();
  if (normalized === 'flexoki-light' || normalized === 'light') return 'flexoki-light';
  if (normalized === 'flexoki-dark' || normalized === 'dark') return 'flexoki-dark';
  if (
    normalized === 'gov' ||
    normalized === 'government' ||
    normalized === 'gov-auto' ||
    normalized === 'civic'
  ) {
    return 'gov';
  }
  if (normalized === 'gov-light' || normalized === 'government-light' || normalized === 'civic-light') {
    return 'gov-light';
  }
  if (normalized === 'gov-dark' || normalized === 'government-dark' || normalized === 'civic-dark') {
    return 'gov-dark';
  }
  if (
    normalized === 'github' ||
    normalized === 'gh' ||
    normalized === 'primer' ||
    normalized === 'github-auto'
  ) {
    return 'github';
  }
  if (normalized === 'github-light' || normalized === 'gh-light' || normalized === 'primer-light') {
    return 'github-light';
  }
  if (normalized === 'github-dark' || normalized === 'gh-dark' || normalized === 'primer-dark') {
    return 'github-dark';
  }
  if (
    normalized === 'print-mono' ||
    normalized === 'print' ||
    normalized === 'mono' ||
    normalized === 'grayscale' ||
    normalized === 'bw'
  ) {
    return 'print-mono';
  }
  if (normalized === 'host') return 'host';
  return 'flexoki';
}

export function getFixedSchemeForTheme(mode?: string): 'light' | 'dark' | null {
  const normalized = mode?.trim().toLowerCase();
  if (
    normalized === 'flexoki-light' ||
    normalized === 'gov-light' ||
    normalized === 'github-light' ||
    normalized === 'print-mono' ||
    normalized === 'light'
  ) {
    return 'light';
  }
  if (
    normalized === 'flexoki-dark' ||
    normalized === 'gov-dark' ||
    normalized === 'github-dark' ||
    normalized === 'dark'
  ) {
    return 'dark';
  }
  return null;
}

function formatDeclBlock(vars: Record<string, string>): string {
  return Object.entries(vars)
    .map(([k, v]) => `  ${k}: ${v};`)
    .join('\n');
}

function formatSeriesDeclBlock(vars: Record<string, string>, indent = '    '): string {
  return Array.from({ length: 8 }, (_, idx) => {
    const key = `--pele-series-${idx + 1}`;
    return `${indent}${key}: ${vars[key]};`;
  }).join('\n');
}

function buildPrintMonoDashCss(selector: string): string {
  return [
    `${selector} .pele-series:nth-of-type(2) path,`,
    `${selector} .pele-line:nth-of-type(2) path { stroke-dasharray: 6 3; }`,
    `${selector} .pele-series:nth-of-type(3) path,`,
    `${selector} .pele-line:nth-of-type(3) path { stroke-dasharray: 2 3; }`,
    `${selector} .pele-series:nth-of-type(4) path,`,
    `${selector} .pele-line:nth-of-type(4) path { stroke-dasharray: 8 3 2 3; }`,
    `${selector} .pele-edge:nth-of-type(2n) path:not(.pele-marker) { stroke-dasharray: 6 3; }`,
  ].join('\n');
}

function buildAutoThemeCss(
  selector: string,
  lightVars: Record<string, string>,
  darkVars: Record<string, string>
): string {
  return [
    `${selector} {\n${formatDeclBlock(lightVars)}\n}`,
    `@media (prefers-color-scheme: dark) {\n  ${selector}:not([data-resolved-theme="light"]) {\n${formatDeclBlock(darkVars)}\n  }\n}`,
    `:root.dark ${selector}:not([data-resolved-theme="light"]),\n${selector}[data-resolved-theme="dark"] {\n${formatDeclBlock(darkVars)}\n}`,
    `:root.light ${selector}:not([data-resolved-theme="dark"]),\n${selector}[data-resolved-theme="light"] {\n${formatDeclBlock(lightVars)}\n}`,
  ].join('\n');
}

/**
 * Generates CSS variable rules scoped to `selector` without touching `:root`
 * host tokens. Supports automatic system/host switching plus explicit
 * `data-resolved-theme="light|dark"` overrides across all 5 theme families.
 */
export function buildThemeCss(selector: string, mode: ThemeMode = 'flexoki'): string {
  if (mode === 'flexoki-light') {
    return `${selector} {\n${formatDeclBlock(FLEXOKI_LIGHT)}\n}`;
  }
  if (mode === 'flexoki-dark') {
    return `${selector} {\n${formatDeclBlock(FLEXOKI_DARK)}\n}`;
  }
  if (mode === 'gov-light') {
    return `${selector} {\n${formatDeclBlock(GOV_LIGHT)}\n}`;
  }
  if (mode === 'gov-dark') {
    return `${selector} {\n${formatDeclBlock(GOV_DARK)}\n}`;
  }
  if (mode === 'gov') {
    return buildAutoThemeCss(selector, GOV_LIGHT, GOV_DARK);
  }
  if (mode === 'github-light') {
    return `${selector} {\n${formatDeclBlock(GITHUB_LIGHT)}\n}`;
  }
  if (mode === 'github-dark') {
    return `${selector} {\n${formatDeclBlock(GITHUB_DARK)}\n}`;
  }
  if (mode === 'github') {
    return buildAutoThemeCss(selector, GITHUB_LIGHT, GITHUB_DARK);
  }
  if (mode === 'print-mono') {
    return [
      `${selector} {\n${formatDeclBlock(PRINT_MONO)}\n}`,
      buildPrintMonoDashCss(selector),
    ].join('\n');
  }
  if (mode === 'host') {
    return [
      `${selector} {\n${formatDeclBlock(HOST_BRIDGE_VARS)}\n}`,
      `@media (prefers-color-scheme: dark) {\n  ${selector} {\n${formatSeriesDeclBlock(FLEXOKI_DARK)}\n  }\n}`,
    ].join('\n');
  }

  return buildAutoThemeCss(selector, FLEXOKI_LIGHT, FLEXOKI_DARK);
}

/**
 * Generates multi-theme CSS rules scoped to `selector[data-theme-mode="..."]`
 * so interactive HTML cards and Pele Studio can switch between Flexoki,
 * Government Clean, GitHub Primer, Print Mono, and Host palettes dynamically
 * on the client without FOUC or writing to host `:root`.
 */
export function buildInteractiveThemeCss(selector: string): string {
  const printSelector = `${selector}[data-theme-mode="print-mono"]`;
  return [
    `${selector} {\n  color-scheme: light dark;\n${formatDeclBlock(FLEXOKI_LIGHT)}\n}`,
    `@media (prefers-color-scheme: dark) {\n  ${selector}:not([data-theme-mode]):not([data-resolved-theme="light"]),\n  ${selector}[data-theme-mode="flexoki"]:not([data-resolved-theme="light"]) {\n${formatDeclBlock(FLEXOKI_DARK)}\n  }\n}`,
    `:root.dark ${selector}:not([data-theme-mode]):not([data-resolved-theme="light"]),\n:root.dark ${selector}[data-theme-mode="flexoki"]:not([data-resolved-theme="light"]),\n${selector}[data-theme-mode="flexoki"][data-resolved-theme="dark"] {\n${formatDeclBlock(FLEXOKI_DARK)}\n}`,
    `:root.light ${selector}:not([data-theme-mode]):not([data-resolved-theme="dark"]),\n:root.light ${selector}[data-theme-mode="flexoki"]:not([data-resolved-theme="dark"]),\n${selector}[data-theme-mode="flexoki"][data-resolved-theme="light"] {\n${formatDeclBlock(FLEXOKI_LIGHT)}\n}`,
    `${selector}[data-theme-mode="flexoki-light"] {\n  color-scheme: light;\n${formatDeclBlock(FLEXOKI_LIGHT)}\n}`,
    `${selector}[data-theme-mode="flexoki-dark"] {\n  color-scheme: dark;\n${formatDeclBlock(FLEXOKI_DARK)}\n}`,
    `${selector}[data-theme-mode="gov"] {\n  color-scheme: light dark;\n${formatDeclBlock(GOV_LIGHT)}\n}`,
    `@media (prefers-color-scheme: dark) {\n  ${selector}[data-theme-mode="gov"]:not([data-resolved-theme="light"]) {\n${formatDeclBlock(GOV_DARK)}\n  }\n}`,
    `:root.dark ${selector}[data-theme-mode="gov"]:not([data-resolved-theme="light"]),\n${selector}[data-theme-mode="gov"][data-resolved-theme="dark"] {\n${formatDeclBlock(GOV_DARK)}\n}`,
    `:root.light ${selector}[data-theme-mode="gov"]:not([data-resolved-theme="dark"]),\n${selector}[data-theme-mode="gov"][data-resolved-theme="light"] {\n${formatDeclBlock(GOV_LIGHT)}\n}`,
    `${selector}[data-theme-mode="gov-light"] {\n  color-scheme: light;\n${formatDeclBlock(GOV_LIGHT)}\n}`,
    `${selector}[data-theme-mode="gov-dark"] {\n  color-scheme: dark;\n${formatDeclBlock(GOV_DARK)}\n}`,
    `${selector}[data-theme-mode="github"] {\n  color-scheme: light dark;\n${formatDeclBlock(GITHUB_LIGHT)}\n}`,
    `@media (prefers-color-scheme: dark) {\n  ${selector}[data-theme-mode="github"]:not([data-resolved-theme="light"]) {\n${formatDeclBlock(GITHUB_DARK)}\n  }\n}`,
    `:root.dark ${selector}[data-theme-mode="github"]:not([data-resolved-theme="light"]),\n${selector}[data-theme-mode="github"][data-resolved-theme="dark"] {\n${formatDeclBlock(GITHUB_DARK)}\n}`,
    `:root.light ${selector}[data-theme-mode="github"]:not([data-resolved-theme="dark"]),\n${selector}[data-theme-mode="github"][data-resolved-theme="light"] {\n${formatDeclBlock(GITHUB_LIGHT)}\n}`,
    `${selector}[data-theme-mode="github-light"] {\n  color-scheme: light;\n${formatDeclBlock(GITHUB_LIGHT)}\n}`,
    `${selector}[data-theme-mode="github-dark"] {\n  color-scheme: dark;\n${formatDeclBlock(GITHUB_DARK)}\n}`,
    `${printSelector} {\n  color-scheme: light;\n${formatDeclBlock(PRINT_MONO)}\n}`,
    buildPrintMonoDashCss(printSelector),
    `${selector}[data-theme-mode="host"] {\n  color-scheme: light dark;\n${formatDeclBlock(HOST_BRIDGE_VARS)}\n}`,
    `@media (prefers-color-scheme: dark) {\n  ${selector}[data-theme-mode="host"]:not([data-resolved-theme="light"]) {\n${formatSeriesDeclBlock(FLEXOKI_DARK)}\n  }\n}`,
    `:root.dark ${selector}[data-theme-mode="host"]:not([data-resolved-theme="light"]),\n${selector}[data-theme-mode="host"][data-resolved-theme="dark"] {\n${formatSeriesDeclBlock(FLEXOKI_DARK, '  ')}\n}`,
  ].join('\n');
}

/**
 * Injects an adaptive `<style>` block directly into a standalone SVG document
 * so it renders with rounded background and crisp contrast in both light and
 * dark Markdown artifact viewers.
 */
export function injectStandaloneSvgTheme(svg: string, mode: ThemeMode = 'flexoki'): string {
  const css = [
    buildThemeCss('svg.pele', mode),
    'svg.pele { background-color: var(--pele-bg); border-radius: 8px; }',
  ].join('\n');
  const styleTag = `<style>${css}</style>`;
  const openTagEnd = svg.indexOf('>');
  if (openTagEnd === -1) return svg;
  return `${svg.slice(0, openTagEnd + 1)}${styleTag}${svg.slice(openTagEnd + 1)}`;
}
