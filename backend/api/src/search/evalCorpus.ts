/**
 * Search-eval fixture corpus (W28-H).
 *
 * A small deterministic corpus standing in for `listings` / `users` /
 * `taxonomy_nodes` so the `/search/listings` relevance path
 * (`computeSearchResults` in routes/searchExtended.ts) can be exercised
 * without a live Postgres. The fixture pool in evalFixturePool.ts
 * re-implements the documented SQL semantics over these rows.
 *
 * PROVENANCE — the corpus is derived, not invented:
 *   - categories/brands/conditions/sizes come from the canonical taxonomy
 *     seed in src/db/migrations/171_taxonomy.sql
 *   - listing rows are modelled on the web fixture corpus
 *     (web/src/lib/data/fixtures.ts LISTINGS) — same brands, same
 *     mixed-vocabulary category spellings ('sneakers', 'men', 'Hobbies &
 *     collectables') that l.category actually carries in production.
 *
 * SCOPE — this is a corpus eval of our own judged set, not a production
 * quality claim. Postgres ts_rank_cd/pg_trgm are approximated in JS; a
 * production-grade number requires `eval:search --live` against staging.
 */

export interface EvalListingRow {
  id: string;
  seller_id: string;
  title: string;
  description: string;
  price_gbp: string;
  image_url: string | null;
  created_at: string;
  brand: string | null;
  size: string | null;
  condition: string | null;
  category: string | null;
  status: 'active' | 'sold' | 'draft';
  sustainability_grade: string | null;
}

export interface EvalUserRow {
  id: string;
  username: string;
  reach_state: 'normal' | 'limited' | 'suspended';
}

export interface EvalTaxonomyRow {
  id: string;
  display_key: string;
  name: string;
  type: 'category';
  synonyms: string[];
}

export const EVAL_USERS: EvalUserRow[] = [
  { id: 'evu_marie', username: 'mariefullery', reach_state: 'normal' },
  { id: 'evu_scott', username: 'scott_art', reach_state: 'normal' },
  { id: 'evu_dan', username: 'dankdunksuk', reach_state: 'normal' },
  { id: 'evu_archive', username: 'archive.thread', reach_state: 'normal' },
  // A reach-'limited' seller: still surfaced, down-ranked on scored sorts.
  { id: 'evu_ltd', username: 'limited.seller', reach_state: 'limited' },
  // A suspended seller: excluded from distribution entirely — the eval
  // asserts nothing they list ever surfaces.
  { id: 'evu_sus', username: 'suspended.seller', reach_state: 'suspended' },
];

/**
 * Category alias rows mirror the `type = 'category'` slice of migration
 * 171's taxonomy_nodes seed — enough to exercise the alias-resolution path
 * (`hobbies` → stored spellings include 'hobbies & collectables').
 */
export const EVAL_TAXONOMY_CATEGORIES: EvalTaxonomyRow[] = [
  { id: 'women', display_key: 'women', name: 'Women', type: 'category', synonyms: [] },
  { id: 'men', display_key: 'men', name: 'Men', type: 'category', synonyms: [] },
  { id: 'designer', display_key: 'designer', name: 'Designer', type: 'category', synonyms: [] },
  { id: 'kids', display_key: 'kids', name: 'Kids', type: 'category', synonyms: [] },
  { id: 'home', display_key: 'home', name: 'Home', type: 'category', synonyms: [] },
  { id: 'electronics', display_key: 'electronics', name: 'Electronics', type: 'category', synonyms: [] },
  { id: 'entertainment', display_key: 'entertainment', name: 'Entertainment', type: 'category', synonyms: [] },
  { id: 'hobbies', display_key: 'hobbies', name: 'Hobbies & collectables', type: 'category', synonyms: ['hobbies & collectables'] },
  { id: 'sports', display_key: 'sports', name: 'Sports', type: 'category', synonyms: ['sportswear'] },
  { id: 'cars', display_key: 'cars', name: 'Cars', type: 'category', synonyms: [] },
  { id: 'yachts', display_key: 'yachts', name: 'Yachts', type: 'category', synonyms: [] },
];

