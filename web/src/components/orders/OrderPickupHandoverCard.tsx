'use client';

/**
 * OrderPickupHandoverCard — the local-pickup handover seam on the order
 * detail (eBay secure-local-pickup grammar, OBSERVED via REA on eBay Android
 * 6.279.0.1: BuyerShowCodeActivity / SellerValidateCodeActivity).
 *
 *   Buyer, order paid   → the code, shown large, with what it is for.
 *   Buyer, confirmed    → the quiet fact that the handover happened.
 *   Seller, order paid  → one action: type the code the buyer shows and
 *                         confirm. Wrong code states the mismatch; nothing
 *                         here can mark an order handed over without the
 *                         code matching server-side.
 *   Seller, confirmed   → the confirmation timestamp.
 *
 * Fail-closed: the card renders ONLY for a pickup-eligible order (the
 * backend answers 409 NOT_A_PICKUP_ORDER otherwise and this self-hides),
 * only in live mode, and a load failure hides the card rather than showing
 * a control that cannot work. The main order flow never depends on it.
 */

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { useToast } from '@/components/ui/Toast';
import { DATA_MODE } from '@/lib/api/client';
import { ApiRequestError, parseApiError } from '@/lib/api/http';
import * as commerceService from '@/lib/api/services/commerce';
import { formatDate } from '@/lib/utils/format';

interface OrderPickupHandoverCardProps {
  orderId: string;
  isBuyer: boolean;
  /** Terminal/cancelled statuses hide the card — there is no handover to do. */
  hidden: boolean;
  /** Fires after a successful confirmation so the page refetches the order. */
  onConfirmed?: () => void;
}

export function OrderPickupHandoverCard({
  orderId,
  isBuyer,
  hidden,
  onConfirmed,
}: OrderPickupHandoverCardProps) {
  const qc = useQueryClient();
  const { show } = useToast();
  const [codeInput, setCodeInput] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['order-pickup-handover', orderId],
    queryFn: ({ signal }) => commerceService.fetchPickupHandover(orderId, signal),
    enabled: DATA_MODE === 'live' && !hidden,
    retry: false,
  });

  const state = query.data;

  // Nothing to say: not a pickup order (409 → null), still loading, or the
  // read failed. The card is supplemental chrome — absence is honest.
  if (hidden || !state) return null;

  const confirmed = Boolean(state.confirmedAt);
  const awaiting = state.status === 'paid';
  // An unpaid order has not ENTERED the collection stage — the code is
  // issued once the order is paid. Saying it "left the stage" or that the
  // "window has closed" would misstate the order's actual position.
  const unpaid = state.status === 'created';

  const confirm = async () => {
    const code = codeInput.trim();
    if (!code || confirming) return;
    setConfirming(true);
    setFailure(null);
    try {
      await commerceService.confirmPickupHandover(orderId, code);
      show('Handover confirmed — the order is complete.', 'success');
      setCodeInput('');
      qc.invalidateQueries({ queryKey: ['order-pickup-handover', orderId] });
      onConfirmed?.();
    } catch (error) {
      // Unknown-outcome discipline: a dropped response is not a success.
      // The server re-answers the mismatch honestly; a network failure keeps
      // the input so the seller can retry the same code.
      if (error instanceof ApiRequestError && error.status === 422) {
        const details = error.details as { error?: string } | undefined;
        setFailure(details?.error ?? 'That code does not match the buyer’s pickup code');
      } else {
        setFailure(parseApiError(error, 'The confirmation could not be sent. Check your connection and try again.').message);
      }
    } finally {
      setConfirming(false);
    }
  };

  return (
    <div className="mt-4 rounded-lg border border-border bg-surface p-4">
      <div className="flex items-center gap-2">
        <Icon name="box" size={18} className="shrink-0 text-text-secondary" />
        <h2 className="text-item-title font-semibold text-text-primary">Local pickup</h2>
      </div>

      {/* Confirmed — the quiet fact, both sides. */}
      {confirmed ? (
        <p className="mt-2 text-caption text-text-secondary">
          Handed over in person{state.confirmedAt ? ` on ${formatDate(state.confirmedAt)}` : ''} — the order is complete.
        </p>
      ) : isBuyer ? (
        unpaid ? (
          <p className="mt-2 text-caption text-text-secondary">
            Your pickup code is issued once the order is paid.
          </p>
        ) : awaiting ? (
          state.code ? (
            <div className="mt-3">
              <p className="text-caption text-text-secondary">
                Show this code to the seller when you collect — they type it to confirm the handover.
              </p>
              <p className="tnum mt-2 select-all text-2xl font-semibold tracking-[0.2em] text-text-primary">
                {state.code}
              </p>
            </div>
          ) : (
            // Issuance happens on this very read, so a missing code here is
            // an issuance failure, not a "seller not ready" state — the
            // honest instruction is to try again, never a fabricated cause.
            <p className="mt-2 text-caption text-text-secondary">
              Your pickup code appears here — if it does not, try again.
            </p>
          )
        ) : (
          <p className="mt-2 text-caption text-text-secondary">
            This order has left the collection stage — no pickup code is needed.
          </p>
        )
      ) : awaiting ? (
        <div className="mt-3">
          <p className="text-caption text-text-secondary">
            When you hand the item over in person, type the code the buyer shows you to complete the order.
          </p>
          <div className="mt-3 flex items-start gap-2">
            <input
              value={codeInput}
              onChange={(event) => setCodeInput(event.target.value.toUpperCase())}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void confirm();
              }}
              placeholder="Buyer’s code"
              aria-label="Buyer’s pickup code"
              autoComplete="off"
              spellCheck={false}
              className="tnum h-11 w-44 rounded-md border border-border bg-surface px-3 text-body uppercase tracking-[0.2em] text-text-primary placeholder:tracking-normal placeholder:text-text-muted focus:border-brand focus:outline-none"
            />
            <Button
              variant="primary"
              size="md"
              disabled={codeInput.trim().length < 4 || confirming}
              onClick={() => void confirm()}
            >
              {confirming ? 'Confirming…' : 'Confirm handover'}
            </Button>
          </div>
          {failure ? (
            <p className="mt-2 flex items-center gap-1.5 text-caption text-danger-text">
              <Icon name="alert" size={14} />
              {failure}
            </p>
          ) : null}
        </div>
      ) : unpaid ? (
        <p className="mt-2 text-caption text-text-secondary">
          The pickup window opens once the buyer pays.
        </p>
      ) : (
        <p className="mt-2 text-caption text-text-secondary">
          This order has moved on — the handover window has closed.
        </p>
      )}
    </div>
  );
}