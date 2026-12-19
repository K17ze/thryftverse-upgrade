// Offline-runnable backend test suite — one command, both dialects, no services.
//
// WHY THIS EXISTS
// `src/` mixes two test dialects (node:test and vitest) and some families need
// live Postgres/Redis. The contract locks that DO run in a plain checkout were
// previously split across `npm test` (node:test only, and broken on Windows —
// see CHUNKING below), `npm run test:vitest`, and `npm run test:integration`
// (services required), so no single command proved the offline locks still held.
// This runner discovers the offline-runnable set and executes it in one pass:
//
//   npm run test:offline
//
// DIALECT ROUTING (trap: cross-running a dialect crashes the foreign runner —
// vitest files under `node --test` die inside @vitest/runner with
// "Cannot read properties of undefined")
//   A file's framework import decides its dialect, same marker as
//   vitest.config.ts and run-unit-tests.mjs: `from 'vitest'` → vitest batch,
//   everything else → node:test batch. No hand-maintained lists to drift.
//
// EXCLUSIONS (data-driven — see SERVICE_EXCLUSIONS below)
//   Families that need a live service are excluded and named, not silently
//   dropped. `src/integration/` requires Postgres (TEST_DATABASE_URL +
//   RUN_INTEGRATION_TESTS=true). Files with self-skip guards (e.g.
//   *.postgres.test.ts gated on CATALOGUE_FACET_PGLITE_ROOT) stay IN the set —
//   they run and report `skipped`, which is honest, not a service dependency.
//
// CHUNKING (the silent-exit-1 bug)
//   Passing 250+ ABSOLUTE paths to one `node --test` spawn produced a ~37k
//   character command line — over the Windows 32,767 limit — so spawnSync
//   failed with ENAMETOOLONG, status stayed null, and the old runner exited 1
//   printing nothing. This runner passes paths RELATIVE to apiRoot and chunks
//   them so argv stays bounded, and surfaces spawn errors instead of swallowing
//   them.
//
// --test-force-exit (trap: lingering handles)
//   Queue-holding files (BullMQ/ioredis) keep ECONNREFUSED reconnect handles
//   open after their tests finish, so the process never exits on its own.
//   --test-force-exit terminates them AFTER reporting. Known side effect
//   (wave-65): a file whose module has a top-level await can be force-exited
//   after its first registered test, silently skipping the rest of that file's
//   tests. If a file's pass count looks low, run that single file WITHOUT
//   --test-force-exit to confirm. See TESTING.md.
//
// TEMP FALLBACK (trap: esbuild %TEMP% denial)
//   tsx (node:test dialect) and vitest both shell out to esbuild, which creates
//   and deletes a temp directory under %TEMP%. In sandboxed Windows checkouts
//   that cleanup can fail with "Access is denied" even when %TEMP% is
//   writable — an intermittent race that killed whole files here. The runner
//   therefore points child TEMP/TMP at a project-local `.tmp-test/` directory
//   (gitignored via root `.tmp-*/`), deterministically, unless
//   THRYFTVERSE_TEST_TEMP=system forces the OS temp directory back.
import { readdirSync, readFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';

const apiRoot = fileURLToPath(new URL('..', import.meta.url));
const srcRoot = join(apiRoot, 'src');

// --- Exclusion list: each entry names the live service it needs -------------
const SERVICE_EXCLUSIONS = [
  {
    // Live persistence suite: real Postgres constraints, FKs, transactions.
    // Guarded in-file by RUN_INTEGRATION_TESTS=true + TEST_DATABASE_URL, so it
    // would self-skip too — but it is excluded here so the offline run's output
    // never implies integration coverage.
    prefix: 'integration/',
    service: 'Postgres (TEST_DATABASE_URL; enable with RUN_INTEGRATION_TESTS=true via npm run test:integration)',
  },
];

function isExcluded(rel) {
  return SERVICE_EXCLUSIONS.find((rule) => rel.startsWith(rule.prefix));
}

// --- Discovery + dialect routing ---------------------------------------------
function collect(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      collect(path, out);
    } else if (entry.name.endsWith('.test.ts')) {
      out.push(path);
    }
  }
  return out;
}

const nodeTestFiles = [];
const vitestFiles = [];
const excludedFiles = [];

