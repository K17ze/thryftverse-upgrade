/**
 * Distribution status display vocabulary — the co-own surfaces' bridge
 * between the backend's status column and the words/states the UI may show.
 *
 * The status vocabulary is fixed by the database
 * (`coown_distributions_status_check`, migration 279) and normalised through
 * `packages/domain/coownDistributionLedger` — the same module the distribution
 * history ledger uses. Two surfaces previously tested the raw column string
 * themselves (the ownership section's settled/paid chip and the detail
 * screen's calendar-entry mapping), which let a phantom 'paid' synonym read
 * as settled and let an unknown status fall through to a guessed state.
 * Both now resolve through this module: a status the product has no word for
 * is not given one, and never renders as a guessed settled/paid state.
 */
import {
  normaliseDistributionStatus,
  type CanonicalDistributionStatus,
} from '../../../../../packages/domain/coownDistributionLedger';
import type { CoOwnDistributionCalendarEntry } from '../CoOwnDistributionCalendar';

/**
 * The word each canonical status renders as. Every key is one the coOwn
 * catalogue already ships in every locale — no new copy. The domain module's
 * own `DISTRIBUTION_STATUS_LABEL_KEYS` points `scheduled` at
 * `distributions.statuses.scheduled`, a key the catalogue does not ship; the
 * ownership namespace's `ownership.distStatus.scheduled` does, so the two
 * scheduled words stay one fact. The reversed/reinvested/retained words are
 * the distribution history's own keys.
 */
export const DISTRIBUTION_STATUS_LABEL_KEYS: Record<CanonicalDistributionStatus, string> = {
  settled: 'ownership.distStatus.settled',
  scheduled: 'ownership.distStatus.scheduled',
  pending: 'ownership.distStatus.pending',
  reversed: 'distributions.summary.reversed',
  reinvested: 'distributions.statuses.reinvested',
  reinvest_failed: 'distributions.statuses.reinvestFailed',
  retained_cash: 'distributions.statuses.retainedCash',
};

/**
 * The label key for a canonical status, or null for anything outside the
 * canonical set. A null is not a failed lookup to paper over: the surface
 * renders its honest unavailable state instead of a word invented from the
 * column value (the pattern `DistributionHistoryScreen` already follows).
 */
export function distributionStatusLabelKey(status: unknown): string | null {
  const canonical = normaliseDistributionStatus(status);
  return canonical ? DISTRIBUTION_STATUS_LABEL_KEYS[canonical] : null;
}

/**
 * The calendar entry's union expresses schedule states, completion states and
 * the two terminal dead-lettered states. The canonical statuses map directly;
 * `reinvested` is a completed payout — it settled as units, and the backend's
 * income ledger counts it as received — so it maps to 'settled'.
 * `reinvest_failed` and `retained_cash` map to themselves: they are terminal
 * rows whose canonical words ("Reinvest failed", "Retained as cash") say what
 * happened. Folding them into 'pending' implied payment was forthcoming for
 * money that was never going to be paid as a distribution.
 * Any status outside the canonical set — including the legacy 'paid' synonym —
 * falls to 'pending': declared but not credited. Never a settled/paid claim —
 * a distribution the product cannot name must not render as money that
 * arrived.
 */
export function mapDistributionStatusForCalendar(
  status: string,
): CoOwnDistributionCalendarEntry['status'] {
  const canonical = normaliseDistributionStatus(status);
  if (canonical === 'scheduled' || canonical === 'pending'
    || canonical === 'settled' || canonical === 'reversed'
    || canonical === 'reinvest_failed' || canonical === 'retained_cash') {
    return canonical;
  }
  return canonical === 'reinvested' ? 'settled' : 'pending';
}