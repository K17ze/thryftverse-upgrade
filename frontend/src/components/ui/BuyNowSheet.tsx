import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable } from 'react-native';
import { BottomSheet } from '../BottomSheet';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { AppButton } from './AppButton';
import { CachedImage } from '../CachedImage';
import { Meta, Body, Headline } from './Text';
import { HitSlop, LetterSpacing, Radius, Space, ThumbSize } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import {
  isBuyNowValid,
  mapApiErrorToTransactionError,
  shouldCloseSheetDueToLifecycle,
  isSheetStateStale,
  transactionErrorText,
  type TransactionError } from '../../utils/transactionSheetLogic';
import { parseApiError } from '../../lib/apiClient';
import { useUnknownOutcomeReconciliation } from '../../hooks/useUnknownOutcomeReconciliation';
import { lookupAuctionBuyNowByIdempotencyKey } from '../../services/marketApi';
import { FlagshipState } from '../flagship/FlagshipState';
import { createStableId } from '../../utils/createStableId';
import { toIze, formatAuctionIze, type FxRates } from '../../utils/currency';
import { haptics } from '../../utils/haptics';
import { HapticPatterns } from '../../utils/hapticPatterns';
import type { SupportedCurrencyCode } from '../../constants/currencies';
import type { AuctionDetailResponse, BuyNowResult } from '../../services/marketApi';
import type { AuctionEffectiveState } from '../../hooks/useServerClock';

export interface BuyNowSheetAuctionContext {
  id: string;
  title: string;
  imageUrl: string | null;
  buyNowPriceGbp: number | null;
  sellerName: string;
  effectiveState: AuctionEffectiveState;
  isSeller: boolean;
}

interface BuyNowSheetProps {
  visible: boolean;
  onDismiss: () => void;
  auction: BuyNowSheetAuctionContext;
  currencyCode: SupportedCurrencyCode;
  fxRates: Partial<FxRates>;
  formatFromFiat: ReturnType<typeof import('../../hooks/useFormattedPrice').useFormattedPrice>['formatFromFiat'];
  onSubmitBuyNow: (gbpAmount: number, idempotencyKey: string) => Promise<BuyNowResult>;
  onRefreshDetail: () => Promise<AuctionDetailResponse | null>;
  /**
   * Routes the winner to the order the buy-now provisioned. The response
   * contract carries `orderId`; without this the success stage dead-ends
   * at "Done" and the buyer never reaches the awaiting-payment step —
   * the highest-stakes conversion moment in the auction flow. Optional:
   * callers without a navigation route keep the previous Done-only stage.
   */
  onViewOrder?: (orderId: string) => void;
}

type BuyNowStage = 'review' | 'submitting' | 'unknown_outcome' | 'success' | 'error';

