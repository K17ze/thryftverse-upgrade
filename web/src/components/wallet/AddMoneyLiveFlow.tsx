'use client';

/**
 * AddMoneyLiveFlow — the live-mode body of AddMoneySheet, the web port of
 * native frontend/src/components/wallet/AddMoneySheet.tsx.
 *
 * Two real funding sources, same as native:
 *  - "Card or Apple Pay" — external fiat → 1ZE via createIzeMintQuote
 *    (the quote provisions the wallet_topup payment intent), then the
 *    provider checkout handoff.
 *  - "Fiat balance" — the wallet's default fiat pocket → 1ZE via
 *    payouts.buyIze (same route ConvertFormSection's buy direction uses).
 *
 * Browser collection parity (task constraint — no faked Stripe element):
 * the sheet route's payload is a NATIVE-SDK PaymentSheet config
 * (clientSecret + customerSession + a thryftverse:// returnUrl), never a
 * hosted page. So the flow evaluates the intent's real surface:
 *   - status 'succeeded'              → success receipt
 *   - intent.nextActionUrl            → real hosted checkout — open it in
 *     a new tab, show a pending receipt, poll GET /payments/intents/:id
 *     until it settles (succeeded/failed) or the budget exhausts
 *   - stripe clientSecret (sheet cfg) → honest "finish in the app" state:
 *     the quote and intent are real, nothing was charged, and the same
 *     poll still upgrades the receipt if the user pays on mobile
 *   - terminal failure                → real failureCode/failureMessage
 * A lost POST response resolves to the 'unknown' state — Check status
 * re-reads the wallet rather than retrying blind.
 */

import { useEffect, useRef, useState } from 'react';
import { loadStripe } from '@stripe/stripe-js';
import { clearPendingTopupReturn, loadPendingTopupReturn, savePendingTopupReturn, walletTopupReturnUrl } from './topupReturnRecovery';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Spinner } from '@/components/ui/Spinner';
import { Icon, type AppIconName } from '@/components/ui/Icon';
import { useToast } from '@/components/ui/Toast';
import { parseApiError } from '@/lib/api/http';
import { isOutcomeAmbiguous } from '@/components/flagship/UnknownOutcomeState';
import { useSession } from '@/lib/session/SessionProvider';
import { formatPrice } from '@/lib/utils/format';
import { CURRENCIES } from '@/lib/constants/currencies';
import * as fxService from '@/lib/api/services/fx';
import * as payoutsService from '@/lib/api/services/payouts';
import * as topupService from '@/lib/api/services/walletTopup';
import { walletKeys } from './walletKeys';
import { formatIze, round2, sanitizeAmount } from './convertViewModel';

type FundingSource = 'card' | 'fiat_balance';

type LiveStep = 'input' | 'processing' | 'receipt';

type LiveReceipt =
  | { kind: 'success'; title: string; subtitle: string }
  | { kind: 'pending'; title: string; subtitle: string; actionUrl?: string }
  | { kind: 'browser_checkout'; title: string; subtitle: string }
  | { kind: 'error'; title: string; subtitle: string }
  | { kind: 'unknown'; title: string; subtitle: string };

interface AddMoneyLiveFlowProps {
  open: boolean;
  onClose: () => void;
  /** Wallet currency the amount is denominated in (GBP on the live read). */
  currency: string;
  /** Position-read reconciliation state — 'break' halts mint/burn
   *  server-side, so the confirm stays disabled with an honest note
   *  instead of submitting a write the API must reject. */
  izeReconciliation?: string | null;
}

/**
 * Estimated load fee used only while a backend quote is in flight or
 * unavailable — the backend quote/response is the source of truth; these
 * are clearly-labelled estimates so the user is never shown a fabricated
 * exact fee. Card rail matches MINT_QUOTE_TOPUP_FEE_BASIS_POINTS (100);
 * the fiat-balance rail matches PLATFORM_LOAD_FEE_BPS (200) on buy-1ze.
 */
const CARD_FEE_BPS_ESTIMATE = 100;
const FIAT_FEE_BPS_ESTIMATE = 200;

const PRESETS = [20, 50, 100, 250];

const SOURCE_OPTIONS: {
  id: FundingSource;
  name: string;
  icon: AppIconName;
}[] = [
  { id: 'card', name: 'Card or Apple Pay', icon: 'card' },
  { id: 'fiat_balance', name: 'Fiat balance', icon: 'wallet' },
];

