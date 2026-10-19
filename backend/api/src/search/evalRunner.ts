/**
 * Scoring + regression diff for the search-eval harness (W28-H, upgraded
 * in T8/R16).
 *
 * Pure functions over the judged set: given an invoker that runs a judged
 * query through the real `/search/listings` compute path
 * (`computeSearchResults`), produce per-query scores and a regression
 * diff against a stored baseline.
 *
 * Metric layers (R16):
 *   - Graded product-level relevance: `JudgedQuery.relevanceGrades` is an
 *     authoritative per-item intent judgement (qrels-style) in fixture
 *     mode; ungraded queries keep the legacy brandIn/categoryIn predicate
 *     scoring untouched. Binary relevance stays "grade >= 1", so the
 *     existing corpus scores identically.
 *   - Position-sensitive metrics: NDCG@k (2^grade - 1 gains) and MRR —
 *     reordering a stronger item below a weaker/irrelevant one regresses
 *     the score where flat precision could not see it.
 *   - Sort invariants: the emitted page must obey the requested sort key
 *     on its projected fields (price, createdAt, rank, auctionEndsAt).
 *   - Filter/facet invariants: every returned item must satisfy the
 *     query's exact-match filters (brands/sizes/condition/price bounds/
 *     category).
 *   - Version pins: every run and baseline carries the judgement-set,
 *     corpus and metrics revisions it was produced under.
 *
 * HONEST LABEL: corpus-eval. Scores measure retrieval behaviour against a
 * fixed judged set — not production relevance quality.
 */

import {
  JUDGED_CORPUS_VERSION,
  JUDGEMENT_SET_VERSION,
  type JudgedQuery,
} from './evalJudgements.js';

/** Metrics spec revision — bump when scoring semantics change. */
export const EVAL_METRICS_VERSION = 'search-eval-metrics/v2';

// ── Types ─────────────────────────────────────────────────────────────────

export interface EvalResultItem {
  id: string;
  brand: string | null;
  category: string | null;
  /** Optional projected fields. Sort/filter invariants verify a pair only
   *  when the field the check needs is actually projected — `undefined`
   *  means "unverifiable", `null` means "projected, honestly absent". */
  priceGbp?: number | null;
  createdAt?: string | null;
  rank?: number | null;
  size?: string | null;
  condition?: string | null;
  auctionEndsAt?: string | null;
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
  /** NDCG@k over graded gains (2^g - 1); null when the query carries no
   *  usable relevance signal in this mode. */
  ndcgAtK: number | null;
  /** Reciprocal rank of the first grade>=1 item; 0 when none surfaces in
   *  top-k, null when the query has no usable relevance signal. */
  mrr: number | null;
  /** Any judged-relevant item inside top-k. */
  hit: boolean;
  /** Expectation-check + sort/filter-invariant violations (hard failures). */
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
  /** Mean NDCG@k across queries with a usable relevance signal. */
  meanNdcgAtK: number | null;
  /** Mean reciprocal rank across queries with a usable relevance signal. */
  meanMrr: number | null;
  /** Fraction of judged queries surfacing ≥1 relevant item in top-k. */
  hitRate: number | null;
  /** Fraction of maxTotal-0 queries that correctly returned nothing. */
  zeroResultAccuracy: number | null;
}

export interface EvalRun {
  mode: 'fixture' | 'live';
  k: number;
  /** Revision pins — which judgement set, corpus and metrics spec
   *  produced these scores. Published on every run and baseline. */
  judgementsVersion: string;
  corpusVersion: string;
  metricsVersion: string;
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
  schema: 'search-eval-baseline/v2' | 'search-eval-baseline/v1';
  label: 'corpus-eval';
  mode: 'fixture' | 'live';
  generatedAt: string;
  k: number;
  tolerance: BaselineTolerance;
  /** Version pins are optional — v1 baselines predate them. */
  judgementsVersion?: string;
  corpusVersion?: string;
  metricsVersion?: string;
  aggregate: EvalAggregate;
  queries: Record<
    string,
    {
      total: number;
      precisionAtK: number | null;
      recallAtK: number | null;
      ndcgAtK?: number | null;
      mrr?: number | null;
      hit: boolean;
      passed: boolean;
    }
  >;
}

// ── Graded relevance ──────────────────────────────────────────────────────

/** Relevance grade scale: 3 ideal, 2 relevant, 1 marginal, 0 not relevant. */
const clampGrade = (g: number): number =>
  Number.isFinite(g) ? Math.min(3, Math.max(0, Math.trunc(g))) : 0;

