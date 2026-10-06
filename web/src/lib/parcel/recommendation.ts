/**
 * Parcel-size recommendation — fixture-mode mirror of
 * backend/api/src/lib/parcelRecommendation.ts. The live wire ships the
 * server-derived band; fixture mode derives the same estimate locally so
 * the label composer keeps its "recommendation, not measurement" surface.
 * Keep the tables in lock-step with the backend module.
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
  label: string;
  approxMaxWeightKg: number | null;
  approxMaxDimsCm: string;
  basis: ParcelRecommendationBasis;
  reason: string;
  /** Literal true — a recommendation from listing data, never a
   *  measurement of the packed parcel. */
  isRecommendation: true;
}

export interface ParcelRecommendationInput {
  category?: string | null;
  subcategory?: string | null;
  weightKg?: number | null;
  attributes?: Record<string, string | number | boolean> | null;
}

const BANDS: Record<
  ParcelSizeBand,
  {
    label: string;
    approxMaxWeightKg: number | null;
    approxMaxDimsCm: string;
    dimsCm: [number, number, number] | null;
  }
> = {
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

const FLAT_SUBCATEGORY =
  /book|magazine|postcard|stamp|coin|tie\b|wallet|card holder|jewel|watch|sunglasses|hair|phone|tablet|vinyl|\bcd\b|dvd|blu-?ray|game|sock|tights|belt|scarf|scarves|beanie|makeup|skincare|fragrance|nail/i;

const BULKY_SUBCATEGORY =
  /coat|jacket|parka|puffer|blazer|suit\b|boot|luggage|suitcase|backpack|duffel|helmet|lamp|rug|duvet|pillow|blanket|monitor|printer|speaker/i;

const OVERSIZE_SUBCATEGORY =
  /sofa|furniture|bicycle|\bbike\b|fridge|freezer|washing machine|tumble dryer|pram|stroller|television|\btv\b|guitar|\bski|snowboard|surfboard|treadmill|ride-?on/i;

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
  attributes: Record<string, string | number | boolean> | null | undefined,
): number | null {
  if (!attributes) return null;
  const raw = attributes.weight_kg ?? attributes.weightKg ?? attributes.weight;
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

  if (dims) {
    const dimBand = bandFittingDims(dims);
    if (BAND_ORDER.indexOf(dimBand) > BAND_ORDER.indexOf(band)) {
      band = dimBand;
      basis = 'dimensions';
      reason = 'Estimated from the listed dimensions — allow room for packaging';
    }
  }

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
