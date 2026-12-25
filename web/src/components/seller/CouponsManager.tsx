'use client';

/**
 * CouponsManager — the seller's discount-code desk (/seller-hub/coupons).
 *
 * eBay seller-marketing grammar (CreateCouponActivity / SendCouponActivity,
 * OBSERVED via REA on eBay Android 6.279.0.1): the seller authors a bounded
 * discount code; buyers apply it in the bag. Every row states its honest
 * state (active / disabled / expired / exhausted) — an expired coupon never
 * reads as "active", and the create form's discount bounds (5–50%) are the
 * server's own, never a client invention.
 */

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { EmptyState } from '@/components/ui/EmptyState';
import { DATA_MODE } from '@/lib/api/client';
import { parseApiError } from '@/lib/api/http';
import * as sellerHubService from '@/lib/api/services/sellerHub';
import type { SellerCoupon } from '@/lib/api/services/sellerHub';

const DISCOUNT_OPTIONS = [5, 10, 15, 20, 25, 30, 40, 50] as const;

const STATE_LABEL: Record<sellerHubService.SellerCouponState, string> = {
  active: 'Active',
  disabled: 'Disabled',
  expired: 'Expired',
  exhausted: 'Fully used',
};

export function CouponsManager() {
  const { show } = useToast();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [discountPct, setDiscountPct] = useState<number>(10);
  const [customCode, setCustomCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const couponsQuery = useQuery({
    queryKey: ['seller', 'coupons'],
    queryFn: ({ signal }) => sellerHubService.fetchSellerCoupons(signal),
    enabled: DATA_MODE === 'live',
  });

  const coupons = couponsQuery.data ?? [];

  const refresh = () => qc.invalidateQueries({ queryKey: ['seller', 'coupons'] });

  const create = async () => {
    if (submitting) return;
    setSubmitting(true);
    setFormError(null);
    try {
      const coupon = await sellerHubService.createSellerCoupon({
        discountPct,
        ...(customCode.trim() ? { code: customCode.trim().toUpperCase() } : {}),
      });
      show(`Coupon ${coupon.code} created — ${coupon.discountPct}% off`, 'success');
      setCustomCode('');
      setCreating(false);
      await refresh();
    } catch (error) {
      setFormError(parseApiError(error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const toggle = async (coupon: SellerCoupon) => {
    setBusyId(coupon.id);
    try {
      await sellerHubService.setSellerCouponActive(coupon.id, !coupon.active);
      await refresh();
    } catch (error) {
      show(parseApiError(error).message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (coupon: SellerCoupon) => {
    setBusyId(coupon.id);
    try {
      await sellerHubService.removeSellerCoupon(coupon.id);
      show(`Coupon ${coupon.code} removed`, 'success');
      await refresh();
    } catch (error) {
      show(parseApiError(error).message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto w-full max-w-page px-4 pb-16 pt-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-screen-title text-text-primary">Coupons</h1>
          <p className="mt-1 text-caption text-text-secondary">
            Discount codes buyers apply in their bag. 5–50% off, one code each.
          </p>
        </div>
        {!creating ? (
          <Button variant="primary" size="md" onClick={() => setCreating(true)}>
            New coupon
          </Button>
        ) : null}
      </div>

      {creating ? (
        <div className="mt-6 rounded-lg border border-border bg-surface p-4">
          <h2 className="text-item-title font-semibold text-text-primary">New coupon</h2>
          <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Discount">
            {DISCOUNT_OPTIONS.map((pct) => (
              <button
                key={pct}
                type="button"
                aria-pressed={discountPct === pct}
                onClick={() => setDiscountPct(pct)}
                className={`pressable inline-flex h-9 items-center rounded-md border px-3 text-caption font-medium ${
                  discountPct === pct
                    ? 'border-text-primary bg-surface-alt text-text-primary'
                    : 'border-border text-text-secondary hover:text-text-primary'
                }`}
              >
                {pct}%
              </button>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input
              value={customCode}
              onChange={(event) => setCustomCode(event.target.value.toUpperCase())}
              placeholder="Custom code (optional — e.g. SPRING15)"
              aria-label="Custom coupon code"
              maxLength={24}
              autoComplete="off"
              className="h-11 w-64 rounded-md border border-border bg-surface px-3 text-body uppercase text-text-primary placeholder:normal-case placeholder:text-text-muted focus:border-brand focus:outline-none"
            />
            <Button variant="primary" size="md" disabled={submitting} onClick={() => void create()}>
              {submitting ? 'Creating…' : 'Create coupon'}
            </Button>
            <Button
              variant="quiet"
              size="md"
              disabled={submitting}
              onClick={() => {
                setCreating(false);
                setFormError(null);
                setCustomCode('');
              }}
            >
              Cancel
            </Button>
          </div>
          {formError ? (
            <p className="mt-2 flex items-center gap-1.5 text-caption text-danger-text" role="alert">
              <Icon name="alert" size={14} />
              {formError}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="mt-6">
        {couponsQuery.isLoading ? (
          <div role="status" aria-busy aria-label="Loading coupons" className="flex flex-col gap-2">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-16 w-full rounded-lg" />
            ))}
          </div>
        ) : coupons.length === 0 ? (
          <EmptyState
            compact
            icon="pricetag"
            title="No coupons yet"
            subtitle="Create a discount code to give buyers a reason to purchase now."
          />
        ) : (
          <ul className="flex flex-col divide-y divide-border-subtle">
            {coupons.map((coupon) => (
              <li key={coupon.id} className="flex flex-wrap items-center gap-3 py-3">
                <span className="tnum rounded-md border border-border bg-surface-alt px-2.5 py-1 text-body font-semibold tracking-wider text-text-primary">
                  {coupon.code}
                </span>
                <span className="text-body text-text-primary">{coupon.discountPct}% off</span>
                <span className="text-caption text-text-muted">
                  {coupon.usesCount}
                  {coupon.maxUses !== null ? `/${coupon.maxUses}` : ''} used
                  {coupon.expiresAt
                    ? ` · ends ${new Date(coupon.expiresAt).toLocaleDateString('en-GB')}`
                    : ''}
                </span>
                <span
                  className={`text-caption font-medium ${
                    coupon.state === 'active' ? 'text-commerce-trust' : 'text-text-muted'
                  }`}
                >
                  {STATE_LABEL[coupon.state]}
                </span>
                <span className="ml-auto flex items-center gap-1">
                  {coupon.state === 'active' || coupon.state === 'disabled' ? (
                    <button
                      type="button"
                      disabled={busyId === coupon.id}
                      onClick={() => void toggle(coupon)}
                      className="pressable inline-flex h-9 items-center rounded-md px-2 text-caption font-medium text-text-secondary hover:bg-surface-alt hover:text-text-primary disabled:opacity-50"
                    >
                      {coupon.active ? 'Disable' : 'Enable'}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled={busyId === coupon.id}
                    onClick={() => void remove(coupon)}
                    aria-label={`Remove coupon ${coupon.code}`}
                    className="pressable inline-flex h-9 w-9 items-center justify-center rounded-md text-text-muted hover:bg-surface-alt hover:text-danger-text disabled:opacity-50"
                  >
                    <Icon name="close" size={14} />
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {couponsQuery.isError ? (
        <p className="mt-4 text-caption text-danger-text" role="alert">
          Coupons could not be loaded.{' '}
          <button
            type="button"
            className="font-semibold underline"
            onClick={() => void couponsQuery.refetch()}
          >
            Retry
          </button>
        </p>
      ) : null}
    </div>
  );
}