export function AddMoneyLiveFlow({
  open,
  onClose,
  currency,
  izeReconciliation = null,
}: AddMoneyLiveFlowProps) {
  const { show } = useToast();
  const queryClient = useQueryClient();
  const { user } = useSession();

  const [amountStr, setAmountStr] = useState('50');
  const [source, setSource] = useState<FundingSource>('card');
  const [step, setStep] = useState<LiveStep>('input');
  const [receipt, setReceipt] = useState<LiveReceipt | null>(null);
  const [processingLabel, setProcessingLabel] = useState('');

  /**
   * Backend quote fetched as a live preview for the card path. Held in
   * state so the review step renders the authoritative fee breakdown, and
   * reused on confirm to avoid minting a second PaymentIntent. `null`
   * while loading or when the current amount is not eligible.
   */
  const [cardQuote, setCardQuote] = useState<{
    response: topupService.CreateIzeMintQuoteResult;
    idempotencyKey: string;
    fingerprint: string;
    expiresAtMs: number;
  } | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);

  // Persisted across retries of the same buy: the backend replays a
  // stored response for a repeated (userId, 'buy_1ze', key) — a retry
  // after a lost response must not debit fiat and mint 1ZE twice. Resets
  // when the amount changes or on success.
  const fiatBuyKeyRef = useRef<string | null>(null);

  // Generation token — bumped when the sheet (re)opens, closes, or a new
  // confirm starts, so a stale settlement poll can never write a receipt.
  const pollGenRef = useRef(0);

  const walletCurrency = currency.trim().toUpperCase();
  const currencySymbol =
    (CURRENCIES as Record<string, { symbol?: string }>)[walletCurrency]?.symbol ??
    currency;
  const numericAmount = Number(amountStr) || 0;
  const isOperational = izeReconciliation !== 'break';

  // ── The fiat pocket the balance rail debits — the same
  //    /wallets/:id/currency-balances read the convert composer gates on;
  //    seller payable (data.available) is a different ledger and must
  //    never stand in for it. ──
  const pocketsQuery = useQuery({
    queryKey: [...walletKeys.root, 'topup-pockets', user?.id],
    enabled: open && !!user?.id,
    staleTime: 30_000,
    queryFn: ({ signal }) => fxService.getCurrencyBalances(user!.id, signal),
  });
  const fiatPocket = pocketsQuery.data;
  const pocketCurrency = fiatPocket?.fiatCurrency ?? walletCurrency;
  const pocketMajor = fiatPocket
    ? fxService.minorUnitsToMajor(fiatPocket.fiatBalanceMinor, fiatPocket.fiatCurrency)
    : 0;

  // USD→pocket pair rate powers the labelled "1ZE received" estimate —
  // the same read the convert composer's buy direction uses.
  const pairRateQuery = useQuery({
    queryKey: [...walletKeys.root, 'topup-pair', pocketCurrency],
    enabled: open && !!fiatPocket && numericAmount > 0,
    staleTime: 60_000,
    queryFn: ({ signal }) => fxService.getFxPairRate('USD', pocketCurrency, signal),
  });
  const usdPerUnitRate = pairRateQuery.data ? Number(pairRateQuery.data.rate) : NaN;

  // Reset internal state whenever the sheet is reopened — and abort any
  // settlement poll still running from a previous attempt.
  useEffect(() => {
    if (open) {
      pollGenRef.current += 1;
      setSource('card');
      setAmountStr('50');
      setStep('input');
      setReceipt(null);
      setCardQuote(null);
      setQuoteLoading(false);
      fiatBuyKeyRef.current = null;
    }
  }, [open]);

  // A changed amount/currency is a different purchase — the stored
  // payload hash would mismatch, so the key resets with the inputs.
  useEffect(() => {
    fiatBuyKeyRef.current = null;
  }, [amountStr, walletCurrency]);

  // ── Card path: debounced live quote so the review shows the
  //    authoritative fee breakdown instead of a client-side estimate.
  //    Mirrors native: the quote carries the PaymentIntent, reused on
  //    confirm while still valid — no duplicate intent is minted. ──
  useEffect(() => {
    if (!open || source !== 'card') return;
    const amount = round2(numericAmount);
    if (!user?.id || !isOperational || !Number.isFinite(amount) || amount <= 0) {
      setCardQuote(null);
      setQuoteLoading(false);
      return;
    }

    let cancelled = false;
    setQuoteLoading(true);
    const handle = setTimeout(async () => {
      const fingerprint = `${user.id}:${walletCurrency}:${amount.toFixed(2)}`;
      const idempotencyKey = `wallet_topup_${user.id}_${Date.now()}`;
      try {
        const response = await topupService.createIzeMintQuote({
          userId: user.id,
          fiatAmount: amount,
          fiatCurrency: walletCurrency,
          idempotencyKey,
          returnUrl:
            typeof window !== 'undefined'
              ? `${window.location.origin}/wallet`
              : undefined,
          metadata: {
            source: 'web_wallet_addmoney_sheet_quote_preview',
            enteredAmount: amount,
          },
        });
        if (cancelled) return;
        const expiresAtMs = response.quote.expiresAt
          ? Date.parse(response.quote.expiresAt)
          : Date.now() + response.quote.validForSeconds * 1000;
        setCardQuote({ response, idempotencyKey, fingerprint, expiresAtMs });
      } catch {
        if (cancelled) return;
        setCardQuote(null);
      } finally {
        if (!cancelled) setQuoteLoading(false);
      }
    }, 600);

    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [open, source, user?.id, numericAmount, walletCurrency, isOperational]);

  // ── Derived quote figures — the backend quote is the truth; the
  //    estimates exist only while it is in flight or unavailable. ──
  const cardOp = cardQuote?.response.operation;
  const estimateFee = (bps: number) => round2(numericAmount * (bps / 10_000));
  const estimatedNet = (bps: number) => round2(numericAmount - estimateFee(bps));
  const estimatedIze = (netFiat: number) =>
    Number.isFinite(usdPerUnitRate) && usdPerUnitRate > 0
      ? round2(netFiat / usdPerUnitRate)
      : null;

  const cardPrincipal = cardOp?.principalAmount ?? cardOp?.fiatAmount ?? numericAmount;
  const cardFee = cardOp?.feeAmount ?? cardOp?.platformFeeAmount ?? estimateFee(CARD_FEE_BPS_ESTIMATE);
  const cardTotal =
    cardOp?.totalCost ??
    // This mint-quote route charges the entered gross (the fee comes out
    // of it) — only fall back to principal+fee when no gross is present.
    (cardOp ? cardOp.fiatAmount : round2(numericAmount + cardFee));
  const cardIze = cardOp?.izeAmount ?? estimatedIze(estimatedNet(CARD_FEE_BPS_ESTIMATE));
  const cardFeeLabel = cardOp?.feeBps
    ? `Platform fee (${cardOp.feeBps} bps)`
    : cardOp
      ? 'Platform fee'
      : `Platform fee (~${CARD_FEE_BPS_ESTIMATE} bps, estimate)`;
  const cardRateLine = cardOp
    ? `1 1ZE = ${formatPrice(cardOp.ratePerGram, cardOp.fiatCurrency)}`
    : 'Live rate applied at payment';

  const fiatFeeEstimate = estimateFee(FIAT_FEE_BPS_ESTIMATE);
  const fiatIzeEstimate = estimatedIze(
    round2(numericAmount / (1 + FIAT_FEE_BPS_ESTIMATE / 10_000)),
  );

  const exceedsFiat = source === 'fiat_balance' && numericAmount > pocketMajor + 1e-9;
  const canSubmit =
    Number.isFinite(numericAmount) &&
    numericAmount > 0 &&
    !exceedsFiat &&
    isOperational &&
    (source !== 'fiat_balance' || fiatPocket != null) &&
    step === 'input';

  const settleRefresh = () => {
    void queryClient.invalidateQueries({ queryKey: walletKeys.root });
  };

  const openActionUrl = (url: string) => {
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  /**
   * After a handoff (hosted checkout tab, or the native-only sheet
   * state) the same poll upgrades the receipt to the settled verdict —
   * succeeded/failed with real copy — or leaves an honest still-pending
   * state when the budget exhausts.
   */
  const watchSettlement = async (
    intentId: string,
    pendingCopy: { title: string; subtitle: string; actionUrl?: string },
  ) => {
    const gen = ++pollGenRef.current;
    const result = await topupService.waitForTopupSettlement(intentId, {
      shouldContinue: () => pollGenRef.current === gen,
      onNextActionUrl: openActionUrl,
    });
    if (pollGenRef.current !== gen || result.status === 'aborted') return;

    if (result.status === 'succeeded') {
      if (user?.id) clearPendingTopupReturn(window.localStorage, user.id, intentId);
      settleRefresh();
      setReceipt({
        kind: 'success',
        title: 'Payment confirmed',
        subtitle:
          'Your 1ZE credit lands when the mint settles — your wallet is refreshing now.',
      });
      show('Payment confirmed', 'success');
      return;
    }
    if (result.status === 'failed') {
      if (user?.id) clearPendingTopupReturn(window.localStorage, user.id, intentId);
      setReceipt({
        kind: 'error',
        title: "Payment didn't go through",
        subtitle:
          result.intent?.failureMessage ??
          'Your payment provider declined the payment — nothing was charged.',
      });
      return;
    }
    // Exhausted the poll budget — the attempt is still genuinely open.
    setReceipt({
      kind: 'pending',
      title: pendingCopy.title,
      subtitle:
        'Still waiting on your payment provider — the credit lands when they confirm. Your wallet updates automatically.',
      actionUrl:
        pendingCopy.actionUrl ??
        result.intent?.nextActionUrl ??
        // The poll surfaced no URL the user can still act on — the
        // receipt stays honest without a dead link.
        '',
    });
  };

  const watchSettlementRef = useRef(watchSettlement);
  watchSettlementRef.current = watchSettlement;

  const restoredTopupOwnerRef = useRef<string | null>(null);
  useEffect(() => {
    pollGenRef.current += 1;
    if (!user?.id) { restoredTopupOwnerRef.current = null; return; }
    if (restoredTopupOwnerRef.current === user.id) return;
    restoredTopupOwnerRef.current = user.id;
    const pending = loadPendingTopupReturn(window.localStorage, user.id);
    if (!pending) return;
    setStep('receipt');
    setReceipt({ kind: 'pending', title: 'Checking your card top-up', subtitle: 'Your wallet credit is shown only after the server confirms payment settlement.' });
    void watchSettlementRef.current(pending.intentId, { title: 'Checking your card top-up', subtitle: '' });
  }, [user?.id]);

  // ── Card / Apple Pay → 1ZE (mirrors native handleCardAdd) ──
  const handleCardAdd = async () => {
    if (!user?.id) {
      show('Sign in to add money.', 'error');
      return;
    }
    const amount = round2(numericAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      show('Enter a valid amount to add.', 'error');
      return;
    }

    setProcessingLabel('Setting up your payment…');
    setStep('processing');
    try {
      // Reuse the live preview quote when it is still valid — a second
      // POST would mint a duplicate PaymentIntent.
      const fingerprint = `${user.id}:${walletCurrency}:${amount.toFixed(2)}`;
      const hasFreshQuote =
        cardQuote &&
        cardQuote.fingerprint === fingerprint &&
        Date.now() < cardQuote.expiresAtMs;

      let quoteResponse: topupService.CreateIzeMintQuoteResult;
      if (hasFreshQuote && cardQuote) {
        quoteResponse = cardQuote.response;
      } else {
        quoteResponse = await topupService.createIzeMintQuote({
          userId: user.id,
          fiatAmount: amount,
          fiatCurrency: walletCurrency,
          idempotencyKey: `wallet_topup_${user.id}_${Date.now()}`,
          returnUrl:
            typeof window !== 'undefined'
              ? `${window.location.origin}/wallet`
              : undefined,
          metadata: {
            source: 'web_wallet_addmoney_sheet_topup_quote',
            enteredAmount: amount,
          },
        });
      }

      const intent = quoteResponse.intent;
      const op = quoteResponse.operation;

      if (intent.status === 'succeeded') {
        settleRefresh();
        setCardQuote(null);
        const feeLine =
          (op.platformFeeAmount ?? op.feeAmount)
            ? ` · Fee ${formatPrice(op.platformFeeAmount ?? op.feeAmount ?? 0, op.fiatCurrency)}`
            : '';
        setReceipt({
          kind: 'success',
          title: `${formatIze(op.izeAmount)} 1ZE incoming`,
          subtitle: `${formatPrice(op.fiatAmount, op.fiatCurrency)} → 1ZE at par${feeLine}. Credited once your payment provider confirms settlement.`,
        });
        setStep('receipt');
        show('Payment confirmed', 'success');
        return;
      }

      if (intent.status === 'failed' || intent.status === 'cancelled') {
        setReceipt({
          kind: 'error',
          title: "Payment didn't go through",
          subtitle:
            intent.failureMessage ??
            'Your payment provider declined the payment — nothing was charged.',
        });
        setStep('receipt');
        return;
      }

      // The intent is open — evaluate what collection surface this
      // provider exposes to a browser. For the Stripe rail that means
      // asking for the sheet payload; its shape (a PaymentSheet config,
      // not a hosted URL) decides whether a real web handoff exists.
      let sheetConfig: topupService.StripeIntentSheetConfiguration | null = null;
      let sheetError: string | null = null;
      if (intent.clientSecret && intent.gatewayId === 'stripe_americas') {
        try {
          sheetConfig = await topupService.createStripeIntentSheet(intent.id);
        } catch (error) {
          sheetError = parseApiError(
            error,
            'The secure checkout could not be opened.',
          ).message;
        }
      }

      if (intent.nextActionUrl) {
        // A real hosted checkout — hand the browser the provider URL and
        // watch the intent until it settles.
        openActionUrl(intent.nextActionUrl);
        setReceipt({
          kind: 'pending',
          title: 'Finish the payment in the new tab',
          subtitle:
            'Nothing has been charged yet — 1ZE is credited only after your payment provider confirms.',
          actionUrl: intent.nextActionUrl,
        });
        setStep('receipt');
        void watchSettlement(intent.id, {
          title: 'Finish the payment in the new tab',
          subtitle: '',
          actionUrl: intent.nextActionUrl,
        });
        return;
      }

      if (sheetConfig) {
        // Stripe.js is the browser confirmation surface. It handles a
        // required 3DS/SCA challenge; a Stripe.js success is not treated
        // as a wallet credit until the owner-scoped server intent settles.
        savePendingTopupReturn(window.localStorage, user.id, intent.id);
        const stripe = await loadStripe(sheetConfig.publishableKey);
        if (!stripe) throw new Error('Secure browser payment could not be loaded');
        const confirmation = await stripe.confirmCardPayment(sheetConfig.paymentIntentClientSecret, {
          return_url: walletTopupReturnUrl(window.location.origin, intent.id),
        });
        if (confirmation.error) throw new Error(confirmation.error.message ?? 'Card authentication did not complete');
        if (!confirmation.paymentIntent || !['succeeded', 'processing', 'requires_capture'].includes(confirmation.paymentIntent.status)) {
          throw new Error(`Payment is ${confirmation.paymentIntent?.status ?? 'unconfirmed'}`);
        }
        setReceipt({
          kind: 'browser_checkout',
          title: 'Confirming your payment',
          subtitle: `${formatPrice(op.fiatAmount, op.fiatCurrency)} → ${formatIze(op.izeAmount)} 1ZE. Your wallet will update after the payment provider confirms settlement.`,
        });
        setStep('receipt');
        void watchSettlement(intent.id, {
          title: 'Confirming your payment',
          subtitle: '',
        });
        return;
      }

      // No hosted URL and no sheet config — the provider cannot collect
      // payment in a browser at all (native's "cannot complete checkout
      // on this device" equivalent).
      setReceipt({
        kind: 'error',
        title: 'Checkout is unavailable in the browser',
        subtitle:
          sheetError ??
          'This payment provider cannot collect payment on the web in this build — nothing was charged. Try the Thryftverse app.',
      });
      setStep('receipt');
    } catch (error) {
      if (isOutcomeAmbiguous(error)) {
        // The mint-quote POST's response may have been lost after the
        // server committed — an unpaid intent is idle until paid, so the
        // honest state is "check", never a blind retry.
        setReceipt({
          kind: 'unknown',
          title: "We couldn't confirm the top-up",
          subtitle:
            'The connection dropped while setting up the payment — check your wallet before trying again, in case it went through.',
        });
      } else {
        setReceipt({
          kind: 'error',
          title: "We couldn't set up the payment",
          subtitle: parseApiError(
            error,
            'Unable to add money right now. Try again shortly.',
          ).message,
        });
      }
      setStep('receipt');
    } finally {
      setProcessingLabel('');
    }
  };

  // ── Fiat balance → 1ZE (mirrors native handleFiatBalanceAdd) ──
  const handleFiatBalanceAdd = async () => {
    if (!user?.id) {
      show('Sign in to add 1ZE.', 'error');
      return;
    }
    if (numericAmount <= 0 || exceedsFiat) {
      show('Enter a valid amount within your fiat balance.', 'error');
      return;
    }

    setProcessingLabel('Converting your balance…');
    setStep('processing');
    try {
      fiatBuyKeyRef.current ??= topupService.newTopupAttemptKey();
      const result = await payoutsService.buyIze({
        userId: user.id,
        fiatAmount: round2(numericAmount),
        fiatCurrency: pocketCurrency,
        idempotencyKey: fiatBuyKeyRef.current,
      });
      const p = result.purchase;
      fiatBuyKeyRef.current = null;
      settleRefresh();
      setReceipt({
        kind: 'success',
        title: `${formatIze(p.izeAmount)} 1ZE added to your wallet`,
        subtitle: `Paid ${formatPrice(p.fiatAmount, p.fiatCurrency)} · Fee (${p.feeBps} bps) ${formatPrice(p.feeFiat, p.fiatCurrency)} · 1ZE received ${formatIze(p.izeAmount)}`,
      });
      setStep('receipt');
      show(`${formatIze(p.izeAmount)} 1ZE added to your wallet`, 'success');
    } catch (error) {
      if (isOutcomeAmbiguous(error) && fiatBuyKeyRef.current) {
        // A dropped connection is not a failed purchase. The buy writes its own
        // idempotency row, so ask the server what the key did before showing an
        // "unknown" receipt the buyer has to resolve by eye.
        const lookup = await payoutsService.lookupBuyIzeAttempt(user.id, fiatBuyKeyRef.current);
        if (lookup.status === 'acknowledged') {
          const p = lookup.purchase;
          fiatBuyKeyRef.current = null;
          settleRefresh();
          setReceipt({
            kind: 'success',
            title: `${formatIze(p.izeAmount)} 1ZE added to your wallet`,
            subtitle: `Paid ${formatPrice(p.fiatAmount, p.fiatCurrency)} · Fee (${p.feeBps} bps) ${formatPrice(p.feeFiat, p.fiatCurrency)} · 1ZE received ${formatIze(p.izeAmount)}`,
          });
          setStep('receipt');
          show(`${formatIze(p.izeAmount)} 1ZE added to your wallet`, 'success');
          return;
        }
        setReceipt({
          kind: 'unknown',
          title: "We couldn't confirm the purchase",
          subtitle:
            'The connection dropped mid-purchase — check your wallet before trying again, in case the 1ZE was credited.',
        });
      } else {
        setReceipt({
          kind: 'error',
          title: "We couldn't add 1ZE",
          subtitle: parseApiError(
            error,
            'Unable to add 1ZE right now.',
          ).message,
        });
      }
      setStep('receipt');
    } finally {
      setProcessingLabel('');
    }
  };

  const handleConfirm = () => {
    if (source === 'card') {
      void handleCardAdd();
    } else {
      void handleFiatBalanceAdd();
    }
  };

  /** 'Check status' on the unknown receipt — re-reads the pockets and
   *  wallet the write touches, then returns to the composer where the
   *  updated figures show whatever landed. The preserved idempotency key
   *  makes a resubmit a server-side replay, never a double charge. */
  const checkStatus = () => {
    void pocketsQuery.refetch();
    void queryClient.invalidateQueries({ queryKey: walletKeys.root });
    setStep('input');
    setReceipt(null);
  };

  const handleDone = () => {
    // Abandon any in-flight poll so a late resolution can't write to a
    // reopened sheet.
    pollGenRef.current += 1;
    setStep('input');
    setReceipt(null);
    onClose();
  };

  const receiptIcon: Record<LiveReceipt['kind'], AppIconName> = {
    success: 'check',
    pending: 'clock',
    browser_checkout: 'card',
    error: 'alert',
    unknown: 'help',
  };

  return (
    <div className="px-5 py-5">
      {step === 'input' && (
        <div>
          {/* Funding source — the two real rails native offers, not the
              fixture's illustrative method list. */}
          <p className="text-label text-text-muted">Funding method</p>
          <div className="mt-2 divide-y divide-border-subtle border-y border-border-subtle">
            {SOURCE_OPTIONS.map((opt) => {
              const selected = source === opt.id;
              const disabled =
                opt.id === 'fiat_balance' &&
                (pocketsQuery.isError || (fiatPocket != null && pocketMajor <= 0));
              const subtitle =
                opt.id === 'card'
                  ? 'Add 1ZE from an external payment method'
                  : pocketsQuery.isError
                    ? 'Fiat balance unavailable right now'
                    : `Available: ${formatPrice(pocketMajor, pocketCurrency)}`;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => !disabled && setSource(opt.id)}
                  disabled={disabled}
                  className={`pressable flex w-full items-center justify-between gap-3 py-3 text-left transition-colors ${
                    selected ? 'bg-surface-alt/40' : ''
                  } ${disabled ? 'opacity-50' : ''}`}
                  aria-pressed={selected}
                >
                  <div className="flex items-center gap-3">
                    <Icon name={opt.icon} size={18} className="shrink-0 text-text-secondary" />
                    <div>
                      <span className="text-body font-medium text-text-primary">
                        {opt.name}
                      </span>
                      <p className="text-meta text-text-muted">{subtitle}</p>
                    </div>
                  </div>
                  <div
                    className={`h-4 w-4 shrink-0 rounded-full border ${
                      selected ? 'border-brand bg-brand' : 'border-border'
                    } flex items-center justify-center`}
                  >
                    {selected ? (
                      <span className="h-1.5 w-1.5 rounded-full bg-text-inverse" />
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Amount input */}
          <div className="mt-6">
            <label htmlFor="live-deposit-amount" className="text-label text-text-muted">
              Amount in {walletCurrency}
            </label>
            <div className="relative mt-2 flex items-center">
              <span className="pointer-events-none absolute left-4 text-screen-title font-semibold text-text-secondary">
                {currencySymbol}
              </span>
              <input
                id="live-deposit-amount"
                value={amountStr}
                onChange={(e) => setAmountStr(sanitizeAmount(e.target.value))}
                inputMode="decimal"
                className="tnum h-16 w-full rounded-md border border-border bg-input pl-10 pr-4 text-screen-title font-bold text-text-primary focus:border-brand"
                placeholder="0.00"
              />
            </div>
            <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Quick amounts">
              {PRESETS.map((p) => (
                <Chip
                  key={p}
                  selected={numericAmount === p}
                  onClick={() => setAmountStr(String(p))}
                  aria-label={`Add ${formatPrice(p, walletCurrency)}`}
                >
                  <span className="tnum">+{formatPrice(p, walletCurrency)}</span>
                </Chip>
              ))}
            </div>
          </div>

          {/* Review — transparent at-par breakdown. Quote-backed rows are
              authoritative; estimated rows say so. */}
          {numericAmount > 0 && (
            <div className="mt-5 rounded-md border border-border-subtle px-4 py-3">
              {source === 'card' ? (
                <>
                  <ReviewRow
                    label="You're adding"
                    value={formatPrice(cardPrincipal, cardOp?.fiatCurrency ?? walletCurrency)}
                  />
                  <ReviewRow label="Rate" value={cardRateLine} muted />
                  <ReviewRow
                    label={cardFeeLabel}
                    value={
                      quoteLoading && !cardQuote
                        ? '…'
                        : formatPrice(cardFee, cardOp?.fiatCurrency ?? walletCurrency)
                    }
                  />
                  <ReviewRow
                    label="You receive"
                    value={cardIze != null ? `${formatIze(cardIze)} 1ZE` : '…'}
                  />
                  <ReviewRow
                    label="Total charged"
                    value={formatPrice(cardTotal, cardOp?.fiatCurrency ?? walletCurrency)}
                    total
                  />
                  {!cardQuote && !quoteLoading && (
                    <p className="pt-1 text-meta text-text-muted">
                      Fee shown is an estimate — the exact amount is confirmed at payment.
                    </p>
                  )}
                </>
              ) : (
                <>
                  <ReviewRow
                    label="You pay"
                    value={formatPrice(numericAmount, pocketCurrency)}
                  />
                  <ReviewRow
                    label={`Fee (~${FIAT_FEE_BPS_ESTIMATE} bps, estimate)`}
                    value={formatPrice(fiatFeeEstimate, pocketCurrency)}
                  />
                  <ReviewRow
                    label="1ZE received"
                    value={
                      fiatIzeEstimate != null
                        ? `~${formatIze(fiatIzeEstimate)} 1ZE`
                        : 'At the live rate on execution'
                    }
                    total
                  />
                  <p className="pt-1 text-meta text-text-muted">
                    Fee shown is an estimate — the exact amount is confirmed on execution.
                  </p>
                </>
              )}
            </div>
          )}

          {exceedsFiat && (
            <p className="mt-3 text-caption text-danger-text">
              That&apos;s more than your {formatPrice(pocketMajor, pocketCurrency)} fiat
              balance.
            </p>
          )}

          {!isOperational && (
            <p className="mt-3 flex items-start gap-1.5 text-caption text-text-muted">
              <Icon name="info" size={14} className="mt-0.5 shrink-0" />
              1ZE minting is paused while your wallet reconciles — try again shortly.
            </p>
          )}

          <Button
            variant="primary"
            size="lg"
            fullWidth
            className="tnum mt-6"
            onClick={handleConfirm}
            disabled={!canSubmit}
          >
            {source === 'card'
              ? `Continue to payment — ${formatPrice(cardTotal, cardOp?.fiatCurrency ?? walletCurrency)}`
              : `Add ${formatPrice(numericAmount, pocketCurrency)} as 1ZE`}
          </Button>
        </div>
      )}

      {step === 'processing' && (
        <div className="py-12 text-center" role="status">
          <h3 className="flex items-center justify-center gap-2.5 text-section-title font-semibold text-text-primary">
            <Spinner size={24} className="shrink-0" />
            {processingLabel}
          </h3>
          <p className="mt-2 text-body text-text-secondary">
            {formatPrice(numericAmount, walletCurrency)} — your payment provider
            decides what happens next.
          </p>
        </div>
      )}

      {step === 'receipt' && receipt && (
        <div className="py-6 text-center" role="status" aria-live="polite">
          <div
            className={`mx-auto flex h-14 w-14 items-center justify-center rounded-full ${
              receipt.kind === 'success'
                ? 'bg-success-subtle text-success-text'
                : receipt.kind === 'error'
                  ? 'bg-danger-subtle text-danger-text'
                  : 'bg-surface-alt text-text-secondary'
            }`}
          >
            <Icon name={receiptIcon[receipt.kind]} size={32} />
          </div>
          <h3 className="mt-4 text-section-title font-semibold text-text-primary">
            {receipt.title}
          </h3>
          <p className="mt-2 text-body text-text-secondary">{receipt.subtitle}</p>
          <div className="mt-6 border-t border-border-subtle pt-4">
            {receipt.kind === 'pending' && receipt.actionUrl ? (
              <Button
                variant="subtle"
                size="md"
                fullWidth
                onClick={() => receipt.actionUrl && openActionUrl(receipt.actionUrl)}
              >
                Reopen the payment tab
              </Button>
            ) : null}
            {receipt.kind === 'unknown' ? (
              <Button variant="subtle" size="md" fullWidth onClick={checkStatus}>
                Check status
              </Button>
            ) : null}
            {receipt.kind === 'error' ? (
              <Button
                variant="subtle"
                size="md"
                fullWidth
                onClick={() => {
                  setStep('input');
                  setReceipt(null);
                }}
              >
                Try again
              </Button>
            ) : null}
            <Button
              variant="primary"
              size="lg"
              fullWidth
              className={receipt.kind === 'success' ? '' : 'mt-2'}
              onClick={handleDone}
            >
              Done
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function ReviewRow({
  label,
  value,
  total = false,
  muted = false,
}: {
  label: string;
  value: string;
  total?: boolean;
  muted?: boolean;
}) {
  return (
    <div
      className={`flex items-center justify-between py-1.5 ${
        total ? 'mt-1 border-t border-border-subtle pt-2' : ''
      }`}
    >
      <span
        className={`text-caption ${
          total ? 'font-semibold text-text-primary' : 'text-text-secondary'
        }`}
      >
        {label}
      </span>
      <span
        className={`tnum text-caption ${
          total
            ? 'font-bold text-text-primary'
            : muted
              ? 'text-text-muted'
              : 'font-medium text-text-primary'
        }`}
      >
        {value}
      </span>
    </div>
  );
}
