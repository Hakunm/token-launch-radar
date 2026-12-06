// Token Launch Radar — Node 22 standard-library-only entrypoint for token-radar-01.
// Reads /input/snapshot.json (or --input), fits the Huber-EB valuation & peer-odds models,
// writes /output/board.json and /output/data.js, copies dashboard/ & screenshots/,
// and emits canonical /output/dossier.json via vendored vendor/makefun-board.ts.

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRadar, parseSnapshot, serializeRadarScript, validateBoard } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const ROOT_DIR = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };

function cliFlag(name: string, fallback: string): string {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0 && idx + 1 < process.argv.length) return process.argv[idx + 1]!;
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit !== undefined ? hit.slice(prefix.length) : fallback;
}

function copyFlatDir(srcDir: string, dstDir: string): string[] {
  if (!existsSync(srcDir)) return [];
  mkdirSync(dstDir, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(srcDir).sort()) {
    if (name.startsWith('.')) continue;
    const srcPath = join(srcDir, name);
    if (!statSync(srcPath).isFile()) continue;
    copyFileSync(srcPath, join(dstDir, name));
    copied.push(name);
  }
  return copied;
}

function main(): void {
  const inputArg = cliFlag('input', '/input');
  const snapshotPath = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
  if (!existsSync(snapshotPath)) {
    process.stderr.write(`token-radar: missing snapshot at ${snapshotPath}\n`);
    process.exit(2);
  }

  const outDir = cliFlag('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
  const snapshot = parseSnapshot(readFileSync(snapshotPath, 'utf8'));
  const { board, radar } = buildRadar(snapshot);
  const problem = validateBoard(board, snapshot);
  if (problem !== null) {
    process.stderr.write(`token-radar: gate check failed: ${problem}\n`);
    process.exit(1);
  }

  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
  writeFileSync(join(outDir, 'data.js'), serializeRadarScript(radar));

  const dashFiles = copyFlatDir(join(ROOT_DIR, 'dashboard'), join(outDir, 'dashboard'));
  const shotFiles = copyFlatDir(join(ROOT_DIR, 'screenshots'), join(outDir, 'screenshots'));

  const skipDossier = process.argv.includes('--skip-dossier');
  if (!skipDossier) {
    if (shotFiles.length < 3) {
      process.stderr.write(`token-radar: need 3-4 screenshots in screenshots/, found ${shotFiles.length}\n`);
      process.exit(1);
    }
    const dossier = buildDossier(outDir, {
      text_max_bytes: TEXT_MAX_BYTES,
      screenshots: SCREENSHOT_CAPS,
      dashboard: DASHBOARD_CAPS,
    });
    writeFileSync(join(outDir, 'dossier.json'), dossier);
  }

  process.stdout.write(
    `token-radar: ${radar.universe.total_protocols} total -> ${radar.universe.ranked_pre_token} pre-token ranked ` +
      `(${radar.universe.watchlist_covered}/${radar.universe.watchlist_total} watchlist, ${radar.universe.early_below_floor} early, ` +
      `${radar.universe.sibling_flagged} sibling-flagged), ${radar.universe.live_clean_comps} live comps ` +
      `| LOOCV MAE=${radar.valuation_fit.loocv_mae} (starter ${radar.valuation_fit.starter_loocv_mae}) | Odds AUC=${radar.odds_fit.cv_auc} ` +
      `| dashboard=${dashFiles.length} files, shots=${shotFiles.length}\n`
  );
}

main();
