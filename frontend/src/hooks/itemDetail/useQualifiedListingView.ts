import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import {
  createListingViewIdempotencyKey,
  trackListingView,
  type ListingTrafficSource,
} from '../../services/listingsApi';

/**
 * The dwell that qualifies a detail view.
 *
 * The backend's contract distinguishes a `view` (the listing was opened) from
 * a `qualified_detail_view` (migration 143: "dwell-quality signals" — the
 * ranker weighs it +1.6 against a view's +1.0, and seller analytics labels
 * the funnel stage "Qualified detail views"). Claiming qualification on every
 * open makes the distinction lie: a one-second bounce and a minute of reading
 * were the same row. Two seconds is the honest bar — comfortably past the
 * IAB one-second viewability floor, long enough that the open required a
 * deliberate stop.
 */
export const QUALIFIED_VIEW_DWELL_MS = 2000;

export interface QualifiedListingViewOptions {
  /** Traffic origin for the view row — only set where the calling surface
   *  honestly knows it (mirrors trackListingView's source grammar). */
  source?: ListingTrafficSource;
}

/**
 * Owns the PDP's backend view record with an honest qualification decision.
 *
 * Exactly ONE `/listings/:id/view` call is made per visit, carrying the
 * action the visit actually earned:
 *
 *  - The screen holds foreground dwell of {@link QUALIFIED_VIEW_DWELL_MS} or
 *    more → `qualified: true` (`qualified_detail_view`), fired the moment the
 *    threshold is crossed.
 *  - The visit ends before that (back press, navigate away) →
 *    `qualified: false` (a plain `view`) — the open is still recorded, just
 *    not dressed up as attention.
 *
 * Dwell is wall-clock time on screen in the FOREGROUND only: an AppState
 * transition to background/inactive pauses the clock, so a phone left open
 * on the listing cannot manufacture qualification.
 *
 * Known honest limit: a visit killed while in the foreground (the OS reaps
 * the bundle) records no row — the unmount verdict never runs. That is a
 * lost observation, not a false one; the alternative (writing at mount and
 * upgrading later) would double-write, because the backend's seller readers
 * count `view` and `qualified_detail_view` as ONE population and its 24h
 * per-viewer window admits only the first row.
 *
 * The idempotency key keeps the mount-scoped session convention (stable per
 * visit, fresh seed per session): the server's 24h per-viewer window is the
 * anti-inflation guarantee, the key only collapses accidental double-fires.
 */
export function useQualifiedListingView(
  listingId: string | null,
  options: QualifiedListingViewOptions = {},
): void {
  const optionsRef = useRef(options);
  useEffect(() => {
    optionsRef.current = options;
  });

  useEffect(() => {
    if (!listingId) return;

    let dwellMs = 0;
    let sessionStartMs: number | null =
      AppState.currentState === 'active' ? Date.now() : null;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let fired = false;
    const idempotencyKey = createListingViewIdempotencyKey(
      listingId,
      Date.now().toString(36),
    );

    const fire = (qualified: boolean) => {
      if (fired) return;
      fired = true;
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      void trackListingView(listingId, {
        qualified,
        idempotencyKey,
        source: optionsRef.current.source,
      }).catch(() => {});
    };

    const arm = () => {
      if (fired || sessionStartMs === null || timerId !== null) return;
      const remaining = QUALIFIED_VIEW_DWELL_MS - dwellMs;
      if (remaining <= 0) {
        fire(true);
        return;
      }
      timerId = setTimeout(() => {
        timerId = null;
        fire(true);
      }, remaining);
    };

    const subscription = AppState.addEventListener('change', (state: string) => {
      if (fired) return;
      if (state === 'active') {
        if (sessionStartMs === null) {
          sessionStartMs = Date.now();
          arm();
        }
        return;
      }
      // Backgrounded (or inactive): bank the dwell, stop the clock. A resume
      // starts a fresh session — accumulated dwell carries across.
      if (sessionStartMs !== null) {
        dwellMs += Date.now() - sessionStartMs;
        sessionStartMs = null;
      }
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
    });

    arm();

    return () => {
      subscription.remove();
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      if (sessionStartMs !== null) {
        dwellMs += Date.now() - sessionStartMs;
        sessionStartMs = null;
      }
      // The visit ended. Qualified fired already (guarded), or the visit
      // never crossed the threshold — record the honest open.
      fire(false);
    };
  }, [listingId]);
}