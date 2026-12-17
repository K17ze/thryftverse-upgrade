import React from 'react';
import { AppState, AppStateStatus } from 'react-native';
import {
  resolveAuctionStatus,
  type AuctionTerminalReason as DomainAuctionTerminalReason,
  type ResolvedAuctionStatus,
} from '../../../packages/domain/auctionStatus';
import { resolveAuctionClockEndedCopy } from '../utils/auctionCopyResolution';
import { setServerClockOffset } from '../lib/serverClockOffset';

/**
 * What a lot's state is called. This is not a local vocabulary: it is the API's
 * `CanonicalLifecycle` (backend/api/src/lib/auctionClock.ts), re-exported so no screen
 * can name a state the resolver cannot produce. `unknown` is the fail-closed answer for
 * a payload that named nothing the vocabulary has and whose instants cannot say either;
 * every consumer in the department has a default branch for it, so it reaches the UI as
 * no state word rather than as a word that happens to be close.
 * (packages/domain/auctionStatus.js, pinned to the resolver by auctionStatus.test.cjs.)
 */
export type AuctionEffectiveState = ResolvedAuctionStatus;

/**
 * Why an auction is over. This was a local union, and it had drifted: `second_chance`
 * is the resolver's `second_chance_offered` under another spelling,
 * `seller_accepted_below_reserve` is an event type (routes/auctions.ts:2127), and
 * `seller_cancelled` is a bid-retraction reason (lib/auctionProxyBidding.ts:262). None
 * of the last two is a terminal reason for a lot, and a type that admits them lets a
 * card describe an auction by something that never happened to it.
 */
export type AuctionTerminalReason = DomainAuctionTerminalReason;

export interface AuctionTimingInput {
  startsAt: string;
  endsAt: string;
  cancelledAt?: string | null;
  settledAt?: string | null;
  /** Whether the row has a winner — the mask-proof fact; `winnerBidderId`
   *  is entitlement-masked (raw for the winner/seller only), so the
   *  ended-with-winner fallback reads this flag. */
  hasWinner?: boolean | null;
  winnerBidderId?: string | null;
  lifecycle?: string;
  terminalReason?: string | null;
}

export interface AuctionTimingOutput {
  effectiveState: AuctionEffectiveState;
  terminalReason: AuctionTerminalReason;
  msToStart: number;
  msToEnd: number;
  progress: number;
}

/**
 * The state a lot is in, and the countdown that state licenses.
 *
 * The state is not derived here. This function used to re-derive it from a payload the
 * API had already resolved, with its own chain that had drifted from the authority's:
 * `lifecycle` was cast straight into a union (`input.lifecycle as AuctionEffectiveState`)
 * with only `'upcoming'` and `'live'` excluded, so any spelling the resolver normalises
 * away reached a card as a state no `switch` in the department handles, typed as though
 * it were valid; and a `terminalReason` from the wire was re-emitted whatever it named,
 * which is how a live lot could be described as having had a second chance. Both
 * questions now go to `resolveAuctionStatus`, which holds the resolver's precedence and
 * its state→reason pairing, and treats the API's own answer as the authority it is.
 *
 * The arithmetic is separate on purpose: the API's answer says what happened, the clock
 * says how much of it is left, and the app keeps counting between the two reads it makes
 * of `serverNow`. An unusable schedule yields a finite zero, not `NaN` — `Math.max(0,
 * NaN)` is `NaN`, and a corrupt schedule used to reach `formatCountdown` through it and
 * render `NaN:NaN:NaN` in the middle of a card. The API answers the same condition by
 * throwing `AUCTION_SCHEDULE_INVALID`; a render boundary cannot throw, so it shows
 * nothing rather than a number that isn't one.
 */
export function resolveAuctionTiming(
  input: AuctionTimingInput,
  serverNowMs: number
): AuctionTimingOutput {
  const resolved = resolveAuctionStatus({
    cancelledAt: input.cancelledAt ?? null,
    settledAt: input.settledAt ?? null,
    hasWinner: input.hasWinner ?? null,
    winnerBidderId: input.winnerBidderId ?? null,
    declaredStatus: input.lifecycle ?? null,
    terminalReason: input.terminalReason ?? null,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    nowMs: serverNowMs,
  });

  const startsAtMs = instantMs(input.startsAt);
  const endsAtMs = instantMs(input.endsAt);
  if (!Number.isFinite(startsAtMs) || !Number.isFinite(endsAtMs) || endsAtMs <= startsAtMs) {
    return {
      effectiveState: resolved.status,
      terminalReason: resolved.terminalReason,
      msToStart: 0,
      msToEnd: 0,
      progress: 0,
    };
  }

  const msToStart = Math.max(0, startsAtMs - serverNowMs);
  const msToEnd = Math.max(0, endsAtMs - serverNowMs);

  const totalDuration = endsAtMs - startsAtMs;
  const elapsed = serverNowMs - startsAtMs;
  const progress = totalDuration > 0
    ? Math.min(1, Math.max(0, elapsed / totalDuration))
    : 0;

  return { effectiveState: resolved.status, terminalReason: resolved.terminalReason, msToStart, msToEnd, progress };
}

