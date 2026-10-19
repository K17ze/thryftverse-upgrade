/**
 * Search-eval runner upgrades (T8/R16).
 *
 * Covers:
 *   - graded product-level relevance: relevanceGrades is the authoritative
 *     fixture-mode judgement — a brand-matching item the judgement didn't
 *     grade scores 0, fixing the OR-across-ids/brand/category inflation
 *   - NDCG@k + MRR position sensitivity: reordering a strong item below a
 *     weak/irrelevant same-brand item regresses the run; equal-grade
 *     reorders stay neutral
 *   - sort invariants: a page violating the requested sort is a hard
 *     failure and a baseline regression
 *   - filter/facet invariants: a returned item bypassing exact-match
 *     filters is a hard failure
 *   - live-mode parity: graded judgements degrade to predicate relevance
 *   - corpus integration: the real JUDGED_QUERIES over the fixture pool
 *     still pass every invariant (no false positives)
 */

import { describe, expect, it } from 'vitest';
import type { Pool } from 'pg';

import { computeSearchResults } from '../routes/searchExtended.js';
import { createSearchEvalFixturePool } from './evalFixturePool.js';
import {
  JUDGED_QUERIES,
  JUDGEMENT_SET_VERSION,
  JUDGED_CORPUS_VERSION,
  type JudgedQuery,
} from './evalJudgements.js';
import {
  diffAgainstBaseline,
  runJudgedSet,
  toBaseline,
  type EvalSearchOutput,
} from './evalRunner.js';

const invokerOf =
  (outputs: Record<string, EvalSearchOutput>) =>
  async (jq: JudgedQuery): Promise<EvalSearchOutput> =>
    outputs[jq.id] ?? { total: 0, items: [] };

const baseQuery = (over: Partial<JudgedQuery>): JudgedQuery => ({
  id: 'q',
  q: 'q',
  expect: {},
  ...over,
});

// ── Graded product-level relevance ────────────────────────────────────────

describe('graded relevance', () => {
  it('a brand-matching item the judgement did not grade scores 0 for the intent', async () => {
    // 'chanel bag' intent: the flap bag is the ideal; a Chanel sunglasses
    // row matches brandIn but is not a bag — the OR-heuristic would count
    // it relevant. With grades it honestly is not.
    const graded = baseQuery({
      id: 'graded',
      brandIn: ['Chanel'],
      relevanceGrades: { lst_flap: 3 },
    });
    const ungraded = baseQuery({ id: 'ungraded', brandIn: ['Chanel'] });
    const items = [
      { id: 'lst_flap', brand: 'Chanel', category: 'bags' },
      { id: 'lst_glasses', brand: 'Chanel', category: 'accessories' },
    ];
    const invoker = invokerOf({
      graded: { total: 2, items },
      ungraded: { total: 2, items },
    });

    const run = await runJudgedSet(invoker, [graded, ungraded], {
      mode: 'fixture',
    });
    const g = run.results.find((r) => r.id === 'graded')!;
    const u = run.results.find((r) => r.id === 'ungraded')!;
    expect(u.precisionAtK).toBe(1); // OR-heuristic: both count — the old bug
    expect(g.precisionAtK).toBe(0.5); // graded: only the bag counts
    expect(g.hit).toBe(true);
  });

  it('relevantIds without an explicit grade keep default grade 2 inside a graded query', async () => {
    const jq = baseQuery({
      id: 'mix',
      relevantIds: ['lst_a', 'lst_b'],
      relevanceGrades: { lst_a: 3 },
      brandIn: ['Nike'],
    });
    const invoker = invokerOf({
      mix: {
        total: 2,
        items: [
          { id: 'lst_a', brand: 'Nike', category: 'sneakers' },
          { id: 'lst_b', brand: 'Nike', category: 'sneakers' },
        ],
      },
    });
    const run = await runJudgedSet(invoker, [jq], { mode: 'fixture' });
    const r = run.results[0]!;
    expect(r.precisionAtK).toBe(1);
    expect(r.recallAtK).toBe(1);
    expect(r.ndcgAtK).toBe(1);
  });

  it('under --live, graded judgements fall back to predicate relevance', async () => {
    const jq = baseQuery({
      id: 'live',
      relevanceGrades: { lst_flap: 3 },
      brandIn: ['Chanel'],
    });
    const invoker = invokerOf({
      live: {
        total: 1,
        items: [{ id: 'real_1', brand: 'Chanel', category: 'accessories' }],
      },
    });
    const run = await runJudgedSet(invoker, [jq], { mode: 'live' });
    const r = run.results[0]!;
    // Fixture ids are unverifiable live — the brand predicate still counts.
    expect(r.precisionAtK).toBe(1);
    expect(r.hit).toBe(true);
  });
});

// ── NDCG@k + MRR — order-sensitive ────────────────────────────────────────

