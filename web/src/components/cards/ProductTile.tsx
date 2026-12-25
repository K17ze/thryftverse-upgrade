'use client';

/**
 * ProductTile — media-first tile: reserved aspect ratio (feed-clamped to
 * the [0.75, 2.1] display band), sold scrim, on-media status via
 * MediaBadge (Paused / video), Vinted-grammar heart top-right
 * (hover/focus-within reveal, permanent when wishlisted, always visible
 * on touch), and a ≤4-frame photo pager on hover-capable pointers
 * (dots + edge chevrons + swipe — TilePhotoPager). Single-image tiles
 * keep the 3% media-zoom; touch keeps the single-image tile. Metadata budget:
 * identity on a reserved two-line budget → price (+ struck original) +
 * demand signal sharing one wrapping baseline row → size·condition · free
 * delivery · offerability → auction state → seller-attribution footer. Media stays bare (Vinted/Grailed grammar) — the single exception is
 * the paid-placement disclosure, which is a property of the placement and not
 * of the item, so it rides the media as a MediaBadge bottom-left rather than
 * occupying a line in the caption: keeping it out of the caption is what makes
 * a row's price baseline constant (measured in
 * docs/research/uiux-parity-2026-10/97-root-cause-diagnosis-2026-10-12.md §RC3).
 * Seller lives on
 * the PDP by default; discovery walls opt into seller presence via
 * `showSeller`, rendered as a quiet attribution line inside TileMetadata
 * (avatar + @handle + verified tick, never an on-media chip, never
 * rendered when the row carries no seller handle). Whole tile navigates
 * via a stretched link; action controls sit above it.
 * Decomposed into modular domain components (< 400 LOC standard):
 *  - TileVideo
 *  - TileQuickActions
 *  - TileMetadata
 */

import Link from 'next/link';
import { memo, useCallback, useRef, useState } from 'react';
import type { DiscoveryListingSummary } from '@/lib/contracts/domain';
import { useTransitionLink } from '@/lib/transitions';
import { AppImage } from '@/components/ui/AppImage';
import { MediaBadge } from '@/components/ui/MediaBadge';
import { SoldOverlay } from '@/components/ui/SoldOverlay';
import {
  getListingCoverUri,
  getPrimaryMedia,
  resolveListingMediaAspectRatio,
  clampFeedMediaAspectRatio,
  DEFAULT_LISTING_MEDIA_ASPECT_RATIO,
  isVideoUri,
  isUsableUri,
  getCategoryFocalPoint,
} from '@/lib/utils/media';
import { listingTileAlt } from '@/lib/utils/listingAlt';
import { TileVideo } from './TileVideo';
import { TileQuickActions } from './TileQuickActions';
import { TileMetadata } from './TileMetadata';
import { TilePhotoPager, TILE_PAGER_MAX_FRAMES } from './TilePhotoPager';

/** Media `sizes` for a tile inside the shared masonry/result grids —
 *  the column model is width-anchored (~250px target, useMasonryColumns),
 *  so past the 2-up floor the slot is a fixed ~250px at every viewport.
 *  Fixed-width rails override with their own slot size. */
export const PRODUCT_TILE_SIZES = '(max-width: 624px) 50vw, 250px';

// A regrouped wall may remount a tile. Keep its local photo choice tied
// to the actual served object and media sequence; no storage/persistence
// claim, cross-item reuse, or retained objects after the query releases them.
const photoChoices = new WeakMap<DiscoveryListingSummary, {
  mediaKey: string;
  index: number;
  seen: readonly number[];
}>();

export interface ProductTileProps {
  item: DiscoveryListingSummary;
  /** Reserve the frame — from server media metadata or measured fallback. */
  aspectRatio?: number;
  visualOnly?: boolean;
  priority?: boolean;
  /** Media `sizes` — defaults to the masonry column ladder; fixed-width
   *  rails pass their real slot width instead. */
  sizes?: string;
  /** Link-level module attribution (Depop moduleOrigin grammar) — stamped
   *  as `data-module-origin` on the tile's stretched link so rails can
   *  attribute their traffic without touching the destination URL. */
  moduleOrigin?: string;
  /** Opt-in seller presence: appends a quiet attribution meta line under
   *  the media — 16px avatar + @handle + verified tick at text-meta
   *  weight (bare-media grammar; the on-media chip was the assembled
   *  tell). Only discovery walls pass this; the line self-omits whenever
   *  the row carries no seller handle. */
  showSeller?: boolean;
  /** Regroupable discovery walls; independent rails keep their own state. */
  rememberPhoto?: boolean;
}

/**
 * Memoized — the grid's hottest leaf. A toast, a save elsewhere in the
 * feed, or a sibling's hover state re-renders the grid container; the
 * tile's props (item reference + primitives) don't change, so the tile
 * skips its media + metadata render. Requires callers to keep `item`
 * references stable (feed units are memoized upstream) and callbacks
 * already live in stores, not props.
 */
