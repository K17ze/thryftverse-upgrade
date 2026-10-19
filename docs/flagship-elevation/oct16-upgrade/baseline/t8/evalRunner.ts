/**
 * Scoring + regression diff for the search-eval harness (W28-H).
 *
 * Pure functions over the judged set: given an invoker that runs a judged
 * query through the real `/search/listings` compute path
 * (`computeSearchResults`), produce precision-style scores per query and
 * a regression diff against a stored baseline.
 *
 * HONEST LABEL: corpus-eval. Scores measure retrieval behaviour against a
 * fixed judged set — not production relevance quality.
 */

import type { JudgedQuery } from './evalJudgements.js';

// ── Types ─────────────────────────────────────────────────────────────────

export interface EvalResultItem {
  id: string;
  brand: string | null;
  category: string | null;
}

export interface EvalSearchOutput {
  total: number;
  fallback?: boolean;
  items: EvalResultItem[];
}

export type SearchInvoker = (jq: JudgedQuery) => Promise<EvalSearchOutput>;

export interface QueryEvalResult {
  id: string;
  q: string;
  total: number;
  returned: number;
  fallback: boolean;
  /** Precision over the top-k page; null when nothing was returned. */
  precisionAtK: number | null;
  /** Fraction of judged relevantIds found in top-k; null when the query
   *  has no id judgements (or ids are unverifiable in this mode). */
  recallAtK: number | null;
  /** Any judged-relevant item inside top-k. */
  hit: boolean;
  /** Expectation-check violations (hard failures). */
  failures: string[];
  passed: boolean;
}

export interface EvalAggregate {
  queriesRun: number;
  hardFailures: number;
  /** Mean precision@k across queries that returned items. */
  meanPrecisionAtK: number | null;
  /** Mean recall@k across queries with verifiable id judgements. */
  meanRecallAtK: number | null;
  /** Fraction of judged queries surfacing ≥1 relevant item in top-k. */
  hitRate: number | null;
  /** Fraction of maxTotal-0 queries that correctly returned nothing. */
  zeroResultAccuracy: number | null;
}

export interface EvalRun {
  mode: 'fixture' | 'live';
  k: number;
  results: QueryEvalResult[];
  aggregate: EvalAggregate;
}

export interface BaselineTolerance {
  /** Allowed drop in aggregate metrics (mean precision/recall, hit rate). */
  aggregateMetricDrop: number;
  /** Allowed drop in any single query's precision/recall. */
  perQueryMetricDrop: number;
}

export const DEFAULT_TOLERANCE: BaselineTolerance = {
  aggregateMetricDrop: 0.05,
  perQueryMetricDrop: 0.34,
};

export interface EvalBaseline {
  schema: 'search-eval-baseline/v1';
  label: 'corpus-eval';
  mode: 'fixture' | 'live';
  generatedAt: string;
  k: number;
  tolerance: BaselineTolerance;
  aggregate: EvalAggregate;
  queries: Record<
    string,
    {
      total: number;
      precisionAtK: number | null;
      recallAtK: number | null;
      hit: boolean;
      passed: boolean;
    }
  >;
}

// ── Scoring ───────────────────────────────────────────────────────────────

function isRelevant(
  item: EvalResultItem,
  jq: JudgedQuery,
  checkIds: boolean,
): boolean {
  if (checkIds && jq.relevantIds?.includes(item.id)) return true;
  if (jq.brandIn && item.brand != null && jq.brandIn.includes(item.brand)) return true;
  if (jq.categoryIn && item.category != null && jq.categoryIn.includes(item.category)) {
    return true;
  }
  return false;
}

function checkExpectations(jq: JudgedQuery, out: EvalSearchOutput): string[] {
  const failures: string[] = [];
  if (jq.expect.minTotal !== undefined && out.total < jq.expect.minTotal) {
    failures.push(`total ${out.total} < expected minimum ${jq.expect.minTotal}`);
  }
  if (jq.expect.maxTotal !== undefined && out.total > jq.expect.maxTotal) {
    failures.push(`total ${out.total} > expected maximum ${jq.expect.maxTotal}`);
  }
  if (jq.expect.fallback === true && out.fallback !== true) {
    failures.push('expected the trigram/substring fallback leg to serve this query');
  }
  if (jq.expect.noFallback === true && out.fallback === true) {
    failures.push('expected the primary FTS leg to serve this query');
  }
  return failures;
}