describe('position-sensitive metrics', () => {
  const jq = baseQuery({
    id: 'sb',
    relevanceGrades: { lst_a: 3, lst_b: 2 },
    relevantIds: ['lst_a', 'lst_b'],
    brandIn: ['Nike'],
  });
  const ordered = [
    { id: 'lst_a', brand: 'Nike', category: 'sneakers', rank: 0.9 },
    { id: 'lst_b', brand: 'Nike', category: 'sneakers', rank: 0.5 },
    { id: 'lst_c', brand: 'Nike', category: 'accessories', rank: 0.1 },
  ];
  // Same set, deliberately reordered: the ideal item is buried behind a
  // grade-0 same-brand row. Ranks are kept consistent with the new order
  // (a legitimate rank-descending emission) so ONLY the position metrics
  // can see the regression — precision is identical (2/3), the sort
  // invariant passes, yet NDCG and MRR drop.
  const reordered = [
    { id: 'lst_c', brand: 'Nike', category: 'accessories', rank: 0.9 },
    { id: 'lst_b', brand: 'Nike', category: 'sneakers', rank: 0.5 },
    { id: 'lst_a', brand: 'Nike', category: 'sneakers', rank: 0.1 },
  ];

  it('computes NDCG@k and MRR for a well-ordered page', async () => {
    const run = await runJudgedSet(
      invokerOf({ sb: { total: 3, items: ordered } }),
      [jq],
      { mode: 'fixture' },
    );
    const r = run.results[0]!;
    expect(r.precisionAtK).toBeCloseTo(2 / 3);
    expect(r.ndcgAtK).toBeCloseTo(1);
    expect(r.mrr).toBe(1);
  });

  it('regresses on a same-brand reorder that flat precision cannot see', async () => {
    const good = await runJudgedSet(
      invokerOf({ sb: { total: 3, items: ordered } }),
      [jq],
      { mode: 'fixture' },
    );
    const bad = await runJudgedSet(
      invokerOf({ sb: { total: 3, items: reordered } }),
      [jq],
      { mode: 'fixture' },
    );
    const r = bad.results[0]!;
    expect(r.precisionAtK).toBeCloseTo(2 / 3); // unchanged — the gap R16 closes
    expect(r.passed).toBe(true); // no hard failure — a ranking-quality drop
    expect(r.ndcgAtK!).toBeLessThan(1);
    // First relevant item (grade-2 'lst_b') now sits at position 2.
    expect(r.mrr).toBeCloseTo(1 / 2);

    // The drop must also be caught by the baseline diff, not just the score.
    const regressions = diffAgainstBaseline(bad, toBaseline(good));
    expect(regressions.length).toBeGreaterThan(0);
    expect(regressions.some((s) => s.includes('sb'))).toBe(true);
  });

  it('is order-insensitive across equal grades', async () => {
    const ties = baseQuery({
      id: 'ties',
      relevanceGrades: { lst_a: 2, lst_b: 2 },
      relevantIds: ['lst_a', 'lst_b'],
    });
    const fwd = [
      { id: 'lst_a', brand: 'X', category: 'c', rank: 0.9 },
      { id: 'lst_b', brand: 'X', category: 'c', rank: 0.5 },
    ];
    const rev = [fwd[1]!, fwd[0]!];
    const mk = (items: typeof fwd) =>
      runJudgedSet(invokerOf({ ties: { total: 2, items } }), [ties], {
        mode: 'fixture',
      });
    const a = (await mk(fwd)).results[0]!;
    const b = (await mk(rev)).results[0]!;
    expect(a.ndcgAtK).toBe(1);
    expect(b.ndcgAtK).toBe(1);
  });
});

// ── Sort + filter invariants ──────────────────────────────────────────────

