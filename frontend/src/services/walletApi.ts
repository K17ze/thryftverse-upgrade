import { fetchJson } from '../lib/apiClient';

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

/** The payout frequencies the schedule PUT admits (094_payout_scheduling.sql
 *  CHECK + the route's zod enum — one vocabulary, stated by the backend). */
export type PayoutScheduleFrequency = 'on_demand' | 'weekly' | 'biweekly' | 'monthly';

export interface PayoutAccountPayload {
  id: number;
  userId: string;
  gatewayId: string;
  providerAccountRef: string;
  countryCode: string | null;
  currency: string;
  status: 'pending' | 'active' | 'disabled';
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  /** Payout-schedule state (094_payout_scheduling.sql). Optional: a backend
   *  predating the schedule columns omits them, and the surfaces that show
   *  the schedule fail closed on their absence rather than defaulting it —
   *  the same degrade rule as `nextCursor` on the ledger reads. */
  payoutSchedule?: PayoutScheduleFrequency | string | null;
  /** 0–6 (JS getDay convention). Null = the account never stated one; the
   *  sweep's next-cycle computation defaults to Monday itself. */
  payoutDayOfWeek?: number | null;
  /** The minimum a scheduled payout waits for, in GBP major units. The
   *  sweep compares the available balance against it; 0 is the migration
   *  default, not a promise of "no minimum". */
  payoutMinimumGbp?: number | null;
  /** The backend-computed next scheduled payout instant, or null when no
   *  payout is scheduled (on_demand, or the sweep stood down). Never
   *  recomputed on the client. */
  nextScheduledPayoutAt?: string | null;
}

