'use client';

/**
 * UnknownOutcomeState — the canonical "we're not sure that went through"
 * surface for money writes whose response was lost in flight.
 *
 * A mutation that fails ambiguously (network drop mid-flight, timeout
 * after the server committed, 5xx) is NOT a failure — it is an unknown
 * outcome, and rendering a generic error lies twice over: it implies the
 * action didn't happen when it may have, and it invites a blind retry on
 * a write that may already be recorded. The honest state is this one:
 * calm copy that names the ambiguity, and a recovery that is a READ —
 * 'Check status' re-fetches the entity the write touched. Every covered
 * workflow already sends an idempotency key, so a replayed write is a
 * server-side no-op and the read answers what actually happened.
 *
 * Reference pattern: StateGate's CenteredState (flat canvas, single icon,
 * type-driven hierarchy, role="status" — unknown is not an alert).
 */
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { parseApiError } from '@/lib/api/http';

/**
 * The distinguishing signal for 'unknown' vs 'failed': the failure gave
 * no server verdict, so the request may have committed before the
 * response was lost. Mirrors the service-layer `isAmbiguousFailure`
 * (payouts.ts, auctions.ts): a transport failure or a 5xx is ambiguous;
 * a 4xx verdict is definitive, and `OFFLINE_WRITE_NOT_SUBMITTED` is the
 * client-side guard that blocked the write before it left — provably
 * not committed, so a plain failure. Where the request's fate is truly
 * indistinguishable, unknown-outcome IS the honest state.
 */
export function isOutcomeAmbiguous(error: unknown): boolean {
  const parsed = parseApiError(error);
  if (parsed.code === 'OFFLINE_WRITE_NOT_SUBMITTED') return false;
  return (
    parsed.isNetworkError ||
    (parsed.status !== undefined && parsed.status >= 500)
  );
}

export interface UnknownOutcomeStateProps {
  /** Honest copy naming what may have happened and where it can be
   *  verified — e.g. "Your bid may have been placed. Check My Bids
   *  before bidding again." */
  body: string;
  /** Re-query the entity the write touched (safe — the write replays
   *  server-side as a no-op under its idempotency key). Optional only so
   *  surfaces whose prop is optional compile; every reachable 'unknown'
   *  path supplies one. */
  onCheckStatus?: () => void;
  /** True while the status read is in flight. */
  checking?: boolean;
  /** Recovery action label — defaults to "Check status". */
  checkLabel?: string;
  /** Optional secondary exit — returns to the composer; never a blind
   *  retry. */
  onDismiss?: () => void;
  dismissLabel?: string;
  /** Compact fits the state inside a sheet or rail; default fills a
   *  surface. */
  compact?: boolean;
}

export function UnknownOutcomeState({
  body,
  onCheckStatus,
  checking = false,
  checkLabel = 'Check status',
  onDismiss,
  dismissLabel = 'Back',
  compact = false,
}: UnknownOutcomeStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex flex-col items-center px-6 text-center ${
        compact ? 'py-8' : 'py-16'
      }`}
    >
      <Icon
        name="warning"
        size={compact ? 22 : 32}
        className={`${compact ? 'mb-3' : 'mb-4'} text-warning-text`}
      />
      <h2
        className={`${
          compact ? 'text-body-emphasis' : 'text-section-title'
        } font-semibold text-text-primary`}
      >
        We&apos;re not sure that went through
      </h2>
      <p className="mt-1.5 max-w-copy text-body text-text-secondary">{body}</p>
      <div className={`mt-5 flex items-center gap-2 ${compact ? 'flex-col' : ''}`}>
        {onCheckStatus ? (
          <Button
            variant="secondary"
            size={compact ? 'sm' : 'md'}
            fullWidth={compact}
            onClick={onCheckStatus}
            disabled={checking}
            aria-busy={checking || undefined}
          >
            {checking ? 'Checking…' : checkLabel}
          </Button>
        ) : null}
        {onDismiss ? (
          <Button
            variant="quiet"
            size={compact ? 'sm' : 'md'}
            fullWidth={compact}
            onClick={onDismiss}
          >
            {dismissLabel}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