/**
 * The grade an emitted item earns for this judged intent.
 *
 * Fixture mode (checkIds): when `relevanceGrades` is present it IS the
 * judgement — an item the author didn't grade scores 0 even if a
 * brandIn/categoryIn predicate matches (the "non-bag Chanel counts for
 * 'chanel bag'" defect). relevantIds entries without an explicit grade
 * keep the default 2 so authors never double-list. Explicit grades always
 * win — including grade 0, which is how a brand-mate gets excluded.
 * Ungraded queries keep the legacy OR semantics exactly: relevantIds → 2,
 * brandIn/categoryIn → 1.
 *
 * Live mode (checkIds false): fixture ids are unverifiable, so only the
 * predicate grades apply — graded queries score identically to before.
 */
function itemGrade(
  item: EvalResultItem,
  jq: JudgedQuery,
  checkIds: boolean,
): number {
  if (checkIds) {
    const graded = jq.relevanceGrades?.[item.id];
    if (graded !== undefined) return clampGrade(graded);
    if (jq.relevanceGrades) {
      return jq.relevantIds?.includes(item.id) ? 2 : 0;
    }
    if (jq.relevantIds?.includes(item.id)) return 2;
  }
  if (jq.brandIn && item.brand != null && jq.brandIn.includes(item.brand)) return 1;
  if (jq.categoryIn && item.category != null && jq.categoryIn.includes(item.category)) {
    return 1;
  }
  return 0;
}

/** The query carries any usable relevance signal in this mode. */
function hasRelevanceSignal(jq: JudgedQuery, checkIds: boolean): boolean {
  if (
    checkIds &&
    ((jq.relevantIds?.length ?? 0) > 0 || jq.relevanceGrades !== undefined)
  ) {
    return true;
  }
  return (jq.brandIn?.length ?? 0) > 0 || (jq.categoryIn?.length ?? 0) > 0;
}

const gainOf = (grade: number): number => 2 ** grade - 1;

/** DCG of a grade sequence, capped at position k (positions are 1-based). */
function dcgAtK(grades: number[], k: number): number {
  let sum = 0;
  const n = Math.min(k, grades.length);
  for (let i = 0; i < n; i += 1) {
    sum += gainOf(grades[i]!) / Math.log2(i + 2);
  }
  return sum;
}

/**
 * The ideal gain multiset for IDCG: every positively-graded judged item.
 *   - Graded queries (fixture): the explicit positive grades plus grade 2
 *     for each relevantIds entry the author didn't re-grade.
 *   - Ungraded queries: grade 2 per relevantId, plus grade 1 for each
 *     predicate-matched item actually returned (non-returned predicate
 *     matches are unknowable to the runner — documented approximation).
 *   - Live mode: same as ungraded — predicates only.
 */
function idealGains(
  jq: JudgedQuery,
  checkIds: boolean,
  returnedGrades: number[],
): number[] {
  if (checkIds && jq.relevanceGrades) {
    const gains = Object.values(jq.relevanceGrades)
      .map(clampGrade)
      .filter((g) => g > 0);
    for (const id of jq.relevantIds ?? []) {
      if (jq.relevanceGrades[id] === undefined) gains.push(2);
    }
    return gains;
  }
  const gains: number[] = [];
  if (checkIds) {
    for (const _id of jq.relevantIds ?? []) gains.push(2);
  }
  for (const g of returnedGrades) {
    if (g === 1) gains.push(1);
  }
  return gains;
}

// ── Sort + filter invariants ──────────────────────────────────────────────

/** f_unaccent + lower mirror (evalFixturePool.ts) — folded comparisons
 *  only; never used for scoring. */
const fold = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();


const descId = (a: { id: string }, b: { id: string }): number =>
  a.id < b.id ? 1 : a.id > b.id ? -1 : 0;

const createdDesc = (a: EvalResultItem, b: EvalResultItem): number =>
  Date.parse(b.createdAt ?? '') - Date.parse(a.createdAt ?? '') || descId(a, b);

/**
 * The 'limited' seller-reach demotion applied to rank in ORDER BY
 * (sellerReach.ts). Relevance ordering multiplies rank by this factor at
 * its floor, so a raw-rank inversion is only a true violation when the
 * later item could not have been demoted below the earlier one.
 */
const MIN_REACH_RANK_MULTIPLIER = 0.3;

/**
 * Pairwise comparator for the requested sort, evaluated on projected
 * fields only. Returns:
 *   > 0  — order violated (b must precede a)
 *   <= 0 — order satisfied
 *   null — unverifiable (the field this sort needs isn't projected)
 */
