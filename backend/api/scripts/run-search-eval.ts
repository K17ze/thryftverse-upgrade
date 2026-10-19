/**
 * Search-eval harness (W28-H) — `npm run eval:search`.
 *
 * Runs the fixed judged query set (src/search/evalJudgements.ts) through
 * the REAL `/search/listings` compute path — `computeSearchResults` from
 * routes/searchExtended.ts, the same function the route calls on cache
 * miss — and reports precision@k/recall@k plus graded metrics (NDCG@k,
 * MRR over per-item relevance grades), sort/filter invariants, and a
 * regression diff against the stored baseline JSON.
 *
 * Modes:
 *   fixture (default) — no infra needed. `computeSearchResults` runs
 *     against an in-memory fixture Pool (src/search/evalFixturePool.ts)
 *     that evaluates the documented SQL semantics over a small corpus
 *     derived from the real taxonomy seed + web fixtures. Deterministic.
 *   --live — real `pg.Pool` on DATABASE_URL (or the local default). Run
 *     this against staging with production-scale data for a production
 *     number; the judged set's fixture ids are skipped and only
 *     brand/category/total expectations are scored. Baseline is kept in
 *     a separate file per mode.
 *
 * HONEST LABEL: this is a corpus eval of our own judged set — precision@
 * 10/recall@10 over a fixed fixture corpus. It is NOT a production
 * ranking-quality claim (ts_rank_cd/pg_trgm are approximated in fixture
 * mode). Production eval requires `--live` against staging data.
 *
 * Usage:
 *   npm run eval:search                      # fixture corpus eval vs baseline
 *   tsx scripts/run-search-eval.ts --live    # real pool (needs DATABASE_URL)
 *   tsx scripts/run-search-eval.ts --write-baseline   # regenerate baseline
 *   tsx scripts/run-search-eval.ts --k=10 --tolerance=0.05
 *
 * Exit codes:
 *   0 = no hard failures and no regression beyond tolerance
 *   1 = hard expectation failure, regression beyond tolerance, or runner error
 */
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';

import { computeSearchResults } from '../src/routes/searchExtended.js';
import { createSearchEvalFixturePool } from '../src/search/evalFixturePool.js';
import { JUDGED_QUERIES, type JudgedQuery } from '../src/search/evalJudgements.js';
import {
  DEFAULT_TOLERANCE,
  diffAgainstBaseline,
  runJudgedSet,
  toBaseline,
  type EvalBaseline,
  type EvalSearchOutput,
} from '../src/search/evalRunner.js';

const args = new Set(process.argv.slice(2).filter((a) => !a.includes('=')));
const kvArgs = new Map(
  process.argv
    .slice(2)
    .filter((a) => a.startsWith('--') && a.includes('='))
    .map((a) => {
      const [k, v] = a.slice(2).split('=');
      return [k, v] as const;
    }),
);

const LIVE = args.has('--live');
const WRITE_BASELINE = args.has('--write-baseline');
const K = Number(kvArgs.get('k') ?? '10');
const TOLERANCE_OVERRIDE = kvArgs.has('tolerance')
  ? { ...DEFAULT_TOLERANCE, aggregateMetricDrop: Number(kvArgs.get('tolerance')) }
  : undefined;

const MODE = LIVE ? 'live' : 'fixture';
const BASELINE_PATH = fileURLToPath(
  new URL(`../eval/search-eval-baseline.${MODE}.json`, import.meta.url),
);
const SEARCH_POLICY_VERSION = 'search-eval-harness-v1';

const pool = LIVE
  ? new Pool({
      connectionString:
        process.env.DATABASE_URL ??
        'postgresql://thryftverse:thryftverse@localhost:5432/thryftverse',
      max: 2,
    })
  : (createSearchEvalFixturePool() as unknown as Pool);

const invoke = async (jq: JudgedQuery): Promise<EvalSearchOutput> => {
  const out = await computeSearchResults(
    pool,
    jq.q,
    24,
    jq.category,
    jq.condition,
    undefined,
    jq.brands,
    jq.sizes,
    jq.priceMin,
    jq.priceMax,
    jq.sort ?? 'relevance',
    1,
    SEARCH_POLICY_VERSION,
    jq.sustainableOnly ?? false,
    undefined,
    undefined,
    jq.includeSold ?? false,
  );
  return { total: out.total, fallback: out.fallback === true, items: out.items };
};

