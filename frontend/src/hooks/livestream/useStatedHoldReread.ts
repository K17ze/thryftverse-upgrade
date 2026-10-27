/**
 * useStatedHoldReread — the one bounded wake a live surface uses when a
 * checkout-hold answer it was given stops being evidence.
 *
 * Both sides of the same transaction need this rule and need it identically: the
 * viewer's lot dock (`useLiveStreamSession`) and the host's lot panel
 * (`useSellerLotControls`) each render a line that says how long a purchased item
 * is held for a buyer. That line is a server answer, and a server answer about a
 * future instant is evidence only until the instant it names. After that the
 * question — "is this listing still reserved for this buyer?" — belongs to the
 * database, which is the only thing that converts a reservation, expires one, or
 * releases the listing pause. So the surface does not tick, does not age the
 * sentence itself, and does not judge: it wakes **once**, at that instant, and
 * asks the authority again.
 *
 * The shape comes from the eBay item card, read as code in
 * `myebay/shared/compose/itemcard/MyEbayItemCardEndDateUpdaterKt.java`:
 * `:84` runs `LaunchedEffect(endDate)` keyed on the value the server supplied, so
 * a changed value restarts the effect and nothing is extrapolated around it;
 * `:54-75` loops on the interval `CountdownTimerConfig.java:35-46` derives from
 * that value and returns on `Long.MAX_VALUE`, which that config returns for a
 * remaining time that is already negative and for one beyond a day — "do not tick
 * at all". Two parts of that shape transfer and one deliberately does not:
 * key on the authoritative value, bound the wait, stop rather than guess; but
 * where a countdown keeps rendering a number up to its deadline, a hold line has
 * nothing useful to render past it, so this is a single wake instead of a loop.
 *
 * What the caller supplies is the part that legitimately differs per surface:
 * which authoritative read to ask, and how a fresh answer is adopted into its own
 * state. The rule for adopting it is the same in both callers and is stated at
 * each call site: a wake never overwrites a newer answer.
 */

import { useEffect, useRef } from 'react';
import type { LotHoldFacts } from '../../components/livestream/livestreamUtils';

/**
 * The longest window this service can create for a checkout reservation is the
 * ceiling on `CHECKOUT_RESERVATION_TTL_SECONDS`
 * (`backend/api/src/config.ts:485` — 60 s to 24 h), the same knob that authors
 * every hold deadline this app can produce. A stated deadline further out than
 * that is a data problem rather than a window to wait for, so nothing is armed —
 * the bound eBay's `CountdownTimerConfig` applies to a value beyond a day, taken
 * from this service's own documented limit rather than invented.
 */
const MAX_CHECKOUT_HOLD_WATCH_MS = 24 * 60 * 60_000;

export interface StatedHoldReread<T extends LotHoldFacts> {
  /** The hold facts currently on screen. No stated deadline, or an answer that
   *  already says the hold is lapsed or released, arms nothing. */
  hold: T | null | undefined;
  /** Ask the authority what the answer is now. `null` means "the read gave no
   *  answer for this lot", which is not an answer to write. */
  reread: () => Promise<T | null>;
  /** Adopt a fresh answer. Only the caller knows what "still the same question"
   *  means for its own state, so the guard lives there. */
  adopt: (latest: T) => void;
}

/**
 * Arms at most one timer per stated answer, and never a second one for the same
 * answer: the effect is keyed on the three hold facts the server stated, so a
 * newer answer re-arms for the newer instant and a re-render of the surface does
 * not postpone the wake. The callbacks are held in refs and read at the moment
 * the wake fires, because a host screen re-renders on bid telemetry and a timer
 * re-armed on every render would never run.
 */
export function useStatedHoldReread<T extends LotHoldFacts>({
  hold,
  reread,
  adopt,
}: StatedHoldReread<T>): void {
  const rereadRef = useRef(reread);
  const adoptRef = useRef(adopt);
  useEffect(() => {
    rereadRef.current = reread;
    adoptRef.current = adopt;
  });

  const expiresAt = hold?.reservationExpiresAt;
  const reservationStatus = hold?.reservationStatus;
  const reservationExpired = hold?.reservationExpired;

  useEffect(() => {
    if (typeof expiresAt !== 'string' || !expiresAt) return;
    if (reservationExpired === true || reservationStatus === 'expired' || reservationStatus === 'cancelled') {
      return;
    }
    const deadlineMs = Date.parse(expiresAt);
    if (!Number.isFinite(deadlineMs)) return;
    const waitMs = deadlineMs - Date.now();
    if (waitMs <= 0 || waitMs > MAX_CHECKOUT_HOLD_WATCH_MS) return;

    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled) return;
      void (async () => {
        try {
          const latest = await rereadRef.current();
          if (cancelled || !latest) return;
          adoptRef.current(latest);
        } catch {
          // A failed re-read leaves the last server answer exactly as it was
          // stated. Nothing here is judged locally, and nothing is invented: the
          // next read, or the next wake for a newer answer, is what changes it.
        }
      })();
    }, waitMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [expiresAt, reservationStatus, reservationExpired]);
}
