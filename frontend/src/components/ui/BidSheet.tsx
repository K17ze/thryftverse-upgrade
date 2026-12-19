import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable } from 'react-native';
import { AppSwitch } from '../primitives/AppSwitch';
import { BottomSheet } from '../BottomSheet';
import { AppIcon } from '../common/AppIcon';
import { FlagshipState } from '../flagship/FlagshipState';
import { IconSize } from '../../theme/iconTokens';
import { AppButton } from './AppButton';
import { AppInput } from './AppInput';
import { CachedImage } from '../CachedImage';
import { Meta, Headline } from './Text';
import { Control, HitSlop, LetterSpacing, Radius, Space, ThumbSize } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import {
  sanitizeDecimalInput,
  convertDisplayToGbpAmount,
  convertGbpToDisplayAmount,
} from '../../utils/currencyAuthoringFlows';
import { toIze, formatIzeAmount } from '../../utils/currency';
import { createStableId } from '../../utils/createStableId';
import { haptics } from '../../utils/haptics';
import { HapticPatterns } from '../../utils/hapticPatterns';
import type { SupportedCurrencyCode } from '../../constants/currencies';
import type { FxRates } from '../../utils/currency';
import type { useFormattedPrice } from '../../hooks/useFormattedPrice';
import type { AuctionDetailResponse } from '../../services/marketApi';
import type { AuctionEffectiveState } from '../../hooks/useServerClock';
import type { AuctionExtensionState } from '../../utils/auctionDetailLogic';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { formatTime } from '../../utils/dateFormat';
import {
  validateBidEntry,
  applyIncrementStep,
  mapApiErrorToTransactionError,
  formatGbpEquivalent,
  getSuggestedBid,
  shouldCloseSheetDueToLifecycle,
  isSheetStateStale,
  transactionErrorText,
  type BidSheetStage,
  type TransactionError } from '../../utils/transactionSheetLogic';
import { parseApiError } from '../../lib/apiClient';
import { useUnknownOutcomeReconciliation } from '../../hooks/useUnknownOutcomeReconciliation';
import {
  lookupAuctionBidByIdempotencyKey,
  type AuctionBidLookupValue,
  type MarketAuctionBidResult,
} from '../../services/marketApi';

export interface BidSheetAuctionContext {
  id: string;
  title: string;
  imageUrl: string | null;
  currentBidGbp: number;
  minimumNextBidGbp: number;
  /** The effective enforced bid step at the standing price — the larger
   *  of the seller's floor and the price-scaled tier (GET bid-terms
   *  `auction.minIncrementGbp`). Drives the increment-multiple chips. */
  minIncrementGbp?: number;
  endsAt: string;
  sellerName: string;
  effectiveState: AuctionEffectiveState;
  isSeller: boolean;
  countdownText: string;
  /** Anti-sniping state — drives the "may extend / extended" notice
   *  inside the entry stage so the bidder knows a late bid moves the
   *  close before committing. */
  extensionState?: AuctionExtensionState;
}

interface BidSheetProps {
  visible: boolean;
  onDismiss: () => void;
  auction: BidSheetAuctionContext;
  currencyCode: SupportedCurrencyCode;
  fxRates: Partial<FxRates>;
  formatFromFiat: ReturnType<typeof useFormattedPrice>['formatFromFiat'];
  /** Returns the committed bid's own response — `auction.extended` is
   *  the truthful per-bid extension signal; the sheet renders it only
   *  from this echo or the reconciled lookup, never inferred. */
  onSubmitBid: (gbpAmount: number, idempotencyKey: string, maxBidGbp?: number) => Promise<MarketAuctionBidResult>;
  onRefreshDetail: () => Promise<AuctionDetailResponse | null>;
  onReviewBuyNow?: () => void;
  serverClockMs: number;
  /** Pre-fill the bid input with this amount (GBP) — e.g. from an outbid notification */
  initialBidAmount?: number;
}

