/**
 * Measured Media Ratio — session-scoped geometry feedback for masonry grids.
 *
 * The Pinterest approach to honest masonry: when a feed row carries no
 * server-provided media geometry (no mediaAspectRatio/mediaWidth/mediaHeight
 * and no processed `media[]` record dims — e.g. the /recommendations For-You
 * feed, which does not join `listing_images`), the tile still reserves the
 * honest 3:4 portrait frame, renders, and lets the image decode. The first
 * successful `onLoad` reports the real pixel dimensions here; subscribed
 * tiles re-render with the measured ratio and FlashList's masonry layout
 * re-packs, so column heights diverge into a true stagger instead of a
 * uniform 2-column grid.
 *
 * Rules (AGENTS.md §11 — truthful UI):
 *   - Never fabricate: only decoded pixel dimensions are recorded, through
 *     the same 0.55–1.8 clamp as server geometry (`normalizeMediaAspectRatio`).
 *   - Server truth always wins: callers must not report measurements for
 *     rows that already carry geometry (`hasServerListingMediaGeometry`).
 *   - Measure once: a recorded ratio is never overwritten; repeated onLoad
 *     events for the same key are no-ops (no measure → render loops).
 *   - Session persistence: the bounded Map lives for the app session, so a
 *     tile recycled or revisited later renders its ratio without retaining
 *     every historical cover forever.
 *   - No layout thrash: notifications are coalesced into one microtask so a
 *     first-viewport burst of image loads produces a single render pass /
 *     masonry re-pack rather than N sequential reflows.
 *
 * Keys include the rendered cover identity as well as its owner. A listing
 * shares one decoded ratio across Home and Discover, while a replacement
 * cover on a recycled listing or creator unit starts with fresh geometry.
 */

import { useCallback, useSyncExternalStore } from 'react';
import { normalizeMediaAspectRatio } from './listingMediaGeometry';

/** Rendered-cover identity → measured width÷height, normalized through the clamp. */
const ratios = new Map<string, number>();
const MAX_MEASURED_MEDIA_RATIOS = 2048;
/** key → subscribers (normally a single rendered tile). */
const listeners = new Map<string, Set<() => void>>();
/** Listeners scheduled for the next microtask flush. */
let pendingNotify: Set<() => void> | null = null;
let flushScheduled = false;

function notifyKey(key: string): void {
  const subs = listeners.get(key);
  if (!subs || subs.size === 0) return;
  if (!pendingNotify) pendingNotify = new Set();
  subs.forEach((cb) => pendingNotify!.add(cb));
  if (flushScheduled) return;
  flushScheduled = true;
  // Coalesce a burst of near-simultaneous image loads (the first viewport
  // decodes ~6–10 covers together) into one notification round, so React
  // batches the tile re-renders into a single FlashList re-pack.
  void Promise.resolve().then(() => {
    flushScheduled = false;
    const batch = pendingNotify;
    pendingNotify = null;
    batch?.forEach((cb) => cb());
  });
}

/**
 * Record the decoded pixel geometry for a media unit. Idempotent per key —
 * the first valid measurement wins and later reports are ignored. Values
 * that fail validation (non-finite, non-positive, or outside the shared
 * 0.55–1.8 clamp) are dropped rather than clamped into a lie.
 */
export function recordMeasuredMediaRatio(
  key: string | null | undefined,
  width: unknown,
  height: unknown,
): void {
  if (!key || ratios.has(key)) return;
  if (
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return;
  }
  const ratio = normalizeMediaAspectRatio(width / height);
  if (ratio == null) return;
  if (ratios.size >= MAX_MEASURED_MEDIA_RATIOS) {
    const inactiveKey = Array.from(ratios.keys()).find((candidate) => !listeners.get(candidate)?.size);
    // Mounted tiles keep their geometry stable. If every cached key is
    // currently displayed, skip this optional cache write instead of
    // evicting a live frame out from under one of them.
    if (!inactiveKey) return;
    ratios.delete(inactiveKey);
  }
  ratios.set(key, ratio);
  notifyKey(key);
}

/**
 * Build a cache key for one rendered cover, including its owning object and
 * actual source identity. Owner identity keeps unrelated objects isolated;
 * URI identity prevents a replacement cover from inheriting old geometry.
 * Home and Discover listing tiles call this same factory so identical media
 * shares its decoded ratio across both surfaces.
 */
