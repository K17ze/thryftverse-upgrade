'use client';

/**
 * Highlight viewer — web port of PosterHighlightViewerScreen. Same stage
 * grammar as the poster viewer minus the author row: centered title under
 * the top scrim, progress segments, tap zones, press-and-hold pause,
 * bottom caption + frame counter. Auto-advance stops on the last frame —
 * closing is always manual.
 */

import { use, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { notFound, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  POSTER_HIGHLIGHTS,
  type PosterHighlight,
} from '@/lib/data/fixtures-posters';
import { PROFILE_HIGHLIGHTS } from '@/components/profile/fixtures';
import { DATA_MODE } from '@/lib/api/client';
import * as socialService from '@/lib/api/services/social';

import { usePosterArchive } from '@/lib/store/posterArchive';
import { useHydrated } from '@/lib/store/useStore';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Skeleton } from '@/components/ui/Skeleton';
import { StateGate } from '@/components/flagship/StateGate';
import { PosterVideoFrame } from '@/components/poster/viewer/PosterVideoFrame';
import { isVideoUri } from '@/lib/utils/media';

const FRAME_MS = 5000;
const HOLD_MS = 180;
const tick = (ms = 240) => new Promise((r) => setTimeout(r, ms));

export default function PosterHighlightPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();
  const hydrated = useHydrated();

  const createdHighlights = usePosterArchive((s) => s.highlights);

  const { data: highlight, isLoading, isError, refetch } = useQuery<PosterHighlight | null>({
    queryKey: ['poster-highlight', id, hydrated, DATA_MODE],
    queryFn: async () => {
      if (DATA_MODE === 'live') {
        // Public single-highlight read — resolves for any owner, guests
        // included (a shared /poster/highlight/:id link needs no session).
        const hit = await socialService.fetchPosterHighlightById(id);
        if (!hit) return null;
        return { id: hit.id, title: hit.title, coverUri: hit.coverUri, frames: hit.frames };
      }
      await tick();
      // Sources: the member's session-created highlights, the archive seed
      // (POSTER_HIGHLIGHTS, also surfaced as PROFILE_HIGHLIGHTS.me), and the
      // per-member profile-rail sets — every rail tile must open here.
      const byId = new Map<string, PosterHighlight>();
      for (const h of POSTER_HIGHLIGHTS) byId.set(h.id, h);
      for (const set of Object.values(PROFILE_HIGHLIGHTS)) {
        for (const h of set) byId.set(h.id, h);
      }
      if (hydrated) {
        for (const h of createdHighlights) byId.set(h.id, h);
      }
      return byId.get(id) ?? null;
    },
  });

  const [frame, setFrame] = useState(0);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(true);
  const [videoProgress, setVideoProgress] = useState(0);
  const [mediaError, setMediaError] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const holdTimer = useRef<number | null>(null);
  const heldRef = useRef(false);
  const suppressClick = useRef(false);

  const frames = useMemo(() => highlight?.frames ?? [], [highlight]);
  const frameCount = frames.length;
  const isLast = frame >= frameCount - 1;
  const activeFrame = frames[Math.min(frame, Math.max(0, frameCount - 1))];
  const videoSrc = activeFrame?.playbackUrl ?? activeFrame?.mediaUrl ?? '';
  const isVideo =
    !!activeFrame &&
    (activeFrame.mediaType === 'video' || (!!videoSrc && isVideoUri(videoSrc)));

  // A new frame restarts both meters.
  useEffect(() => {
    setVideoProgress(0);
    setMediaError(false);
  }, [frame]);

  const next = useCallback(() => {
    setProgress(0);
    setFrame((f) => Math.min(f + 1, frameCount - 1));
  }, [frameCount]);

  const prev = useCallback(() => {
    setProgress(0);
    setFrame((f) => Math.max(f - 1, 0));
  }, []);

  // Auto-advance — image frames run the wall clock; video frames advance
  // on media end via PosterVideoFrame, never a fake duration.
  useEffect(() => {
    if (isVideo || frameCount <= 1 || isLast || paused) return;
    const started = Date.now() - progress * FRAME_MS;
    const interval = setInterval(() => {
      const p = (Date.now() - started) / FRAME_MS;
      if (p >= 1) {
        clearInterval(interval);
        next();
      } else {
        setProgress(p);
      }
    }, 50);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame, frameCount, isLast, isVideo, paused, next]);

  // Keyboard parity — arrows step frames, Escape closes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') next();
      if (e.key === 'ArrowLeft') prev();
      if (e.key === 'Escape') router.back();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [next, prev, router]);

  // Clear the press-and-hold timer on unmount — a hold interrupted by
  // navigation (Escape/back mid-press) must never fire setPaused after
  // the viewer is gone.
  useEffect(
    () => () => {
      if (holdTimer.current) {
        clearTimeout(holdTimer.current);
        holdTimer.current = null;
      }
    },
    [],
  );

  // Press-and-hold pauses — mirrors the mobile long-press. The tap still
  // resolves through click so keyboard activation works; a released hold
  // suppresses that click instead of advancing.
  const onZoneDown = () => {
    heldRef.current = false;
    suppressClick.current = false;
    holdTimer.current = window.setTimeout(() => {
      heldRef.current = true;
      setPaused(true);
    }, HOLD_MS);
  };
  const onZoneRelease = () => {
    if (holdTimer.current) {
      clearTimeout(holdTimer.current);
      holdTimer.current = null;
    }
    if (heldRef.current) {
      heldRef.current = false;
      suppressClick.current = true;
      setPaused(false);
    }
  };
  const onZoneClick = (advance: () => void) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    advance();
  };

  // Error is not absence — a failed fetch gets a retry, not a gravestone.
  // The gate renders the state; children stay null because the viewer JSX
  // below dereferences the resolved highlight eagerly.
  if (isLoading || isError) {
    return (
      <StateGate
        domain="search"
        isLoading={isLoading}
        isError={isError}
        skeleton={
          <div role="status"
            className="flex h-[calc(100dvh-4rem-76px)] items-center justify-center md:h-[calc(100dvh-4.5rem)]"
            aria-busy
            aria-label="Loading highlight"
          >
            <Skeleton className="h-full w-full max-w-compact lg:max-w-160" />
          </div>
        }
        onRetry={() => void refetch()}
        copy={{
          error: "Couldn't load this highlight",
          errorRecovery: 'Check your connection and try again.',
        }}
      >
        {null}
      </StateGate>
    );
  }

  // A definitive miss is a 404 — the segment not-found boundary owns it.
  if (!highlight || frames.length === 0) {
    notFound();
  }

  const active = activeFrame ?? frames[0];
  const isSingle = frameCount <= 1;

  return (
    <div className="relative flex h-[calc(100dvh-4rem-76px)] justify-center overflow-hidden bg-scrim-ink md:h-[calc(100dvh-4.5rem)]">
      {/* Desktop frame arrows — same grammar as the poster viewer:
          visible pointer affordance at the stage edges, ends suppressed. */}
      {!isSingle && frame > 0 ? (
        <IconButton
          name="back"
          onMediaFilled
          onClick={prev}
          aria-label="Previous frame"
          size={20}
          className="absolute left-5 top-1/2 z-elevated -translate-y-1/2 max-lg:hidden"
        />
      ) : null}
      {!isSingle && !isLast ? (
        <IconButton
          name="forward"
          onMediaFilled
          onClick={next}
          aria-label="Next frame"
          size={20}
          className="absolute right-5 top-1/2 z-elevated -translate-y-1/2 max-lg:hidden"
        />
      ) : null}
      <div className="relative h-full w-full max-w-compact lg:max-w-160">
        {/* Stage — video frames play real <video> (muted autoplay,
            scrubber + end-driven advance); stills render as before. */}
        {isVideo ? (
          <PosterVideoFrame
            key={active.frameId}
            src={videoSrc}
            poster={active.mediaUrl !== videoSrc ? active.mediaUrl : null}
            muted={muted}
            paused={paused}
            onProgress={setVideoProgress}
            onEnded={next}
            onError={() => setMediaError(true)}
            videoRef={videoRef}
          />
        ) : (
          <AppImage
            key={active.frameId}
            src={active.mediaUrl}
            alt={active.caption ?? highlight.title}
            fill
            priority
            className="h-full w-full"
            imgClassName="object-cover"
            sizes="(max-width: 560px) 100vw, 560px"
          />
        )}

        {mediaError ? (
          <div className="absolute inset-0 z-elevated flex flex-col items-center justify-center gap-3 bg-scrim-ink">
            <p className="text-body text-scrim-text-secondary">
              Couldn&apos;t play this frame
            </p>
            <button
              type="button"
              onClick={() => setMediaError(false)}
              className="pressable rounded-md bg-overlay px-4 py-2.5 text-body font-semibold text-scrim-text-primary"
            >
              Retry
            </button>
          </div>
        ) : null}

        {/* Tap zones — prev/third, next/two-thirds; hold pauses */}
        {!isSingle ? (
          <>
            <button
              type="button"
              aria-label="Previous frame"
              onPointerDown={onZoneDown}
              onPointerUp={onZoneRelease}
              onPointerLeave={onZoneRelease}
              onClick={() => onZoneClick(prev)}
              className="absolute inset-y-0 left-0 w-1/3 cursor-w-resize"
            />
            <button
              type="button"
              aria-label="Next frame"
              onPointerDown={onZoneDown}
              onPointerUp={onZoneRelease}
              onPointerLeave={onZoneRelease}
              onClick={() => onZoneClick(next)}
              className="absolute inset-y-0 right-0 w-2/3 cursor-e-resize"
            />
          </>
        ) : null}

        {paused ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-overlay px-3 py-1.5 text-meta text-scrim-text-secondary">
              <Icon name="pause" size={14} />
              Paused
            </span>
          </div>
        ) : null}

        {/* Top chrome — title row, then segments */}
        <div className="pointer-events-none absolute inset-x-0 top-0 bg-gradient-to-b from-media-overlay-scrim to-transparent px-3 pb-10 pt-3">
          <div className="pointer-events-auto flex items-center">
            <IconButton
              name="close"
              aria-label="Close highlight"
              onMedia
              onClick={() => router.back()}
            />
            {/* pr-11 balances the lone close button; with the mute control
                on video frames both sides carry a 44px target already. */}
            <h1
              className={`clamp-1 flex-1 text-center text-body font-semibold text-scrim-text-primary ${isVideo ? '' : 'pr-11'}`}
            >
              {highlight.title}
            </h1>
            {isVideo ? (
              <IconButton
                name={muted ? 'volumeMute' : 'volumeHigh'}
                aria-label={muted ? 'Unmute' : 'Mute'}
                aria-pressed={!muted}
                onMedia
                onClick={() => setMuted((m) => !m)}
              />
            ) : null}
          </div>

          {!isSingle ? (
            <div
              className="mt-2 flex gap-1.5"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={frameCount}
              aria-valuenow={frame + 1}
              aria-label={`Frame ${frame + 1} of ${frameCount}`}
            >
              {frames.map((f, i) => (
                <span
                  key={f.frameId}
                  className="h-0.75 flex-1 overflow-hidden rounded-full bg-scrim-text-primary/30"
                >
                  <span
                    className="block h-full rounded-full bg-scrim-text-primary"
                    style={{
                      width:
                        i < frame
                          ? '100%'
                          : i === frame
                            ? isVideo
                              ? `${Math.min(videoProgress * 100, 100)}%`
                              : isLast
                                ? '100%'
                                : `${Math.min(progress * 100, 100)}%`
                            : '0%',
                    }}
                  />
                </span>
              ))}
            </div>
          ) : null}
        </div>

        {/* Caption + frame counter — bottom scrim */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-media-overlay-scrim to-transparent px-4 pb-5 pt-14">
          {/* Video scrubber — a real range over the media timeline;
              hidden when the clip can't report a positive duration. */}
          {isVideo && !mediaError ? (
            <input
              type="range"
              min={0}
              max={1}
              step={0.001}
              value={videoProgress}
              aria-label="Seek"
              className="pointer-events-auto mb-2 h-1.5 w-full cursor-pointer appearance-none rounded-full bg-scrim-text-primary/30 accent-scrim-text-primary"
              onChange={(e) => {
                const el = videoRef.current;
                const frac = Number(e.target.value);
                if (el && Number.isFinite(el.duration) && el.duration > 0) {
                  el.currentTime = frac * el.duration;
                }
                setVideoProgress(frac);
              }}
            />
          ) : null}
          {active.caption ? (
            <p className="clamp-2 text-body font-medium text-scrim-text-primary">
              {active.caption}
            </p>
          ) : null}
          {!isSingle ? (
            <p className="tnum mt-1.5 text-meta text-scrim-text-secondary">
              {frame + 1} / {frameCount}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
