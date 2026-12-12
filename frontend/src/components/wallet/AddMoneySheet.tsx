/**
 * AddMoneySheet — focused Add money flow (spec 17).
 *
 * source → amount → review → confirm → receipt
 *
 * Two real funding sources, expressed as human goals (not "Load" vs "Buy"):
 *  - "Card or Apple Pay" — external fiat → 1ZE via Stripe PaymentSheet
 *    (preserves `createIzeMintQuote` + `createStripeIntentSheet` + idempotency)
 *  - "Fiat balance" — existing fiat balance → 1ZE (preserves `buyIze`)
 *
 * All financial truth (Stripe PaymentSheet, idempotency, reconciliation guard,
 * fee maths) is lifted verbatim from the previous inline WalletScreen flow.
 */
import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  Platform,
  Pressable,
  Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from '../common/AppIcon';
import {
  initPaymentSheet,
  PaymentSheetError,
  presentPaymentSheet } from '@stripe/stripe-react-native';
import { BottomSheet } from '../BottomSheet';
import { AppButton } from '../ui/AppButton';
import { CoOwnNumericText } from '../ui/CoOwnNumericText';
import { useAppTheme } from '../../theme/ThemeContext';
import { useCurrencyContext } from '../../context/CurrencyContext';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useToast } from '../../context/ToastContext';
import { useConnectivity } from '../../hooks/useConnectivity';
import { Space, Radius, Typography, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { haptics } from '../../utils/haptics';
import { basisPointsToRatio, formatFeeRateFromBasisPoints, formatIzeAmount, usdToIze } from '../../utils/currency';
import { CURRENCIES, SupportedCurrencyCode } from '../../constants/currencies';
import { convertDisplayToUsdAmount } from '../../utils/currencyAuthoringFlows';
import { formatMinorAmount, majorToMinorUnits } from '../../services/fxApi';
import { isMutationOutcomeUnknown, parseApiError } from '../../lib/apiClient';
import {
  createIzeMintQuote,
  createStripeIntentSheet,
  buyIze,
  lookupBuyIzeByIdempotencyKey,
  type BuyIzePurchase } from '../../services/walletApi';
import {
  beginBuyIzeSubmission,
  computeBuyIzeCommandFingerprint,
  markBuyIzeSubmissionResolved } from '../../services/buyIzeSubmissionSession';
import {
  configureStripeMobile,
  getStripeReturnUrl } from '../../platform/payments/stripeMobile';

/**
 * Funding source — human goal, not internal "Load" vs "Buy" terminology.
 */
type FundingSource = 'card' | 'fiatBalance';

/**
 * The backend quote response shape returned by `createIzeMintQuote`. We hold
 * a fetched quote in state so the review step can display the authoritative
 * fee breakdown (feeAmount / feeBps / totalCost) instead of a client-side
 * estimate. The quote also carries the Stripe PaymentIntent, which we reuse
 * on confirm so we never mint a duplicate intent.
 */
type IzeMintQuoteResponse = Awaited<ReturnType<typeof createIzeMintQuote>>;

/**
 * Estimated load fee used only while a backend quote is in flight (or when the
 * card path is unavailable). The backend quote is the source of truth; this is
 * a clearly-labelled estimate so the user is never shown a fabricated exact fee.
 */
const LOAD_FEE_BPS_ESTIMATE = 200;
// One source for the rate. The quote is in basis points and the money module owns the conversion, so the
// fee this sheet computes and the rate it prints beside it cannot drift apart.
const LOAD_FEE_RATE_ESTIMATE = basisPointsToRatio(LOAD_FEE_BPS_ESTIMATE);

/**
 * The fiat-balance funding source is the wallet's OWN fiat pocket — the
 * same read web's AddMoneyLiveFlow makes (GET /wallets/:id/currency-
 * balances → wallets.fiat_currency + fiat_balance_minor). buy-1ze debits
 * wallet_currency_balances[fiatCurrency] through applyWalletLedgerDelta;
 * the seller_payable ledger is a different account and must never stand
 * in for it (RW P0-1). The pocket's ISO code arrives as a prop because the
 * denomination is whatever the wallet reports — never a hardcoded 'GBP'.
 */

interface AddMoneySheetProps {
  visible: boolean;
  onDismiss: () => void;
  /**
   * Wallet fiat-pocket balance in MAJOR units of `fiatPocketCurrency` —
   * the exact pocket buy-1ze debits. `null` when the pocket read failed:
   * the source is then disabled and says so, never presented as a
   * fabricated zero.
   */
  availableFiatBalance: number | null;
  /**
   * ISO-4217 code of the wallet fiat pocket (wallets.fiat_currency).
   * Denominates the fiat-balance input and is submitted as the
   * `fiatCurrency` buy-1ze debits. `null` whenever the pocket read
   * failed — the source is disabled at the same time.
   */
  fiatPocketCurrency: string | null;
  /** Wallet operational guard (reconciled & online). */
  isWalletOperational: boolean;
  /** Called after a successful add so the parent can refresh balances. */
  onCompleted: () => void;
  /** Current user id (passed from parent to keep this sheet stateless of store). */
  userId: string | undefined;
}

export function AddMoneySheet({
  visible,
  onDismiss,
  availableFiatBalance,
  fiatPocketCurrency,
  isWalletOperational,
  onCompleted,
  userId }: AddMoneySheetProps) {
  const { colors } = useAppTheme();
  const { currencyCode, fxRates } = useCurrencyContext();
  const { formatFromFiat } = useFormattedPrice();
  const { show } = useToast();
  const { isOffline } = useConnectivity();

  // ── Fiat-balance rail denomination ──
  // The wallet pocket's own ISO code, uppercased. `fiatBalanceCurrency` is
  // the registry-backed view used for FX conversion; a code outside the
  // nine supported currencies still submits honestly (buy-1ze accepts any
  // three-letter currency) but renders in its own units via
  // formatMinorAmount rather than a fabricated conversion.
  const fiatPocketCurrencyCode = (fiatPocketCurrency ?? '').trim().toUpperCase();
  const fiatBalanceCurrency: SupportedCurrencyCode | null =
    fiatPocketCurrencyCode in CURRENCIES
      ? (fiatPocketCurrencyCode as SupportedCurrencyCode)
      : null;
  const fiatDenomination = fiatPocketCurrencyCode.length === 3 ? fiatPocketCurrencyCode : 'fiat';

  /**
   * Format a fiat amount honestly: registry currencies convert to the
   * user's display currency; anything else renders in its own units —
   * never a fabricated conversion. '—' when no valid code is known.
   */
  const formatFiatMoney = React.useCallback(
    (amount: number, currency: string) => {
      const code = currency.trim().toUpperCase();
      if (code.length !== 3) return '—';
      return code in CURRENCIES
        ? formatFromFiat(amount, code as SupportedCurrencyCode, { displayMode: 'fiat' })
        : formatMinorAmount(majorToMinorUnits(amount, code), code);
    },
    [formatFromFiat]
  );

  const [source, setSource] = useState<FundingSource>('card');
  const [amountInput, setAmountInput] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [receipt, setReceipt] = useState<{ title: string; subtitle: string } | null>(null);
  /**
   * Backend quote fetched as a live preview for the card path. Held in state so
   * the review step can render the authoritative fee breakdown, and reused on
   * confirm to avoid minting a second PaymentIntent. `null` while loading or
   * when the current amount/source is not eligible for a card quote.
   */
  const [cardQuote, setCardQuote] = useState<{
    response: IzeMintQuoteResponse;
    idempotencyKey: string;
    fingerprint: string;
    expiresAtMs: number;
  } | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const amountRef = useRef<TextInput>(null);
  // The fiat-balance buy's idempotency identity lives in a persisted session
  // (services/buyIzeSubmissionSession), not an in-memory ref: a lost response
  // that outlives this sheet — remount, app kill, or an amount edit — must
  // still reconcile under the same key, never mint a second purchase for money
  // already moved.

  // Reset internal state whenever the sheet is reopened.
  React.useEffect(() => {
    if (visible) {
      setSource('card');
      setAmountInput('');
      setReceipt(null);
      setIsProcessing(false);
      setCardQuote(null);
      setQuoteLoading(false);
      // The fiat-balance buy key is deliberately NOT reset here: the persisted
      // session must survive a sheet close/reopen so a purchase whose response
      // was lost still reconciles under its original key.
    }
  }, [visible]);

  const fiatValue = Number(amountInput || '0');
  // A changed amount/currency is a different purchase command. It no longer
  // resets an in-memory key here — the persisted session fingerprints the
  // command, and handleFiatBalanceAdd reconciles a stale key by lookup (or
  // rotates it) when the fingerprint differs, so the old attempt is never
  // orphaned and never reused silently for the new one.
  // ── At-par model: 1 1ZE = $1.00 USD ──
  // Card path: the user enters an amount in their display currency; we
  // convert to USD (the settlement currency the backend quotes), then issue
  // 1ZE at par. The fee is a transparent additive line item — the user pays
  // principal + fee and receives principal in 1ZE.
  // Fiat-balance path: the funding source IS the wallet's own fiat pocket,
  // so the input is denominated in that pocket's currency end-to-end — the
  // typed number is compared against, submitted as, and rendered in the
  // same unit buy-1ze will debit. Mixing display currency into this path
  // compared euros against the wrong ledger entirely.
  //
  // For the card path the authoritative breakdown comes from the backend
  // quote (cardQuote). The values below are a clearly-labelled estimate used
  // only while the quote is in flight or unavailable.
  const principalUsd = convertDisplayToUsdAmount(fiatValue, currencyCode, fxRates);
  const estimatedFeeUsd = principalUsd * LOAD_FEE_RATE_ESTIMATE;
  const estimatedTotalUsd = principalUsd + estimatedFeeUsd;
  const estimatedIzeReceived = usdToIze(principalUsd);
  // A person funding money is being asked to pay a share of what they put in, and the line beside this
  // label is an amount in their own currency. "200 bps" cannot be checked against that number; "2%" can.
  // The precision comes from the quote behind it, not from a fixed format: this estimate is 2%, and a
  // backend quote of 137 bps is shown as 1.37%, never as 1.3700%.
  const estimateFeeRateLabel = formatFeeRateFromBasisPoints(LOAD_FEE_BPS_ESTIMATE);

  // Backend quote breakdown for the card review (source of truth when present).
  const cardOp = cardQuote?.response.operation;
  const cardPrincipal = cardOp?.principalAmount ?? cardOp?.fiatAmount ?? principalUsd;
  const cardFee = cardOp?.feeAmount ?? cardOp?.platformFeeAmount ?? estimatedFeeUsd;
  const cardFeeBps = cardOp?.feeBps;
  const cardTotal = cardOp?.totalCost ?? (cardOp ? (cardPrincipal + cardFee) : estimatedTotalUsd);
  const cardIzeReceived = cardOp?.izeAmount ?? estimatedIzeReceived;
  const cardFeeLabel = cardFeeBps
    ? `Platform fee (${formatFeeRateFromBasisPoints(cardFeeBps)})`
    : `Platform fee (~${estimateFeeRateLabel})`;
  const cardQuoteCurrency: SupportedCurrencyCode = (cardOp?.fiatCurrency as SupportedCurrencyCode) ?? 'USD';

  // Fiat-balance path: the input is denominated in the wallet pocket's own
  // currency (fiatPocketCurrencyCode), so the 1ZE preview converts
  // pocket-currency → USD → 1ZE — never the display currency. Only a
  // registry-backed currency has a rate this build can honestly apply;
  // anything else shows the live-rate note instead of a fabricated figure.
  const izeFromFiatBalance = fiatBalanceCurrency
    ? usdToIze(convertDisplayToUsdAmount(fiatValue, fiatBalanceCurrency, fxRates))
    : null;
  // Fiat-balance path: no quote is fetched before confirm (buyIze executes on
  // confirm), so the fee is shown as an estimate in the user's display currency.
  const fiatBalanceEstimatedFee = fiatValue * LOAD_FEE_RATE_ESTIMATE;

  // ── Card path: fetch a live backend quote so the review step shows the
  //    authoritative fee breakdown (feeAmount / feeBps / totalCost) instead
  //    of a client-side estimate. The quote carries the Stripe PaymentIntent,
  //    which we reuse on confirm — no duplicate intent is minted. Debounced so
  //    we only request a quote once the user stops typing.
  React.useEffect(() => {
    if (source !== 'card') {
      setCardQuote(null);
      setQuoteLoading(false);
      return;
    }
    if (!userId || !isWalletOperational || !Number.isFinite(fiatValue) || fiatValue <= 0) {
      setCardQuote(null);
      setQuoteLoading(false);
      return;
    }

    const loadAmountUsd = Number(convertDisplayToUsdAmount(fiatValue, currencyCode, fxRates).toFixed(2));
    if (!Number.isFinite(loadAmountUsd) || loadAmountUsd <= 0) {
      setCardQuote(null);
      setQuoteLoading(false);
      return;
    }

    let cancelled = false;
    setQuoteLoading(true);
    const handle = setTimeout(async () => {
      const fingerprint = `${userId}:USD:${loadAmountUsd.toFixed(2)}`;
      const idempotencyKey = `wallet_topup_${userId}_${Date.now()}`;
      try {
        const response = await createIzeMintQuote({
          userId,
          fiatAmount: loadAmountUsd,
          fiatCurrency: 'USD',
          idempotencyKey,
          metadata: {
            source: 'wallet_addmoney_sheet_quote_preview',
            displayCurrency: currencyCode,
            enteredDisplayAmount: fiatValue,
            enteredUsdAmount: loadAmountUsd } });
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, userId, fiatValue, currencyCode, fxRates, isWalletOperational]);

  const canSubmitCard =
    Number.isFinite(fiatValue) &&
    fiatValue > 0 &&
    !isProcessing &&
    isWalletOperational;
  // Fiat-balance path: fiatValue is in the wallet pocket's own currency
  // (fiatPocketCurrencyCode) and availableFiatBalance is that same pocket's
  // balance — same unit on both sides of the comparison. The submit also
  // requires a well-formed pocket code: without it there is no currency to
  // debit honestly.
  const canSubmitFiatBalance =
    Number.isFinite(fiatValue) &&
    fiatValue > 0 &&
    availableFiatBalance !== null &&
    fiatPocketCurrencyCode.length === 3 &&
    fiatValue <= availableFiatBalance &&
    !isProcessing &&
    isWalletOperational;
  const canSubmit = source === 'card' ? canSubmitCard : canSubmitFiatBalance;

  const sanitize = (v: string) => v.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');

  // ── Card / Apple Pay → 1ZE (Stripe PaymentSheet) ──
  const handleCardAdd = async () => {
    if (!canSubmitCard) {
      show('Enter a valid amount to add to your wallet.', 'error');
      return;
    }
    if (!userId) {
      show('Sign in to add 1ZE.', 'error');
      return;
    }

    const loadAmountUsdRaw = convertDisplayToUsdAmount(fiatValue, currencyCode, fxRates);
    const loadAmountUsd = Number(loadAmountUsdRaw.toFixed(2));
    if (!Number.isFinite(loadAmountUsd) || loadAmountUsd <= 0) {
      show('Unable to convert that amount right now.', 'error');
      return;
    }

    setIsProcessing(true);
    try {
      // Reuse the live preview quote when it is still valid — this avoids
      // minting a second PaymentIntent. Otherwise fall back to a fresh quote.
      const fingerprint = `${userId}:USD:${loadAmountUsd.toFixed(2)}`;
      const hasFreshQuote =
        cardQuote &&
        cardQuote.fingerprint === fingerprint &&
        Date.now() < cardQuote.expiresAtMs;

      let quoteResponse: IzeMintQuoteResponse;
      let idempotencyKey: string;
      if (hasFreshQuote && cardQuote) {
        quoteResponse = cardQuote.response;
        idempotencyKey = cardQuote.idempotencyKey;
      } else {
        idempotencyKey = `wallet_topup_${userId}_${Date.now()}`;
        quoteResponse = await createIzeMintQuote({
          userId,
          fiatAmount: loadAmountUsd,
          fiatCurrency: 'USD',
          idempotencyKey,
          metadata: {
            source: 'wallet_addmoney_sheet_topup_quote',
            displayCurrency: currencyCode,
            enteredDisplayAmount: fiatValue,
            enteredUsdAmount: loadAmountUsd } });
      }

      const intent = quoteResponse.intent;
      if (intent.clientSecret && intent.gatewayId === 'stripe_americas') {
        const sheet = await createStripeIntentSheet(intent.id);
        await configureStripeMobile(sheet.publishableKey);
        const { error: initializationError } = await initPaymentSheet({
          merchantDisplayName: sheet.merchantDisplayName,
          customerId: sheet.customerId,
          customerSessionClientSecret: sheet.customerSessionClientSecret,
          paymentIntentClientSecret: sheet.paymentIntentClientSecret,
          returnURL: getStripeReturnUrl(),
          allowsDelayedPaymentMethods: false,
          applePay:
            sheet.applePayEnabled && Platform.OS === 'ios'
              ? { merchantCountryCode: sheet.merchantCountryCode }
              : undefined,
          googlePay:
            sheet.googlePayEnabled && Platform.OS === 'android'
              ? {
                  merchantCountryCode: sheet.merchantCountryCode,
                  currencyCode: sheet.currency,
                  testEnv: sheet.publishableKey.startsWith('pk_test_') }
              : undefined });
        if (initializationError) {
          throw new Error(initializationError.message);
        }

        const { error: presentationError } = await presentPaymentSheet();
        if (presentationError?.code === PaymentSheetError.Canceled) {
          show('Top-up cancelled. No funds were added.', 'info');
          return;
        }
        if (presentationError) {
          throw new Error(presentationError.message);
        }
      } else if (intent.status !== 'succeeded') {
        if (intent.nextActionUrl && (await Linking.canOpenURL(intent.nextActionUrl))) {
          await Linking.openURL(intent.nextActionUrl);
          setAmountInput('');
          show('Payment is pending. 1ZE is credited only after provider confirmation.', 'info');
        } else {
          show('This payment provider cannot complete checkout on this device.', 'error');
        }
        return;
      }

      setAmountInput('');
      setCardQuote(null);
      const op = quoteResponse.operation;
      const actualFee = op.platformFeeAmount ?? op.feeAmount;
      const feeLine = actualFee
        ? ` · Fee ${formatFiatMoney(actualFee, op.fiatCurrency)}`
        : '';
      setReceipt({
        title: `${formatIzeAmount(op.izeAmount)} pending confirmation`,
        subtitle: `${formatFiatMoney(op.fiatAmount, op.fiatCurrency)} → 1ZE at par${feeLine}. Credited once your payment provider confirms settlement.` });
      onCompleted();
    } catch (error) {
      const parsed = parseApiError(error, 'Unable to add 1ZE right now. Try again shortly.');
      show(parsed.message, 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  // ── Fiat balance → 1ZE ──
  // Commits a purchase receipt from a server-authoritative BuyIzePurchase —
  // the amounts are whatever the committed row reports, never a client guess.
  const commitPurchaseReceipt = (p: BuyIzePurchase) => {
    setAmountInput('');
    setReceipt({
      title: `${formatIzeAmount(p.izeAmount)} added to your wallet`,
      subtitle: `Paid ${formatFiatMoney(p.fiatAmount, p.fiatCurrency)} · Fee (${formatFeeRateFromBasisPoints(p.feeBps)}) ${formatFiatMoney(p.feeFiat, p.fiatCurrency)} · 1ZE received ${formatIzeAmount(p.izeAmount)}`,
    });
    onCompleted();
  };

  const handleFiatBalanceAdd = async () => {
    if (!canSubmitFiatBalance) {
      show('Enter a valid amount within your fiat balance.', 'error');
      return;
    }
    if (!userId) {
      show('Sign in to add 1ZE.', 'error');
      return;
    }

    setIsProcessing(true);
    // The key actually sent, captured so the catch block can reconcile the
    // exact attempt it made even if the session-store write raced the read.
    let submittedKey: string | null = null;
    try {
      const fingerprint = computeBuyIzeCommandFingerprint({
        userId,
        fiatAmount: fiatValue,
        // The pocket's own code — the exact currency the debit resolves.
        fiatCurrency: fiatPocketCurrencyCode,
      });
      const { record } = await beginBuyIzeSubmission(userId, fingerprint);

      // A persisted key from a DIFFERENT command (the typed amount or funding
      // currency changed since it was minted) must not buy under the old key.
      // Reconcile that attempt first: if it actually committed, the buyer
      // already has a top-up — show its receipt and stop; if it is provably
      // uncommitted, rotate to a fresh key for the new command. This is the
      // case the old in-memory ref got wrong: an amount edit after a lost
      // response orphaned the first purchase and debited a second one.
      let key = record.key;
      if (record.commandFingerprint !== fingerprint) {
        // The persisted key belongs to a DIFFERENT command (the typed amount
        // or funding currency changed since it was minted). The buy lookup can
        // prove that attempt committed (acknowledged) but can never prove its
        // absence — "absence is never proof" is this route's own contract — so
        // we must NOT rotate-and-buy here, which could debit a second time for
        // money already moved. If it committed, the buyer already has a top-up:
        // show that receipt and stop. If its state is still unknown, hold this
        // purchase until it settles rather than move more money on an
        // ambiguity. (A same-command retry above reuses the key, and the
        // server's dedupe slot makes that safe.)
        const stale = await lookupBuyIzeByIdempotencyKey(userId, record.key);
        if (stale.status === 'acknowledged') {
          await markBuyIzeSubmissionResolved(userId, record.key);
          commitPurchaseReceipt(stale.value);
          return;
        }
        show(
          'We could not confirm your previous top-up yet. Wait for it to settle before starting a new one.',
          'info',
        );
        return;
      }

      submittedKey = key;
      const result = await buyIze({
        userId,
        fiatAmount: fiatValue,
        fiatCurrency: fiatPocketCurrencyCode,
        idempotencyKey: key,
      });
      await markBuyIzeSubmissionResolved(userId, key);
      commitPurchaseReceipt(result.purchase);
    } catch (error) {
      const parsed = parseApiError(error, 'Unable to add 1ZE right now.');
      // A lost response is not a failed purchase. The buy writes its own
      // idempotency row, so resolve the ambiguity before telling the buyer
      // anything: an acknowledged result is a completed top-up. Otherwise the
      // record stays unresolved and a later session reconciles it by key —
      // recover, never duplicate.
      if (submittedKey && isMutationOutcomeUnknown(parsed)) {
        const lookup = await lookupBuyIzeByIdempotencyKey(userId, submittedKey);
        if (lookup.status === 'acknowledged') {
          await markBuyIzeSubmissionResolved(userId, submittedKey);
          commitPurchaseReceipt(lookup.value);
          return;
        }
        show(
          'We could not confirm that top-up yet. It will appear here once it settles — do not start another one.',
          'info',
        );
        return;
      }
      show(parsed.message, 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleConfirm = () => {
    haptics.tap();
    if (source === 'card') {
      void handleCardAdd();
    } else {
      void handleFiatBalanceAdd();
    }
  };

  const sourceOptions: Array<{
    value: FundingSource;
    label: string;
    hint: string;
    icon: keyof typeof Ionicons.glyphMap;
    disabled?: boolean;
  }> = [
    {
      value: 'card',
      label: 'Card or Apple Pay',
      hint: 'Add 1ZE from an external payment method.',
      icon: 'card-outline' },
    {
      value: 'fiatBalance',
      label: 'Fiat balance',
      hint: availableFiatBalance === null
        ? "Balance couldn't load — pull to refresh the wallet."
        : `Available: ${formatFiatMoney(availableFiatBalance, fiatPocketCurrencyCode)}`,
      icon: 'wallet-outline',
      disabled: availableFiatBalance === null || availableFiatBalance <= 0 },
  ];

  return (
    <BottomSheet visible={visible} onDismiss={onDismiss} snapPoint={0.7}>
      <View style={styles.body}>
        {receipt ? (
          <View style={styles.receiptWrap}>
            <View style={[styles.receiptIcon, { backgroundColor: colors.successSubtle }]}>
              <AppIcon name="checkmark-circle" size="xl" color="successText" decorative />
            </View>
            <Text style={[styles.receiptTitle, { color: colors.textPrimary }]}>
              {receipt.title}
            </Text>
            <Text style={[styles.receiptSubtitle, { color: colors.textMuted }]}>
              {receipt.subtitle}
            </Text>
            <AppButton
              title="Done"
              onPress={onDismiss}
              variant="primary"
              size="md"
              style={styles.receiptDoneBtn}
              accessibilityLabel="Close add money"
            />
          </View>
        ) : (
          <>
            <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>Add money</Text>
            <Text style={[styles.sheetHint, { color: colors.textMuted }]}>
              Choose a source, enter an amount, then confirm.
            </Text>

            {/* ── Source step ── */}
            <Text style={[styles.stepLabel, { color: colors.textSecondary }]}>Source</Text>
            <View style={styles.sourceList}>
              {sourceOptions.map((opt) => {
                const selected = source === opt.value;
                return (
                  <Pressable
                    key={opt.value}
                    style={({ pressed }) => [
                      styles.sourceRow,
                      { borderColor: selected ? colors.brand : colors.border },
                      selected && { backgroundColor: colors.brandSubtle },
                      pressed && { opacity: 0.7 },
                    ]}
                    onPress={() => {
                      if (opt.disabled) return;
                      haptics.selection();
                      setSource(opt.value);
                      // The two sources denominate the input differently —
                      // card is the display currency, fiat balance is the
                      // wallet pocket's own currency. Clearing the digits
                      // prevents a typed number from silently changing
                      // currency under the user's feet.
                      setAmountInput('');
                    }}
                    accessibilityRole="radio"
                    accessibilityLabel={opt.label}
                    accessibilityState={{ selected, disabled: !!opt.disabled }}
                    disabled={opt.disabled}
                  >
                    <View style={[styles.sourceIcon, { backgroundColor: colors.surfaceAlt }]}>
                      <AppIcon name={opt.icon} size="compact" color="textPrimary" decorative />
                    </View>
                    <View style={styles.sourceInfo}>
                      <Text
                        style={[
                          styles.sourceLabel,
                          { color: opt.disabled ? colors.textMuted : colors.textPrimary },
                          selected && { fontFamily: Typography.family.semibold },
                        ]}
                      >
                        {opt.label}
                      </Text>
                      <Text style={[styles.sourceHint, { color: colors.textMuted }]} numberOfLines={1}>
                        {opt.hint}
                      </Text>
                    </View>
                    <AppIcon
                      name={selected ? 'radio-button-on' : 'radio-button-off'}
                      size="md"
                      color={selected ? 'brand' : 'textMuted'}
                      decorative
                    />
                  </Pressable>
                );
              })}
            </View>

            {/* ── Amount step — denominated in the currency the selected
                source actually spends: display currency for card (converted
                to USD at quote), the wallet pocket's own currency for the
                fiat balance it debits. ── */}
            <Text style={[styles.stepLabel, { color: colors.textSecondary }]}>
              Amount in {source === 'card' ? currencyCode : fiatDenomination}
            </Text>
            <TextInput
              ref={amountRef}
              style={[styles.amountInput, { color: colors.textPrimary, borderColor: colors.border }]}
              value={amountInput}
              onChangeText={(v) => setAmountInput(sanitize(v))}
              placeholder="0.00"
              placeholderTextColor={colors.textMuted}
              keyboardType="decimal-pad"
              returnKeyType="done"
              accessibilityLabel={`Amount in ${source === 'card' ? currencyCode : fiatDenomination}`}
              accessibilityHint="Enter the amount to add to your wallet."
            />

            {/* ── Review step — transparent at-par breakdown ── */}
            {fiatValue > 0 && (
              <View style={[styles.reviewCard, { borderColor: colors.border }]}>
                {source === 'card' ? (
                  <>
                    <ReviewRow
                      label="You're adding"
                      value={
                        <Text style={[styles.reviewFiat, { color: colors.textPrimary }]}>
                          {formatFromFiat(cardPrincipal, cardQuoteCurrency, { displayMode: 'fiat' })}
                        </Text>
                      }
                      colors={colors}
                    />
                    <ReviewRow
                      label="FX rate"
                      value={
                        <Text style={[styles.reviewRate, { color: colors.textSecondary }]}>
                          1 1ZE = $1.00 USD · at par
                        </Text>
                      }
                      colors={colors}
                    />
                    <ReviewRow
                      label={cardQuote ? cardFeeLabel : `Platform fee (~${estimateFeeRateLabel}, estimate)`}
                      value={
                        <Text style={[styles.reviewFiat, { color: colors.textPrimary }]}>
                          {formatFromFiat(cardFee, cardQuoteCurrency, { displayMode: 'fiat' })}
                          {!cardQuote && quoteLoading ? ' …' : ''}
                        </Text>
                      }
                      colors={colors}
                    />
                    <ReviewRow
                      label="You receive"
                      value={<CoOwnNumericText value={cardIzeReceived} unit="1ZE" size="priceList" align="right" />}
                      colors={colors}
                    />
                    <ReviewRow
                      label="Total charge"
                      value={
                        <Text style={[styles.reviewFiat, { color: colors.textPrimary }]}>
                          {formatFromFiat(cardTotal, cardQuoteCurrency, { displayMode: 'fiat' })}
                        </Text>
                      }
                      colors={colors}
                      total
                    />
                    {!cardQuote && !quoteLoading && (
                      <Text style={[styles.reviewRate, { color: colors.textMuted }]}>
                        Fee shown is an estimate — the exact amount is confirmed at payment.
                      </Text>
                    )}
                  </>
                ) : (
                  <>
                    <ReviewRow
                      label="You pay"
                      value={
                        <Text style={[styles.reviewFiat, { color: colors.textPrimary }]}>
                          {formatFiatMoney(fiatValue, fiatPocketCurrencyCode)}
                        </Text>
                      }
                      colors={colors}
                    />
                    <ReviewRow
                      label={`Fee (~${estimateFeeRateLabel}, estimate)`}
                      value={
                        <Text style={[styles.reviewFiat, { color: colors.textPrimary }]}>
                          {formatFiatMoney(fiatBalanceEstimatedFee, fiatPocketCurrencyCode)}
                        </Text>
                      }
                      colors={colors}
                    />
                    <ReviewRow
                      label="1ZE received"
                      value={
                        izeFromFiatBalance !== null ? (
                          <CoOwnNumericText value={izeFromFiatBalance} unit="1ZE" size="priceList" align="right" />
                        ) : (
                          <Text style={[styles.reviewRate, { color: colors.textMuted }]}>
                            At the live rate on execution
                          </Text>
                        )
                      }
                      colors={colors}
                      total
                    />
                    <Text style={[styles.reviewRate, { color: colors.textMuted }]}>
                      Fee shown is an estimate — the exact amount is confirmed on execution.
                    </Text>
                  </>
                )}
              </View>
            )}

            {isOffline && (
              <Text style={[styles.offlineNote, { color: colors.dangerText }]}>
                You appear to be offline. Add money needs a connection.
              </Text>
            )}

            {/* ── Confirm step ── */}
            <AppButton
              title={isProcessing ? 'Processing…' : source === 'card' ? 'Continue to payment' : 'Add 1ZE'}
              onPress={handleConfirm}
              variant="primary"
              size="md"
              disabled={!canSubmit}
              loading={isProcessing}
              accessibilityLabel="Confirm add money"
              accessibilityHint="Reviews the amount and confirms the add money request."
              style={styles.confirmBtn}
            />
          </>
        )}
      </View>
    </BottomSheet>
  );
}

function ReviewRow({
  label,
  value,
  colors,
  total }: {
  label: string;
  value: React.ReactNode;
  colors: ReturnType<typeof useAppTheme>['colors'];
  total?: boolean;
}) {
  return (
    <View
      style={[
        styles.reviewRow,
        total && {
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: colors.border,
          marginTop: Space.xs,
          paddingTop: Space.xs },
      ]}
      accessibilityRole="text"
      accessibilityLabel={label}
    >
      <Text
        style={[
          styles.reviewLabel,
          { color: total ? colors.textPrimary : colors.textSecondary },
          total && { fontFamily: Typography.family.semibold },
        ]}
      >
        {label}
      </Text>
      {value}
    </View>
  );
}

const styles = StyleSheet.create({
  body: {
    flex: 1,
    gap: Space.sm },
  sheetTitle: {
    fontSize: TypographyV2.screenTitle.size,
    lineHeight: TypographyV2.screenTitle.lineHeight,
    fontFamily: TypographyV2.screenTitle.fontFamily,
    letterSpacing: TypographyV2.screenTitle.letterSpacing },
  sheetHint: {
    fontSize: TypographyV2.metaCopy.size,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    letterSpacing: TypographyV2.metaCopy.letterSpacing },
  stepLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginTop: Space.xs },
  sourceList: {
    gap: Space.xs },
  sourceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.smPlus,
    paddingHorizontal: Space.md,
    borderRadius: Radius.lg,
    borderWidth: Stroke.standard },
  sourceIcon: {
    width: 36,
    height: 36,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center' },
  sourceInfo: {
    flex: 1,
    gap: Space.xxs },
  sourceLabel: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing },
  sourceHint: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  amountInput: {
    borderWidth: Stroke.standard,
    borderRadius: Radius.md,
    paddingHorizontal: Space.md,
    paddingVertical: Platform.OS === 'ios' ? Space.sm : Space.xs,
    fontSize: TypographyV2.priceList.size,
    fontFamily: TypographyV2.priceList.fontFamily,
    fontVariant: ['tabular-nums'] },
  reviewCard: {
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Space.md,
    gap: Space.xs },
  reviewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Space.xs },
  reviewLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  reviewFiat: {
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
    fontFamily: TypographyV2.priceList.fontFamily,
    letterSpacing: TypographyV2.priceList.letterSpacing,
    fontVariant: ['tabular-nums'] },
  reviewRate: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  offlineNote: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  confirmBtn: {
    marginTop: Space.xs },
  receiptWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    paddingVertical: Space.xl },
  receiptIcon: {
    width: 56,
    height: 56,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center' },
  receiptTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
    textAlign: 'center' },
  receiptSubtitle: {
    fontSize: TypographyV2.metaCopy.size,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    letterSpacing: TypographyV2.metaCopy.letterSpacing,
    textAlign: 'center' },
  receiptDoneBtn: {
    marginTop: Space.md,
    alignSelf: 'stretch' } });