export function measuredMediaRatioKey(
  owner: 'listing' | 'look' | 'poster',
  ownerId: string,
  mediaId: string | null | undefined,
  uri: string | null | undefined,
): string | null {
  if (!ownerId || !uri?.trim()) return null;
  return JSON.stringify(['rendered-cover', owner, ownerId, mediaId ?? null, uri]);
}

/** The measured ratio for a key, or null when nothing has been recorded. */
export function getMeasuredMediaRatio(key: string | null | undefined): number | null {
  if (!key) return null;
  return ratios.get(key) ?? null;
}

/**
 * Subscribe to measurements for one key. Returns the unsubscribe function.
 * Keyed subscriptions keep re-renders local — a tile re-renders only when
 * ITS media resolves, never on unrelated measurements.
 */
export function subscribeMeasuredMediaRatio(
  key: string,
  onChange: () => void,
): () => void {
  let subs = listeners.get(key);
  if (!subs) {
    subs = new Set();
    listeners.set(key, subs);
  }
  subs.add(onChange);
  return () => {
    subs.delete(onChange);
    if (subs.size === 0) listeners.delete(key);
  };
}

/**
 * React hook: the session-measured aspect ratio for a media unit, or null.
 * Pass a null key to opt out (no subscription) — e.g. when server geometry
 * or an explicit reservation already decides the frame.
 */
export function useMeasuredMediaRatio(key: string | null | undefined): number | null {
  const subscribe = useCallback(
    (onChange: () => void) =>
      key ? subscribeMeasuredMediaRatio(key, onChange) : () => {},
    [key],
  );
  const getSnapshot = useCallback(() => getMeasuredMediaRatio(key), [key]);
  return useSyncExternalStore(subscribe, getSnapshot, () => null);
}

/**
 * The whole media-geometry decision, in one place.
 *
 * Any surface that must lay out a frame before its image decodes has to resolve
 * the same question: which value is authoritative? Written out per surface, that
 * decision was restated three times with slightly different wording, which is how
 * a rule drifts — one copy measured even when the API had already reported the
 * geometry, another let a measurement override a server value.
 *
 * Precedence, and it is not negotiable:
 *   1. an explicit or server-resolved ratio the caller was given,
 *   2. the session measurement from a previous decode of this exact cover,
 *   3. the caller's authored reservation.
 *
 * A measurement is only ever taken when nothing authoritative was supplied, and a
 * measurement never overrides the API.
 */
export function useMediaAspectRatio(options: {
  owner: 'listing' | 'look' | 'poster';
  ownerId: string;
  mediaId?: string | null;
  uri: string | null | undefined;
  /** Ratio supplied by the caller or resolved from the media contract. */
  authoritative?: number | null;
  /** What to lay out with when neither the API nor a decode says otherwise. */
  reservation: number;
}): { sourceUri: string; measurementKey: string | null; ratio: number; onLoad: (event: { source: { width: number; height: number } }) => void } {
  const { owner, ownerId, mediaId, authoritative, reservation } = options;
  /* A row can carry a whitespace-only URI from the API. Normalising it once here
     means the measurement identity, the render source and the "no media" decision
     all agree on what an unusable URI is. */
  const sourceUri = typeof options.uri === 'string' ? options.uri.trim() : '';
  const measurementKey = authoritative == null
    ? measuredMediaRatioKey(owner, ownerId, mediaId, sourceUri)
    : null;
  const measuredRatio = useMeasuredMediaRatio(measurementKey);
  const ratio = authoritative ?? measuredRatio ?? reservation;
  const onLoad = useCallback(
    (event: { source: { width: number; height: number } }) => {
      recordMeasuredMediaRatio(measurementKey, event.source.width, event.source.height);
    },
    [measurementKey],
  );
  /* The key is returned as well as used: a renderer needs it as the identity for
     its own cache key / `recyclingKey`, and re-deriving it at the call site is
     how a render key and a measurement key quietly stop matching. */
  return { sourceUri, measurementKey, ratio, onLoad };
}

/** Test hook — clears the session cache. Production code never calls this. */
export function resetMeasuredMediaRatios(): void {
  ratios.clear();
}