async function main(): Promise<number> {
  console.log(
    `[eval:search] mode=${MODE} k=${K} — corpus-eval over judged set ` +
      `(${JUDGED_QUERIES.length} queries). NOT a production-quality metric.`,
  );
  if (!LIVE) {
    console.log(
      '[eval:search] fixture corpus: Postgres FTS/trigram semantics approximated ' +
        'in JS; run --live against staging for a production number.\n',
    );
  }

  const run = await runJudgedSet(invoke, JUDGED_QUERIES, { k: K, mode: MODE });

  // Revision pins — scores are only meaningful against the exact
  // judgement/corpus/metrics revisions that produced them; fixture and
  // live runs publish into separate baseline files (one per mode).
  console.log(
    `[eval:search] versions: judgements=${run.judgementsVersion} ` +
      `corpus=${run.corpusVersion} metrics=${run.metricsVersion}\n`,
  );

  for (const r of run.results) {
    const status = r.passed ? 'PASS' : 'FAIL';
    const p = r.precisionAtK === null ? '  -  ' : r.precisionAtK.toFixed(2);
    const rc = r.recallAtK === null ? '  -  ' : r.recallAtK.toFixed(2);
    const nd = r.ndcgAtK === null ? '  -  ' : r.ndcgAtK.toFixed(2);
    const mr = r.mrr === null ? '  -  ' : r.mrr.toFixed(2);
    console.log(
      `[${status}] ${r.id}  q="${r.q}"  total=${r.total} p@${K}=${p} r@${K}=${rc}` +
        ` ndcg@${K}=${nd} mrr=${mr}${r.fallback ? '  [fallback]' : ''}`,
    );
    for (const f of r.failures) console.log(`       - ${f}`);
  }

  const fmt = (v: number | null) => (v === null ? 'n/a' : v.toFixed(3));
  console.log('\n[eval:search] aggregate (corpus-eval)');
  console.log(
    `  queries: ${run.aggregate.queriesRun} | hard failures: ${run.aggregate.hardFailures}`,
  );
  console.log(`  mean precision@${K}: ${fmt(run.aggregate.meanPrecisionAtK)}`);
  console.log(`  mean recall@${K}:    ${fmt(run.aggregate.meanRecallAtK)}`);
  console.log(`  mean ndcg@${K}:      ${fmt(run.aggregate.meanNdcgAtK)}`);
  console.log(`  mean mrr:            ${fmt(run.aggregate.meanMrr)}`);
  console.log(`  hit rate:            ${fmt(run.aggregate.hitRate)}`);
  console.log(`  zero-result acc:     ${fmt(run.aggregate.zeroResultAccuracy)}`);

  if (WRITE_BASELINE) {
    await writeFile(BASELINE_PATH, `${JSON.stringify(toBaseline(run), null, 2)}\n`, 'utf8');
    console.log(`\n[eval:search] baseline written → ${BASELINE_PATH}`);
  }

  let regressions: string[] = [];
  if (existsSync(BASELINE_PATH)) {
    const baseline = JSON.parse(
      await readFile(BASELINE_PATH, 'utf8'),
    ) as EvalBaseline;
    regressions = diffAgainstBaseline(run, baseline, TOLERANCE_OVERRIDE);
    if (regressions.length === 0) {
      console.log('\n[eval:search] baseline diff: no regressions beyond tolerance.');
    } else {
      console.error('\n[eval:search] REGRESSIONS vs baseline:');
      for (const r of regressions) console.error(`  - ${r}`);
    }
  } else if (!WRITE_BASELINE) {
    console.log(
      `\n[eval:search] no baseline at ${BASELINE_PATH} — skipping diff ` +
        '(run with --write-baseline to seed it).',
    );
  }

  const failed = run.aggregate.hardFailures > 0 || regressions.length > 0;
  console.log(`\n[eval:search] ${failed ? 'FAIL' : 'PASS'}`);
  return failed ? 1 : 0;
}

try {
  process.exitCode = await main();
} catch (err) {
  console.error(`[eval:search] runner error: ${(err as Error).message}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