function ProductTileImpl({
  item,
  aspectRatio,
  visualOnly,
  priority,
  sizes = PRODUCT_TILE_SIZES,
  moduleOrigin,
  showSeller = false,
  rememberPhoto = false,
}: ProductTileProps) {
  const transitionLink = useTransitionLink();
  const usableImages = item.images.filter(isUsableUri);
  const cover = getListingCoverUri(item.images);
  const primaryMedia = getPrimaryMedia(item);

  /** A video cover renders a real <video> — autoplay grammar lives in
   *  TileVideo; a non-cover video just earns the play badge. */
  const coverIsVideo = isVideoUri(cover);
  const hasVideo = usableImages.some(isVideoUri);
  // Feed display clamp (Pinterest F3): a caller-declared slot wins
  // (authored crop), otherwise the file's own ratio is clamped into the
  // feed band so an extreme frame can't own a column. The PDP gallery
  // resolves the unclamped ratio — the display clamp never rewrites the
  // data.
  const ratio =
    aspectRatio ??
    clampFeedMediaAspectRatio(
      resolveListingMediaAspectRatio(item) ??
        DEFAULT_LISTING_MEDIA_ASPECT_RATIO,
    );

  const isPaused = item.status === 'paused';

  /**
   * Multi-photo pager (eBay F1): tiles with ≥2 still frames get an
   * in-place carousel — ≤4-dot row + edge chevrons on hover/focus,
   * horizontal swipe on the stretched-link surface, arrow keys inside
   * the carousel. Video covers own the tile instead (a video frame is
   * the browse experience, and its pause control keeps the top-left
   * corner), so the pager only ever serves still frames. Single-image
   * tiles keep the 3% hover zoom.
   */
  const stillFrames = coverIsVideo
    ? []
    : usableImages.filter((u) => !isVideoUri(u));
  const pagerFrames =
    stillFrames.length > 1 ? stillFrames.slice(0, TILE_PAGER_MAX_FRAMES) : null;

  // The tile owns the pager index so the chevrons/dots, the swipe
  // surface and the keyboard path all drive one frame. `seen` bounds
  // lazy overlay mounts to frames actually paged to.
  const mediaKey = JSON.stringify(pagerFrames);
  const remembered = rememberPhoto ? photoChoices.get(item) : undefined;
  const initialChoice = remembered?.mediaKey === mediaKey ? remembered : null;
  const [photo, setPhoto] = useState(() => initialChoice?.index ?? 0);
  const [seen, setSeen] = useState<readonly number[]>(() => initialChoice?.seen ?? [0]);
  const frameCount = pagerFrames?.length ?? 0;
  const selectPhoto = useCallback(
    (next: number) => {
      const clamped = Math.max(0, Math.min(frameCount - 1, next));
      const nextSeen = seen.includes(clamped) ? seen : [...seen, clamped];
      if (rememberPhoto) photoChoices.set(item, { mediaKey, index: clamped, seen: nextSeen });
      setPhoto(clamped);
      setSeen(nextSeen);
    },
    [frameCount, seen, item, mediaKey, rememberPhoto],
  );

  /** Horizontal swipe on the stretched link — hover-capable pointers
   *  only (touch keeps the single-image tile; a coarse horizontal pan
   *  belongs to scroll). One page per gesture past the ~48px
   *  mostly-horizontal threshold; the trailing click that a drag leaves
   *  behind is swallowed so a swipe never navigates. */
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const swipeFired = useRef(false);
  const swiped = useRef(false);
  const onSwipeDown = (e: React.PointerEvent) => {
    if (pagerFrames == null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (!window.matchMedia('(hover: hover)').matches) return;
    swipeStart.current = { x: e.clientX, y: e.clientY };
    swipeFired.current = false;
    swiped.current = false;
  };
  const onSwipeMove = (e: React.PointerEvent) => {
    const s = swipeStart.current;
    if (!s || swipeFired.current) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      swipeFired.current = true;
      swiped.current = true;
      selectPhoto(photo + (dx < 0 ? 1 : -1));
    }
  };
  const onSwipeEnd = () => {
    swipeStart.current = null;
  };

  /** Seller meta line — opt-in, rendered under the media by TileMetadata.
   *  Gated on a real handle so the wall never fabricates identity: a null
   *  seller or a seller with no username renders nothing (a bare avatar
   *  is not identity). The handle also joins the tile's accessible name
   *  below, so the line itself stays decorative. */
  const seller = showSeller ? item.seller : null;
  const sellerHandle = seller?.username?.trim() || null;
  const showSellerMeta = seller != null && sellerHandle != null;

  /** Row-generated accessible name (Vinted grammar, lib/utils/listingAlt)
   *  shared by the media alt, the video label, and the stretched link.
   *  listingTileAlt doesn't carry the seller, so a rendered attribution
   *  line adds "by @handle" here instead of double-announcing itself. */
  const tileLabel =
    listingTileAlt(item) +
    (showSellerMeta ? `, by @${sellerHandle}` : '');

  return (
    <article
      className={`group relative pressable ${item.isSold ? 'opacity-70' : ''}`}
    >
      <div className="relative overflow-hidden rounded-xl bg-surface-alt">
        {coverIsVideo ? (
          <TileVideo src={cover} label={tileLabel} aspectRatio={ratio} />
        ) : (
          <AppImage
            src={cover}
            alt={tileLabel}
            aspectRatio={ratio}
            naturalWidth={primaryMedia?.width}
            naturalHeight={primaryMedia?.height}
            focalPoint={
              primaryMedia?.focalPoint ?? getCategoryFocalPoint(item.category)
            }
            blurDataURL={primaryMedia?.lqip ?? null}
            priority={priority}
            sizes={sizes}
            className={pagerFrames ? '' : 'media-zoom'}
          />
        )}
        {pagerFrames ? (
          <TilePhotoPager
            frames={pagerFrames}
            media={item.media}
            aspectRatio={ratio}
            fallbackFocal={
              primaryMedia?.focalPoint ?? getCategoryFocalPoint(item.category)
            }
            sizes={sizes}
            label={item.title}
            index={photo}
            seen={seen}
            onSelect={selectPhoto}
          />
        ) : null}

        {/* Sold — scrim + centered label. Paused — the same status
            grammar at badge weight: a small on-media chip, no scrim, so
            the tile stays browsable without reading as purchasable. */}
        {item.isSold ? (
          <SoldOverlay />
        ) : isPaused ? (
          <MediaBadge className="absolute left-2 top-2">Paused</MediaBadge>
        ) : null}

        {/* Non-cover video badge — top-left so it never collides with
            the heart. Video covers own their badge inside TileVideo —
            it's suppressed while the clip is actually playing. */}
        {!coverIsVideo && hasVideo ? (
          <MediaBadge icon="play" className="absolute left-2 top-2" aria-label="Has video" />
        ) : null}

        {/* Paid-placement disclosure + bump marker (RC3 closure, migration
            423). This line used to sit at the head of the caption block,
            where its 15px pushed a promoted tile's price down against its
            neighbours — half of the 36px price baseline spread measured
            across one row of /browse in
            docs/research/uiux-parity-2026-10/97-root-cause-diagnosis-2026-10-12.md.
            Both labels qualify the placement/state, not the item, so they
            belong on the media with the other status labels (the badge
            grammar), and the caption block stays identical for every tile
            in a row. Bottom-left: top-left is Paused/video's and top-right
            is the heart's. Both markers are server-stamped — no bump row,
            no "Bumped"; no promotion, no disclosure. */}
        {!item.isSold && (item.disclosure || item.isBumped) ? (
          <div className="absolute bottom-2 left-2 flex items-center gap-1">
            {item.isBumped ? (
              <MediaBadge
                aria-label="Bumped to the top of the feed by the seller"
              >
                Bumped
              </MediaBadge>
            ) : null}
            {item.disclosure ? (
              <MediaBadge>{item.disclosure}</MediaBadge>
            ) : null}
          </div>
        ) : null}

        {/* Quick actions — 44px hit areas, glyph scrim, no chrome circles. */}
        <TileQuickActions item={item} />
      </div>

      {/* Info — metadata budget: identity (two-line budget) → price + demand on one wrapping baseline row → size·condition · free delivery · offerability → auction state → seller footer. The paid-placement disclosure is on the media above, not in this block. */}
      {!visualOnly ? (
        <TileMetadata item={item} seller={showSellerMeta ? seller : null} />
      ) : null}

      {/* Stretched link — the whole tile navigates; actions sit above it.
          Same generated name as the media alt so screen readers announce
          one consistent label for the tile. The attribution attribute is
          spread (not written literally) because data-* props on a
          component aren't in Link's typed surface. */}
      <Link
        href={`/item/${item.id}`}
        onPointerDown={onSwipeDown}
        onPointerMove={onSwipeMove}
        onPointerUp={onSwipeEnd}
        onPointerCancel={onSwipeEnd}
        onPointerLeave={onSwipeEnd}
        onClick={(e) => {
          // A swipe ends in a click event on this link — swallow it so
          // paging a photo never navigates to the PDP.
          if (swiped.current) {
            swiped.current = false;
            e.preventDefault();
            return;
          }
          transitionLink(e, `/item/${item.id}`);
        }}
        className="absolute inset-0 z-[1] rounded-xl"
        aria-label={tileLabel}
        {...(moduleOrigin ? { 'data-module-origin': moduleOrigin } : null)}
      />
    </article>
  );
}

export const ProductTile = memo(ProductTileImpl);
