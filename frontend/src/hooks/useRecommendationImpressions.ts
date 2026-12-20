import React from 'react';
import type { ViewToken } from 'react-native';
import type { ImpressionEntry, ImpressionStatus } from '../domain';

interface ViewableItemsChangedInfo {
  changed: ViewToken[];
  viewableItems: ViewToken[];
}

/**
 * The dwell that turns exposure into attention.
 *
 * Migration 141 defines the `viewable` rung as a client-confirmed viewability
 * threshold of dwell + exposure — exposure is already gated by each surface's
 * viewabilityConfig (60% area coverage on every feed family here); dwell was
 * the missing half. 1s is the published viewability floor (IAB: an item must
 * be visible for at least one second to count), so a tile that crosses the
 * coverage threshold and stays there for a second has drawn real attention,
 * and one that leaves before a second has not — regardless of how the
 * surface's list machinery reported it.
 */
export const VIEWABLE_DWELL_MS = 1000;

const FLUSH_DELAY_MS = 500;

/**
 * Per-listing exposure bookkeeping. Dwell accumulates across exposure
 * sessions: a tile glanced at, scrolled away from, and looked at again is
 * judged on its total visible time, not on its longest single stare.
 */
interface DwellSession {
  /** Dwell accumulated in earlier exposure sessions. */
  accumulatedMs: number;
  /** Wall-clock ms the current exposure session started, or null when the
   *  tile is not currently viewable. */
  sessionStartMs: number | null;
  /** Fires when the accumulated dwell crosses the threshold while the tile
   *  is still on screen. */
  timerId: ReturnType<typeof setTimeout> | null;
}

export interface UseRecommendationImpressionsResult {
  onViewableItemsChanged: (info: ViewableItemsChangedInfo) => void;
  /**
   * For a surface that renders a bounded set of recommended listings outside a
   * virtualized list — the "More like this" grid is the case here. It reports the
   * exact identities it drew at the `rendered` rung, which is the honest claim a
   * non-virtualized component can make: it knows what it rendered, it has no
   * viewability data, so it does not claim `viewable`. Without this, a person
   * tapping "Not for me" on one of those cards applies the exclusion while the
   * pipeline never learns which recommendation was rejected — the interaction is
   * real but unattributed.
   */
  markRendered: (listingIds: readonly string[]) => void;
  reset: () => void;
}

function viewTokenListingId(token: ViewToken): string | null {
  const item = token.item as unknown;
  if (item && typeof item === 'object') {
    // Home's heterogeneous grid has rendering keys such as item_<id>.
    // Only the canonical listing identity can match a persisted impression.
    if (['looks', 'support'].includes(String((item as { type?: unknown }).type))) return null;
    if ('routeId' in item) {
      return typeof item.routeId === 'string' && item.routeId.trim().length > 0
        ? item.routeId
        : null;
    }
    const listing = (item as { listing?: { id?: unknown } }).listing;
    if (listing && typeof listing === 'object' && typeof listing.id === 'string') {
      return listing.id;
    }
    const id = (item as { id?: unknown }).id;
    if (typeof id === 'string') return id;
  }
  const key = token.key;
  if (typeof key === 'string' && key.length > 0) return key;
  return null;
}

interface PendingEntry {
  status: ImpressionStatus;
  /** The measured dwell that earned a `viewable` confirmation. Only the
   *  dwell-gated path produces it — a confirmation the hook cannot measure
   *  (the non-virtualized grid's `rendered`) carries none. */
  viewability?: Record<string, unknown>;
}

/**
 * Recommendation impression ledger + dwell verdicts for one virtualized
 * surface.
 *
 * Two signals leave this hook, both strictly behind real behaviour:
 *
 *  - Impression confirmations (`onFlush`): `rendered` when a listing draws on
 *    screen, `viewable` — with its measured `viewability.dwellMs` — only when
 *    it has been viewable for {@link VIEWABLE_DWELL_MS}. Exposure alone is no
 *    longer a viewability claim.
 *  - `onRapidSkip`: a listing that drew on screen and left before the dwell
 *    threshold — scrolled through the viewport without drawing attention. This
 *    is the negative attention signal the ranking contract accepts
 *    (`rapid_skip`); the hook reports the verdict, the caller decides how to
 *    persist it (serve attribution lives above this layer).
 *
 * The substrate is the list's own `onViewableItemsChanged`: entries arrive in
 * `viewableItems`, exits arrive in `changed` with `isViewable: false`. No
 * scroll listener, no polling — the visibility machinery the feed family
 * already runs is the only clock.
 */
