'use client';

/**
 * CouponBlastSheet — share one of the seller's own coupons with a listing's
 * likers (eBay SendCouponActivity grammar, OBSERVED via REA). The audience
 * is the same one the offer-to-likers fan-out reads; the response states the
 * real reach (delivered + skipped) — never a claim the fan-out didn't make.
 *
 * The blast is a message, not a charge: the coupon's own rules (floor, use
 * cap, expiry) bind at redemption and order creation exactly as they bind
 * for anyone else. Only ACTIVE coupons are listed — an expired or exhausted
 * code would send likers straight into a fail-closed rejection.
 */

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Sheet } from '@/components/ui/Sheet';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { DATA_MODE } from '@/lib/api/client';
import { parseApiError } from '@/lib/api/http';
import * as sellerHubService from '@/lib/api/services/sellerHub';

interface CouponBlastSheetProps {
  open: boolean;
  listingId: string | null;
  listingTitle?: string | null;
  onClose: () => void;
}

export function CouponBlastSheet({ open, listingId, listingTitle, onClose }: CouponBlastSheetProps) {
  const { show } = useToast();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const couponsQuery = useQuery({
    queryKey: ['seller', 'coupons'],
    queryFn: ({ signal }) => sellerHubService.fetchSellerCoupons(signal),
    enabled: open && DATA_MODE === 'live' && listingId != null,
    staleTime: 30_000,
  });

  const activeCoupons = useMemo(
    () => (couponsQuery.data ?? []).filter((c) => c.state === 'active'),
    [couponsQuery.data],
  );

  const send = async () => {
    if (!listingId || !selectedId || sending) return;
    setSending(true);
    try {
      const result = await sellerHubService.blastCouponToListing(listingId, selectedId);
      show(
        `Coupon ${result.code} sent to ${result.delivered} ${result.delivered === 1 ? 'liker' : 'likers'}` +
          (result.skipped > 0 ? ` — ${result.skipped} beyond this batch` : ''),
        'success',
      );
      setSelectedId(null);
      onClose();
    } catch (error) {
      show(parseApiError(error).message, 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Share a coupon with likers" maxWidth={440}>
      <p className="text-caption text-text-secondary">
        {listingTitle
          ? `“${listingTitle}” — the buyers who liked it get your code.`
          : 'The buyers who liked this listing get your code.'}
      </p>

      <div className="mt-4 flex flex-col gap-2">
        {couponsQuery.isLoading ? (
          <div role="status" aria-busy aria-label="Loading coupons" className="flex flex-col gap-2">
            {[0, 1].map((i) => (
              <Skeleton key={i} className="h-14 w-full rounded-lg" />
            ))}
          </div>
        ) : couponsQuery.isError ? (
          <p className="text-caption text-danger-text" role="alert">
            Coupons could not be loaded.{' '}
            <button
              type="button"
              className="font-semibold underline"
              onClick={() => void couponsQuery.refetch()}
            >
              Retry
            </button>
          </p>
        ) : activeCoupons.length === 0 ? (
          <div className="rounded-lg border border-border bg-surface-alt p-4 text-caption text-text-secondary">
            No active coupons yet.{' '}
            <Link href="/seller-hub/coupons" className="font-semibold text-brand underline underline-offset-2">
              Create one first
            </Link>
            .
          </div>
        ) : (
          activeCoupons.map((coupon) => {
            const selected = selectedId === coupon.id;
            return (
              <button
                key={coupon.id}
                type="button"
                aria-pressed={selected}
                onClick={() => setSelectedId(coupon.id)}
                className={`pressable flex items-center gap-3 rounded-lg border p-3 text-left ${
                  selected ? 'border-text-primary bg-surface-alt' : 'border-border bg-surface'
                }`}
              >
                <span className="tnum rounded-md border border-border bg-surface px-2 py-1 text-caption font-semibold tracking-wider text-text-primary">
                  {coupon.code}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-body font-medium text-text-primary">
                    {coupon.discountPct}% off
                  </span>
                  <span className="block text-caption text-text-muted">
                    {coupon.usesCount}
                    {coupon.maxUses !== null ? `/${coupon.maxUses}` : ''} used
                    {coupon.expiresAt
                      ? ` · ends ${new Date(coupon.expiresAt).toLocaleDateString('en-GB')}`
                      : ''}
                  </span>
                </span>
                {selected ? <Icon name="check" size={16} className="shrink-0 text-text-primary" /> : null}
              </button>
            );
          })
        )}
      </div>

      <div className="mt-5 flex justify-end gap-2">
        <Button variant="quiet" size="md" onClick={onClose} disabled={sending}>
          Cancel
        </Button>
        <Button
          variant="primary"
          size="md"
          disabled={!selectedId || sending || activeCoupons.length === 0}
          onClick={() => void send()}
        >
          {sending ? 'Sending…' : 'Send coupon'}
        </Button>
      </div>
    </Sheet>
  );
}