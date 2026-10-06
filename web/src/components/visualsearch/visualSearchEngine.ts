/**
 * Visual-search matching engine — fixture mode, all on-device.
 *
 * Honest port of backend/api/src/lib/visualSimilarity.ts intent:
 * the photo is decoded to a tiny canvas sample and reduced to a dominant
 * colour + luminance/contrast/aspect signature. Fixture listings can't be
 * pixel-matched (remote media, no offline features), so the match is
 * deterministic: each listing contributes the colour words its own text
 * names, and agreement is the distance between the detected dominant colour
 * and that vocabulary colour's canonical anchor. Category/brand cues come
 * from the filename or the modal values of the colour-ranked candidate set.
 *
 * Decomposed into modular units:
 * - engine/imageDecode.ts: Canvas and bitmap image decoding
 * - engine/colorFeatures.ts: Histogram, perceptual RGB metrics, feature extraction
 * - engine/attributeDetector.ts: Filename cues, category matching, detected attributes
 * - engine/visualFilters.ts: Constraint checks and manual filter predicates
 */

import type { Listing } from '@/lib/contracts/domain';
import type { VisualSearchRetrievalMeta } from '@/lib/api/services/visualSearch';
import { LISTINGS } from '@/lib/data/fixtures';
import type {
  DetectedAttribute,
  ImageFeatures,
  VisualSearchManualFilters,
  VisualSearchRegion,
} from './visualSearchTypes';
import {
  categoryMatches,
  colourAffinity,
  detectAttributes,
} from './engine/attributeDetector';
import {
  passesDetectedConstraints,
  passesManualFilters,
} from './engine/visualFilters';
import { extractFeatures } from './engine/colorFeatures';
import type { DecodedImage } from './engine/imageDecode';

export * from './engine/imageDecode';
export * from './engine/colorFeatures';
export * from './engine/attributeDetector';
export * from './engine/visualFilters';

export interface MatchOptions {
  /** Kinds the user removed — present attributes are hard filters. */
  inactive: ReadonlySet<DetectedAttribute['kind']>;
  attributes: DetectedAttribute[];
  regionApplied: boolean;
  /** Member-added filters — hard filters applied before the result cap,
   *  so a narrowed set still surfaces its best 24, not the top-24 minus. */
  manual?: VisualSearchManualFilters;
}

/**
 * Deterministic fixture matcher. Active attributes are hard filters —
 * colour is lenient toward listings that name no colour (can't disprove);
 * category/brand are exact textual matches. Ranking = weighted colour
 * affinity + attribute hits + a small popularity tiebreak. A framed region
 * shifts weight onto colour, since the user told us where to look.
 */
export function matchListings(
  features: ImageFeatures,
  { inactive, attributes, regionApplied, manual }: MatchOptions,
): Listing[] {
  const colorAttr = attributes.find((a) => a.kind === 'color');
  const categoryAttr = attributes.find((a) => a.kind === 'category');
  const brandAttr = attributes.find((a) => a.kind === 'brand');
  const colorOn = !!colorAttr && !inactive.has('color');
  const categoryOn = !!categoryAttr && !inactive.has('category');
  const brandOn = !!brandAttr && !inactive.has('brand');

  const w = regionApplied
    ? { color: 0.7, category: 0.15, brand: 0.1, popularity: 0.05 }
    : { color: 0.55, category: 0.25, brand: 0.15, popularity: 0.05 };

  const scored: { listing: Listing; score: number }[] = [];
  for (const listing of LISTINGS) {
    const affinity = colourAffinity(listing, features);
    const catHit = categoryAttr ? categoryMatches(listing, categoryAttr.value) : false;
    const brandHit =
      brandAttr && listing.brand ? listing.brand.toLowerCase() === brandAttr.value : false;

    if (colorOn && affinity >= 0 && affinity < 0.3) continue; // names a far colour
    if (categoryOn && !catHit) continue;
    if (brandOn && !brandHit) continue;
    if (manual && !passesManualFilters(listing, manual)) continue;

    // Listings with no colour word rank on a neutral base — included, but
    // below confident colour matches.
    const colourScore = affinity >= 0 ? affinity : 0.35;
    const popularity = Math.min(1, (listing.likes ?? 0) / 130);
    const score =
      w.color * colourScore +
      (catHit ? w.category : 0) +
      (brandHit ? w.brand : 0) +
      w.popularity * popularity;
    scored.push({ listing, score });
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, 24)
    .map((s) => s.listing);
}

export interface MultiRegionMatch {
  listings: Listing[];
  /**
   * listing id → index into `regions` that produced the item's best
   * rank — the fixture-mode equivalent of the backend's `objectIndex`.
   * Null unless more than one region was framed.
   */
  objectIndexById: Record<string, number> | null;
}

/**
 * W26-G multi-object fixture matching — the on-device counterpart of the
 * backend's per-region scoring.
 *
 * Repair M1 — union pool parity with the live serve: the backend unions
 * each framed object's detected colour/category/brand inside the
 * candidate SQL (OR within a facet dimension, AND across dimensions).
 * The fixture pool applies the same rule in one pass: a listing is
 * colour-excluded only when the colour it names is far from EVERY framed
 * object, and the category/brand check accepts ANY object's detected
 * term. Ranking keeps the live "best match across objects" shape — an
 * item's score is its best per-region score and `objectIndexById` records
 * which object surfaced it.
 */
