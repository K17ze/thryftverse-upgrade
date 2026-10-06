/**
 * Feed-diversity eval harness (O12) — `npm run eval:feed-diversity`.
 *
 * Measures intra-list diversity of the ranked item lists our discovery /
 * recommendation surfaces actually produce, over the deterministic fixture
 * corpus (src/search/evalCorpus.ts). No infra required — both surfaces are
 * pure functions of (corpus, clock).
 *
 * Surfaces measured:
 *   discover — the REAL /feed/discover mixer: scoreDiscoverListingCandidate
 *     + composeDiscoveryPage from src/lib/discoveryComposition.ts, the same
 *     code routes/feed.ts calls.
 *   for_you — the REAL recommendation reranker: rerankCandidates from
 *     routes/recommendations.ts ("Reranking & Diversity Engine") over the
 *     corpus with a cold-start (empty) profile.
 *
 * Metric: feedDiversity (src/lib/feedDiversity.ts) — sliding-window
 * Gini–Simpson diversity over seller/brand/category, distinct counts per
 * window, same-seller adjacency penalty, and whole-list concentration
 * absolutes. See .flagship/wave33/E-report.md for the definition and the
 * threshold rationale.
 *
 * Guard: two layers.
 *   1. Absolute floors — a collapsed feed trips them with no baseline
 *      needed (topSellerShare > 0.5, >4 consecutive same-seller, …).
 *   2. Baseline regression diff — eval/feed-diversity-baseline.fixture.json,
 *      same pattern as eval:search (--write-baseline to regenerate).
 *   A synthetic monotone canary is checked every run to prove the floors
 *   actually catch collapse.
 *
 * HONEST LABEL: fixture-mode eval. The corpus is ~35 listings across ~8
 * sellers with no look/poster/moodboard rows, so the discover surface is
 * measured on its listings slice only — and the mixer's type-forced
 * relaxation means the seller cap is exercised less than on a real
 * mixed-type pool. Rolling cross-serve diversity needs the analytics sink
 * (recommendation_serves.diagnostics.feed_diversity, stamped per serve) —
 * tracked as follow-up; this script is the static guard.
 *
 * Usage:
 *   npm run eval:feed-diversity                       # eval vs baseline
 *   tsx scripts/run-feed-diversity-eval.ts --write-baseline
 *   tsx scripts/run-feed-diversity-eval.ts --window=10 --limit=20
 *
 * Exit codes:
 *   0 = no floor breach, no regression beyond tolerance
 *   1 = floor breach, regression, canary failure, or runner error
 */
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { feedDiversity, type FeedDiversityReport } from '../src/lib/feedDiversity.js';
import {
  composeDiscoveryPage,
  scoreDiscoverListingCandidate,
} from '../src/lib/discoveryComposition.js';
import {
  rerankCandidates,
  type RerankCandidate,
  type RerankUserProfile,
} from '../src/routes/recommendations.js';
import {
  EVAL_LISTINGS,
  EVAL_USERS,
  type EvalListingRow,
} from '../src/search/evalCorpus.js';

// Fixed eval clock — corpus created_at spans 2026-09-05 → 2026-10-03.
const EVAL_NOW = Date.parse('2026-10-06T00:00:00.000Z');

const kvArgs = new Map(
  process.argv
    .slice(2)
    .filter((a) => a.startsWith('--') && a.includes('='))
    .map((a) => {
      const [k, v] = a.slice(2).split('=');
      return [k, v] as const;
    }),
);
const WRITE_BASELINE = process.argv.includes('--write-baseline');
const WINDOW = Number(kvArgs.get('window') ?? '10');
const LIMIT = Number(kvArgs.get('limit') ?? '20');
const MODE = 'fixture';
const BASELINE_PATH = fileURLToPath(
  new URL('../eval/feed-diversity-baseline.fixture.json', import.meta.url),
);

// ── Guard thresholds ────────────────────────────────────────────────────
// Conservative: tuned to catch monotone collapse, not noise. A page where
// one seller owns half the units, or 5+ consecutive units share a seller,
// is collapse by definition; diversity floors sit far below any plausible
// baseline (see E-report.md for the measured numbers).
const FLOORS = {
  maxTopSellerShare: 0.5,
  maxTopBrandShare: 0.6,
  maxTopCategoryShare: 0.6,
  maxConsecutiveSameSeller: 4,
  minMeanSellerDiversity: 0.25,
  minScore: 0.3,
} as const;

