/**
 * Discovery Feed Assembly — `Listing[]` → heterogeneous `DiscoveryFeedUnit[]`.
 *
 * This is the layer that makes Discovery a visual-discovery canvas instead of
 * a 2-column catalogue. It is the single place where feed-unit rhythm and
 * span decisions are made for the Discover tab, so the renderer
 * (PinterestMasonryGrid) stays a pure function of `DiscoveryFeedUnit[]`.
 *
 * Truthful-UI constraints (AGENTS.md §11, discoveryFeedUnit.ts):
 *  - Editorial / look / poster units are NEVER invented here. They render
 *    only when the backend sends valid data. The client never fabricates
 *    editorial media or a fake inclusion reason.
 *  - `recommendation_break` is used only as a literal content-type heading
 *    immediately before real units ("Looks", "Moodboards", "Pulse").
 *  - Hero spans are art direction over REAL media geometry: a listing with a
 *    landscape media aspect (≥1.2) may span both columns. No fabricated
 *    imagery, no fake aspect ratios.
 *
 * Stability across pagination: hero eligibility is per-listing and creator
 * chapters are distributed from actual chapter availability + feed length.
 */

import type { Listing } from '../domain';
import {
  buildListingFeedUnit,
  type CollectionRailFeedUnit,
  type DiscoveryFeedUnit,
  type LookFeedUnit,
  type MoodboardFeedUnit,
  type PosterFeedUnit,
  type ListingFeedUnit,
  type RecommendationBreakFeedUnit,
} from '../contracts/discoveryFeedUnit';
import type { LookApiItem } from '../services/looksApi';
import type { PosterStory } from '../services/postersApi';
import type { Moodboard } from '../services/moodboardApi';
import type { GalleriaCollection } from '../services/galleriaApi';
import { resolveListingMediaAspectRatio } from './listingMediaGeometry';
import { getListingCoverUri, isVideoUri } from '../utils/media';
import { namespaceT } from '../i18n/i18n';
import { FeedLayout } from '../theme/designTokens';

/**
 * Aspect ratio at or above which a listing's real media is considered
 * landscape enough to anchor a full-width hero row. Below this, the listing
 * stays a single-column masonry tile (portrait/square media reads better in a
 * narrow column than stretched across two).
 */
const HERO_ASPECT_THRESHOLD = 1.2;

/**
 * Minimum number of single-column listings between hero rows, so heroes
 * remain a deliberate rhythm break rather than dominating the feed.
 */
const HERO_MIN_GAP = 8;

/**
 * Canonical column count for the discovery feed on phones. The assembler's
 * span decisions (full-width heroes, editorial breaks) are authored against
 * the SAME resolved value the renderer uses — the two must agree or heroes
 * demote to fractional-width orphans.
 *
 * The ladder itself is published once in `theme/designTokens.ts` →
 * `FeedLayout.feedColumns` / `columnRungs` (VNT-024/VNT-038/VNT-059: the
 * column count is a qualified resource, not code per surface). This module
 * delegates; it no longer owns numbers.
 */
export const DISCOVERY_FEED_COLUMNS = FeedLayout.feedColumns;

/** Resolve the published ladder against a container width. */
export function resolveDiscoveryFeedColumns(containerWidth: number): number {
  return FeedLayout.columnsFor(containerWidth);
}

/**
 * Listing-only fallback depth after which the curated-collections rail interrupts
 * the stagger. Six listings ≈ two full masonry rows below the hero — the
 * rail lands inside the second viewport as an authored module rather than
 * stacking above the feed as another header block.
 */
const COLLECTION_RAIL_ROWS_BEFORE_INSERTION = 3;

/**
 * The personalised feed's listing source: the ranked recommendation slate
 * leads, and the paginated listings cursor continues beneath it (minus
 * anything the slate already served). The recommendations endpoint returns
 * one fixed page — without the backfill a personalised feed dead-ends after
 * it while the cursor keeps paging listings nobody renders.
 */
export function mergeRankedWithBackfill(ranked: Listing[], backfill: Listing[]): Listing[] {
  if (ranked.length === 0) return backfill;
  const served = new Set(ranked.map((listing) => listing.id));
  const rest = backfill.filter((listing) => !served.has(listing.id));
  return rest.length === 0 ? ranked : [...ranked, ...rest];
}

export interface DiscoverySupplementalContent {
  /** Published, server-ranked Looks. */
  looks?: LookApiItem[];
  /** Active public Poster stories. */
  posters?: PosterStory[];
  /** Public, backend-owned Moodboards. Demo rows are rejected below. */
  moodboards?: Moodboard[];
}