function compareForSort(
  sort: NonNullable<JudgedQuery['sort']>,
  a: EvalResultItem,
  b: EvalResultItem,
): number | null {
  switch (sort) {
    case 'price_asc':
      if (typeof a.priceGbp !== 'number' || typeof b.priceGbp !== 'number') return null;
      return a.priceGbp - b.priceGbp || descId(a, b);
    case 'price_desc':
      if (typeof a.priceGbp !== 'number' || typeof b.priceGbp !== 'number') return null;
      return b.priceGbp - a.priceGbp || descId(a, b);
    case 'recent':
      if (a.createdAt == null || b.createdAt == null) return null;
      return createdDesc(a, b);
    case 'ending_soon':
      // ORDER BY live_a.ends_at ASC NULLS LAST, created_at DESC, id DESC.
      if (a.auctionEndsAt === undefined || b.auctionEndsAt === undefined) return null;
      if (a.auctionEndsAt == null && b.auctionEndsAt == null) return createdDesc(a, b);
      if (a.auctionEndsAt == null) return 1; // NULLS LAST — a must trail b
      if (b.auctionEndsAt == null) return -1;
      return (
        Date.parse(a.auctionEndsAt) - Date.parse(b.auctionEndsAt) ||
        createdDesc(a, b)
      );
    case 'most_liked':
      // like_count is an ORDER BY-only projection — never emitted on
      // items — so the key is honestly unverifiable from the response.
      return null;
    case 'relevance':
    default: {
      if (typeof a.rank !== 'number' || typeof b.rank !== 'number') return null;
      // ORDER BY rank * reachMultiplier DESC. A later item legitimately
      // trails a lower raw rank only via the reach demotion (floor ×0.3):
      // flag when b still outranks a even fully demoted.
      return b.rank * MIN_REACH_RANK_MULTIPLIER > a.rank + 1e-9 ? 1 : -1;
    }
  }
}

/** Every emitted item must obey the requested sort — a violated order is
 *  a hard failure, not a metric drop. */
function checkSortInvariant(jq: JudgedQuery, items: EvalResultItem[]): string[] {
  const sort = jq.sort ?? 'relevance';
  const failures: string[] = [];
  for (let i = 1; i < items.length; i += 1) {
    const prev = items[i - 1]!;
    const next = items[i]!;
    const cmp = compareForSort(sort, prev, next);
    if (cmp !== null && cmp > 0) {
      failures.push(
        `sort '${sort}' violated between positions ${i} and ${i + 1}: ` +
          `item '${next.id}' must not trail '${prev.id}'`,
      );
    }
  }
  return failures;
}

/**
 * Every emitted item must satisfy the query's exact-match filters — a
 * returned row that bypasses the buyer's filter set is a plumbing bug,
 * not a metric drop. Only filters with exact-match semantics are
 * asserted: brands[]/sizes[] (ANY equality), condition (equality),
 * priceMin/priceMax (bounds) and category (folded equality, or membership
 * of categoryIn — the alias-resolved expectation set; an alias-resolving
 * category like 'hobbies' must declare categoryIn so the stored spelling
 * can verify). Status scope (includeSold) and sustainableOnly aren't
 * projected on items, so those dimensions stay unverifiable here.
 */