function instantMs(value: string | null | undefined): number {
  if (typeof value !== 'string' || value.trim() === '') return NaN;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : NaN;
}

/**
 * The detail dock's ticking clock. Its seconds precision is a deliberate information design, not a
 * more accurate version of a coarse "3h 42m left" line, and it stays the dock's own. What it must
 * not do is spell the word for having finished in its own language: a clock that ran out prints the
 * same entry the card that opened it prints.
 */
export function formatCountdown(ms: number): string {
  if (ms <= 0) return resolveAuctionClockEndedCopy();
  const totalSeconds = Math.floor(ms / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600).toString().padStart(2, '0');
  const minutes = Math.floor((totalSeconds % 3600) / 60).toString().padStart(2, '0');
  const seconds = (totalSeconds % 60).toString().padStart(2, '0');
  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  return `${hours}:${minutes}:${seconds}`;
}

// ── Resync lifecycle: idle → needsResync → refreshing → succeeded | failed ──

export interface ServerClockResult {
  serverNowMs: number;
  offsetMs: number;
  resync: (serverNow: string) => void;
  needsResync: boolean;
  resyncFailed: boolean;
  markResyncFailed: () => void;
  clearResyncFailed: () => void;
}

export function useServerClock(initialServerNow: string | null): ServerClockResult {
  const [offsetMs, setOffsetMs] = React.useState(0);
  const [needsResync, setNeedsResync] = React.useState(false);
  const [resyncFailed, setResyncFailed] = React.useState(false);
  const offsetRef = React.useRef(0);
  const lastSyncRef = React.useRef(0);

  const computeOffset = React.useCallback((serverNow: string) => {
    const serverMs = new Date(serverNow).getTime();
    if (!Number.isFinite(serverMs)) return;
    const deviceMs = Date.now();
    const newOffset = serverMs - deviceMs;
    offsetRef.current = newOffset;
    setOffsetMs(newOffset);
    lastSyncRef.current = deviceMs;
    setNeedsResync(false);
    setResyncFailed(false);
    // Publish the measured skew: surfaces with no stamp of their own (the
    // chat offer card) count against the server's time with the latest
    // observation instead of the handset's. Unparseable stamps return above
    // and never publish — the last good observation survives a bad read.
    setServerClockOffset(newOffset);
  }, []);

  React.useEffect(() => {
    if (initialServerNow) {
      computeOffset(initialServerNow);
    }
  }, [initialServerNow, computeOffset]);

  React.useEffect(() => {
    const handleAppStateChange = (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        const elapsed = Date.now() - lastSyncRef.current;
        if (elapsed > 30_000) {
          setNeedsResync(true);
        }
      }
    };
    const subscription = AppState.addEventListener('change', handleAppStateChange);
    return () => subscription.remove();
  }, []);

  const resync = React.useCallback((serverNow: string) => {
    computeOffset(serverNow);
  }, [computeOffset]);

  const markResyncFailed = React.useCallback(() => {
    setNeedsResync(false);
    setResyncFailed(true);
  }, []);

  const clearResyncFailed = React.useCallback(() => {
    setResyncFailed(false);
  }, []);

  const serverNowMs = Date.now() + offsetRef.current;

  return { serverNowMs, offsetMs, resync, needsResync, resyncFailed, markResyncFailed, clearResyncFailed };
}

// ── PASS 5: Bucketed clocks — second precision for final minutes, minute otherwise ──

export interface BucketedClockResult extends ServerClockResult {
  secondClock: number;
  minuteClock: number;
}

export function useBucketedServerClock(initialServerNow: string | null): BucketedClockResult {
  const clock = useServerClock(initialServerNow);
  const offsetRef = React.useRef(0);
  const [secondClock, setSecondClock] = React.useState(() => Date.now() + clock.offsetMs);
  const [minuteClock, setMinuteClock] = React.useState(() => {
    const now = Date.now() + clock.offsetMs;
    return now - (now % 60_000);
  });

  React.useEffect(() => {
    offsetRef.current = clock.offsetMs;
    const now = Date.now() + clock.offsetMs;
    setSecondClock(now);
    setMinuteClock(now - (now % 60_000));
  }, [clock.offsetMs]);

  React.useEffect(() => {
    const intervalId = setInterval(() => {
      const now = Date.now() + offsetRef.current;
      setSecondClock(now);
      setMinuteClock((prev) => {
        const floored = now - (now % 60_000);
        return floored !== prev ? floored : prev;
      });
    }, 1000);
    return () => clearInterval(intervalId);
  }, []);

  return { ...clock, secondClock, minuteClock };
}
