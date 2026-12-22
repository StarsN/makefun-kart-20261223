// Lantern Drift GP — entry packager for the make.fun kart racer bounty.
//
// Copies the static game and its screenshots into the output directory the
// grader provides (MAKEFUN_OUTPUT_DIR, default /output), then writes the
// dossier.json describing exactly those files, using the vendored builder
// so the bytes match what the scorer recomputes.

import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildDossier } from './vendor/makefun-game.ts';

const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const here = import.meta.dirname;

mkdirSync(outDir, { recursive: true });
cpSync(join(here, 'game'), join(outDir, 'game'), { recursive: true });
cpSync(join(here, 'screenshots'), join(outDir, 'screenshots'), { recursive: true });

const dossier = buildDossier(outDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
});
writeFileSync(join(outDir, 'dossier.json'), dossier);
console.log('Lantern Drift GP packaged into ' + outDir);
