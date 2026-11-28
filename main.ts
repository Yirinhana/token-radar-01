// token-radar-01: the entrypoint.
//
// Reads the sealed DefiLlama snapshot, scores every protocol with the
// radar-2 model, and writes the ranked board, the dashboard's data file,
// the dashboard and its screenshots, and the dossier the judge reads.
// Everything is deterministic: the snapshot's own as_of date is the only
// clock, there is no randomness and no network, so two runs of this file
// write identical bytes.

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

/** Where the snapshot lives when --input is not given: the grading sandbox mounts it here. */
const FALLBACK_INPUT = '/input/snapshot.json';

/** Where the outputs go when MAKEFUN_OUTPUT_DIR is not set: the grading sandbox writes here. */
const FALLBACK_OUTPUT = '/output';

/** The dossier's text cap in UTF-8 bytes: the gate compares against buildDossier with this cap. */
const DOSSIER_TEXT_BYTES = 65536;

/** This file's own directory: dashboard/ and screenshots/ sit beside main.ts. */
const HERE = dirname(fileURLToPath(import.meta.url));

/** The --input value from the command line, or the fallback when it is absent. Other flags are ignored. */
function inputArg(argv: string[]): string {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--input' && i + 1 < argv.length) return argv[++i]!;
    if (arg.startsWith('--input=')) return arg.slice('--input='.length);
  }
  return FALLBACK_INPUT;
}

/** The snapshot file itself: --input may name the file or the directory holding it. */
function snapshotFile(given: string): string {
  try {
    if (statSync(given).isDirectory()) return join(given, 'snapshot.json');
  } catch {
    // A path that does not exist is reported by the caller, naming the path as given.
  }
  return given;
}

/** Copy a directory tree, file by file, and return how many files were copied. */
function copyTree(from: string, to: string): number {
  mkdirSync(to, { recursive: true });
  let copied = 0;
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const src = join(from, entry.name);
    const dst = join(to, entry.name);
    if (entry.isDirectory()) {
      copied += copyTree(src, dst);
    } else if (entry.isFile()) {
      copyFileSync(src, dst);
      copied += 1;
    }
  }
  return copied;
}

/** Score the snapshot and write every output. Returns the process exit code. */
function run(): number {
  const input = snapshotFile(inputArg(process.argv.slice(2)));
  if (!existsSync(input)) {
    console.error(`token radar: no snapshot at ${input}: pass --input <snapshot.json|directory> or mount the sealed /input`);
    return 2;
  }
  const snapshot = parseSnapshot(readFileSync(input, 'utf8'));
  const { board, radar } = buildRadar(snapshot);
  const issue = boardIssue(board, snapshot);
  if (issue !== null) {
    console.error(`token radar: board rejected: ${issue}`);
    return 1;
  }

  const out = process.env.MAKEFUN_OUTPUT_DIR ?? FALLBACK_OUTPUT;
  mkdirSync(out, { recursive: true });

  writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`, 'utf8');
  writeFileSync(join(out, 'data.js'), dataScript(radar), 'utf8');
  const dashFiles = copyTree(join(HERE, 'dashboard'), join(out, 'dashboard'));
  const shots = copyTree(join(HERE, 'screenshots'), join(out, 'screenshots'));
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: DOSSIER_TEXT_BYTES }));

  console.log(
    `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ` +
      `${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)`,
  );
  console.log(
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ` +
      `${join(out, 'dashboard')} (${dashFiles} files), ${join(out, 'screenshots')} (${shots} images) ` +
      `and ${join(out, 'dossier.json')}`,
  );
  return 0;
}

try {
  process.exitCode = run();
} catch (err) {
  console.error(`token radar: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
}
