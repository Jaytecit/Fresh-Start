/**
 * Build a Vite dist zip for itch.io HTML5 upload.
 * Uses tar so zip paths use forward slashes (Compress-Archive breaks on itch/Linux).
 *
 * Run: npx tsx scripts/package-itch.mts
 * Or:  npm run package:itch
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { build } from 'vite';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
} from 'node:fs';
import { join, resolve } from 'node:path';

const root = process.cwd();
const outputRoot = process.argv[2] ? resolve(process.argv[2]) : root;
const dist = join(outputRoot, 'dist');
const outDir = join(outputRoot, 'itch-upload');
const zipPath = join(outputRoot, 'solemn-sandbox-itch.zip');

function run(cmd: string, args: string[]): void {
  const res = spawnSync(cmd, args, {
    cwd: root,
    stdio: 'inherit',
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

console.log('Building…');
const require = createRequire(import.meta.url);
run(process.execPath, [require.resolve('typescript/bin/tsc'), '--noEmit']);
await build({ root, mode: 'itch', build: { outDir: dist } });

if (!existsSync(join(dist, 'index.html'))) {
  console.error('Build did not produce dist/index.html');
  process.exit(1);
}

rmSync(outDir, { recursive: true, force: true });
rmSync(zipPath, { force: true });
mkdirSync(outDir, { recursive: true });

cpSync(join(dist, 'index.html'), join(outDir, 'index.html'));
cpSync(join(dist, 'assets'), join(outDir, 'assets'), { recursive: true });
cpSync(join(dist, 'experiments'), join(outDir, 'experiments'), { recursive: true });
// Omit public/disco (copyrighted default track not required to run).

// Explicit members (not ".") so entries are index.html / assets/... with `/`
// separators. PowerShell Compress-Archive uses `\`, which breaks on itch/Linux.
run('tar', ['-a', '-cf', zipPath, '-C', outDir, 'index.html', 'assets', 'experiments']);

const assets = readdirSync(join(outDir, 'assets'));
const pngs = assets.filter((n) => n.endsWith('.png')).length;
const zipBytes = statSync(zipPath).size;
console.log(
  `itch package ready: ${zipPath} (${zipBytes} bytes, ${pngs} pngs, no disco/)`,
);
console.log('Upload solemn-sandbox-itch.zip as Kind: HTML — index.html at zip root.');