export function matchListingsAcrossRegions(
  decoded: DecodedImage,
  regions: readonly VisualSearchRegion[],
  attributes: DetectedAttribute[],
  opts: {
    inactive: ReadonlySet<DetectedAttribute['kind']>;
    manual?: VisualSearchManualFilters;
    /** Query file name — per-region attribute detection reuses the same
     *  filename cues as the primary pass. */
    fileName?: string;
  },
): MultiRegionMatch {
  const regionFeatures =
    regions.length > 0
      ? regions.map((r) => extractFeatures(decoded, r))
      : [extractFeatures(decoded, null)];

  if (regionFeatures.length <= 1) {
    return {
      listings: matchListings(regionFeatures[0], {
        inactive: opts.inactive,
        attributes,
        regionApplied: regions.length > 0,
        manual: opts.manual,
      }),
      objectIndexById: null,
    };
  }

  // Per-region detected attribute sets — filename cues are shared, the
  // colour and results-modal guesses are each object's own.
  const regionAttrSets = regionFeatures.map((features) =>
    detectAttributes(opts.fileName ?? '', features),
  );
  const colorOn = !opts.inactive.has('color');
  const w = { color: 0.7, category: 0.15, brand: 0.1, popularity: 0.05 };

  const scored: { listing: Listing; score: number; objectIndex: number }[] = [];
  for (const listing of LISTINGS) {
    const affinities = regionFeatures.map((features) =>
      colourAffinity(listing, features),
    );
    // A named colour is disqualifying only when it is far from EVERY
    // framed object — region 2's red bag survives region 1's navy shoe.
    // Listings naming no colour (-1) stay lenient, as in matchListings.
    const bestAffinity = Math.max(...affinities);
    if (colorOn && bestAffinity >= 0 && bestAffinity < 0.3) continue;
    // Category/brand union — the OR the backend applies via its plural
    // wire fields.
    if (!passesDetectedConstraints(listing, regionAttrSets, opts.inactive)) {
      continue;
    }
    if (opts.manual && !passesManualFilters(listing, opts.manual)) continue;

    const popularity = Math.min(1, (listing.likes ?? 0) / 130);
    let bestScore = -1;
    let objectIndex = 0;
    regionFeatures.forEach((features, i) => {
      const affinity = affinities[i];
      const colourScore = affinity >= 0 ? affinity : 0.35;
      const catAttr = regionAttrSets[i].find((a) => a.kind === 'category');
      const brandAttr = regionAttrSets[i].find((a) => a.kind === 'brand');
      const catHit =
        !!catAttr &&
        !opts.inactive.has('category') &&
        categoryMatches(listing, catAttr.value);
      const brandHit =
        !!brandAttr &&
        !opts.inactive.has('brand') &&
        !!listing.brand &&
        listing.brand.toLowerCase() === brandAttr.value;
      const score =
        w.color * colourScore +
        (catHit ? w.category : 0) +
        (brandHit ? w.brand : 0) +
        w.popularity * popularity;
      if (score > bestScore) {
        bestScore = score;
        objectIndex = i;
      }
    });
    scored.push({ listing, score: bestScore, objectIndex });
  }

  const ordered = scored
    .sort((a, b) => b.score - a.score || a.objectIndex - b.objectIndex)
    .slice(0, 24);
  const objectIndexById: Record<string, number> = {};
  for (const entry of ordered) {
    objectIndexById[entry.listing.id] = entry.objectIndex;
  }
  return {
    listings: ordered.map((entry) => entry.listing),
    objectIndexById,
  };
}

/** Truthful summary line for the results header — same voice as mobile's
 *  honestNoteText. */
export function honestMatchNote(regionApplied: boolean): string {
  return regionApplied
    ? 'Matched by colour similarity within the framed area — deterministic heuristic, not AI.'
    : 'Matched by colour similarity — deterministic heuristic, not AI. Fixture catalogue.';
}

/** Live-serve disclosure — translates POST /visual-search's retrievalMeta
 *  into the same honest grammar as mobile's honestNoteText. The heuristic
 *  method is named a heuristic (never AI); 'filter_only' means no usable
 *  image scored, so the line says what matched instead — preferring the
 *  backend's own `note` when it supplied one. */
export function liveMatchNote(
  meta: VisualSearchRetrievalMeta | null,
  note: string | null,
): string {
  if (meta?.method === 'media_embedding') {
    // Stored-embedding cosine ranked the covered candidates — real
    // vectors from the offline pipeline, not a heuristic. The note names
    // the blend so uncovered items aren't implied to be embedding hits.
    return (
      note ??
      'Results ranked by stored image embeddings blended with colour similarity.'
    );
  }
  if (meta?.method === 'heuristic_color_features') {
    // queryScope is server-confirmed — the framed area is only claimed
    // when the crop actually ran (a degenerate region falls back to
    // whole-image scoring).
    return meta.queryScope === 'region'
      ? 'Results matched by colour similarity within the framed area — heuristic, not AI.'
      : 'Results matched by colour similarity — heuristic, not AI.';
  }
  if (meta?.method === 'filter_only') {
    return note ?? 'Results matched by category, brand & description.';
  }
  return note ?? 'Results matched by category, brand & description.';
}