export function BuyNowSheet({
  visible,
  onDismiss,
  auction,
  currencyCode,
  fxRates,
  formatFromFiat,
  onSubmitBuyNow,
  onRefreshDetail,
  onViewOrder }: BuyNowSheetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const [stage, setStage] = React.useState<BuyNowStage>('review');
  const [error, setError] = React.useState<TransactionError | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [isPreflighting, setIsPreflighting] = React.useState(false);
  const [sheetOpenedAtMs, setSheetOpenedAtMs] = React.useState(0);
  const [authoritativePrice, setAuthoritativePrice] = React.useState<number | null>(null);
  const idempotencyKeyRef = React.useRef<string | null>(null);
  /** The order the winning buy-now provisioned — set from the response
   *  (or the reconciliation lookup) so the success stage can route the
   *  winner to it. Null when the contract omitted it; the stage then
   *  falls back to the Done-only close. */
  const [successOrderId, setSuccessOrderId] = React.useState<string | null>(null);
  const isMountedRef = React.useRef(true);
  const { reconcile } = useUnknownOutcomeReconciliation();

  React.useEffect(() => {
    isMountedRef.current = true;
    return () => { isMountedRef.current = false; };
  }, []);

  React.useEffect(() => {
    if (visible) {
      setStage('review');
      setError(null);
      setIsSubmitting(false);
      setIsPreflighting(false);
      setSheetOpenedAtMs(Date.now());
      setAuthoritativePrice(auction.buyNowPriceGbp);
      idempotencyKeyRef.current = null;
      setSuccessOrderId(null);
    }
  }, [visible, auction.buyNowPriceGbp]);

  React.useEffect(() => {
    if (visible && shouldCloseSheetDueToLifecycle(auction.effectiveState)) {
      setError({
        kind: auction.effectiveState === 'cancelled' ? 'auction_cancelled' : 'auction_ended',
        message: auction.effectiveState === 'cancelled'
          ? 'This auction has been cancelled.'
          : auction.effectiveState === 'settled'
            ? 'This auction has been settled.'
            : 'This auction has ended. Buy Now is no longer available.',
        messageKey: auction.effectiveState === 'cancelled' ? 'auctionBeenCancelled' : auction.effectiveState === 'settled' ? 'beenSettled' : 'buyNowEnded',
        canRetry: false,
        transactionPossible: false,
        isAmbiguous: false });
      setStage('error');
    }
  }, [visible, auction.effectiveState]);

  const canBuyNow = isBuyNowValid({
    buyNowPriceGbp: auction.buyNowPriceGbp,
    isSeller: auction.isSeller,
    effectiveState: auction.effectiveState,
    isSubmitting });

  const handleConfirm = async () => {
    if (!canBuyNow || !auction.buyNowPriceGbp) return;

    // PASS 4: Authoritative preflight when stale
    let effectivePrice = authoritativePrice ?? auction.buyNowPriceGbp;
    let authoritativeState: AuctionEffectiveState = auction.effectiveState;

    setIsPreflighting(true);
    try {
      if (isSheetStateStale(sheetOpenedAtMs, Date.now())) {
        const snapshot = await onRefreshDetail();
        if (!snapshot) {
          setError({
            kind: 'network_failure',
            message: 'Unable to verify current auction state. Check your connection and try again.', messageKey: 'verifyState',
            canRetry: true,
            transactionPossible: true,
            isAmbiguous: true });
          setStage('error');
          return;
        }
        effectivePrice = snapshot.auction.buyNowPriceGbp ?? auction.buyNowPriceGbp;
        setAuthoritativePrice(effectivePrice);
        authoritativeState = (snapshot.auction.lifecycle as 'upcoming' | 'live' | 'ended' | 'cancelled' | 'settled') ?? auction.effectiveState;
        if (snapshot.auction.cancelledAt) authoritativeState = 'cancelled';
        if (snapshot.auction.settledAt) authoritativeState = 'settled';
        setSheetOpenedAtMs(Date.now());

        if (authoritativeState !== 'live') {
          setError({
            kind: authoritativeState === 'cancelled' ? 'auction_cancelled'
              : authoritativeState === 'settled' ? 'auction_settled'
              : 'auction_ended',
            message: 'This auction is no longer live. Buy Now is unavailable.', messageKey: 'noLongerLiveBuyNow',
            canRetry: false,
            transactionPossible: false,
            isAmbiguous: false });
          setStage('error');
          return;
        }

        const expectedPrice = Number((authoritativePrice ?? auction.buyNowPriceGbp).toFixed(2));
        const serverPrice = Number(effectivePrice.toFixed(2));
        if (expectedPrice !== serverPrice) {
          setError({
            kind: 'buy_now_price_changed',
            message: 'The Buy Now price has changed. Review the updated price.', messageKey: 'buyNowPriceChanged',
            currentBuyNowPriceGbp: serverPrice,
            canRetry: true,
            transactionPossible: true,
            isAmbiguous: false });
          setStage('review');
          return;
        }
      }
    } finally {
      setIsPreflighting(false);
    }

    // PASS 5: Create idempotency key using createStableId
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = createStableId();
    }

    // Use the authoritative server price as the transaction amount
    const transactionAmount = Number(effectivePrice.toFixed(2));

    setIsSubmitting(true);
    setStage('submitting');

    try {
      const result = await onSubmitBuyNow(transactionAmount, idempotencyKeyRef.current);
      // PASS 4: Verify the response explicitly confirms Buy Now
      if (!result.isBuyNow) {
        throw new Error(t('buyNowSheet.errors.confirmUnconfirmed'));
      }
      setStage('success');
      if (result.orderId) setSuccessOrderId(result.orderId);
      // Purchase-complete compound haptic — confirmed Buy Now win.
      HapticPatterns.purchaseComplete();
    } catch (err) {
      const parsed = parseApiError(err, t('buyNowSheet.errors.confirmFallback'));
      const txError = mapApiErrorToTransactionError(
        err,
        t('buyNowSheet.errors.confirmFallback'),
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
        // The server may have bought the lot for this buyer. Ask it, with the
        // same key, instead of telling the buyer to check a result the sheet had
        // no way to check. The key is not spent by a reconciliation — a lookup is
        // a read, and a manual retry after an unresolved one must still replay
        // rather than create a second purchase.
        setStage('unknown_outcome');
        const key = idempotencyKeyRef.current;
        if (!key) {
          setStage('error');
          return;
        }
        await reconcile({
          lookup: () => lookupAuctionBuyNowByIdempotencyKey(key),
          onAcknowledged: (value) => {
            // The purchase committed. Show exactly what a delivered 201 would
            // have shown — same stage, same haptic, same detail refresh.
            setStage('success');
            if (value && typeof value.orderId === 'string' && value.orderId) {
              setSuccessOrderId(value.orderId);
            }
            HapticPatterns.purchaseComplete();
            void onRefreshDetail();
          },
          onSafeToRetry: () => {
            // The corrected buy-now lookup never reports this outcome — the
            // purchase claim commits behind the auction FOR UPDATE lock a
            // concurrent writer can hold past the client's timeout, so
            // absence is never proof (see lookupAuctionBuyNowByIdempotencyKey).
            // If a lookup ever reports it anyway, refuse to treat it as proof
            // nothing was bought: clearing the key here would let a retry
            // mint a second purchase while the first POST's transaction can
            // still commit. Keep the key and give the same honest ambiguous
            // state as an unresolved poll — its retry replays the same key.
            setError(txError);
            setStage('error');
          },
          onUnresolved: () => {
            setError(txError);
            setStage('error');
          },
          shouldContinue: () => isMountedRef.current && visible,
        });
      } else if (txError.kind === 'buy_now_price_changed') {
        // Price changed — use structured price from error, refresh once, retain sheet, clear old key
        if (txError.currentBuyNowPriceGbp) {
          setAuthoritativePrice(txError.currentBuyNowPriceGbp);
        }
        // Attempt one reconciliation refresh; if it fails, the structured price above is authoritative
        const snapshot = await onRefreshDetail();
        if (snapshot) {
          const refreshedPrice = snapshot.auction.buyNowPriceGbp;
          if (refreshedPrice && refreshedPrice > 0) {
            setAuthoritativePrice(refreshedPrice);
          }
        }
        // Clear old idempotency attempt — require fresh explicit confirmation
        idempotencyKeyRef.current = null;
        setStage('review');
      } else if (txError.transactionPossible) {
        // Definitive rejection with retry possible — refresh and reset key
        await onRefreshDetail();
        idempotencyKeyRef.current = null;
        setStage('review');
      } else {
        // Definitive terminal rejection
        setStage('error');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDismiss = () => {
    if (isSubmitting) return;
    onDismiss();
  };

  const handleRetry = () => {
    setError(null);
    if (error?.isAmbiguous) {
      // Ambiguous failure — retry with the same idempotency key
      setStage('review');
    } else {
      // Definitive rejection — new key will be generated on next confirm
      idempotencyKeyRef.current = null;
      setStage('review');
    }
  };

  const displayPriceGbp = authoritativePrice ?? auction.buyNowPriceGbp;

  const priceText = displayPriceGbp
    ? formatFromFiat(displayPriceGbp, 'GBP')
    : '—';

  const displayPriceText = displayPriceGbp && currencyCode !== 'GBP'
    ? formatFromFiat(displayPriceGbp, 'GBP')
    : null;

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
              <AppIcon concept="image" size={IconSize.md} color="textMuted" decorative />
            </View>
          )}
          <View style={styles.itemHeaderText}>
            <Headline style={styles.itemTitle} numberOfLines={1}>{auction.title}</Headline>
            <Meta style={styles.itemSeller}>by {auction.sellerName}</Meta>
          </View>
        </View>

        <View style={styles.divider} />

        {/* ── Review stage — distinct fixed-price experience ── */}
        {stage === 'review' && (
          <View style={styles.stageContent}>
            <Text style={styles.fixedPriceLabel} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{t('buyNowSheet.review.fixedPriceLabel')}</Text>

            {/* Large centered 1ZE value — dominates. The financial tier
                reflows instead of capping the user's text, so the price
                wraps rather than truncating at large OS text; at default
                scale it still renders on one line. */}
            <View style={styles.fixedPriceBlock}>
              <Text style={styles.fixedPriceValue} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{priceText}</Text>
              {displayPriceGbp && (
                <Text style={styles.fixedPriceIze} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
                  {formatAuctionIze(toIze(displayPriceGbp, 'GBP'))}
                </Text>
              )}
              {displayPriceText && (
                <Text style={styles.fixedPriceEquivalent} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
                  {displayPriceText} {currencyCode}
                </Text>
              )}
            </View>

            {/* Calm fixed-price context — not form rows */}
            <Text style={styles.fixedPriceContext} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {t('buyNowSheet.review.context')}
            </Text>

            {error && (
              <View
                style={styles.errorRow}
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
              >
                <AppIcon name="alert-circle-outline" size={IconSize.xs} color="dangerText" accessible={false} />
                <Text style={styles.errorText}>{transactionErrorText(t, error)}</Text>
              </View>
            )}

            {/* P0: Risk disclosure — binding purchase, payment due, no
                cancellation. Presented above the confirm button so the
                user acknowledges the irreversible nature before acting. */}
            <View style={styles.commitmentBlock}>
              <View style={styles.commitmentRow}>
                <AppIcon concept="info" size={IconSize.xs} color="textSecondary" decorative />
                <Text style={styles.commitmentText}>
                  {t('buyNowSheet.review.commitmentBinding')}
                </Text>
              </View>
              <View style={styles.commitmentRow}>
                <AppIcon concept="clock" size={IconSize.xs} color="textSecondary" decorative />
                <Text style={styles.commitmentText}>
                  {t('buyNowSheet.review.commitmentPayment')}
                </Text>
              </View>
              <View style={styles.commitmentRow}>
                <AppIcon concept="lock" size={IconSize.xs} color="textSecondary" decorative />
                <Text style={styles.commitmentText}>
                  {t('buyNowSheet.review.commitmentNoCancel')}
                </Text>
              </View>
            </View>

            {/* Single decisive action */}
            <AppButton
              style={styles.dominantAction}
              onPress={handleConfirm}
              disabled={!canBuyNow || isPreflighting || isSubmitting}
              variant="primary"
              size="md"
              align="center"
              title={isPreflighting ? t('buyNowSheet.review.checking') : t('buyNowSheet.review.confirmCta')}
              accessibilityLabel={t('buyNowSheet.review.confirmA11y')}
            />
            <Pressable
              style={styles.dismissLink}
              onPress={handleDismiss}
              hitSlop={HitSlop.around(IconSize.xs)}
              accessibilityRole="button"
              accessibilityLabel={t('buyNowSheet.review.cancelA11y')}
            >
              <Text style={styles.dismissLinkText}>{t('buyNowSheet.review.cancel')}</Text>
            </Pressable>
          </View>
        )}

        {/* ── Submitting stage ── */}
        {/* Submitting fills the sheet stage — an area load, not a
            control-local spinner. Same grammar as BidSheet/PreBidSheet:
            the shared loading surface owns the shimmer and the live
            region. */}
        {stage === 'submitting' && (
          <View style={styles.centerStage}>
            <FlagshipState
              variant="loading"
              title={t('buyNowSheet.states.confirming')}
              subtitle={t('buyNowSheet.states.moment')}
            />
          </View>
        )}

        {/* ── Reconciling stage ── */}
        {/* The purchase may have committed while the connection was lost. The
            sheet is reading the ledger by the same idempotency key, so this is
            not a retry and not a failure — it is the app finding out. Same
            grammar as the bid and pre-bid sheets: an area load owned by the
            shared loading surface. */}
        {stage === 'unknown_outcome' && (
          <View style={styles.centerStage}>
            <FlagshipState
              variant="loading"
              title={t('buyNowSheet.states.checkingTitle')}
              subtitle={t('buyNowSheet.states.checkingSubtitle')}
            />
          </View>
        )}

        {/* ── Success stage ── */}
        {stage === 'success' && (
          <View style={styles.centerStage}>
            <View style={styles.successIcon}>
              <AppIcon name="checkmark-circle" size={IconSize.display} color="successText" decorative />
            </View>
            <Text style={styles.successTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{t('buyNowSheet.success.title')}</Text>
            <Text style={styles.successDetail}>
              {t('buyNowSheet.success.detail', { price: priceText })}
            </Text>
            {onViewOrder && successOrderId ? (
              <>
                {/* The win provisions an order that still needs payment —
                    the primary action is the route to it, never a bare
                    "Done" that strands the winner. */}
                <AppButton
                  style={styles.doneBtn}
                  onPress={() => {
                    haptics.press();
                    onViewOrder(successOrderId);
                  }}
                  variant="primary"
                  size="md"
                  align="center"
                  title={t('buyNowSheet.success.viewOrder')}
                  accessibilityLabel={t('buyNowSheet.success.viewOrderA11y')}
                />
                <AppButton
                  style={styles.doneBtnSecondary}
                  onPress={handleDismiss}
                  variant="secondary"
                  size="md"
                  align="center"
                  title={t('buyNowSheet.success.done')}
                  accessibilityLabel={t('buyNowSheet.success.doneA11y')}
                />
              </>
            ) : (
              <AppButton
                style={styles.doneBtn}
                onPress={handleDismiss}
                variant="primary"
                size="md"
                align="center"
                title={t('buyNowSheet.success.done')}
                accessibilityLabel={t('buyNowSheet.success.doneA11y')}
              />
            )}
          </View>
        )}

        {/* ── Error stage ── */}
        {stage === 'error' && error && (
          <View
            style={styles.stageContent}
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
          >
            <View style={styles.errorIconSmall}>
              <AppIcon
                decorative
                name={error.isAmbiguous ? 'cloud-offline-outline' : 'alert-circle-outline'}
                size={IconSize.lg}
                color={error.isAmbiguous ? 'warningText' : 'dangerText'}
              />
            </View>
            <Text style={styles.errorTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{transactionErrorText(t, error)}</Text>
            {/* R09: Unknown-outcome recovery — when isAmbiguous is true,
             * the client cannot determine whether the transaction
             * committed. Show a clear explanation that retrying uses
             * the same idempotency key so the server can safely
             * replay without double-charging. */}
            {error.isAmbiguous && (
              <Text style={styles.ambiguousHint}>
                {t('buyNowSheet.error.ambiguousHint')}
              </Text>
            )}
            <View style={styles.actions}>
              {error.canRetry && (
                <AppButton
                  style={[styles.actionBtn, styles.primaryBtn]}
                  onPress={handleRetry}
                  variant="primary"
                  size="md"
                  align="center"
                  title={error.isAmbiguous ? t('buyNowSheet.error.checkResult') : t('buyNowSheet.error.tryAgain')}
                  accessibilityLabel={error.isAmbiguous ? t('buyNowSheet.error.checkResultA11y') : t('buyNowSheet.error.retryA11y')}
                />
              )}
              <AppButton
                style={styles.actionBtn}
                onPress={handleDismiss}
                variant="secondary"
                size="md"
                align="center"
                title={t('buyNowSheet.error.close')}
                accessibilityLabel={t('buyNowSheet.error.closeA11y')}
              />
            </View>
          </View>
        )}
      </View>
    </BottomSheet>
  );
}

function createStyles(colors: ReturnType<typeof useAppTheme>['colors']) {
  return StyleSheet.create({
  container: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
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
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center' },
  itemHeaderText: {
    flex: 1 },
  itemTitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary },
  itemSeller: {
    fontSize: TypographyV2.meta.size,
    color: colors.textSecondary,
    marginTop: Space.xxs },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginBottom: Space.sm },
  stageContent: {
    gap: Space.sm },
  // ── Fixed-price experience ──
  fixedPriceLabel: {
    fontSize: TypographyV2.meta.size,
    color: colors.textMuted,
    fontFamily: TypographyV2.meta.fontFamily,
    textAlign: 'center',
    marginTop: Space.xs,
    textTransform: 'uppercase',
    letterSpacing: LetterSpacing.caps },
  fixedPriceBlock: {
    alignItems: 'center',
    paddingVertical: Space.md,
    gap: Space.xs },
  fixedPriceValue: {
    fontSize: TypographyV2.display.size + 4,
    lineHeight: TypographyV2.display.lineHeight + 4,
    fontWeight: '700',
    letterSpacing: TypographyV2.display.letterSpacing,
    color: colors.textPrimary,
    fontFamily: TypographyV2.display.fontFamily,
    fontVariant: ['tabular-nums'] },
  fixedPriceIze: {
    fontSize: TypographyV2.body.size,
    color: colors.brand,
    fontFamily: TypographyV2.body.fontFamily,
    fontVariant: ['tabular-nums'] },
  fixedPriceEquivalent: {
    fontSize: TypographyV2.meta.size,
    color: colors.textMuted,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'] },
  fixedPriceContext: {
    fontSize: TypographyV2.body.size,
    color: colors.textSecondary,
    fontFamily: TypographyV2.body.fontFamily,
    textAlign: 'center',
    lineHeight: TypographyV2.body.lineHeight,
    paddingVertical: Space.xs },
  dominantAction: {
    width: '100%',
    marginTop: Space.xs },
  dismissLink: {
    alignItems: 'center',
    paddingVertical: Space.sm,
    marginTop: Space.xs },
  dismissLinkText: {
    fontSize: TypographyV2.body.size,
    color: colors.textMuted,
    fontFamily: TypographyV2.body.fontFamily },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.xsSm,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.sm,
    borderRadius: Radius.md,
    backgroundColor: colors.dangerSubtle,
    marginBottom: Space.sm },
  errorText: {
    flex: 1,
    fontSize: TypographyV2.metaCopy.size,
    color: colors.dangerText,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    lineHeight: TypographyV2.metaCopy.lineHeight },
  actions: {
    flexDirection: 'row',
    gap: Space.sm,
    marginTop: Space.xs },
  actionBtn: {
    flex: 1 },
  primaryBtn: {},
  centerStage: {
    alignItems: 'center',
    paddingVertical: Space.xl,
    gap: Space.md },
  successIcon: {
    marginBottom: Space.xs },
  successTitle: {
    fontSize: TypographyV2.priceList.size,
    fontFamily: TypographyV2.priceList.fontFamily,
    color: colors.textPrimary },
  successDetail: {
    fontSize: TypographyV2.bodyStrong.size,
    color: colors.textSecondary,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    textAlign: 'center',
    paddingHorizontal: Space.md },
  doneBtn: {
    minWidth: 160,
    marginTop: Space.sm },
  doneBtnSecondary: {
    minWidth: 160,
    marginTop: Space.xs },
  errorIcon: {
    marginBottom: Space.xs },
  errorIconSmall: {
    marginBottom: Space.xs },
  errorTitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    textAlign: 'center',
    paddingHorizontal: Space.md },
  // R09: Unknown-outcome recovery hint
  ambiguousHint: {
    fontSize: TypographyV2.metaCopy.size,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    color: colors.textSecondary,
    textAlign: 'center',
    paddingHorizontal: Space.md,
    lineHeight: TypographyV2.metaCopy.lineHeight },
  // ── Risk disclosure ──
  commitmentBlock: {
    gap: Space.xxs,
    paddingVertical: Space.xs },
  commitmentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    paddingVertical: Space.xxs },
  commitmentText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    color: colors.textSecondary,
    fontFamily: TypographyV2.meta.fontFamily } });
}
