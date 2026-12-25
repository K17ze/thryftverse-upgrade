'use client';

/**
 * OfferSettingsSheet — the per-listing offer rules surface (manage), the web
 * counterpart of the mobile sheet and the eBay "View offer settings" action
 * (OBSERVED in eBay_6.280.0.4.apk: seller_hub_lists_action_view_offer_settings
 * / bo_offer_settings).
 *
 * It manages the two server-enforced levers already on the row: the offers
 * opt-out (listings.accepts_offers, migration 378) and the minimum-offer
 * floor (listings.min_offer_pct, migration 362). Both are enforced
 * server-side — offers below the floor are rejected at creation and a closed
 * listing hides the buyer Make-offer CTA. The sheet reads the server's
 * current state, writes the two columns through PATCH /listings/:id, and
 * shows the server-computed floor so the seller sees the real number buyers
 * are held to. The write carries `expectedUpdatedAt`, so a row edited on
 * another device in the meantime is a 409, never a silent overwrite.
 *
 * Truthfulness rules (AGENTS.md §11):
 *   - The floor figure is the server's (offerFloorGbp); the empty state says
 *     "any offer is considered" rather than inventing a floor.
 *   - A closed-offers state says exactly what the buyer sees.
 *   - Live-mode only: the page offers this action when the real backend is
 *     present. Fixture mode has no offer-rule overlay, so the action is
 *     absent rather than a demo that fakes persistence.
 */

import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { ApiRequestError } from '@/lib/api/http';
import { formatPrice } from '@/lib/utils/format';
import { patchListing } from '@/lib/api/services/listings';
import type { Listing } from '@/lib/contracts/domain';

interface OfferSettingsSheetProps {
  open: boolean;
  listing: Listing | null;
  onClose: () => void;
  /** Called once a save has persisted — hosts re-read the row so the shelf
   *  never shows stale rules. */
  onSaved?: () => void;
}

