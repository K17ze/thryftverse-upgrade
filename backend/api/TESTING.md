# Backend testing — dialects, offline suite, live-service suite

## The one command for a plain checkout

```bash
npm run test:offline
```

Runs every backend test that does **not** need a live service, in one pass,
from a plain checkout (no Postgres, no Redis, no Docker). It routes each file
to the correct runner automatically. Use this after any change that touches
`src/` — it is the contract-lock gate.

Verified 2026-12-19 on a machine with no Postgres/Redis listening: 253
node:test files + 64 vitest files run in ~4.3 minutes. Result: vitest 64/64
green (1,195 tests); node:test 3,161/3,163 assertions green with 2 known
pre-existing failures in `checkoutMoneyPathGuards.test.ts` — a stale lock
requiring `listingOffers.ts` wiring that commit `d2f7f7706` retired
(dead `POST /offers/sweep-expired` route). The lock is the finding, not the
runner; it must be updated deliberately by whoever owns the retirement.

## The two dialects

`src/` mixes two test dialects. **A file's framework import decides which
runner may execute it — never cross-run them.**

| Dialect | Marker | Runner |
|---------|--------|--------|
| node:test | `import test from 'node:test'` | `node --import tsx --test` |
| vitest | `import { ... } from 'vitest'` | `vitest run` |

Running a vitest file under `node --test` crashes inside `@vitest/runner`
("Vitest mocker was not initialized" / "Cannot read properties of undefined");
running a node:test file under vitest finds no tests. Both
`vitest.config.ts` and `scripts/run-offline-tests.mjs` classify files by
this marker, so the routing cannot drift.

Run one file of each dialect:

```bash
# a node:test file
node --import tsx --test --test-force-exit src/__tests__/listingTemplateParity.test.ts

# a vitest file
node node_modules/vitest/vitest.mjs run src/__tests__/creatorTranscription.test.ts
```

(`npx` is blocked by PowerShell execution policy on some targets — invoke the
package entry directly, as above.)

## What needs live services, and why

`npm run test:offline` excludes these families; the exclusion list lives at
the top of `scripts/run-offline-tests.mjs` with the service named per entry.

| Family | Needs | Command when services are up |
|--------|-------|------------------------------|
| `src/integration/**` | Postgres — `TEST_DATABASE_URL` set **and** `RUN_INTEGRATION_TESTS=true` (each file self-guards and reports `skipped` otherwise) | `npm run test:integration` |
| `src/routes/catalogueFacets.postgres.test.ts` | Opt-in embedded PostgreSQL — stays in the offline set and reports `skipped` unless `CATALUE_FACET_PGLITE_ROOT` points at an external `@electric-sql/pglite` package root | set the env var, rerun offline suite |

Everything else under `src/` is offline-runnable by design: route and contract
tests build Fastify instances with injected fake pools/queues; source-scan and
pure-logic tests touch no I/O. If a test you add needs a service, it belongs
in `src/integration/` (or must carry an explicit `skip:` guard naming the
service, like the pglite file above) — a contract lock that only runs on one
machine is not a lock.

## Harness traps (learned the hard way — do not re-learn them)

1. **`--test-force-exit` vs top-level await (wave-65 lesson).**
   Queue-holding files (BullMQ/ioredis) keep `ECONNREFUSED` reconnect handles
   open after their tests finish, so `node --test` never exits by itself;
   `--test-force-exit` terminates those handles *after* reporting. Known side
   effect: a file whose module has a **top-level await** can be force-exited
   after its first registered test, silently skipping the rest of that file's
   tests. Symptom: a file reports a pass count far below its registered test
   count. Check with a solo run *without* the flag:
   `node --import tsx --test src/path/to/file.test.ts`.

2. **esbuild `%TEMP%` denial.**
   tsx and vitest both shell out to esbuild, which creates and deletes a temp
   directory under `%TEMP%`. In sandboxed Windows checkouts that cleanup can
   fail with `Error [TransformError]: ... Access is denied` **even when
   `%TEMP%` is writable** — an intermittent race that kills whole files.
   `run-offline-tests.mjs` and `run-unit-tests.mjs` point child `TEMP`/`TMP`
   at a project-local `.tmp-test/` directory (gitignored) to make this
   deterministic; set `THRYFTVERSE_TEST_TEMP=system` to opt out.

3. **Windows command-line ceiling (silent exit 1).**
   Passing 250+ *absolute* test paths to one `node --test` spawn builds a
   ~37k-character command line — over the 32,767-char limit — so the spawn
   fails with `ENAMETOOLONG`. A runner that only checks `result.status` then
   sees `null` and exits 1 printing nothing. Both runners pass paths relative
   to `apiRoot`, chunk argv under 20k chars, and surface `result.error`.

## Related commands

| Command | Scope |
|---------|-------|
| `npm test` | node:test dialect only (all non-integration files), chunked |
| `npm run test:vitest` | vitest dialect only |
| `npm run test:offline` | **both dialects, offline-runnable set — the plain-checkout gate** |
| `npm run test:integration` | live-Postgres suite (self-skips without services) |
| `npm run typecheck` | `tsc --noEmit` |