/**
 * Parcel-size recommendation (W28-C) — a pure, DB-free derivation from
 * listing data: weight_kg and the attributes.dimensions string when the
 * seller recorded them, else a per-category defaults table.
 *
 * The result is ALWAYS an estimate, never a measurement: `isRecommendation`
 * is literally `true` on every return so no caller can present the band as
 * a weighed/measured fact. Bands mirror the familiar UK carrier ladder
 * (large letter → small → medium → large parcel) with approximate limits —
 * the response carries the approx dims/weight so the client can show its
 * working, and the seller is told to weigh the packed parcel.
 *
 * Web mirror: web/src/lib/parcel/recommendation.ts implements the same
 * tables for fixture mode. Keep them in lock-step.
 */

export type ParcelSizeBand =
  | 'large_letter'
  | 'small_parcel'
  | 'medium_parcel'
  | 'large_parcel';

export type ParcelRecommendationBasis =
  | 'dimensions'
  | 'weight'
  | 'category'
  | 'default';

export interface ParcelRecommendation {
  band: ParcelSizeBand;
  /** Display label, e.g. 'Small parcel'. */
  label: string;
  /** Approximate band ceiling — null when the band has no practical cap. */
  approxMaxWeightKg: number | null;
  /** Human-readable approximate size ceiling, e.g. '45 × 35 × 16 cm'. */
  approxMaxDimsCm: string;
  /** What the estimate was derived from. */
  basis: ParcelRecommendationBasis;
  /** One honest sentence the UI can show verbatim. */
  reason: string;
  /** Literal true — this is a recommendation from listing data, not a
   *  measurement of the packed parcel. */
  isRecommendation: true;
}

export interface ParcelRecommendationInput {
  category?: string | null;
  subcategory?: string | null;
  /** listings.weight_kg, or a numeric weight attribute. */
  weightKg?: number | null;
  /** listings.attributes JSONB — only 'dimensions'/'weight' keys are read. */
  attributes?: Record<string, unknown> | null;
}

interface BandDef {
  label: string;
  approxMaxWeightKg: number | null;
  approxMaxDimsCm: string;
  /** Sorted-descending interior dims for the fit check; null = uncapped. */
  dimsCm: [number, number, number] | null;
}

const BANDS: Record<ParcelSizeBand, BandDef> = {
  large_letter: {
    label: 'Large letter',
    approxMaxWeightKg: 0.75,
    approxMaxDimsCm: '35 × 25 × 2.5 cm',
    dimsCm: [35, 25, 2.5],
  },
  small_parcel: {
    label: 'Small parcel',
    approxMaxWeightKg: 2,
    approxMaxDimsCm: '45 × 35 × 16 cm',
    dimsCm: [45, 35, 16],
  },
  medium_parcel: {
    label: 'Medium parcel',
    approxMaxWeightKg: 20,
    approxMaxDimsCm: '61 × 46 × 46 cm',
    dimsCm: [61, 46, 46],
  },
  large_parcel: {
    label: 'Large parcel',
    approxMaxWeightKg: null,
    approxMaxDimsCm: 'Over medium-parcel limits — check the carrier',
    dimsCm: null,
  },
};

const BAND_ORDER: ParcelSizeBand[] = [
  'large_letter',
  'small_parcel',
  'medium_parcel',
  'large_parcel',
];

const maxBand = (a: ParcelSizeBand, b: ParcelSizeBand): ParcelSizeBand =>
  BAND_ORDER.indexOf(a) >= BAND_ORDER.indexOf(b) ? a : b;

/** Subcategory/title keywords that mail flat — no honest folding needed. */
const FLAT_SUBCATEGORY =
  /book|magazine|postcard|stamp|coin|tie\b|wallet|card holder|jewel|watch|sunglasses|hair|phone|tablet|vinyl|\bcd\b|dvd|blu-?ray|game|sock|tights|belt|scarf|scarves|beanie|makeup|skincare|fragrance|nail/i;

/** Subcategory keywords that need a medium parcel even though the parent
 *  category is light — coats, boots and structured/luggage bags. */
const BULKY_SUBCATEGORY =
  /coat|jacket|parka|puffer|blazer|suit\b|boot|luggage|suitcase|backpack|duffel|helmet|lamp|rug|duvet|pillow|blanket|monitor|printer|speaker/i;

/** Subcategory keywords that exceed medium-parcel dims outright. */
const OVERSIZE_SUBCATEGORY =
  /sofa|furniture|bicycle|\bbike\b|fridge|freezer|washing machine|tumble dryer|pram|stroller|television|\btv\b|guitar|\bski|snowboard|surfboard|treadmill|ride-?on/i;

/**
 * Top-level category floor. Conservative: fashion stays 'small_parcel'
 * (a folded garment over the large-letter thickness limit is the common
 * resale case); genuinely flat/light categories get 'large_letter'.
 */
