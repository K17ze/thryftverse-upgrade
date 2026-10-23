/**
 * Wallet top-up service — the web port of the fiat→1ZE load surface of
 * frontend/src/services/walletApi.ts: the 1ZE quote reads
 * (wallet/1ze/quote + wallet/1ze/fx-quote), the mint quote that
 * provisions a `wallet_topup` payment intent (wallet/1ze/mint/quote),
 * the raw payment-intent edges (payments/intents + confirm + the
 * settlement read), and the direct mint/burn writes.
 *
 * Routes (backend/api/src/index.ts unless noted):
 *  - GET  /wallet/1ze/quote                  (~21773)
 *  - GET  /wallet/1ze/fx-quote               (~21941)
 *  - POST /wallet/1ze/mint/quote             (~22468 — the quote IS the
 *    intent: the locked quote rides on the intent's HMAC-bound metadata,
 *    the mint_operations row materialises only when a payment event
 *    settles it)
 *  - POST /wallet/1ze/mint                   (~23122)
 *  - POST /wallet/1ze/burn                   (~23453)
 *  - POST /wallet/buy-1ze                    (~24312 — lives in
 *    payouts.ts: fiat-balance → 1ZE, already ported)
 *  - POST /payments/intents                  (~30400, wallet_topup channel)
 *  - GET  /payments/intents/:id              (~31567 — settlement poll)
 *  - POST /payments/intents/:id/confirm      (~31639)
 *  - POST /v2/payments/intents/:id/sheet     (routes/v2.ts:411)
 *
 * Browser reality: the Stripe sheet route returns a PaymentSheet config
 * for the NATIVE SDK (paymentIntentClientSecret + customerSession +
 * a thryftverse:// returnUrl) — this backend build serves no hosted card
 * page, and a raw client_secret is not a URL the browser can open.
 * Redirect-capable providers (mollie_eu, flutterwave_africa, …) return a
 * real hosted checkout on `intent.nextActionUrl`; the web flow hands the
 * browser that URL and polls GET /payments/intents/:id for the settled
 * verdict. An intent that is client_secret-only therefore resolves to an
 * honest "complete in the app" state — never a fabricated Stripe element.
 * Both intent-minting routes accept `returnUrl`; the web passes its own
 * wallet URL so a provider redirect lands back on this surface instead
 * of the marketing-site fallback the backend defaults to.
 */

import { fetchJson } from '../http';

// ── Wire shapes — identical to mobile walletApi.ts ────────────────────

export type PaymentIntentChannel =
  | 'commerce'
  | 'co-own'
  | 'wallet_topup'
  | 'wallet_withdrawal';

export type PaymentIntentStatus =
  | 'requires_payment_method'
  | 'requires_confirmation'
  | 'processing'
  | 'succeeded'
  | 'failed'
  | 'cancelled';

export interface MoneyPayload {
  currency: string;
  minorAmount: string;
  exponent: number;
  registryVersion: string;
}