export function useRecommendationImpressions(
  onFlush: (entries: ImpressionEntry[]) => void,
  onRapidSkip?: (listingId: string, dwellMs: number) => void,
): UseRecommendationImpressionsResult {
  const pendingRef = React.useRef<Map<string, PendingEntry>>(new Map());
  const confirmedRenderedRef = React.useRef<Set<string>>(new Set());
  const confirmedViewableRef = React.useRef<Set<string>>(new Set());
  const sessionsRef = React.useRef<Map<string, DwellSession>>(new Map());
  // At most one skip verdict per listing per serve lifecycle — a tile that
  // bounces in and out repeatedly is one skip signal, not five. The server's
  // (user, listing, window) idempotency grammar is the cross-session guard.
  const skipReportedRef = React.useRef<Set<string>>(new Set());
  const flushTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const onFlushRef = React.useRef(onFlush);
  const onRapidSkipRef = React.useRef(onRapidSkip);
  React.useEffect(() => {
    onFlushRef.current = onFlush;
    onRapidSkipRef.current = onRapidSkip;
  }, [onFlush, onRapidSkip]);

  const scheduleFlush = React.useCallback(() => {
    if (flushTimerRef.current) return;
    flushTimerRef.current = setTimeout(() => {
      flushTimerRef.current = null;
      const pending = pendingRef.current;
      if (pending.size === 0) return;
      const entries: ImpressionEntry[] = [];
      pending.forEach((entry, listingId) => {
        entries.push(
          entry.viewability
            ? { listingId, status: entry.status, viewability: entry.viewability }
            : { listingId, status: entry.status },
        );
      });
      pending.clear();
      onFlushRef.current(entries);
    }, FLUSH_DELAY_MS);
  }, []);

  const markStatus = React.useCallback(
    (listingId: string, status: ImpressionStatus, viewability?: Record<string, unknown>) => {
      if (status === 'rendered') {
        if (confirmedRenderedRef.current.has(listingId)) return;
        confirmedRenderedRef.current.add(listingId);
      } else {
        if (confirmedViewableRef.current.has(listingId)) return;
        confirmedViewableRef.current.add(listingId);
      }
      pendingRef.current.set(listingId, { status, viewability });
      scheduleFlush();
    },
    [scheduleFlush]
  );

  /** The dwell threshold has been crossed — confirm `viewable` with the
   *  measured dwell as its viewability record. */
  const confirmViewable = React.useCallback(
    (listingId: string, dwellMs: number) => {
      markStatus(listingId, 'viewable', { dwellMs: Math.round(dwellMs) });
    },
    [markStatus],
  );

  /** A tile became viewable: open (or resume) its exposure session and arm
   *  the threshold crossing. */
  const startExposure = React.useCallback(
    (listingId: string) => {
      if (confirmedViewableRef.current.has(listingId)) return;
      const sessions = sessionsRef.current;
      let session = sessions.get(listingId);
      if (!session) {
        session = { accumulatedMs: 0, sessionStartMs: null, timerId: null };
        sessions.set(listingId, session);
      }
      if (session.sessionStartMs !== null) return; // already exposed
      session.sessionStartMs = Date.now();
      const remaining = VIEWABLE_DWELL_MS - session.accumulatedMs;
      if (remaining <= 0) {
        confirmViewable(listingId, session.accumulatedMs);
        return;
      }
      const timerId = setTimeout(() => {
        session!.timerId = null;
        // The tile may have left before the timer ran — an exit cancels the
        // session and owns the verdict instead.
        if (session!.sessionStartMs === null) return;
        confirmViewable(listingId, session!.accumulatedMs + (Date.now() - session!.sessionStartMs));
      }, remaining);
      session.timerId = timerId;
    },
    [confirmViewable],
  );

  /** A tile left the viewport: bank the session's dwell and issue the verdict.
   *  Below the threshold this is a real rapid skip — the tile drew on screen
   *  and left without drawing attention. */
  const endExposure = React.useCallback(
    (listingId: string) => {
      const session = sessionsRef.current.get(listingId);
      if (!session || session.sessionStartMs === null) return;
      if (session.timerId !== null) {
        clearTimeout(session.timerId);
        session.timerId = null;
      }
      session.accumulatedMs += Date.now() - session.sessionStartMs;
      session.sessionStartMs = null;
      if (confirmedViewableRef.current.has(listingId)) return;
      if (session.accumulatedMs >= VIEWABLE_DWELL_MS) {
        confirmViewable(listingId, session.accumulatedMs);
        return;
      }
      if (skipReportedRef.current.has(listingId)) return;
      skipReportedRef.current.add(listingId);
      onRapidSkipRef.current?.(listingId, session.accumulatedMs);
    },
    [confirmViewable],
  );

  const onViewableItemsChanged = React.useCallback(
    (info: ViewableItemsChangedInfo) => {
      for (const token of info.viewableItems) {
        if (!token.isViewable) continue;
        const listingId = viewTokenListingId(token);
        if (!listingId) continue;
        markStatus(listingId, 'rendered');
        startExposure(listingId);
      }
      for (const token of info.changed) {
        // Entries are owned by the viewableItems loop above; `changed`
        // contributes the exits — the transition into non-viewability.
        if (token.isViewable) continue;
        const listingId = viewTokenListingId(token);
        if (!listingId) continue;
        endExposure(listingId);
      }
    },
    [markStatus, startExposure, endExposure],
  );

  const markRendered = React.useCallback(
    (listingIds: readonly string[]) => {
      for (const listingId of listingIds) {
        if (typeof listingId !== 'string' || listingId.trim().length === 0) continue;
        markStatus(listingId, 'rendered');
      }
    },
    [markStatus],
  );

  const clearSessions = React.useCallback(() => {
    sessionsRef.current.forEach((session) => {
      if (session.timerId !== null) clearTimeout(session.timerId);
    });
    sessionsRef.current.clear();
  }, []);

  const reset = React.useCallback(() => {
    pendingRef.current.clear();
    confirmedRenderedRef.current.clear();
    confirmedViewableRef.current.clear();
    skipReportedRef.current.clear();
    clearSessions();
    if (flushTimerRef.current) {
      clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
  }, [clearSessions]);

  React.useEffect(() => {
    return () => {
      if (flushTimerRef.current) {
        clearTimeout(flushTimerRef.current);
        flushTimerRef.current = null;
      }
      // Open exposure sessions die with the surface. An unresolved session is
      // not a skip (the person left the screen, not the tile) and not a
      // viewability claim the hook never got to make — both are dropped.
      sessionsRef.current.forEach((session) => {
        if (session.timerId !== null) clearTimeout(session.timerId);
      });
      sessionsRef.current.clear();
    };
  }, []);

  return { onViewableItemsChanged, markRendered, reset };
}