const TOLERANCE = {
  /** Allowed drop in a surface's composite score vs baseline. */
  scoreDrop: 0.1,
  /** Allowed drop in any single diversity metric vs baseline. */
  metricDrop: 0.15,
} as const;

type SurfaceMetrics = {
  itemCount: number;
  score: number | null;
  worstWindowScore: number | null;
  meanSellerDiversity: number | null;
  meanBrandDiversity: number | null;
  meanCategoryDiversity: number | null;
  meanDistinctSellers: number;
  meanDistinctBrands: number;
  meanDistinctCategories: number;
  meanSellerClusterPenalty: number;
  topSellerShare: number;
  topBrandShare: number;
  topCategoryShare: number;
  maxConsecutiveSameSeller: number;
  maxConsecutiveSameBrand: number;
  maxConsecutiveSameCategory: number;
};

interface FeedDiversityBaseline {
  schema: 'feed-diversity-baseline/v1';
  mode: 'fixture';
  generatedAt: string;
  windowSize: number;
  limit: number;
  floors: typeof FLOORS;
  tolerance: typeof TOLERANCE;
  surfaces: Record<string, SurfaceMetrics>;
}

function toMetrics(report: FeedDiversityReport): SurfaceMetrics {
  return {
    itemCount: report.itemCount,
    score: report.score,
    worstWindowScore: report.worstWindowScore,
    meanSellerDiversity: report.meanSellerDiversity,
    meanBrandDiversity: report.meanBrandDiversity,
    meanCategoryDiversity: report.meanCategoryDiversity,
    meanDistinctSellers: report.meanDistinctSellers,
    meanDistinctBrands: report.meanDistinctBrands,
    meanDistinctCategories: report.meanDistinctCategories,
    meanSellerClusterPenalty: report.meanSellerClusterPenalty,
    topSellerShare: report.topSellerShare,
    topBrandShare: report.topBrandShare,
    topCategoryShare: report.topCategoryShare,
    maxConsecutiveSameSeller: report.maxConsecutiveSameSeller,
    maxConsecutiveSameBrand: report.maxConsecutiveSameBrand,
    maxConsecutiveSameCategory: report.maxConsecutiveSameCategory,
  };
}

// ── Surface builders ────────────────────────────────────────────────────

const reachByUser = new Map(EVAL_USERS.map((u) => [u.id, u.reach_state]));

/** Mirrors the discover route's candidate predicates: active listings,
 *  suspended sellers excluded. */
function eligibleCorpusListings(): EvalListingRow[] {
  return EVAL_LISTINGS.filter(
    (row) =>
      row.status === 'active' &&
      (reachByUser.get(row.seller_id) ?? 'normal') !== 'suspended',
  );
}

/** /feed/discover — real listing scorer + real constrained composition. */
function discoverSurface(): FeedDiversityReport {
  const candidates = eligibleCorpusListings().map((row) => {
    const { score, reasonCodes } = scoreDiscoverListingCandidate(
      {
        createdAt: row.created_at,
        hasImages: row.image_url != null,
        brand: row.brand,
        category: row.category,
        sellerReachState: reachByUser.get(row.seller_id) ?? 'normal',
      },
      EVAL_NOW,
    );
    return {
      type: 'listing',
      id: row.id,
      createdAt: row.created_at,
      sellerId: row.seller_id,
      score,
      reasonCodes,
      brand: row.brand,
      category: row.category,
    };
  });
  const placed = composeDiscoveryPage(candidates, {
    limit: LIMIT,
    now: EVAL_NOW,
  });
  return feedDiversity(
    placed.map((c) => ({
      sellerId: c.sellerId,
      brand: c.brand,
      category: c.category,
    })),
    { windowSize: WINDOW },
  );
}

/** For-You rerank — real rerankCandidates over the corpus, cold-start
 *  profile (mixer-level diversity, not preference-driven concentration). */
function forYouSurface(): FeedDiversityReport {
  const profile: RerankUserProfile = {
    purchasedCategories: new Set<string>(),
    savedCategories: new Set<string>(),
    viewedCategories: new Set<string>(),
  };
  const corpus = eligibleCorpusListings();
  const candidates: RerankCandidate[] = corpus.map((row) => ({
    id: row.id,
    sellerId: row.seller_id,
    category: row.category ?? '',
    createdAt: row.created_at,
    sellerRating: null,
    baseScore: 0.5,
  }));
  const ranked = rerankCandidates(candidates, profile, {
    generatedAt: new Date(EVAL_NOW).toISOString(),
  });
  const rowById = new Map(corpus.map((row) => [row.id, row]));
  return feedDiversity(
    ranked.map((r) => {
      const row = rowById.get(r.id);
      return {
        sellerId: r.sellerId,
        brand: row?.brand ?? null,
        category: row?.category ?? null,
      };
    }),
    { windowSize: WINDOW },
  );
}