export interface PayoutRequestPayload {
  id: string;
  userId: string;
  payoutAccountId: number;
  amountGbp: number;
  amountCurrency: string;
  money: MoneyPayload | null;
  status: 'requested' | 'processing' | 'paid' | 'failed' | 'cancelled';
  providerPayoutRef: string | null;
  failureReason: string | null;
  /** The fee statement persisted on the request row (backend migration
   *  411) — what the request was charged, restated on every acknowledged
   *  replay and lookup. Null (or absent on a backend predating the
   *  statement columns) when the row carries no statement: receipts render
   *  no fee line for those — never a client-side fee. */
  fee?: { amountGbp: number; currency: string } | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface StripeConnectStatusPayload {
  hasConnectAccount: boolean;
  stripeAccountId?: string;
  status?: string;
  chargesEnabled?: boolean;
  payoutsEnabled?: boolean;
  onboardingUrl?: string | null;
  requirementsCurrentlyDue?: string[];
  payoutPolicySupported?: boolean;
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

interface CreateIzeMintQuoteResponse {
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

interface ListPayoutAccountsResponse {
  ok: true;
  items: PayoutAccountPayload[];
}

interface CreatePayoutAccountResponse {
  ok: true;
  item: PayoutAccountPayload;
}

interface CreatePayoutRequestResponse {
  ok: true;
  payoutRequest: PayoutRequestPayload;
  /** The fee this request was charged, stated by the server — derived from
   *  the row the server persisted, so the 201, an idempotent replay and
   *  the key lookup all restate the same statement (currently zero: the
   *  rail charges none). Null when the row carries no statement (a row
   *  predating the statement columns) — callers then render no fee line,
   *  never a client-side fee. */
  fee?: { amountGbp: number; currency: string } | null;
  balance?: {
    sellerPayableBeforeRequestGbp: number;
    sellerPayableAfterRequestGbp: number;
  };
}

interface ListPayoutRequestsResponse {
  ok: true;
  items: PayoutRequestPayload[];
  /** Opaque keyset cursor for the next page — null/absent when the list
   *  is exhausted. Older backends omit it; callers must degrade to a
   *  single page rather than assume more pages exist. */
  nextCursor?: string | null;
}

export interface PayoutRequestsPage {
  items: PayoutRequestPayload[];
  nextCursor: string | null;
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

interface WalletIzePositionResponse {
  ok: true;
  userId: string;
  rate: {
    currency: string;
    ratePerGram: number;
    source: string;
    fetchedAt: string;
    expiresAt: string;
    isFallback: boolean;
    isOverride: boolean;
  };
  balances: {
    userIze: number;
    userFiatValue: number;
    availableIze: number;
    reservedForOrders: number;
    redemptionInProgress: number;
    otherHolds: number;
    pendingDeposit: number;
    unsettledSaleProceeds: number;
    settledCustomerClaim: number;
    withdrawable: number;
    safeguarded: boolean;
    safeguardingPartner: string | null;
    /** WS4: URL to the safeguarding evidence document. */
    safeguardingEvidenceUrl?: string | null;
    /** WS4: URL to the safeguarding terms. */
    safeguardingTermsUrl?: string | null;
    snapshotSequence: number;
    serverTimestamp: string;
    reconciliationState: 'reconciled' | 'reconciling' | 'break';
    outstandingIze: number;
    circulatingIze?: number;
    supplyDeltaIze?: number;
    supplyParityRatio?: number | null;
    liquidityBufferIze?: number | null;
  };
}

export async function getIzeQuote(input: {
  fiatCurrency?: string;
  fiatAmount?: number;
  izeAmount?: number;
  forceRefresh?: boolean;
}) {
  const providedCount = Number(input.fiatAmount !== undefined) + Number(input.izeAmount !== undefined);
  if (providedCount !== 1) {
    throw new Error('Provide exactly one of fiatAmount or izeAmount for getIzeQuote');
  }

  const query = buildQuery({
    fiatCurrency: input.fiatCurrency ?? 'GBP',
    fiatAmount: input.fiatAmount,
    izeAmount: input.izeAmount,
    forceRefresh: input.forceRefresh,
  });

  return fetchJson<IzeQuoteResponse>(`/wallet/1ze/quote${query}`);
}

export async function getIzeFxQuote(input: {
  fromCurrency: string;
  toCurrency: string;
  amount: number;
  forceRefresh?: boolean;
}) {
  const query = buildQuery({
    fromCurrency: input.fromCurrency,
    toCurrency: input.toCurrency,
    amount: input.amount,
    forceRefresh: input.forceRefresh,
  });

  return fetchJson<IzeFxQuoteResponse>(`/wallet/1ze/fx-quote${query}`);
}

export async function createPaymentIntent(input: {
  userId?: string;
  gatewayId?: string;
  instrumentId?: number;
  channel: Extract<PaymentIntentChannel, 'wallet_topup' | 'wallet_withdrawal'>;
  money: Pick<MoneyPayload, 'currency' | 'minorAmount'>;
  idempotencyKey?: string;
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
  metadata?: Record<string, unknown>;
}) {
  return fetchJson<CreateIzeMintQuoteResponse>('/wallet/1ze/mint/quote', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function createStripeIntentSheet(intentId: string) {
  return fetchJson<StripeIntentSheetConfiguration & { ok: true }>(
    `/v2/payments/intents/${encodeURIComponent(intentId)}/sheet`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }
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
  } = {}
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
    }
  );
}

export async function listPayoutAccounts(userId: string) {
  const payload = await fetchJson<ListPayoutAccountsResponse>(
    `/users/${encodeURIComponent(userId)}/payout-accounts`
  );

  return payload.items;
}

export async function createStripeConnectAccount(userId: string) {
  return fetchJson<{
    ok: true;
    stripeAccountId: string;
    status: string;
  }>(`/users/${encodeURIComponent(userId)}/stripe-connect/account`, {
    method: 'POST',
  });
}

export async function createStripeConnectOnboardingLink(userId: string) {
  return fetchJson<{
    ok: true;
    onboardingUrl: string;
  }>(`/users/${encodeURIComponent(userId)}/stripe-connect/onboarding-link`, {
    method: 'POST',
  });
}

export async function getStripeConnectStatus(userId: string) {
  return fetchJson<{ ok: true } & StripeConnectStatusPayload>(
    `/users/${encodeURIComponent(userId)}/stripe-connect/status`
  );
}

export async function createPayoutAccount(
  userId: string,
  input: {
    gatewayId?: string;
    providerAccountRef?: string;
    countryCode?: string;
    currency?: string;
    status?: 'pending' | 'active' | 'disabled';
    metadata?: Record<string, unknown>;
  }
) {
  const payload = await fetchJson<CreatePayoutAccountResponse>(
    `/users/${encodeURIComponent(userId)}/payout-accounts`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }
  );

  return payload.item;
}

interface UpdatePayoutScheduleResponse {
  ok: true;
  payoutAccountId: number;
  schedule: PayoutScheduleFrequency;
  /** The backend-computed next scheduled payout for the new schedule —
   *  null for on_demand. The client renders this value, never recomputes
   *  it (the sweep's cycle arithmetic is the server's). */
  nextScheduledPayoutAt: string | null;
}

/**
 * Switch a payout account's schedule (PUT /users/:userId/payout-schedule).
 * `payoutAccountId` is required by the route — the schedule lives on the
 * account row. Omitted `payoutDayOfWeek`/`minimumGbp` let the server apply
 * its own defaults; callers switch to on_demand without inventing either.
 * The mutation is idempotent by nature (setting the same schedule twice is
 * the same write), so a lost response is reconciled by re-reading the
 * account, not by a key.
 */
export async function updatePayoutSchedule(
  userId: string,
  input: {
    payoutAccountId: number;
    schedule: PayoutScheduleFrequency;
    payoutDayOfWeek?: number;
    minimumGbp?: number;
  }
) {
  return fetchJson<UpdatePayoutScheduleResponse>(
    `/users/${encodeURIComponent(userId)}/payout-schedule`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        payoutAccountId: input.payoutAccountId,
        schedule: input.schedule,
        payoutDayOfWeek: input.payoutDayOfWeek,
        minimumGbp: input.minimumGbp,
      }),
    }
  );
}

