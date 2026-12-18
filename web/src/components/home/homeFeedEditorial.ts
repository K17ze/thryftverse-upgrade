/**
 * The home feed's editorial rhythm — the web port of the native single
 * source of truth (frontend/src/components/home/homeFeedEditorial.ts).
 *
 * The native feed opens with a full-span editorial hero — the serve's top
 * product, cropped to one authored frame — and varies below it with a
 * featured rhythm (blocks of 6–10 products, never identical twice in a
 * row), so the wall never reads as a field of equal cards. The hero is a
 * composition decision over real feed data: no item is invented,
 * reordered or fabricated to fill the slot.
 *
 * Canvas adaptation (stated, not hidden): the native featured tile spans
 * the phone's two-column row at a 1.05 height/width frame. The web shell
 * runs up to four columns, where a full-span tile at that ratio would be
 * taller than the viewport — so an editorial tile spans two columns at
 * every column count. At two columns (phones) that IS the full row: the
 * native geometry exactly. The authored frame is the same fixed ratio at
 * every width — a fixed ratio, not a clamp, is deliberate: the loading
 * skeleton reserves the exact final geometry, so data landing never
 * shifts the first viewport.
 */
import type { DiscoveryFeedUnit } from '@/lib/contracts/domain';

/**
 * The native hero frame: media height ÷ width = 1.05. Web CSS
 * `aspect-ratio` is width ÷ height, so the authored web value is its
 * reciprocal — one frame, two conventions, documented so the two clients
 * cannot drift into different crops.
 */
export const HERO_MEDIA_HEIGHT_RATIO = 1.05;
export const HERO_MEDIA_ASPECT_RATIO = 1 / HERO_MEDIA_HEIGHT_RATIO;

/**
 * Featured rhythm for the products after the hero: block sizes 6–10,
 * never identical twice in a row, so the breaks read as an authored
 * cadence rather than a mechanical every-8th (and never random —
 * randomness would cause layout jumps on data refresh). Same sequence
 * as native.
 */
const FEATURED_RHYTHM = [7, 9, 6, 10, 8] as const;

/** The rhythm's own break decision, over products counted after the hero. */
function rhythmFeatured(rhythmIndex: number): boolean {
  let pos = 0;
  let i = rhythmIndex;
  while (i >= FEATURED_RHYTHM[pos % FEATURED_RHYTHM.length]) {
    i -= FEATURED_RHYTHM[pos % FEATURED_RHYTHM.length];
    pos++;
  }
  return i === FEATURED_RHYTHM[pos % FEATURED_RHYTHM.length] - 1;
}

/**
 * Whether the product at `index` (0-based over the feed's listing units)
 * is an editorial unit: index 0 opens as the hero (the dominant object
 * above the fold); later breaks follow the varied rhythm. Every block is
 * ≥6 products, so two editorial tiles are never adjacent.
 */
export function isEditorialIndex(index: number): boolean {
  return index === 0 || rhythmFeatured(index - 1);
}

/**
 * Columns an editorial tile spans on the web canvas — see the header
 * note. Clamped like every other span consumer (MasonryGrid, segmentBand)
 * so a value above the column count still resolves to the row.
 */
export function editorialSpan(columns: number): number {
  return Math.max(1, Math.min(columns, 2));
}

/**
 * The editorial variant of a feed unit — pure decoration applied where
 * the feed order is final, so the rendered item's identity is stable
 * across renders. The tile spans the editorial width; the media frame is
 * the authored hero ratio declared on the listing (the resolver chain —
 * `resolveListingMediaAspectRatio`, used by both the span estimate and
 * the tile render — prefers a declared ratio), and the natural-dimension
 * fields are dropped because they would restore the listing's natural
 * (potentially very tall) crop on a later visit and desync the skeleton's
 * reserved geometry from what renders.
 *
 * Only listing units carry the feed's merchandise rhythm; authored units
 * (looks, posters, editorial banners, breaks) keep their own declared
 * geometry and pass through untouched.
 */
export function toEditorialUnit(
  unit: DiscoveryFeedUnit,
  columns: number,
): DiscoveryFeedUnit {
  if (unit.type !== 'listing') return unit;
  return {
    ...unit,
    span: editorialSpan(columns),
    listing: {
      ...unit.listing,
      mediaAspectRatio: HERO_MEDIA_ASPECT_RATIO,
      mediaWidth: null,
      mediaHeight: null,
    },
  };
}

/**
 * Apply the editorial rhythm over a final-order unit list. Products are
 * counted over listing units only (authored interstitials are not
 * merchandise and never hold an editorial slot); the rhythm is a pure
 * function of position, so an append-only page never moves an existing
 * tile's geometry.
 */
export function applyEditorialRhythm(
  units: DiscoveryFeedUnit[],
  columns: number,
): DiscoveryFeedUnit[] {
  let productIndex = -1;
  return units.map((unit) => {
    if (unit.type !== 'listing') return unit;
    productIndex += 1;
    return isEditorialIndex(productIndex) ? toEditorialUnit(unit, columns) : unit;
  });
}

/**
 * Interleave two feed lanes by recency — the Following tab's union model
 * (native homeFeedComposition.mergeFeedByRecency): both sources compete
 * on freshness, recency decides, not lane. A missing timestamp sorts
 * last (an untimestamped row never jumps the queue); ties keep source
 * order — listings ahead of looks on an exact tie, the stable-sort
 * guarantee the native merge relies on.
 */
export function mergeFeedByRecency<T>(
  first: Array<{ item: T; at: string | null }>,
  second: Array<{ item: T; at: string | null }>,
): T[] {
  const time = (at: string | null): number => {
    const parsed = at ? Date.parse(at) : NaN;
    return Number.isNaN(parsed) ? 0 : parsed;
  };
  return [...first, ...second]
    .sort((a, b) => time(b.at) - time(a.at))
    .map((entry) => entry.item);
}