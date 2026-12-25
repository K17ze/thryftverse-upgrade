'use client';

/**
 * OfferConfirmSheet — the confirmation ceremony every money/exit verb on
 * /offers passes through. Port of the native OffersScreen's
 * ConfirmationSheet: amount, item and consequence copy are stated before
 * the mutation fires, and the sheet locks while the write is in flight so
 * the request can't double-fire or be dismissed mid-flight.
 *
 * Copy is role-aware, matching the same authorship rules OfferRow
 * resolves its labels by:
 *   - accept creates the order — the copy states the charge, never just
 *     "are you sure";
 *   - a seller declining their OWN standing counter reads as a
 *     withdrawal, never a rejection;
 *   - cancel is the buyer's exit — withdrawing their own offer, or
 *     collapsing the negotiation against a seller's standing counter.
 */

import { Sheet } from '@/components/ui/Sheet';
import { Button } from '@/components/ui/Button';
import { chipClass } from '@/components/ui/Chip';
import { DATA_MODE } from '@/lib/api/client';
import type { CommerceOffer } from '@/lib/data/fixtures-commerce';
import type { OfferRowAction } from '@/components/orders/OfferRow';
import { OfferExpiryText } from '@/components/offers/OfferExpiryText';
import { formatPrice } from '@/lib/utils/format';

/** Counter opens its own composer — the sheet covers the three writes
 *  that mutate the standing offer in place. */
export type OfferConfirmAction = Exclude<OfferRowAction, 'counter'>;

export interface OfferConfirm {
  offer: CommerceOffer;
  action: OfferConfirmAction;
}

interface OfferConfirmSheetProps {
  /** The pending confirmation — null closes the sheet. */
  confirm: OfferConfirm | null;
  viewerId: string;
  /** Resolved listing title — the consequence copy names the item. */
  listingTitle?: string;
  /** True while the confirmed write is in flight. */
  busy?: boolean;
  /**
   * Optional selectable decline reasons — rendered as the web's canonical
   * chip grammar ONLY on the decline confirmation, so the accept/cancel
   * ceremony is byte-identical to before. Selection is optional; the
   * confirmed write fires with or without one.
   */
  reasons?: Array<{ value: string; label: string }>;
  selectedReason?: string | null;
  onSelectReason?: (value: string) => void;
  /** Accessible name for the reason group. */
  reasonsLabel?: string;
  onConfirm: () => void;
  onClose: () => void;
}

function copyFor(
  confirm: OfferConfirm,
  viewerId: string,
): { title: string; body: string; action: string } {
  const { offer, action } = confirm;
  const amount = formatPrice(offer.amount);
  const ownMove = offer.offeredByUserId === viewerId;
  const isSeller = offer.sellerId === viewerId;
  if (action === 'accept') {
    return {
      title: `Accept ${amount}?`,
      // The accept POST creates the order server-side — first accept wins
      // and sibling pending offers on the listing are declined. Live mode
      // puts the order in 'created' with a 30-minute payment hold
      // (OFFER_CHECKOUT_RESERVATION_MINUTES, backend/lib/offerAcceptance.ts)
      // — nothing is charged at accept. Fixture captures on accept, so the
      // consequence copy stays honest to each mode rather than promising a
      // binding pay-on-accept contract that doesn't exist yet.
      body:
        DATA_MODE === 'live'
          ? isSeller
            ? 'The order is created and the item is held — the buyer has 30 minutes to complete payment. Other pending offers on the listing are declined.'
            : 'The order is created and the item is held for you — complete payment within 30 minutes to make it yours.'
          : isSeller
            ? 'The buyer is charged and the order is created — the listing is marked sold and other pending offers on it are declined.'
            : 'Your payment method is charged and the order is created — the item is yours once payment settles.',
      action: 'Accept offer',
    };
  }
  if (action === 'decline') {
    return ownMove
      ? {
          title: `Withdraw your counter of ${amount}?`,
          body: 'Your counter-offer is closed — the negotiation ends and the buyer can send a new offer.',
          action: 'Withdraw counter',
        }
      : {
          title: `Decline ${amount}?`,
          body: 'The offer is closed and the negotiation ends — the buyer can send a new offer.',
          action: 'Decline offer',
        };
  }
  return ownMove
    ? {
        title: `Cancel your offer of ${amount}?`,
        body: 'Your offer is withdrawn — you can send a new one while the listing is available.',
        action: 'Cancel offer',
      }
    : {
        title: `Cancel ${amount}?`,
        body: 'The offer is cancelled and the negotiation ends — no order is created.',
        action: 'Cancel offer',
      };
}

export function OfferConfirmSheet({
  confirm,
  viewerId,
  listingTitle,
  busy = false,
  reasons,
  selectedReason,
  onSelectReason,
  reasonsLabel,
  onConfirm,
  onClose,
}: OfferConfirmSheetProps) {
  const copy = confirm ? copyFor(confirm, viewerId) : null;
  return (
    <Sheet
      open={confirm != null}
      onClose={busy ? () => {} : onClose}
      title={copy?.title}
      ariaLabel="Confirm offer action"
      maxWidth={400}
    >
      <div className="px-5 py-5">
        {confirm && copy ? (
          <>
            <p className="clamp-2 text-body font-medium text-text-primary">
              {listingTitle ?? 'This item'}
            </p>
            {/* The deadline that applies to this move — same countdown
                grammar as the row the action came from. */}
            {confirm.offer.expiresAt &&
            (confirm.offer.status === 'pending' || confirm.offer.status === 'countered') ? (
              <div className="mt-1.5">
                <OfferExpiryText expiresAt={confirm.offer.expiresAt} />
              </div>
            ) : null}
            <p className="mt-2 text-body text-text-secondary">{copy.body}</p>
            {/* The optional decline reason — the web's chip grammar, the same
                system every other filter/chip surface draws. Decline only;
                the buyer who did not set it is the one it serves. */}
            {confirm.action === 'decline' && reasons && reasons.length > 0 ? (
              <div className="mt-4" role="group" aria-label={reasonsLabel}>
                <div className="flex flex-wrap gap-2">
                  {reasons.map((reason) => {
                    const selected = selectedReason === reason.value;
                    return (
                      <button
                        key={reason.value}
                        type="button"
                        onClick={() => onSelectReason?.(reason.value)}
                        aria-pressed={selected}
                        disabled={busy}
                        className={chipClass(selected, 'disabled:opacity-60')}
                      >
                        {reason.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
            {/* Busy state is a state change a non-sighted reader needs —
                the sheet also refuses to close while the write flies. */}
            <p className="sr-only" role="status">
              {busy ? 'Working — please wait.' : ''}
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <Button
                variant="quiet"
                size="md"
                onClick={onClose}
                disabled={busy}
                aria-label="Cancel and close"
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="md"
                onClick={onConfirm}
                disabled={busy}
                aria-busy={busy}
                aria-label={`${copy.action} · ${formatPrice(confirm.offer.amount)} on ${listingTitle ?? 'this item'}`}
              >
                {copy.action}
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </Sheet>
  );
}
