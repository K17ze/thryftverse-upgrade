'use client';

import { Spinner } from '@/components/ui/Spinner';

/**
 * Checkout progress — the mobile pair's overlay port:
 *
 *  - CheckoutProgressOverlay: non-blocking pill shown while an order is
 *    being created/payment processed — the checkout stays visible behind
 *    it (mirrors the mobile overlay's accessibilityRole="alert").
 *
 * The section dot-row (CheckoutProgressDots) was removed with the native
 * stepper: the checkout screen carries no progress stepper (native
 * CheckoutScreen), and the selection rail already states its own section
 * states — a dot row restating them is chrome over composition.
 */

/**
 * Non-blocking progress overlay — keeps the checkout visible while order
 * creation/payment runs (mirrors the mobile overlay pinned below the
 * header). Pointer-events stay off it; the Pay button is separately
 * disabled while submitting.
 */
export function CheckoutProgressOverlay({ label }: { label: string }) {
  return (
    <div
      role="alert"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-4 top-16 z-overlay mx-auto max-w-dialog rounded-xl border border-border bg-surface px-4 py-2.5 shadow-floating md:top-18"
    >
      <style>{`
        @keyframes checkout-progress-slide {
          0% { transform: translateX(-110%); }
          100% { transform: translateX(260%); }
        }
        @media (prefers-reduced-motion: reduce) {
          .checkout-progress-fill { animation: none; }
        }
      `}</style>
      <div className="flex items-center gap-2">
        <Spinner size={16} />
        <p className="clamp-1 flex-1 text-body font-medium text-text-primary">{label}</p>
      </div>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-border" aria-hidden>
        <span
          className="checkout-progress-fill block h-full w-2/5 rounded-full bg-brand"
          style={{ animation: 'checkout-progress-slide 1.2s ease-in-out infinite' }}
        />
      </div>
    </div>
  );
}

export type CheckoutPayStage = 'creating_order' | 'opening_payment';

export const CHECKOUT_STAGE_LABELS: Record<CheckoutPayStage, string> = {
  creating_order: 'Reviewing your order',
  opening_payment: 'Processing payment',
};

