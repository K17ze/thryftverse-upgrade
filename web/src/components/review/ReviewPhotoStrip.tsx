'use client';

/**
 * ReviewPhotoStrip — buyer photo evidence on a review row (the Review
 * contract's `photoUrls`, moderated URLs). Reserved-geometry square
 * thumbs at a real tap target; a tap opens the shared inbox
 * MediaLightbox paged on that photo, so the whole set stays reachable
 * when the strip is windowed. Overflow past the thumb cap folds into a
 * "+N" scrim on the last thumb — the viewer still pages the full set.
 * Alt names the evidence honestly ("Buyer photo on the review"), never
 * the review text.
 */

import { useState } from 'react';
import { AppImage } from '@/components/ui/AppImage';
import { MediaLightbox } from '@/components/inbox/media/MediaLightbox';
import type { SharedMediaItem } from '@/components/inbox/media/sharedMediaModel';
import { isUsableUri, isVideoUri } from '@/lib/utils/media';

interface ReviewPhotoStripProps {
  photoUrls: string[];
  /** Name for the lightbox chrome ("Shared by …" line + media alt) —
   *  the reviewer name where the row carries one, 'Buyer' where the
   *  surface doesn't (order detail). */
  senderLabel?: string;
  /** Review timestamp — the lightbox chrome's provenance line. */
  reviewDate?: string;
  /** Thumb edge in px — 56 is the review-row grammar. */
  size?: number;
  /** Thumbs rendered before the "+N" overflow — the composer caps review
   *  photos at four, so four is the whole set in the common case. */
  max?: number;
  /** Wrapper classes — override the default `mt-2` where the parent
   *  supplies the rhythm (e.g. a gap-flow column). */
  wrapClassName?: string;
}

export function ReviewPhotoStrip({
  photoUrls,
  senderLabel = 'Buyer',
  reviewDate,
  size = 56,
  max = 4,
  wrapClassName = 'mt-2 flex flex-wrap gap-2',
}: ReviewPhotoStripProps) {
  const [index, setIndex] = useState<number | null>(null);

  const items: SharedMediaItem[] = photoUrls
    .filter(isUsableUri)
    .map((uri, i) => ({
      id: `${i}`,
      uri,
      isVideo: isVideoUri(uri),
      senderLabel,
      timestamp: reviewDate,
    }));

  if (items.length === 0) return null;

  const visible = items.slice(0, max);
  // The last visible thumb carries the count of photos it hides — itself
  // plus everything behind it (the Amazon/Vinted "+N" grammar).
  const behindLast = items.length - visible.length + 1;

  return (
    <>
      <div
        className={wrapClassName}
        role="group"
        aria-label={`${items.length} buyer photo${
          items.length === 1 ? '' : 's'
        } on this review`}
      >
        {visible.map((item, i) => {
          const isLastWindowed = items.length > max && i === visible.length - 1;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setIndex(i)}
              aria-label={`Open buyer photo ${i + 1} of ${items.length}`}
              className="pressable relative shrink-0 overflow-hidden rounded-md bg-surface-alt"
              style={{ width: size, height: size }}
            >
              <AppImage
                src={item.uri}
                alt={`Buyer photo ${i + 1} on the review`}
                fill
                sizes={`${size}px`}
                className="h-full w-full"
              />
              {isLastWindowed ? (
                <span
                  aria-hidden
                  className="absolute inset-0 flex items-center justify-center bg-overlay text-body-emphasis font-semibold text-scrim-text-primary"
                >
                  +{behindLast}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      {index != null ? (
        <MediaLightbox
          items={items}
          index={index}
          onIndexChange={setIndex}
          onClose={() => setIndex(null)}
        />
      ) : null}
    </>
  );
}
