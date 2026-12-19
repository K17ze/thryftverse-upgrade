'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  appendFixtureMessage,
  POSTERS,
  STORY_RAIL,
  USERS,
  userById,
} from '@/lib/data/fixtures';
import { DATA_MODE } from '@/lib/api/client';
import * as socialService from '@/lib/api/services/social';
import * as chatService from '@/lib/api/services/chat';
import { useCreateConversation } from '@/lib/hooks/queries';
import { useSignupWall } from '@/components/auth/SignupWall';
import { POSTER_SLIDES } from '@/lib/data/fixtures-media';
import {
  archiveStoryById,
  POSTER_ARCHIVE,
  posterStickersFor,
  posterTagsFor,
  type PosterArchiveStory,
  type PosterSticker,
} from '@/lib/data/fixtures-posters';
import { usePosterArchive } from '@/lib/store/posterArchive';
import { useHydrated } from '@/lib/store/useStore';
import { useSession } from '@/lib/session/SessionProvider';
import { useToast } from '@/components/ui/Toast';
import { useShare } from '@/components/profile/useShare';
import { isVideoUri } from '@/lib/utils/media';
import {
  pageWithRenderedMedia,
  safeValidateDocument,
  type CreatorDocument,
  type CreatorPage,
} from '@/lib/creator';
import type { ConfirmSheetState } from '@/components/orders/ConfirmSheet';
import type { StickerVoteResult } from './PosterStickerPanel';

export const FRAME_MS = 6000;
export const HOLD_MS = 180;
/** Single taps wait this long for a second tap — the double-tap heart
 *  gesture needs the window; matches Motion.gestures.doubleTapMs (280). */
const DOUBLE_TAP_MS = 280;
/** sessionStorage hand-off for cross-story frame position — the
 *  prev-story step lands on that story's LAST frame (native goPrevFrame). */
const ENTER_FRAME_KEY = 'thryftverse.web.poster.enterFrame';
/** Simulated fixture latency — the query's AbortSignal drops the pending
 *  timer on cancel/unmount so a torn-down fetch holds no dangling handle. */
const tick = (signal?: AbortSignal, ms = 240) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const id = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(id);
        resolve();
      },
      { once: true },
    );
  });

/** One resolved frame on the stage — wire story frames and fixture frames
 *  normalized into the shape the viewer chrome consumes. */
export interface PosterFrameView {
  id: string;
  /** Display/still URL — posterUrl||mediaUrl for video, mediaUrl else. */
  mediaUrl: string;
  /** Playable source for <video> — raw media url (may be adaptive). */
  playbackUrl?: string;
  mediaType?: string;
  downloadUrl?: string | null;
  durationMs?: number;
  backgroundColor?: string | null;
  caption?: string;
  stickers?: PosterSticker[];
  viewerReaction?: string | null;
}

export interface PosterView {
  id: string;
  authorId: string;
  frames: PosterFrameView[];
  slides: string[];
  frameCaptions: (string | undefined)[];
  caption?: string | null;
  createdAt?: string;
  /** The story's authored CreatorDocument JSON — validated by the
   *  workflow through safeValidateDocument before the viewer renders it. */
  compositionDocument?: unknown;
  story?: PosterArchiveStory;
  creator?: { id: string; username: string | null; avatar: string | null } | null;
  allowReplies?: boolean;
  allowReactions?: boolean;
}

function frameViewFromArchive(f: PosterArchiveStory['frames'][number]): PosterFrameView {
  return {
    id: f.id,
    mediaUrl: f.mediaUrl,
    playbackUrl: f.playbackUrl ?? f.mediaUrl,
    mediaType: f.mediaType,
    downloadUrl: f.downloadUrl ?? null,
    durationMs: f.durationMs,
    backgroundColor: f.backgroundColor ?? null,
    caption: f.caption,
    stickers: f.stickers,
    viewerReaction: f.viewerReaction ?? null,
  };
}

