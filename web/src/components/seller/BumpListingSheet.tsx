'use client';

/**
 * BumpListingSheet — the per-listing Bump entry (manage surface, migration
 * 423). The one-off counterpart of PromoteListingSheet: a single charged
 * action that puts the listing back at the top of the discovery feed for a
 * fixed window, carrying an honest "Bumped" marker for exactly that window.
 *
 * Truthfulness rules:
 *   - The fee table comes from the server (GET /listings/:id/bump →
 *     pricing). No hardcoded price, ever.
 *   - An active bump short-circuits honestly (expiry shown) before the
 *     action can double-charge.
 *   - 402 (insufficient balance) and 409 (already active) render the
 *     server's reason verbatim — never a generic failure.
 *   - Fixture mode has no real balance: the action disables with an honest
 *     note instead of faking a demo charge.
 */

import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Sheet } from '@/components/ui/Sheet';
import { useCreateListingBump, useListingBump } from '@/lib/hooks/seller-queries';
import { useToast } from '@/components/ui/Toast';
import { ApiRequestError } from '@/lib/api/http';
import { formatPrice } from '@/lib/utils/format';
import type { Listing } from '@/lib/contracts/domain';

interface BumpListingSheetProps {
  open: boolean;
  listing: Listing | null;
  onClose: () => void;
  /** Called after a successful charge — hosts that render bump state from a
   *  wire (the seller shelf) invalidate so the new state is honest immediately. */
  onCreated?: () => void;
}

type ServerFailure = {
  code: string | null;
  error: string | null;
  availableMinor?: number;
  requiredMinor?: number;
};

function failureFrom(err: unknown): ServerFailure {
  if (err instanceof ApiRequestError && err.details && typeof err.details === 'object') {
    const d = err.details as Record<string, unknown>;
    return {
      code: typeof d.code === 'string' ? d.code : null,
      error: typeof d.error === 'string' ? d.error : null,
      availableMinor: typeof d.availableMinor === 'number' ? d.availableMinor : undefined,
      requiredMinor: typeof d.requiredMinor === 'number' ? d.requiredMinor : undefined,
    };
  }
  return { code: null, error: null };
}

export function BumpListingSheet({ open, listing, onClose, onCreated }: BumpListingSheetProps) {
  const { show } = useToast();
  const bumpState = useListingBump(open && listing ? listing.id : null);
  const create = useCreateListingBump();
  const [duration, setDuration] = useState<1 | 3 | 7>(7);
  const [failure, setFailure] = useState<ServerFailure | null>(null);

  useEffect(() => {
    if (open) {
      setDuration(7);
      setFailure(null);
    }
  }, [open]);

  const pricing = bumpState.data?.pricing ?? [];
  const active = bumpState.data?.active ?? null;
  const selectedPrice = useMemo(
    () => pricing.find((p) => p.durationDays === duration) ?? null,
    [pricing, duration],
  );

  const canSubmit =
    Boolean(listing) &&
    !active &&
    selectedPrice !== null &&
    !create.isPending &&
    !bumpState.isLoading;

  const submit = () => {
    if (!listing || !canSubmit) return;
    setFailure(null);
    create.mutate(
      { listingId: listing.id, durationDays: duration },
      {
        onSuccess: () => {
          show(
            `“${listing.title}” bumped to the top of the feed for ${duration} ${duration === 1 ? 'day' : 'days'}`,
            'success',
          );
          onCreated?.();
          onClose();
        },
        onError: (err) => {
          const f = failureFrom(err);
          setFailure(f);
          if (f.code === 'INSUFFICIENT_BALANCE') {
            show(
              f.error ??
                'Your available balance cannot cover the bump fee. The bump was not created.',
              'error',
            );
          } else if (f.code === 'BUMP_ALREADY_ACTIVE') {
            show('This listing already has an active bump', 'error');
          } else {
            show(f.error ?? "Couldn't start the bump — try again", 'error');
          }
        },
      },
    );
  };

  const activeExpiry = active
    ? new Date(active.expiresAt).toLocaleString('en-GB', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  return (
    <Sheet open={open} onClose={onClose} title="Bump to the top" maxWidth={480}>
      <div className="px-5 pb-6 pt-1">
        <p className="text-body text-text-secondary">
          “{listing?.title}” goes back to the top of the discovery feed for a
          fixed window, with a “Bumped” marker buyers can see. The fee is
          debited once from your payable balance.
        </p>

        {active && activeExpiry ? (
          <p className="mt-4 rounded-md bg-surface-alt px-3 py-2.5 text-body text-text-secondary">
            This listing is already bumped until {activeExpiry}. The marker
            and the boost end together — bump again after it expires.
          </p>
        ) : pricing.length === 0 ? (
          <p className="mt-4 rounded-md bg-surface-alt px-3 py-2.5 text-body text-text-secondary">
            {bumpState.isLoading
              ? 'Loading the fee table…'
              : 'Bumping is a live-account action — your payable balance funds it.'}
          </p>
        ) : (
          <>
            <div className="mt-5">
              <span className="block text-caption font-medium text-text-secondary">
                How long should it stay on top?
              </span>
              <div
                className="mt-1.5 flex gap-1.5"
                role="group"
                aria-label="Bump duration"
              >
                {pricing.map((p) => (
                  <Chip
                    key={p.durationDays}
                    selected={duration === p.durationDays}
                    onClick={() => setDuration(p.durationDays)}
                  >
                    {p.durationDays} {p.durationDays === 1 ? 'day' : 'days'} ·{' '}
                    {formatPrice(p.priceMinor / 100)}
                  </Chip>
                ))}
              </div>
              {selectedPrice ? (
                <p className="tnum mt-1.5 text-meta text-text-muted">
                  One-off charge: {formatPrice(selectedPrice.priceMinor / 100)} —
                  no daily fee, no auto-renew.
                </p>
              ) : null}
            </div>

            {failure?.code === 'INSUFFICIENT_BALANCE' ? (
              <p
                className="mt-4 rounded-md bg-surface-alt px-3 py-2.5 text-body text-text-secondary"
                role="alert"
              >
                {failure.error ?? 'Your available balance cannot cover the bump fee.'}
                {typeof failure.availableMinor === 'number' &&
                typeof failure.requiredMinor === 'number'
                  ? ` Available: ${formatPrice(failure.availableMinor / 100)} · required: ${formatPrice(failure.requiredMinor / 100)}.`
                  : ''}
              </p>
            ) : null}
          </>
        )}

        <div className="mt-6 flex justify-end gap-2">
          <Button variant="quiet" size="md" onClick={onClose} disabled={create.isPending}>
            Cancel
          </Button>
          {active || pricing.length === 0 ? (
            <Button variant="primary" size="md" onClick={onClose}>
              Done
            </Button>
          ) : (
            <Button
              variant="primary"
              size="md"
              onClick={submit}
              disabled={!canSubmit}
              aria-busy={create.isPending}
            >
              {create.isPending
                ? 'Bumping…'
                : selectedPrice
                  ? `Bump · ${formatPrice(selectedPrice.priceMinor / 100)}`
                  : 'Bump'}
            </Button>
          )}
        </div>
      </div>
    </Sheet>
  );
}