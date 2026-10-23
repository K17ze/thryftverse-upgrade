'use client';

/**
 * PosterVideoFrame — the story viewer's video stage. Web port of the
 * native <Video> contract: muted autoplay, cover-fit, non-looping,
 * progress driven by real playback position (never a wall-clock fake),
 * advance signalled by the media 'ended' event. Playback pauses with
 * the viewer's managed layers (hold-pause, sheets, sticker panel).
 *
 * An optional `videoRef` hands the element to the parent — the highlight
 * viewer uses it for its seek scrubber.
 */

import { useEffect, useRef, type RefObject } from 'react';

interface PosterVideoFrameProps {
  src: string;
  /** JPEG poster still shown until the first frame decodes. */
  poster?: string | null;
  muted: boolean;
  /** Freeze playback while a managed layer or hold-pause is up. */
  paused: boolean;
  onProgress: (fraction: number) => void;
  onEnded: () => void;
  onError: () => void;
  /** Optional escape hatch — the highlight scrubber seeks through it. */
  videoRef?: RefObject<HTMLVideoElement | null>;
}

export function PosterVideoFrame({
  src,
  poster,
  muted,
  paused,
  onProgress,
  onEnded,
  onError,
  videoRef,
}: PosterVideoFrameProps) {
  const ownRef = useRef<HTMLVideoElement>(null);
  const ref = videoRef ?? ownRef;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (paused) {
      el.pause();
    } else {
      void el.play().catch(() => {});
    }
  }, [paused, src, ref]);

  return (
    <video
      ref={ref}
      src={src}
      poster={poster ?? undefined}
      muted={muted}
      autoPlay
      playsInline
      preload="auto"
      className="absolute inset-0 h-full w-full object-cover"
      onTimeUpdate={(e) => {
        const el = e.currentTarget;
        if (Number.isFinite(el.duration) && el.duration > 0) {
          onProgress(Math.min(1, Math.max(0, el.currentTime / el.duration)));
        }
      }}
      onEnded={onEnded}
      onError={onError}
    />
  );
}
