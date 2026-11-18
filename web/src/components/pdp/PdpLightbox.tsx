'use client';

/**
 * PdpLightbox — fullscreen media viewer, dependency-free. Backdrop click
 * and Escape close; ←/→ keys, arrow buttons and horizontal drag/swipe
 * page through entries; a synced thumbnail rail and index counter sit in
 * the bottom chrome — the iOS-Photos grammar the mobile
 * FullscreenMediaViewer uses.
 *
 * Magnification is real: click the photo (or press +/Z, wheel up, or the
 * zoom control) to zoom 2.5× anchored at the pointer, drag to pan, arrows
 * pan while zoomed, Escape/−/0 or click returns to fit. The zoom-in cursor
 * is honest now — it maps to actual magnification, not just enlargement.
 * Search-by-image sits on this surface (top-left, the mirror of Close):
 * the fullscreen frame is the largest, clearest rendering of the item the
 * buyer has, which is where "find things like this" earns its place — the
 * tile carries the same affordance for the browse surfaces. Video entries
 * page like photos but play through the native player — no zoom chrome,
 * the controls own the stage, and no visual search either.
 */

import { createPortal } from 'react-dom';
import { AppImage } from '@/components/ui/AppImage';
import { IconButton } from '@/components/ui/IconButton';
import { getMediaRecordForUri } from '@/lib/utils/media';
import type { ListingMediaRecord } from '@/lib/contracts/domain';
import { useLightboxWorkflow, ZOOM_SCALE } from './useLightboxWorkflow';
import { LightboxBottomBar } from './LightboxBottomBar';

