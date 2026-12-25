'use client';

/**
 * PdpGallery — the media stage. Authored aspect-ratio main image on
 * mobile, a bounded viewport-capped frame at lg (the complete source
 * inspects at fit=contain), thumbnail column on desktop (rail below on
 * mobile) that keeps the active thumb in view, sold scrim, price-drop /
 * sustainability badges, a hover expand affordance that opens the
 * fullscreen PdpLightbox, and an on-media auction deadline chip that
 * renders only when a real deadline exists.
 *
 * Video entries in the images list are first-class: the stage plays them
 * through a native controlled element contained in the same sized
 * frame, thumbnails and the lightbox render their first frame with a
 * play badge, and paging (thumbs, arrows, keys) reaches them like any
 * photo — a gallery entry is never dropped for being a video (the eBay
 * SRP defect this pre-empts).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { MediaBadge } from '@/components/ui/MediaBadge';
import { SustainabilityChip } from '@/components/ui/Badge';
import type { Listing } from '@/lib/contracts/domain';
import { resolveListingCapabilityReason } from '../../../../packages/domain/listingCapabilities';
import { listingHoldOf } from '../../../../packages/domain/listingHold';
import { useAuctionBoard } from '@/lib/hooks/auction-queries';
import { DATA_MODE } from '@/lib/api/client';
import { useHydrated } from '@/lib/store/useStore';
import {
  countdownLabel,
  countdownUrgency,
  formatDuration,
} from '@/lib/data/fixtures-auctions';
import {
  getCategoryFocalPoint,
  getMediaRecordForUri,
  getPrimaryMedia,
  resolveListingMediaAspectRatio,
  DEFAULT_LISTING_MEDIA_ASPECT_RATIO,
  isUsableUri,
  isVideoUri,
} from '@/lib/utils/media';

import { useMediaQuery } from '@/components/filters/useMediaQuery';
import { ZOOM_SCALE } from './useLightboxWorkflow';

// Fullscreen viewer — mounts only behind the expand affordance, so its
// chunk fetches on first open instead of riding every PDP.
const PdpLightbox = dynamic(
  () => import('./PdpLightbox').then((m) => m.PdpLightbox),
  { ssr: false },
);

interface PdpGalleryProps {
  listing: Listing;
}

/**
 * The one status signal the media stage may carry.
 *
 * A pause is not one fact. A listing another buyer is mid-checkout on is "Reserved" — that is what is
 * happening to it, and it is the only case that word describes. A listing an auction is running on is
 * in an auction, which is why there is no Buy control and what a buyer could take part in instead.
 * Reading migration 305's provenance is what stops the badge attributing someone else's hold to the
 * seller, which is what a `status === 'paused'` check does by default. A sold, withdrawn, unpriced or
 * queued listing earns nothing here; the badge states why the item cannot be bought now, and only that.
 */
function mediaStageStatusBadge(listing: Listing): string | null {
  const reason = resolveListingCapabilityReason(listing);
  if (reason === 'on_hold') {
    const source = listingHoldOf(listing)?.source;
    if (source === 'checkout_reservation') return 'Reserved';
    if (source === 'auction') return 'In an auction';
    return 'Paused';
  }
  return reason === 'paused' ? 'Paused' : null;
}