/**
 * Assemble a heterogeneous discovery feed from a list of marketplace
 * listings. Landscape-media listings may become full-width anchors. Real
 * creator chapters are distributed evenly through the available listing
 * feed; no empty or invented recommendation sections are emitted.
 *
 * @param listings  The raw marketplace listings (cached or fresh).
 * @param numColumns  The masonry column count (used to set full-width spans).
 */
export function assembleDiscoveryFeed(
  listings: Listing[],
  numColumns = 2,
  supplemental: DiscoverySupplementalContent = {},
): DiscoveryFeedUnit[] {
  const looks = buildLookUnits(supplemental.looks ?? []);
  const posters = buildPosterUnits(supplemental.posters ?? []);
  const moodboards = buildMoodboardUnits(supplemental.moodboards ?? [], numColumns);

  const chapters = buildCreatorChapters(looks, posters, moodboards, numColumns);
  if (listings.length === 0) return chapters.flat();

  // Within-page dedupe — the serve contract does not guarantee unique ids
  // across sources; a duplicated listing must never render twice.
  const seenListingIds = new Set<string>();
  const uniqueListings = listings.filter((listing) => {
    if (seenListingIds.has(listing.id)) return false;
    seenListingIds.add(listing.id);
    return true;
  });

  const listingUnits: ListingFeedUnit[] = [];
  let listingsSinceHero = HERO_MIN_GAP; // allow the first eligible listing to be a hero

  uniqueListings.forEach((listing) => {
    const aspectRatio = resolveListingMediaAspectRatio(listing);
    const isLandscape = aspectRatio >= HERO_ASPECT_THRESHOLD;
    const canBeHero = isLandscape && listingsSinceHero >= HERO_MIN_GAP;

    const unit = buildListingFeedUnit(
      listing,
      // Use getListingCoverUri to always pick an image (not a video) for the
      // tile's primary media. ExpoImage cannot render video URIs, so passing
      // a video here would show a broken tile. Video playback in feed is
      // handled by the full ProductCard, not the lightweight discovery tile.
      getListingCoverUri(listing.images ?? [], '', listing.media ?? []),
      aspectRatio,
      listing.isSold ? 'sold' : undefined,
    );

    if (canBeHero) {
      unit.span = numColumns;
      listingsSinceHero = 0;
    } else {
      listingsSinceHero += 1;
    }

    listingUnits.push(unit);
  });

  if (chapters.length === 0) return listingUnits;

  // Content-aware cadence: distribute only the chapters that actually exist
  // across the current feed length. A chapter waits one position when its
  // target follows a full-width media hero, preserving a clean silhouette.
  const targets = chapters.map((_, index) => (
    Math.max(1, Math.round(((index + 1) * listingUnits.length) / (chapters.length + 1)))
  ));
  const units: DiscoveryFeedUnit[] = [];
  let chapterIndex = 0;
  listingUnits.forEach((unit, index) => {
    units.push(unit);
    if (chapterIndex >= chapters.length) return;
    const target = targets[chapterIndex];
    const followedHero = (unit.span ?? 1) >= numColumns;
    const isFinalListing = index === listingUnits.length - 1;
    if (index + 1 >= target && (!followedHero || isFinalListing)) {
      units.push(...chapters[chapterIndex]);
      chapterIndex += 1;
    }
  });
  while (chapterIndex < chapters.length) {
    units.push(...chapters[chapterIndex]);
    chapterIndex += 1;
  }
  return units;
}

function buildLookUnits(looks: LookApiItem[]): LookFeedUnit[] {
  return looks
    .filter((look) => look.status === 'published' && look.visibility === 'public')
    .map((look) => {
      const isVideo = look.mediaType === 'video' || isVideoUri(look.mediaUrl);
      const coverImageUri = isVideo ? (look.posterUrl ?? '') : look.mediaUrl;
      return { look, coverImageUri };
    })
    .filter((entry) => entry.coverImageUri.trim().length > 0)
    .slice(0, 4)
    .map(({ look, coverImageUri }) => ({
      id: `look:${look.id}`,
      type: 'look' as const,
      look,
      title: look.title || look.caption || namespaceT('looks')('tile.fallbackTitle'),
      coverImageUri,
      /* Looks carry no server-side media dimensions in this stack (no width/height
         on the look asset contract), so there is no authoritative ratio to lay out
         with. Reserving 4:5 here and treating it as truth makes every look tile the
         same height — a uniform block, not a masonry stagger. `null` defers the
         frame to the measured decode instead, which is the mechanism listings use
         when their rows carry no `media[]` geometry. The 4:5 editorial shape stays
         the documented art-direction target for first paint in the renderer. */
      aspectRatio: null,
      itemIds: look.tags.flatMap((tag) => tag.listingId ? [tag.listingId] : []),
      // Server-truth placeholder contract — undefined when the look's bound
      // asset has no processed placeholder (fail-closed).
      blurhash: look.blurhash ?? undefined,
      lqip: look.lqip ?? undefined,
      focalPoint: look.focalPoint ?? undefined,
    }));
}