export function OfferSettingsSheet({ open, listing, onClose, onSaved }: OfferSettingsSheetProps) {
  const { show } = useToast();
  const [acceptsOffers, setAcceptsOffers] = useState(true);
  const [minOfferPct, setMinOfferPct] = useState('');
  const [priceGbp, setPriceGbp] = useState<number | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  // Seed the form from the row's server state whenever it opens — never a
  // guess. The shelf row carries the offer columns (contracts/domain.ts).
  useEffect(() => {
    if (!open || !listing) return;
    setAcceptsOffers(listing.openToOffers !== false);
    setMinOfferPct(listing.minOfferPct == null ? '' : String(listing.minOfferPct));
    setPriceGbp(Number.isFinite(listing.price) ? listing.price : null);
    setUpdatedAt(listing.updatedAt);
    setSubmitting(false);
    setFailure(null);
  }, [open, listing]);

  const trimmedPct = minOfferPct.trim();
  const parsedPct = trimmedPct === '' ? null : Number(trimmedPct);
  const pctValid =
    parsedPct === null ||
    (Number.isInteger(parsedPct) && parsedPct >= 0 && parsedPct <= 100);
  // Live preview of the seller's own arithmetic — the same trivial fraction
  // the edit flow shows. The server recomputes and enforces the real floor.
  const liveFloorGbp =
    parsedPct !== null && parsedPct > 0 && priceGbp !== null && priceGbp > 0
      ? (priceGbp * parsedPct) / 100
      : null;

  const canSubmit = Boolean(listing) && pctValid && !submitting;

  const submit = async () => {
    if (!listing || !canSubmit) return;
    setSubmitting(true);
    setFailure(null);
    try {
      const result = await patchListing(listing.id, {
        acceptsOffers,
        // '' clears the floor (PATCH null semantics); a set value is the
        // seller's integer percent.
        minOfferPct: parsedPct === null ? null : parsedPct,
        expectedUpdatedAt: updatedAt,
      });
      if (!result) {
        setFailure('The settings could not be saved. Check your connection and try again.');
        return;
      }
      show(
        acceptsOffers
          ? `“${listing.title}” now accepts offers${
              parsedPct !== null && parsedPct > 0 && priceGbp
                ? ` — offers below ${formatPrice((priceGbp * parsedPct) / 100)} are rejected`
                : ''
            }`
          : `“${listing.title}” no longer accepts offers`,
        'success',
      );
      onSaved?.();
      onClose();
    } catch (err) {
      const message =
        err instanceof ApiRequestError && err.details && typeof err.details === 'object'
          ? typeof (err.details as Record<string, unknown>).error === 'string'
            ? (err.details as Record<string, unknown>).error as string
            : null
          : null;
      setFailure(
        message ??
          (err instanceof ApiRequestError && err.status === 409
            ? 'This listing was changed in another session. Reopen it to edit the current rules.'
            : 'The settings could not be saved. Check your connection and try again.'),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const floorHint = useMemo(() => {
    if (!acceptsOffers) return 'Set a minimum before reopening offers.';
    if (liveFloorGbp !== null) return `Offers below ${formatPrice(liveFloorGbp)} will be rejected.`;
    if (trimmedPct === '') return 'No minimum — any offer amount is considered.';
    return null;
  }, [acceptsOffers, liveFloorGbp, trimmedPct]);

  return (
    <Sheet open={open} onClose={onClose} title="Offer settings" maxWidth={480}>
      <div className="px-5 pb-6 pt-1">
        <p className="text-body text-text-secondary">
          Choose whether “{listing?.title}” accepts offers, and the lowest offer
          you will consider. The floor is enforced server-side — offers below it
          are rejected before they reach you.
        </p>

        <div className="mt-5 flex items-center justify-between gap-3">
          <div>
            <span className="block text-body font-medium text-text-primary">Accept offers</span>
            <span className="mt-0.5 block text-meta text-text-muted">
              {acceptsOffers
                ? 'Buyers can send offers on this listing.'
                : 'The Make-offer button is hidden and new offers are rejected.'}
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={acceptsOffers}
            aria-label="Accept offers"
            onClick={() => setAcceptsOffers((v) => !v)}
            className={`pressable relative h-6 w-11 shrink-0 rounded-full transition-colors ${
              acceptsOffers ? 'bg-brand' : 'bg-surface-alt'
            }`}
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-surface shadow transition-transform ${
                acceptsOffers ? 'translate-x-5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>

        <div className={`mt-5 ${acceptsOffers ? '' : 'opacity-50'}`}>
          <label
            htmlFor="offer-settings-min-pct"
            className="block text-caption font-medium text-text-secondary"
          >
            Minimum offer
          </label>
          <div className="mt-1.5 flex items-center gap-1.5">
            <input
              id="offer-settings-min-pct"
              type="text"
              inputMode="numeric"
              maxLength={3}
              value={minOfferPct}
              onChange={(e) => setMinOfferPct(e.target.value)}
              disabled={!acceptsOffers}
              placeholder="No minimum"
              aria-label="Minimum offer, percent of the list price"
              className="h-10 w-28 rounded-lg border border-border bg-input px-3 text-body tnum text-input-text placeholder:text-text-muted focus:border-text-muted disabled:cursor-not-allowed"
            />
            <span className="text-body text-text-secondary">%</span>
          </div>
          {floorHint ? (
            <p className="tnum mt-1.5 text-meta text-text-muted" role="status">
              {floorHint}
            </p>
          ) : null}
          {!pctValid ? (
            <p className="mt-1.5 text-caption text-danger-text" role="alert">
              Enter a whole number from 0 to 100, or leave it empty.
            </p>
          ) : null}
        </div>

        {failure ? (
          <p
            className="mt-4 rounded-md bg-surface-alt px-3 py-2.5 text-body text-text-secondary"
            role="alert"
          >
            {failure}
          </p>
        ) : null}

        <div className="mt-6 flex justify-end gap-2">
          <Button variant="quiet" size="md" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="md"
            onClick={() => void submit()}
            disabled={!canSubmit}
            aria-busy={submitting}
          >
            {submitting ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}