export async function runJudgedSet(
  invoke: SearchInvoker,
  queries: JudgedQuery[],
  opts: { k?: number; mode: 'fixture' | 'live' },
): Promise<EvalRun> {
  const k = opts.k ?? 10;
  // Fixture ids only exist in the fixture corpus — under --live, id-based
  // judgements are unverifiable and skipped (brand/category predicates
  // and total expectations still apply).
  const checkIds = opts.mode === 'fixture';

  const results: QueryEvalResult[] = [];
  for (const jq of queries) {
    const out = await invoke(jq);
    const top = out.items.slice(0, k);
    const relevantFlags = top.map((item) => isRelevant(item, jq, checkIds));

    const precisionAtK =
      top.length > 0 ? relevantFlags.filter(Boolean).length / top.length : null;

    let recallAtK: number | null = null;
    if (checkIds && jq.relevantIds && jq.relevantIds.length > 0) {
      const surfaced = new Set(top.map((i) => i.id));
      const found = jq.relevantIds.filter((id) => surfaced.has(id)).length;
      recallAtK = found / jq.relevantIds.length;
    }

    const failures = checkExpectations(jq, out);
    // A query whose only relevant surface is suppressed must not half-pass:
    // when relevantIds are judged and checkable, zero recall is a failure
    // signal tracked via metrics (not a hard failure — that's what the
    // regression tolerance arbitrates).
    results.push({
      id: jq.id,
      q: jq.q,
      total: out.total,
      returned: out.items.length,
      fallback: out.fallback === true,
      precisionAtK,
      recallAtK,
      hit: relevantFlags.some(Boolean),
      failures,
      passed: failures.length === 0,
    });
  }

  const mean = (xs: Array<number | null>): number | null => {
    const xsF = xs.filter((x): x is number => x !== null);
    return xsF.length > 0 ? xsF.reduce((a, b) => a + b, 0) / xsF.length : null;
  };

  const judgedQueries = queries.filter(
    (jq) =>
      (jq.relevantIds?.length ?? 0) > 0 ||
      (jq.brandIn?.length ?? 0) > 0 ||
      (jq.categoryIn?.length ?? 0) > 0,
  );
  const zeroExpect = queries.filter(
    (jq) => jq.expect.maxTotal === 0 && jq.expect.minTotal === undefined,
  );

  const aggregate: EvalAggregate = {
    queriesRun: results.length,
    hardFailures: results.filter((r) => !r.passed).length,
    meanPrecisionAtK: mean(results.map((r) => r.precisionAtK)),
    meanRecallAtK: mean(results.map((r) => r.recallAtK)),
    hitRate:
      judgedQueries.length > 0
        ? results.filter((r) => r.hit && judgedQueries.some((jq) => jq.id === r.id)).length /
          judgedQueries.length
        : null,
    zeroResultAccuracy:
      zeroExpect.length > 0
        ? zeroExpect.filter(
            (jq) => results.find((r) => r.id === jq.id)?.total === 0,
          ).length / zeroExpect.length
        : null,
  };

  return { mode: opts.mode, k, results, aggregate };
}

// ── Baseline diff ─────────────────────────────────────────────────────────

export function diffAgainstBaseline(
  run: EvalRun,
  baseline: EvalBaseline,
  tolerance: BaselineTolerance = baseline.tolerance ?? DEFAULT_TOLERANCE,
): string[] {
  const regressions: string[] = [];
  if (baseline.mode !== run.mode) {
    return [
      `baseline mode '${baseline.mode}' does not match run mode '${run.mode}' — refusing to diff`,
    ];
  }

  const metricPairs: Array<[string, number | null, number | null]> = [
    ['meanPrecisionAtK', baseline.aggregate.meanPrecisionAtK, run.aggregate.meanPrecisionAtK],
    ['meanRecallAtK', baseline.aggregate.meanRecallAtK, run.aggregate.meanRecallAtK],
    ['hitRate', baseline.aggregate.hitRate, run.aggregate.hitRate],
    ['zeroResultAccuracy', baseline.aggregate.zeroResultAccuracy, run.aggregate.zeroResultAccuracy],
  ];
  for (const [name, before, after] of metricPairs) {
    if (before === null || after === null) continue;
    if (after < before - tolerance.aggregateMetricDrop) {
      regressions.push(
        `aggregate ${name} regressed ${before.toFixed(3)} → ${after.toFixed(3)} (tolerance ${tolerance.aggregateMetricDrop})`,
      );
    }
  }

  if (run.aggregate.hardFailures > baseline.aggregate.hardFailures) {
    regressions.push(
      `hard expectation failures increased ${baseline.aggregate.hardFailures} → ${run.aggregate.hardFailures}`,
    );
  }

  for (const r of run.results) {
    const b = baseline.queries[r.id];
    if (!b) continue;
    if (b.passed && !r.passed) {
      regressions.push(
        `query '${r.id}' now fails expectations (was passing): ${r.failures.join('; ')}`,
      );
    }
    for (const key of ['precisionAtK', 'recallAtK'] as const) {
      const before = b[key];
      const after = r[key];
      if (before === null || after === null) continue;
      if (after < before - tolerance.perQueryMetricDrop) {
        regressions.push(
          `query '${r.id}' ${key} regressed ${before.toFixed(3)} → ${after.toFixed(3)}`,
        );
      }
    }
    if (b.hit && !r.hit) {
      regressions.push(`query '${r.id}' lost its only relevant hit in top-${run.k}`);
    }
  }

  return regressions;
}

export function toBaseline(run: EvalRun): EvalBaseline {
  return {
    schema: 'search-eval-baseline/v1',
    label: 'corpus-eval',
    mode: run.mode,
    generatedAt: new Date().toISOString(),
    k: run.k,
    tolerance: { ...DEFAULT_TOLERANCE },
    aggregate: run.aggregate,
    queries: Object.fromEntries(
      run.results.map((r) => [
        r.id,
        {
          total: r.total,
          precisionAtK: r.precisionAtK,
          recallAtK: r.recallAtK,
          hit: r.hit,
          passed: r.passed,
        },
      ]),
    ),
  };
}