export async function createPayoutRequest(
  userId: string,
  input: {
    payoutAccountId: number;
    amountGbp?: number;
    amount?: number;
    amountCurrency?: string;
    idempotencyKey?: string;
    metadata?: Record<string, unknown>;
  }
) {
  return fetchJson<CreatePayoutRequestResponse>(
    `/users/${encodeURIComponent(userId)}/payout-requests`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        payoutAccountId: input.payoutAccountId,
        amountGbp: input.amountGbp,
        amount: input.amount,
        amountCurrency: input.amountCurrency ?? 'GBP',
        idempotencyKey: input.idempotencyKey,
        metadata: input.metadata,
      }),
    }
  );
}

/**
 * Page of payout requests (newest first). The endpoint accepts an opaque
 * `cursor` (absent = first page) and returns `nextCursor` (null =
 * exhausted). Backends that predate the contract omit nextCursor — the
 * caller then sees a single page, never a phantom continuation.
 */
export async function listPayoutRequests(
  userId: string,
  options?: { limit?: number; cursor?: string | null }
): Promise<PayoutRequestsPage> {
  const query = buildQuery({ limit: options?.limit, cursor: options?.cursor ?? undefined });
  const payload = await fetchJson<ListPayoutRequestsResponse>(
    `/users/${encodeURIComponent(userId)}/payout-requests${query}`
  );
  return { items: payload.items, nextCursor: payload.nextCursor ?? null };
}

// ── Unknown-outcome reconciliation ──────────────────────────────────
//
// When a POST /users/:userId/payout-requests response is lost (network
// timeout), the client cannot tell whether the payout was created. This
// lookup resolves the ambiguity by querying the backend by idempotency key.
//
// The payout row is the commit record: the POST inserts it in the same
// transaction as the ledger legs, behind FOR UPDATE locks (payout_accounts,
// seller_payable) that a concurrent payout can hold past the client's
// timeout — so a missing row never proves the payout absent. Returns one
// of two states:
//   - 'acknowledged': the payout exists, body contains the payout request
//   - 'processing': no committed payout is visible yet (the original POST
//     may still be committing), or the lookup transiently failed. The
//     caller must keep its idempotency key and command — clearing the key
//     on absence would let a retry mint a second payout beside the first.

import type { LookupResult } from '../hooks/useUnknownOutcomeReconciliation';

