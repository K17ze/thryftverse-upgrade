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
import type { DeliverySelection } from './checkoutViewModel';
import { CHECKOUT_STAGE_LABELS, type CheckoutPayStage } from './CheckoutProgress';
import { OrderSummary } from './OrderSummary';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { UnknownOutcomeState } from '@/components/flagship/UnknownOutcomeState';
import { DATA_MODE } from '@/lib/api/client';
import { formatIze } from '@/components/wallet/convertViewModel';
import { formatPrice } from '@/lib/utils/format';

interface CheckoutAsideProps {
  items: Listing[];
  totals: CheckoutTotals;
  bundleDiscount: number;
  effectiveDelivery: DeliverySelection;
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
  payOutcome?: 'unknown' | null;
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
  effectiveDelivery,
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
  // Failure recovery (Baymard): on submit failure the alert takes
  // programmatic focus and scrolls into view — selections are never
  // cleared, so the user fixes the tender, not the whole form.
  const payErrorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!payError) return;
    payErrorRef.current?.scrollIntoView({ block: 'center' });
    payErrorRef.current?.focus();
  }, [payError]);

  // One commit label shared by the aside CTA and the small-screen commit
  // bar — "Place order" leads so the review step never reads as a
  // confirmation page (Baymard review-step rule).
  const ctaContent = paying ? (
    (payStage ? CHECKOUT_STAGE_LABELS[payStage] : 'Processing…')
  ) : useOneze ? (
    <>Place order · <span className="tnum">{formatIze(onezeRequired)} 1ZE</span></>
  ) : (
    <>Place order · <span className="tnum">{formatPrice(payableTotal)}</span></>
  );

  return (
    <aside className="lg:sticky lg:top-20 lg:self-start">
      <OrderSummary
        items={items}
        totals={totals}
        bundleDiscount={bundleDiscount}
        delivery={effectiveDelivery}
        verificationLabel={verification ? (autoVerified ? 'Included' : 'Free') : undefined}
        bundleCharged={DATA_MODE !== 'live'}
      />

      {/* Itemised ledger modal trigger */}
      <button
        type="button"
        onClick={onOpenBreakdown}
        className="pressable mt-3 flex w-full items-center justify-between rounded-md py-2 text-caption font-semibold text-text-secondary hover:text-text-primary"
        aria-label="View the full itemised breakdown"
      >
        <span className="flex items-center gap-1.5">
          <Icon name="receipt" size={15} />
          Full breakdown
        </span>
        <Icon name="forward" size={14} className="text-text-muted" />
      </button>

      {/* Escrow guarantee — quiet meta row, not a boxed pill */}
      <p className="mt-3.5 flex items-start gap-2 text-meta text-text-secondary">
        <Icon name="shieldCheck" size={15} className="mt-px shrink-0 text-commerce-trust" />
        <span>
          <span className="font-semibold text-text-primary">ThryftVerse Escrow</span> — payment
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
        <div className="mt-3 rounded-lg border border-border-subtle">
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
        <div
          ref={payErrorRef}
          role="alert"
          tabIndex={-1}
          className="mt-3 flex items-start gap-2 rounded-lg bg-danger-subtle px-3.5 py-3"
        >
          <Icon name="alert" size={16} className="mt-0.5 shrink-0 text-danger-text" />
          <div className="min-w-0 flex-1">
            <p className="text-caption font-medium text-danger-text">{payError}</p>
            <button
              type="button"
              onClick={onPay}
              disabled={!canPay}
              className="pressable mt-1.5 text-caption font-semibold text-danger-text underline underline-offset-2"
            >
              Try again
            </button>
          </div>
        </div>
      ) : null}

      {/* Buyer Protection Trust Disclosure */}
      <p className="mt-4 flex items-start gap-1.5 text-caption text-text-secondary">
        <Icon name="shieldCheck" size={15} className="mt-px shrink-0 text-commerce-trust" />
        <span>
          Covered by Buyer Protection — your money is held until the item arrives as described,
          then released to the seller. Full refund if it never arrives.
        </span>
      </p>

      {/* Returns Policy Window */}
      <p className="mt-2 flex items-start gap-1.5 text-caption text-text-secondary">
        <Icon name="refresh" size={15} className="mt-px shrink-0 text-text-secondary" />
        <span>
          Buyer protection covers returns within{' '}
          <span className="tnum font-semibold text-text-primary">14</span> days of delivery.
        </span>
      </p>

      {/* Dispatch SLA Guarantee */}
      <p className="mt-2 flex items-start gap-1.5 text-caption text-text-secondary">
        <Icon name="clock" size={15} className="mt-px shrink-0 text-text-secondary" />
        <span>
          {items.length > 1 ? 'Sellers dispatch' : 'The seller dispatches'} within{' '}
          <span className="tnum font-semibold text-text-primary">{dispatchDays}</span>{' '}
          {dispatchDays === 1 ? 'day' : 'days'} of payment — tracking lands on your order.
        </span>
      </p>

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
          so Place order would sit below the fold at review (Baymard).
          Clears the 68px mobile tab bar (<md); a hairline-topped flat
          strip, same grammar as the tab bar. */}
      <div className="fixed inset-x-0 bottom-[calc(68px+env(safe-area-inset-bottom))] z-sticky border-t border-border-subtle bg-surface px-4 py-3 md:bottom-0 lg:hidden">
        <div className="mx-auto flex max-w-[1000px] items-center gap-3">
          <p className="shrink-0">
            <span className="block text-meta text-text-muted">Total</span>
            <span className="tnum block text-body-emphasis font-semibold text-text-primary">
              {useOneze ? `${formatIze(onezeRequired)} 1ZE` : formatPrice(payableTotal)}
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