function buildPosterUnits(posters: PosterStory[]): PosterFeedUnit[] {
  return posters
    .filter((story) => story.status === 'active' && story.audience === 'public')
    .flatMap((story): PosterFeedUnit[] => {
      const coverFrame = story.frames.find((frame) => frame.mediaUrl.trim().length > 0);
      if (!coverFrame) return [];
      const coverUri = coverFrame.mediaType === 'video'
        ? (coverFrame.posterUrl ?? '')
        : coverFrame.mediaUrl;
      if (!coverUri.trim()) return [];
      return [{
        id: `poster:${story.id}`,
        type: 'poster',
        story,
        coverUri,
        /* Same rule as look covers: poster frames have no server-reported pixel
           geometry, so the frame is reserved at the measured decode rather than at
           a fixed 9:16 that every poster would then share. */
        aspectRatio: null,
        // Cover-frame placeholder contract from the bound media asset —
        // undefined when the frame predates the pipeline (fail-closed).
        blurhash: coverFrame.blurhash ?? undefined,
        lqip: coverFrame.lqip ?? undefined,
        focalPoint: coverFrame.focalPoint ?? undefined,
      }];
    })
    .slice(0, 4);
}

function buildMoodboardUnits(moodboards: Moodboard[], numColumns: number): MoodboardFeedUnit[] {
  return moodboards
    .filter((moodboard) => (
      moodboard.isPublic
      && !moodboard.isDemo
      && moodboard.coverImage.trim().length > 0
      && moodboard.items.length > 0
    ))
    .slice(0, 2)
    .map((moodboard) => ({
      id: `moodboard:${moodboard.id}`,
      type: 'moodboard' as const,
      moodboard,
      coverUri: moodboard.coverImage,
      aspectRatio: 16 / 10,
      span: numColumns,
      // Cover placeholder contract — resolved server-side from the asset or
      // listing image behind cover_image_url; undefined when unresolvable.
      blurhash: moodboard.coverBlurhash ?? undefined,
      lqip: moodboard.coverLqip ?? undefined,
      focalPoint: moodboard.coverFocalPoint ?? undefined,
    }));
}

function buildCreatorChapters(
  looks: LookFeedUnit[],
  posters: PosterFeedUnit[],
  moodboards: MoodboardFeedUnit[],
  numColumns: number,
): DiscoveryFeedUnit[][] {
  // Break labels are rendered section headings — resolved per call (not
  // module scope) so a locale change mid-session re-labels the next
  // assembly rather than pinning the language the module loaded under.
  const discoveryT = namespaceT('discovery');
  const pulseT = namespaceT('pulseFeed');
  const chapters: DiscoveryFeedUnit[][] = [];
  if (looks.length > 0) {
    chapters.push([buildContentBreak(discoveryT('feed.moduleLooks'), 'looks', numColumns), ...looks.slice(0, 2)]);
  }
  if (moodboards.length > 0) {
    chapters.push([buildContentBreak(discoveryT('feed.moduleMoodboards'), 'moodboards', numColumns), moodboards[0]]);
  }
  if (posters.length > 0) {
    chapters.push([buildContentBreak(pulseT('title'), 'posters', numColumns), ...posters.slice(0, 2)]);
  }
  return chapters;
}

function buildContentBreak(
  label: string,
  id: string,
  numColumns: number,
): RecommendationBreakFeedUnit {
  return {
    id: `break:${id}`,
    type: 'recommendation_break',
    label,
    span: numColumns,
  };
}