export async function lookupPayoutByIdempotencyKey(
  userId: string,
  idempotencyKey: string,
): Promise<LookupResult<PayoutRequestPayload>> {
  try {
    const payload = await fetchJson<{
      ok: true;
      status: 'acknowledged' | 'processing';
      payoutRequest?: PayoutRequestPayload;
    }>(
      `/users/${encodeURIComponent(userId)}/payout-requests/lookup-by-key/${encodeURIComponent(idempotencyKey)}`,
    );
    if (payload.status === 'acknowledged' && payload.payoutRequest) {
      return { status: 'acknowledged', value: payload.payoutRequest };
    }
    return { status: 'processing' };
  } catch {
    // A 404 can race the payout POST's uncommitted transaction (its row is
    // inserted behind FOR UPDATE locks that can outlive the client's
    // timeout). Absence is never proof, so every failure — 404 included —
    // keeps the caller polling with its key. Never 'safe_to_retry'.
    return { status: 'processing' };
  }
}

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

// Custody/funds truthfulness: a failed position lookup must surface as an
// error — never as a fabricated balance. Callers (useWalletData,
// useConvertData, useCheckoutData) all handle rejections.
export async function getIzePosition(userId: string, fiatCurrency = 'GBP') {
  return fetchJson<WalletIzePositionResponse>(
    `/wallet/1ze/${encodeURIComponent(userId)}/position?fiatCurrency=${encodeURIComponent(fiatCurrency)}`
  );
}

// Convert 1ze to Fiat (for withdrawal)
//
// At-par model: 1 1ZE = $1.00 USD with a transparent
// FX spread disclosed in basis points. The backend returns the full
// breakdown — principal, fee, net — so the client never hardcodes a fee rate.
export interface ConvertQuotePayload {
  izeAmount: number;
  principalAmount: number;
  feeAmount: number;
  feeBps: number;
  netFiatAmount: number;
  fiatCurrency: string;
  rateUsed: number;
  /**
   * Quote validity contract (preview and execution emit it identically):
   * where the reference rate came from, when it was observed, and how long
   * the quote holds. Optional for backward compatibility with payloads
   * minted before the contract — surfaces render a real countdown only when
   * `expiresAt` is present, never a fabricated validity window.
   */
  rateSource?: string;
  observedAt?: string;
  expiresAt?: string;
  validForSeconds?: number;
}

interface ConvertIzeToFiatResponse {
  ok: true;
  userId: string;
  wallet: {
    onezeBalanceUnits: number;
    onezeBalance: number;
    fiatBalanceMinor: number;
    fiatBalance: number;
  };
  conversion: ConvertQuotePayload;
}

interface ConvertQuoteResponse {
  ok: true;
  conversion: ConvertQuotePayload;
}

/**
 * Fetch a non-binding preview quote for converting 1ZE → fiat.
 *
 * Calls the same `/wallet/convert-1ze-to-fiat` endpoint with a `preview`
 * flag so no ledger mutation occurs. The returned `conversion` shape is
 * identical to the real execution response, giving the UI an exact
 * principal/fee/net breakdown to disclose before confirmation (MiCA EMT
 * transparent-fee requirement).
 */
export async function getConvertQuote(input: {
  userId: string;
  izeAmount: number;
  fiatCurrency?: string;
}) {
  return fetchJson<ConvertQuoteResponse>('/wallet/convert-1ze-to-fiat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userId: input.userId,
      izeAmount: input.izeAmount,
      fiatCurrency: input.fiatCurrency ?? 'GBP',
      preview: true,
    }),
  });
}

export async function convertIzeToFiat(input: {
  userId: string;
  izeAmount: number;
  fiatCurrency?: string;
  idempotencyKey?: string;
}) {
  return fetchJson<ConvertIzeToFiatResponse>('/wallet/convert-1ze-to-fiat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userId: input.userId,
      izeAmount: input.izeAmount,
      fiatCurrency: input.fiatCurrency ?? 'GBP',
      idempotencyKey: input.idempotencyKey,
    }),
  });
}

