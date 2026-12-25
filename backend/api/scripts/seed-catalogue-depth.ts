/**
 * Catalogue Depth Seed — the data plane the flagship surfaces read from.
 *
 * WHY THIS EXISTS
 * The contracts are deep and the catalogue is not: before this wave the live
 * database carried 20 listings, every one with attributes = '{}', 26 image rows,
 * 5 orders and 2 reviews. Facet rails therefore had no rows to count, colour and
 * material options were empty, category and brand shelves had nothing to render,
 * search returned 0 for most queries, and every seller trust signal was a single
 * review at best. A surface that is correctly wired to an empty table is
 * indistinguishable from a shallow surface to the person using the app, so this
 * script is the precondition for the visual and functional depth the campaign is
 * chasing — not a substitute for it.
 *
 * CONTRACT DISCIPLINE
 *  - Vocabulary is read from the live database, never hardcoded: categories,
 *    brands, colours, materials, conditions and sizes all come from
 *    taxonomy_nodes. A name the product does not recognise is dropped, so the
 *    seed cannot mint a brand, colour or size the composer could not produce.
 *  - `category` is the root department node id (the /category/[slug] contract the
 *    browse rails and RefinementRail use) and `subcategory` is the leaf node id
 *    (the ?sub=<node id> contract and the key lib/categoryAttributes.ts maps).
 *  - Attribute keys and value grammars come from
 *    lib/categoryAttributes.ts via resolveCategoryAttributeSchema, so declared
 *    attributes (boxIncluded, hardwareCondition, sealed, functionalCondition,
 *    year/mileageKm…) are present where the product requires them and absent
 *    where it does not. listings.colour / listings.material are generated from
 *    these values by migration 418 — that is what makes the facet rails real.
 *  - Buyer-protection fees on seeded orders come from
 *    lib/orderPricing.calculatePlatformChargeGbp, the same function checkout
 *    uses, so no money number in the seed is invented.
 *  - Sold listings are sold honestly: each one carries an order row and, where a
 *    review exists, a review row with a rating the seller aggregate can count.
 *
 * DETERMINISM
 * A fixed seed and a fixed iteration order make every id, title, price and image
 * assignment reproducible, and every write is an upsert — running this twice is
 * idempotent, which is what makes it safe to use as the development data plane.
 *
 * Usage:  npm --prefix backend/api run seed:depth
 *         (optional) -- --reset  to delete the previous depth rows first
 */
import { createHash } from 'node:crypto';
import { Pool } from 'pg';
import { hashPassword } from '../src/lib/auth.js';
import { resolveCategoryAttributeSchema, type ListingAttributes } from '../src/lib/categoryAttributes.js';
import { calculatePlatformChargeGbp } from '../src/lib/orderPricing.js';
import { CATALOGUE_SPEC } from './catalogue-depth-catalogue.js';
import {
  AVATAR_POOL,
  BRAND_TIERS,
  MEDIA_POOLS,
  MODEL_BRANDS,
  type BrandTier,
  type KindSpec,
  type SizeSystem,
} from './catalogue-depth-vocabulary.js';

const DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgresql://thryftverse:thryftverse@localhost:5432/thryftverse';

/** Fixed so the whole catalogue is reproducible across runs and machines. */
const GENERATION_SEED = 0x54_48_52_59; // 'THRY'
const SELLER_PASSWORD = 'seed12345';
/** Mirrors the quote version the live checkout stamps on its orders. */
const QUOTE_VERSION = 'commerce-gbp-2026-07-28.1';

// ── Deterministic randomness ──────────────────────────────────────────────