export interface PaymentIntentPayload {
  id: string;
  userId: string;
  gatewayId: string;
  channel: PaymentIntentChannel;
  orderId: string | null;
  coOwnOrderId: number | null;
  instrumentId: number | null;
  amountGbp: number;
  amountCurrency: string;
  money: MoneyPayload | null;
  status: PaymentIntentStatus;
  providerIntentRef: string | null;
  clientSecret: string | null;
  providerStatus: string | null;
  nextActionUrl: string | null;
  scaExpiresAt: string | null;
  settledAt: string | null;
  failureCode: string | null;
  failureMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IzeQuotePayload {
  direction: 'mint' | 'burn';
  fiatCurrency: string;
  fiatAmount: number;
  netFiatAmount?: number;
  izeAmount: number;
  platformFeeRate?: number;
  platformFeeAmount?: number;
  /** At-par model: the fee in basis points (e.g. 200 = 2%). */
  feeBps?: number;
  /** At-par model: the principal amount before fee. */
  principalAmount?: number;
  /** At-par model (mint): principal + fee — total the user pays. */
  totalCost?: number;
  /** At-par model (burn): principal − fee — net the user receives. */
  netRedemption?: number;
  ratePerGram: number;
  rateSource: string;
  money: MoneyPayload;
  assetAmount: {
    asset: '1ZE';
    baseUnitAmount: string;
    baseUnit: 'units';
    scale: 3;
  };
}

export interface IzeFxQuotePayload {
  fromCurrency: string;
  toCurrency: string;
  inputAmount: number;
  fxRate: number;
  convertedAmount: number;
  source: 'identity' | 'xau_cross';
  referenceRates?: {
    from: {
      currency: string;
      ratePerGram: number;
      source: string;
      fetchedAt: string;
      expiresAt: string;
      isFallback: boolean;
      isOverride: boolean;
    };
    to: {
      currency: string;
      ratePerGram: number;
      source: string;
      fetchedAt: string;
      expiresAt: string;
      isFallback: boolean;
      isOverride: boolean;
    };
  };
}

interface IzeQuoteResponse {
  ok: true;
  quote: IzeQuotePayload;
}

interface IzeFxQuoteResponse {
  ok: true;
  quote: IzeFxQuotePayload;
}

interface CreatePaymentIntentResponse {
  ok: true;
  idempotent: boolean;
  intent: PaymentIntentPayload;
}

/** The mint-quote response — the locked quote breakdown rides on
 *  `operation`, the chargeable intent on `intent`, and the quote's own
 *  validity window on `quote`. Reusing a still-valid quote avoids
 *  minting a second PaymentIntent (native AddMoneySheet fingerprint). */
export interface CreateIzeMintQuoteResult {
  ok: true;
  operation: {
    id: string;
    state: string;
    fiatCurrency: string;
    fiatAmountMinor: number;
    fiatAmount: number;
    netFiatAmountMinor: number;
    netFiatAmount: number;
    platformFeeMinor: number;
    platformFeeAmount: number;
    izeAmountUnits: number;
    izeAmount: number;
    ratePerGram: number;
    rateSource: string;
    rateExpiresAt: string;
    paymentIntentId: string;
    /** At-par model: the principal fiat amount before fee (what becomes 1ZE). */
    principalAmount?: number;
    /** At-par model: the fee charged on load (transparent line item). */
    feeAmount?: number;
    /** At-par model: the fee in basis points (e.g. 200 = 2%). */
    feeBps?: number;
    /** At-par model: principal + fee — the total the user pays. */
    totalCost?: number;
  };
  intent: PaymentIntentPayload;
  quote: {
    validForSeconds: number;
    expiresAt: string;
  };
}

/** PaymentSheet configuration — a NATIVE-SDK payload. The browser has no
 *  surface that can consume paymentIntentClientSecret +
 *  customerSessionClientSecret + a thryftverse:// returnUrl honestly. */
export interface StripeIntentSheetConfiguration {
  provider: 'stripe';
  intentId: string;
  channel: PaymentIntentChannel;
  paymentIntentClientSecret: string;
  customerId: string;
  customerSessionClientSecret: string;
  publishableKey: string;
  merchantDisplayName: string;
  merchantCountryCode: string;
  currency: string;
  returnUrl: string;
  applePayEnabled: boolean;
  googlePayEnabled: boolean;
}

interface ConfirmPaymentIntentResponse {
  ok: true;
  alreadyFinal: boolean;
  idempotent?: boolean;
  intent: PaymentIntentPayload;
}

interface MintIzeResponse {
  ok: true;
  operation: {
    id: string;
    type: 'mint';
    userId: string;
    fiatAmount: number;
    grossFiatAmount?: number;
    netFiatAmount?: number;
    platformFeeRate?: number;
    platformFeeAmount?: number;
    fiatCurrency: string;
    izeAmount: number;
    ratePerGram: number;
    rateSource: string;
  };
  balances: {
    userIze: number;
    outstandingIze: number;
    circulatingIze?: number;
    supplyDeltaIze?: number;
    supplyParityRatio?: number | null;
    liquidityBufferIze?: number | null;
  };
}

interface BurnIzeResponse {
  ok: true;
  operation: {
    id: string;
    type: 'burn';
    userId: string;
    fiatAmount: number;
    fiatCurrency: string;
    izeAmount: number;
    ratePerGram: number;
    rateSource: string;
  };
  balances: {
    userIze: number;
    outstandingIze: number;
    circulatingIze?: number;
    supplyDeltaIze?: number;
    supplyParityRatio?: number | null;
    liquidityBufferIze?: number | null;
  };
}

function buildQuery(params: Record<string, string | number | boolean | undefined>) {
  const search = new URLSearchParams();

  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined) {
      return;
    }

    search.set(key, String(value));
  });

  const encoded = search.toString();
  return encoded ? `?${encoded}` : '';
}

// ── 1ZE quotes ────────────────────────────────────────────────────────

