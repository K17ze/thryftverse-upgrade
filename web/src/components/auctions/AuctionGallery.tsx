'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { MediaBadge } from '@/components/ui/MediaBadge';
import { useHydrated } from '@/lib/store/useStore';
import { useReducedMotion } from '@/lib/motion/useReducedMotion';
import {
  getMediaRecordForUri,
  isUsableUri,
  isVideoUri,
} from '@/lib/utils/media';
import type { ListingMediaRecord } from '@/lib/contracts/domain';

const PdpLightbox = dynamic(
  () => import('@/components/pdp/PdpLightbox').then((m) => m.PdpLightbox),
  { ssr: false },
);

interface AuctionGalleryProps {
  title: string;
  images: string[];
  /** Listing-level media ratio (w/h) — the authored portrait slot. */
  aspectRatio: number;
  /** Per-image media records — dims/focal/LQIP resolve per frame. */
  media?: ListingMediaRecord[] | null;
  focalPoint?: { x: number; y: number } | null;
}

export function AuctionGallery({
  title,
  images,
  aspectRatio,
  media,
  focalPoint,
}: AuctionGalleryProps) {
  const hydrated = useHydrated();
  const reducedMotion = useReducedMotion();
  const usable = images.filter(isUsableUri);
  const [active, setActive] = useState(0);
  const [lightbox, setLightbox] = useState(false);
  const scrollAtOpen = useRef(0);
  const restoreRaf = useRef<number | null>(null);
  const railRef = useRef<HTMLDivElement>(null);

  const current = Math.min(active, Math.max(0, usable.length - 1));
  const stageSrc = usable[current];
  const stageIsVideo = !!stageSrc && isVideoUri(stageSrc);
  const stageMedia = getMediaRecordForUri(media, stageSrc);

  const step = (dir: 1 | -1) => {
    if (usable.length < 2) return;
    setActive((a) => (Math.min(a, usable.length - 1) + dir + usable.length) % usable.length);
  };

  useEffect(() => {
    const rail = railRef.current;
    const thumb = rail?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!rail || !thumb) return;
    const left = thumb.offsetLeft;
    const right = left + thumb.offsetWidth;
    if (left < rail.scrollLeft || right > rail.scrollLeft + rail.clientWidth) {
      rail.scrollTo({
        left: Math.max(0, left - (rail.clientWidth - thumb.offsetWidth) / 2),
        behavior: reducedMotion ? 'auto' : 'smooth',
      });
    }
  }, [current, reducedMotion]);

  useEffect(
    () => () => {
      if (restoreRaf.current != null) cancelAnimationFrame(restoreRaf.current);
    },
    [],
  );

  const openLightbox = () => {
    if (usable.length === 0) return;
    if (restoreRaf.current != null) cancelAnimationFrame(restoreRaf.current);
    scrollAtOpen.current = window.scrollY;
    setLightbox(true);
  };
  const closeLightbox = () => {
    setLightbox(false);
    restoreRaf.current = requestAnimationFrame(() => {
      restoreRaf.current = null;
      window.scrollTo(0, scrollAtOpen.current);
    });
  };

  return (
    <div role="group" aria-label="Auction media" className="flex flex-col gap-2">
      <div
        data-auction-gallery-stage
        className="group/stage relative overflow-hidden rounded-xl bg-surface-alt lg:h-[min(720px,calc(100svh-180px))]"
        style={{ aspectRatio: String(aspectRatio) }}
      >
        {stageIsVideo ? (
          <>
            <video
              key={stageSrc}
              src={stageSrc ?? ''}
              controls
              muted
              playsInline
              preload="metadata"
              aria-label={title}
              className="h-full w-full object-contain"
            />
            <button
              type="button"
              onClick={openLightbox}
              aria-label="View video full size"
              aria-haspopup="dialog"
              disabled={!hydrated}
              className="pressable absolute right-3 top-3 flex items-center justify-center rounded-md bg-overlay p-2 text-scrim-text-primary"
            >
              <Icon name="scan" size={16} />
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={openLightbox}
            aria-label={
              usable.length > 0 ? 'View full size photo' : 'No item photos available'
            }
            aria-haspopup="dialog"
            disabled={!hydrated || usable.length === 0}
            className="group relative block h-full w-full cursor-zoom-in text-left disabled:cursor-default"
          >
            <AppImage
              src={stageSrc}
              alt={title}
              fit="contain"
              naturalWidth={stageMedia?.width}
              naturalHeight={stageMedia?.height}
              focalPoint={stageMedia?.focalPoint ?? focalPoint}
              blurDataURL={stageMedia?.lqip ?? null}
              priority
              sizes="(max-width: 1024px) 100vw, 60vw"
              className="h-full w-full"
            />
            <span
              aria-hidden
              className="absolute right-3 top-3 hidden items-center justify-center rounded-md bg-overlay p-2 text-scrim-text-primary opacity-0 transition-opacity duration-short-3 group-hover:opacity-100 group-focus-visible:opacity-100 lg:flex"
            >
              <Icon name="scan" size={16} />
            </span>
          </button>
        )}

        {usable.length > 1 ? (
          <MediaBadge className="tnum pointer-events-none absolute bottom-3 right-3">
            {current + 1} / {usable.length}
          </MediaBadge>
        ) : null}

        {usable.length > 1 ? (
          <>
            {[
              { dir: -1 as const, icon: 'back' as const, label: 'Previous photo', side: 'left-3' },
              { dir: 1 as const, icon: 'forward' as const, label: 'Next photo', side: 'right-3' },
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
      </div>

      {usable.length > 1 ? (
        <div
          ref={railRef}
          className="flex min-w-0 gap-2 overflow-x-auto"
          role="group"
          aria-label="Item photos"
        >
          {usable.map((src, index) => (
            <button
              key={src + index}
              type="button"
              aria-pressed={index === current}
              aria-label={isVideoUri(src) ? `Video ${index + 1}` : `Photo ${index + 1}`}
              disabled={!hydrated}
              onClick={() => setActive(index)}
              className={`pressable relative h-16 w-16 shrink-0 overflow-hidden rounded-md border ${
                index === current ? 'border-text-primary' : 'border-transparent'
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
                    className="h-full w-full object-cover"
                  />
                  <MediaBadge icon="play" className="absolute bottom-1 left-1" aria-hidden />
                </>
              ) : (
                <AppImage src={src} alt="" fill sizes="64px" className="h-full w-full" />
              )}
            </button>
          ))}
        </div>
      ) : null}

      {usable.length > 1 ? (
        <span aria-live="polite" className="sr-only">
          {stageIsVideo ? 'Video' : 'Photo'} {current + 1} of {usable.length}
        </span>
      ) : null}

      {lightbox ? (
        <PdpLightbox
          images={usable}
          index={current}
          onIndexChange={setActive}
          onClose={closeLightbox}
          title={title}
          aspectRatio={aspectRatio}
          focalPoint={focalPoint}
          media={media}
        />
      ) : null}
    </div>
  );
}