describe('sort and filter invariants', () => {
  it('flags a page that violates the requested sort order', async () => {
    const jq = baseQuery({
      id: 'sort',
      sort: 'price_asc',
      relevanceGrades: { lst_cheap: 2, lst_dear: 2 },
    });
    const violated = [
      { id: 'lst_dear', brand: 'X', category: 'c', priceGbp: 150 },
      { id: 'lst_cheap', brand: 'X', category: 'c', priceGbp: 85 },
    ];
    const honoured = [violated[1]!, violated[0]!];

    const bad = await runJudgedSet(
      invokerOf({ sort: { total: 2, items: violated } }),
      [jq],
      { mode: 'fixture' },
    );
    const r = bad.results[0]!;
    expect(r.passed).toBe(false);
    expect(r.failures.some((f) => f.includes("sort 'price_asc'"))).toBe(true);
    expect(bad.aggregate.hardFailures).toBe(1);

    // And the baseline diff treats it as a regression.
    const good = await runJudgedSet(
      invokerOf({ sort: { total: 2, items: honoured } }),
      [jq],
      { mode: 'fixture' },
    );
    expect(good.results[0]!.passed).toBe(true);
    const regressions = diffAgainstBaseline(bad, toBaseline(good));
    expect(regressions.some((s) => s.includes("now fails expectations"))).toBe(true);
  });

  it('flags relevance-order violations beyond the reach-demotion bound', async () => {
    const jq = baseQuery({ id: 'rel', relevanceGrades: { a: 2, b: 2 } });
    // rank 0.5 trailing rank 0.9 is legal (limited ×0.3 explains it);
    // rank 2.0 trailing rank 0.5 cannot be — even fully demoted it leads.
    const legal = await runJudgedSet(
      invokerOf({
        rel: {
          total: 2,
          items: [
            { id: 'a', brand: 'X', category: 'c', rank: 0.5 },
            { id: 'b', brand: 'X', category: 'c', rank: 0.9 },
          ],
        },
      }),
      [jq],
      { mode: 'fixture' },
    );
    expect(legal.results[0]!.passed).toBe(true);

    const illegal = await runJudgedSet(
      invokerOf({
        rel: {
          total: 2,
          items: [
            { id: 'a', brand: 'X', category: 'c', rank: 0.5 },
            { id: 'b', brand: 'X', category: 'c', rank: 2.0 },
          ],
        },
      }),
      [jq],
      { mode: 'fixture' },
    );
    const r = illegal.results[0]!;
    expect(r.passed).toBe(false);
    expect(r.failures.some((f) => f.includes("sort 'relevance'"))).toBe(true);
  });

  it('flags a returned item that bypasses an exact-match filter', async () => {
    const jq = baseQuery({
      id: 'filt',
      brands: ['Nike'],
      priceMax: 100,
      relevanceGrades: { lst_nike: 2 },
    });
    const run = await runJudgedSet(
      invokerOf({
        filt: {
          total: 2,
          items: [
            { id: 'lst_nike', brand: 'Nike', category: 'sneakers', priceGbp: 95 },
            { id: 'lst_gucci', brand: 'Gucci', category: 'designer', priceGbp: 260 },
          ],
        },
      }),
      [jq],
      { mode: 'fixture' },
    );
    const failures = run.results[0]!.failures;
    expect(failures.some((f) => f.includes('brands[]'))).toBe(true);
    expect(failures.some((f) => f.includes('priceMax'))).toBe(true);
    expect(run.results[0]!.passed).toBe(false);
  });
});

// ── Version pins ──────────────────────────────────────────────────────────

describe('version pins', () => {
  it('stamps the run and baseline with judgement/corpus/metrics revisions', async () => {
    const run = await runJudgedSet(invokerOf({}), [], { mode: 'fixture' });
    expect(run.judgementsVersion).toBe(JUDGEMENT_SET_VERSION);
    expect(run.corpusVersion).toBe(JUDGED_CORPUS_VERSION);
    const baseline = toBaseline(run);
    expect(baseline.judgementsVersion).toBe(JUDGEMENT_SET_VERSION);
    expect(baseline.metricsVersion).toBe('search-eval-metrics/v2');
    expect(baseline.schema).toBe('search-eval-baseline/v2');
  });
});

// ── Corpus integration — the existing judged set still passes ─────────────

describe('corpus integration', () => {
  it('the real judged set passes every invariant over the fixture pool', async () => {
    const pool = createSearchEvalFixturePool() as unknown as Pool;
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
        'search-eval-test',
        jq.sustainableOnly ?? false,
        undefined,
        undefined,
        jq.includeSold ?? false,
      );
      return {
        total: out.total ?? 0,
        fallback: out.fallback === true,
        items: out.items as import('./evalRunner.js').EvalResultItem[],
      };
    };

    const run = await runJudgedSet(invoke, JUDGED_QUERIES, {
      k: 10,
      mode: 'fixture',
    });

    // Zero false-positive invariant failures on the real compute path…
    expect(run.aggregate.hardFailures).toBe(0);
    // …existing binary metrics unchanged vs the stored baseline…
    expect(run.aggregate.meanPrecisionAtK).toBe(1);
    expect(run.aggregate.hitRate).toBe(1);
    // …and the new metrics are populated for judged queries.
    expect(run.aggregate.meanNdcgAtK).not.toBeNull();
    expect(run.aggregate.meanMrr).not.toBeNull();
    // Graded ordering is real: 'nike' emits the grade-2 Dunk above the
    // grade-3 Jordan (better lexical density), so NDCG@10 is honestly < 1
    // — a ranking observation flat precision could never express.
    const graded = run.results.find((r) => r.id === 'brand-nike')!;
    expect(graded.ndcgAtK!).toBeGreaterThan(0.7);
    expect(graded.ndcgAtK!).toBeLessThan(1);
    const single = run.results.find((r) => r.id === 'brand-chanel-bag')!;
    expect(single.ndcgAtK).toBe(1);
  });
});
