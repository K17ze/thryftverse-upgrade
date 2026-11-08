'use client';

/**
 * CheckoutAside — the sticky summary and final payment commitment rail:
 * pricing totals, breakdown toggle, escrow trust badge, pay action,
 * error recovery, SLA dispatch certainty, and statutory disclosures.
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
  dispatchDays: number;
  onOpenBreakdown: () => void;
  onPay: () => void;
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
  dispatchDays,
  onOpenBreakdown,
  onPay,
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

      {/* Escrow guarantee — quiet meta row, not a boxed pill */}
      <p className="mt-3.5 flex items-start gap-2 text-meta text-text-secondary">
        <Icon name="shieldCheck" size={16} className="mt-px shrink-0 text-commerce-trust" />
        <span>
          <span className="font-semibold text-text-primary">Thryftverse Escrow</span> — payment
          is released to the seller only after delivery is confirmed.
        </span>
      </p>

      {/* Primary Pay Action */}
      <Button
        variant="primary"
        size="lg"
        fullWidth
        icon="lock"
        className="mt-3"
        disabled={!canPay}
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

      {/* Buyer Protection Trust Disclosure */}
      <p className="mt-4 flex items-start gap-1.5 text-caption text-text-secondary">
        <Icon name="shieldCheck" size={16} className="mt-px shrink-0 text-commerce-trust" />
        <span>
          Covered by Buyer Protection — your money is held until the item arrives as described,
          then released to the seller. Full refund if it never arrives.
        </span>
      </p>

      {/* Returns Policy Window */}
      <p className="mt-2 flex items-start gap-1.5 text-caption text-text-secondary">
        <Icon name="refresh" size={16} className="mt-px shrink-0 text-text-secondary" />
        <span>
          Buyer protection covers returns within{' '}
          <span className="tnum font-semibold text-text-primary">14</span> days of delivery.
        </span>
      </p>

      {/* Dispatch SLA Guarantee */}
      <p className="mt-2 flex items-start gap-1.5 text-caption text-text-secondary">
        <Icon name="clock" size={16} className="mt-px shrink-0 text-text-secondary" />
        <span>
          {items.length > 1 ? 'Sellers dispatch' : 'The seller dispatches'} within{' '}
          <span className="tnum font-semibold text-text-primary">{dispatchDays}</span>{' '}
          {dispatchDays === 1 ? 'day' : 'days'} of payment — tracking lands on your order.
        </span>
      </p>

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
              disabled={!canPay}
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