// ── Unknown-outcome reconciliation for conversions ──────────────────
//
// When a POST /wallet/convert-1ze-to-fiat response is lost (network
// timeout, process death, offline-queue capture), the client cannot tell
// whether the conversion committed. This lookup resolves the ambiguity by
// querying the wallet_idempotency_keys record the claim-before-mutate flow
// writes atomically with the burn+credit — the same contract
// lookupPayoutByIdempotencyKey exposes for payout requests.
//
//   - 'acknowledged': a conversion committed under this key; value is the
//     stored `conversion` payload (receipt truth, not a reconstruction)
//   - 'processing': a pending claim, transient lookup failure, or no committed
//     result visible yet. The original POST may still be committing, so callers
//     must retain its key and command.
export async function lookupConversionByIdempotencyKey(
  userId: string,
  idempotencyKey: string,
): Promise<LookupResult<ConvertQuotePayload>> {
  try {
    const payload = await fetchJson<{
      ok: true;
      status: 'acknowledged' | 'processing';
      conversion?: ConvertQuotePayload;
    }>(
      `/wallet/1ze/${encodeURIComponent(userId)}/conversions/lookup-by-key/${encodeURIComponent(idempotencyKey)}`,
    );
    if (payload.status === 'acknowledged' && payload.conversion) {
      return { status: 'acknowledged', value: payload.conversion };
    }
    return { status: 'processing' };
  } catch (error: unknown) {
    const status = (error as { status?: number }).status;
    // The backend's idempotency row is committed in the same transaction as
    // the conversion. A 404 can therefore race an uncommitted POST; it does
    // not prove the operation absent and must never authorize a fresh key.
    if (status === 404) return { status: 'processing' };
    return { status: 'processing' };
  }
}

// Buy 1ze using Fiat Balance
//
// At-par model: the user pays principal + fee and receives principal in 1ZE.
// The backend returns the transparent breakdown so the UI can disclose the
// fee in basis points before confirmation (MiCA EMT).
interface BuyIzeResponse {
  ok: true;
  userId: string;
  wallet: {
    onezeBalanceUnits: number;
    onezeBalance: number;
    fiatBalanceMinor: number;
    fiatBalance: number;
  };
  purchase: {
    fiatAmount: number;
    /** Principal fiat amount — the portion that becomes 1ZE at par. */
    principalFiat: number;
    /** Fee charged on load (transparent line item). */
    feeFiat: number;
    /** Fee in basis points (e.g. 200 = 2%). */
    feeBps: number;
    fiatCurrency: string;
    izeAmount: number;
    rateUsed: number;
  };
}

export async function buyIze(input: {
  userId: string;
  fiatAmount: number;
  fiatCurrency?: string;
  idempotencyKey?: string;
}) {
  return fetchJson<BuyIzeResponse>('/wallet/buy-1ze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userId: input.userId,
      fiatAmount: input.fiatAmount,
      fiatCurrency: input.fiatCurrency ?? 'GBP',
      idempotencyKey: input.idempotencyKey,
    }),
  });
}

/** Receipt truth for one committed fiat → 1ZE purchase. */
export interface BuyIzePurchase {
  fiatAmount: number;
  principalFiat: number;
  feeFiat: number;
  feeBps: number;
  fiatCurrency: string;
  izeAmount: number;
  rateUsed: number;
}

/**
 * Authoritative lookup for one previously submitted `buy_1ze` key.
 *
 * The buy writes the same `wallet_idempotency_keys` row the sell conversion
 * writes, but under a different `operation` name — and the shared lookup route
 * only matched the sell direction, so a lost buy response could not be
 * reconciled at all: the client either retried blind or left the buyer unsure
 * whether the debit happened. `operation=buy_1ze` selects the buy row.
 */
export async function lookupBuyIzeByIdempotencyKey(
  userId: string,
  idempotencyKey: string,
): Promise<LookupResult<BuyIzePurchase>> {
  try {
    const payload = await fetchJson<{
      ok: true;
      status: 'acknowledged' | 'processing';
      purchase?: BuyIzePurchase | null;
    }>(
      `/wallet/1ze/${encodeURIComponent(userId)}/conversions/lookup-by-key/${encodeURIComponent(idempotencyKey)}?operation=buy_1ze`,
    );
    if (payload.status === 'acknowledged' && payload.purchase) {
      return { status: 'acknowledged', value: payload.purchase };
    }
    return { status: 'processing' };
  } catch {
    // Same rule as the sell lookup: absence is never proof, so keep the
    // original key rather than authorizing a fresh command.
    return { status: 'processing' };
  }
}

