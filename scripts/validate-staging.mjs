import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

function copyRecursive(src, dst) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dst, entry));
    }
    return;
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  fs.chmodSync(dst, stat.mode & 0o777);
}

function main() {
  const pkgPath = path.join(repoRoot, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const allowlist = Array.isArray(pkg.files) ? pkg.files : [];
  if (allowlist.length === 0) {
    throw new Error('package.json "files" allowlist is empty.');
  }

  const authManifestPath = path.join(repoRoot, '.antigravity-plugin', 'plugin.json');
  const rootManifestPath = path.join(repoRoot, 'plugin.json');
  const hasAuthManifest = fs.existsSync(authManifestPath);
  const hasRootManifest = fs.existsSync(rootManifestPath);

  if (hasAuthManifest && hasRootManifest) {
    const authRaw = fs.readFileSync(authManifestPath, 'utf8');
    const rootRaw = fs.readFileSync(rootManifestPath, 'utf8');
    if (authRaw !== rootRaw) {
      throw new Error(
        'Manifest drift detected: .antigravity-plugin/plugin.json and plugin.json must be byte-identical.'
      );
    }
  }

  const stagingDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pele-diagrams-staging-'));
  try {
    for (const rawEntry of allowlist) {
      const entry = String(rawEntry).replace(/\/+$/, '');
      if (!entry) continue;
      // agy plugin validate --strict warns when both .antigravity-plugin/plugin.json
      // and legacy root plugin.json exist in the same package directory.
      if (hasAuthManifest && entry === 'plugin.json') {
        console.error(
          'validate-staging note: verified root plugin.json matches .antigravity-plugin/plugin.json; omitting duplicate root plugin.json from Antigravity staging dir.'
        );
        continue;
      }
      const src = path.join(repoRoot, entry);
      if (!fs.existsSync(src)) {
        throw new Error(`Missing allowlisted package entry: ${entry}`);
      }
      const dst = path.join(stagingDir, entry);
      copyRecursive(src, dst);
    }

    const res = spawnSync('agy', ['plugin', 'validate', '--strict', '--json', stagingDir], {
      encoding: 'utf8',
    });

    if (res.error) {
      throw res.error;
    }
    if (res.stdout) process.stdout.write(res.stdout);
    if (res.stderr) process.stderr.write(res.stderr);

    if (res.status !== 0) {
      process.exitCode = res.status ?? 1;
      return;
    }

    const parsed = JSON.parse(res.stdout || '{}');
    const findings = Array.isArray(parsed.findings) ? parsed.findings : [];
    const hooksCount = parsed.components?.hooks ?? -1;

    if (findings.length > 0) {
      console.error(`validate-staging failed: expected 0 findings, got ${findings.length}`);
      process.exitCode = 1;
      return;
    }
    if (hooksCount !== 0) {
      console.error(`validate-staging failed: expected components.hooks === 0, got ${hooksCount}`);
      process.exitCode = 1;
      return;
    }
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }
}

main();