export function PdpGallery({ listing }: PdpGalleryProps) {
  const hydrated = useHydrated();
  const images = [...new Set(listing.images.filter(isUsableUri))];
  const [active, setActive] = useState(0);
  const [lightbox, setLightbox] = useState(false);
  /** Pointer position (px inside the stage box) driving the inline
   *  magnifier — hover-capable desktops only; null is "no lens". */
  const [lens, setLens] = useState<{ x: number; y: number } | null>(null);
  /** Inline hover-magnify is a pointer-fine desktop affordance (eBay VI
   *  grammar) — touch keeps the tap-to-lightbox path, <lg keeps the
   *  stage unscaled so paging never fights the crop. */
  const canMagnify = useMediaQuery(
    '(hover: hover) and (pointer: fine) and (min-width: 1024px)',
  );
  const galleryRef = useRef<HTMLDivElement>(null);
  const desktopRailRef = useRef<HTMLDivElement>(null);
  const mobileRailRef = useRef<HTMLDivElement>(null);
  /** Pointer-over flag — ←/→ page the photos while the cursor rests on the
   *  gallery (eBay grammar) even before anything inside takes focus. */
  const hoverRef = useRef(false);

  const ratio =
    resolveListingMediaAspectRatio(listing) ?? DEFAULT_LISTING_MEDIA_ASPECT_RATIO;
  const primaryMedia = getPrimaryMedia(listing);
  const focalPoint = primaryMedia?.focalPoint ?? getCategoryFocalPoint(listing.category);
  const current = Math.min(active, Math.max(0, images.length - 1));
  const stageSrc = images[current];
  const stageIsVideo = !!stageSrc && isVideoUri(stageSrc);
  /** The active frame's own media record — per-image dims/focal when the
   *  pipeline measured them; the cover record backstops. The stage box
   *  keeps the authored `ratio` below lg and a bounded height at lg so
   *  paging photos never reflows the layout — inside it the complete
   *  source inspects at fit=contain, no crop and no distortion. */
  const stageMedia = getMediaRecordForUri(listing.media, stageSrc) ?? primaryMedia;

  const showSustainability =
    !listing.isSold &&
    (listing.sustainabilityGrade === 'A' || listing.sustainabilityGrade === 'B');

  const statusBadge = mediaStageStatusBadge(listing);

  // A photo change drops the lens — magnification never survives onto a
  // different frame (same rule as the lightbox's zoom reset).
  useEffect(() => {
    setLens(null);
  }, [current]);

  // Rails scroll when they overflow — keep the active thumb visible.
  useEffect(() => {
    for (const rail of [desktopRailRef.current, mobileRailRef.current]) {
      rail
        ?.querySelector('[aria-pressed="true"]')
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [current]);

  /** Page through photos — wraps at the ends, same as the lightbox. */
  const step = useCallback(
    (dir: 1 | -1) => {
      if (images.length < 2) return;
      setActive((a) => (Math.min(a, images.length - 1) + dir + images.length) % images.length);
    },
    [images.length],
  );

  // ←/→ page the photos while the gallery owns focus or the pointer rests
  // on it; Home/End jump to the ends (same wrap-free grammar the lightbox
  // rail uses). Editable targets keep their keys; once the lightbox is
  // open it owns the same keys (its own document listener), so the stage
  // never double-steps behind the overlay.
  useEffect(() => {
    if (images.length < 2 || lightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key !== 'ArrowLeft' &&
        e.key !== 'ArrowRight' &&
        e.key !== 'Home' &&
        e.key !== 'End'
      ) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const focused = galleryRef.current?.contains(target) ?? false;
      if (!focused && !hoverRef.current) return;
      e.preventDefault();
      if (e.key === 'Home') setActive(0);
      else if (e.key === 'End') setActive(images.length - 1);
      else step(e.key === 'ArrowRight' ? 1 : -1);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [images.length, lightbox, step]);

  return (
    <div
      ref={galleryRef}
      role="group"
      aria-label="Item media"
      className="flex flex-col gap-2 lg:flex-row lg:gap-3"
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') hoverRef.current = true;
      }}
      onPointerLeave={() => {
        hoverRef.current = false;
      }}
    >
      {/* Thumbnail column — desktop */}
      {images.length > 1 ? (
        <div
          ref={desktopRailRef}
          className="no-scrollbar hidden w-18 shrink-0 flex-col gap-2 lg:flex lg:max-h-[75vh] lg:overflow-y-auto xl:w-21"
          role="group"
          aria-label="Item photos"
        >
          {images.map((src, i) => (
            <button
              key={src}
              type="button"
              aria-pressed={i === current}
              aria-label={isVideoUri(src) ? `Video ${i + 1}` : `Photo ${i + 1}`}
              disabled={!hydrated}
              onClick={() => setActive(i)}
              className={`pressable relative min-h-11 shrink-0 overflow-hidden rounded-md ${
                i === current ? 'ring-2 ring-brand' : 'opacity-70 hover:opacity-100'
              }`}
            >
              {isVideoUri(src) ? (
                <>
                  <video
                    src={src}
                    muted
                    playsInline
                    preload="metadata"
                    aria-hidden
                    className="aspect-product w-full object-cover"
                  />
                  <MediaBadge icon="play" className="absolute bottom-1 left-1" aria-hidden />
                </>
              ) : (
                <AppImage src={src} alt="" sizes="(min-width: 1280px) 84px, 72px" className="aspect-product w-full" />
              )}
            </button>
          ))}
        </div>
      ) : null}

      {/* Main stage */}
      <div className="min-w-0 flex-1">
        {/* Relative wrapper — the deadline chip and the prev/next arrows
            are real interactives, so they must sit outside the lightbox
            button (no nested interactives). The named group lets the
            arrows reveal on stage hover or focus-within. The status
            badges live here too (inert, pointer-events-none) so the
            video branch — which cannot sit inside a button — shares the
            same on-media chrome. */}
        <div className="group/stage relative">
          {stageIsVideo && !listing.isSold ? (
            /* Video stage — a native controlled element contained in the
               same sized frame the photo stage owns. The expand
               affordance is a real button here: the stage can't wrap the
               video in the lightbox button (a button inside a button is
               invalid), so fullscreen gets its own control, visible on
               touch too. */
            <div className="relative overflow-hidden rounded-xl bg-surface-alt">
              <div
                className="w-full lg:h-[min(720px,calc(100svh-180px))]"
                style={{ aspectRatio: String(ratio) }}
              >
                <video
                  src={stageSrc ?? ''}
                  controls
                  muted
                  playsInline
                  preload="metadata"
                  aria-label={listing.title}
                  className="h-full w-full object-contain"
                />
              </div>
              <button
                type="button"
                onClick={() => setLightbox(true)}
                aria-label="View video full size"
                aria-haspopup="dialog"
                disabled={!hydrated}
                className="pressable absolute right-3 top-3 flex items-center justify-center rounded-md bg-overlay p-2 text-scrim-text-primary"
              >
                <Icon name="scan" size={16} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setLightbox(true)}
              aria-haspopup="dialog"
              aria-label={
                images.length > 0
                  ? stageIsVideo
                    ? 'View video full size'
                    : 'View full size photo'
                  : 'No item photos available'
              }
              disabled={!hydrated || images.length === 0}
              style={{ aspectRatio: String(ratio) }}
              onPointerMove={(e) => {
                // Inline magnifier — pointer-fine desktops only, photos
                // only (the video stage keeps its player, the sold scrim
                // keeps its flat state). The pointer offset anchors the
                // scale origin, the same transform the lightbox applies.
                if (!canMagnify || stageIsVideo || listing.isSold) return;
                const r = e.currentTarget.getBoundingClientRect();
                setLens({ x: e.clientX - r.left, y: e.clientY - r.top });
              }}
              onPointerLeave={() => setLens(null)}
              className="group relative block w-full cursor-zoom-in overflow-hidden rounded-xl bg-surface-alt text-left disabled:cursor-default lg:h-[min(720px,calc(100svh-180px))]"
            >
              {stageIsVideo ? (
                /* Sold (or pre-hydration) video — first frame only, no
                   autoplay under the scrim. */
                <GalleryVideoPoster src={stageSrc ?? ''} />
              ) : (
                /* The zoom wrap — scale anchored at the pointer, clipped
                   by the stage's overflow-hidden: hovering pans a 2.5×
                   inspection view in place while the click still owns
                   the lightbox (no mode switch for condition checks). */
                <div
                  className="h-full w-full"
                  style={
                    lens
                      ? {
                          transform: `scale(${ZOOM_SCALE})`,
                          transformOrigin: `${lens.x}px ${lens.y}px`,
                        }
                      : undefined
                  }
                >
                  <AppImage
                    src={images[current]}
                    alt={listing.title}
                    fit="contain"
                    naturalWidth={stageMedia?.width}
                    naturalHeight={stageMedia?.height}
                    focalPoint={stageMedia?.focalPoint ?? focalPoint}
                    blurDataURL={stageMedia?.lqip ?? null}
                    priority
                    sizes="(max-width: 1024px) 100vw, (max-width: 1440px) 62vw, 950px"
                    className="h-full w-full"
                  />
                </div>
              )}

              {listing.isSold ? (
                <>
                  <span className="absolute inset-0 bg-overlay" aria-hidden />
                  <span className="absolute inset-0 flex items-center justify-center text-item-title font-semibold uppercase tracking-label text-scrim-text-primary">
                    Sold
                  </span>
                </>
              ) : null}

              {/* Expand affordance — desktop hover/focus reveal (Vinted
                  pattern). Shifted left of the visual-search chip so the two
                  top-right controls never stack. */}
              <span
                aria-hidden
                className="absolute right-16 top-3 hidden items-center justify-center rounded-md bg-overlay p-2 text-scrim-text-primary opacity-0 transition-opacity duration-short-3 group-hover:opacity-100 group-focus-visible:opacity-100 lg:flex"
              >
                <Icon name="scan" size={16} />
              </span>
            </button>
          )}

          {/* Visual search entry — the Pinterest Lens pattern: the current
              photo becomes a query. A sibling control over the stage (the
              photo stage is itself a button, so this cannot nest inside it),
              in the same bg-overlay chip grammar as prev/next. Always
              reachable on touch; hover/focus-revealed on desktop so the
              image stays clean where the magnifier already lives. It links
              to the existing /search/visual?image= deep link — the analysis
              runs against the real listing photo, never a fabricated match.
              Photo stages only: a video frame is not a scorable still. */}
          {!stageIsVideo && images.length > 0 ? (
            <Link
              href={`/search/visual?image=${encodeURIComponent(images[current] ?? '')}`}
              aria-label="Search for visually similar items"
              className="pressable absolute right-3 top-3 z-10 flex h-11 w-11 items-center justify-center rounded-md bg-overlay text-scrim-text-primary opacity-100 transition-opacity duration-short-3 lg:pointer-events-none lg:opacity-0 lg:group-hover/stage:pointer-events-auto lg:group-hover/stage:opacity-100 lg:group-focus-within/stage:pointer-events-auto lg:group-focus-within/stage:opacity-100"
            >
              <Icon name="camera" size={18} />
            </Link>
          ) : null}

          {/* Badge cascade — price drop wins over sustainability */}
          {/* The discount belongs to the price block — restating it on
              media would say the same fact twice in one viewport. Over a
              playing video the chip drops below the pause control so the
              two never stack. */}
          {!listing.isSold && showSustainability && listing.sustainabilityGrade ? (
            <span
              className={`pointer-events-none absolute left-3 ${
                stageIsVideo && !listing.isSold ? 'top-12' : 'top-3'
              }`}
            >
              <SustainabilityChip grade={listing.sustainabilityGrade} onMedia />
            </span>
          ) : null}

          {images.length > 1 ? (
            <MediaBadge className="tnum pointer-events-none absolute bottom-3 right-3">
              {current + 1} / {images.length}
            </MediaBadge>
          ) : null}

          {/* Prev/next — desktop on-media controls in the same bg-overlay
              chip grammar as the expand affordance and counter. Hidden
              until the stage is hovered or owns focus; pointer events are
              inert while invisible so they never swallow a lightbox click,
              and they re-arm on keyboard focus (focus-visible). */}
          {images.length > 1 ? (
            <>
              {[
                {
                  dir: -1 as const,
                  icon: 'back' as const,
                  label: 'Previous photo',
                  side: 'left-3',
                },
                {
                  dir: 1 as const,
                  icon: 'forward' as const,
                  label: 'Next photo',
                  side: 'right-3',
                },
              ].map(({ dir, icon, label, side }) => (
                <button
                  key={label}
                  type="button"
                  aria-label={label}
                  disabled={!hydrated}
                  onClick={() => step(dir)}
                  className={`pressable absolute ${side} top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-md bg-overlay text-scrim-text-primary opacity-0 transition-opacity duration-short-3 focus-visible:opacity-100 group-hover/stage:pointer-events-auto group-hover/stage:opacity-100 group-focus-within/stage:pointer-events-auto group-focus-within/stage:opacity-100 lg:flex lg:pointer-events-none`}
                >
                  <Icon name={icon} size={18} />
                </button>
              ))}
            </>
          ) : null}

          {/* The urgency slot — one signal, bottom-left, only when a real contract state exists.
              A pause or a hold takes the slot outright (a listing someone else is mid-checkout on,
              or an auction lot held by its own auction, cannot also carry a live auction deadline, so
              the board query stays unmounted for them); otherwise a real auction window earns the
              countdown. Ordinary listings get nothing — urgency is never fabricated. */}
          {statusBadge ? (
            <MediaBadge className="absolute bottom-3 left-3">{statusBadge}</MediaBadge>
          ) : listing.auctionEndsAt != null || DATA_MODE !== 'live' ? (
            <AuctionDeadlineChip listing={listing} />
          ) : null}
        </div>

        {/* Thumbnail rail — mobile / tablet */}
        {images.length > 1 ? (
          <div
            ref={mobileRailRef}
            className="no-scrollbar mt-2 flex gap-2 overflow-x-auto lg:hidden"
            role="group"
            aria-label="Item photos"
          >
            {images.map((src, i) => (
              <button
                key={src}
                type="button"
                aria-pressed={i === current}
                aria-label={isVideoUri(src) ? `Video ${i + 1}` : `Photo ${i + 1}`}
                disabled={!hydrated}
                onClick={() => setActive(i)}
                className={`pressable relative w-16 shrink-0 overflow-hidden rounded-md ${
                  i === current ? 'ring-2 ring-brand' : 'opacity-70'
                }`}
              >
                {isVideoUri(src) ? (
                  <>
                    <video
                      src={src}
                      muted
                      playsInline
                      preload="metadata"
                      aria-hidden
                      className="aspect-product w-full object-cover"
                    />
                    <MediaBadge icon="play" className="absolute bottom-1 left-1" aria-hidden />
                  </>
                ) : (
                  <AppImage src={src} alt="" sizes="64px" className="aspect-product w-full" />
                )}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {/* Photo/video index announcements — arrow/Home/End paging changes
          what sighted users see; the live region keeps non-visual users in
          step without repeating the visible counter's chrome. */}
      {images.length > 1 ? (
        <span aria-live="polite" className="sr-only">
          {stageIsVideo ? 'Video' : 'Photo'} {current + 1} of {images.length}
        </span>
      ) : null}

      {/* Fullscreen viewer — backdrop click / Escape / arrows / swipe */}
      {lightbox ? (
        <PdpLightbox
          images={images}
          index={current}
          onIndexChange={setActive}
          onClose={() => setLightbox(false)}
          title={listing.title}
          aspectRatio={ratio}
          focalPoint={focalPoint}
          media={listing.media}
        />
      ) : null}
    </div>
  );
}

/**
 * GalleryVideoPoster — a video entry's first frame rendered as a still.
 * The sold-stage grammar for a video entry: no autoplay under the scrim,
 * the frame still shows the item. (Live video playback belongs to the
 * TileVideo stage branch; rails use the same still + play badge inline.)
 */
function GalleryVideoPoster({ src }: { src: string }) {
  return (
    <video
      src={src}
      muted
      playsInline
      preload="metadata"
      aria-hidden
      className="h-full w-full object-cover"
    />
  );
}

/**
 * AuctionDeadlineChip — the eBay "ending soon" beat, placed on-media like
 * the VI urgency banner. Renders only when a real deadline exists: the
 * listing is linked to a live/upcoming auction on the board (fixture or
 * live data), or the listing payload itself carries `auctionEndsAt`.
 * Everything else gets nothing — urgency is never fabricated.
 *
 * Mount is gated upstream (the media stage renders the chip only for
 * listings with payload linkage, or fixture mode where the linkage lives
 * only on the auction side) so the board query + 1s tick never run for
 * ordinary live PDPs.
 *
 * Isolated component so the board's 1s tick re-renders the chip, not the
 * media stage.
 */
function AuctionDeadlineChip({ listing }: { listing: Listing }) {
  const { auctions } = useAuctionBoard();
  const vm = auctions.find(
    (a) => a.listingId === listing.id && a.lifecycle !== 'ended',
  );

  if (vm) {
    const urgency = countdownUrgency(vm);
    const label = countdownLabel(vm); // "Ends in 2h 14m" / "Starts in 40m"
    return (
      <Link
        href={`/auctions/${vm.id}`}
        suppressHydrationWarning
        aria-label={`${vm.lifecycle === 'live' ? 'Live auction' : 'Auction'} — ${label}`}
        className="pressable absolute bottom-3 left-3 flex items-center gap-1.5 rounded-md bg-overlay px-2.5 py-1.5 text-caption font-semibold text-scrim-text-primary after:absolute after:-inset-2 after:content-['']"
      >
        <Icon name="auction" size={14} />
        {/* Urgency rides the text tone, not a louder fill — the same
            quiet scrim grammar as AuctionCountdownChip. */}
        <span
          suppressHydrationWarning
          className={`tnum ${
            urgency === 'final'
              ? 'text-scrim-danger'
              : urgency === 'soon'
                ? 'text-scrim-warning'
                : ''
          }`}
        >
          {label}
        </span>
      </Link>
    );
  }

  // Contract deadline with no board auction (live payloads can carry
  // auctionEndsAt alone) — informational chip, no invented destination.
  const endsAtMs = listing.auctionEndsAt ? Date.parse(listing.auctionEndsAt) : NaN;
  const remaining = Number.isFinite(endsAtMs) ? endsAtMs - Date.now() : 0;
  if (remaining <= 0) return null;
  return (
    <MediaBadge className="absolute bottom-3 left-3">
      <Icon name="auction" size={14} />
      <span suppressHydrationWarning className="tnum">
        Ends in {formatDuration(remaining)}
      </span>
    </MediaBadge>
  );
}