export async function getIzeQuote(
  input: {
    fiatCurrency?: string;
    fiatAmount?: number;
    izeAmount?: number;
    forceRefresh?: boolean;
  },
  signal?: AbortSignal,
) {
  const providedCount =
    Number(input.fiatAmount !== undefined) + Number(input.izeAmount !== undefined);
  if (providedCount !== 1) {
    throw new Error('Provide exactly one of fiatAmount or izeAmount for getIzeQuote');
  }

  const query = buildQuery({
    fiatCurrency: input.fiatCurrency ?? 'GBP',
    fiatAmount: input.fiatAmount,
    izeAmount: input.izeAmount,
    forceRefresh: input.forceRefresh,
  });

  return fetchJson<IzeQuoteResponse>(`/wallet/1ze/quote${query}`, undefined, {
    signal,
  });
}

export async function getIzeFxQuote(
  input: {
    fromCurrency: string;
    toCurrency: string;
    amount: number;
    forceRefresh?: boolean;
  },
  signal?: AbortSignal,
) {
  const query = buildQuery({
    fromCurrency: input.fromCurrency,
    toCurrency: input.toCurrency,
    amount: input.amount,
    forceRefresh: input.forceRefresh,
  });

  return fetchJson<IzeFxQuoteResponse>(`/wallet/1ze/fx-quote${query}`, undefined, {
    signal,
  });
}

// ── Payment intents (wallet_topup channel) ────────────────────────────

export async function createPaymentIntent(input: {
  userId?: string;
  gatewayId?: string;
  instrumentId?: number;
  channel: Extract<PaymentIntentChannel, 'wallet_topup' | 'wallet_withdrawal'>;
  money: Pick<MoneyPayload, 'currency' | 'minorAmount'>;
  idempotencyKey?: string;
  /** Web extension the backend schema accepts: the page a
   *  redirect-capable provider returns to after hosted checkout. */
  returnUrl?: string;
  metadata?: Record<string, unknown>;
}) {
  return fetchJson<CreatePaymentIntentResponse>('/payments/intents', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userId: input.userId,
      gatewayId: input.gatewayId,
      instrumentId: input.instrumentId,
      channel: input.channel,
      money: input.money,
      idempotencyKey: input.idempotencyKey,
      returnUrl: input.returnUrl,
      metadata: input.metadata,
    }),
  });
}

export async function createIzeMintQuote(input: {
  userId?: string;
  fiatAmount: number;
  fiatCurrency: string;
  gatewayId?: string;
  instrumentId?: number;
  idempotencyKey?: string;
  /** Web extension the backend schema accepts: the page a
   *  redirect-capable provider returns to after hosted checkout. */
  returnUrl?: string;
  metadata?: Record<string, unknown>;
}): Promise<CreateIzeMintQuoteResult> {
  return fetchJson<CreateIzeMintQuoteResult>('/wallet/1ze/mint/quote', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function createStripeIntentSheet(
  intentId: string,
): Promise<StripeIntentSheetConfiguration & { ok: true }> {
  return fetchJson<StripeIntentSheetConfiguration & { ok: true }>(
    `/v2/payments/intents/${encodeURIComponent(intentId)}/sheet`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    },
  );
}

export async function confirmPaymentIntent(
  intentId: string,
  input: {
    // simulateStatus is intentionally optional with NO default.
    // Defaulting to 'succeeded' is a payment-safety hazard: a production
    // caller that omits it would cause the backend to simulate a successful
    // payment and release funds/settle orders without a real provider
    // confirmation. Leave undefined when not explicitly provided so the
    // backend only processes real provider confirmations.
    simulateStatus?: 'processing' | 'succeeded' | 'failed' | 'cancelled';
    providerFeeGbp?: number;
    providerAttemptRef?: string;
    providerStatus?: string;
    nextActionUrl?: string;
    scaExpiresAt?: string;
    failureCode?: string;
    failureMessage?: string;
    // PAY-16: Required for terminal status confirmation in production.
    // The approver must be a different admin from the one making the request.
    approverId?: string;
    payload?: Record<string, unknown>;
  } = {},
) {
  return fetchJson<ConfirmPaymentIntentResponse>(
    `/payments/intents/${encodeURIComponent(intentId)}/confirm`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        // No default — see comment on simulateStatus above. Passing through
        // undefined ensures the backend does not simulate any state.
        simulateStatus: input.simulateStatus,
        providerFeeGbp: input.providerFeeGbp,
        providerAttemptRef: input.providerAttemptRef,
        providerStatus: input.providerStatus,
        nextActionUrl: input.nextActionUrl,
        scaExpiresAt: input.scaExpiresAt,
        failureCode: input.failureCode,
        failureMessage: input.failureMessage,
        approverId: input.approverId,
        payload: input.payload,
      }),
    },
  );
}

