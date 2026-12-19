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
import { Control, HitSlop, LetterSpacing, Radius, Space, ThumbSize } from '../../theme/designTokens'
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import {
  sanitizeDecimalInput,
  convertDisplayToGbpAmount,
  convertGbpToDisplayAmount } from '../../utils/currencyAuthoringFlows';
import { toIze, formatIzeAmount } from '../../utils/currency';
import { createStableId } from '../../utils/createStableId';
import { haptics } from '../../utils/haptics';
import { HapticPatterns } from '../../utils/hapticPatterns';
import type { SupportedCurrencyCode } from '../../constants/currencies';
import type { FxRates } from '../../utils/currency';
import type { useFormattedPrice } from '../../hooks/useFormattedPrice';
import type { AuctionDetailResponse, PlaceAuctionPreBidResult } from '../../services/marketApi';
import { getAuctionPreBids } from '../../services/marketApi';
import type { AuctionEffectiveState } from '../../hooks/useServerClock';
import {
  validatePreBidEntry,
  applyQuickIncrement,
  mapApiErrorToTransactionError,
  formatGbpEquivalent,
  isSheetStateStale,
  transactionErrorText,
  type BidSheetStage,
  type TransactionError } from '../../utils/transactionSheetLogic';
import { parseApiError } from '../../lib/apiClient';
import { useUnknownOutcomeReconciliation } from '../../hooks/useUnknownOutcomeReconciliation';

/**
 * PreBidSheet — the scheduled-auction counterpart to BidSheet.
 *
 * A pre-bid is an absentee commitment placed while the lot is still
 * scheduled; it folds into the live ledger in commitment order the
 * moment the auction opens (backend auctionPreBids.ts + sweep pass 0).
 * The sheet mirrors the bid sheet's stage grammar — entry → review →
 * submitting → success/error/unknown_outcome — with the lifecycle axis
 * inverted: 'upcoming' is the ONLY state that accepts the write, and a
 * mid-sheet go-live is a terminal 'auction_opened' error, never a
 * silent resubmit.
 *
 * Privacy contract: the only demand figure rendered is the public
 * pending count. Other bidders' amounts never reach the client; the
 * viewer's own row is shown because it's theirs by definition.
 */
export interface PreBidSheetAuctionContext {
  id: string;
  title: string;
  imageUrl: string | null;
  /** Opening floor — the wire serves starting_bid + min_increment as
   *  minimumNextBidGbp while the lot is scheduled (current_bid seeds
   *  at the starting price). The route enforces the same figure and
   *  returns the authoritative value on PREBID_BELOW_MINIMUM. */
  minimumPreBidGbp: number;
  sellerName: string;
  effectiveState: AuctionEffectiveState;
  isSeller: boolean;
  /** Pending pre-bids on this lot — the public count only. */
  preBidCount: number;
  /** The viewer's own pending row — null when they haven't committed. */
  viewerPreBid: {
    id: number;
    amountGbp: number;
    maxBidGbp: number | null;
    createdAt: string;
  } | null;
  countdownText: string;
}

interface PreBidSheetProps {
  visible: boolean;
  onDismiss: () => void;
  auction: PreBidSheetAuctionContext;
  currencyCode: SupportedCurrencyCode;
  fxRates: Partial<FxRates>;
  formatFromFiat: ReturnType<typeof useFormattedPrice>['formatFromFiat'];
  onSubmitPreBid: (gbpAmount: number, idempotencyKey: string, maxBidGbp?: number) => Promise<PlaceAuctionPreBidResult>;
  onWithdrawPreBid: () => Promise<{ ok: true; preBidCount: number }>;
  onRefreshDetail: () => Promise<AuctionDetailResponse | null>;
  serverClockMs: number;
}