export function usePoster(id: string) {
  return useQuery<PosterView | null>({
    queryKey: ['poster', id, DATA_MODE],
    queryFn: async ({ signal }) => {
      if (DATA_MODE === 'live') {
        const story = await socialService.fetchPosterStory(id, signal);
        if (!story) return null;
        const frames: PosterFrameView[] = story.frames.map((f) => ({
          id: f.id,
          mediaUrl: f.posterUrl || f.mediaUrl,
          playbackUrl: f.mediaUrl,
          mediaType: f.mediaType,
          downloadUrl: f.downloadUrl ?? null,
          durationMs: f.durationMs,
          backgroundColor: f.backgroundColor ?? null,
          caption: f.caption ?? undefined,
          stickers: f.stickers,
          viewerReaction: f.viewerReaction ?? null,
        }));
        return {
          id: story.id,
          authorId: story.creatorId,
          frames,
          slides: frames.map((f) => f.mediaUrl),
          frameCaptions: frames.map((f) => f.caption),
          caption: frames[0]?.caption ?? null,
          createdAt: story.createdAt,
          creator: story.creator,
          allowReplies: story.allowReplies,
          allowReactions: story.allowReactions,
          compositionDocument: story.compositionDocument,
          story: socialService.mapPosterStoryToArchive(story),
        };
      }
      await tick(signal);
      const poster = POSTERS.find((p) => p.id === id);
      if (poster) {
        const slideUrls = POSTER_SLIDES[id] ?? [poster.coverUri];
        const keyed = posterStickersFor(id);
        const frames: PosterFrameView[] = slideUrls.map((url, i) => ({
          id: `${id}-f${i}`,
          mediaUrl: url,
          playbackUrl: url,
          mediaType: isVideoUri(url) ? 'video' : 'image',
          stickers: keyed.filter((s) => (s.frameIndex ?? 0) === i),
        }));
        return {
          id: poster.id,
          authorId: poster.authorId,
          frames,
          slides: slideUrls,
          frameCaptions: slideUrls.map(() => undefined),
          caption: poster.caption,
          createdAt: poster.createdAt,
        };
      }
      const story = archiveStoryById(id);
      if (story) {
        const frames = story.frames.map(frameViewFromArchive);
        return {
          id: story.id,
          authorId: story.creatorId,
          frames,
          slides: frames.map((f) => f.mediaUrl),
          frameCaptions: frames.map((f) => f.caption),
          createdAt: story.createdAt,
          compositionDocument: story.compositionDocument,
          story,
        };
      }
      const rail = STORY_RAIL.find((s) => s.id === id);
      if (rail) {
        const railAuthor = USERS.find((u) => u.username === rail.username);
        return {
          id: rail.id,
          authorId: railAuthor?.id ?? 'me',
          frames: [
            {
              id: `${id}-f0`,
              mediaUrl: rail.coverUri,
              playbackUrl: rail.coverUri,
              mediaType: isVideoUri(rail.coverUri) ? 'video' : 'image',
              stickers: posterStickersFor(id).filter((s) => (s.frameIndex ?? 0) === 0),
            },
          ],
          slides: [rail.coverUri],
          frameCaptions: [undefined],
        };
      }
      return null;
    },
  });
}

/** The active story rail — the traversal set for next/prev-story moves.
 *  Live mirrors fetchPosterStories({active:true,limit:50}); fixture
 *  composes the same rail the feed renders (own active stories first,
 *  then the rail tiles, then feed posters). */
export function usePosterRail() {
  const archivedStoryIds = usePosterArchive((s) => s.archivedStoryIds);
  const removedStoryIds = usePosterArchive((s) => s.removedStoryIds);
  return useQuery<string[]>({
    queryKey: ['poster-rail', DATA_MODE, archivedStoryIds, removedStoryIds],
    queryFn: async ({ signal }) => {
      if (DATA_MODE === 'live') {
        const stories = await socialService.fetchPosterStories(
          { active: true, limit: 50 },
          signal,
        );
        return stories.map((s) => s.id);
      }
      await tick(signal);
      // The member's own active stories head the rail (server parity),
      // then the rail tiles, then feed posters.
      const ownActive = POSTER_ARCHIVE.filter((s) => s.status === 'active').map(
        (s) => s.id,
      );
      return [
        ...ownActive,
        ...STORY_RAIL.map((s) => s.id),
        ...POSTERS.map((p) => p.id),
      ].filter(
        (rid) =>
          !removedStoryIds.includes(rid) && !archivedStoryIds.includes(rid),
      );
    },
  });
}

