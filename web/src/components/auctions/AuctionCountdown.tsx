'use client';

/**
 * Auction countdown lockups — a chip for cards, a two-line clock for the
 * detail rail. Tabular figures everywhere; the polite live region
 * updates at minute granularity so screen readers are not announced
 * every second alongside the visible clock.
 */

import { Icon } from '@/components/ui/Icon';
import { MediaBadge } from '@/components/ui/MediaBadge';
import type { AuctionLifecycle, CountdownUrgency } from '@/lib/contracts/auction';
import { resolveAuctionUrgencyBand } from '../../../../packages/domain/auctionStatus';

/** The escalation windows are the shared clock authority's (`packages/domain/auctionStatus.js`) — the
 *  same bands the app's rails, its countdown bar and the auction cards read. They used to be restated
 *  here with a comment promising they matched the other files; a promise is not a shared value. */

const CHIP_TONE: Record<CountdownUrgency, string> = {
  normal: 'text-scrim-text-primary',
  soon: 'text-scrim-warning',
  final: 'text-scrim-danger',
  ended: 'text-scrim-text-primary',
};

/** Card chip — "Ends in 2h 14m" / "Starts in 40m" / "Ended". A solid
 *  media scrim (`bg-overlay`), never glass: no blur, no border, no
 *  shadow — `drop-scrim` keeps the glyph and digits legible on media. */
export function AuctionCountdownChip({
  label,
  urgency,
}: {
  label: string;
  urgency: CountdownUrgency;
}) {
  return (
    <MediaBadge>
      <Icon name="clock" size={12} className="text-scrim-text-primary drop-scrim" />
      <span suppressHydrationWarning className={`tnum drop-scrim ${CHIP_TONE[urgency]}`}>
        {label}
      </span>
    </MediaBadge>
  );
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Colon-separated digits appropriate to the horizon — eBay grammar:
 *  a day-plus horizon states d/h (a per-second tick that far out is
 *  noise, not urgency); inside 24h the clock ticks h:mm:ss; inside the
 *  final hour it compresses to m:ss like the card chip. */
function colonCountdown(ms: number): string {
  if (ms <= 0) return '0:00';
  const totalSeconds = Math.floor(ms / 1000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  return `${minutes}:${pad(seconds)}`;
}

/** "Sun 9 Nov · 21:14" — the honest wall-clock anchor under the ticking
 *  line; buyers trust an auction they can put a real time on. */
function absoluteLabel(iso: string | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const date = d.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return `${date} · ${time}`;
}

/**
 * Detail clock — a two-line lockup in the transaction rail: the ticking
 * line plus the quiet absolute end ("Ends Sun 9 Nov · 21:14"). Escalation
 * is honest — plain ink while the run has room, warning under the hour,
 * danger only inside the final five minutes. The visible digits are
 * aria-hidden while the sr-only live region re-renders at whole-minute
 * granularity.
 *
 * `ms` derives from the ticking clock, so SSR and hydration can legitimately
 * land a second apart — `suppressHydrationWarning` (the ClientTime contract)
 * lets hydration patch the text node rather than remounting the lockup. The
 * absolute line is TZ-dependent for the same reason.
 */
export function AuctionCountdownClock({
  ms,
  lifecycle,
  endsAt,
  startsAt,
}: {
  ms: number;
  lifecycle: AuctionLifecycle;
  /** Wall-clock anchors for the secondary line. Live reads endsAt,
   *  upcoming reads startsAt, ended restates the close. */
  endsAt?: string;
  startsAt?: string;
}) {
  const ended = lifecycle === 'ended';
  const live = lifecycle === 'live';
  const band = resolveAuctionUrgencyBand(ms);
  const final = live && band === 'finalMinutes';
  const soon = live && band === 'endingSoon';
  const minutes = Math.max(1, Math.ceil(ms / 60_000));

  const at = absoluteLabel(lifecycle === 'upcoming' ? startsAt : endsAt);

  const tone = ended
    ? 'text-body font-semibold text-text-muted'
    : final
      ? 'tnum text-price-list font-bold text-danger-text'
      : soon
        ? 'tnum text-body font-semibold text-warning-text'
        : 'tnum text-body font-semibold text-text-primary';

  return (
    <div className="flex flex-col gap-0.5" role="timer">
      <span className="sr-only" aria-live="polite" suppressHydrationWarning>
        {ended ? 'Auction ended' : `${live ? 'Ends' : 'Starts'} in ${minutes}m`}
      </span>
      <span aria-hidden className={tone} suppressHydrationWarning>
        {ended ? 'Ended' : `${live ? 'Ends in' : 'Starts in'} ${colonCountdown(ms)}`}
      </span>
      {at != null ? (
        <span
          aria-hidden
          className="tnum text-meta text-text-muted"
          suppressHydrationWarning
        >
          {ended ? at : `${live ? 'Ends' : 'Starts'} ${at}`}
        </span>
      ) : null}
    </div>
  );
}