/**
 * Weave the curated-collections rail into assembled feed units.
 *
 * Inserted after three complete listing rows, but never
 * directly on the heels of a full-width unit — the same silhouette rule the
 * creator chapters use (a rail right after a hero stacks two wide modules
 * into one flat band). On feeds shorter than the target depth the rail
 * appends at the end. With no collections the units pass through untouched —
 * an empty rail is never emitted.
 *
 * Runs as a view-layer composition step (the rail is surface chrome for a
 * content module, not a listing rhythm decision), which keeps the hook and
 * every other `assembleDiscoveryFeed` consumer untouched.
 */
export function insertCollectionRailUnit(
  units: DiscoveryFeedUnit[],
  collections: GalleriaCollection[],
  numColumns: number,
  options?: { refreshFailed?: boolean },
): DiscoveryFeedUnit[] {
  if (collections.length === 0 || units.length === 0) return units;
  const listingsBeforeRail = COLLECTION_RAIL_ROWS_BEFORE_INSERTION * Math.max(1, numColumns);
  const rail: CollectionRailFeedUnit = {
    id: 'collectionRail:curated',
    type: 'collection_rail',
    collections,
    span: numColumns,
    refreshFailed: options?.refreshFailed === true,
  };
  // A real creator chapter is already a deliberate change of visual
  // language. Prefer the first safe trailing seam after any qualifying
  // chapter; a chapter may be followed by another full-width chapter, so
  // inspect all chapter seams before falling back to listing depth.
  let chapterListingsSeen = 0;
  const chapterIndexes = new Set<number>();
  for (let i = 0; i < units.length; i++) {
    const unit = units[i];
    if (unit.type === 'listing') chapterListingsSeen += 1;
    if (unit.type !== 'recommendation_break') continue;

    let end = i + 1;
    while (end < units.length && units[end].type !== 'listing' && units[end].type !== 'recommendation_break') end += 1;
    const chapterEnd = end - 1;
    if (chapterEnd <= i) continue;
    for (let chapterIndex = i; chapterIndex <= chapterEnd; chapterIndex++) chapterIndexes.add(chapterIndex);
    if (chapterListingsSeen < Math.max(1, numColumns)) continue;

    // A chapter seam is the boundary after its last child, not an arbitrary
    // compact gap within the chapter. Check the next unit too so another
    // full-width chapter heading cannot sit directly against the rail.
    const current = units[chapterEnd];
    const next = units[chapterEnd + 1];
    const currentIsWide = (current.span ?? 1) >= numColumns;
    const nextIsWide = next != null && (next.span ?? 1) >= numColumns;
    if (!currentIsWide && !nextIsWide) {
      return [...units.slice(0, chapterEnd + 1), rail, ...units.slice(chapterEnd + 1)];
    }
    i = chapterEnd;
  }

  let listingsSeen = 0;
  let reachedFallbackDepth = false;
  let earlierSafeBoundary: number | null = null;
  for (let i = 0; i < units.length; i++) {
    const unit = units[i];
    if (unit.type === 'listing') listingsSeen += 1;
    if (listingsSeen >= listingsBeforeRail) reachedFallbackDepth = true;
    const currentIsWide = (unit.span ?? 1) >= numColumns;
    const next = units[i + 1];
    const nextIsWide = next != null && (next.span ?? 1) >= numColumns;
    // The fallback may use a chapter's outer trailing boundary, but it must
    // never split its heading from its cards or split cards within it.
    const insideChapter = chapterIndexes.has(i) && chapterIndexes.has(i + 1);
    const safeBoundary = !insideChapter && !currentIsWide && !nextIsWide;
    if (safeBoundary && !reachedFallbackDepth) earlierSafeBoundary = i;
    if (safeBoundary && reachedFallbackDepth) {
      return [...units.slice(0, i + 1), rail, ...units.slice(i + 1)];
    }
  }
  // If a wide unit occupies the preferred seam at the end of the feed, move
  // back to the nearest compact seam rather than losing the available module.
  if (earlierSafeBoundary != null) {
    return [
      ...units.slice(0, earlierSafeBoundary + 1),
      rail,
      ...units.slice(earlierSafeBoundary + 1),
    ];
  }
  // Keep the rail available in sparse/all-wide feeds. This final append can
  // touch a full-width unit only when no safe compact boundary exists.
  return [...units, rail];
}

/**
 * Narrow a `DiscoveryFeedUnit` to its `ListingFeedUnit` variant, or null.
 * Used by the renderer to recover the listing payload for listing tiles.
 */
export function asListingUnit(
  unit: DiscoveryFeedUnit,
): ListingFeedUnit | null {
  return unit.type === 'listing' ? (unit as ListingFeedUnit) : null;
}