for (const path of collect(srcRoot)) {
  const rel = relative(srcRoot, path).split(sep).join('/');
  const rule = isExcluded(rel);
  if (rule) {
    excludedFiles.push({ rel, rule });
    continue;
  }
  const source = readFileSync(path, 'utf8');
  if (/from\s+['"]vitest['"]/.test(source)) {
    vitestFiles.push(rel);
  } else {
    nodeTestFiles.push(rel);
  }
}
nodeTestFiles.sort();
vitestFiles.sort();

console.log(`[offline] discovered ${nodeTestFiles.length + vitestFiles.length + excludedFiles.length} test files under src/`);
console.log(`[offline]   node:test dialect : ${nodeTestFiles.length}`);
console.log(`[offline]   vitest dialect    : ${vitestFiles.length}`);
for (const { rel, rule } of excludedFiles) {
  console.log(`[offline]   excluded (needs ${rule.service}): ${rel}`);
}

// --- TEMP fallback -----------------------------------------------------------
const localTempDir = join(apiRoot, '.tmp-test');
const useSystemTemp = process.env.THRYFTVERSE_TEST_TEMP === 'system';
let tempDir;
if (useSystemTemp) {
  tempDir = tmpdir();
  console.log(`[offline] TEMP: system temp (${tempDir}) via THRYFTVERSE_TEST_TEMP=system`);
} else {
  tempDir = localTempDir;
  mkdirSync(tempDir, { recursive: true });
  console.log(`[offline] TEMP: project-local ${tempDir} (esbuild %TEMP% denial avoidance; THRYFTVERSE_TEST_TEMP=system to opt out)`);
}
const childEnv = { ...process.env, TEMP: tempDir, TMP: tempDir, TMPDIR: tempDir };

// --- node:test batch (chunked, relative paths) --------------------------------
const testTimeoutMs = process.env.OFFLINE_TEST_TIMEOUT_MS ?? '180000';
// Keep each chunk's joined argv well under the Windows 32,767-char ceiling.
const MAX_CHUNK_CHARS = 20000;
const chunks = [];
let current = [];
let currentLen = 0;
for (const rel of nodeTestFiles) {
  const arg = `src/${rel}`; // relative to apiRoot (spawn cwd), not srcRoot
  const cost = arg.length + 3;
  if (current.length > 0 && currentLen + cost > MAX_CHUNK_CHARS) {
    chunks.push(current);
    current = [];
    currentLen = 0;
  }
  current.push(arg);
  currentLen += cost;
}
if (current.length > 0) chunks.push(current);

console.log(`[offline] running ${nodeTestFiles.length} node:test files in ${chunks.length} chunk(s)`);

let nodeTestFailed = false;
let chunkIndex = 0;
for (const chunk of chunks) {
  chunkIndex += 1;
  const started = Date.now();
  const result = spawnSync(
    process.execPath,
    [
      '--import', 'tsx',
      '--test',
      '--test-force-exit',
      '--test-concurrency=1',
      `--test-timeout=${testTimeoutMs}`,
      ...chunk,
    ],
    { stdio: 'inherit', cwd: apiRoot, env: childEnv },
  );
  const elapsed = ((Date.now() - started) / 1000).toFixed(1);
  if (result.error) {
    // The old runner swallowed this (status null → exit 1, no output).
    console.error(`[offline] chunk ${chunkIndex} FAILED TO SPAWN: ${result.error.message}`);
    nodeTestFailed = true;
  } else if (result.status !== 0) {
    console.error(`[offline] chunk ${chunkIndex} FAILED (exit ${result.status}, ${elapsed}s)`);
    nodeTestFailed = true;
  } else {
    console.log(`[offline] chunk ${chunkIndex}/${chunks.length} passed (${elapsed}s, ${chunk.length} files)`);
  }
}

// --- vitest batch ---------------------------------------------------------------
// npx is blocked by PowerShell execution policy on this machine's targets, so
// invoke the package entry directly (same pattern the frontend uses).
console.log(`[offline] running ${vitestFiles.length} vitest files`);
const vitestStarted = Date.now();
const vitestResult = spawnSync(
  process.execPath,
  [join('node_modules', 'vitest', 'vitest.mjs'), 'run'],
  { stdio: 'inherit', cwd: apiRoot, env: childEnv },
);
const vitestElapsed = ((Date.now() - vitestStarted) / 1000).toFixed(1);
const vitestFailed = Boolean(vitestResult.error) || vitestResult.status !== 0;
if (vitestResult.error) {
  console.error(`[offline] vitest FAILED TO SPAWN: ${vitestResult.error.message}`);
}

// --- Cleanup + summary -----------------------------------------------------------
if (!useSystemTemp) {
  try {
    rmSync(localTempDir, { recursive: true, force: true });
  } catch {
    // best-effort; .tmp-test is gitignored either way
  }
}

const failed = nodeTestFailed || vitestFailed;
console.log('');
console.log('[offline] ================================================');
console.log(`[offline] node:test : ${nodeTestFailed ? 'FAILED' : 'passed'} (${nodeTestFiles.length} files, ${chunks.length} chunks)`);
console.log(`[offline] vitest    : ${vitestFailed ? 'FAILED' : 'passed'} (${vitestFiles.length} files, ${vitestElapsed}s)`);
console.log(`[offline] excluded  : ${excludedFiles.length} files needing live services:`);
for (const rule of SERVICE_EXCLUSIONS) {
  console.log(`[offline]   ${rule.prefix}* → ${rule.service}`);
}
console.log(`[offline] RESULT: ${failed ? 'FAILURES — see output above' : 'OFFLINE SUITE GREEN'}`);
console.log('[offline] ================================================');
process.exit(failed ? 1 : 0);