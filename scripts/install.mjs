import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const pluginName = 'pele-diagrams';
const legacyPluginName = 'antigravity-pele';
const pluginsRoot = path.join(os.homedir(), '.gemini', 'config', 'plugins');
const pluginDest = path.join(pluginsRoot, pluginName);
const legacyPluginDest = path.join(pluginsRoot, legacyPluginName);
const cleanupLegacy = process.argv.includes('--cleanup-legacy');

const COPY_FILES = [
  'plugin.json',
  'mcp_config.json',
  'package.json',
  'README.md',
  'LICENSE',
  'THIRD_PARTY_NOTICES.md',
];

const COPY_DIRS = [
  '.antigravity-plugin',
  'agents',
  'assets',
  'rules',
  'skills',
  'templates',
  'dist',
  'bin',
];

const LAUNCHER_NAMES = ['pele-diagrams', 'agy-pele'];

function copyFileAtomic(src, dst, mode) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  const tmp = `${dst}.pele-tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    fs.copyFileSync(src, tmp);
    if (mode !== undefined) {
      fs.chmodSync(tmp, mode);
    }
    fs.renameSync(tmp, dst);
  } finally {
    try {
      if (fs.existsSync(tmp)) fs.rmSync(tmp, { force: true });
    } catch {
      // Ignore temp cleanup failure
    }
  }
}

function copyRecursive(src, dst) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dst, entry));
    }
    return;
  }
  copyFileAtomic(src, dst, stat.mode & 0o777);
}

function removeLauncherFile(filePath, label) {
  if (fs.existsSync(filePath) || fs.lstatSync(filePath, { throwIfNoEntry: false })) {
    fs.rmSync(filePath, { force: true });
    console.log(`Removed ${label}: ${filePath}`);
  }
}

function uninstall() {
  if (fs.existsSync(pluginDest)) {
    fs.rmSync(pluginDest, { recursive: true, force: true });
    console.log(`Removed plugin directory: ${pluginDest}`);
  }
  if (cleanupLegacy && fs.existsSync(legacyPluginDest)) {
    fs.rmSync(legacyPluginDest, { recursive: true, force: true });
    console.log(`Removed legacy plugin directory: ${legacyPluginDest}`);
  } else if (fs.existsSync(legacyPluginDest)) {
    console.log(
      `Notice: legacy plugin directory still exists at ${legacyPluginDest}. Pass --cleanup-legacy to remove it.`
    );
  }

  const localBin = path.join(os.homedir(), '.local', 'bin');
  for (const base of LAUNCHER_NAMES) {
    for (const ext of ['', '.cmd', '.ps1']) {
      removeLauncherFile(path.join(localBin, `${base}${ext}`), 'CLI launcher');
    }
  }
  if (process.platform === 'win32' && process.env.APPDATA) {
    const npmBin = path.join(process.env.APPDATA, 'npm');
    for (const base of LAUNCHER_NAMES) {
      for (const ext of ['.cmd', '.ps1']) {
        removeLauncherFile(path.join(npmBin, `${base}${ext}`), 'Windows npm launcher');
      }
    }
  }
}

function buildWindowsCmd(installedCli, label) {
  return [
    '@echo off',
    'setlocal',
    `set "CLI_ENTRY=${installedCli}"`,
    'if not defined NODE_USE_ENV_PROXY (',
    '  if defined HTTPS_PROXY set "NODE_USE_ENV_PROXY=1"',
    '  if defined HTTP_PROXY set "NODE_USE_ENV_PROXY=1"',
    '  if defined https_proxy set "NODE_USE_ENV_PROXY=1"',
    '  if defined http_proxy set "NODE_USE_ENV_PROXY=1"',
    '  if defined ALL_PROXY set "NODE_USE_ENV_PROXY=1"',
    '  if defined all_proxy set "NODE_USE_ENV_PROXY=1"',
    ')',
    'where node >nul 2>nul && (node "%CLI_ENTRY%" %* & exit /b %ERRORLEVEL%)',
    'where agy-node >nul 2>nul && (agy-node "%CLI_ENTRY%" %* & exit /b %ERRORLEVEL%)',
    'if exist "%APPDATA%\\Antigravity\\bin\\agy-node.exe" ("%APPDATA%\\Antigravity\\bin\\agy-node.exe" "%CLI_ENTRY%" %* & exit /b %ERRORLEVEL%)',
    'if exist "%LOCALAPPDATA%\\Programs\\Antigravity\\bin\\agy-node.exe" ("%LOCALAPPDATA%\\Programs\\Antigravity\\bin\\agy-node.exe" "%CLI_ENTRY%" %* & exit /b %ERRORLEVEL%)',
    `echo ${label}: neither node nor agy-node.exe found. 1>&2`,
    'exit /b 127',
    '',
  ].join('\r\n');
}

function buildWindowsPs1(installedCli, label) {
  return [
    '$ErrorActionPreference = "Stop"',
    `$CliEntry = "${installedCli.replace(/"/g, '`"')}"`,
    'if ([string]::IsNullOrEmpty($env:NODE_USE_ENV_PROXY) -and (',
    '  -not [string]::IsNullOrEmpty($env:HTTPS_PROXY) -or',
    '  -not [string]::IsNullOrEmpty($env:HTTP_PROXY) -or',
    '  -not [string]::IsNullOrEmpty($env:https_proxy) -or',
    '  -not [string]::IsNullOrEmpty($env:http_proxy) -or',
    '  -not [string]::IsNullOrEmpty($env:ALL_PROXY) -or',
    '  -not [string]::IsNullOrEmpty($env:all_proxy)',
    ')) {',
    '  $env:NODE_USE_ENV_PROXY = "1"',
    '}',
    '$NodeCmd = Get-Command node -ErrorAction SilentlyContinue',
    'if (-not $NodeCmd) { $NodeCmd = Get-Command agy-node -ErrorAction SilentlyContinue }',
    'if ($NodeCmd) { & $NodeCmd.Source $CliEntry @args; exit $LASTEXITCODE }',
    '$Fallbacks = @((Join-Path $env:APPDATA "Antigravity\\bin\\agy-node.exe"), (Join-Path $env:LOCALAPPDATA "Programs\\Antigravity\\bin\\agy-node.exe"))',
    'foreach ($F in $Fallbacks) { if ($F -and (Test-Path $F)) { & $F $CliEntry @args; exit $LASTEXITCODE } }',
    `Write-Error "${label}: neither node nor agy-node.exe found."`,
    'exit 127',
    '',
  ].join('\r\n');
}