// ── Intent settlement read + bounded poll ─────────────────────────────
// GET /payments/intents/:id — the owner-scoped status read (same route
// commerce.ts's getPaymentIntentStatus wraps; this one returns the full
// wallet-channel payload). The poll below is the web port of native
// waitForPaymentIntentSettlement (checkoutPaymentIntent.ts) with the
// auctions.ts waitForAuctionPayment conventions: a still-open attempt at
// exhaustion reports 'pending', never upgraded; a fresh next-action URL
// (3DS/SCA) mid-flight is surfaced to the caller, which owns the
// window.open.

export async function getPaymentIntentStatus(
  intentId: string,
  signal?: AbortSignal,
): Promise<PaymentIntentPayload> {
  const payload = await fetchJson<{ ok: true; intent: PaymentIntentPayload }>(
    `/payments/intents/${encodeURIComponent(intentId)}`,
    undefined,
    // Never let GET-dedup fold a poll into a stale in-flight response.
    { signal, skipDedup: true },
  );
  return payload.intent;
}

const INTENT_POLL_ATTEMPTS = 12;
const INTENT_POLL_INTERVAL_MS = 1_500;
/** Extended polling for 3DS/SCA re-authentication: up to ~5 minutes. */
const INTENT_SCA_POLL_ATTEMPTS = 100;
const INTENT_SCA_POLL_INTERVAL_MS = 3_000;

const waitMs = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export type TopupSettlementStatus = 'succeeded' | 'failed' | 'pending' | 'aborted';

export interface TopupSettlementResult {
  status: TopupSettlementStatus;
  /** Last intent the poll observed — carries failureCode/failureMessage
   *  on 'failed', and the nextActionUrl/next status evidence otherwise. */
  intent: PaymentIntentPayload | null;
}

export async function waitForTopupSettlement(
  intentId: string,
  options: {
    /** A fresh provider action URL (hosted checkout / 3DS challenge) —
     *  the component owns the window.open. */
    onNextActionUrl?: (url: string) => void;
    /** Returning false aborts the poll (sheet closed / unmounted). */
    shouldContinue?: () => boolean;
    signal?: AbortSignal;
  } = {},
): Promise<TopupSettlementResult> {
  const shouldContinue = options.shouldContinue ?? (() => true);
  let maxAttempts = INTENT_POLL_ATTEMPTS;
  let intervalMs = INTENT_POLL_INTERVAL_MS;
  let openedActionUrl: string | null = null;
  let latest: PaymentIntentPayload | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (!shouldContinue()) {
      return { status: 'aborted', intent: latest };
    }

    try {
      const intent = await getPaymentIntentStatus(intentId, options.signal);
      latest = intent;
      const status = intent.status.trim().toLowerCase();

      if (status === 'succeeded') {
        return { status: 'succeeded', intent };
      }
      if (status === 'failed' || status === 'cancelled') {
        return { status: 'failed', intent };
      }

      // A provider action surfacing mid-flight (3DS/SCA challenge, a
      // redirect the first open missed) is handed to the caller once per
      // URL, and the poll widens to the SCA budget while it is open.
      if (
        (status === 'requires_action' || status === 'requires_confirmation') &&
        intent.nextActionUrl
      ) {
        if (intent.nextActionUrl !== openedActionUrl) {
          openedActionUrl = intent.nextActionUrl;
          options.onNextActionUrl?.(intent.nextActionUrl);
        }
        maxAttempts = INTENT_SCA_POLL_ATTEMPTS;
        intervalMs = INTENT_SCA_POLL_INTERVAL_MS;
      }
    } catch {
      // A read failure isn't a payment failure — keep polling.
    }

    if (attempt < maxAttempts - 1) {
      await waitMs(intervalMs);
    }
  }

  return { status: 'pending', intent: latest };
}

// ── Mint / burn writes ────────────────────────────────────────────────

export async function mintIze(input: {
  userId: string;
  fiatAmount: number;
  fiatCurrency?: string;
  paymentIntentId?: string;
  metadata?: Record<string, unknown>;
}) {
  return fetchJson<MintIzeResponse>('/wallet/1ze/mint', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function burnIze(input: {
  userId: string;
  izeAmount: number;
  fiatCurrency?: string;
  payoutRequestId?: string;
  metadata?: Record<string, unknown>;
}) {
  return fetchJson<BurnIzeResponse>('/wallet/1ze/burn', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

// ── Attempt keys ──────────────────────────────────────────────────────

/** Fresh key for one user-initiated top-up attempt. The mint-quote route
 *  claims `wallet_mint:<userId>:<key>` inside its transaction, so a retry
 *  of the same attempt replays the stored response instead of minting a
 *  second payment intent. */
export function newTopupAttemptKey(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
  return `web-tu-${rand}`;
}