const L = (row: EvalListingRow): EvalListingRow => row;

export const EVAL_LISTINGS: EvalListingRow[] = [
  L({
    id: 'evl_ysl_knit', seller_id: 'evu_marie',
    title: 'Yves Saint Laurent Wool Sweater',
    description: 'Beautiful YSL wool sweater in great condition. Barely worn, no signs of wear. Ribbed cuffs and hem, classic fit.',
    price_gbp: '200.00', image_url: 'https://cdn.example.com/evl_ysl_knit.jpg',
    created_at: '2026-09-18T10:00:00Z',
    brand: 'Yves Saint Laurent', size: 'M', condition: 'Very good',
    category: 'women', status: 'active', sustainability_grade: 'A',
  }),
  L({
    id: 'evl_nike_jordan', seller_id: 'evu_dan',
    title: 'Nike Air Jordan 1 Retro High OG',
    description: 'Chicago colourway trainers. Worn a handful of times, minimal creasing. Box included, no lid.',
    price_gbp: '145.00', image_url: 'https://cdn.example.com/evl_nike_jordan.jpg',
    created_at: '2026-09-20T09:00:00Z',
    brand: 'Nike', size: 'UK 9', condition: 'Very good',
    category: 'sneakers', status: 'active', sustainability_grade: 'B',
  }),
  L({
    id: 'evl_nike_dunk', seller_id: 'evu_dan',
    title: 'Nike Dunk Low Panda',
    description: 'Panda colourway, light outsole wear. Cleaned and ready to ship.',
    price_gbp: '95.00', image_url: 'https://cdn.example.com/evl_nike_dunk.jpg',
    created_at: '2026-09-19T09:00:00Z',
    brand: 'Nike', size: 'UK 8', condition: 'Good',
    category: 'sneakers', status: 'active', sustainability_grade: null,
  }),
  L({
    id: 'evl_levis_501', seller_id: 'evu_archive',
    title: "Vintage Levi's 501 Jeans",
    description: '90s 501s, perfect wash and fade. Button fly, no repairs needed.',
    price_gbp: '38.00', image_url: 'https://cdn.example.com/evl_levis_501.jpg',
    created_at: '2026-09-12T16:00:00Z',
    brand: "Levi's", size: 'W32 L32', condition: 'Good',
    category: 'men', status: 'active', sustainability_grade: 'A',
  }),
  L({
    id: 'evl_chanel_flap', seller_id: 'evu_marie',
    title: 'Chanel Classic Flap Bag',
    description: 'Black caviar leather with gold hardware. Comes with dust bag and authenticity card.',
    price_gbp: '4200.00', image_url: 'https://cdn.example.com/evl_chanel_flap.jpg',
    created_at: '2026-09-21T11:00:00Z',
    brand: 'Chanel', size: 'One size', condition: 'Very good',
    category: 'bags', status: 'active', sustainability_grade: null,
  }),
  L({
    id: 'evl_hermes_scarf', seller_id: 'evu_marie',
    title: 'Hermès Silk Scarf 90',
    description: 'Carré 90 in silk twill. Minor marks on the hand-rolled hem, otherwise crisp.',
    price_gbp: '180.00', image_url: 'https://cdn.example.com/evl_hermes_scarf.jpg',
    created_at: '2026-09-17T08:30:00Z',
    brand: 'Hermès', size: 'One size', condition: 'Good',
    category: 'accessories', status: 'active', sustainability_grade: 'A',
  }),
  L({
    id: 'evl_ralph_harrington', seller_id: 'evu_scott',
    title: 'Polo Ralph Lauren Harrington Jacket',
    description: 'Classic Harrington jacket in navy. Light fading at the collar, tartan lining intact.',
    price_gbp: '85.00', image_url: 'https://cdn.example.com/evl_ralph_harrington.jpg',
    created_at: '2026-09-15T14:30:00Z',
    brand: 'Ralph Lauren', size: 'L', condition: 'Good',
    category: 'men', status: 'active', sustainability_grade: null,
  }),
  L({
    id: 'evl_tnf_puffer', seller_id: 'evu_scott',
    title: 'The North Face 1996 Nuptse Jacket',
    description: 'Black TNF puffer jacket, 700 fill down. No tears, zips run smooth.',
    price_gbp: '110.00', image_url: 'https://cdn.example.com/evl_tnf_puffer.jpg',
    created_at: '2026-09-16T12:00:00Z',
    brand: 'The North Face', size: 'M', condition: 'Very good',
    category: 'men', status: 'active', sustainability_grade: 'B',
  }),
  L({
    id: 'evl_realisation_dress', seller_id: 'evu_marie',
    title: 'Silk Slip Dress',
    description: 'Réalisation Par silk slip dress in a floral print. Bias cut, adjustable straps.',
    price_gbp: '95.00', image_url: 'https://cdn.example.com/evl_realisation_dress.jpg',
    created_at: '2026-09-14T10:00:00Z',
    brand: 'Réalisation Par', size: 'S', condition: 'Very good',
    category: 'women', status: 'active', sustainability_grade: null,
  }),
  L({
    id: 'evl_zara_dress', seller_id: 'evu_marie',
    title: 'Zara Satin Midi Dress',
    description: 'Satin midi dress with side slit. Worn once for a wedding.',
    price_gbp: '25.00', image_url: 'https://cdn.example.com/evl_zara_dress.jpg',
    created_at: '2026-09-22T09:00:00Z',
    brand: 'Zara', size: 'M', condition: 'Very good',
    category: 'women', status: 'active', sustainability_grade: null,
  }),
  L({
    id: 'evl_iphone13', seller_id: 'evu_scott',
    title: 'iPhone 13 128GB Midnight',
    description: 'Unlocked smartphone, battery health 89%. Light scratches on the frame, screen pristine.',
    price_gbp: '320.00', image_url: 'https://cdn.example.com/evl_iphone13.jpg',
    created_at: '2026-09-23T08:00:00Z',
    brand: 'Apple', size: null, condition: 'Good',
    category: 'electronics', status: 'active', sustainability_grade: null,
  }),
  L({
    id: 'evl_pokemon_cards', seller_id: 'evu_dan',
    title: 'Pokémon Trading Card Bundle — Base Set',
    description: 'Bundle of 40 Pokémon trading cards incl. holographic Charizard. Sleeved since new.',
    price_gbp: '60.00', image_url: 'https://cdn.example.com/evl_pokemon_cards.jpg',
    created_at: '2026-09-24T10:00:00Z',
    brand: null, size: null, condition: 'Very good',
    category: 'Hobbies & collectables', status: 'active', sustainability_grade: null,
  }),
  L({
    id: 'evl_adidas_samba', seller_id: 'evu_dan',
    title: 'Adidas Samba OG White',
    description: 'Classic Samba trainers in white leather. Some creasing at the toe box.',
    price_gbp: '55.00', image_url: 'https://cdn.example.com/evl_adidas_samba.jpg',
    created_at: '2026-09-25T10:00:00Z',
    brand: 'Adidas', size: 'UK 10', condition: 'Good',
    category: 'sneakers', status: 'active', sustainability_grade: 'B',
  }),
  L({
    id: 'evl_carhartt_cargo', seller_id: 'evu_scott',
    title: 'Carhartt WIP Cargo Trousers',
    description: 'Black ripstop cargo trousers, relaxed fit. Faded evenly, no stains.',
    price_gbp: '45.00', image_url: 'https://cdn.example.com/evl_carhartt_cargo.jpg',
    created_at: '2026-09-26T10:00:00Z',
    brand: 'Carhartt WIP', size: 'W32', condition: 'Good',
    category: 'men', status: 'active', sustainability_grade: null,
  }),
  L({
    id: 'evl_lego_set', seller_id: 'evu_dan',
    title: 'LEGO Creator Expert Vestas Wind Turbine',
    description: 'Complete set with instructions and box. All pieces counted and bagged.',
    price_gbp: '140.00', image_url: 'https://cdn.example.com/evl_lego_set.jpg',
    created_at: '2026-09-27T10:00:00Z',
    brand: 'LEGO', size: null, condition: 'Very good',
    category: 'kids', status: 'active', sustainability_grade: null,
  }),
  L({
    id: 'evl_cast_iron', seller_id: 'evu_marie',
    title: 'Le Creuset Cast Iron Casserole 24cm',
    description: 'Cerise round casserole. Interior enamel clean, small chip on the lid rim.',
    price_gbp: '95.00', image_url: 'https://cdn.example.com/evl_cast_iron.jpg',
    created_at: '2026-09-28T10:00:00Z',
    brand: 'Le Creuset', size: 'One size', condition: 'Good',
    category: 'home', status: 'active', sustainability_grade: 'A',
  }),
  L({
    id: 'evl_cycling_jersey', seller_id: 'evu_scott',
    title: 'Rapha Pro Team Cycling Jersey',
    description: 'Short-sleeve aero jersey in navy. Race-fit, used for one season.',
    price_gbp: '50.00', image_url: 'https://cdn.example.com/evl_cycling_jersey.jpg',
    created_at: '2026-09-29T10:00:00Z',
    brand: 'Rapha', size: 'M', condition: 'Good',
    category: 'sports', status: 'active', sustainability_grade: null,
  }),
  L({
    id: 'evl_hm_shirt', seller_id: 'evu_scott',
    title: 'H&M Linen Blend Shirt',
    description: 'Relaxed-fit linen blend shirt in beige. Washed but unworn.',
    price_gbp: '12.00', image_url: 'https://cdn.example.com/evl_hm_shirt.jpg',
    created_at: '2026-09-30T10:00:00Z',
    brand: 'H&M', size: 'L', condition: 'New with tags',
    category: 'men', status: 'active', sustainability_grade: 'B',
  }),
  L({
    id: 'evl_palace_deck', seller_id: 'evu_ltd',
    title: 'Palace Skateboard Deck — Tri-Ferg',
    description: '8.1 deck, still in shrink. Limited print run.',
    price_gbp: '70.00', image_url: 'https://cdn.example.com/evl_palace_deck.jpg',
    created_at: '2026-10-01T10:00:00Z',
    brand: 'Palace', size: 'One size', condition: 'New with tags',
    category: 'sports', status: 'active', sustainability_grade: null,
  }),
  L({
    id: 'evl_supreme_hoodie', seller_id: 'evu_sus',
    title: 'Supreme Box Logo Hoodie',
    description: 'Grey heather bogo hoodie. Seller currently suspended pending review.',
    price_gbp: '300.00', image_url: 'https://cdn.example.com/evl_supreme_hoodie.jpg',
    created_at: '2026-10-02T10:00:00Z',
    brand: 'Supreme', size: 'M', condition: 'Very good',
    category: 'men', status: 'active', sustainability_grade: null,
  }),
  L({
    id: 'evl_nike_crewneck_sold', seller_id: 'evu_dan',
    title: 'Nike Vintage Crewneck Sweatshirt',
    description: '90s Nike crewneck in heather grey. Sold last week.',
    price_gbp: '40.00', image_url: 'https://cdn.example.com/evl_nike_crewneck_sold.jpg',
    created_at: '2026-09-10T10:00:00Z',
    brand: 'Nike', size: 'L', condition: 'Good',
    category: 'men', status: 'sold', sustainability_grade: null,
  }),
  L({
    id: 'evl_gucci_loafers', seller_id: 'evu_marie',
    title: 'Gucci Horsebit Leather Loafers',
    description: 'Black leather horsebit loafers. Resoled once, plenty of life left.',
    price_gbp: '260.00', image_url: 'https://cdn.example.com/evl_gucci_loafers.jpg',
    created_at: '2026-10-03T10:00:00Z',
    brand: 'Gucci', size: 'UK 8', condition: 'Good',
    category: 'designer', status: 'active', sustainability_grade: null,
  }),
];