function makeRandom(seed: number) {
  let state = seed >>> 0;
  return function random(): number {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const random = makeRandom(GENERATION_SEED);

function intBetween(min: number, max: number): number {
  return Math.floor(random() * (max - min + 1)) + min;
}

function pick<T>(items: readonly T[]): T {
  if (items.length === 0) throw new Error('Cannot pick from an empty set');
  return items[Math.floor(random() * items.length)]!;
}

function chance(probability: number): boolean {
  return random() < probability;
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function pence(amountGbp: number): number {
  return Math.round(amountGbp * 100);
}

function fromPence(penceValue: number): number {
  return Math.round(penceValue) / 100;
}

const DAY_MS = 86_400_000;
const NOW = Date.now();

function daysAgo(days: number): Date {
  return new Date(NOW - Math.round(days * DAY_MS));
}

// ── Live vocabulary ─────────────────────────────────────────────────────

interface TaxonomyVocabulary {
  nodeById: Map<string, { id: string; name: string; type: string; parentId: string | null }>;
  roots: string[];
  leavesByRoot: Map<string, string[]>;
  brandsByExactName: Map<string, string>;
  colours: string[];
  materials: string[];
  conditions: string[];
  sizesBySystem: Map<SizeSystem, string[]>;
}

async function loadVocabulary(db: Pool): Promise<TaxonomyVocabulary> {
  const nodes = await db.query<{
    id: string; name: string; type: string; parent_id: string | null;
  }>(`SELECT id, name, type, parent_id FROM taxonomy_nodes WHERE is_active = true`);
  const vocabulary: TaxonomyVocabulary = {
    nodeById: new Map(),
    roots: [],
    leavesByRoot: new Map(),
    brandsByExactName: new Map(),
    colours: [],
    materials: [],
    conditions: [],
    sizesBySystem: new Map(),
  };
  for (const row of nodes.rows) {
    vocabulary.nodeById.set(row.id, { id: row.id, name: row.name, type: row.type, parentId: row.parent_id });
    if (row.type === 'category' && !row.parent_id) vocabulary.roots.push(row.id);
    if (row.type === 'category' && row.parent_id) {
      const siblings = vocabulary.leavesByRoot.get(row.parent_id) ?? [];
      siblings.push(row.id);
      vocabulary.leavesByRoot.set(row.parent_id, siblings);
    }
    if (row.type === 'brand') vocabulary.brandsByExactName.set(row.name, row.name);
    if (row.type === 'colour') vocabulary.colours.push(row.name);
    if (row.type === 'material') vocabulary.materials.push(row.name);
    if (row.type === 'condition') vocabulary.conditions.push(row.name);
    if (row.type === 'size') {
      const system = sizeSystemOf(row.id);
      if (system) {
        const names = vocabulary.sizesBySystem.get(system) ?? [];
        names.push(row.name);
        vocabulary.sizesBySystem.set(system, names);
      }
    }
  }
  return vocabulary;
}

function sizeSystemOf(sizeNodeId: string): SizeSystem | null {
  if (sizeNodeId === 'size-one-size') return 'one-size';
  if (sizeNodeId.startsWith('size-uk-')) return 'uk';
  if (sizeNodeId.startsWith('size-us-')) return 'us';
  if (sizeNodeId.startsWith('size-eu-')) return 'eu';
  if (sizeNodeId.startsWith('size-waist-')) return 'waist';
  if (/^size-(xxs|xs|s|m|l|xl|xxl|3xl)$/.test(sizeNodeId)) return 'alpha';
  return null;
}

// ── Generated rows ──────────────────────────────────────────────────────

interface GeneratedImage { url: string; width: number; height: number; focalX: number; focalY: number }

interface GeneratedListing {
  id: string;
  sellerId: string;
  title: string;
  description: string;
  priceGbp: number;
  originalPriceGbp: number;
  status: 'active' | 'sold' | 'paused';
  categoryRoot: string;
  subcategoryLeaf: string;
  brand: string | null;
  size: string | null;
  condition: string;
  noun: string;
  attributes: ListingAttributes;
  materialComposition: string | null;
  weightKg: number | null;
  shippingMethod: 'tracked' | 'standard';
  shippingPayer: 'seller' | 'buyer';
  shippingOptions: unknown;
  returnPolicy: unknown;
  acceptsOffers: boolean;
  minOfferPct: number | null;
  quantityAvailable: number;
  sustainabilityTags: string[];
  createdAt: Date;
  images: GeneratedImage[];
}

/**
 * Model lines, applied only to brands that genuinely ship the silhouette.
 * A seed that wrote 'Zara Air Max 90' would be inventing a product.
 */
const BRAND_MODELS: Record<string, string[]> = {
  Nike: ['Air Max 90', 'Dunk Low', 'Air Force 1'],
  Adidas: ['Samba', 'Gazelle', 'Campus 00s'],
  'New Balance': ['990', '550'],
  Converse: ['Chuck 70', 'One Star'],
  Vans: ['Old Skool', 'Slip-On'],
  Puma: ['Suede', 'Clyde'],
  Asics: ['Gel-Kayano', 'Mexico 66'],
  "Levi's": ['501 Original', '511'],
  Barbour: ['Beaufort Wax', 'Ashby Quilted'],
  'Dr. Martens': ['1460', '2976'],
  'Ralph Lauren': ['Polo Overshirt', 'Rugby Shirt'],
  'The North Face': ['Nuptse Puffer'],
  Champion: ['Reverse-Weave Hoodie'],
  Carhartt: ['Detroit Jacket', 'Double Knee Pant'],
};

/**
 * Flaw language is what makes a resale listing read as a person wrote it, and
 * it is the part a buyer actually acts on. Kept specific and unflattering.
 */
const FLAWS: Record<string, string[]> = {
  apparel: [
    'a faint mark on the left cuff, pictured in the last frame',
    'one replaced button, matched',
    'light pilling under the arms',
    'a small repair at the inner hem, neatly done',
    'no faults I can find',
  ],
  shoes: [
    'light creasing on the toe box',
    'a scuff on the left heel counter',
    'mild wear where the upper meets the sole',
    'no notable faults',
  ],
  bags: [
    'a shadow on the base from use',
    'light marking where the handle is fixed',
    'a hairline scratch on the hardware, visible close up',
    'no notable marks',
  ],
  accessories: ['light marking on the caseback', 'a faint mark on the clasp', 'no visible faults'],
  beauty: ['the outer box is creased at one corner', 'packaging is plain'],
  device: ['a mark on the rear housing', 'light wear on the paintwork', 'a hairline in the screen protector only'],
  collectable: ['age-toning consistent with the period', 'light foxing on the outer sleeve', 'one bruised corner, shown in the last frame'],
  media: ['a previous owner’s bookplate inside the front cover', 'light shelf wear to the spine'],
  home: ['one small old chip on the underside', 'light marks consistent with age'],
};

/**
 * Garment measurements in the description are the disclosure Vinted buyers use to
 * decide, and listings.attributes cannot carry them (lib/categoryAttributes.ts
 * declares no measurements key for apparel), so they belong in the copy.
 */
function describeListing(kind: KindSpec, conditionName: string, attributes: ListingAttributes): string {
  const flaws = FLAWS[kind.attrs] ?? FLAWS.collectable!;
  const parts: string[] = [`${conditionName} — ${pick(flaws)}.`];
  if (kind.attrs === 'apparel') {
    parts.push(`Measured flat: chest ${intBetween(46, 62)} cm, shoulder ${intBetween(40, 52)} cm, length ${intBetween(58, 104)} cm.`);
  }
  if (kind.attrs === 'shoes') {
    parts.push('Insoles are clean, sole wear is even and there is no tread damage.');
  }
  if (kind.attrs === 'bags') {
    parts.push('Interior is clean and dry, and the closure seats fully.');
  }
  if (kind.attrs === 'device') {
    parts.push(`Tested across ${intBetween(2, 20)} sessions before listing. Wiped and charged before posting.`);
  }
  if (kind.attrs === 'beauty') {
    parts.push(attributes.sealed === true ? 'Sealed, cellophane intact, batch code legible.' : 'Tester bottle, kept cool and dark since purchase.');
  }
  if (typeof attributes.material === 'string') {
    parts.push(`Material as declared: ${attributes.material}.`);
  }
  if (kind.attrs === 'collectable' || kind.attrs === 'media') {
    parts.push('As photographed. Provenance note included with the item.');
  }
  parts.push('From a smoke-free UK home. Posted within one working day.');
  return parts.join(' ');
}

function titleFor(brand: string | null, kind: KindSpec, colourName: string | null): string {
  const models = brand && MODEL_BRANDS.has(brand) ? BRAND_MODELS[brand] : undefined;
  if (models) {
    const line = pick(models);
    return colourName && chance(0.55) ? `${brand} ${line} ${colourName}` : `${brand} ${line}`;
  }
  const noun = pick(kind.nouns);
  return brand ? `${brand} ${noun}` : noun;
}

/**
 * Crop geometry per subject. Garments keep the silhouette (portrait crops,
 * focal point above centre so hems are not cut); objects and watches keep a
 * square frame centred on the piece; furniture and interiors take the wide
 * crop. media_width/height match the crop the URL actually requests, so the
 * feed can lay tiles out from the real ratio instead of guessing.
 */
const PORTRAIT = [
  { w: 1000, h: 1250 },
  { w: 900, h: 1350 },
  { w: 1080, h: 1350 },
];
const SQUARE = [{ w: 1100, h: 1100 }, { w: 1000, h: 1000 }];
const WIDE = [{ w: 1200, h: 900 }, { w: 1400, h: 1050 }];
const MIXED = [...PORTRAIT, ...SQUARE];

const FOCAL: Record<string, { x: number; y: number }> = {
  apparel: { x: 0.5, y: 0.38 },
  shoes: { x: 0.5, y: 0.5 },
  bags: { x: 0.5, y: 0.46 },
  accessories: { x: 0.5, y: 0.5 },
  beauty: { x: 0.5, y: 0.5 },
  device: { x: 0.5, y: 0.5 },
  collectable: { x: 0.5, y: 0.5 },
  media: { x: 0.5, y: 0.5 },
  home: { x: 0.5, y: 0.5 },
};

function geometryFor(attrs: string): { w: number; h: number }[] {
  if (attrs === 'apparel') return PORTRAIT;
  if (attrs === 'shoes' || attrs === 'accessories' || attrs === 'beauty') return SQUARE;
  if (attrs === 'home' || attrs === 'media') return WIDE;
  return MIXED;
}

const IMAGE_COUNT: Record<string, [number, number]> = {
  apparel: [3, 5],
  shoes: [2, 4],
  bags: [2, 4],
  accessories: [2, 3],
  beauty: [1, 2],
  device: [2, 4],
  collectable: [2, 3],
  media: [1, 2],
  home: [2, 3],
};

const UNSPLASH_BASE = 'https://images.unsplash.com';

function imageSetFor(
  poolKey: string,
  attrs: string,
  leafCursor: Map<string, number>,
): GeneratedImage[] {
  const pool = MEDIA_POOLS[poolKey] ?? MEDIA_POOLS.collectables!;
  const geometry = geometryFor(attrs);
  const focal = FOCAL[attrs] ?? FOCAL.collectable!;
  const [minCount, maxCount] = IMAGE_COUNT[attrs] ?? [1, 3];
  const count = intBetween(minCount, maxCount);
  // Round-robin the primary frame inside the department so adjacent tiles in a
  // feed never repeat a photograph, then draw the remaining frames from the
  // rest of the same subject pool.
  const cursor = leafCursor.get(poolKey) ?? 0;
  const primaryIndex = cursor % pool.length;
  leafCursor.set(poolKey, cursor + 1);
  const chosen = new Set<number>([primaryIndex]);
  while (chosen.size < Math.min(count, pool.length)) chosen.add(intBetween(0, pool.length - 1));
  const indices = [...chosen].slice(0, count);
  return indices.map((index, position) => {
    const crop = geometry[position % geometry.length]!;
    return {
      url: `${UNSPLASH_BASE}/${pool[index]}?w=${crop.w}&h=${crop.h}&fit=crop&q=80`,
      width: crop.w,
      height: crop.h,
      focalX: focal.x,
      focalY: position === 0 ? focal.y : 0.5,
    };
  });
}

// ── Size, brand and attribute resolution ───────────────────────────────

/**
 * Which part of a seeded size vocabulary is plausible for a department.
 * Intersected with the live vocabulary below; if the intersection is empty the
 * whole system is used, so a taxonomy change can never make the seed produce a
 * size the product has not declared.
 */
const SIZE_BANDS: Record<string, Partial<Record<SizeSystem, string[]>>> = {
  'women-shoes': { uk: ['UK 6', 'UK 7', 'UK 8'], eu: ['EU 39', 'EU 40', 'EU 41'] },
  'men-shoes': { uk: ['UK 9', 'UK 10', 'UK 11', 'UK 12'], eu: ['EU 42', 'EU 43', 'EU 44'] },
  'designer-shoes': { eu: ['EU 39', 'EU 40', 'EU 41', 'EU 42', 'EU 43', 'EU 44'] },
  'kids-shoes': { uk: ['UK 6', 'UK 7'], us: ['US 2', 'US 4', 'US 6'] },
  'spt-outdoor': { uk: ['UK 8', 'UK 9', 'UK 10', 'UK 11'] },
  'women-clothing': { waist: ['26', '28', '30', '32'] },
  'men-clothing': { waist: ['30', '32', '34', '36', '38'] },
};

function sizeFor(
  leaf: string,
  system: SizeSystem | undefined,
  vocabulary: TaxonomyVocabulary,
): string | null {
  if (!system) return null;
  const all = vocabulary.sizesBySystem.get(system) ?? [];
  if (all.length === 0) return null;
  const band = SIZE_BANDS[leaf]?.[system];
  if (band) {
    const allowed = band.filter((name) => all.includes(name));
    if (allowed.length > 0) return pick(allowed);
  }
  return pick(all);
}

function brandFor(tiers: BrandTier[], vocabulary: TaxonomyVocabulary): string | null {
  const pool: string[] = [];
  for (const tier of tiers) {
    for (const name of BRAND_TIERS[tier] ?? []) {
      const canonical = vocabulary.brandsByExactName.get(name);
      // 'Other' is the taxonomy's unbranded bucket — never a title subject.
      if (canonical && canonical !== 'Other') pool.push(canonical);
    }
  }
  // A department the spec gives no tier for (coins, stamps, books) is not a
  // branded one. Leaving the brand null keeps the brand facet honest.
  return pool.length === 0 ? null : pick(pool);
}

function vocabularyOnly(preferred: string[] | undefined, vocabulary: string[]): string[] {
  if (!preferred) return vocabulary;
  const allowed = preferred.filter((value) => vocabulary.includes(value));
  return allowed.length > 0 ? allowed : vocabulary;
}

const FIT_VALUES = ['slim', 'regular', 'relaxed', 'oversized'];
const BOX_CONDITIONS = ['pristine', 'worn', 'damaged'];
const HARDWARE_CONDITIONS = ['pristine', 'light-wear', 'visible-wear', 'tarnished'];
const FUNCTIONAL_STATES = ['fully-functional', 'partially-functional', 'for-parts-or-repair'];
const FORMATS = ['Hardcover', 'Paperback', 'Vinyl LP', 'DVD', 'Box set'];

/**
 * Attributes are written only for keys the product declares for this
 * department (resolveCategoryAttributeSchema), with values inside the constraint
 * grammar that validator describes. These two columns are generated from
 * attributes by migration 418, so this is also the only thing that gives the
 * colour and material facet rails rows to count.
 */
function attributesFor(
  kind: KindSpec,
  declared: Set<string>,
  colourName: string | null,
  materialName: string | null,
  noun: string,
): ListingAttributes {
  const attributes: ListingAttributes = {};
  if (declared.has('colour') && colourName) attributes.colour = colourName;
  if (declared.has('material') && materialName) attributes.material = materialName;
  if (declared.has('fit') && kind.fit) attributes.fit = pick(FIT_VALUES);
  // Flat-lay measurements — the Vinted-plus differentiator. Resale buyers
  // decide on numbers; Vinted only carries them as free text. Generated per
  // size system so the PDP Measurements row holds honest, plausible figures.
  if (declared.has('measurements') && kind.attrs === 'apparel' && chance(0.8)) {
    if (kind.size === 'waist') {
      attributes.measurements = `Waist ${intBetween(26, 40)} in · Inseam ${intBetween(28, 34)} in`;
    } else {
      attributes.measurements = `Chest ${intBetween(34, 46)} in · Length ${intBetween(24, 32)} in · Shoulder ${intBetween(15, 20)} in`;
    }
  }
  if (declared.has('boxIncluded')) {
    const boxed = chance(0.72);
    attributes.boxIncluded = boxed;
    if (declared.has('boxCondition') && boxed) {
      attributes.boxCondition = pick(BOX_CONDITIONS.slice(0, chance(0.7) ? 2 : 3));
    }
  }
  if (declared.has('hardwareCondition')) {
    attributes.hardwareCondition = pick(HARDWARE_CONDITIONS.slice(0, chance(0.75) ? 2 : 4));
    if (declared.has('dustBagIncluded')) attributes.dustBagIncluded = chance(0.55);
  }
  if (declared.has('sealed')) {
    const sealed = chance(0.7);
    attributes.sealed = sealed;
    if (!sealed && declared.has('volumeRemainingPct')) {
      attributes.volumeRemainingPct = intBetween(55, 95);
    }
  }
  if (declared.has('functionalCondition')) {
    attributes.functionalCondition = pick(FUNCTIONAL_STATES.slice(0, chance(0.8) ? 1 : 2));
    if (declared.has('model')) attributes.model = noun;
    if (declared.has('accessoriesIncluded')) {
      attributes.accessoriesIncluded = chance(0.6)
        ? 'Original charger and cable'
        : 'Item only, no packaging';
    }
    if (declared.has('batteryHealthPct') && /Phone|Laptop|Tablet|Watch|Console/i.test(noun)) {
      attributes.batteryHealthPct = intBetween(68, 99);
    }
  }
  if (declared.has('year')) attributes.year = intBetween(1968, 2024);
  if (declared.has('mileageKm')) attributes.mileageKm = intBetween(8_000, 140_000);
  if (declared.has('fuelType')) attributes.fuelType = pick(['petrol', 'diesel', 'hybrid', 'electric']);
  if (declared.has('gearbox')) attributes.gearbox = chance(0.5) ? 'manual' : 'automatic';
  if (declared.has('lengthM')) attributes.lengthM = intBetween(6, 15);
  if (declared.has('engineHours')) attributes.engineHours = intBetween(40, 900);
  if (declared.has('berth')) attributes.berth = `${intBetween(1, 4)} cabin`;
  if (declared.has('edition')) {
    attributes.edition = pick(['First edition', 'Limited run', 'Printed set', 'Numbered impression']);
    if (declared.has('grader')) {
      attributes.grader = pick(['CGC 7.0', 'PSA 8', 'BGS 6.5', 'Ungraded']);
      if (declared.has('gradeScore')) attributes.gradeScore = intBetween(6, 9);
    }
  }
  if (declared.has('format')) attributes.format = pick(FORMATS);
  if (declared.has('dimensions')) {
    attributes.dimensions = `${intBetween(20, 120)} × ${intBetween(20, 90)} cm`;
  }
  return attributes;
}

const SUSTAINABILITY_TAGS = [
  'pre-loved',
  'vintage',
  'sustainable-brand',
  'upcycled',
  'plastic-free-packaging',
];

const WEIGHT_BANDS: Record<string, [number, number]> = {
  apparel: [0.3, 1.6],
  shoes: [0.8, 2.2],
  bags: [0.5, 2.4],
  accessories: [0.1, 0.6],
  beauty: [0.2, 0.9],
  device: [0.4, 8],
  collectable: [0.2, 3],
  media: [0.3, 4],
  home: [1, 18],
};

// ── Sellers ─────────────────────────────────────────────────────────────

interface SellerPersona {
  id: string;
  username: string;
  displayName: string;
  location: string;
  bio: string;
}

const SELLER_PERSONAS: SellerPersona[] = [
  { id: 'deep_s1', username: 'northgate_closet', displayName: 'Amelia Northgate', location: 'Leeds, United Kingdom', bio: 'Womenswear archive. Everything measured flat before it is listed.' },
  { id: 'deep_s2', username: 'harrington_row', displayName: 'Thomas Harrington', location: 'London, United Kingdom', bio: 'Tailoring, outerwear and workwear. Twelve years of buying properly.' },
  { id: 'deep_s3', username: 'kobo_grails', displayName: 'Sami Okafor', location: 'Manchester, United Kingdom', bio: 'Sneakers and deadstock. Boxed unless the listing says otherwise.' },
  { id: 'deep_s4', username: 'atelier_vosges', displayName: 'Camille Aubert', location: 'Brighton, United Kingdom', bio: 'Designer bags and small leather goods. Receipts kept.' },
  { id: 'deep_s5', username: 'meridian_watch', displayName: 'Hugh Bellamy', location: 'Edinburgh, United Kingdom', bio: 'Horology only. Serviced before sale, papers with every piece.' },
  { id: 'deep_s6', username: 'quiet_larder', displayName: 'Nadia Hussain', location: 'Bristol, United Kingdom', bio: 'Home, tableware and objects with a use still left in them.' },
  { id: 'deep_s7', username: 'field_and_frame', displayName: 'Oliver Grant', location: 'Cardiff, United Kingdom', bio: 'Cameras, optics and the film that goes with them.' },
  { id: 'deep_s8', username: 'longtail_records', displayName: 'Priya Raman', location: 'Nottingham, United Kingdom', bio: 'Records, books and printed matter. Graded honestly.' },
  { id: 'deep_s9', username: 'greyline_outdoor', displayName: 'Fiona Mackay', location: 'Sheffield, United Kingdom', bio: 'Outdoor and technical clothing. Worn, washed, looked after.' },
  { id: 'deep_s10', username: 'small_hands_kids', displayName: 'Grace Whitfield', location: 'York, United Kingdom', bio: 'Children’s clothing in rotating sizes. Bundles encouraged.' },
];

async function seedSellers(db: Pool): Promise<string[]> {
  const passwordHash = await hashPassword(SELLER_PASSWORD);
  for (const persona of SELLER_PERSONAS) {
    const avatar = `https://images.unsplash.com/${AVATAR_POOL[persona.id.charCodeAt(persona.id.length - 1) % AVATAR_POOL.length]}?w=200&q=80`;
    await db.query(
      `INSERT INTO users (id, username, email, avatar, display_name, bio, location, role, password_hash, email_verified_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'user', $8, NOW())
       ON CONFLICT (id) DO UPDATE SET
         username = EXCLUDED.username,
         display_name = EXCLUDED.display_name,
         bio = EXCLUDED.bio,
         location = EXCLUDED.location`,
      [persona.id, persona.username, `${persona.username}@thryftverse.test`, avatar, persona.displayName, persona.bio, persona.location, passwordHash],
    );
  }
  // The four named seed personas from seed-dev-data stay in the rotation so the
  // catalogue and the existing demo logins share one seller set.
  const existing = await db.query<{ id: string }>(
    `SELECT id FROM users WHERE id IN ('seed_u1','seed_u2','seed_u3','seed_u4')`
  );
  const ids = [...SELLER_PERSONAS.map((p) => p.id), ...existing.rows.map((r) => r.id)];
  console.log(`[depth] ${ids.length} sellers in rotation`);
  return ids;
}

// ── Listing generation ───────────────────────────────────────────────────

function chooseCondition(allowed: string[]): string {
  const weights: [string, number][] = [
    ['New with tags', 0.16],
    ['Very good', 0.4],
    ['Good', 0.32],
    ['Satisfactory', 0.12],
  ];
  const usable = weights.filter(([name]) => allowed.includes(name));
  if (usable.length === 0) return pick(allowed);
  const roll = random() * usable.reduce((sum, [, w]) => sum + w, 0);
  let running = 0;
  for (const [name, weight] of usable) {
    running += weight;
    if (roll <= running) return name;
  }
  return usable[usable.length - 1]![0];
}

function priceFor(kind: KindSpec): { priceGbp: number; originalPriceGbp: number } {
  const price = intBetween(kind.resale[0], kind.resale[1]);
  const retail = price * (kind.retailMult[0] + random() * (kind.retailMult[1] - kind.retailMult[0]));
  const step = retail > 400 ? 10 : 5;
  return { priceGbp: price, originalPriceGbp: Math.max(price + 5, Math.round(retail / step) * step) };
}

function shippingFor(payer: 'seller' | 'buyer'): unknown {
  const dispatchDays = intBetween(1, 3);
  if (payer === 'seller') {
    return {
      mode: 'free',
      options: [{ key: 'free', label: 'Free tracked delivery', priceGbp: 0, estimatedDays: '2-4' }],
      dispatchDays,
      localPickup: false,
    };
  }
  const options = [{ key: 'standard', label: 'Standard tracked', priceGbp: 3.49, estimatedDays: '2-4' }];
  if (chance(0.35)) {
    options.push({ key: 'express', label: 'Express', priceGbp: 7.99, estimatedDays: '1' });
  }
  return { mode: 'flat', options, dispatchDays, localPickup: chance(0.1) };
}

function returnPolicyFor(): unknown {
  if (!chance(0.78)) return { accepted: false };
  return {
    accepted: true,
    windowDays: chance(0.7) ? 14 : 30,
    refundType: 'money_back',
    returnShippingPayer: chance(0.7) ? 'buyer' : 'seller',
  };
}

const MAX_IMAGES_PER_LISTING = 5;

function listingFor(
  vocabulary: TaxonomyVocabulary,
  sellers: string[],
  leafIndex: number,
  leafId: string,
  kind: KindSpec,
  index: number,
  leafCursor: Map<string, number>,
): GeneratedListing | null {
  const leaf = vocabulary.nodeById.get(leafId);
  const rootId = leaf?.parentId ?? null;
  if (!leaf || !rootId) return null;
  const schema = resolveCategoryAttributeSchema(rootId, leafId);
  const declared = new Set<string>([...schema.requiredAttributes, ...schema.optionalAttributes]);
  const allowedConditions = schema.allowedConditions.filter((name) => vocabulary.conditions.includes(name));
  if (allowedConditions.length === 0) return null;

  const noun = pick(kind.nouns);
  const brand = brandFor(kind.tiers, vocabulary);
  const colourName = chance(0.94) ? pick(vocabularyOnly(kind.colours, vocabulary.colours)) : null;
  const materialName = chance(0.8) ? pick(vocabularyOnly(kind.materials, vocabulary.materials)) : null;
  const condition = chooseCondition(allowedConditions);
  const attributes = attributesFor(kind, declared, colourName, materialName, noun);
  const { priceGbp, originalPriceGbp } = priceFor(kind);
  const statusRoll = random();
  const status: GeneratedListing['status'] = statusRoll < 0.86 ? 'active' : statusRoll < 0.96 ? 'sold' : 'paused';
  const shippingPayer: 'seller' | 'buyer' = chance(0.42) ? 'seller' : 'buyer';
  const tags: string[] = ['pre-loved'];
  if (condition === 'New with tags') tags.length = 0;
  if (kind.attrs === 'collectable' && chance(0.35)) tags.push('vintage');
  if (chance(0.2)) tags.push('plastic-free-packaging');
  const [weightMin, weightMax] = WEIGHT_BANDS[kind.attrs] ?? [0.3, 3];
  return {
    id: `deep_l${leafIndex}_${index}`,
    sellerId: sellers[(leafIndex * 7 + index * 3) % sellers.length]!,
    title: titleFor(brand, kind, colourName),
    description: describeListing(kind, condition, attributes),
    priceGbp,
    originalPriceGbp,
    status,
    categoryRoot: rootId,
    subcategoryLeaf: leafId,
    brand,
    size: sizeFor(leafId, kind.size, vocabulary),
    condition,
    noun,
    attributes,
    materialComposition: typeof attributes.material === 'string' ? attributes.material : null,
    weightKg: fromPence(intBetween(pence(weightMin), pence(weightMax))),
    shippingMethod: chance(0.65) ? 'tracked' : 'standard',
    shippingPayer,
    shippingOptions: shippingFor(shippingPayer),
    returnPolicy: returnPolicyFor(),
    acceptsOffers: chance(0.72),
    minOfferPct: chance(0.4) ? pick([50, 60, 70]) : null,
    quantityAvailable: 1,
    sustainabilityTags: tags.length > 0 ? tags : [],
    createdAt: daysAgo(Math.pow(random(), 1.4) * 118),
    images: imageSetFor(kind.media, kind.attrs, leafCursor),
  };
}

function generateListings(vocabulary: TaxonomyVocabulary, sellers: string[]): GeneratedListing[] {
  const out: GeneratedListing[] = [];
  const leafCursor = new Map<string, number>();
  const leaves = Object.keys(CATALOGUE_SPEC);
  leaves.forEach((leafId, leafIndex) => {
    const spec = CATALOGUE_SPEC[leafId]!;
    if (!vocabulary.nodeById.has(leafId)) {
      console.warn(`[depth] skipped ${leafId}: no such taxonomy node`);
      return;
    }
    for (let index = 0; index < spec.count; index += 1) {
      const kind = spec.kinds[index % spec.kinds.length]!;
      const listing = listingFor(vocabulary, sellers, leafIndex, leafId, kind, index, leafCursor);
      if (listing) out.push(listing);
    }
  });
  return out;
}

// ── Batched writes ───────────────────────────────────────────────────────

async function insertChunked(
  db: Pool,
  table: string,
  columns: string[],
  rows: unknown[][],
  onConflict: string,
  chunkSize = 40,
): Promise<number> {
  let written = 0;
  for (let offset = 0; offset < rows.length; offset += chunkSize) {
    const chunk = rows.slice(offset, offset + chunkSize);
    const params: unknown[] = [];
    const tuples = chunk.map((row) => {
      const placeholders = row.map((_, i) => `$${params.length + i + 1}`);
      params.push(...row);
      return `(${placeholders.join(', ')})`;
    });
    await db.query(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES ${tuples.join(', ')} ${onConflict}`,
      params as never[],
    );
    written += chunk.length;
  }
  return written;
}

const LISTING_COLUMNS = [
  'id', 'seller_id', 'title', 'description', 'price_gbp', 'image_url', 'status', 'category', 'brand',
  'size', 'condition', 'original_price_gbp', 'shipping_method', 'shipping_payer', 'created_at',
  'updated_at', 'subcategory', 'attributes', 'accepts_offers', 'min_offer_pct', 'quantity_available',
  'sustainability_tags', 'sale_type', 'material_composition', 'weight_kg', 'shipping_options', 'return_policy',
];

const LISTING_CONFLICT = `ON CONFLICT (id) DO UPDATE SET
  title = EXCLUDED.title,
  description = EXCLUDED.description,
  price_gbp = EXCLUDED.price_gbp,
  image_url = EXCLUDED.image_url,
  status = EXCLUDED.status,
  category = EXCLUDED.category,
  subcategory = EXCLUDED.subcategory,
  brand = EXCLUDED.brand,
  size = EXCLUDED.size,
  condition = EXCLUDED.condition,
  original_price_gbp = EXCLUDED.original_price_gbp,
  attributes = EXCLUDED.attributes,
  shipping_options = EXCLUDED.shipping_options,
  return_policy = EXCLUDED.return_policy,
  updated_at = NOW()`;

interface GeneratedOrder {
  id: string; buyerId: string; sellerId: string; listingId: string;
  subtotalGbp: number; feeGbp: number; postageGbp: number; totalGbp: number;
  status: 'delivered' | 'completed' | 'shipped' | 'paid';
  createdAt: Date; paidAt: Date; shippedAt: Date | null; deliveredAt: Date | null;
  tracking: string | null;
  reviewRating: number | null; reviewComment: string | null; reviewedAt: Date | null;
}

const REVIEW_COMMENTS = [
  'Exactly as described. Measurements were spot on and it was posted the same day.',
  'Better than the photos suggested. Packed carefully, no surprises.',
  'Honest listing — the flaw was shown and stated. Would buy again.',
  'Arrived a day late but the item is clean and true to size.',
  'Good communication, fair price, exactly the condition stated.',
  null,
];

/** Tone-matched comment pools — a 2★ review must not carry a 5★ sentence.
 *  The negative/neutral pools exist so the seeded record is honest: real
 *  marketplaces carry mixed feedback, and a catalogue where every seller is
 *  100% positive is a prototype tell. */
const REVIEW_COMMENTS_NEUTRAL = [
  'Fine, but the postage took longer than the estimate said.',
  'Item is okay — the colour is a shade different from the photos.',
];
const REVIEW_COMMENTS_NEGATIVE = [
  'Condition was a step down from the listing photos — the description overstated it.',
  'Wrong size against the listed measurements, and the seller was slow to reply.',
];

function pickReviewComment(rating: number): string | null {
  if (rating >= 4) return pick(REVIEW_COMMENTS);
  if (rating === 3) return pick(REVIEW_COMMENTS_NEUTRAL);
  return pick(REVIEW_COMMENTS_NEGATIVE);
}

function ordersFor(listings: GeneratedListing[], buyers: string[]): GeneratedOrder[] {
  const orders: GeneratedOrder[] = [];
  const sold = listings.filter((listing) => listing.status === 'sold');
  sold.forEach((listing, index) => {
    const buyerId = buyers[(index * 5 + 3) % buyers.length]!;
    if (buyerId === listing.sellerId) return;
    const createdAt = daysAgo(4 + random() * 90);
    const paidAt = new Date(createdAt.getTime() + 3_600_000);
    const shippedAt = new Date(createdAt.getTime() + DAY_MS * (1 + random() * 2));
    const deliveredAt = new Date(shippedAt.getTime() + DAY_MS * (1 + random() * 3));
    const statusRoll = random();
    const status: GeneratedOrder['status'] =
      statusRoll < 0.62 ? 'delivered' : statusRoll < 0.8 ? 'completed' : statusRoll < 0.92 ? 'shipped' : 'paid';
    const postageGbp = listing.shippingPayer === 'seller' ? 0 : fromPence(intBetween(249, 549));
    const subtotalGbp = listing.priceGbp;
    // The same function checkout uses, so the seeded money numbers and the
    // numbers a live order would carry cannot disagree.
    const feeGbp = calculatePlatformChargeGbp(subtotalGbp);
    const settled = status === 'delivered' || status === 'completed';
    const ratingRoll = random();
    // Honest distribution — the scored set stays positive-dominant (the
    // "N% positive" claim the PDP renders) but carries a real tail of
    // 3★/2★/1★ so the three-way review decomposition has something
    // truthful to say instead of an all-positive record no buyer believes.
    const reviewRating = !settled || ratingRoll < 0.12 ? null :
      ratingRoll < 0.84 ? 5 : ratingRoll < 0.92 ? 4 : ratingRoll < 0.96 ? 3 : ratingRoll < 0.985 ? 2 : 1;
    orders.push({
      id: `deep_ord_${index}`,
      buyerId,
      sellerId: listing.sellerId,
      listingId: listing.id,
      subtotalGbp,
      feeGbp,
      postageGbp,
      totalGbp: fromPence(pence(subtotalGbp) + pence(feeGbp) + pence(postageGbp)),
      status,
      createdAt,
      paidAt,
      shippedAt: status === 'shipped' || status === 'delivered' || status === 'completed' ? shippedAt : null,
      deliveredAt: settled ? deliveredAt : null,
      tracking: settled || status === 'shipped' ? `TH${String(intBetween(100000000, 999999999))}` : null,
      reviewRating,
      reviewComment: reviewRating === null ? null : pickReviewComment(reviewRating),
      reviewedAt: reviewRating === null ? null : new Date(deliveredAt.getTime() + DAY_MS * (1 + random() * 6)),
    });
  });
  return orders;
}

async function writeListings(db: Pool, listings: GeneratedListing[]): Promise<void> {
  const rows = listings.map((listing) => [
    listing.id,
    listing.sellerId,
    listing.title,
    listing.description,
    listing.priceGbp,
    listing.images[0]?.url ?? null,
    listing.status,
    listing.categoryRoot,
    listing.brand,
    listing.size,
    listing.condition,
    listing.originalPriceGbp,
    listing.shippingMethod,
    listing.shippingPayer,
    listing.createdAt,
    listing.createdAt,
    listing.subcategoryLeaf,
    JSON.stringify(listing.attributes),
    listing.acceptsOffers,
    listing.minOfferPct,
    listing.quantityAvailable,
    listing.sustainabilityTags,
    'platform',
    listing.materialComposition,
    listing.weightKg,
    JSON.stringify(listing.shippingOptions),
    JSON.stringify(listing.returnPolicy),
  ]);
  const columns = [...LISTING_COLUMNS];
  const castAttributes = columns.indexOf('attributes');
  void castAttributes;
  const written = await insertChunked(
    db,
    'listings',
    LISTING_COLUMNS,
    rows,
    LISTING_CONFLICT,
  );
  console.log(`[depth] ${written} listings written`);

  const imageRows: unknown[][] = [];
  for (const listing of listings) {
    listing.images.slice(0, MAX_IMAGES_PER_LISTING).forEach((image, position) => {
      imageRows.push([
        `${listing.id}_img_${position}`,
        listing.id,
        image.url,
        position,
        image.width,
        image.height,
        'image',
        image.focalX,
        image.focalY,
      ]);
    });
  }
  const imagesWritten = await insertChunked(
    db,
    'listing_images',
    ['id', 'listing_id', 'image_url', 'sort_order', 'media_width', 'media_height', 'media_type', 'focal_x', 'focal_y'],
    imageRows,
    `ON CONFLICT (id) DO UPDATE SET
  image_url = EXCLUDED.image_url,
  sort_order = EXCLUDED.sort_order,
  media_width = EXCLUDED.media_width,
  media_height = EXCLUDED.media_height,
  focal_x = EXCLUDED.focal_x,
  focal_y = EXCLUDED.focal_y`
  );
  console.log(`[depth] ${imagesWritten} image rows written`);
}

async function writeOrdersAndReviews(db: Pool, orders: GeneratedOrder[]): Promise<void> {
  const orderRows = orders.map((order) => [
    order.id,
    order.buyerId,
    order.sellerId,
    order.listingId,
    order.subtotalGbp,
    order.feeGbp,
    order.postageGbp,
    order.totalGbp,
    order.status,
    order.createdAt,
    order.paidAt,
    order.shippedAt,
    order.deliveredAt,
    order.tracking,
    QUOTE_VERSION,
    sha256(`${order.id}|${order.subtotalGbp}|${order.feeGbp}|${order.postageGbp}`),
    `depth-${order.id}`,
  ]);
  const ordersWritten = await insertChunked(
    db,
    'orders',
    ['id', 'buyer_id', 'seller_id', 'listing_id', 'subtotal_gbp', 'buyer_protection_fee_gbp',
     'postage_fee_gbp', 'total_gbp', 'status', 'created_at', 'paid_at', 'shipped_at',
     'delivered_at', 'tracking_number', 'quote_version', 'quote_hash', 'idempotency_key'],
    orderRows,
    // Insert-once. An order is a transactional record: its status only ever
    // moves forward through real checkout writes, and the lifecycle
    // trigger (orders_listing_checkout_reconcile_trigger) requires a live
    // checkout reservation for any UPDATE into 'paid'. Rewriting settled
    // seeded orders on re-run would both fabricate history and trip that
    // guard — DO NOTHING keeps the seeded order book stable and honest.
    `ON CONFLICT (id) DO NOTHING`
  );
  console.log(`[depth] ${ordersWritten} orders written`);

  // Settled orders carry the reservation row a real checkout write leaves
  // behind (converted at payment). Without it the order book claims settled
  // sales the checkout integrity layer would never have allowed.
  const settledOrders = orders.filter(
    (order) => order.status === 'paid' || order.status === 'shipped' || order.status === 'delivered' || order.status === 'completed',
  );
  const reservationRows = settledOrders.map((order) => [
    `deep_lres_${order.id}`,
    null,
    order.listingId,
    order.buyerId,
    order.sellerId,
    order.id,
    'converted',
    new Date(order.paidAt.getTime() + 15 * 60_000),
    order.paidAt,
    null,
    order.createdAt,
    order.paidAt,
    'direct',
    null,
  ]);
  if (reservationRows.length > 0) {
    const reservationsWritten = await insertChunked(
      db,
      'listing_checkout_reservations',
      ['id', 'offer_id', 'listing_id', 'buyer_id', 'seller_id', 'order_id', 'status',
       'expires_at', 'converted_at', 'cancelled_at', 'created_at', 'updated_at', 'source', 'failure_reason'],
      reservationRows,
      `ON CONFLICT (id) DO NOTHING`
    );
    console.log(`[depth] ${reservationsWritten} checkout reservations written`);
  }

  const reviewRows = orders
    .filter((order) => order.reviewRating !== null && order.reviewedAt !== null)
    .map((order) => [
      `deep_rev_${order.id}`,
      order.id,
      order.buyerId,
      order.sellerId,
      order.reviewRating,
      order.reviewComment,
      order.reviewedAt,
      false,
    ]);
  const reviewsWritten = await insertChunked(
    db,
    'order_reviews',
    ['id', 'order_id', 'reviewer_id', 'seller_id', 'rating', 'comment', 'created_at', 'is_auto'],
    reviewRows,
    // Conflict on order_id, not id: settled orders can already carry an
    // auto-feedback review (review_auto_*, is_auto = TRUE) written by the
    // live pipeline — UNIQUE(order_id) allows exactly one review per order.
    // The WHERE guard updates a previously seeded review in place (re-runs
    // converge on the honest rating distribution) but never overwrites an
    // auto review the platform itself authored.
    `ON CONFLICT (order_id) DO UPDATE SET rating = EXCLUDED.rating, comment = EXCLUDED.comment WHERE order_reviews.is_auto = FALSE`
  );
  console.log(`[depth] ${reviewsWritten} reviews written`);
}

async function writeOffers(db: Pool, listings: GeneratedListing[], buyers: string[]): Promise<void> {
  const rows: unknown[][] = [];
  const orderRows: unknown[][] = [];
  const reservationRows: unknown[][] = [];
  const active = listings.filter((listing) => listing.status === 'active' && listing.acceptsOffers);
  active.forEach((listing, index) => {
    if (!chance(0.22)) return;
    const buyerId = buyers[(index * 11 + 5) % buyers.length]!;
    if (buyerId === listing.sellerId) return;
    const statusRoll = random();
    // The lifecycle the offers inbox otherwise lacks: pending / countered /
    // declined / expired, but never ACCEPTED. A real marketplace's most
    // consequential offer outcome is the deal that closed — seed it, with the
    // full settlement tail, so the seller's offers-received and the buyer's
    // offers-made surfaces both show a completed story, not a dead end.
    const status =
      statusRoll < 0.06 ? 'accepted'
      : statusRoll < 0.42 ? 'pending'
      : statusRoll < 0.66 ? 'countered'
      : statusRoll < 0.86 ? 'declined'
      : 'expired';
    const createdAt = daysAgo(1 + random() * 20);
    const offerPrice = fromPence(Math.round(pence(listing.priceGbp) * (0.62 + random() * 0.28)));
    // An accepted offer carries the SAME money discipline as a direct order
    // (calculatePlatformChargeGbp for the fee, the same postage convention) plus
    // the converted checkout reservation a real offer-checkout leaves behind,
    // so the Offers surface deep-links to a real settled order and the
    // serializer's reservation reads resolve. Ids are deterministic per index.
    const accepted = status === 'accepted';
    const acceptedAt = accepted ? new Date(createdAt.getTime() + DAY_MS) : null;
    const orderId = accepted ? `deep_aoff_ord_${index}` : null;
    const reservationId = accepted ? `deep_lres_aoff_${index}` : null;
    rows.push([
      `deep_offer_${index}`,
      listing.id,
      buyerId,
      listing.sellerId,
      offerPrice,
      listing.priceGbp,
      status === 'countered' ? 1 : 0,
      status,
      accepted
        ? new Date(acceptedAt!.getTime() + 15 * 60_000)
        : status === 'pending' || status === 'countered'
          ? new Date(Date.now() + DAY_MS * intBetween(1, 3))
          : new Date(createdAt.getTime() + DAY_MS * 3),
      createdAt,
      status === 'declined' ? new Date(createdAt.getTime() + DAY_MS) : null,
      status === 'expired' ? new Date(createdAt.getTime() + DAY_MS * 3) : null,
      acceptedAt,
      orderId,
      // reservation_id stays NULL: the serializer resolves an accepted offer's
      // hold via reservation.offer_id, and setting it here would close the
      // offer<->reservation FK circle before the reservation row exists.
      null,
      '{}',
      `depth-offer-${index}`,
    ]);
    if (accepted) {
      const fee = calculatePlatformChargeGbp(offerPrice);
      const postage = listing.shippingPayer === 'seller' ? 0 : fromPence(intBetween(249, 549));
      const paidAt = new Date(acceptedAt!.getTime() + 3_600_000);
      const shippedAt = new Date(paidAt.getTime() + DAY_MS * 2);
      const deliveredAt = new Date(shippedAt.getTime() + DAY_MS * 3);
      orderRows.push([
        orderId,
        buyerId,
        listing.sellerId,
        listing.id,
        offerPrice,
        fee,
        postage,
        fromPence(pence(offerPrice) + pence(fee) + pence(postage)),
        'delivered',
        acceptedAt,
        paidAt,
        shippedAt,
        deliveredAt,
        `TH${String(intBetween(100000000, 999999999))}`,
        QUOTE_VERSION,
        sha256(`${orderId}|${offerPrice}|${fee}|${postage}`),
        `depth-aoff-${index}`,
      ]);
      reservationRows.push([
        reservationId,
        `deep_offer_${index}`,
        listing.id,
        buyerId,
        listing.sellerId,
        orderId,
        'converted',
        new Date(acceptedAt!.getTime() + 15 * 60_000),
        paidAt,
        null,
        acceptedAt,
        paidAt,
        'offer',
        null,
      ]);
    }
  });
  if (rows.length === 0) return;
  // Insertion order respects the FK web: orders first (no upstream deps), then
  // offers (order_id -> orders; reservation_id left NULL to avoid closing the
  // offer<->reservation circle early), then reservations (offer_id -> offers,
  // order_id -> orders). The serializer resolves an accepted offer's hold via
  // reservation.offer_id, so the offer's own reservation_id is not read.
  // DO NOTHING keeps the seeded order book stable on re-run (the lifecycle
  // trigger only fires on a status UPDATE, which this never performs).
  if (orderRows.length > 0) {
    const ordersWritten = await insertChunked(
      db,
      'orders',
      ['id', 'buyer_id', 'seller_id', 'listing_id', 'subtotal_gbp', 'buyer_protection_fee_gbp',
       'postage_fee_gbp', 'total_gbp', 'status', 'created_at', 'paid_at', 'shipped_at',
       'delivered_at', 'tracking_number', 'quote_version', 'quote_hash', 'idempotency_key'],
      orderRows,
      `ON CONFLICT (id) DO NOTHING`
    );
    console.log(`[depth] ${ordersWritten} accepted-offer orders written`);
  }
  const written = await insertChunked(
    db,
    'listing_offers',
    ['id', 'listing_id', 'buyer_id', 'seller_id', 'offer_price_gbp', 'original_price_gbp',
     'counter_round', 'status', 'expires_at', 'created_at', 'declined_at', 'expired_at',
     'accepted_at', 'order_id', 'reservation_id', 'metadata', 'idempotency_key'],
    rows,
    `ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, offer_price_gbp = EXCLUDED.offer_price_gbp,
      accepted_at = EXCLUDED.accepted_at, order_id = EXCLUDED.order_id, reservation_id = EXCLUDED.reservation_id`
  );
  console.log(`[depth] ${written} offers written`);
  if (reservationRows.length > 0) {
    const reservationsWritten = await insertChunked(
      db,
      'listing_checkout_reservations',
      ['id', 'offer_id', 'listing_id', 'buyer_id', 'seller_id', 'order_id', 'status',
       'expires_at', 'converted_at', 'cancelled_at', 'created_at', 'updated_at', 'source', 'failure_reason'],
      reservationRows,
      `ON CONFLICT (id) DO NOTHING`
    );
    console.log(`[depth] ${reservationsWritten} accepted-offer reservations written`);
  }
}

/**
 * Public Q&A archive seed — the PDP questions section (mobile inline +
 * web ListingQA) and the qa-summary count read listing_qa; with zero rows
 * the section honestly renders nothing and every PDP looks like it has no
 * community. These threads carry the same shape the real composer writes
 * (moderation_state 'visible'; answered rows carry answered_by +
 * answer_moderation_state 'visible'), so the section renders its real
 * populated state on re-seed. Unanswered threads are seeded too — a
 * question with no answer yet is the honest state the UI already designs
 * for. Deterministic ids keep re-seeds idempotent.
 */
const QA_QUESTIONS = [
  'Is the original box / packaging included?',
  'True to size, or does it run small?',
  'Any flaws not shown in the photos?',
  'Can you combine postage with another item?',
  'What are the exact measurements?',
  'How many times has it been worn?',
  'Has it been cleaned or altered in any way?',
];
const QA_ANSWERS = [
  'Yes, it comes with the original packaging.',
  'True to size — I went by my usual measurements.',
  'No hidden flaws — the photos show everything as it is.',
  'Yes, happy to combine postage if you buy within 48 hours.',
  'Measurements are taken flat — message me if you need more detail.',
  'Worn a handful of times, kept in a smoke-free home.',
  'No alterations — condition exactly as listed.',
];

async function writeQna(db: Pool, listings: GeneratedListing[], buyers: string[]): Promise<void> {
  const rows: unknown[][] = [];
  const active = listings.filter((listing) => listing.status === 'active');
  active.forEach((listing, index) => {
    if (!chance(0.5)) return;
    const askerId = buyers[(index * 7 + 2) % buyers.length]!;
    if (askerId === listing.sellerId) return;
    const questionCount = chance(0.7) ? 2 : 1;
    for (let q = 0; q < questionCount; q += 1) {
      const askedAt = daysAgo(1 + random() * 25);
      const answered = chance(0.65);
      rows.push([
        `deep_qa_${listing.id}_${q}`,
        listing.id,
        askerId,
        pick(QA_QUESTIONS),
        answered ? pick(QA_ANSWERS) : null,
        answered ? listing.sellerId : null,
        answered ? new Date(askedAt.getTime() + DAY_MS * intBetween(1, 3)) : null,
        askedAt,
        askedAt,
        'visible',
        'visible',
      ]);
    }
  });
  if (rows.length === 0) return;
  const written = await insertChunked(
    db,
    'listing_qa',
    ['id', 'listing_id', 'asker_id', 'question_text', 'answer_text', 'answered_by',
     'answered_at', 'created_at', 'updated_at', 'moderation_state', 'answer_moderation_state'],
    rows,
    `ON CONFLICT (id) DO UPDATE SET
       question_text = EXCLUDED.question_text,
       answer_text = EXCLUDED.answer_text,
       answered_by = EXCLUDED.answered_by,
       answered_at = EXCLUDED.answered_at`
  );
  console.log(`[depth] ${written} Q&A threads written`);
}

async function main(): Promise<void> {
  const db = new Pool({ connectionString: DATABASE_URL });
  try {
    const vocabulary = await loadVocabulary(db);
    console.log(
      `[depth] vocabulary: ${vocabulary.roots.length} departments, ` +
      `${vocabulary.brandsByExactName.size} brands, ${vocabulary.colours.length} colours, ` +
      `${vocabulary.materials.length} materials, ${vocabulary.conditions.length} conditions`,
    );
    const sellers = await seedSellers(db);
    const listings = generateListings(vocabulary, sellers);
    await writeListings(db, listings);
    const orders = ordersFor(listings, sellers);
    await writeOrdersAndReviews(db, orders);
    await writeOffers(db, listings, sellers);
    await writeQna(db, listings, sellers);
    console.log(`[depth] done: ${listings.length} listings across ${Object.keys(CATALOGUE_SPEC).length} departments`);
  } finally {
    await db.end();
  }
}

main().catch((error) => {
  console.error('[depth] failed', error);
  process.exit(1);
});