// ── Guard logic ─────────────────────────────────────────────────────────

function checkFloors(name: string, m: SurfaceMetrics): string[] {
  const breaches: string[] = [];
  if (m.topSellerShare > FLOORS.maxTopSellerShare) {
    breaches.push(
      `topSellerShare ${m.topSellerShare} > floor ${FLOORS.maxTopSellerShare}`,
    );
  }
  if (m.topBrandShare > FLOORS.maxTopBrandShare) {
    breaches.push(
      `topBrandShare ${m.topBrandShare} > floor ${FLOORS.maxTopBrandShare}`,
    );
  }
  if (m.topCategoryShare > FLOORS.maxTopCategoryShare) {
    breaches.push(
      `topCategoryShare ${m.topCategoryShare} > floor ${FLOORS.maxTopCategoryShare}`,
    );
  }
  if (m.maxConsecutiveSameSeller > FLOORS.maxConsecutiveSameSeller) {
    breaches.push(
      `maxConsecutiveSameSeller ${m.maxConsecutiveSameSeller} > floor ${FLOORS.maxConsecutiveSameSeller}`,
    );
  }
  if (
    m.meanSellerDiversity !== null &&
    m.meanSellerDiversity < FLOORS.minMeanSellerDiversity
  ) {
    breaches.push(
      `meanSellerDiversity ${m.meanSellerDiversity} < floor ${FLOORS.minMeanSellerDiversity}`,
    );
  }
  if (m.score !== null && m.score < FLOORS.minScore) {
    breaches.push(`score ${m.score} < floor ${FLOORS.minScore}`);
  }
  return breaches.map((b) => `${name}: ${b}`);
}

function diffSurface(
  name: string,
  run: SurfaceMetrics,
  base: SurfaceMetrics,
): string[] {
  const regressions: string[] = [];
  if (run.score !== null && base.score !== null) {
    if (run.score < base.score - TOLERANCE.scoreDrop) {
      regressions.push(
        `${name} score regressed ${base.score} → ${run.score} (tolerance ${TOLERANCE.scoreDrop})`,
      );
    }
  }
  const metricKeys: Array<keyof SurfaceMetrics> = [
    'worstWindowScore',
    'meanSellerDiversity',
    'meanBrandDiversity',
    'meanCategoryDiversity',
    'meanDistinctSellers',
    'meanDistinctBrands',
    'meanDistinctCategories',
  ];
  for (const key of metricKeys) {
    const before = base[key];
    const after = run[key];
    if (typeof before !== 'number' || typeof after !== 'number') continue;
    if (after < before - TOLERANCE.metricDrop) {
      regressions.push(
        `${name} ${key} regressed ${before} → ${after} (tolerance ${TOLERANCE.metricDrop})`,
      );
    }
  }
  // Concentration climbing is regression even inside the floors.
  const concentrationKeys: Array<keyof SurfaceMetrics> = [
    'topSellerShare',
    'topBrandShare',
    'topCategoryShare',
    'maxConsecutiveSameSeller',
  ];
  for (const key of concentrationKeys) {
    const before = base[key];
    const after = run[key];
    if (typeof before !== 'number' || typeof after !== 'number') continue;
    if (after > before + TOLERANCE.metricDrop) {
      regressions.push(
        `${name} ${key} worsened ${before} → ${after} (tolerance ${TOLERANCE.metricDrop})`,
      );
    }
  }
  return regressions;
}

