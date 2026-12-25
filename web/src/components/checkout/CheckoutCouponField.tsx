'use client';

/**
 * CheckoutCouponField — the seller-coupon entry in the checkout summary
 * (eBay coupon grammar, OBSERVED via REA: CreateCouponActivity seller-side,
 * IncentiveCouponsActivity buyer-side). The code validates through the
 * server's redeem endpoint — its message IS the error copy, never re-worded
 * — and the applied code rides the first order create, where the server
 * re-validates and counts the use. The deduction shown is redeem's own
 * answer; the charged total is the order's.
 */

import { useState } from 'react';
import { Icon } from '@/components/ui/Icon';

interface CheckoutCouponFieldProps {
  appliedCoupon: { code: string; discountPct: number; discountGbp: number } | null;
  couponBusy: boolean;
  onApplyCoupon: (code: string) => Promise<{ ok: boolean; error?: string }>;
  onRemoveCoupon: () => void;
}

export function CheckoutCouponField({
  appliedCoupon,
  couponBusy,
  onApplyCoupon,
  onRemoveCoupon,
}: CheckoutCouponFieldProps) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (appliedCoupon) {
    return (
      <div className="mt-3 flex items-center justify-between rounded-md border border-border bg-surface-alt px-3 py-2">
        <span className="flex min-w-0 items-center gap-1.5 text-caption text-text-primary">
          <Icon name="pricetag" size={14} className="shrink-0 text-text-secondary" />
          <span className="truncate font-semibold">{appliedCoupon.code}</span>
          <span className="text-text-muted">
            −{appliedCoupon.discountPct}% · confirmed at payment
          </span>
        </span>
        <button
          type="button"
          onClick={onRemoveCoupon}
          aria-label={`Remove coupon ${appliedCoupon.code}`}
          className="pressable ml-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-text-muted hover:text-danger-text"
        >
          <Icon name="close" size={13} />
        </button>
      </div>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="pressable mt-3 flex w-full items-center gap-1.5 rounded-md py-2 text-caption font-medium text-text-secondary hover:text-text-primary"
      >
        <Icon name="pricetag" size={14} />
        Have a voucher or promo code?
      </button>
    );
  }

  const submit = async () => {
    const clean = code.trim();
    if (!clean || couponBusy) return;
    setError(null);
    const result = await onApplyCoupon(clean);
    if (result.ok) {
      setCode('');
      setOpen(false);
    } else {
      setError(result.error ?? 'That code is not valid');
    }
  };

  return (
    <div className="mt-3">
      <div className="flex gap-2">
        <input
          value={code}
          onChange={(event) => {
            setCode(event.target.value.toUpperCase());
            if (error) setError(null);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void submit();
          }}
          placeholder="e.g. SPRING15"
          aria-label="Promo code"
          maxLength={24}
          autoComplete="off"
          className="min-w-0 flex-1 rounded-md border border-border bg-surface px-3 py-2 text-caption uppercase text-text-primary placeholder:normal-case placeholder:text-text-muted focus:border-brand focus:outline-none"
        />
        <button
          type="button"
          onClick={() => void submit()}
          disabled={!code.trim() || couponBusy}
          className="pressable rounded-md bg-brand px-3 py-2 text-caption font-semibold text-text-inverse hover:bg-brand-pressed disabled:opacity-50"
        >
          {couponBusy ? 'Checking…' : 'Apply'}
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
          className="pressable rounded-md px-2 py-2 text-caption text-text-muted hover:text-text-primary"
        >
          Cancel
        </button>
      </div>
      {error ? (
        <p className="mt-1.5 text-caption text-danger-text" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}