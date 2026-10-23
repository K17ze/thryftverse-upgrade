'use client';

/**
 * lotDisplay — the lot engine's shared display helpers: the honest
 * auto-close countdown (scrim + light-surface tones) and the masked
 * bidder/winner handle. Used by the lot dock and the lot detail sheet —
 * one grammar, two surfaces.
 */

import { useEffect, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import type * as liveService from '@/lib/api/services/live';

/** The lot engine's fixed anti-snipe policy
 *  (backend/api/src/routes/liveLotEngine.ts:126–128 — not per-show
 *  configurable, so stating it is honest, not assumed): a bid inside the
 *  final 30s pushes closes_at out by 30s, at most 5 times. */
const LOT_SNIPE_WINDOW_MS = 30_000;
const LOT_SNIPE_STEP_S = 30;
const LOT_MAX_EXTENSIONS = 5;

/** Fallback mask for wires that predate the server's masked-handle
 *  projection — a real identity segment, never an invented handle. The
 *  current-lot projection now carries `bidderHandleMasked` (eBay grammar,
 *  `m***e`), which wins whenever it's present. */
export function maskedBidder(userId: string): string {
  return `bidder ${userId.slice(0, 4)}…`;
}

/** The leader/winner display handle — the server's masked handle when
 *  the wire carries it for that id, else the id-masked fallback. */
export function bidderLabel(lot: liveService.LiveLot, userId: string): string {
  return lot.highBidderId === userId && lot.bidderHandle
    ? lot.bidderHandle
    : maskedBidder(userId);
}

/** Honest close countdown — only rendered while the server has set an
 *  auto-close deadline. A host-closed lot shows no clock. The extension
 *  count is the lot engine's own number: once it lands, the clock admits
 *  the close already moved; at the cap it stops promising more time.
 *
 *  `tone` picks the palette: 'scrim' for the dock's over-video surface,
 *  'surface' inside a light sheet — same figures, theme-native ink. */
export function LotCountdown({
  closesAt,
  extensionCount,
  tone = 'scrim',
}: {
  closesAt: string;
  extensionCount: number;
  tone?: 'scrim' | 'surface';
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const leftMs = Date.parse(closesAt) - now;
  if (leftMs <= 0) return null;
  const total = Math.floor(leftMs / 1000);
  const mm = Math.floor(total / 60);
  const ss = String(total % 60).padStart(2, '0');
  const capReached = extensionCount >= LOT_MAX_EXTENSIONS;
  const sub = tone === 'scrim' ? 'text-scrim-text-secondary' : 'text-text-secondary';
  const danger = tone === 'scrim' ? 'text-scrim-danger' : 'text-danger-text';
  return (
    <span
      role="timer"
      aria-label={`Closes in ${mm}:${ss}. ${
        capReached
          ? 'The extension limit is reached — the lot ends on time.'
          : `Bids in the last ${LOT_SNIPE_WINDOW_MS / 1000} seconds extend the close by ${LOT_SNIPE_STEP_S} seconds.${
              extensionCount > 0
                ? ` Extension ${extensionCount} of ${LOT_MAX_EXTENSIONS} used.`
                : ''
            }`
      }`}
      className={`tnum inline-flex items-center gap-1 text-meta font-semibold ${
        leftMs < LOT_SNIPE_WINDOW_MS ? danger : sub
      }`}
    >
      <Icon name="clock" size={12} />
      {mm}:{ss}
      {extensionCount > 0 ? (
        <span
          aria-hidden
          className={`font-medium ${capReached ? danger : sub}`}
        >
          · {capReached ? 'final' : `ext ${extensionCount}/${LOT_MAX_EXTENSIONS}`}
        </span>
      ) : null}
    </span>
  );
}
