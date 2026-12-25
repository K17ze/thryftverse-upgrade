'use client';

/**
 * CheckoutAside — the sticky summary and final payment commitment rail.
 *
 * The dock grammar is native CheckoutFooter's: quiet cost rows → one
 * dominant total → one commit action. The dock deliberately carries NO
 * trust chrome — the order's evidence-gated trust facts render once, in
 * the inline cluster under the payment row (CheckoutTrustCluster), where
 * the anxiety they soothe actually peaks. Printing the same flags beside
 * the buy action duplicated every label in one viewport and grew the dock
 * until the total competed with its own footnotes.
 */

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import type { Listing } from '@/lib/contracts/domain';
import type { CheckoutTotals } from '@/lib/commerce/postage';
import type { CheckoutDeliveryQuote } from '@/lib/data/fixtures-checkout';
import {
  postagePendingFor,
  type DeliverySelection,
  type SellerPolicyReviewVm,
} from './checkoutViewModel';
import { CheckoutSellerPolicies } from './CheckoutSellerPolicies';
import { CheckoutCouponField } from './CheckoutCouponField';
import type { LiveBundleSellerLine } from '@/lib/commerce/bundlePricing';
import { CHECKOUT_STAGE_LABELS, type CheckoutPayStage } from './CheckoutProgress';
import { OrderSummary } from './OrderSummary';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Notice } from '@/components/ui/Notice';
import { useDockScrollPad } from '@/lib/chrome/useDockScrollPad';
import { UnknownOutcomeState } from '@/components/flagship/UnknownOutcomeState';
import { DATA_MODE } from '@/lib/api/client';
import { formatIze } from '@/components/wallet/convertViewModel';
import { formatPrice } from '@/lib/utils/format';

interface CheckoutAsideProps {
  items: Listing[];
  totals: CheckoutTotals;
  bundleDiscount: number;
  /** Live mode — the server-priced bundle line per seller parcel. */
  bundleBySeller?: ReadonlyMap<string, LiveBundleSellerLine> | null;
  /** W30-A: sellerId → the server-published combined-postage opt-in —
   *  the summary's "Combined postage" lines only exist off this map. */
  combinedBySeller?: ReadonlyMap<string, boolean>;
  effectiveDelivery: DeliverySelection;
  /** Immutable seller-policy snapshots bound to the selected artifact —
   *  one block per distinct snapshot (native CheckoutSellerPolicies:
   *  quote-sourced "saved with this quote" wins; the bound order's
   *  "saved with this order" is the fallback). Empty in fixture mode. */
  sellerPolicyReviews?: SellerPolicyReviewVm[];
  /** Live mode — per-item quote map (listingId → quotes). Postage is
   *  billed per order (one per item), so every parcel/ledger figure is
   *  derived from this, never once per parcel. */
  liveQuotes?: Record<string, CheckoutDeliveryQuote[]>;
  verification: boolean;
  autoVerified: boolean;
  canPay: boolean;
  paying: boolean;
  payStage: CheckoutPayStage | null;
  useOneze: boolean;
  onezeRequired: number;
  payableTotal: number;
  payError: string | null;
  /** 'unknown' — the pay request's response was lost mid-flight; an
   *  order may exist. Renders the check-status recovery, not an error. */
  payOutcome?: 'unknown' | 'review' | null;
  onCheckOrderStatus?: () => void;
  onDismissPayOutcome?: () => void;
  onOpenBreakdown: () => void;
  onPay: () => void;
  /** Seller coupon (migrations 428/429) — live mode only. The field is
   *  absent (undefined) in fixture mode; the summary line renders off the
   *  server-validated redemption, never a client guess. */
  coupon?: {
    appliedCoupon: { code: string; discountPct: number; discountGbp: number } | null;
    couponBusy: boolean;
    onApplyCoupon: (code: string) => Promise<{ ok: boolean; error?: string }>;
    onRemoveCoupon: () => void;
  };
}

