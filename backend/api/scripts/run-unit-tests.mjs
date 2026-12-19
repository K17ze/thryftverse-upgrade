// Unit-test runner for the node:test suite (F04).
//
// `src/` contains two test dialects that must never share a runner:
//   - node:test files  → executed here via `node --import tsx --test`
//   - vitest files     → executed via `npm run test:vitest`
// `src/integration/` is a separately-selectable suite (test:integration).
// Files are classified by their test-framework import, so adding a test to
// the wrong glob is impossible — the dialect marker in the file decides.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const apiRoot = fileURLToPath(new URL('..', import.meta.url));
const srcRoot = join(apiRoot, 'src');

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

const files = collect(srcRoot)
  .map((path) => relative(srcRoot, path).split(sep).join('/'))
  .filter((rel) => !rel.startsWith('integration/'))
  .filter((rel) => {
    const source = readFileSync(join(srcRoot, rel), 'utf8');
    return !/from\s+['"]vitest['"]/.test(source);
  })
  .sort();

if (files.length === 0) {
  console.error('[unit-tests] no node:test files found under src/');
  process.exit(1);
}

console.log(`[unit-tests] running ${files.length} node:test files`);
// A hung test must never stall the suite indefinitely — bound every test to
// a 3-minute ceiling so infra-dependent hangs surface as failures, not dead
// processes (overridable via UNIT_TEST_TIMEOUT_MS).
const testTimeoutMs = process.env.UNIT_TEST_TIMEOUT_MS ?? '180000';
// Paths are passed RELATIVE to apiRoot and the argv is chunked: 250+ absolute
// Windows paths exceed the 32,767-char command-line ceiling, and the failed
// spawn previously surfaced as a silent exit 1 (status null, no output).
const MAX_CHUNK_CHARS = 20000;
const chunks = [];
let current = [];
let currentLen = 0;
for (const rel of files) {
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

let failed = false;
chunks.forEach((chunk, index) => {
  const result = spawnSync(
    process.execPath,
    // --test-force-exit terminates lingering handles (e.g. reconnecting ioredis
    // clients imported transitively by test files) AFTER the run reports — a
    // manual process.exit() inside an after() hook instead truncates reporting
    // and exits 0 even when assertions fail.
    ['--import', 'tsx', '--test', '--test-force-exit', '--test-concurrency=1', `--test-timeout=${testTimeoutMs}`, ...chunk],
    { stdio: 'inherit', cwd: apiRoot },
  );
  if (result.error || result.status !== 0) {
    failed = true;
    console.error(`[unit-tests] chunk ${index + 1}/${chunks.length} failed${result.error ? ` to spawn: ${result.error.message}` : ` (exit ${result.status})`}`);
  }
});
process.exit(failed ? 1 : 0);
