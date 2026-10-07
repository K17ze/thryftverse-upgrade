'use client';

import { useEffect, useState } from 'react';
import { useNowTick } from '@/lib/hooks/auction-queries';
import { Icon } from '@/components/ui/Icon';

/**
 * Shared offer-expiry countdown — quiet meta text that ticks while the
 * offer is live and lands on "Expired" at the deadline.
 *
 * Text grammar mirrors `orders/OfferRow`'s time-left formatter so the
 * inbox card, the offers list, and the confirmation sheet all read the
 * same. The accessibility contract mirrors `AuctionCountdownClock`: the
 * visible countdown is `aria-hidden` and a polite live region announces
 * the remaining time at minute granularity — the region's text only
 * re-renders when the announced value changes, so the idle tick never
 * spams assistive tech.
 *
 * Self-ticks at 30s (matching the offers list cadence) unless a parent
 * supplies `nowMs` from a shared clock. `defer` carries the
 * hydration-sensitive pattern: render a stable idle slot until mounted
 * so server and first client paint match.
 *
 * `null`/`undefined` `expiresAt` (fixture offers often carry no expiry —
 * `ListingOfferSummary` widens it) renders nothing.
 */
export function OfferExpiryText({
  expiresAt,
  nowMs,
  defer = true,
}: {
  expiresAt?: string | null;
  /** Optional shared clock; the component self-ticks when omitted. */
  nowMs?: number;
  /** Postpone the first read to effect-time so the server render is stable. */
  defer?: boolean;
}) {
  const tickNow = useNowTick(30_000);
  const now = nowMs ?? tickNow;
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const effectiveNow = defer && !mounted ? null : now;

  const ms = expiresAt ? Date.parse(expiresAt) - (effectiveNow ?? 0) : NaN;
  const expired = expiresAt != null && effectiveNow != null && ms <= 0;
  const label =
    !expiresAt || effectiveNow == null
      ? null
      : expired
        ? 'Expired'
        : formatOfferTimeLeft(ms);
  const announcement = announcementFor(expiresAt ?? null, effectiveNow);

  if (!expiresAt) return null;

  // Same tone thresholds as the offers list (OfferRow.expiryToneClass):
  // quiet ink through the window, warning under 12h, danger under 1h.
  const toneClass = !Number.isFinite(ms) || ms <= 0
    ? 'font-medium text-text-muted'
    : ms <= 3_600_000
      ? 'text-danger-text'
      : ms <= 12 * 3_600_000
        ? 'text-warning-text'
        : 'text-text-muted';

  return (
    <span className={['tnum text-caption', toneClass].join(' ')}>
      <span aria-hidden="true" className="inline-flex items-center gap-1">
        <Icon name="clock" size={11} />
        {label ?? '…'}
      </span>
      {/* Polite, coarsely-grained — only re-renders when the announced
          value changes (minute granularity or the "Expired" transition). */}
      <span role="timer" className="sr-only" aria-live="polite">
        {announcement}
      </span>
    </span>
  );
}

/** Same grammar as `orders/OfferRow.formatTimeLeft` (minute/hour/day
 *  rungs) — kept identical so the inbox card, confirm sheet and offers
 *  list all read the same deadline the same way. */
export function formatOfferTimeLeft(ms: number): string {
  if (ms <= 0) return 'Expired';
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return `${Math.max(1, minutes)}m left`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h ${minutes % 60}m left`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h left`;
}

function announcementFor(expiresAt: string | null, nowMs: number | null): string {
  if (!expiresAt || nowMs == null) return '';
  const ms = Date.parse(expiresAt) - nowMs;
  if (ms <= 0) return 'Offer expired';
  const mins = Math.ceil(ms / 60_000);
  if (mins < 60) return `Offer expires in ${mins} minute${mins === 1 ? '' : 's'}`;
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  if (rem === 0) return `Offer expires in ${hours} hour${hours === 1 ? '' : 's'}`;
  return `Offer expires in ${hours} hour${hours === 1 ? '' : 's'} ${rem} minutes`;
}