export function CheckoutAside({
  items,
  totals,
  bundleDiscount,
  bundleBySeller = null,
  combinedBySeller,
  effectiveDelivery,
  sellerPolicyReviews = [],
  liveQuotes,
  verification,
  autoVerified,
  canPay,
  paying,
  payStage,
  useOneze,
  onezeRequired,
  payableTotal,
  payError,
  payOutcome = null,
  onCheckOrderStatus,
  onDismissPayOutcome,
  onOpenBreakdown,
  onPay,
  coupon,
}: CheckoutAsideProps) {
  // The enclosed commit bar occupies 77px at the viewport edge — 9px
  // past the shared 68px scroll pad.
  useDockScrollPad(9);
  // Failure recovery (Baymard): on submit failure the alert takes
  // programmatic focus and scrolls into view — selections are never
  // cleared, so the user fixes the tender, not the whole form.
  const payErrorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!payError) return;
    payErrorRef.current?.scrollIntoView({ block: 'center' });
    payErrorRef.current?.focus();
  }, [payError]);

  // Live parcels still resolving a shipping quote carry no fabricated
  // figure — the CTA drops its amount until the total is real.
  const postagePending =
    DATA_MODE === 'live' &&
    postagePendingFor(items, effectiveDelivery, liveQuotes, combinedBySeller);

  // One commit label shared by the aside CTA and the small-screen commit
  // bar — "Pay {total}" matches the mobile checkout CTA grammar
  // (CheckoutFooter getCheckoutPayLabel: `Pay £X` / `Pay N 1ZE` /
  // `Pay with card`), so the same flow reads the same on both clients.
  const ctaContent = paying ? (
    (payStage ? CHECKOUT_STAGE_LABELS[payStage] : 'Processing…')
  ) : postagePending ? (
    'Pay'
  ) : useOneze ? (
    <>Pay <span className="tnum">{formatIze(onezeRequired)} 1ZE</span></>
  ) : (
    <>Pay <span className="tnum">{formatPrice(payableTotal)}</span></>
  );

  return (
    <aside aria-label="Order summary" className="lg:sticky lg:top-20 lg:self-start">
      <OrderSummary
        items={items}
        totals={totals}
        bundleDiscount={bundleDiscount}
        // The coupon money line + its deduction, derived from the same
        // applied-coupon record the field renders — the summary, the
        // breakdown and the commit CTA state one figure.
        couponDiscount={coupon?.appliedCoupon?.discountGbp ?? 0}
        couponCode={coupon?.appliedCoupon?.code ?? null}
        bundleBySeller={bundleBySeller}
        delivery={effectiveDelivery}
        liveQuotes={liveQuotes}
        combinedPostage={combinedBySeller}
        verificationLabel={verification ? (autoVerified ? 'Included' : 'Free') : undefined}
        bundleCharged={DATA_MODE !== 'live'}
        liveDelivery={DATA_MODE === 'live'}
      />

      {/* Itemised ledger modal trigger */}
      <button
        type="button"
        onClick={onOpenBreakdown}
        className="pressable mt-3 flex w-full items-center justify-between rounded-md py-2 text-caption font-semibold text-text-secondary hover:text-text-primary"
        aria-label="View the full itemised breakdown"
      >
        <span className="flex items-center gap-1.5">
          <Icon name="receipt" size={16} />
          Full breakdown
        </span>
        <Icon name="forward" size={14} className="text-text-muted" />
      </button>

      {/* Seller coupon (migrations 428/429) — validates through the server's
          redeem endpoint; the applied code rides the first order create. */}
      {coupon ? (
        <CheckoutCouponField
          appliedCoupon={coupon.appliedCoupon}
          couponBusy={coupon.couponBusy}
          onApplyCoupon={coupon.onApplyCoupon}
          onRemoveCoupon={coupon.onRemoveCoupon}
        />
      ) : null}

      {/* Primary Pay Action — an unknown outcome locks the commit: the
          request may have landed, so the CTA is never a blind retry
          (native CheckoutFooter actionLocked). The recovery below is the
          orders read. */}
      <Button
        variant="primary"
        size="lg"
        fullWidth
        icon="lock"
        className="mt-3"
        disabled={!canPay || payOutcome === 'unknown'}
        onClick={onPay}
      >
        {ctaContent}
      </Button>

      {/* Unknown outcome — the pay response was lost mid-flight. Not an
          error: the recovery is the orders read, never a blind retry. */}
      {payOutcome === 'unknown' ? (
        <div className="mt-3 rounded-lg border border-border">
          <UnknownOutcomeState
            compact
            body={payError ?? 'The confirmation was lost — check your orders before trying again.'}
            onCheckStatus={() => onCheckOrderStatus?.()}
            onDismiss={onDismissPayOutcome}
            dismissLabel="Back to checkout"
          />
        </div>
      ) : null}

      {/* Pay Error Recovery Alert — focused + scrolled to on failure */}
      {payError && payOutcome !== 'unknown' ? (
        <Notice
          ref={payErrorRef}
          tone={payOutcome === 'review' ? 'warning' : 'danger'}
          icon="alert"
          role="alert"
          tabIndex={-1}
          className="mt-3"
        >
          <p className="font-medium">{payError}</p>
          <button
            type="button"
            onClick={payOutcome === 'review' ? onCheckOrderStatus : onPay}
            disabled={payOutcome !== 'review' && !canPay}
            className="pressable mt-1.5 min-h-11 font-semibold underline underline-offset-2"
          >
            {payOutcome === 'review' ? 'Review unpaid orders' : 'Try again'}
          </button>
        </Notice>
      ) : null}

      {/* Seller's shop policies — the immutable snapshot the selected
          quote (or bound order) captured, rendered just above the terms
          like the native review block. Keyed by artifact so a fresh
          quote remounts the disclosure collapsed. */}
      {sellerPolicyReviews.map((review) => (
        <CheckoutSellerPolicies
          key={review.key}
          snapshot={review.snapshot}
          reviewing={review.reviewing}
        />
      ))}

      {/* Legal sale terms */}
      <p className="mt-2 text-caption text-text-muted">
        By paying, you agree to our{' '}
        <Link href="/terms" className="underline underline-offset-2 hover:text-text-secondary">
          Terms of Sale
        </Link>{' '}
        and{' '}
        <Link href="/privacy" className="underline underline-offset-2 hover:text-text-secondary">
          Privacy Policy
        </Link>
        .
      </p>

      {/* Sticky commit bar — below lg the summary falls under the rail,
          so Pay would sit below the fold at review (Baymard).
          Checkout is enclosed (AppShell drops the tab bar), so the bar
          pins to the viewport edge, clearing only the safe-area inset;
          a hairline-topped flat strip, same grammar as the tab bar. */}
      <div className="fixed inset-x-0 bottom-[env(safe-area-inset-bottom,0px)] z-sticky border-t border-border-subtle bg-surface px-4 py-3 lg:hidden">
        <div className="mx-auto flex max-w-board items-center gap-3">
          <p className="shrink-0">
            <span className="block text-meta text-text-muted">Total</span>
            <span className="tnum block text-body font-semibold text-text-primary">
              {postagePending
                ? '—'
                : useOneze
                  ? `${formatIze(onezeRequired)} 1ZE`
                  : formatPrice(payableTotal)}
            </span>
          </p>
          <div className="min-w-0 flex-1">
            <Button
              variant="primary"
              size="lg"
              fullWidth
              icon="lock"
              disabled={!canPay || payOutcome === 'unknown'}
              onClick={onPay}
            >
              {ctaContent}
            </Button>
          </div>
        </div>
      </div>
    </aside>
  );
}
