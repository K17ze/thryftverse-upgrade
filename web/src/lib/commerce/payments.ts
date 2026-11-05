/**
 * Payment settlement polling — web port of the native
 * frontend/src/services/checkoutPaymentIntent.ts contract. The payment
 * intent's server-side status is the only authority on whether money
 * moved: 'succeeded' is success, 'failed'/'cancelled' is terminal, and
 * anything still non-terminal after the window is reported 'pending'
 * (never silently upgraded to success).
 *
 * The web uses Stripe.js to confirm card intents and this poll reads the
 * server-owned settlement. A 'pending' result means exactly that: the
 * order exists, payment is not confirmed.
 */
import { getPaymentIntentStatus } from '@/lib/api/services/commerce';
import { loadStripe } from '@stripe/stripe-js';
import { createStripeOrderIntent } from '@/lib/api/services/checkout';

export type PaymentSettlement = 'succeeded' | 'failed' | 'pending';

export function checkoutPaymentReturnUrl(orderId: string, currentHref: string): string {
  const url = new URL(currentHref);
  url.searchParams.set('payment_return_order_id', orderId);
  return url.toString();
}

/** Run Stripe's browser confirmation for an existing order intent. Stripe.js
 * handles `requires_action` (3DS/SCA) in the browser; only the server-side
 * intent read below is allowed to report a completed payment. */
export async function confirmOrderPaymentInBrowser(orderId: string): Promise<void> {
  const config = await createStripeOrderIntent(orderId);
  const stripe = await loadStripe(config.publishableKey);
  if (!stripe) throw new Error('Secure browser payment could not be loaded');
  const result = await stripe.confirmCardPayment(config.paymentIntentClientSecret, {
    return_url: checkoutPaymentReturnUrl(orderId, window.location.href),
  });
  if (result.error) throw new Error(result.error.message ?? 'Card authentication did not complete');
  if (!result.paymentIntent || !['succeeded', 'processing', 'requires_capture'].includes(result.paymentIntent.status)) {
    throw new Error(`Card payment is ${result.paymentIntent?.status ?? 'unconfirmed'}`);
  }
}

const POLL_ATTEMPTS = 6;
const POLL_INTERVAL_MS = 1_500;

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function waitForPaymentSettlement(
  intentId: string,
  shouldContinue: () => boolean = () => true,
): Promise<PaymentSettlement> {
  for (let attempt = 0; attempt < POLL_ATTEMPTS; attempt += 1) {
    if (!shouldContinue()) return 'pending';
    try {
      const intent = await getPaymentIntentStatus(intentId);
      const status = intent.status.trim().toLowerCase();
      if (status === 'succeeded') return 'succeeded';
      if (status === 'failed' || status === 'cancelled') return 'failed';
    } catch {
      // A read failure isn't a payment failure — keep polling; the last
      // known state stays non-terminal.
    }
    await wait(POLL_INTERVAL_MS);
  }
  return 'pending';
}

/** Normalize a freshly created intent's status to the same vocabulary. */
export function intentSettlement(status: string | null | undefined): PaymentSettlement | 'open' {
  const s = (status ?? '').trim().toLowerCase();
  if (s === 'succeeded') return 'succeeded';
  if (s === 'failed' || s === 'cancelled') return 'failed';
  return 'open';
}
