/**
 * discoveryComposition — unit tests for the /feed/discover mixer extracted
 * from routes/feed.ts (pure: clock injected). Covers the composition
 * contract the diversity eval depends on: consecutive-type cap, seller
 * ratio cap, freshness floor, and starvation relaxation.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  composeDiscoveryPage,
  scoreDiscoverListingCandidate,
  DISCOVER_MAX_CONSECUTIVE_SAME_TYPE,
  DISCOVER_MAX_CONSECUTIVE_SAME_TYPE_HARD,
  DISCOVER_MAX_SELLER_RATIO,
} from './discoveryComposition.js';

const NOW = Date.parse('2026-10-06T00:00:00.000Z');
const DAY_MS = 86_400_000;

interface TestCandidate {
  type: string;
  id: string;
  createdAt: string;
  sellerId: string | null;
  score: number;
  reasonCodes: string[];
}

function candidate(overrides: Partial<TestCandidate> & { id: string }): TestCandidate {
  return {
    type: 'listing',
    createdAt: '2026-10-05T00:00:00.000Z',
    sellerId: `seller-${overrides.id}`,
    score: 0.5,
    reasonCodes: [],
    ...overrides,
  };
}

function daysAgo(n: number): string {
  return new Date(NOW - n * DAY_MS).toISOString();
}

describe('composeDiscoveryPage', () => {
  it('orders by score desc, then createdAt desc as tiebreak', () => {
    const placed = composeDiscoveryPage(
      [
        candidate({ id: 'low', score: 0.1 }),
        candidate({ id: 'high', score: 0.9 }),
        candidate({ id: 'mid-old', score: 0.5, createdAt: daysAgo(5) }),
        candidate({ id: 'mid-new', score: 0.5, createdAt: daysAgo(1) }),
      ],
      { limit: 10, now: NOW },
    );
    assert.deepEqual(
      placed.map((c) => c.id),
      ['high', 'mid-new', 'mid-old', 'low'],
    );
  });

  it('does not mutate the input array', () => {
    const input = [
      candidate({ id: 'a', score: 0.1 }),
      candidate({ id: 'b', score: 0.9 }),
    ];
    const before = input.map((c) => c.id);
    composeDiscoveryPage(input, { limit: 10, now: NOW });
    assert.deepEqual(input.map((c) => c.id), before);
  });

  it('caps consecutive same-type placements at the boundary', () => {
    // 6 listings outscore 2 looks — the 4th consecutive listing must yield
    // to a look even though listings score higher.
    const candidates: TestCandidate[] = [];
    for (let i = 0; i < 6; i++) {
      candidates.push(
        candidate({ id: `l-${i}`, type: 'listing', score: 0.9 - i * 0.01 }),
      );
    }
    candidates.push(candidate({ id: 'look-1', type: 'look', score: 0.2 }));
    candidates.push(candidate({ id: 'look-2', type: 'look', score: 0.1 }));

    const placed = composeDiscoveryPage(candidates, { limit: 8, now: NOW });
    const types = placed.map((c) => c.type);
    // Never more than MAX_CONSECUTIVE_SAME_TYPE listings in a row while a
    // different type remains.
    let run = 0;
    let prev: string | null = null;
    for (const t of types) {
      run = t === prev ? run + 1 : 1;
      prev = t;
      assert.ok(
        run <= DISCOVER_MAX_CONSECUTIVE_SAME_TYPE,
        `run of ${run} ${t}s at ${types.join(',')}`,
      );
    }
    // The boundary reason code is stamped on the 3rd consecutive unit.
    const boundary = placed.filter((c) =>
      c.reasonCodes.includes('type_diversity_boundary'),
    );
    assert.ok(boundary.length >= 1);
    assert.ok(
      placed.slice(0, 4).some((c) => c.type === 'look'),
      'a look must break the 4th slot',
    );
  });

  it('caps one seller at 30% of the placed page while alternatives exist', () => {
    const candidates: TestCandidate[] = [];
    // Seller 'bulk' has 8 high-scoring listings; 10 other sellers have one
    // lower-scoring look each — a different type, so the consecutive-type
    // cap doesn't force the relaxation branch (see next test) and the
    // seller cap actually binds.
    for (let i = 0; i < 8; i++) {
      candidates.push(
        candidate({ id: `bulk-${i}`, sellerId: 'bulk', score: 0.9 - i * 0.01 }),
      );
    }
    for (let i = 0; i < 10; i++) {
      candidates.push(
        candidate({ id: `other-${i}`, type: 'look', score: 0.3 }),
      );
    }
    const placed = composeDiscoveryPage(candidates, { limit: 14, now: NOW });
    const bulkCount = placed.filter((c) => c.sellerId === 'bulk').length;
    // The cap binds on the share the page WOULD have after a placement —
    // no slack. The old pre-placement check leaked one item past the cap
    // (the assertion used to carry a `+ 1` to accommodate it).
    assert.ok(
      bulkCount <= Math.ceil(placed.length * DISCOVER_MAX_SELLER_RATIO),
      `bulk seller placed ${bulkCount}/${placed.length}`,
    );
  });

  it('seller cap holds when a dominant high-scorer corners the mixer (regression)', () => {
    // The measured leak: a mixed-type pool where one seller owns every
    // high-scoring listing. The pre-placement share check let the mixer
    // place that seller to 5/14 = 35.7%; the blind top-scorer relaxation
    // then fed them through every constraint gap. The post-placement cap
    // plus tier-1 relaxation (yield to the type cap, never the seller cap)
    // holds the share under 30% even in this cornered shape.
    const candidates: TestCandidate[] = [];
    for (let i = 0; i < 12; i++) {
      candidates.push(candidate({
        id: `bulk-${i}`, type: 'listing', sellerId: 'bulk',
        score: 0.95 - i * 0.01, createdAt: daysAgo(0),
      }));
    }
    for (let i = 0; i < 12; i++) {
      candidates.push(candidate({
        id: `look-${i}`, type: 'look', sellerId: `other-${i}`,
        score: 0.5 - i * 0.01, createdAt: daysAgo(0),
      }));
    }
    const placed = composeDiscoveryPage(candidates, { limit: 14, now: NOW });
    const bulkCount = placed.filter((c) => c.sellerId === 'bulk').length;
    assert.ok(
      bulkCount / placed.length <= DISCOVER_MAX_SELLER_RATIO,
      `bulk seller placed ${bulkCount}/${placed.length} = ${(bulkCount / placed.length * 100).toFixed(1)}%`,
    );
    assert.equal(placed.length, 14, 'the feed never starves under relaxation');
  });

  it('relaxed type runs stay under the hard ceiling', () => {
    // Tier-1 relaxation yields to the consecutive-type cap so the seller cap
    // survives — but unbounded, that degenerates into a wall of one type.
    // The hard ceiling bounds the run; beyond it the blind top-scorer
    // relaxation resumes so the page still fills.
    const candidates: TestCandidate[] = [];
    for (let i = 0; i < 12; i++) {
      candidates.push(candidate({
        id: `bulk-${i}`, type: 'listing', sellerId: 'bulk',
        score: 0.95 - i * 0.01, createdAt: daysAgo(0),
      }));
    }
    for (let i = 0; i < 12; i++) {
      candidates.push(candidate({
        id: `look-${i}`, type: 'look', sellerId: `other-${i}`,
        score: 0.5 - i * 0.01, createdAt: daysAgo(0),
      }));
    }
    const placed = composeDiscoveryPage(candidates, { limit: 14, now: NOW });
    let maxRun = 1;
    let run = 1;
    for (let i = 1; i < placed.length; i++) {
      if (placed[i].type === placed[i - 1].type) {
        run++;
        maxRun = Math.max(maxRun, run);
      } else {
        run = 1;
      }
    }
    assert.ok(
      maxRun <= DISCOVER_MAX_CONSECUTIVE_SAME_TYPE_HARD,
      `relaxed run reached ${maxRun}, hard ceiling is ${DISCOVER_MAX_CONSECUTIVE_SAME_TYPE_HARD}`,
    );
  });

  it('realistic mixed-type pool holds the seller cap with natural type rhythm', () => {
    // Production shape: four content types, one seller with 20 high-scoring
    // listings against 40 from distinct sellers. The page must hold 30%
    // without manufacturing long runs — the constraints should rarely need
    // relaxation here.
    const types = ['listing', 'look', 'poster', 'moodboard'];
    const candidates: TestCandidate[] = [];
    for (let i = 0; i < 20; i++) {
      candidates.push(candidate({
        id: `bulk-${i}`, type: types[i % 4], sellerId: 'bulk',
        score: 0.9 - i * 0.01, createdAt: daysAgo(0),
      }));
    }
    for (let i = 0; i < 40; i++) {
      candidates.push(candidate({
        id: `other-${i}`, type: types[i % 4], sellerId: `other-${i}`,
        score: 0.5 - i * 0.005, createdAt: daysAgo(0),
      }));
    }
    const placed = composeDiscoveryPage(candidates, { limit: 20, now: NOW });
    const bulkCount = placed.filter((c) => c.sellerId === 'bulk').length;
    assert.ok(
      bulkCount / placed.length <= DISCOVER_MAX_SELLER_RATIO,
      `bulk seller placed ${bulkCount}/${placed.length}`,
    );
    let maxRun = 1;
    let run = 1;
    for (let i = 1; i < placed.length; i++) {
      if (placed[i].type === placed[i - 1].type) {
        run++;
        maxRun = Math.max(maxRun, run);
      } else {
        run = 1;
      }
    }
    assert.ok(
      maxRun <= DISCOVER_MAX_CONSECUTIVE_SAME_TYPE,
      `natural pool should not need relaxation runs (max ${maxRun})`,
    );
  });

  it('seller cap is best-effort under type-forced relaxation (documented mixer property)', () => {
    // With a type-homogeneous pool, MAX_CONSECUTIVE_SAME_TYPE makes every
    // pick fail constraint 1 after 3 placements, so the relax branch takes
    // the top scorer regardless of the seller cap. In production the
    // discover pool mixes 4 types so this rarely binds; the eval fixture
    // documents it rather than hiding it.
    const candidates = Array.from({ length: 14 }, (_, i) =>
      candidate({
        id: `b-${i}`,
        sellerId: 'bulk',
        type: 'listing',
        score: 0.9 - i * 0.01,
      }),
    );
    const placed = composeDiscoveryPage(candidates, { limit: 14, now: NOW });
    assert.equal(placed.length, 14);
    assert.ok(
      placed.filter((c) => c.sellerId === 'bulk').length > 14 * DISCOVER_MAX_SELLER_RATIO,
      'relaxation lets the dominant seller exceed the cap when the pool is type-homogeneous',
    );
  });

  it('freshness floor: places a <24h item inside the first 10', () => {
    // All stale except one fresh low-scorer — it must be pulled up.
    const candidates: TestCandidate[] = [];
    for (let i = 0; i < 5; i++) {
      candidates.push(
        candidate({
          id: `stale-${i}`,
          score: 0.9 - i * 0.01,
          createdAt: daysAgo(30),
        }),
      );
    }
    candidates.push(
      candidate({ id: 'fresh', score: 0.01, createdAt: daysAgo(0) }),
    );
    const placed = composeDiscoveryPage(candidates, { limit: 6, now: NOW });
    const freshPos = placed.findIndex((c) => c.id === 'fresh');
    assert.ok(freshPos === 0, `fresh item should place first, got ${freshPos}`);
    assert.ok(
      placed[freshPos].reasonCodes.includes('freshness_floor_satisfied'),
    );
  });

  it('relaxation: never starves when no candidate satisfies constraints', () => {
    // Only one seller exists — the 30% cap cannot bind, the feed must still
    // fill by relaxing to highest-scored remaining.
    const candidates = Array.from({ length: 10 }, (_, i) =>
      candidate({ id: `s-${i}`, sellerId: 'only-seller', score: 0.9 - i * 0.01 }),
    );
    const placed = composeDiscoveryPage(candidates, { limit: 10, now: NOW });
    assert.equal(placed.length, 10);
  });

  it('deterministic — same input, same page', () => {
    const candidates = Array.from({ length: 20 }, (_, i) =>
      candidate({ id: `c-${i}`, score: 0.5 + ((i * 7) % 10) / 100 }),
    );
    const a = composeDiscoveryPage(candidates, { limit: 15, now: NOW });
    const b = composeDiscoveryPage(candidates, { limit: 15, now: NOW });
    assert.deepEqual(a, b);
  });
});

describe('scoreDiscoverListingCandidate', () => {
  it('fresh listings outscore stale ones on equal metadata', () => {
    const fresh = scoreDiscoverListingCandidate(
      {
        createdAt: daysAgo(0),
        hasImages: true,
        brand: 'Nike',
        category: 'sneakers',
        sellerReachState: 'normal',
      },
      NOW,
    );
    const stale = scoreDiscoverListingCandidate(
      {
        createdAt: daysAgo(30),
        hasImages: true,
        brand: 'Nike',
        category: 'sneakers',
        sellerReachState: 'normal',
      },
      NOW,
    );
    assert.ok(fresh.score > stale.score);
    assert.deepEqual(fresh.reasonCodes, ['recent_listing', 'fresh']);
    assert.deepEqual(stale.reasonCodes, ['recent_listing', 'evergreen']);
  });

  it('limited-reach sellers keep 30% of the base score', () => {
    const base = {
      createdAt: daysAgo(1),
      hasImages: true,
      brand: 'Nike',
      category: 'sneakers',
    };
    const normal = scoreDiscoverListingCandidate(
      { ...base, sellerReachState: 'normal' },
      NOW,
    );
    const limited = scoreDiscoverListingCandidate(
      { ...base, sellerReachState: 'limited' },
      NOW,
    );
    assert.ok(Math.abs(limited.score - normal.score * 0.3) < 1e-9);
  });

  it('metadata bonuses are additive: images > brand/category', () => {
    const bare = scoreDiscoverListingCandidate(
      {
        createdAt: daysAgo(1),
        hasImages: false,
        brand: null,
        category: null,
        sellerReachState: 'normal',
      },
      NOW,
    );
    const full = scoreDiscoverListingCandidate(
      {
        createdAt: daysAgo(1),
        hasImages: true,
        brand: 'Nike',
        category: 'sneakers',
        sellerReachState: 'normal',
      },
      NOW,
    );
    assert.ok(Math.abs(full.score - bare.score - 0.25) < 1e-9);
  });
});