const CATEGORY_DEFAULT_BAND: Record<string, ParcelSizeBand> = {
  accessories: 'large_letter',
  entertainment: 'large_letter',
  hobbies: 'large_letter',
  beauty: 'large_letter',
  women: 'small_parcel',
  men: 'small_parcel',
  kids: 'small_parcel',
  designer: 'small_parcel',
  vintage: 'small_parcel',
  streetwear: 'small_parcel',
  sneakers: 'small_parcel',
  shoes: 'small_parcel',
  bags: 'small_parcel',
  electronics: 'small_parcel',
  home: 'medium_parcel',
  sports: 'medium_parcel',
  cars: 'large_parcel',
  yachts: 'large_parcel',
};

/** Parses "30 x 20 x 10 cm" / "30×20×10cm" / "12 x 8 x 4 in" — lenient
 *  because attributes.dimensions is free text (maxLength 80). */
function parseDimensionsCm(raw: unknown): [number, number, number] | null {
  if (typeof raw !== 'string') return null;
  const match = raw.match(
    /(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)\s*(mm|cm|in|inch|inches)?/i,
  );
  if (!match) return null;
  const unit = (match[4] ?? 'cm').toLowerCase();
  const factor = unit === 'mm' ? 0.1 : unit.startsWith('in') ? 2.54 : 1;
  const dims = [Number(match[1]), Number(match[2]), Number(match[3])].map(
    (n) => n * factor,
  );
  if (dims.some((n) => !Number.isFinite(n) || n <= 0)) return null;
  return dims.sort((a, b) => b - a) as [number, number, number];
}

function bandFittingDims(dims: [number, number, number]): ParcelSizeBand {
  for (const band of BAND_ORDER) {
    const limit = BANDS[band].dimsCm;
    if (!limit) return band;
    if (dims.every((d, i) => d <= limit[i]!)) return band;
  }
  return 'large_parcel';
}

function weightFloorBand(weightKg: number): ParcelSizeBand {
  if (weightKg > 20) return 'large_parcel';
  if (weightKg > 2) return 'medium_parcel';
  if (weightKg > 0.75) return 'small_parcel';
  return 'large_letter';
}

function attributeWeightKg(
  attributes: Record<string, unknown> | null | undefined,
): number | null {
  if (!attributes) return null;
  const raw =
    attributes.weight_kg ?? attributes.weightKg ?? attributes.weight;
  const parsed =
    typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function recommendParcelSize(
  input: ParcelRecommendationInput,
): ParcelRecommendation {
  const attributes = input.attributes ?? null;
  const weightKg = input.weightKg ?? attributeWeightKg(attributes);
  const dims = parseDimensionsCm(attributes?.dimensions);

  // Category-derived band — subcategory keyword first (a "Coats" row under
  // 'women' is bulkier than a "T-shirts" row), then the top-level floor.
  const sub = (input.subcategory ?? '').trim();
  const category = (input.category ?? '').trim().toLowerCase();
  let band: ParcelSizeBand;
  let basis: ParcelRecommendationBasis = 'default';
  let reason =
    'A general default — the listing carries no size, weight or dimension data';

  if (sub && OVERSIZE_SUBCATEGORY.test(sub)) {
    band = 'large_parcel';
    basis = 'category';
    reason = `Estimated from the listing's "${sub}" category`;
  } else if (sub && BULKY_SUBCATEGORY.test(sub)) {
    band = 'medium_parcel';
    basis = 'category';
    reason = `Estimated from the listing's "${sub}" category`;
  } else if (sub && FLAT_SUBCATEGORY.test(sub)) {
    band = 'large_letter';
    basis = 'category';
    reason = `Estimated from the listing's "${sub}" category`;
  } else if (category && CATEGORY_DEFAULT_BAND[category]) {
    band = CATEGORY_DEFAULT_BAND[category]!;
    basis = 'category';
    reason = `Estimated from the listing's "${input.category}" category`;
  } else {
    band = 'small_parcel';
  }

  // Declared dimensions can only push the estimate up — packing material
  // means a tight listing measurement is a floor, not a ceiling.
  if (dims) {
    const dimBand = bandFittingDims(dims);
    if (BAND_ORDER.indexOf(dimBand) > BAND_ORDER.indexOf(band)) {
      band = dimBand;
      basis = 'dimensions';
      reason = 'Estimated from the listed dimensions — allow room for packaging';
    }
  }

  // Declared weight is likewise a floor: a 3 kg "coat" cannot mail as a
  // small parcel regardless of what the category implies.
  if (weightKg !== null && weightKg !== undefined) {
    const floor = weightFloorBand(weightKg);
    if (BAND_ORDER.indexOf(floor) > BAND_ORDER.indexOf(band)) {
      band = floor;
      basis = 'weight';
      reason = `Based on the listed weight (${weightKg} kg) — packaged weight may be higher`;
    }
  }

  const def = BANDS[band];
  return {
    band,
    label: def.label,
    approxMaxWeightKg: def.approxMaxWeightKg,
    approxMaxDimsCm: def.approxMaxDimsCm,
    basis,
    reason,
    isRecommendation: true,
  };
}