function checkFilterInvariant(jq: JudgedQuery, items: EvalResultItem[]): string[] {
  const failures: string[] = [];
  const push = (id: string, what: string): void => {
    failures.push(`item '${id}' violates filter — ${what}`);
  };
  for (const item of items) {
    if (
      (jq.brands?.length ?? 0) > 0 &&
      (item.brand == null || !jq.brands!.includes(item.brand))
    ) {
      push(item.id, `brand '${item.brand ?? 'null'}' not in brands[]`);
    }
    if (
      (jq.sizes?.length ?? 0) > 0 &&
      (item.size == null || !jq.sizes!.includes(item.size))
    ) {
      push(item.id, `size '${item.size ?? 'null'}' not in sizes[]`);
    }
    if (jq.condition !== undefined && item.condition !== jq.condition) {
      push(item.id, `condition '${item.condition ?? 'null'}' != '${jq.condition}'`);
    }
    if (
      jq.priceMin !== undefined &&
      typeof item.priceGbp === 'number' &&
      item.priceGbp < jq.priceMin
    ) {
      push(item.id, `priceGbp ${item.priceGbp} < priceMin ${jq.priceMin}`);
    }
    if (
      jq.priceMax !== undefined &&
      typeof item.priceGbp === 'number' &&
      item.priceGbp > jq.priceMax
    ) {
      push(item.id, `priceGbp ${item.priceGbp} > priceMax ${jq.priceMax}`);
    }
    if (jq.category !== undefined) {
      const itemCat = fold(item.category ?? '');
      const direct = itemCat.length > 0 && itemCat === fold(jq.category);
      const viaExpectationSet = (jq.categoryIn ?? []).some(
        (c) => fold(c) === itemCat,
      );
      if (!direct && !viaExpectationSet) {
        push(item.id, `category '${item.category ?? 'null'}' != '${jq.category}'`);
      }
    }
  }
  return failures;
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
  // judgements (including relevanceGrades) are unverifiable and skipped;
  // brand/category predicates and total expectations still apply.
  const checkIds = opts.mode === 'fixture';

  const results: QueryEvalResult[] = [];
  for (const jq of queries) {
    const out = await invoke(jq);
    const top = out.items.slice(0, k);
    const grades = top.map((item) => itemGrade(item, jq, checkIds));
    const relevantFlags = grades.map((g) => g >= 1);

    const precisionAtK =
      top.length > 0 ? relevantFlags.filter(Boolean).length / top.length : null;

    let recallAtK: number | null = null;
    if (checkIds && jq.relevantIds && jq.relevantIds.length > 0) {
      const surfaced = new Set(top.map((i) => i.id));
      const found = jq.relevantIds.filter((id) => surfaced.has(id)).length;
      recallAtK = found / jq.relevantIds.length;
    }

    let ndcgAtK: number | null = null;
    let mrr: number | null = null;
    if (hasRelevanceSignal(jq, checkIds)) {
      const ideal = idealGains(jq, checkIds, grades).sort((a, b) => b - a);
      ndcgAtK = ideal.length > 0 ? dcgAtK(grades, k) / dcgAtK(ideal, k) : null;
      const firstRelevant = grades.findIndex((g) => g >= 1);
      mrr = firstRelevant >= 0 ? 1 / (firstRelevant + 1) : 0;
    }

    // A query whose only relevant surface is suppressed must not half-pass:
    // when relevantIds are judged and checkable, zero recall is a failure
    // signal tracked via metrics (not a hard failure — that's what the
    // regression tolerance arbitrates). Sort/filter violations ARE hard
    // failures: the emitted page broke a contract the query asked for.
    const failures = [
      ...checkExpectations(jq, out),
      ...checkSortInvariant(jq, out.items),
      ...checkFilterInvariant(jq, out.items),
    ];
    results.push({
      id: jq.id,
      q: jq.q,
      total: out.total,
      returned: out.items.length,
      fallback: out.fallback === true,
      precisionAtK,
      recallAtK,
      ndcgAtK,
      mrr,
      hit: relevantFlags.some(Boolean),
      failures,
      passed: failures.length === 0,
    });
  }

  const mean = (xs: Array<number | null>): number | null => {
    const xsF = xs.filter((x): x is number => x !== null);
    return xsF.length > 0 ? xsF.reduce((a, b) => a + b, 0) / xsF.length : null;
  };

  const judgedQueries = queries.filter((jq) => hasRelevanceSignal(jq, checkIds));
  const zeroExpect = queries.filter(
    (jq) => jq.expect.maxTotal === 0 && jq.expect.minTotal === undefined,
  );

  const aggregate: EvalAggregate = {
    queriesRun: results.length,
    hardFailures: results.filter((r) => !r.passed).length,
    meanPrecisionAtK: mean(results.map((r) => r.precisionAtK)),
    meanRecallAtK: mean(results.map((r) => r.recallAtK)),
    meanNdcgAtK: mean(results.map((r) => r.ndcgAtK)),
    meanMrr: mean(results.map((r) => r.mrr)),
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

  return {
    mode: opts.mode,
    k,
    judgementsVersion: JUDGEMENT_SET_VERSION,
    corpusVersion: JUDGED_CORPUS_VERSION,
    metricsVersion: EVAL_METRICS_VERSION,
    results,
    aggregate,
  };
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
    ['meanNdcgAtK', baseline.aggregate.meanNdcgAtK ?? null, run.aggregate.meanNdcgAtK],
    ['meanMrr', baseline.aggregate.meanMrr ?? null, run.aggregate.meanMrr],
    ['hitRate', baseline.aggregate.hitRate, run.aggregate.hitRate],
    ['zeroResultAccuracy', baseline.aggregate.zeroResultAccuracy, run.aggregate.zeroResultAccuracy],
  ];
  for (const [name, before, after] of metricPairs) {
    if (before == null || after == null) continue;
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
    for (const key of ['precisionAtK', 'recallAtK', 'ndcgAtK', 'mrr'] as const) {
      const before = b[key];
      const after = r[key];
      if (before == null || after == null) continue;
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
    schema: 'search-eval-baseline/v2',
    label: 'corpus-eval',
    mode: run.mode,
    generatedAt: new Date().toISOString(),
    k: run.k,
    tolerance: { ...DEFAULT_TOLERANCE },
    judgementsVersion: run.judgementsVersion,
    corpusVersion: run.corpusVersion,
    metricsVersion: run.metricsVersion,
    aggregate: run.aggregate,
    queries: Object.fromEntries(
      run.results.map((r) => [
        r.id,
        {
          total: r.total,
          precisionAtK: r.precisionAtK,
          recallAtK: r.recallAtK,
          ndcgAtK: r.ndcgAtK,
          mrr: r.mrr,
          hit: r.hit,
          passed: r.passed,
        },
      ]),
    ),
  };
}