interface PdpLightboxProps {
  images: string[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  title: string;
  /** Listing-level media ratio — the stage box matches it so photos
   *  are never cropped inside the viewer. */
  aspectRatio: number;
  focalPoint?: { x: number; y: number } | null;
  /** Per-image media records — the active frame's own dims/focal resolve
   *  through getMediaRecordForUri when the listing carried a media[] row. */
  media?: ListingMediaRecord[] | null;
}

export function PdpLightbox({
  images,
  index,
  onIndexChange,
  onClose,
  title,
  aspectRatio,
  focalPoint,
  media,
}: PdpLightboxProps) {
  const {
    dialogRef,
    railRef,
    stageRef,
    current,
    count,
    currentIsVideo,
    dragX,
    dragging,
    zoomed,
    zoomOrigin,
    pan,
    step,
    resetZoom,
    zoomInAt,
    onPointerDown,
    onPointerMove,
    endDrag,
    onWheel,
    onDoubleClick,
  } = useLightboxWorkflow({
    images,
    index,
    onIndexChange,
    onClose,
  });

  const activeMedia = getMediaRecordForUri(media, images[current]);

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={`${title} — ${currentIsVideo ? 'video' : 'photo'} ${current + 1} of ${count}${
        zoomed ? ', zoomed in' : ''
      }`}
      tabIndex={-1}
      className="fixed inset-0 z-modal flex flex-col bg-overlay lg:bg-scrim-ink"
      onClick={onClose}
    >
      {/* Search by image — the magnifier belongs on the biggest, clearest
          rendering of the item, which is this surface and not the 250px
          tile: the same Pinterest grammar as "search the items in this
          Pin", reached at the moment the buyer is actually looking. It
          queries the frame on screen, so paging to a different photo
          changes what the search means — and it hides on a video frame
          for the same reason the zoom control does: there is no still
          image to claim similarity to. */}
      {!currentIsVideo && images[current] ? (
        <IconButton
          name="search"
          aria-label="Find items visually similar to this photo"
          onMedia
          href={`/search/visual?image=${encodeURIComponent(images[current])}`}
          onClick={(e) => e.stopPropagation()}
          className="absolute left-2 top-2 z-elevated sm:left-4 sm:top-4"
        />
      ) : null}
      {!currentIsVideo ? (
        <IconButton
          name={zoomed ? 'remove' : 'plus'}
          aria-label={zoomed ? 'Zoom out' : 'Zoom in'}
          aria-pressed={zoomed}
          onMedia
          onClick={(e) => {
            e.stopPropagation();
            if (zoomed) resetZoom();
            else zoomInAt();
          }}
          className="absolute right-14 top-2 z-elevated sm:right-16 sm:top-4"
        />
      ) : null}
      <IconButton
        name="close"
        aria-label="Close photo viewer"
        onMedia
        onClick={onClose}
        className="absolute right-2 top-2 z-elevated sm:right-4 sm:top-4"
      />

      {/* Stage — box matches the media ratio so the photo is never
          cropped; width is capped by both viewport edges and the height
          budget left above the thumbnail chrome. overflow-hidden clips the
          magnified frame inside the box. Video entries render the native
          player instead — same box, controls own the stage, and the
          swipe/arrow paging stays live (the zoom handlers no-op for
          video inside the workflow hook). */}
      <div className="flex min-h-0 flex-1 items-center justify-center px-4 py-4 sm:px-16">
        <div
          ref={stageRef}
          className={`select-none overflow-hidden ${
            currentIsVideo
              ? ''
              : zoomed
                ? 'cursor-zoom-out'
                : 'cursor-zoom-in'
          } ${!currentIsVideo && zoomed ? 'touch-none' : 'touch-pan-y'}`}
          style={{
            width: `min(92vw, max(240px, calc((100dvh - 12rem) * ${aspectRatio})))`,
            transform: !zoomed && dragX ? `translateX(${dragX}px)` : undefined,
            transition: dragging
              ? 'none'
              : 'transform var(--motion-duration-short-3) var(--ease-standard)',
          }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onDoubleClick={onDoubleClick}
          onWheel={onWheel}
          onDragStart={(e) => e.preventDefault()}
          onClick={(e) => e.stopPropagation()}
        >
          {currentIsVideo ? (
            <video
              src={images[current]}
              controls
              autoPlay
              muted
              loop
              playsInline
              aria-label={`${title} — video ${current + 1} of ${count}`}
              className="h-full w-full rounded-xl lg:bg-scrim-ink"
              style={{ aspectRatio: String(aspectRatio) }}
            />
          ) : (
            <div
              style={{
                transform: zoomed
                  ? `translate(${pan.x}px, ${pan.y}px) scale(${ZOOM_SCALE})`
                  : undefined,
                transformOrigin: `${zoomOrigin.x}px ${zoomOrigin.y}px`,
                transition: dragging
                  ? 'none'
                  : 'transform var(--motion-duration-short-3) var(--ease-standard)',
              }}
            >
              <AppImage
                src={images[current]}
                alt={`${title} — photo ${current + 1} of ${count}`}
                aspectRatio={aspectRatio}
                naturalWidth={activeMedia?.width}
                naturalHeight={activeMedia?.height}
                fit="contain"
                focalPoint={activeMedia?.focalPoint ?? focalPoint}
                sizes="92vw"
                quality={90}
                className="w-full rounded-xl lg:bg-scrim-ink"
              />
            </div>
          )}
        </div>
      </div>

      {/* Paging controls hide while zoomed — the photo owns the stage. */}
      {count > 1 && !zoomed ? (
        <>
          <IconButton
            name="back"
            aria-label="Previous photo"
            onMedia
            onClick={(e) => {
              e.stopPropagation();
              step(-1);
            }}
            className="absolute left-2 top-1/2 -translate-y-1/2 max-sm:hidden"
          />
          <IconButton
            name="forward"
            aria-label="Next photo"
            onMedia
            onClick={(e) => {
              e.stopPropagation();
              step(1);
            }}
            className="absolute right-2 top-1/2 -translate-y-1/2 max-sm:hidden"
          />
        </>
      ) : null}

      {/* Bottom chrome — thumbnail rail + index counter */}
      <LightboxBottomBar
        railRef={railRef}
        images={images}
        current={current}
        count={count}
        zoomed={zoomed}
        onSelectIndex={onIndexChange}
      />
    </div>,
    document.body,
  );
}