// ── Seller wallet: pending vs available balance ───────────────────────
//
// The canonical money read. The /wallets/:id/snapshot pair this replaced is
// deliberately not wired here: its GET answers with a client-asserted blob
// whose only writer (POST /wallets/:id/snapshot) has no callers in this app
// or the web port, so every reader saw "Unavailable" forever. The web port
// documents the same rejection (web useWithdrawData / commerce.ts).
/**
 * Why an amount is not available, as stated by the read that lists it.
 * The set is the closed projection in the balances route (its CASE is written
 * against the states `orders_status_check` admits — migration 313), so a value
 * outside it means the backend changed shape: the display layer then says a
 * generic hold, it does not guess. 'unknown' is the backend's own
 * admitted value for a row it cannot explain — never a client's invention.
 */
export type SellerEarningsHoldReason =
  | 'awaiting_delivery'
  | 'delivery_exception'
  | 'release_not_scheduled'
  | 'protection_window'
  | 'release_due'
  | 'unknown';

export interface SellerWalletBalanceItem {
  orderId: string;
  listingTitle: string | null;
  amountGbp: number;
  orderStatus: string;
  deliveredAt: string | null;
  releaseScheduledAt: string | null;
  /** Stated by the server's projection, in the server's own clock judgement. */
  holdReason: SellerEarningsHoldReason | string;
  /** The server's answer to "has the release window passed". The device does
   *  not decide this: a phone clock cannot judge an escrow window. */
  releaseWindowClosed: boolean;
}

export interface SellerWalletBalancesResponse {
  ok: true;
  balances: {
    availableGbp: number;
    pendingGbp: number;
    heldInReserveGbp: number;
    /** Money held by a failed delivery. Its own total, never part of
     *  pendingGbp — the two figures are stated separately so they cannot be
     *  summed into a number the backend never computed. */
    exceptionHeldGbp: number;
  };
  pendingBreakdown: SellerWalletBalanceItem[];
  /** True count behind the capped breakdown. The backend sends it precisely so
   *  the surface can say how much of the list it is showing; without it a
   *  truncated list reads as the whole story. */
  pendingOrderCount: number;
  exceptionHeldCount: number;
}

export async function getSellerWalletBalances(userId: string) {
  return fetchJson<SellerWalletBalancesResponse>(
    `/users/${encodeURIComponent(userId)}/wallet/balances`
  );
}

export interface WalletLedgerItem {
  id: number;
  walletId: string;
  txId: string;
  asset: string;
  amount: number;
  /** Major units for FIAT, 1ZE units for 1ZE — display-ready, sign preserved. */
  amountDisplay: number;
  balanceAfter: number;
  balanceAfterDisplay: number;
  /** Wallet fiat currency for FIAT rows ('GBP' etc.), '1ZE' otherwise. */
  currency?: string;
  kind: string;
  refType: string | null;
  refId: string | null;
  /**
   * Settlement state of the withdrawal this row belongs to — stated by the
   * backend from the live withdrawals row it joins (G1). Present only on the
   * withdrawal-reservation row; null/absent for every other kind and for
   * older backends. Fail-closed: no value, no status chip.
   */
  settlementStatus?: 'pending' | 'complete' | 'failed' | 'canceled' | null;
  anchorValueInInr: number | null;
  goldRateInrPerG: number | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

interface WalletLedgerResponse {
  ok: true;
  wallet: unknown;
  items: WalletLedgerItem[];
  /** Opaque keyset cursor (id DESC) for the next page — null/absent when
   *  exhausted. Mirrors /users/:userId/market-history. Older backends omit
   *  it; the caller then treats the first page as the whole ledger. */
  nextCursor?: string | null;
}

/**
 * Fetch one page of the wallet ledger (newest first). `cursor` is the
 * opaque `nextCursor` from the previous page — absent = first page. The
 * response's `nextCursor` is null when the ledger is exhausted, so callers
 * paginate on `response.nextCursor != null` rather than on a filled page.
 */
export async function getWalletLedger(
  userId: string,
  options?: { asset?: 'ALL' | '1ZE' | 'FIAT'; limit?: number; cursor?: string | null }
) {
  const params = new URLSearchParams();
  params.set('asset', options?.asset ?? 'ALL');
  params.set('limit', String(options?.limit ?? 100));
  if (options?.cursor) params.set('cursor', options.cursor);
  return fetchJson<WalletLedgerResponse>(
    `/wallet/1ze/${encodeURIComponent(userId)}/ledger?${params.toString()}`
  );
}