export function PreBidSheet({
  visible,
  onDismiss,
  auction,
  currencyCode,
  fxRates,
  formatFromFiat,
  onSubmitPreBid,
  onWithdrawPreBid,
  onRefreshDetail }: PreBidSheetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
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
  const [currentMinimum, setCurrentMinimum] = React.useState(auction.minimumPreBidGbp);
  // The pending action so submitting/success read the truth — a
  // withdrawal is not a placement.
  const [pendingAction, setPendingAction] = React.useState<'place' | 'withdraw'>('place');
  // Proxy ceiling — armed when the pre-bid folds at go-live.
  const [proxyEnabled, setProxyEnabled] = React.useState(false);
  const [maxBidInput, setMaxBidInput] = React.useState('');
  const [maxBidGbp, setMaxBidGbp] = React.useState<number | null>(null);
  const [replaced, setReplaced] = React.useState(false);
  const idempotencyKeyRef = React.useRef<string | null>(null);
  const isMountedRef = React.useRef(true);
  const { reconcile } = useUnknownOutcomeReconciliation();

  React.useEffect(() => {
    isMountedRef.current = true;
    return () => { isMountedRef.current = false; };
  }, []);

  // Shared authoritative snapshot — the pre-bid floor rides the same
  // minimumNextBidGbp field the detail read serves while scheduled.
  const getAuthoritativeSnapshot = async (): Promise<{
    minimumPreBidGbp: number;
    effectiveState: AuctionEffectiveState;
  } | null> => {
    if (!isSheetStateStale(sheetOpenedAtMs, Date.now())) {
      return {
        minimumPreBidGbp: currentMinimum,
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
    return { minimumPreBidGbp: minFromSnapshot, effectiveState: snapshotState };
  };

  // Reset on open — prefill from the viewer's own pending row so
  // "Edit pre-bid" is a raise-in-place, not a fresh commitment.
  React.useEffect(() => {
    if (visible) {
      const own = auction.viewerPreBid;
      const suggested = own
        ? convertGbpToDisplayAmount(own.amountGbp, currencyCode, fxRates).toFixed(2)
        : convertGbpToDisplayAmount(auction.minimumPreBidGbp, currencyCode, fxRates).toFixed(2);
      setBidInput(suggested);
      setStage('entry');
      setError(null);
      setGbpAmount(null);
      setIsSubmitting(false);
      setPendingAction('place');
      setCurrentMinimum(auction.minimumPreBidGbp);
      setSheetOpenedAtMs(Date.now());
      setReplaced(false);
      setProxyEnabled(own?.maxBidGbp != null);
      setMaxBidInput(
        own?.maxBidGbp != null
          ? convertGbpToDisplayAmount(own.maxBidGbp, currencyCode, fxRates).toFixed(2)
          : '',
      );
      setMaxBidGbp(null);
      idempotencyKeyRef.current = null;
    }
  }, [visible, auction.minimumPreBidGbp, auction.viewerPreBid, currencyCode, fxRates]);

  // Lifecycle guard — inverted vs the bid sheet: anything that isn't
  // 'upcoming' closes the pre-bid window. A mid-sheet go-live means the
  // commitment folded into the book; the honest next step is a live bid.
  React.useEffect(() => {
    if (visible && auction.effectiveState !== 'upcoming') {
      setError({
        kind: auction.effectiveState === 'live' ? 'auction_opened'
          : auction.effectiveState === 'cancelled' ? 'auction_cancelled'
          : 'auction_ended',
        message: auction.effectiveState === 'live'
          ? 'This auction just went live — pre-bids have entered the book. Place a bid instead.'
          : auction.effectiveState === 'cancelled'
            ? 'This auction has been cancelled.'
            : 'This auction has ended. Pre-bids are closed.',
        messageKey: auction.effectiveState === 'live' ? 'preBidWentLive' : auction.effectiveState === 'cancelled' ? 'auctionBeenCancelled' : 'preBidEnded',
        canRetry: false,
        transactionPossible: false,
        isAmbiguous: false });
      setStage('error');
    }
  }, [visible, auction.effectiveState]);

  // Track the served floor if the detail refreshes underneath the sheet.
  React.useEffect(() => {
    if (visible) {
      setCurrentMinimum(auction.minimumPreBidGbp);
    }
  }, [auction.minimumPreBidGbp, visible]);

  const handleInputChange = (v: string) => {
    setBidInput(sanitizeDecimalInput(v));
    setError(null);
  };

  const handleQuickIncrement = (pct: number) => {
    haptics.selection();
    setBidInput(applyQuickIncrement(bidInput, pct, currentMinimum, currencyCode, fxRates));
    setError(null);
  };

  // Optional ceiling — must cover the committed amount and the floor.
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
          message: 'Enter a maximum bid.', messageKey: 'enterMaxBid',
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
          message: 'Couldn\'t convert maximum bid to this currency.', messageKey: 'convertMaxBid',
          canRetry: true,
          transactionPossible: true,
          isAmbiguous: false } };
    }
    if (maxGbp < bidGbp) {
      return {
        gbp: null,
        error: {
          kind: 'invalid_amount',
          message: 'Maximum bid must be at least your pre-bid amount.', messageKey: 'maxBidBelowPreBid',
          canRetry: true,
          transactionPossible: true,
          isAmbiguous: false } };
    }
    if (maxGbp < minGbp) {
      return {
        gbp: null,
        error: {
          kind: 'below_minimum',
          message: 'Maximum bid is below the opening minimum.', messageKey: 'maxBidBelowOpening',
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
          message: 'Unable to verify current auction state. Check your connection and try again.', messageKey: 'verifyState',
          canRetry: true,
          transactionPossible: true,
          isAmbiguous: true });
        return;
      }

      const result = validatePreBidEntry(bidInput, currencyCode, fxRates, {
        minimumPreBidGbp: snapshot.minimumPreBidGbp,
        isSeller: auction.isSeller,
        effectiveState: snapshot.effectiveState,
        isSubmitting });

      if (!result.valid || !result.gbpAmount) {
        setError(result.error);
        return;
      }

      const validatedGbpAmount = result.gbpAmount;

      if (proxyEnabled) {
        const maxResult = validateMaxBid(maxBidInput, validatedGbpAmount, snapshot.minimumPreBidGbp);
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

  const handleConfirmPreBid = async () => {
    if (isSubmitting || gbpAmount === null) return;

    setIsPreflighting(true);
    let validatedGbpAmount = gbpAmount;
    let validatedMaxBidGbp: number | null = null;

    try {
      const snapshot = await getAuthoritativeSnapshot();
      if (!snapshot) {
        setError({
          kind: 'network_failure',
          message: 'Unable to verify current auction state. Check your connection and try again.', messageKey: 'verifyState',
          canRetry: true,
          transactionPossible: true,
          isAmbiguous: true });
        setStage('entry');
        return;
      }

      const result = validatePreBidEntry(bidInput, currencyCode, fxRates, {
        minimumPreBidGbp: snapshot.minimumPreBidGbp,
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

      if (proxyEnabled) {
        const maxResult = validateMaxBid(maxBidInput, validatedGbpAmount, snapshot.minimumPreBidGbp);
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

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = createStableId();
    }

    setPendingAction('place');
    setIsSubmitting(true);
    setStage('submitting');

    try {
      const placed = await onSubmitPreBid(
        validatedGbpAmount,
        idempotencyKeyRef.current,
        proxyEnabled && validatedMaxBidGbp != null ? validatedMaxBidGbp : undefined,
      );
      setReplaced(placed.replaced === true);
      setStage('success');
      // Bid-placed compound haptic — committed pre-bid only.
      HapticPatterns.bidPlaced();
    } catch (err) {
      const parsed = parseApiError(err, t('preBidSheet.errors.placeFallback'));
      const txError = mapApiErrorToTransactionError(
        err,
        t('preBidSheet.errors.placeFallback'),
        parsed.code,
        parsed.status,
        parsed.message,
        parsed.isNetworkError,
        parsed.structuredDetails,
        currencyCode,
        fxRates,
      );
      // A pre-bid at/above the Buy Now price is rejected on scheduled
      // lots too — the generic mapper copy points at Buy Now "now",
      // which isn't offered until the lot opens. Keep the wire's truth.
      if (txError.kind === 'buy_now_review_required') {
        txError.message = 'Your pre-bid meets or exceeds the Buy Now price — Buy Now becomes available when the auction opens.';
        txError.messageKey = 'preBidBuyNowReview';
        txError.transactionPossible = false;
        txError.canRetry = false;
      }
      setError(txError);
      haptics.error();

      if (txError.isAmbiguous) {
        // Lost response — the viewer's own pending row on the prebids
        // read is the proof of commitment (the wire upserts in place,
        // so a present row IS the committed row).
        //
        // A missing row here is NOT the payout-class defect: a pre-bid
        // commitment is keyed by (auction, bidder), not by the
        // idempotency key — the POST re-reads any live row under the
        // auction FOR UPDATE lock and raises it in place, so the
        // fresh-key retry in onSafeToRetry can only ever replace the
        // same commitment, never place a second one beside it.
        setStage('unknown_outcome');
        const result = await reconcile<{ committed: boolean }>({
          lookup: async () => {
            const state = await getAuctionPreBids(auction.id);
            return state.viewerPreBid != null
              ? { status: 'acknowledged', value: { committed: true } }
              : { status: 'safe_to_retry' };
          },
          onAcknowledged: () => {
            setStage('success');
            HapticPatterns.bidPlaced();
            void onRefreshDetail();
          },
          onSafeToRetry: () => {
            idempotencyKeyRef.current = null;
            setError(null);
            setStage('review');
          },
          onUnresolved: () => {
            setError(txError);
            setStage('error');
          },
          shouldContinue: () => isMountedRef.current && visible });
        if (result.outcome === 'acknowledged' || result.outcome === 'safe_to_retry') {
          return;
        }
        return;
      } else if (txError.transactionPossible) {
        // Definitive rejection with retry possible — refresh and reset
        // the key so the next attempt is a clean write.
        await onRefreshDetail();
        if (txError.updatedMinimumGbp) {
          setCurrentMinimum(txError.updatedMinimumGbp);
        }
        idempotencyKeyRef.current = null;
        setStage('entry');
      } else {
        setStage('error');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  // Withdraw — open until go-live (and for cleanup on lots that died
  // before opening). Once folded, the normal retraction route owns it
  // and the wire says so via PREBID_FOLDED / AUCTION_NOT_SCHEDULED.
  const handleWithdraw = async () => {
    if (isSubmitting) return;
    setPendingAction('withdraw');
    setIsSubmitting(true);
    setStage('submitting');
    try {
      await onWithdrawPreBid();
      setStage('success');
      haptics.success();
    } catch (err) {
      const parsed = parseApiError(err, t('preBidSheet.errors.withdrawFallback'));
      const txError = mapApiErrorToTransactionError(
        err,
        t('preBidSheet.errors.withdrawFallback'),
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
      setStage('error');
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
      setStage('review');
    } else {
      idempotencyKeyRef.current = null;
      setStage('entry');
    }
  };

  const displayAmount = Number(bidInput);
  const gbpEquivalentText = formatGbpEquivalent(displayAmount, gbpAmount ?? 0, currencyCode);
  const isNonGbp = currencyCode !== 'GBP';
  const ownPreBid = auction.viewerPreBid;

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

        {/* ── Entry stage ── */}
        {stage === 'entry' && (
          <View style={styles.stageContent}>
            <View style={styles.bidContextStack}>
              <View style={styles.bidContextRow}>
                <Text style={styles.bidContextLabel}>{t('preBidSheet.context.biddingOpens')}</Text>
                <Text style={styles.bidContextValueSecondary}>{auction.countdownText}</Text>
              </View>
              <View style={styles.bidContextRow}>
                <Text style={styles.bidContextLabel}>{t('preBidSheet.context.minimumPreBid')}</Text>
                <Text style={styles.bidContextValue} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{formatFromFiat(currentMinimum, 'GBP')}</Text>
              </View>
              {auction.preBidCount > 0 && (
                <View style={styles.bidContextRow}>
                  <Text style={styles.bidContextLabel}>{t('preBidSheet.context.preBidsPlaced')}</Text>
                  <Text style={styles.bidContextValueSecondary}>
                    {auction.preBidCount} {t('preBidSheet.context.preBidWord', { count: auction.preBidCount })}
                  </Text>
                </View>
              )}
            </View>

            {/* The viewer's own pending row — private by construction,
                so the committed figure is honest to show. */}
            {ownPreBid ? (
              <View style={styles.ownPreBidRow}>
                <View style={styles.ownPreBidTextWrap}>
                  <Text style={[styles.ownPreBidTitle, { color: themed.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
                    {t('preBidSheet.entry.ownPreBid', { amount: formatFromFiat(ownPreBid.amountGbp, 'GBP') })}
                    {ownPreBid.maxBidGbp != null
                      ? ` ${t('preBidSheet.entry.ownPreBidMax', { amount: formatFromFiat(ownPreBid.maxBidGbp, 'GBP') })}`
                      : ''}
                  </Text>
                  <Text style={[styles.ownPreBidMeta, { color: themed.textMuted }]}>
                    {t('preBidSheet.entry.ownPreBidMeta')}
                  </Text>
                </View>
                <Pressable
                  onPress={() => { haptics.tap(); void handleWithdraw(); }}
                  disabled={isPreflighting || isSubmitting}
                  hitSlop={HitSlop.around(IconSize.compact)}
                  accessibilityRole="button"
                  accessibilityLabel={t('preBidSheet.entry.withdrawA11y')}
                >
                  <Text style={[styles.withdrawText, { color: themed.danger }]}>{t('preBidSheet.entry.withdraw')}</Text>
                </Pressable>
              </View>
            ) : null}

            <Text style={styles.entryHeading} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
              {ownPreBid ? t('preBidSheet.entry.raiseHeading') : t('preBidSheet.entry.placeHeading')}
            </Text>

            <View style={styles.amountContainer}>
              <Text style={styles.amountCurrency}>{currencyCode}</Text>
              <AppInput
                value={bidInput}
                onChangeText={handleInputChange}
                keyboardType="decimal-pad"
                placeholder="0.00"
                accessibilityLabel={t('preBidSheet.entry.amountA11y')}
                accessibilityHint={t('preBidSheet.entry.amountHint', { currency: currencyCode })}
                containerStyle={styles.amountInput}
                autoFocus
              />
            </View>

            <Text style={styles.amountIzeEquivalent} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
              {formatIzeAmount(toIze(Number(bidInput) || 0, currencyCode, fxRates), 2)}
            </Text>

            <View style={styles.incrementRow}>
              {[0.01, 0.03, 0.05].map((pct) => (
                <Pressable
                  key={pct}
                  style={({ pressed }) => [
                    styles.incrementChip,
                    pressed && styles.incrementChipPressed,
                  ]}
                  onPress={() => handleQuickIncrement(pct)}
                  disabled={isPreflighting || isSubmitting}
                  accessibilityLabel={`Increase pre-bid by ${Math.round(pct * 100)} percent`}
                  accessibilityRole="button"
                >
                  <Text style={styles.incrementText}>+{Math.round(pct * 100)}%</Text>
                </Pressable>
              ))}
            </View>

            {/* Proxy ceiling — armed when the pre-bid folds at go-live */}
            <View style={styles.proxyToggleRow}>
              <Text style={styles.proxyToggleLabel}>{t('preBidSheet.entry.proxyLabel')}</Text>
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
                accessibilityLabel={t('preBidSheet.entry.proxyA11y')}
              />
            </View>

            {proxyEnabled && (
              <>
                <View style={styles.amountContainer}>
                  <Text style={styles.amountCurrency}>{currencyCode}</Text>
                  <AppInput
                    value={maxBidInput}
                    onChangeText={handleMaxBidChange}
                    keyboardType="decimal-pad"
                    placeholder="0.00"
                    accessibilityLabel={t('preBidSheet.entry.maxBidA11y')}
                    accessibilityHint={t('preBidSheet.entry.maxBidHint', { currency: currencyCode })}
                    containerStyle={styles.amountInput}
                  />
                </View>
                <Text style={styles.amountIzeEquivalent} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
                  {formatIzeAmount(toIze(Number(maxBidInput) || 0, currencyCode, fxRates), 2)}
                </Text>
              </>
            )}

            {(() => {
              const bidGbp = gbpAmount ?? convertDisplayToGbpAmount(displayAmount || 0, currencyCode, fxRates);
              const meetsFloor = bidGbp >= currentMinimum && bidGbp > 0;
              if (bidGbp <= 0) return null;
              return (
                <View style={[styles.confidenceRow, { backgroundColor: meetsFloor ? themed.successSubtle : themed.dangerSubtle }]}>
                  <AppIcon
                    decorative
                    name={meetsFloor ? 'checkmark-circle-outline' : 'alert-circle-outline'}
                    size={IconSize.xs}
                    color={meetsFloor ? themed.success : themed.danger}
                  />
                  <Text style={[styles.confidenceText, { color: meetsFloor ? themed.success : themed.danger }]}>
                    {meetsFloor ? t('preBidSheet.entry.clearsMinimum') : t('preBidSheet.entry.belowMinimum')}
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

            <AppButton
              style={styles.dominantAction}
              onPress={handleProceedToReview}
              variant="primary"
              size="md"
              align="center"
              title={isPreflighting ? t('preBidSheet.entry.checking') : t('preBidSheet.entry.reviewCta')}
              disabled={isPreflighting || isSubmitting}
              accessibilityLabel={t('preBidSheet.entry.reviewA11y')}
            />
            <Pressable
              style={styles.dismissLink}
              onPress={handleDismiss}
              hitSlop={HitSlop.around(IconSize.xs)}
              accessibilityRole="button"
              accessibilityLabel={t('preBidSheet.entry.cancelA11y')}
            >
              <Text style={styles.dismissLinkText}>{t('preBidSheet.entry.cancel')}</Text>
            </Pressable>
          </View>
        )}

        {/* ── Review stage ── */}
        {stage === 'review' && (
          <View style={styles.stageContent}>
            <Text style={styles.reviewHeading} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{t('preBidSheet.review.heading')}</Text>

            {/* The financial tier reflows instead of capping the user's
                text — this value wraps rather than truncating at large OS
                text; at default scale it still renders on one line. */}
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

            <View style={styles.reviewReceipt}>
              <View style={styles.reviewReceiptRow}>
                <Text style={styles.reviewReceiptLabel}>{t('preBidSheet.review.openingMinimum')}</Text>
                <Text style={styles.reviewReceiptValue} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{formatFromFiat(currentMinimum, 'GBP')}</Text>
              </View>
              {proxyEnabled && maxBidGbp != null && (
                <View style={styles.reviewReceiptRow}>
                  <Text style={styles.reviewReceiptLabel}>{t('preBidSheet.review.maximumBid')}</Text>
                  <Text style={styles.reviewReceiptValue} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{formatFromFiat(maxBidGbp, 'GBP')}</Text>
                </View>
              )}
              <View style={styles.reviewReceiptRow}>
                <Text style={styles.reviewReceiptLabel}>{t('preBidSheet.context.biddingOpens')}</Text>
                {/* One tier for the receipt's value column — the money rows
                    set the tier and the time/name rows ride it rather than
                    rendering a second scale grammar in one column. */}
                <Text style={styles.reviewReceiptValue} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{auction.countdownText}</Text>
              </View>
              <View style={styles.reviewReceiptRow}>
                <Text style={styles.reviewReceiptLabel}>{t('preBidSheet.review.seller')}</Text>
                <Text style={styles.reviewReceiptValue} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{auction.sellerName}</Text>
              </View>
            </View>

            {/* Commitment disclosure — the pre-bid contract stated
                plainly above the confirm, matching the bid sheet's
                own terms block. */}
            <View style={styles.commitmentBlock}>
              <View style={styles.commitmentRow}>
                <AppIcon concept="info" size={IconSize.xs} color={themed.textSecondary} decorative />
                <Text style={styles.commitmentText}>
                  {t('preBidSheet.review.commitmentOrder')}
                </Text>
              </View>
              <View style={styles.commitmentRow}>
                <AppIcon concept="clock" size={IconSize.xs} color={themed.textSecondary} decorative />
                <Text style={styles.commitmentText}>
                  {t('preBidSheet.review.commitmentWithdraw')}
                </Text>
              </View>
              <View style={styles.commitmentRow}>
                <AppIcon concept="lock" size={IconSize.xs} color={themed.textSecondary} decorative />
                <Text style={styles.commitmentText}>
                  {t('preBidSheet.review.commitmentRules')}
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

            <AppButton
              style={styles.dominantAction}
              onPress={handleConfirmPreBid}
              variant="primary"
              size="md"
              align="center"
              title={isPreflighting ? t('preBidSheet.review.checking') : t('preBidSheet.review.confirmCta')}
              disabled={isPreflighting || isSubmitting}
              accessibilityLabel={t('preBidSheet.review.confirmA11y')}
            />
            <Pressable
              style={styles.dismissLink}
              onPress={handleEditFromReview}
              hitSlop={HitSlop.around(IconSize.xs)}
              accessibilityRole="button"
              accessibilityLabel={t('preBidSheet.review.editA11y')}
            >
              <Text style={styles.dismissLinkText}>{t('preBidSheet.review.editLabel')}</Text>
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
              title={pendingAction === 'withdraw' ? t('preBidSheet.states.withdrawing') : t('preBidSheet.states.submitting')}
              subtitle={t('preBidSheet.states.moment')}
            />
          </View>
        )}

        {/* ── Unknown outcome stage ── */}
        {/* Reconciling the pre-bid is an area load, not a control-local
            spinner — the shared loading surface owns the grammar
            (shimmer + live region). */}
        {stage === 'unknown_outcome' && (
          <View style={styles.centerStage}>
            <FlagshipState
              variant="loading"
              title={t('preBidSheet.states.checkingTitle')}
              subtitle={t('preBidSheet.states.checkingSubtitle')}
            />
          </View>
        )}

        {/* ── Success stage ── */}
        {stage === 'success' && (
          <View style={styles.centerStage}>
            <View style={styles.successIcon}>
              <AppIcon name="checkmark-circle" size={IconSize.display} color={themed.success} decorative />
            </View>
            <Text style={styles.successTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
              {pendingAction === 'withdraw'
                ? t('preBidSheet.success.withdrawn')
                : replaced ? t('preBidSheet.success.raised') : t('preBidSheet.success.placed')}
            </Text>
            <Text style={styles.successDetail}>
              {pendingAction === 'withdraw'
                ? t('preBidSheet.success.withdrawDetail')
                : t('preBidSheet.success.placedDetail', { amount: formatFromFiat(gbpAmount ?? 0, 'GBP') })}
            </Text>
            <AppButton
              style={styles.doneBtn}
              onPress={handleDismiss}
              variant="primary"
              size="md"
              align="center"
              title={t('preBidSheet.success.done')}
              accessibilityLabel={t('preBidSheet.success.doneA11y')}
            />
          </View>
        )}

        {/* ── Error (terminal) stage ── */}
        {stage === 'error' && error && (
          <View style={styles.stageContent}>
            <View style={styles.errorIconSmall}>
              <AppIcon name="alert-circle-outline" size={IconSize.lg} color={themed.danger} decorative />
            </View>
            <Text style={styles.errorTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{transactionErrorText(t, error)}</Text>
            <View style={styles.actions}>
              {error.canRetry && (
                <AppButton
                  style={[styles.actionBtn, styles.primaryBtn]}
                  onPress={handleRetry}
                  variant="primary"
                  size="md"
                  align="center"
                  title={t('preBidSheet.error.tryAgain')}
                  accessibilityLabel={t('preBidSheet.error.retryA11y')}
                />
              )}
              <AppButton
                style={styles.actionBtn}
                onPress={handleDismiss}
                variant="secondary"
                size="md"
                align="center"
                title={t('preBidSheet.error.close')}
                accessibilityLabel={t('preBidSheet.error.closeA11y')}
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
  ownPreBidRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
    paddingVertical: Space.sm },
  ownPreBidTextWrap: {
    flex: 1 },
  ownPreBidTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontVariant: ['tabular-nums'] },
  ownPreBidMeta: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    marginTop: Space.xxs },
  withdrawText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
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
    fontFamily: TypographyV2.body.fontFamily,
    textAlign: 'center' },
  doneBtn: {
    minWidth: 160,
    marginTop: Space.sm },
  errorIconSmall: {
    marginBottom: Space.xs },
  errorTitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: themed.textPrimary,
    textAlign: 'center',
    paddingHorizontal: Space.md } });