export function BidSheet({
  visible,
  onDismiss,
  auction,
  currencyCode,
  fxRates,
  formatFromFiat,
  onSubmitBid,
  onRefreshDetail,
  onReviewBuyNow,
  serverClockMs,
  initialBidAmount }: BidSheetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  // Map theme colors to the legacy Colors interface so the static
  // StyleSheet can use themed values. This is a migration bridge —
  // the static styles below reference these via the `themed` object.
  const themed = {
    textPrimary: colors.textPrimary,
    textSecondary: colors.textSecondary,
    textMuted: colors.textMuted,
    brand: colors.brand,
    border: colors.border,
    borderSubtle: colors.borderSubtle,
    surface: colors.surface,
    surfaceAlt: colors.surfaceAlt,
    surfaceElevated: colors.surfaceElevated,
    danger: colors.dangerText,
    dangerSubtle: colors.dangerSubtle,
    success: colors.successText,
    successSubtle: colors.successSubtle,
    warning: colors.warningText,
    background: colors.background,
    textInverse: colors.textInverse };
  const styles = React.useMemo(() => createStyles(themed), [themed]);
  const [stage, setStage] = React.useState<BidSheetStage>('entry');
  const [bidInput, setBidInput] = React.useState('');
  const [error, setError] = React.useState<TransactionError | null>(null);
  const [gbpAmount, setGbpAmount] = React.useState<number | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [isPreflighting, setIsPreflighting] = React.useState(false);
  const [sheetOpenedAtMs, setSheetOpenedAtMs] = React.useState(0);
  const [currentMinimum, setCurrentMinimum] = React.useState(auction.minimumNextBidGbp);
  // Extended-bidding feedback — set only from the committed bid's own
  // response echo (`auction.extended`/`endsAt`) or the reconciled
  // lookup replay; null means "this bid did not provably extend the
  // close" and the success stage stays silent.
  const [bidExtension, setBidExtension] = React.useState<{ endsAt: string | null } | null>(null);
  // Proxy bidding (max bid) state — G-18: max-bid is the default
  // grammar (eBay/Whatnot): every bid is a ceiling the engine defends.
  // The toggle stays as the explicit-bid escape for a bidder who wants
  // exactly this amount and nothing more.
  const [proxyEnabled, setProxyEnabled] = React.useState(true);
  const [maxBidInput, setMaxBidInput] = React.useState('');
  const [maxBidGbp, setMaxBidGbp] = React.useState<number | null>(null);
  const idempotencyKeyRef = React.useRef<string | null>(null);
  const isMountedRef = React.useRef(true);
  const { reconcile } = useUnknownOutcomeReconciliation();

  React.useEffect(() => {
    isMountedRef.current = true;
    return () => { isMountedRef.current = false; };
  }, []);

  // Shared authoritative snapshot helper — returns refreshed state or null on failure
  const getAuthoritativeSnapshot = async (): Promise<{
    minimumNextBidGbp: number;
    effectiveState: AuctionEffectiveState;
  } | null> => {
    if (!isSheetStateStale(sheetOpenedAtMs, Date.now())) {
      return {
        minimumNextBidGbp: currentMinimum,
        effectiveState: auction.effectiveState };
    }
    const snapshot = await onRefreshDetail();
    if (!snapshot) {
      return null;
    }
    const minFromSnapshot = snapshot.auction.minimumNextBidGbp;
    setCurrentMinimum(minFromSnapshot);
    setSheetOpenedAtMs(Date.now());
    const snapshotState: AuctionEffectiveState =
      snapshot.auction.cancelledAt ? 'cancelled'
      : snapshot.auction.settledAt ? 'settled'
      : snapshot.auction.lifecycle;
    return { minimumNextBidGbp: minFromSnapshot, effectiveState: snapshotState };
  };

  // Reset on open
  React.useEffect(() => {
    if (visible) {
      // Use pre-filled amount from notification if provided, otherwise calculate suggested bid
      const suggested = initialBidAmount
        ? initialBidAmount.toFixed(2)
        : getSuggestedBid(auction.minimumNextBidGbp, currencyCode, fxRates);
      setBidInput(suggested);
      setStage('entry');
      setError(null);
      setGbpAmount(null);
      setIsSubmitting(false);
      setCurrentMinimum(auction.minimumNextBidGbp);
      setSheetOpenedAtMs(Date.now());
      // G-18: proxy max-bid is the default grammar — reset to ON each
      // open so a previous session's escape never leaks into a new bid.
      setProxyEnabled(true);
      setMaxBidInput('');
      setMaxBidGbp(null);
      setBidExtension(null);
      idempotencyKeyRef.current = null;
    }
  }, [visible, auction.minimumNextBidGbp, currencyCode, fxRates, initialBidAmount]);

  // Lifecycle guard — close sheet if auction transitions to terminal
  React.useEffect(() => {
    if (visible && shouldCloseSheetDueToLifecycle(auction.effectiveState)) {
      setError({
        kind: auction.effectiveState === 'cancelled' ? 'auction_cancelled' : 'auction_ended',
        message: auction.effectiveState === 'cancelled'
          ? t('bidSheet.errors.auctionCancelled')
          : auction.effectiveState === 'settled'
            ? t('bidSheet.errors.auctionSettled')
            : t('bidSheet.errors.auctionEnded'),
        canRetry: false,
        transactionPossible: false,
        isAmbiguous: false });
      setStage('error');
    }
  }, [visible, auction.effectiveState]);

  // Update minimum if auction detail refreshed
  React.useEffect(() => {
    if (visible) {
      setCurrentMinimum(auction.minimumNextBidGbp);
    }
  }, [auction.minimumNextBidGbp, visible]);

  const handleInputChange = (v: string) => {
    setBidInput(sanitizeDecimalInput(v));
    setError(null);
  };

  // G-14: increment-multiple chips — eBay's concrete "+£5 / +£10" grammar.
  // The step is the server's effective enforced increment (bid-terms
  // `minIncrementGbp`); fall back to minimumNextBid − currentBid, then a
  // 1-unit floor so the chips can never suggest below the real minimum.
  const effectiveIncrementGbp =
    auction.minIncrementGbp != null && auction.minIncrementGbp > 0
      ? auction.minIncrementGbp
      : Math.max(0.01, auction.minimumNextBidGbp - auction.currentBidGbp);
  const incrementChips = [1, 2, 5].map((multiplier) => ({
    multiplier,
    stepGbp: effectiveIncrementGbp * multiplier,
  }));

  const handleIncrementStep = (stepGbp: number) => {
    haptics.selection();
    const stepDisplay = convertGbpToDisplayAmount(stepGbp, currencyCode, fxRates);
    const floorDisplay = convertGbpToDisplayAmount(currentMinimum, currencyCode, fxRates);
    setBidInput(applyIncrementStep(bidInput, stepDisplay, floorDisplay));
    setError(null);
  };

  // Validate the optional proxy max bid. Returns the validated GBP amount
  // or null with an error set on the caller's behalf.
  const validateMaxBid = (
    maxBidDisplay: string,
    bidGbp: number,
    minGbp: number,
  ): { gbp: number | null; error: TransactionError | null } => {
    const raw = Number(maxBidDisplay);
    if (!Number.isFinite(raw) || raw <= 0) {
      return {
        gbp: null,
        error: {
          kind: 'invalid_amount',
          message: t('bidSheet.errors.enterMaxBid'),
          canRetry: true,
          transactionPossible: true,
          isAmbiguous: false } };
    }
    const maxGbp = convertDisplayToGbpAmount(raw, currencyCode, fxRates);
    if (!Number.isFinite(maxGbp) || maxGbp <= 0) {
      return {
        gbp: null,
        error: {
          kind: 'invalid_amount',
          message: t('bidSheet.errors.convertMaxBid'),
          canRetry: true,
          transactionPossible: true,
          isAmbiguous: false } };
    }
    if (maxGbp < bidGbp) {
      return {
        gbp: null,
        error: {
          kind: 'invalid_amount',
          message: t('bidSheet.errors.maxBidBelowBid'),
          canRetry: true,
          transactionPossible: true,
          isAmbiguous: false } };
    }
    if (maxGbp < minGbp) {
      return {
        gbp: null,
        error: {
          kind: 'below_minimum',
          message: t('bidSheet.errors.maxBidBelowMin'),
          canRetry: true,
          transactionPossible: true,
          isAmbiguous: false } };
    }
    return { gbp: maxGbp, error: null };
  };

  const handleMaxBidChange = (v: string) => {
    setMaxBidInput(sanitizeDecimalInput(v));
    setError(null);
  };

  const handleProceedToReview = async () => {
    setIsPreflighting(true);
    try {
      const snapshot = await getAuthoritativeSnapshot();
      if (!snapshot) {
        setError({
          kind: 'network_failure',
          message: t('bidSheet.errors.verifyState'),
          canRetry: true,
          transactionPossible: true,
          isAmbiguous: true });
        return;
      }

      const result = validateBidEntry(bidInput, currencyCode, fxRates, {
        minimumNextBidGbp: snapshot.minimumNextBidGbp,
        isSeller: auction.isSeller,
        effectiveState: snapshot.effectiveState,
        isSubmitting });

      if (!result.valid || !result.gbpAmount) {
        setError(result.error);
        return;
      }

      const validatedGbpAmount = result.gbpAmount;

      // Validate optional proxy max bid against the authoritative snapshot
      if (proxyEnabled) {
        const maxResult = validateMaxBid(maxBidInput, validatedGbpAmount, snapshot.minimumNextBidGbp);
        if (maxResult.error) {
          setError(maxResult.error);
          return;
        }
        setMaxBidGbp(maxResult.gbp);
      } else {
        setMaxBidGbp(null);
      }

      setGbpAmount(validatedGbpAmount);
      setError(null);
      setStage('review');
    } finally {
      setIsPreflighting(false);
    }
  };

  const handleConfirmBid = async () => {
    if (isSubmitting || gbpAmount === null) return;

    setIsPreflighting(true);
    let validatedGbpAmount = gbpAmount;
    let validatedMaxBidGbp: number | null = null;

    try {
      const snapshot = await getAuthoritativeSnapshot();
      if (!snapshot) {
        setError({
          kind: 'network_failure',
          message: t('bidSheet.errors.verifyState'),
          canRetry: true,
          transactionPossible: true,
          isAmbiguous: true });
        setStage('entry');
        return;
      }

      // Re-validate after refresh using the returned snapshot values
      const result = validateBidEntry(bidInput, currencyCode, fxRates, {
        minimumNextBidGbp: snapshot.minimumNextBidGbp,
        isSeller: auction.isSeller,
        effectiveState: snapshot.effectiveState,
        isSubmitting });
      if (!result.valid || !result.gbpAmount) {
        setError(result.error);
        setStage('entry');
        return;
      }
      validatedGbpAmount = result.gbpAmount;
      setGbpAmount(validatedGbpAmount);

      // Re-validate optional proxy max bid against the refreshed snapshot
      if (proxyEnabled) {
        const maxResult = validateMaxBid(maxBidInput, validatedGbpAmount, snapshot.minimumNextBidGbp);
        if (maxResult.error) {
          setError(maxResult.error);
          setStage('entry');
          return;
        }
        validatedMaxBidGbp = maxResult.gbp;
        setMaxBidGbp(validatedMaxBidGbp);
      } else {
        setMaxBidGbp(null);
      }
    } finally {
      setIsPreflighting(false);
    }

    // PASS 5: Create idempotency key using createStableId, once per attempt
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = createStableId();
    }

    setIsSubmitting(true);
    setStage('submitting');

    try {
      // Submit the validated local variable, not stale state
      const result = await onSubmitBid(
        validatedGbpAmount,
        idempotencyKeyRef.current,
        proxyEnabled && validatedMaxBidGbp != null ? validatedMaxBidGbp : undefined,
      );
      // Anti-sniping echo — only the committed bid's own response may
      // claim an extension; rejected bids never reach this line and a
      // replayed/capped bid reports extended: false.
      setBidExtension(
        result?.auction?.extended === true
          ? { endsAt: result.auction.endsAt ?? null }
          : null,
      );
      setStage('success');
      // Bid-placed compound haptic — fires only on a committed bid
      // (selection → light tap), never on entry/review/submitting.
      HapticPatterns.bidPlaced();
    } catch (err) {
      const parsed = parseApiError(err, t('bidSheet.errors.placeBidFallback'));
      const txError = mapApiErrorToTransactionError(
        err,
        t('bidSheet.errors.placeBidFallback'),
        parsed.code,
        parsed.status,
        parsed.message,
        parsed.isNetworkError,
        parsed.structuredDetails,
        currencyCode,
        fxRates,
      );
      setError(txError);
      haptics.error();

      if (txError.isAmbiguous) {
        // Ambiguous failure — the server may have committed the bid.
        // Instead of showing a generic error, poll the lookup endpoint
        // to resolve the outcome automatically. The idempotency key is
        // preserved so a manual retry (if reconciliation fails) won't
        // create a duplicate.
        setStage('unknown_outcome');
        const key = idempotencyKeyRef.current;
        if (!key) {
          setStage('error');
          return;
        }
        const result = await reconcile<AuctionBidLookupValue>({
          lookup: () => lookupAuctionBidByIdempotencyKey(key),
          onAcknowledged: (bid) => {
            // Bid was committed — treat as success.
            // The lookup replays the stored response's auction echo, so
            // `extended` still answers "did MY bid extend the close"
            // truthfully on the reconciled path.
            setBidExtension(
              bid.auction?.extended === true
                ? { endsAt: bid.auction.endsAt ?? null }
                : null,
            );
            setStage('success');
            HapticPatterns.bidPlaced();
            // Refresh detail so the auction reflects the new bid.
            void onRefreshDetail();
          },
          onSafeToRetry: () => {
            // The corrected bid lookup never reports this outcome — the
            // bid row commits behind the auction FOR UPDATE lock a
            // concurrent writer can hold past the client's timeout, so
            // absence is never proof (see lookupAuctionBidByIdempotencyKey).
            // If a lookup ever reports it anyway, refuse to treat it as
            // proof that no bid was placed: clearing the key here would
            // let a retry mint a second bid while the first POST's
            // transaction can still commit. Keep the key and give the same
            // honest ambiguous state as an unresolved poll — its retry
            // replays the same key.
            setError(txError);
            setStage('error');
          },
          onUnresolved: () => {
            // Could not determine — show the ambiguous error with retry.
            setError(txError);
            setStage('error');
          },
          shouldContinue: () => isMountedRef.current && visible });
        if (result.outcome === 'acknowledged' || result.outcome === 'safe_to_retry') {
          return;
        }
        // 'unresolved' falls through to the error stage set by onUnresolved.
        return;
      } else if (txError.kind === 'buy_now_review_required') {
        // Recoverable conflict — refresh detail once to get authoritative Buy Now price
        await onRefreshDetail();
        // Preserve the entered bid so user can return to it
        // Do NOT reset idempotency key — this was a definitive rejection, not a transaction
        idempotencyKeyRef.current = null;
        setStage('recoverable_conflict');
      } else if (txError.transactionPossible) {
        // Definitive rejection with retry possible — refresh and reset key for new attempt
        await onRefreshDetail();
        if (txError.updatedMinimumGbp) {
          setCurrentMinimum(txError.updatedMinimumGbp);
        }
        idempotencyKeyRef.current = null;
        setStage('entry');
      } else {
        // Definitive terminal rejection — no retry
        setStage('error');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEditFromReview = () => {
    setStage('entry');
    setError(null);
  };

  const handleDismiss = () => {
    if (isSubmitting) return;
    onDismiss();
  };

  const handleRetry = () => {
    setError(null);
    if (error?.isAmbiguous) {
      // Ambiguous failure — retry with the same idempotency key
      // Key is preserved, go back to review to confirm retry
      setStage('review');
    } else {
      // Definitive rejection — new key will be generated on next confirm
      idempotencyKeyRef.current = null;
      setStage('entry');
    }
  };

  const displayAmount = Number(bidInput);
  const gbpEquivalentText = formatGbpEquivalent(displayAmount, gbpAmount ?? 0, currencyCode);
  const isNonGbp = currencyCode !== 'GBP';

  return (
    <BottomSheet
      visible={visible}
      onDismiss={handleDismiss}
      snapPoint={0.65}
      blurIntensity={30}
    >
      <View style={styles.container}>
        {/* Item context header */}
        <View style={styles.itemHeader}>
          {auction.imageUrl ? (
            <CachedImage
              uri={auction.imageUrl}
              style={styles.itemThumb}
              containerStyle={styles.itemThumbContainer}
              contentFit="cover"
            />
          ) : (
            <View style={styles.itemThumbPlaceholder}>
              <AppIcon concept="image" size={IconSize.md} color={themed.textMuted} decorative />
            </View>
          )}
          <View style={styles.itemHeaderText}>
            <Headline style={styles.itemTitle} numberOfLines={1}>{auction.title}</Headline>
            <Meta style={styles.itemSeller}>by {auction.sellerName}</Meta>
          </View>
        </View>

        <View style={styles.divider} />

        {/* ── Entry stage — context first, then amount, then action ──
            P1-C bid composer order: current bid → minimum next bid →
            amount field → primary bid action. */}
        {stage === 'entry' && (
          <View style={styles.stageContent}>
            {/* Current bid + minimum to lead — context before input */}
            <View style={styles.bidContextStack}>
              <View style={styles.bidContextRow}>
                <Text style={styles.bidContextLabel}>{t('bidSheet.context.currentBid')}</Text>
                <Text style={styles.bidContextValue} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{formatFromFiat(auction.currentBidGbp, 'GBP')}</Text>
              </View>
              <View style={styles.bidContextRow}>
                <Text style={styles.bidContextLabel}>{t('bidSheet.context.minToLead')}</Text>
                <Text style={styles.bidContextValue} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{formatFromFiat(currentMinimum, 'GBP')}</Text>
              </View>
              <View style={styles.bidContextRow}>
                <Text style={styles.bidContextLabel}>{t('bidSheet.context.timeRemaining')}</Text>
                <Text style={[styles.bidContextValueSecondary, auction.effectiveState === 'live' && { color: themed.danger }]}>
                  {auction.countdownText}
                </Text>
              </View>
            </View>

            {/* Extended-bidding notice — one quiet line, read before the
                amount is committed: inside the trigger window the close
                WILL move ('may_extend'); 'extended' reports that a bid
                already moved it. */}
            {(auction.extensionState === 'may_extend' || auction.extensionState === 'extended') && (
              <View style={styles.extensionNoticeRow}>
                <AppIcon concept="clock" size={IconSize.xs} color={themed.textSecondary} accessible={false} />
                <Text style={styles.extensionNoticeText}>
                  {auction.extensionState === 'extended'
                    ? t('auction.extended')
                    : t('auction.finalWindowNotice')}
                </Text>
              </View>
            )}

            <Text style={styles.entryHeading} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{t('bidSheet.entry.heading')}</Text>

            {/* Large amount input — dominates the sheet */}
            <View style={styles.amountContainer}>
              <Text style={styles.amountCurrency}>{currencyCode}</Text>
              <AppInput
                value={bidInput}
                onChangeText={handleInputChange}
                keyboardType="decimal-pad"
                placeholder="0.00"
                accessibilityLabel={t('bidSheet.a11y.bidAmount')}
                accessibilityHint={t('bidSheet.a11y.bidAmountHint', { currency: currencyCode })}
                containerStyle={styles.amountInput}
                autoFocus
              />
            </View>

            {/* 1ZE equivalent — platform value */}
            <Text style={styles.amountIzeEquivalent} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
              {formatIzeAmount(toIze(Number(bidInput) || 0, currencyCode, fxRates), 2)}
            </Text>

            {/* Quick adjustments — G-14: concrete increment multiples of
                the enforced step (eBay "+£5" grammar), never percentages
                that can land below the real minimum. */}
            <View style={styles.incrementRow}>
              {incrementChips.map(({ multiplier, stepGbp }) => {
                const stepLabel = `+${formatFromFiat(stepGbp, 'GBP')}`;
                return (
                  <Pressable
                    key={multiplier}
                    style={({ pressed }) => [
                      styles.incrementChip,
                      pressed && styles.incrementChipPressed,
                    ]}
                    onPress={() => handleIncrementStep(stepGbp)}
                    disabled={isPreflighting || isSubmitting}
                    accessibilityLabel={t('bidSheet.a11y.increaseBid', { amount: stepLabel.replace('+', '') })}
                    accessibilityRole="button"
                  >
                    <Text style={styles.incrementText}>{stepLabel}</Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Proxy bidding toggle — restrained switch, no card chrome */}
            <View style={styles.proxyToggleRow}>
              <Text style={styles.proxyToggleLabel}>{t('bidSheet.entry.proxyLabel')}</Text>
              {/* Canonical switch — its built-in haptic replaces the manual
                  selection pulse that used to fire in the handler. */}
              <AppSwitch
                value={proxyEnabled}
                onValueChange={(v) => {
                  setProxyEnabled(v);
                  setError(null);
                  if (!v) setMaxBidInput('');
                }}
                disabled={isPreflighting || isSubmitting}
                accessibilityLabel={t('bidSheet.a11y.proxyToggle')}
              />
            </View>

            {/* Max bid input — same styling as the bid input, inline below */}
            {proxyEnabled && (
              <>
                <View style={styles.amountContainer}>
                  <Text style={styles.amountCurrency}>{currencyCode}</Text>
                  <AppInput
                    value={maxBidInput}
                    onChangeText={handleMaxBidChange}
                    keyboardType="decimal-pad"
                    placeholder="0.00"
                    accessibilityLabel={t('bidSheet.a11y.maxBidAmount')}
                    accessibilityHint={t('bidSheet.a11y.maxBidAmountHint', { currency: currencyCode })}
                    containerStyle={styles.amountInput}
                  />
                </View>
                <Text style={styles.amountIzeEquivalent} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
                  {formatIzeAmount(toIze(Number(maxBidInput) || 0, currencyCode, fxRates), 2)}
                </Text>
              </>
            )}

            {/* Bid confidence indicator — shows if the current amount would lead */}
            {(() => {
              const bidGbp = gbpAmount ?? 0;
              const wouldLead = bidGbp >= currentMinimum && bidGbp > 0;
              if (bidGbp <= 0) return null;
              return (
                <View style={[styles.confidenceRow, { backgroundColor: wouldLead ? themed.successSubtle : themed.dangerSubtle }]}>
                  <AppIcon
                    decorative
                    name={wouldLead ? 'checkmark-circle-outline' : 'alert-circle-outline'}
                    size={IconSize.xs}
                    color={wouldLead ? themed.success : themed.danger}
                  />
                  <Text style={[styles.confidenceText, { color: wouldLead ? themed.success : themed.danger }]}>
                    {wouldLead ? t('bidSheet.confidence.wouldLead') : t('bidSheet.confidence.belowMin')}
                  </Text>
                </View>
              );
            })()}

            {error && (
              <View
                style={styles.errorRow}
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
              >
                <AppIcon name="alert-circle-outline" size={IconSize.xs} color={themed.danger} accessible={false} />
                <Text style={styles.errorText}>{transactionErrorText(t, error)}</Text>
              </View>
            )}

            {/* Single dominant action */}
            <AppButton
              style={styles.dominantAction}
              onPress={handleProceedToReview}
              variant="primary"
              size="md"
              align="center"
              title={isPreflighting ? t('bidSheet.actions.checking') : proxyEnabled ? t('bidSheet.actions.reviewProxy') : t('bidSheet.actions.review')}
              disabled={isPreflighting || isSubmitting}
              accessibilityLabel={t('bidSheet.a11y.reviewBid')}
            />
            <Pressable
              style={styles.dismissLink}
              onPress={handleDismiss}
              hitSlop={HitSlop.around(IconSize.xs)}
              accessibilityRole="button"
              accessibilityLabel={t('bidSheet.a11y.cancelBid')}
            >
              <Text style={styles.dismissLinkText}>{t('bidSheet.actions.cancel')}</Text>
            </Pressable>
          </View>
        )}

        {/* ── Review stage — clean confirmation receipt ── */}
        {stage === 'review' && (
          <View style={styles.stageContent}>
            <Text style={styles.reviewHeading} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{t('bidSheet.review.heading')}</Text>

            {/* Dominant bid amount. The financial tier reflows instead of
                capping the user's text — so this value wraps rather than
                truncating at large OS text (the old numberOfLines={1}
                ellipsised the exact number the user is about to commit).
                At default scale the amount still renders on one line. */}
            <View style={styles.reviewAmountBlock}>
              <Text style={styles.reviewAmountValue} maxFontSizeMultiplier={MAX_FONT_SCALE.financial} accessibilityLabel={`${currencyCode} ${bidInput}`}>
                {currencyCode} {bidInput}
              </Text>
              <Text style={styles.reviewAmountIze} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
                {formatIzeAmount(gbpAmount ? toIze(gbpAmount, 'GBP', fxRates) : 0, 2)}
              </Text>
              {isNonGbp && gbpEquivalentText && (
                <Text style={styles.reviewGbpEquivalent} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{gbpEquivalentText}</Text>
              )}
            </View>

            {/* Receipt details */}
            <View style={styles.reviewReceipt}>
              <View style={styles.reviewReceiptRow}>
                <Text style={styles.reviewReceiptLabel}>{t('bidSheet.review.currentValue')}</Text>
                <Text style={styles.reviewReceiptValue} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{formatFromFiat(auction.currentBidGbp, 'GBP')}</Text>
              </View>
              <View style={styles.reviewReceiptRow}>
                <Text style={styles.reviewReceiptLabel}>{t('bidSheet.context.minToLead')}</Text>
                <Text style={styles.reviewReceiptValue} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{formatFromFiat(currentMinimum, 'GBP')}</Text>
              </View>
              {proxyEnabled && maxBidGbp != null && (
                <View style={styles.reviewReceiptRow}>
                  <Text style={styles.reviewReceiptLabel}>{t('bidSheet.review.maxBid')}</Text>
                  <Text style={styles.reviewReceiptValue} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{formatFromFiat(maxBidGbp, 'GBP')}</Text>
                </View>
              )}
              <View style={styles.reviewReceiptRow}>
                <Text style={styles.reviewReceiptLabel}>{t('bidSheet.context.timeRemaining')}</Text>
                {/* One tier for the receipt's value column — the money rows
                    set the tier and the time/notice/name rows ride it rather
                    than rendering a second scale grammar in one column. */}
                <Text style={styles.reviewReceiptValue} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{auction.countdownText}</Text>
              </View>
              {(auction.extensionState === 'may_extend' || auction.extensionState === 'extended') && (
                <View style={styles.reviewReceiptRow}>
                  <Text style={styles.reviewReceiptLabel}>{t('auction.extendedBidding')}</Text>
                  <Text style={styles.reviewReceiptValue} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
                    {auction.extensionState === 'extended'
                      ? t('auction.extended')
                      : t('auction.mayExtend')}
                  </Text>
                </View>
              )}
              <View style={styles.reviewReceiptRow}>
                <Text style={styles.reviewReceiptLabel}>{t('bidSheet.review.seller')}</Text>
                <Text style={styles.reviewReceiptValue} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{auction.sellerName}</Text>
              </View>
            </View>

            {/* P0: Risk disclosure — binding bid, payment deadline,
                limited retraction. Presented above the confirm button,
                not buried in fine print. The user must acknowledge these
                terms before committing to a near-irreversible action. */}
            <View style={styles.commitmentBlock}>
              <View style={styles.commitmentRow}>
                <AppIcon concept="info" size={IconSize.xs} color={themed.textSecondary} decorative />
                <Text style={styles.commitmentText}>
                  {t('bidSheet.commitment.binding')}
                </Text>
              </View>
              <View style={styles.commitmentRow}>
                <AppIcon concept="clock" size={IconSize.xs} color={themed.textSecondary} decorative />
                <Text style={styles.commitmentText}>
                  {t('bidSheet.commitment.payment')}
                </Text>
              </View>
              <View style={styles.commitmentRow}>
                <AppIcon concept="lock" size={IconSize.xs} color={themed.textSecondary} decorative />
                <Text style={styles.commitmentText}>
                  {t('bidSheet.commitment.retraction')}
                </Text>
              </View>
            </View>

            {error && (
              <View
                style={styles.errorRow}
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
              >
                <AppIcon name="alert-circle-outline" size={IconSize.xs} color={themed.danger} accessible={false} />
                <Text style={styles.errorText}>{transactionErrorText(t, error)}</Text>
              </View>
            )}

            {/* Single dominant action + quiet edit */}
            <AppButton
              style={styles.dominantAction}
              onPress={handleConfirmBid}
              variant="primary"
              size="md"
              align="center"
              title={isPreflighting ? t('bidSheet.actions.checking') : proxyEnabled ? t('bidSheet.actions.placeProxy') : t('bidSheet.actions.confirm')}
              disabled={isPreflighting || isSubmitting}
              accessibilityLabel={t('bidSheet.a11y.confirmSubmit')}
            />
            <Pressable
              style={styles.dismissLink}
              onPress={handleEditFromReview}
              hitSlop={HitSlop.around(IconSize.xs)}
              accessibilityRole="button"
              accessibilityLabel={t('bidSheet.a11y.editBid')}
            >
              <Text style={styles.dismissLinkText}>{t('bidSheet.actions.editBid')}</Text>
            </Pressable>
          </View>
        )}

        {/* ── Submitting stage ── */}
        {/* Submitting fills the sheet stage — an area load, not a
            control-local spinner. Same grammar as the reconciling
            stage below: the shared loading surface owns the shimmer
            and the live region. */}
        {stage === 'submitting' && (
          <View style={styles.centerStage}>
            <FlagshipState
              variant="loading"
              title={t('bidSheet.states.submitting.title')}
              subtitle={t('bidSheet.states.submitting.subtitle')}
            />
          </View>
        )}

        {/* ── Unknown outcome stage ── */}
        {/* The bid response was lost. We are polling the backend to
            determine whether the bid was committed. The user must not
            retry until the status is resolved. Reconciling is an area
            load, not a control-local spinner — the shared loading
            surface owns the grammar (shimmer + live region). */}
        {stage === 'unknown_outcome' && (
          <View style={styles.centerStage}>
            <FlagshipState
              variant="loading"
              title={t('bidSheet.states.checking.title')}
              subtitle={t('bidSheet.states.checking.subtitle')}
            />
          </View>
        )}

        {/* ── Success stage ── */}
        {stage === 'success' && (
          <View style={styles.centerStage}>
            <View style={styles.successIcon}>
              <AppIcon name="checkmark-circle" size={IconSize.display} color={themed.success} decorative />
            </View>
            <Text style={styles.successTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{t('bidSheet.success.title')}</Text>
            <Text style={styles.successDetail}>
              {t('bidSheet.success.detail', { amount: formatFromFiat(gbpAmount ?? 0, 'GBP') })}
            </Text>
            {/* Extended-bidding echo — rendered only when THIS bid's own
                response (or the reconciled lookup replay) proves the
                close moved. Never shown for rejected, replayed, or
                capped bids. */}
            {bidExtension && (
              <View style={styles.extensionSuccessRow} accessibilityLiveRegion="polite">
                <AppIcon concept="clock" size={IconSize.xs} color={themed.textSecondary} accessible={false} />
                <Text style={styles.extensionSuccessText}>
                  {bidExtension.endsAt
                    ? t('auction.biddingExtendedWithTime', { time: formatTime(bidExtension.endsAt) })
                    : t('auction.extended')}
                </Text>
              </View>
            )}
            <AppButton
              style={styles.doneBtn}
              onPress={handleDismiss}
              variant="primary"
              size="md"
              align="center"
              title={t('bidSheet.success.done')}
              accessibilityLabel={t('bidSheet.a11y.closeConfirmation')}
            />
          </View>
        )}

        {/* ── Recoverable conflict stage ── */}
        {stage === 'recoverable_conflict' && error && error.kind === 'buy_now_review_required' && (
          <View style={styles.stageContent}>
            <View style={styles.conflictIconRow}>
              <AppIcon concept="info" size={IconSize.xl} color={themed.brand} decorative />
            </View>
            <Text style={styles.conflictHeading} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{t('bidSheet.conflict.heading')}</Text>
            <Text style={styles.conflictExplanation}>{transactionErrorText(t, error)}</Text>
            {error.buyNowPriceGbp && (
              <View style={styles.conflictPriceRow}>
                <Meta style={styles.conflictPriceLabel}>{t('bidSheet.conflict.buyNowPrice')}</Meta>
                <Text style={styles.conflictPriceValue}>
                  {formatFromFiat(error.buyNowPriceGbp, 'GBP')}
                </Text>
              </View>
            )}

            <View style={styles.actions}>
              <AppButton
                style={styles.actionBtn}
                onPress={handleEditFromReview}
                variant="secondary"
                size="md"
                align="center"
                title={t('bidSheet.conflict.editBid')}
                accessibilityLabel={t('bidSheet.a11y.editBidAmount')}
              />
              <AppButton
                style={[styles.actionBtn, styles.primaryBtn]}
                onPress={onReviewBuyNow}
                variant="primary"
                size="md"
                align="center"
                title={t('bidSheet.conflict.reviewBuyNow')}
                accessibilityLabel={t('bidSheet.a11y.reviewBuyNow')}
              />
            </View>
          </View>
        )}

        {/* ── Error (terminal) stage ── */}
        {stage === 'error' && error && (
          <View style={styles.stageContent}>
            <View style={styles.errorIconSmall}>
              <AppIcon name="alert-circle-outline" size={IconSize.lg} color={themed.danger} decorative />
            </View>
            <Text style={styles.errorTitle}>{transactionErrorText(t, error)}</Text>
            <View style={styles.actions}>
              {error.canRetry && (
                <AppButton
                  style={[styles.actionBtn, styles.primaryBtn]}
                  onPress={handleRetry}
                  variant="primary"
                  size="md"
                  align="center"
                  title={t('bidSheet.error.tryAgain')}
                  accessibilityLabel={t('bidSheet.a11y.retryBid')}
                />
              )}
              <AppButton
                style={styles.actionBtn}
                onPress={handleDismiss}
                variant="secondary"
                size="md"
                align="center"
                title={t('bidSheet.error.close')}
                accessibilityLabel={t('bidSheet.a11y.closeSheet')}
              />
            </View>
          </View>
        )}
      </View>
    </BottomSheet>
  );
}

const createStyles = (themed: {
  textPrimary: string; textSecondary: string; textMuted: string;
  brand: string; border: string; borderSubtle: string;
  surface: string; surfaceAlt: string; surfaceElevated: string;
  danger: string; dangerSubtle: string; success: string; successSubtle: string;
  warning: string; background: string; textInverse: string;
}) => StyleSheet.create({
  container: {
    paddingHorizontal: Space.md,
    paddingBottom: Space.md },
  // Item summary row around a ThumbSize.row thumbnail: 48 + Space.xs x2 = RowGeometry.withMedia, the same
  // media-row height the inbox rows use.
  itemHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.xs },
  itemThumb: {
    width: ThumbSize.row,
    height: ThumbSize.row,
    borderRadius: Radius.md },
  itemThumbContainer: {
    width: ThumbSize.row,
    height: ThumbSize.row,
    borderRadius: Radius.md },
  itemThumbPlaceholder: {
    width: ThumbSize.row,
    height: ThumbSize.row,
    borderRadius: Radius.md,
    backgroundColor: themed.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center' },
  itemHeaderText: {
    flex: 1 },
  itemTitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: themed.textPrimary },
  itemSeller: {
    fontSize: TypographyV2.meta.size,
    color: themed.textSecondary,
    marginTop: Space.xxs },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: themed.border,
    marginBottom: Space.sm },
  stageContent: {
    gap: Space.sm },
  // ── Entry stage — large centered amount ──
  entryHeading: {
    fontSize: TypographyV2.meta.size,
    color: themed.textMuted,
    fontFamily: TypographyV2.meta.fontFamily,
    textAlign: 'center',
    marginTop: Space.xs },
  amountContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs,
    paddingVertical: Space.md },
  amountCurrency: {
    fontSize: TypographyV2.priceList.size,
    color: themed.textMuted,
    fontFamily: TypographyV2.priceList.fontFamily },
  amountInput: {
    flex: 1 },
  amountIzeEquivalent: {
    fontSize: TypographyV2.meta.size,
    color: themed.brand,
    fontFamily: TypographyV2.meta.fontFamily,
    textAlign: 'center',
    marginBottom: Space.sm,
    fontVariant: ['tabular-nums'] },
  bidContextStack: {
    gap: Space.xsSm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: themed.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: themed.border,
    paddingVertical: Space.sm },
  bidContextRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center' },
  bidContextLabel: {
    fontSize: TypographyV2.meta.size - 2,
    color: themed.textMuted,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: LetterSpacing.caps,
    textTransform: 'uppercase' },
  bidContextValue: {
    fontSize: TypographyV2.bodyStrong.size,
    color: themed.textPrimary,
    fontFamily: TypographyV2.priceList.fontFamily,
    fontVariant: ['tabular-nums'],
    textAlign: 'right' },
  bidContextValueSecondary: {
    fontSize: TypographyV2.body.size,
    color: themed.textSecondary,
    fontFamily: TypographyV2.body.fontFamily,
    fontVariant: ['tabular-nums'],
    textAlign: 'right' },
  dominantAction: {
    width: '100%',
    marginTop: Space.xs },
  dismissLink: {
    alignItems: 'center',
    paddingVertical: Space.sm,
    marginTop: Space.xs },
  dismissLinkText: {
    fontSize: TypographyV2.body.size,
    color: themed.textMuted,
    fontFamily: TypographyV2.body.fontFamily },
  // ── Review stage — receipt ──
  reviewHeading: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: themed.textMuted,
    letterSpacing: LetterSpacing.caps,
    textAlign: 'center',
    marginBottom: Space.sm,
    textTransform: 'uppercase' },
  reviewAmountBlock: {
    alignItems: 'center',
    paddingVertical: Space.md,
    gap: Space.xs },
  reviewAmountValue: {
    fontSize: TypographyV2.display.size + 4,
    lineHeight: TypographyV2.display.lineHeight + 4,
    fontWeight: '700',
    letterSpacing: TypographyV2.display.letterSpacing,
    color: themed.textPrimary,
    fontFamily: TypographyV2.display.fontFamily,
    fontVariant: ['tabular-nums'] },
  reviewAmountIze: {
    fontSize: TypographyV2.body.size,
    color: themed.brand,
    fontFamily: TypographyV2.body.fontFamily,
    fontVariant: ['tabular-nums'] },
  reviewGbpEquivalent: {
    fontSize: TypographyV2.meta.size,
    color: themed.textMuted,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'] },
  reviewReceipt: {
    gap: Space.xsSm,
    paddingVertical: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: themed.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: themed.border },
  reviewReceiptRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center' },
  reviewReceiptLabel: {
    fontSize: TypographyV2.meta.size - 2,
    color: themed.textMuted,
    fontFamily: TypographyV2.meta.fontFamily,
 },
  reviewReceiptValue: {
    fontSize: TypographyV2.body.size,
    color: themed.textPrimary,
    fontFamily: TypographyV2.body.fontFamily,
    fontVariant: ['tabular-nums'],
    textAlign: 'right' },
  countdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginBottom: Space.xs },
  izeEquivalentText: {
    fontSize: TypographyV2.meta.size,
    color: themed.textMuted,
    fontFamily: TypographyV2.meta.fontFamily,
    marginBottom: Space.xs },
  countdownText: {
    fontSize: TypographyV2.meta.size,
    color: themed.textSecondary,
    fontFamily: TypographyV2.meta.fontFamily },
  input: {
    marginBottom: Space.xs },
  incrementRow: {
    flexDirection: 'row',
    gap: Space.sm,
    marginBottom: Space.sm },
  incrementChip: {
    flex: 1,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.smMd,
    borderRadius: Radius.md,
    backgroundColor: themed.surfaceAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: themed.border,
    alignItems: 'center',
    minHeight: Control.hit,
    justifyContent: 'center' },
  incrementChipPressed: {
    backgroundColor: themed.border,
    opacity: 0.85 },
  incrementText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: themed.textPrimary },
  proxyToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Space.xs },
  proxyToggleLabel: {
    fontSize: TypographyV2.body.size,
    color: themed.textPrimary,
    fontFamily: TypographyV2.body.fontFamily },
  confidenceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.sm,
    borderRadius: Radius.md,
    marginBottom: Space.sm },
  confidenceText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    lineHeight: TypographyV2.meta.lineHeight },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.xsSm,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.sm,
    borderRadius: Radius.md,
    backgroundColor: themed.dangerSubtle,
    marginBottom: Space.sm },
  errorText: {
    flex: 1,
    fontSize: TypographyV2.metaCopy.size,
    color: themed.danger,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    lineHeight: TypographyV2.metaCopy.lineHeight },
  actions: {
    flexDirection: 'row',
    gap: Space.sm,
    marginTop: Space.xs },
  actionBtn: {
    flex: 1 },
  primaryBtn: {},
  reviewDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: themed.border,
    marginVertical: Space.xs },
  commitmentBlock: {
    gap: Space.xxs,
    paddingVertical: Space.xs },
  commitmentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    paddingVertical: Space.xxs },
  commitmentText: {
    fontSize: TypographyV2.meta.size,
    color: themed.textSecondary,
    fontFamily: TypographyV2.meta.fontFamily },
  // Extended-bidding notice — same quiet grammar as the commitment
  // rows: one icon, one line, no surface chrome.
  extensionNoticeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    paddingVertical: Space.xxs,
    marginTop: Space.xs },
  extensionNoticeText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    color: themed.textSecondary,
    fontFamily: TypographyV2.meta.fontFamily,
    lineHeight: TypographyV2.meta.lineHeight },
  extensionSuccessRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xsSm },
  extensionSuccessText: {
    fontSize: TypographyV2.body.size,
    color: themed.textSecondary,
    fontFamily: TypographyV2.body.fontFamily },
  centerStage: {
    alignItems: 'center',
    paddingVertical: Space.xl,
    gap: Space.md },
  successIcon: {
    marginBottom: Space.xs },
  successTitle: {
    fontSize: TypographyV2.priceList.size,
    fontFamily: TypographyV2.priceList.fontFamily,
    color: themed.textPrimary },
  successDetail: {
    fontSize: TypographyV2.body.size,
    color: themed.textSecondary,
    fontFamily: TypographyV2.body.fontFamily },
  doneBtn: {
    minWidth: 160,
    marginTop: Space.sm },
  errorIcon: {
    marginBottom: Space.xs },
  errorIconSmall: {
    marginBottom: Space.xs },
  errorTitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: themed.textPrimary,
    textAlign: 'center',
    paddingHorizontal: Space.md },
  conflictIconRow: {
    alignItems: 'center',
    marginBottom: Space.xs },
  conflictHeading: {
    fontSize: TypographyV2.priceList.size,
    fontFamily: TypographyV2.priceList.fontFamily,
    color: themed.textPrimary,
    textAlign: 'center',
    marginBottom: Space.xs },
  conflictExplanation: {
    fontSize: TypographyV2.bodyStrong.size,
    color: themed.textSecondary,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    textAlign: 'center',
    paddingHorizontal: Space.sm,
    marginBottom: Space.md },
  conflictPriceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md,
    backgroundColor: themed.surfaceAlt,
    borderRadius: Radius.md,
    marginBottom: Space.md },
  conflictPriceLabel: {
    fontSize: TypographyV2.body.size,
    color: themed.textSecondary },
  conflictPriceValue: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: themed.textPrimary } });