function install() {
  if (!fs.existsSync(path.join(repoRoot, 'dist', 'cli.cjs'))) {
    throw new Error('Missing dist/cli.cjs — run "npm run build" first.');
  }

  const authManifestPath = path.join(repoRoot, '.antigravity-plugin', 'plugin.json');
  const rootManifestPath = path.join(repoRoot, 'plugin.json');
  const hasAuthManifest = fs.existsSync(authManifestPath);
  const hasRootManifest = fs.existsSync(rootManifestPath);

  if (hasAuthManifest && hasRootManifest) {
    const authBuf = fs.readFileSync(authManifestPath);
    const rootBuf = fs.readFileSync(rootManifestPath);
    if (!authBuf.equals(rootBuf)) {
      throw new Error(
        'Manifest drift detected: .antigravity-plugin/plugin.json and plugin.json must be byte-identical.'
      );
    }
  }

  if (fs.existsSync(legacyPluginDest)) {
    if (cleanupLegacy) {
      fs.rmSync(legacyPluginDest, { recursive: true, force: true });
      console.log(`Removed legacy plugin directory: ${legacyPluginDest}`);
    } else {
      console.log(
        `Notice: legacy plugin directory detected at ${legacyPluginDest}. Re-run with --cleanup-legacy after verifying pele-diagrams to avoid duplicate plugin loading.`
      );
    }
  }

  // Update in place without deleting pluginDest so running MCP processes keep a valid cwd inode.
  fs.mkdirSync(pluginDest, { recursive: true });

  // Remove retired legacy sidecars/ directory left over from pre-v1.0.0 installs (ADR-006).
  const staleSidecarsDir = path.join(pluginDest, 'sidecars');
  if (fs.existsSync(staleSidecarsDir)) {
    fs.rmSync(staleSidecarsDir, { recursive: true, force: true });
    console.log(`Removed retired sidecars directory: ${staleSidecarsDir}`);
  }

  // Remove shadowed root plugin.json when .antigravity-plugin/plugin.json is authoritative (P-008 / ADR-002).
  const staleRootManifest = path.join(pluginDest, 'plugin.json');
  if (hasAuthManifest && fs.lstatSync(staleRootManifest, { throwIfNoEntry: false })) {
    fs.rmSync(staleRootManifest, { force: true });
    console.log(`Removed shadowed root manifest: ${staleRootManifest}`);
  }

  for (const file of COPY_FILES) {
    if (hasAuthManifest && file === 'plugin.json') {
      continue;
    }
    const src = path.join(repoRoot, file);
    if (fs.existsSync(src)) {
      copyFileAtomic(src, path.join(pluginDest, file));
    }
  }

  for (const dir of COPY_DIRS) {
    const src = path.join(repoRoot, dir);
    if (fs.existsSync(src)) {
      copyRecursive(src, path.join(pluginDest, dir));
    }
  }

  const localBin = path.join(os.homedir(), '.local', 'bin');
  fs.mkdirSync(localBin, { recursive: true });

  if (process.platform === 'win32') {
    const installedCli = path.join(pluginDest, 'dist', 'cli.cjs');
    for (const base of LAUNCHER_NAMES) {
      const cmdContent = buildWindowsCmd(installedCli, base);
      const ps1Content = buildWindowsPs1(installedCli, base);
      fs.writeFileSync(path.join(localBin, `${base}.cmd`), cmdContent, 'utf8');
      fs.writeFileSync(path.join(localBin, `${base}.ps1`), ps1Content, 'utf8');
      if (process.env.APPDATA) {
        const npmBin = path.join(process.env.APPDATA, 'npm');
        if (fs.existsSync(npmBin)) {
          fs.writeFileSync(path.join(npmBin, `${base}.cmd`), cmdContent, 'utf8');
          fs.writeFileSync(path.join(npmBin, `${base}.ps1`), ps1Content, 'utf8');
        }
      }
    }
    console.log(`Installed plugin to ${pluginDest}`);
    console.log(`Installed Windows CLI wrappers (${LAUNCHER_NAMES.join(', ')}) to ${localBin}`);
  } else {
    const installedCli = path.join(pluginDest, 'dist', 'cli.cjs');
    fs.chmodSync(installedCli, 0o755);

    console.log(`Installed plugin to ${pluginDest}`);
    for (const base of LAUNCHER_NAMES) {
      const installedShim = path.join(pluginDest, 'bin', base);
      fs.chmodSync(installedShim, 0o755);
      const targetLink = path.join(localBin, base);
      fs.rmSync(targetLink, { force: true });
      fs.symlinkSync(installedShim, targetLink);
      console.log(`Linked CLI launcher: ${targetLink} -> ${installedShim}`);
    }
  }

  if (!process.argv.includes('--no-upgrade-cards')) {
    try {
      execFileSync(process.execPath, [path.join(pluginDest, 'dist', 'cli.cjs'), 'upgrade-cards'], {
        stdio: 'inherit',
      });
    } catch (err) {
      console.warn(
        `Warning: could not upgrade existing session cards: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }
}

if (process.argv.includes('--uninstall')) {
  uninstall();
} else {
  install();
}
