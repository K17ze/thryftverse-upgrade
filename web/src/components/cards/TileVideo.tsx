'use client';

import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from '@/lib/motion';
import { MediaBadge } from '@/components/ui/MediaBadge';

interface TileVideoProps {
  src: string;
  label: string;
  aspectRatio: number;
}

/**
 * TileVideo — feed video grammar, mirrors the mobile feed's viewability
 * autoplay: muted, inline, looping, and only while at least half the
 * tile is on screen. Two honest gates keep it opt-out friendly —
 * prefers-reduced-motion and the network Save-Data hint both leave the
 * clip paused (the first frame still renders; the play badge stays so
 * the tile still reads as video). A paused clip on scroll-away resumes
 * on return; it never plays with sound.
 */
export function TileVideo({ src, label, aspectRatio }: TileVideoProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  /** OS reduced-motion + the app's own reduce-motion a11y pref — the
   *  useReducedMotion snapshot covers both; a bare matchMedia misses
   *  the in-app toggle. */
  const reduced = useReducedMotion();
  /** Save-Data hint — client-only capability, detected post-mount so
   *  SSR never claims autoplay. */
  const [saveData, setSaveData] = useState(false);
  const [playing, setPlaying] = useState(false);

  const autoplayAllowed = !reduced && !saveData;

  useEffect(() => {
    const connection = (
      navigator as Navigator & { connection?: { saveData?: boolean } }
    ).connection;
    setSaveData(connection?.saveData === true);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (!autoplayAllowed) {
      // Policy flipped mid-scroll — honour it immediately.
      video.pause();
      return;
    }
    if (!('IntersectionObserver' in window)) {
      // No observer (very old engine) — treat as always visible.
      void video.play().catch(() => undefined);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
            void video.play().catch(() => undefined);
          } else if (!video.paused) {
            video.pause();
          }
        }
      },
      { threshold: [0, 0.5, 1] },
    );
    observer.observe(video);
    return () => observer.disconnect();
  }, [autoplayAllowed]);

  return (
    <div className="w-full" style={{ aspectRatio: String(aspectRatio) }}>
      <video
        ref={videoRef}
        src={src}
        muted
        playsInline
        loop
        preload="metadata"
        aria-label={label}
        className="media-zoom h-full w-full object-cover"
        onPlaying={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
      />
      {/* Pause toggle — WCAG 2.2.2: an auto-playing loop needs a user
          stop. The badge becomes the control: paused shows play,
          playing surfaces pause on hover/focus. */}
      <button
        type="button"
        aria-label={playing ? 'Pause video' : 'Play video'}
        aria-pressed={playing}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const video = videoRef.current;
          if (!video) return;
          if (video.paused) void video.play().catch(() => undefined);
          else video.pause();
        }}
        className={`absolute left-2 top-2 z-elevated transition-opacity after:absolute after:-inset-2.5 after:content-[''] ${
          playing
            ? 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
            : ''
        }`}
      >
        <MediaBadge icon={playing ? 'pause' : 'play'} />
      </button>
    </div>
  );
}