async function main(): Promise<number> {
  console.log(
    `[eval:feed-diversity] mode=${MODE} window=${WINDOW} limit=${LIMIT} — ` +
      `intra-list diversity over fixture corpus (${EVAL_LISTINGS.length} ` +
      `listings). NOT a production-traffic metric.\n`,
  );

  const surfaces: Record<string, SurfaceMetrics> = {
    discover: toMetrics(discoverSurface()),
    for_you: toMetrics(forYouSurface()),
  };

  const fmt = (v: number | null) => (v === null ? '  n/a' : v.toFixed(3));
  for (const [name, m] of Object.entries(surfaces)) {
    console.log(`[surface] ${name}  items=${m.itemCount}`);
    console.log(
      `  score=${fmt(m.score)} worstWindow=${fmt(m.worstWindowScore)} ` +
        `sellerDiv=${fmt(m.meanSellerDiversity)} brandDiv=${fmt(m.meanBrandDiversity)} ` +
        `catDiv=${fmt(m.meanCategoryDiversity)}`,
    );
    console.log(
      `  distinct/window: sellers=${m.meanDistinctSellers.toFixed(1)} ` +
        `brands=${m.meanDistinctBrands.toFixed(1)} cats=${m.meanDistinctCategories.toFixed(1)}`,
    );
    console.log(
      `  concentration: topSeller=${m.topSellerShare.toFixed(2)} ` +
        `topBrand=${m.topBrandShare.toFixed(2)} topCat=${m.topCategoryShare.toFixed(2)} ` +
        `maxRunSeller=${m.maxConsecutiveSameSeller} ` +
        `clusterPenalty=${m.meanSellerClusterPenalty.toFixed(2)}`,
    );
  }
  console.log(
    '\n[eval:feed-diversity] holdout note: no explore/exploit slice exists ' +
      'in the local mixers — rerankCandidates stamps no policy and the ' +
      'fallback path runs exploration_rate=0. When the decision service ' +
      'allocates explore slots, feedDiversity.slots splits the served list ' +
      'automatically (already stamped into recommendation_serves.diagnostics).',
  );

  // Canary: prove the floors catch a collapsed feed. If this doesn't trip,
  // the guard itself is broken.
  const canary = toMetrics(
    feedDiversity(
      Array.from({ length: LIMIT }, () => ({
        sellerId: 'seller-collapse',
        brand: 'MonoBrand',
        category: 'mono-category',
      })),
      { windowSize: WINDOW },
    ),
  );
  const canaryBreaches = checkFloors('canary', canary);
  if (canaryBreaches.length === 0) {
    console.error(
      '\n[eval:feed-diversity] CANARY FAILURE: a fully monotone feed ' +
        'tripped no floor — the guard is broken, do not trust a PASS.',
    );
    return 1;
  }
  console.log(
    `\n[eval:feed-diversity] canary: synthetic monotone feed trips ` +
      `${canaryBreaches.length} floor(s) — guard is live.`,
  );

  const floorBreaches = Object.entries(surfaces).flatMap(([name, m]) =>
    checkFloors(name, m),
  );
  if (floorBreaches.length > 0) {
    console.error('\n[eval:feed-diversity] FLOOR BREACHES:');
    for (const b of floorBreaches) console.error(`  - ${b}`);
  }

  if (WRITE_BASELINE) {
    const baseline: FeedDiversityBaseline = {
      schema: 'feed-diversity-baseline/v1',
      mode: MODE,
      generatedAt: new Date().toISOString(),
      windowSize: WINDOW,
      limit: LIMIT,
      floors: { ...FLOORS },
      tolerance: { ...TOLERANCE },
      surfaces,
    };
    await writeFile(BASELINE_PATH, `${JSON.stringify(baseline, null, 2)}\n`, 'utf8');
    console.log(`\n[eval:feed-diversity] baseline written → ${BASELINE_PATH}`);
  }

  let regressions: string[] = [];
  if (existsSync(BASELINE_PATH)) {
    const baseline = JSON.parse(
      await readFile(BASELINE_PATH, 'utf8'),
    ) as FeedDiversityBaseline;
    if (baseline.mode !== MODE) {
      regressions.push(
        `baseline mode '${baseline.mode}' does not match run mode '${MODE}'`,
      );
    } else {
      for (const [name, m] of Object.entries(surfaces)) {
        const base = baseline.surfaces[name];
        if (!base) continue;
        regressions.push(...diffSurface(name, m, base));
      }
    }
    if (regressions.length === 0) {
      console.log('\n[eval:feed-diversity] baseline diff: no regressions beyond tolerance.');
    } else {
      console.error('\n[eval:feed-diversity] REGRESSIONS vs baseline:');
      for (const r of regressions) console.error(`  - ${r}`);
    }
  } else if (!WRITE_BASELINE) {
    console.log(
      `\n[eval:feed-diversity] no baseline at ${BASELINE_PATH} — skipping ` +
        'diff (run with --write-baseline to seed it).',
    );
  }

  const failed = floorBreaches.length > 0 || regressions.length > 0;
  console.log(`\n[eval:feed-diversity] ${failed ? 'FAIL' : 'PASS'}`);
  return failed ? 1 : 0;
}

try {
  process.exitCode = await main();
} catch (err) {
  console.error(`[eval:feed-diversity] runner error: ${(err as Error).message}`);
  process.exitCode = 1;
}
