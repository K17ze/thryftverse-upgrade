'use client';

/**
 * AppImage — CachedImage equivalent for the web.
 * next/image with reserved geometry (aspect-ratio box), focal-point object
 * positioning, blur/LQIP placeholder, fade-in, and premium empty fallback.
 */

import Image from 'next/image';
import { useEffect, useState } from 'react';
import {
  focalPointToObjectPosition,
  isLocalMediaUri,
  isUsableUri,
} from '@/lib/utils/media';
import { Icon, type AppIconName } from './Icon';

interface AppImageProps {
  src: string | null | undefined;
  alt: string;
  /** width/height ratio (w/h). Reserves the frame before media loads. */
  aspectRatio?: number;
  focalPoint?: { x: number; y: number } | null;
  blurDataURL?: string | null;
  sizes?: string;
  className?: string;
  imgClassName?: string;
  /** Cover for discovery crops; contain for inspecting the complete source. */
  fit?: 'cover' | 'contain';
  priority?: boolean;
  fill?: boolean;
  width?: number;
  height?: number;
  /** Natural pixel dims of the source asset (the data layer's
   *  `media[].width`/`height`, `coverWidth`/`coverHeight`). Two jobs:
   *  reserve the frame when no `aspectRatio` was declared — a declared
   *  ratio always wins since it is the authored crop slot, not a bug —
   *  and emit width/height attrs on non-fill and local-<img> renders.
   *  Never distorts: the attrs describe the file; the reserved box and
   *  object-fit still own the slot. */
  naturalWidth?: number | null;
  naturalHeight?: number | null;
  fallbackIcon?: AppIconName;
  quality?: number;
  /** Optional failure signal for surfaces that own a recovery grammar
   *  (the poster viewer freezes playback and offers a per-frame retry
   *  over the quiet placeholder this component renders by default). */
  onError?: () => void;
}

export function AppImage({
  src,
  alt,
  aspectRatio,
  focalPoint,
  blurDataURL,
  sizes = '(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw',
  className = '',
  imgClassName = '',
  fit = 'cover',
  priority,
  fill,
  width,
  height,
  naturalWidth,
  naturalHeight,
  fallbackIcon = 'image',
  quality = 80,
  onError,
}: AppImageProps) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(Boolean(priority));

  // A new src invalidates the previous load/fail state — without this a
  // failed URI sticks the fallback even after a valid src arrives.
  useEffect(() => {
    setFailed(false);
    setLoaded(Boolean(priority));
  }, [src, priority]);

  const usable = isUsableUri(src) && !failed;
  const local = usable && isLocalMediaUri(src);

  const intrinsicW =
    typeof naturalWidth === 'number' && naturalWidth > 0 ? naturalWidth : null;
  const intrinsicH =
    typeof naturalHeight === 'number' && naturalHeight > 0 ? naturalHeight : null;
  // A declared aspectRatio is the authored slot and always wins; natural
  // dims reserve the box only when nothing was declared (resolveCoverAspectRatio).
  const boxRatio =
    aspectRatio ?? (intrinsicW != null && intrinsicH != null ? intrinsicW / intrinsicH : undefined);
  const useFill = fill ?? !width;

  const objectPosition = fit === 'contain' ? '50% 50%' : focalPointToObjectPosition(focalPoint);
  // The surface-alt mat holds a placeholder: it is the surface the loading
  // shimmer and the failed-media fallback sit on. A contain-fit image does not
  // cover the box once it has loaded, so keeping the mat prints an unintended
  // frame around the subject — a border no design drew, and one that reads
  // differently in each theme because the mat is a theme token. The mat stays
  // until the image is actually there.
  // The media hairline (.appimg::after) is the same claim as the mat — "this
  // box is a media surface" — so it follows the same condition. Once a
  // contain-fit subject is smaller than its box, the hairline would outline
  // the empty canvas beside it instead of the image.
  const matVisible = fit !== 'contain' || !loaded;

  return (
    <div
      className={`appimg relative overflow-hidden ${
        matVisible ? 'bg-surface-alt' : 'bg-transparent appimg-unframed'
      } ${className}`}
      style={boxRatio ? { aspectRatio: String(boxRatio) } : undefined}
    >
      {/* Shimmer under the fading img while a real source loads — the
          flat bg-surface-alt alone read as a dead box. Skipped when a
          blurDataURL LQIP already covers the loading silhouette. */}
      {usable && !loaded && !blurDataURL ? (
        <div className="skeleton absolute inset-0" aria-hidden />
      ) : null}
      {usable ? (
        local ? (
          // Local file picks (blob:/data:) bypass next/image — the optimizer
          // can only fetch http(s) sources and would 500 on these.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src}
            alt={alt}
            decoding="async"
            // Intrinsic dims as attrs — the w-full/h-full classes still own
            // the rendered size; the attrs hand the UA the real ratio
            // (aspect-ratio: auto) before CSS settles.
            width={intrinsicW ?? undefined}
            height={intrinsicH ?? undefined}
            // Hydration edge: a blob/data image can finish before React
            // attaches onLoad — check completeness on mount too.
            ref={(el) => {
              if (el?.complete && el.naturalWidth > 0) setLoaded(true);
            }}
            onLoad={() => setLoaded(true)}
            onError={() => {
              setFailed(true);
              onError?.();
            }}
            className={`img-fade h-full w-full object-cover ${
              loaded ? 'opacity-100' : 'opacity-0'
            } ${imgClassName}`}
            style={{
              objectPosition,
              objectFit: fit,
            }}
          />
        ) : (
          <Image
            src={src}
            alt={alt}
            fill={useFill}
            // Sized renders keep the caller's explicit dims; the intrinsic
            // pair backstops only when no explicit width was given, so a
            // mismatched pair can never reach the attrs.
            width={!useFill ? (width ?? intrinsicW ?? undefined) : undefined}
            height={
              !useFill
                ? (height ?? (width == null ? (intrinsicH ?? undefined) : undefined))
                : undefined
            }
            sizes={sizes}
            quality={quality}
            priority={priority}
            placeholder={blurDataURL ? 'blur' : 'empty'}
            blurDataURL={blurDataURL ?? undefined}
            onLoad={() => setLoaded(true)}
            onError={() => {
              setFailed(true);
              onError?.();
            }}
            className={`img-fade object-cover ${
              loaded ? 'opacity-100' : 'opacity-0'
            } ${imgClassName}`}
            style={{
              objectPosition,
              objectFit: fit,
            }}
          />
        )
      ) : (
        // Premium placeholder — quiet geometric frame + icon, never a
        // grey box with text. Same role as mobile's ImageEmptyGraphic.
        <div
          className="flex h-full w-full items-center justify-center bg-surface-alt"
          role={alt.trim() ? 'img' : undefined}
          aria-label={alt.trim() || undefined}
          aria-hidden={alt.trim() ? undefined : true}
        >
          <Icon name={fallbackIcon} size={24} className="text-text-muted" />
        </div>
      )}
    </div>
  );
}
