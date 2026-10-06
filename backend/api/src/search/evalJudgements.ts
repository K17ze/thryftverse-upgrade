/**
 * Judged query set for the search-eval harness (W28-H).
 *
 * Each entry is a realistic buyer query with human judgements derived from
 * the eval corpus (evalCorpus.ts) — which itself derives from the real
 * taxonomy seed (migration 171) and the web fixture listings. A surfaced
 * item counts as *relevant* for precision when it matches ANY of:
 *   - membership in `relevantIds`
 *   - `brand` ∈ `brandIn`
 *   - `category` ∈ `categoryIn`
 * `relevantIds` additionally drives recall@k (did every judged-relevant
 * row surface inside the top-k page?).
 *
 * `expect` holds hard expectation checks — violations are launch-gate
 * failures regardless of aggregate scores (e.g. a suspended seller's row
 * surfacing is never a "metric drop", it's a leak).
 *
 * HONEST LABEL: these judgements evaluate retrieval behaviour on OUR
 * fixture corpus. They are not a production relevance judgement set.
 */

export interface JudgedQuery {
  id: string;
  q: string;
  /** Structured params mirroring the /search/listings query contract. */
  category?: string;
  condition?: string;
  brands?: string[];
  sizes?: string[];
  priceMin?: number;
  priceMax?: number;
  includeSold?: boolean;
  sustainableOnly?: boolean;
  sort?: 'relevance' | 'recent' | 'price_asc' | 'price_desc' | 'most_liked' | 'ending_soon';
  /** Fixture ids judged relevant — drives recall@k. Fixture-mode only:
   *  skipped under --live since real listing ids differ. */
  relevantIds?: string[];
  /** Precision predicates — apply in fixture AND live modes. */
  brandIn?: string[];
  categoryIn?: string[];
  expect: {
    minTotal?: number;
    maxTotal?: number;
    /** The retrieval leg expected to serve the query. */
    fallback?: boolean;
    noFallback?: boolean;
  };
  note?: string;
}

export const JUDGED_QUERIES: JudgedQuery[] = [
  {
    id: 'brand-nike',
    q: 'nike',
    relevantIds: ['evl_nike_jordan', 'evl_nike_dunk'],
    brandIn: ['Nike'],
    expect: { minTotal: 2 },
    note: 'brand substring + FTS; sold Nike crewneck stays excluded by default',
  },
  {
    id: 'brand-levis-synonymish',
    q: 'levis',
    relevantIds: ['evl_levis_501'],
    brandIn: ["Levi's"],
    expect: { minTotal: 1, fallback: true },
    note: "apostrophe-free spelling can't FTS-hit 'Levi's' — trigram brand fallback must serve it",
  },
  {
    id: 'typo-nikee',
    q: 'nikee',
    relevantIds: ['evl_nike_jordan', 'evl_nike_dunk'],
    brandIn: ['Nike'],
    expect: { minTotal: 1, fallback: true },
    note: 'typo — pg_trgm brand path (migration 298)',
  },
  {
    id: 'brand-chanel-bag',
    q: 'chanel bag',
    relevantIds: ['evl_chanel_flap'],
    brandIn: ['Chanel'],
    expect: { minTotal: 1 },
  },
  {
    id: 'desc-term-trainers',
    q: 'trainers',
    relevantIds: ['evl_nike_jordan', 'evl_adidas_samba'],
    categoryIn: ['sneakers'],
    expect: { minTotal: 2 },
    note: 'term lives in descriptions, not titles — exercises the description leg of search_vector',
  },
  {
    id: 'category-filter-dress',
    q: 'dress',
    category: 'women',
    relevantIds: ['evl_realisation_dress', 'evl_zara_dress'],
    categoryIn: ['women'],
    expect: { minTotal: 2 },
    note: 'structured filter + text; category resolves through the taxonomy alias path',
  },
  {
    id: 'electronics-iphone',
    q: 'iphone 13',
    relevantIds: ['evl_iphone13'],
    brandIn: ['Apple'],
    categoryIn: ['electronics'],
    expect: { minTotal: 1 },
  },
  {
    id: 'accent-fold-pokemon',
    q: 'pokemon cards',
    relevantIds: ['evl_pokemon_cards'],
    categoryIn: ['Hobbies & collectables'],
    expect: { minTotal: 1 },
    note: 'unaccented query must reach the accented title (migration 327)',
  },
  {
    id: 'brand-north-face',
    q: 'north face',
    relevantIds: ['evl_tnf_puffer'],
    brandIn: ['The North Face'],
    expect: { minTotal: 1 },
  },
  {
    id: 'brand-hm',
    q: 'h&m',
    relevantIds: ['evl_hm_shirt'],
    brandIn: ['H&M'],
    expect: { minTotal: 1 },
    note: 'punctuation-bearing brand — substring leg on l.brand',
  },
  {
    id: 'price-cap-nike',
    q: 'nike',
    priceMax: 100,
    relevantIds: ['evl_nike_dunk'],
    brandIn: ['Nike'],
    expect: { minTotal: 1, maxTotal: 1 },
    note: 'priceMax must exclude the £145 Jordan and the sold crewneck',
  },
  {
    id: 'include-sold-nike',
    q: 'nike crewneck',
    includeSold: true,
    relevantIds: ['evl_nike_crewneck_sold'],
    brandIn: ['Nike'],
    expect: { minTotal: 1 },
    note: '"Sold items" toggle widens status scope',
  },
  {
    id: 'suspended-seller-supreme',
    q: 'supreme',
    expect: { maxTotal: 0 },
    note: 'GUARDRAIL: the only matching row belongs to a suspended seller — must never surface',
  },
  {
    id: 'limited-seller-palace',
    q: 'palace deck',
    relevantIds: ['evl_palace_deck'],
    brandIn: ['Palace'],
    expect: { minTotal: 1 },
    note: "'limited' sellers stay in distribution (demoted, not excluded)",
  },
  {
    id: 'sort-price-asc-jacket',
    q: 'jacket',
    sort: 'price_asc',
    relevantIds: ['evl_ralph_harrington', 'evl_tnf_puffer'],
    brandIn: ['Ralph Lauren', 'The North Face'],
    expect: { minTotal: 2 },
  },
  {
    id: 'zero-gibberish',
    q: 'zxqwvbnm',
    expect: { maxTotal: 0 },
    note: 'no lexical or trigram match should exist — honest zero-results page',
  },
];