export function usePosterWorkflow(id: string) {
  const router = useRouter();
  const { show } = useToast();
  const share = useShare();
  const { user: me } = useSession();
  const hydrated = useHydrated();
  const { data, isLoading, isError, refetch } = usePoster(id);
  const { data: rail } = usePosterRail();
  const queryClient = useQueryClient();
  const { requireAuth, wall } = useSignupWall();
  const createConversation = useCreateConversation();

  const [frame, setFrame] = useState(0);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmSheetState | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [muted, setMuted] = useState(true);
  const [videoProgress, setVideoProgress] = useState(0);
  const [mediaError, setMediaError] = useState(false);
  const [mediaRetryKey, setMediaRetryKey] = useState(0);
  const [heart, setHeart] = useState<{ key: number; x: number; y: number } | null>(null);
  const [activeSticker, setActiveSticker] = useState<PosterSticker | null>(null);
  const [stickerResults, setStickerResults] = useState<Record<string, StickerVoteResult>>({});
  const [stickerSubmitting, setStickerSubmitting] = useState(false);
  const [questionAnswer, setQuestionAnswer] = useState('');
  const [questionSentIds, setQuestionSentIds] = useState<Set<string>>(new Set());
  const [reactionByFrame, setReactionByFrame] = useState<Record<string, string | null>>({});
  const holdTimer = useRef<number | null>(null);
  const tapTimer = useRef<number | null>(null);
  const heldRef = useRef(false);
  const suppressClick = useRef(false);
  const heartKey = useRef(0);
  /** Elapsed ms on the current frame — the ticker's resume point after a
   *  hold-pause, kept in a ref so the interval isn't re-armed per tick. */
  const progressMs = useRef(0);
  /** 'last' when a prev-story hop asked to land on that story's final
   *  frame — read once per story id, cleared after it lands. */
  const entryFrame = useRef<'last' | null>(null);

  const removedStoryIds = usePosterArchive((s) => s.removedStoryIds);
  const archivedStoryIds = usePosterArchive((s) => s.archivedStoryIds);
  const archiveStory = usePosterArchive((s) => s.archiveStory);
  const removeStory = usePosterArchive((s) => s.removeStory);
  const savedStoryIds = usePosterArchive((s) => s.savedStoryIds);
  const toggleSavedStory = usePosterArchive((s) => s.toggleSavedStory);

  const frames = data?.frames ?? [];
  const frameCount = frames.length;
  const slides = data?.slides ?? frames.map((f) => f.mediaUrl);
  const activeFrame = frames[Math.min(frame, Math.max(0, frameCount - 1))];

  const playbackSrc = activeFrame?.playbackUrl ?? activeFrame?.mediaUrl ?? '';
  const isVideo =
    !!activeFrame &&
    (activeFrame.mediaType === 'video' || (!!playbackSrc && isVideoUri(playbackSrc)));

  // ── WYSIWYG composition — native PosterViewerScreen parity ────────
  // The publish pipeline stores a CreatorDocument on the story; when it
  // validates as a poster document, the active frame renders its page
  // (index-aligned: page[frameIndex] ↔ frame) instead of raw media.
  const compositionDoc = useMemo<CreatorDocument | null>(() => {
    if (!data?.compositionDocument) return null;
    const result = safeValidateDocument(data.compositionDocument);
    if (result.success && result.data && result.data.type === 'poster') {
      return result.data;
    }
    return null;
  }, [data?.compositionDocument]);

  // When the frame's published media_url is a rendered artifact (the
  // backend burned trim/speed/overlays into it at publish), the canvas
  // must play THAT — not the doc's source URI. `pageWithRenderedMedia`
  // substitutes the artifact and keeps only live/interactive layers —
  // same derivation as the native viewer (playbackSrc is the web frame's
  // raw media_url; mediaUrl is the display still for video frames).
  const compositionPage = useMemo<CreatorPage | null>(() => {
    const page = compositionDoc?.pages[frame] ?? null;
    const renderedUrl = activeFrame?.playbackUrl ?? activeFrame?.mediaUrl;
    if (!page || !renderedUrl) return page;
    const mediaLayer = page.layers.find((l) => l.type === 'media' && !l.hidden);
    if (!mediaLayer || mediaLayer.type !== 'media') return page;
    if (mediaLayer.payload.mediaUri === renderedUrl) return page;
    return pageWithRenderedMedia(
      page,
      renderedUrl,
      isVideo ? 'video' : 'image',
    );
  }, [compositionDoc, frame, activeFrame, isVideo]);

  const tags = DATA_MODE === 'live' ? [] : posterTagsFor(id).filter((t) => (t.frameIndex ?? 0) === frame);

  const isOwn = !!data?.story && !!me && data.authorId === me.id;
  const storyStatus: 'active' | 'archived' | undefined = data?.story
    ? hydrated && archivedStoryIds.includes(data.story.id)
      ? 'archived'
      : data.story.status
    : undefined;

  // ── Multi-story traversal ──────────────────────────────────────────
  const storyIndex = rail ? rail.indexOf(id) : -1;
  const nextStoryId = storyIndex >= 0 ? rail?.[storyIndex + 1] : undefined;
  const prevStoryId = storyIndex > 0 ? rail?.[storyIndex - 1] : undefined;

  const next = useCallback(() => {
    setProgress(0);
    if (frame < frameCount - 1) {
      setFrame((f) => Math.min(f + 1, frameCount - 1));
    } else if (nextStoryId) {
      router.push(`/poster/${nextStoryId}`);
    }
    // Last frame of the last story — hold; close is always manual.
  }, [frame, frameCount, nextStoryId, router]);

  const prev = useCallback(() => {
    setProgress(0);
    if (frame > 0) {
      setFrame((f) => Math.max(f - 1, 0));
    } else if (prevStoryId) {
      try {
        sessionStorage.setItem(ENTER_FRAME_KEY, 'last');
      } catch {
        // Storage unavailable (private mode) — land on frame 0 instead.
      }
      router.push(`/poster/${prevStoryId}`);
    }
  }, [frame, prevStoryId, router]);

  // Story switch — reset per-story state; honour the enter-frame hand-off.
  useEffect(() => {
    try {
      entryFrame.current =
        sessionStorage.getItem(ENTER_FRAME_KEY) === 'last' ? 'last' : null;
      sessionStorage.removeItem(ENTER_FRAME_KEY);
    } catch {
      entryFrame.current = null;
    }
    setFrame(0);
    setProgress(0);
    setVideoProgress(0);
    setMediaError(false);
    setPaused(false);
    setActiveSticker(null);
    setQuestionAnswer('');
    setHeart(null);
    setReplyDraft('');
  }, [id]);

  useEffect(() => {
    // `data.id !== id` guards a stale cached story during the hop — the
    // landing must wait for THIS story's frames before consuming 'last'.
    if (!data || data.id !== id || entryFrame.current !== 'last') return;
    entryFrame.current = null;
    setFrame(Math.max(0, data.frames.length - 1));
  }, [data, id]);

  // A new frame restarts the meter. Declared before the ticker so its
  // (no-op) cleanup ordering can't race the ticker's elapsed write —
  // React runs all destroys, then all creates, in declaration order.
  useEffect(() => {
    progressMs.current = 0;
    setVideoProgress(0);
    setMediaError(false);
  }, [frame]);

  /** Managed layers veto playback + auto-advance — the hold-pause, the
   *  options sheet, the report sheet and the sticker panel all count
   *  (the native overlayLayerOpen union). */
  const overlayLayerOpen = optionsOpen || reportOpen || activeSticker != null;
  const playbackPaused = paused || overlayLayerOpen || mediaError;

  // Wall-clock ticker — image/text frames only. Video frames drive
  // progression from real playback (end-of-media advances), never a fake
  // duration; when metadata is absent the video simply doesn't advance.
  useEffect(() => {
    if (isVideo || frameCount <= 0) return;
    const isLastOfRail = frame >= frameCount - 1 && !nextStoryId;
    if (isLastOfRail) {
      // Terminal frame — the segment rests full; close is manual.
      if (!playbackPaused) setProgress(1);
      return;
    }
    if (playbackPaused) return;
    // Backdate `started` by the banked elapsed so a hold-pause resumes
    // mid-frame; the interval itself is stable — progress lives in state,
    // not in the deps, so ticks never re-arm it.
    const started = Date.now() - progressMs.current;
    const interval = setInterval(() => {
      const p = (Date.now() - started) / FRAME_MS;
      if (p >= 1) {
        clearInterval(interval);
        next();
      } else {
        setProgress(p);
      }
    }, 50);
    return () => {
      clearInterval(interval);
      // Bank the elapsed — a pause (deps flip) resumes from here; a frame
      // change discards it via the reset effect above.
      progressMs.current = Date.now() - started;
    };
  }, [frame, frameCount, isVideo, playbackPaused, nextStoryId, next]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Sheets and the sticker panel own their keys while open.
      if (overlayLayerOpen) return;
      if (e.key === 'ArrowRight') next();
      if (e.key === 'ArrowLeft') prev();
      if (e.key === 'Escape') router.back();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [next, prev, router, overlayLayerOpen]);

  // Clear the press-and-hold + pending-tap timers on unmount — a hold or
  // a half-finished double-tap interrupted by navigation must never fire
  // after the viewer is gone.
  useEffect(
    () => () => {
      if (holdTimer.current) {
        clearTimeout(holdTimer.current);
        holdTimer.current = null;
      }
      if (tapTimer.current) {
        clearTimeout(tapTimer.current);
        tapTimer.current = null;
      }
    },
    [],
  );

  const recordedFrames = useRef<Set<string>>(new Set());
  useEffect(() => {
    recordedFrames.current = new Set();
  }, [id]);
  useEffect(() => {
    if (DATA_MODE !== 'live' || !me || !data?.story || isOwn) return;
    const frameId = data.story.frames[frame]?.id;
    if (!frameId || recordedFrames.current.has(frameId)) return;
    recordedFrames.current.add(frameId);
    void socialService.recordPosterFrameView(frameId).catch(() => {});
  }, [frame, data, me, isOwn]);

  // Live product tags are per-frame rows (poster_tags keys posters.id —
  // the frame id, not the story id), so they refetch on every frame move.
  const activeFrameId = activeFrame?.id;
  const { data: liveTags } = useQuery({
    queryKey: ['poster-tags', activeFrameId, DATA_MODE],
    enabled: DATA_MODE === 'live' && !!activeFrameId,
    queryFn: async ({ signal }) =>
      activeFrameId ? socialService.fetchPosterTags(activeFrameId, signal) : [],
  });
  const hotspotTags =
    DATA_MODE === 'live' ? (liveTags ?? []) : tags;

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

  const allowReactions = data?.allowReactions !== false;

  // Reactions — local override map over the wire value so the tray
  // reflects the tap instantly and honestly in both modes.
  const viewerReaction = activeFrame
    ? (reactionByFrame[activeFrame.id] ?? activeFrame.viewerReaction ?? null)
    : null;

  const sendReaction = useCallback(
    async (reaction: string) => {
      const f = activeFrame;
      if (!f || !allowReactions) return;
      const previous = reactionByFrame[f.id] ?? f.viewerReaction ?? null;
      if (previous === reaction) {
        // Tapping the active reaction removes it (native tray parity).
        setReactionByFrame((m) => ({ ...m, [f.id]: null }));
        if (DATA_MODE === 'live') {
          try {
            await socialService.removePosterFrameReaction(f.id);
          } catch {
            setReactionByFrame((m) => ({ ...m, [f.id]: previous }));
            show('Could not remove the reaction', 'error');
          }
        }
        return;
      }
      setReactionByFrame((m) => ({ ...m, [f.id]: reaction }));
      if (DATA_MODE === 'live') {
        try {
          await socialService.setPosterFrameReaction(
            f.id,
            reaction as socialService.PosterReactionType,
          );
        } catch {
          setReactionByFrame((m) => ({ ...m, [f.id]: previous }));
          show('Could not send the reaction', 'error');
        }
      }
    },
    [activeFrame, allowReactions, reactionByFrame, show],
  );

  // Double-tap heart — pops the burst glyph at the tap point and sets
  // love. An already-loved frame keeps it (native double-tap sets, never
  // toggles off). Keyboard activations (0,0 coords) center the burst.
  const triggerHeart = useCallback(
    (clientX: number, clientY: number) => {
      if (!allowReactions) return;
      setHeart({
        key: ++heartKey.current,
        x: clientX || window.innerWidth / 2,
        y: clientY || window.innerHeight / 2,
      });
      if (viewerReaction !== 'love') void sendReaction('love');
    },
    [allowReactions, sendReaction, viewerReaction],
  );

  useEffect(() => {
    if (!heart) return;
    const t = window.setTimeout(() => setHeart(null), 950);
    return () => clearTimeout(t);
  }, [heart]);

  // Tap resolution — a single tap waits out the double-tap window; a
  // second tap inside it becomes the heart instead of a frame step.
  const onZoneClick = (e: { clientX: number; clientY: number }, advance: () => void) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    if (tapTimer.current) {
      clearTimeout(tapTimer.current);
      tapTimer.current = null;
      triggerHeart(e.clientX, e.clientY);
      return;
    }
    tapTimer.current = window.setTimeout(() => {
      tapTimer.current = null;
      advance();
    }, DOUBLE_TAP_MS);
  };

  const isRemoved = hydrated && !!data?.story && removedStoryIds.includes(data.id);

  // Load-channel honesty (native PosterViewerScreen's loadError split):
  // a story that 404s resolves to null — "unavailable" is a verified
  // absence. A THROWN read (network drop, 5xx) is a different fact: the
  // viewer cannot claim the story is gone, and it owes a recovery.
  // Gated on !data so a failed background refetch never nukes a
  // populated stage (the 4cb4ad5b wallet-resilience contract).
  const loadFailed = isError && !data;
  const retryLoad = () => {
    void refetch();
  };

  const author =
    data?.creator ??
    (DATA_MODE === 'live' ? null : data ? userById(data.authorId) : null);
  const authorUsername = author?.username ?? null;
  const authorHref = authorUsername
    ? data?.authorId === 'me'
      ? '/profile'
      : `/u/${authorUsername}`
    : null;

  const canReply =
    !!author &&
    data?.authorId !== 'me' &&
    data?.authorId !== me?.id &&
    data?.allowReplies !== false;
  const caption = data ? data.frameCaptions[frame] ?? data.caption : null;
  const expiresAt = data?.story ? new Date(data.story.expiresAt).getTime() : 0;
  const hoursLeft = Math.max(0, Math.ceil((expiresAt - Date.now()) / 3600e3));

  // Save-for-later — the local bookmark set mirrored from mobile's
  // savedPosterStoryIds. Honest local state in both modes.
  const isSaved = hydrated && savedStoryIds.includes(id);
  const toggleSave = () => {
    if (!requireAuth('save_item')) return;
    toggleSavedStory(id);
    show(isSaved ? 'Removed from saved' : 'Saved', 'info');
  };

  // Download — prefer the progressive MP4 (mediaUrl may be an adaptive
  // playlist, which downloads as playlist text, not video). No honest
  // file → the options row stays hidden.
  const downloadHref = activeFrame?.downloadUrl
    ? activeFrame.downloadUrl
    : isVideo
      ? /\.m3u8(\?|$)/i.test(playbackSrc)
        ? null
        : playbackSrc || null
      : activeFrame?.mediaUrl || null;

  const posterUrl = typeof window !== 'undefined' ? `${window.location.origin}/poster/${id}` : '';

  const sharePoster = () => share({ url: posterUrl, title: 'Poster on Thryftverse' });
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(posterUrl);
      show('Link copied', 'success');
    } catch {
      show('Could not copy link', 'error');
    }
  };

  // Tag telemetry — fire-and-forget against the frame id, mirroring the
  // native contract (poster_tags rows key on posters.id = frame id).
  const onTagPress = useCallback(
    (tagId: string) => {
      if (DATA_MODE !== 'live' || !activeFrameId) return;
      void socialService.recordPosterTagClick(activeFrameId, tagId).catch(() => {});
    },
    [activeFrameId],
  );

  // ── Sticker interactions ───────────────────────────────────────────
  const openSticker = (sticker: PosterSticker) => {
    setQuestionAnswer('');
    setActiveSticker(sticker);
  };
  const closeSticker = () => setActiveSticker(null);

  const activeStickerResult = activeSticker
    ? (stickerResults[activeSticker.id] ?? null)
    : null;

  const voteOnSticker = async (optionId: string) => {
    const sticker = activeSticker;
    if (!sticker || stickerSubmitting || stickerResults[sticker.id]) return;
    setStickerSubmitting(true);
    try {
      if (DATA_MODE === 'live') {
        const res =
          sticker.type === 'poll'
            ? await socialService.votePosterPoll(sticker.id, optionId)
            : sticker.type === 'quiz'
              ? await socialService.votePosterQuiz(sticker.id, optionId)
              : await socialService.votePosterStyle(sticker.id, optionId);
        setStickerResults((m) => ({ ...m, [sticker.id]: res }));
      } else {
        // Fixture mode — the honest session tally: only the member's own
        // vote exists, so the aggregate is exactly that vote. Never a
        // fabricated crowd.
        const options = sticker.payload.options ?? [];
        const correctId = sticker.payload.correctOptionId;
        const res: StickerVoteResult = {
          selectedOptionId: optionId,
          options: options.map((o) => ({
            id: o.id,
            label: o.label,
            voteCount: o.id === optionId ? 1 : 0,
            percentage: o.id === optionId ? 100 : 0,
          })),
          totalVotes: 1,
          ...(sticker.type === 'quiz'
            ? {
                isCorrect: optionId === correctId,
                correctOptionId: correctId ?? '',
              }
            : {}),
        };
        setStickerResults((m) => ({ ...m, [sticker.id]: res }));
      }
    } catch {
      show('Could not send the vote', 'error');
    } finally {
      setStickerSubmitting(false);
    }
  };

  const submitQuestionAnswer = async () => {
    const sticker = activeSticker;
    const text = questionAnswer.trim();
    if (!sticker || !text || stickerSubmitting) return;
    setStickerSubmitting(true);
    try {
      if (DATA_MODE === 'live') {
        await socialService.answerPosterQuestion(sticker.id, text);
      }
      setQuestionSentIds((s) => new Set(s).add(sticker.id));
      setQuestionAnswer('');
    } catch {
      show('Could not send the answer', 'error');
    } finally {
      setStickerSubmitting(false);
    }
  };

  const reportTarget =
    activeFrame && !isOwn
      ? {
          type: 'poster' as const,
          // The UGC subject resolves through the posters table — the
          // frame id is the resolvable row (the story id never is).
          id: activeFrame.id,
          label: authorUsername ? `@${authorUsername}` : undefined,
        }
      : null;

  const askDelete = () =>
    setConfirm({
      title: 'Delete story?',
      message: 'This will permanently remove your poster story.',
      confirmLabel: 'Delete',
      variant: 'destructive',
      onConfirm: () => {
        if (DATA_MODE === 'live') {
          void (async () => {
            try {
              await socialService.deletePosterStory(id);
              void queryClient.invalidateQueries({ queryKey: ['poster-stories'] });
              void queryClient.invalidateQueries({ queryKey: ['poster-archive'] });
              void queryClient.invalidateQueries({ queryKey: ['poster-rail'] });
              void queryClient.removeQueries({ queryKey: ['poster', id] });
              setConfirm(null);
              show('Story deleted', 'info');
              router.back();
            } catch {
              show('Could not delete the story', 'error');
            }
          })();
          return;
        }
        removeStory(id);
        setConfirm(null);
        show('Story deleted', 'info');
        router.back();
      },
    });

  const archiveNow = () => {
    setOptionsOpen(false);
    if (DATA_MODE === 'live') {
      void (async () => {
        try {
          await socialService.archivePosterStory(id);
          void queryClient.invalidateQueries({ queryKey: ['poster', id] });
          void queryClient.invalidateQueries({ queryKey: ['poster-stories'] });
          void queryClient.invalidateQueries({ queryKey: ['poster-archive'] });
          void queryClient.invalidateQueries({ queryKey: ['poster-rail'] });
          show('Story archived', 'info');
        } catch {
          show('Could not archive the story', 'error');
        }
      })();
      return;
    }
    archiveStory(id);
    show('Story archived', 'info');
  };

  const sendReply = async (textOverride?: string) => {
    if (!data) return;
    const text = (textOverride ?? replyDraft).trim();
    if (!text || sendingReply) return;
    if (!requireAuth('message_seller')) return;
    setSendingReply(true);
    if (DATA_MODE === 'live') {
      try {
        const frameId = data.story?.frames[frame]?.id;
        if (!frameId) throw new Error('missing frame id');
        await socialService.createPosterReply(frameId, {
          id: `reply_${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36)}`,
          body: text,
        });
      } catch {
        setSendingReply(false);
        show('Could not send the reply', 'error');
        return;
      }
    }
    try {
      const conversation = await createConversation.mutateAsync({
        memberIds: [data.authorId],
      });
      if (DATA_MODE === 'live') {
        await chatService.sendChatMessage(conversation.id, { text }, me?.id);
      } else {
        appendFixtureMessage(conversation.id, {
          id: `local-${Date.now()}`,
          senderId: me?.id ?? 'me',
          sender: 'me',
          text,
          type: 'text',
          timestamp: new Date().toISOString(),
          readStatus: 'sent',
        });
        const userKey = me?.id ?? 'guest';
        void queryClient.invalidateQueries({ queryKey: ['conversations', userKey] });
        void queryClient.invalidateQueries({
          queryKey: ['conversation', conversation.id, userKey],
        });
      }
      setReplyDraft('');
      router.push(`/inbox/${conversation.id}`);
    } catch {
      show(
        DATA_MODE === 'live'
          ? 'Reply sent — could not open the conversation'
          : 'Could not send the reply',
        'error',
      );
    } finally {
      setSendingReply(false);
    }
  };

  return {
    router,
    data,
    isLoading,
    isRemoved,
    loadFailed,
    retryLoad,
    slides,
    frameCount,
    frame,
    progress,
    paused,
    next,
    prev,
    hasPrevStory: prevStoryId != null,
    hasNextStory: nextStoryId != null,
    onZoneDown,
    onZoneRelease,
    onZoneClick,
    tags: hotspotTags,
    onTagPress,
    author,
    authorUsername,
    authorHref,
    isOwn,
    canReply,
    caption,
    expiresAt,
    hoursLeft,
    storyStatus,
    replyDraft,
    setReplyDraft,
    sendingReply,
    sendReply,
    optionsOpen,
    setOptionsOpen,
    confirm,
    setConfirm,
    sharePoster,
    copyLink,
    askDelete,
    archiveNow,
    // Composition stage — validated poster doc + the current frame's
    // page; when both exist the viewer renders the composition and
    // skips the standalone stickers/caption overlays (native rule).
    compositionDoc,
    compositionPage,
    // Video stage
    activeFrame,
    isVideo,
    playbackSrc,
    muted,
    toggleMute: () => setMuted((m) => !m),
    videoProgress,
    setVideoProgress,
    onVideoEnded: next,
    mediaError,
    setMediaError,
    mediaRetryKey,
    retryMedia: () => {
      setMediaError(false);
      setMediaRetryKey((k) => k + 1);
    },
    playbackPaused,
    // Reactions + heart + save
    allowReactions,
    viewerReaction,
    sendReaction,
    heart,
    isSaved,
    toggleSave,
    // Stickers
    stickers: activeFrame?.stickers ?? [],
    activeSticker,
    openSticker,
    closeSticker,
    activeStickerResult,
    stickerSubmitting,
    questionAnswer,
    setQuestionAnswer,
    questionSent: activeSticker ? questionSentIds.has(activeSticker.id) : false,
    voteOnSticker,
    submitQuestionAnswer,
    // Options sheet additions
    downloadHref,
    reportTarget,
    reportOpen,
    setReportOpen,
    wall,
  };
}
