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

/**
 * Revision pins published on every eval run and written into every
 * baseline, so a score is always attributable to the exact judgement +
 * corpus revision that produced it. `JUDGED_CORPUS_VERSION` tracks the
 * evalCorpus.ts snapshot this judgement set is authored against (that
 * file carries no own constant — bump it here when the corpus changes).
 */
export const JUDGEMENT_SET_VERSION = 'judgements-t8-v2';
export const JUDGED_CORPUS_VERSION = 'corpus-w32-v1';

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
  /**
   * Graded product-level relevance, fixture listing id → grade 0–3
   * (3 = ideal intent match, 2 = relevant, 1 = marginal, 0 = explicitly
   * NOT relevant for this intent).
   *
   * When present this IS the authoritative intent judgement for fixture
   * mode (qrels-style): an item with no explicit grade and no relevantIds
   * entry scores 0 even when a brandIn/categoryIn predicate matches —
   * which is how 'chanel bag' can keep a non-bag Chanel row honest
   * instead of counting it relevant on brand alone. An explicit grade
   * also overrides a relevantIds listing. Under --live the graded ids
   * are unverifiable, so relevance falls back to the brandIn/categoryIn
   * predicates exactly as before.
   *
   * Binary relevance for precision@k/recall@k/hit stays grade ≥ 1, and
   * queries without relevanceGrades score exactly as they always did —
   * the field is purely additive. Graded queries feed NDCG@k/MRR with
   * real gains instead of treating every predicate hit as equal.
   */
  relevanceGrades?: Record<string, number>;
  /** Precision predicates — apply in fixture AND live modes. For graded
   *  queries they document the intent surface but do not confer fixture-
   *  mode relevance (see relevanceGrades). */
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
    relevanceGrades: { evl_nike_jordan: 3, evl_nike_dunk: 2 },
    brandIn: ['Nike'],
    expect: { minTotal: 2 },
    note: 'brand substring + FTS; sold Nike crewneck stays excluded by default. Graded: Jordan is the stronger intent match — reordering the two against a grade-0 row now moves NDCG@k',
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
    relevanceGrades: { evl_chanel_flap: 3 },
    brandIn: ['Chanel'],
    expect: { minTotal: 1 },
    note: 'graded intent: a non-bag Chanel row surfacing here scores grade 0 — brandIn alone no longer confers fixture relevance',
  },
  {
    id: 'desc-term-trainers',
    q: 'trainers',
    relevantIds: ['evl_nike_jordan', 'evl_adidas_samba'],
    relevanceGrades: { evl_nike_jordan: 3, evl_adidas_samba: 2 },
    categoryIn: ['sneakers'],
    expect: { minTotal: 2 },
    note: 'term lives in descriptions, not titles — exercises the description leg of search_vector. Graded: the two judged trainers carry distinct gains; a sneakers-category row without the term would grade 0',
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
    relevanceGrades: { evl_iphone13: 3 },
    brandIn: ['Apple'],
    categoryIn: ['electronics'],
    expect: { minTotal: 1 },
    note: 'graded: electronics-category or Apple-brand rows that are not the iPhone 13 would grade 0 under the authoritative judged set',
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
    relevantIds: [
      'evl_ralph_harrington',
      'evl_tnf_puffer',
      'evl_allsaints_biker',
      'evl_acne_trucker',
    ],
    brandIn: ['Ralph Lauren', 'The North Face', 'AllSaints', 'Acne Studios'],
    expect: { minTotal: 4 },
    note: 'corpus grew two jackets in W32 (AllSaints biker, Acne trucker) — all four are judged relevant',
  },
  {
    id: 'zero-gibberish',
    q: 'zxqwvbnm',
    expect: { maxTotal: 0 },
    note: 'no lexical or trigram match should exist — honest zero-results page',
  },

  // ── Wave-32 growth (O8) ──────────────────────────────────────────────
  // Broadened query space: multi-word and folded brands, category/item
  // terms, attribute phrases (colour/material/style), more typo shapes,
  // every filter dimension, sold scope, and hard negatives. The two
  // substring-overmatch findings this wave originally documented
  // ('men' → 'women', 'tote' → 'Toteme') were fixed in W33 by switching
  // the categorical columns to word-boundary matching — the judgements
  // now assert the honest bounded result sets.

  // Multi-word / folded brand names.
  {
    id: 'brand-new-balance',
    q: 'new balance',
    relevantIds: ['evl_nb_550'],
    brandIn: ['New Balance'],
    expect: { minTotal: 1, maxTotal: 1, noFallback: true },
    note: 'two-word brand — POSITION leg on l.brand plus lexeme match on title',
  },
  {
    id: 'brand-max-mara',
    q: 'max mara',
    relevantIds: ['evl_maxmara_coat'],
    brandIn: ['Max Mara'],
    expect: { minTotal: 1, noFallback: true },
    note: 'brand lives only in the brand column — title has no brand terms, exercises the POSITION leg',
  },
  {
    id: 'brand-acne-studios',
    q: 'acne studios',
    relevantIds: ['evl_acne_trucker'],
    brandIn: ['Acne Studios'],
    expect: { minTotal: 1 },
  },
  {
    id: 'brand-celine',
    q: 'celine',
    relevantIds: ['evl_celine_sunglasses'],
    brandIn: ['Celine'],
    expect: { minTotal: 1, maxTotal: 1 },
    note: 'brand absent from title entirely — brand-column match only',
  },
  {
    id: 'brand-essentials',
    q: 'essentials',
    relevantIds: ['evl_essentials_hoodie'],
    brandIn: ['Essentials'],
    expect: { minTotal: 1, maxTotal: 1 },
    note: 'common-word brand — must still return exactly its own item',
  },
  {
    id: 'brand-hermes-fold',
    q: 'hermes scarf',
    relevantIds: ['evl_hermes_scarf'],
    brandIn: ['Hermès'],
    expect: { minTotal: 1 },
    note: 'unaccented query terms must reach the accented Hermès lexemes (migration 327)',
  },

  // Category / item-type terms.
  {
    id: 'term-sneakers',
    q: 'sneakers',
    relevantIds: ['evl_nike_jordan', 'evl_nike_dunk', 'evl_adidas_samba', 'evl_nb_550'],
    categoryIn: ['sneakers'],
    expect: { minTotal: 4, maxTotal: 4 },
    note: 'category-column substring match — all four sneaker rows, nothing else',
  },
  {
    id: 'term-jeans',
    q: 'jeans',
    relevantIds: ['evl_levis_501', 'evl_row_jeans'],
    expect: { minTotal: 2, maxTotal: 2 },
    note: 'title lexeme — Levi\'s and The Row wide-legs; cargo trousers correctly absent',
  },
  {
    id: 'term-hoodie',
    q: 'hoodie',
    relevantIds: ['evl_essentials_hoodie'],
    brandIn: ['Essentials'],
    expect: { minTotal: 1, maxTotal: 1 },
    note: 'the suspended seller\'s Supreme hoodie must stay suppressed while Essentials surfaces',
  },
  {
    id: 'term-coat',
    q: 'coat',
    relevantIds: ['evl_maxmara_coat'],
    brandIn: ['Max Mara'],
    expect: { minTotal: 1, maxTotal: 1 },
  },
  {
    id: 'term-watch',
    q: 'watch',
    relevantIds: ['evl_seiko_watch'],
    brandIn: ['Seiko'],
    expect: { minTotal: 1, maxTotal: 1 },
    note: 'non-fashion item term — accessories category coverage',
  },
  {
    id: 'term-bag',
    q: 'bag',
    relevantIds: ['evl_chanel_flap', 'evl_ferragamo_tote'],
    categoryIn: ['bags'],
    expect: { minTotal: 2, maxTotal: 2 },
    note: "category substring 'bag' ⊂ 'bags' plus title/description lexemes — both bag rows relevant",
  },
  {
    id: 'term-tote',
    q: 'tote',
    relevantIds: ['evl_ferragamo_tote'],
    categoryIn: ['bags'],
    expect: { minTotal: 1, maxTotal: 1 },
    note: "W33 word-boundary fix: 'tote' matched inside brand 'Toteme' under substring legs — the brand/category/size/condition columns now require a word boundary on both ends, so only the Ferragamo tote surfaces",
  },
  {
    id: 'term-women',
    q: 'women',
    relevantIds: [
      'evl_ysl_knit',
      'evl_realisation_dress',
      'evl_zara_dress',
      'evl_maxmara_coat',
      'evl_johnstons_jumper',
      'evl_toteme_jumper',
      'evl_row_jeans',
    ],
    categoryIn: ['women'],
    expect: { minTotal: 7, maxTotal: 7 },
    note: 'category substring — all seven women rows; sold Isabel Marant boots stay out',
  },
  {
    id: 'term-band-tee',
    q: 'band tee',
    relevantIds: ['evl_band_tee'],
    expect: { minTotal: 1, maxTotal: 1 },
    note: 'unbranded listing (brand NULL) must still be reachable by item terms',
  },

  // Attribute phrases — colour / material / style vocabulary.
  {
    id: 'attr-navy',
    q: 'navy',
    relevantIds: ['evl_ralph_harrington', 'evl_cycling_jersey'],
    expect: { minTotal: 2, maxTotal: 2 },
    note: 'colour term lives in descriptions only',
  },
  {
    id: 'attr-silk-dress',
    q: 'silk dress',
    relevantIds: ['evl_realisation_dress'],
    brandIn: ['Réalisation Par'],
    expect: { minTotal: 1, maxTotal: 1 },
    note: 'material + item type — Zara satin dress correctly excluded',
  },
  {
    id: 'attr-midi-dress',
    q: 'midi dress',
    relevantIds: ['evl_zara_dress'],
    brandIn: ['Zara'],
    expect: { minTotal: 1, maxTotal: 1 },
  },
  {
    id: 'attr-vintage',
    q: 'vintage',
    relevantIds: ['evl_levis_501', 'evl_band_tee'],
    expect: { minTotal: 2, maxTotal: 2 },
    note: 'era term — sold Nike vintage crewneck stays excluded',
  },
  {
    id: 'attr-cashmere',
    q: 'cashmere',
    relevantIds: ['evl_johnstons_jumper', 'evl_maxmara_coat'],
    relevanceGrades: { evl_johnstons_jumper: 3, evl_maxmara_coat: 2 },
    expect: { minTotal: 2, maxTotal: 2 },
    note: "material term — Max Mara's 'wool-cashmere blend' is a legitimate second hit (grade 2 vs the pure-cashmere grade 3)",
  },
  {
    id: 'attr-leather-jacket',
    q: 'leather jacket',
    relevantIds: ['evl_allsaints_biker'],
    brandIn: ['AllSaints'],
    expect: { minTotal: 1, maxTotal: 1 },
    note: 'AND-semantics: Chanel/Gucci leather goods lack the jacket lexeme',
  },
  {
    id: 'attr-denim-jacket',
    q: 'denim jacket',
    relevantIds: ['evl_acne_trucker'],
    brandIn: ['Acne Studios'],
    expect: { minTotal: 1, maxTotal: 1 },
  },

  // Fuzzy / typo tolerance — fallback leg.
  {
    id: 'typo-addidas',
    q: 'addidas',
    relevantIds: ['evl_adidas_samba'],
    brandIn: ['Adidas'],
    expect: { minTotal: 1, maxTotal: 1, fallback: true },
    note: 'transposed-letter typo — pg_trgm brand path',
  },
  {
    id: 'fused-northface',
    q: 'northface',
    relevantIds: ['evl_tnf_puffer'],
    brandIn: ['The North Face'],
    expect: { minTotal: 1, fallback: true },
    note: 'fused brand spelling — no substring match, trigram similarity must carry it',
  },

  // Structured-filter plumbing.
  {
    id: 'filter-jacket-category-men',
    q: 'jacket',
    category: 'men',
    relevantIds: [
      'evl_ralph_harrington',
      'evl_tnf_puffer',
      'evl_allsaints_biker',
      'evl_acne_trucker',
    ],
    brandIn: ['Ralph Lauren', 'The North Face', 'AllSaints', 'Acne Studios'],
    expect: { minTotal: 4, maxTotal: 4 },
    note: "exact-match category filter — 'men' here does NOT overmatch 'women' (equality, not substring)",
  },
  {
    id: 'filter-trainers-category-men-zero',
    q: 'trainers',
    category: 'men',
    expect: { maxTotal: 0 },
    note: 'honest narrowing: trainers items are sneakers-category — filtered to zero, not loosened',
  },
  {
    id: 'filter-trainers-brands',
    q: 'trainers',
    brands: ['Nike', 'Adidas'],
    relevantIds: ['evl_nike_jordan', 'evl_adidas_samba'],
    brandIn: ['Nike', 'Adidas'],
    expect: { minTotal: 2, maxTotal: 2 },
    note: 'multi-brand array filter plumbing',
  },
  {
    id: 'filter-sneakers-size-uk8',
    q: 'sneakers',
    sizes: ['UK 8'],
    relevantIds: ['evl_nike_dunk', 'evl_nb_550'],
    brandIn: ['Nike', 'New Balance'],
    expect: { minTotal: 2, maxTotal: 2 },
    note: 'sizes[] array filter — UK 9 Jordan and UK 10 Samba excluded',
  },
  {
    id: 'filter-sunglasses-condition-nwt',
    q: 'sunglasses',
    condition: 'New with tags',
    relevantIds: ['evl_celine_sunglasses'],
    brandIn: ['Celine'],
    expect: { minTotal: 1, maxTotal: 1 },
  },
  {
    id: 'filter-dress-condition-nwt-zero',
    q: 'dress',
    condition: 'New with tags',
    expect: { maxTotal: 0 },
    note: 'no NWT dresses in corpus — filter must narrow to an honest empty page',
  },
  {
    id: 'filter-jacket-price-band',
    q: 'jacket',
    priceMin: 100,
    priceMax: 160,
    relevantIds: ['evl_tnf_puffer', 'evl_allsaints_biker', 'evl_acne_trucker'],
    brandIn: ['The North Face', 'AllSaints', 'Acne Studios'],
    expect: { minTotal: 3, maxTotal: 3 },
    note: 'priceMin+priceMax band — £85 Harrington excluded below the floor',
  },
  {
    id: 'filter-nike-price-floor-zero',
    q: 'nike',
    priceMax: 20,
    expect: { maxTotal: 0 },
    note: 'price ceiling below every Nike row — honest zero, not an unfiltered fall-through',
  },
  {
    id: 'filter-jacket-sustainable',
    q: 'jacket',
    sustainableOnly: true,
    relevantIds: ['evl_tnf_puffer', 'evl_allsaints_biker'],
    brandIn: ['The North Face', 'AllSaints'],
    expect: { minTotal: 2, maxTotal: 2 },
    note: "sustainability A/B gate — ungraded Ralph Lauren and Acne jackets excluded",
  },
  {
    id: 'category-alias-hobbies',
    q: 'pokemon',
    category: 'hobbies',
    relevantIds: ['evl_pokemon_cards'],
    categoryIn: ['Hobbies & collectables'],
    expect: { minTotal: 1, maxTotal: 1 },
    note: "taxonomy alias resolution — 'hobbies' must reach rows stored as 'Hobbies & collectables'",
  },

  // Sort plumbing beyond price_asc.
  {
    id: 'sort-price-desc-dress',
    q: 'dress',
    category: 'women',
    sort: 'price_desc',
    relevantIds: ['evl_realisation_dress', 'evl_zara_dress'],
    categoryIn: ['women'],
    expect: { minTotal: 2, maxTotal: 2 },
    note: 'price_desc leg — same honest set, descending order',
  },

  // Sold scope.
  {
    id: 'sold-boots-excluded',
    q: 'boots',
    expect: { maxTotal: 0 },
    note: 'the only boots row is sold — an in-demand term must still show an honest zero page',
  },
  {
    id: 'include-sold-boots',
    q: 'boots',
    includeSold: true,
    relevantIds: ['evl_isabel_boots'],
    brandIn: ['Isabel Marant'],
    expect: { minTotal: 1, maxTotal: 1 },
    note: '"Sold items" toggle reaches the sold ledger beyond the Nike crewneck',
  },

  // Guardrails & hard negatives.
  {
    id: 'guard-men-substring-overmatch',
    q: 'men',
    categoryIn: ['men'],
    expect: { minTotal: 9, maxTotal: 9 },
    note: "W33 word-boundary fix: 'men' used to match inside category 'women' via substring — the categorical legs now anchor on \\m…\\M, so exactly the nine men-category rows surface and precision is honest",
  },
  {
    id: 'zero-balenciaga',
    q: 'balenciaga',
    expect: { maxTotal: 0 },
    note: 'unstocked brand — neither lexemes nor trigrams should hallucinate a match',
  },
  {
    id: 'zero-rolex',
    q: 'rolex',
    expect: { maxTotal: 0 },
    note: 'unstocked brand in a stocked category — the Seiko watch is NOT a relevant substitute',
  },
  {
    id: 'zero-prada-bag',
    q: 'prada bag',
    expect: { maxTotal: 0 },
    note: 'unstocked brand + stocked item type — bag-category rows must not leak in via partial match',
  },
  {
    id: 'zero-streetwear',
    q: 'streetwear',
    expect: { maxTotal: 0 },
    note: 'real browse-category vocabulary with no stored category/lexeme — honest zero',
  },
];
