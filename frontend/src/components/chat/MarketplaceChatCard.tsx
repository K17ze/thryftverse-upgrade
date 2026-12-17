import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Control, FontFamily, LetterSpacing, Radius, Space, Stroke, Typography, ThumbSize } from '../../theme/designTokens';
import { IconSize, type IoniconsGlyphName } from '../../theme/iconTokens';
import { AppIcon } from '../common/AppIcon';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { getServerClockOffsetMs } from '../../lib/serverClockOffset';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { CommerceStateCard, CommerceStateType } from './CommerceStateCard';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { describeSellerStanding } from '../../utils/sellerStanding';
import { DEFAULT_CURRENCY_CODE } from '../../constants/currencies';

// ── Types ────────────────────────────────────────────────────────────────────

export interface OfferData {
  offerId?: string;
  price: number;
  originalPrice: number;
  status?: 'pending' | 'declined' | 'countered' | 'accepted' | 'expired' | 'cancelled';
  /** ISO date string when the offer expires */
  expiresAt?: string;
  /** Counter-offer chain depth (0 = initial offer, 1 = first counter, etc.) */
  counterRound?: number;
  /** The optional note the round's author wrote alongside the offer —
   *  rendered as a quiet quote under the price. Absent when no note was
   *  attached; a blank string states no note. */
  message?: string;
  /** Product anchor context */
  itemId?: string;
  itemTitle?: string;
  itemImage?: string | null;
  itemBrand?: string | null;
  itemSize?: string | null;
  itemCondition?: string | null;
}

export interface ListingShareData {
  id: string;
  title: string;
  price: number;
  originalPrice?: number;
  image: string;
  brand?: string;
  size?: string;
  condition?: string;
  sellerUsername?: string;
  sellerRating?: number;
  /** The seller's published review count, when the shared listing carries one. */
  sellerReviewCount?: number;
  isSold?: boolean;
}

export interface PurchaseStatusData {
  orderId?: string;
  orderShortId?: string;
  itemTitle?: string;
  itemImage?: string | null;
  amount?: number;
  deliveryEstimate?: string;
}

export interface MarketplaceChatCardProps {
  type: 'offer' | 'purchase_status' | 'listing_share' | 'safety_notice' | 'system' | 'commerce_state';
  isMe?: boolean;
  senderLabel?: string;
  offer?: OfferData;
  listing?: ListingShareData;
  purchaseStatus?: PurchaseStatusData;
  text?: string;
  systemTitle?: string;
  systemVerified?: boolean;
  formattedPrice?: string;
  formattedOriginalPrice?: string;
  commerceState?: {
    type: CommerceStateType;
    orderId: string;
    orderShortId?: string;
    itemTitle?: string;
    itemImage?: string | null;
    trackingNumber?: string | null;
    carrier?: string | null;
    extensionDays?: number;
    proposedShipBy?: string;
    refundedAmountGbp?: number;
  };
  onAccept?: () => void;
  onDecline?: () => void;
  /** Label for the decline/exit button — "Pass" for a seller declining,
   *  "Cancel" for a buyer withdrawing (cancel is the buyer's only exit;
   *  decline is seller-only server-side). */
  declineLabel?: string;
  /** Author-side retract on a pending offer — buyers cancel their offer,
   *  sellers withdraw their counter (decline route is seller-only). */
  onWithdraw?: () => void;
  withdrawLabel?: string;
  /** Override for the "Offer sent · Waiting…" copy (e.g. counter sent). */
  waitingLabel?: string;
  /**
   * The offer's lifecycle mutation (accept/decline/cancel) hit an unknown
   * outcome (§37.7): the request may have committed, so the card renders one
   * quiet warning-toned checking line while the row is still pending —
   * never a fabricated accepted state, never silence that reads as "nothing
   * happened". Cleared when the offer converges (status sync / thread sync /
   * replay resolution); the action buttons stay retap-safe throughout.
   */
  isReconciling?: boolean;
  /** The viewer authored the pending offer/counter even when the card
   *  message sender didn't flip (counter on a buyer-authored card) —
   *  renders the waiting/retract state instead of response actions. */
  viewerAuthoredPending?: boolean;
  onCounter?: () => void;
  onViewListing?: () => void;
  onMakeOffer?: () => void;
  onViewOrder?: () => void;
  /** Called when the offer countdown reaches zero */
  onExpire?: () => void;
}

// ── Helper Functions ─────────────────────────────────────────────────────────

function formatCountdown(msRemaining: number, expiredLabel: string): string {
  if (msRemaining <= 0) return expiredLabel;
  const totalSeconds = Math.floor(msRemaining / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

function getExpiryTone(msRemaining: number, colors: ThemeColors): { color: string; subtle: string; icon: IoniconsGlyphName } {
  // `subtle` is the chip's tinted fill — the *Subtle status family, never an
  // alpha concat on the foreground token.
  if (msRemaining <= 0) return { color: colors.textMuted, subtle: colors.surfaceAlt, icon: 'time-outline' };
  if (msRemaining <= 60 * 60 * 1000) return { color: colors.dangerText, subtle: colors.dangerSubtle, icon: 'timer-outline' };
  if (msRemaining <= 12 * 60 * 60 * 1000) return { color: colors.warningText, subtle: colors.warningSubtle, icon: 'timer-outline' };
  return { color: colors.textSecondary, subtle: colors.surfaceAlt, icon: 'time-outline' };
}

/** Server-anchored now: the handset clock plus the latest device↔server
 *  skew any surface has measured (lib/serverClockOffset, published by
 *  `useServerClock`). A handset clock is not allowed to decide what a card
 *  means — a phone running fast would retire a live offer's actions, one
 *  running slow would offer a move the server answers 410 — the same rule
 *  the Offers screen anchors by. The chat pipeline carries no `serverNow`
 *  of its own, so the countdown counts against the last measured skew;
 *  zero until one is measured, which is the handset-alone count this card
 *  has always done — honest degradation, never a fabricated time. */
function serverAnchoredNowMs(): number {
  return Date.now() + getServerClockOffsetMs();
}

function useOfferCountdown(expiresAt: string | undefined, onExpire?: () => void): number {
  const [msRemaining, setMsRemaining] = useState(() => {
    if (!expiresAt) return Infinity;
    return Math.max(0, new Date(expiresAt).getTime() - serverAnchoredNowMs());
  });

  useEffect(() => {
    if (!expiresAt) return;
    const target = new Date(expiresAt).getTime();
    const tick = () => {
      const remaining = Math.max(0, target - serverAnchoredNowMs());
      setMsRemaining(remaining);
      if (remaining <= 0) {
        onExpire?.();
      }
    };
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [expiresAt, onExpire]);

  return msRemaining;
}

// ── Component ────────────────────────────────────────────────────────────────

export function MarketplaceChatCard({
  type,
  isMe = false,
  senderLabel,
  offer,
  listing,
  purchaseStatus,
  text,
  systemTitle,
  systemVerified = false,
  formattedPrice,
  formattedOriginalPrice,
  commerceState,
  onAccept,
  onDecline,
  declineLabel,
  onWithdraw,
  withdrawLabel,
  waitingLabel,
  viewerAuthoredPending,
  onCounter,
  onViewListing,
  onMakeOffer,
  onViewOrder,
  onExpire,
  isReconciling,
}: MarketplaceChatCardProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');
  // A shared-listing card is a trading surface: the seller it points at is part of what the
  // buyer is deciding about (§36.3). The card used to show a bare score with no count, which
  // is the half of a trust signal that carries no meaning on its own.
  const sellerStanding = describeSellerStanding(t, {
    rating: listing?.sellerRating,
    reviewCount: listing?.sellerReviewCount,
  });
  const { formatFromFiat } = useFormattedPrice();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const handleExpire = useCallback(() => {
    onExpire?.();
  }, [onExpire]);

  const msRemaining = useOfferCountdown(offer?.expiresAt, offer?.status === 'pending' ? handleExpire : undefined);
  const isExpired = offer?.expiresAt ? msRemaining <= 0 : false;
  const effectiveStatus = isExpired && offer?.status === 'pending' ? 'expired' : offer?.status;

  // ── 1. IN-CHAT OFFER CARD (Grailed & Instagram Direct 2026 standard) ───────
  if (type === 'offer' && offer) {
    const status = effectiveStatus;
    // Fallback mirrors the caller's own formatting (ChatCommerceCard passes
    // formatFromFiat(price, 'GBP', fiat)) — never a bare toFixed, which both
    // ignores locale grouping and silently labels a GBP amount with the
    // viewer's display-currency symbol.
    const priceLabel = formattedPrice ?? formatFromFiat(offer.price, DEFAULT_CURRENCY_CODE, { displayMode: "fiat" });
    const origLabel = formattedOriginalPrice ?? formatFromFiat(offer.originalPrice, DEFAULT_CURRENCY_CODE, { displayMode: "fiat" });
    const showCountdown = offer.expiresAt && (status === 'pending' || status === 'countered');
    const tone = getExpiryTone(msRemaining, colors);
    const counterRoundLabel =
      offer.counterRound && offer.counterRound > 0
        ? t('offers.counterRound', { round: offer.counterRound })
        : null;
    const discountPct =
      offer.originalPrice > offer.price
        ? Math.round(((offer.originalPrice - offer.price) / offer.originalPrice) * 100)
        : 0;

    const isPending = (status === undefined || status === 'pending') && !isExpired;
    const hasProductContext = !!(offer.itemTitle || offer.itemImage || offer.itemBrand);
    // The author's attached note, when they wrote one — the Offers row's
    // rule for the same fact: a non-string or blank note states no note,
    // so the card renders nothing rather than an empty quote.
    const note = typeof offer.message === 'string' && offer.message.trim().length > 0
      ? offer.message.trim()
      : null;

    return (
      <View
        style={[
          styles.offerCard,
          isMe ? styles.offerCardMe : styles.offerCardThem,
        ]}
      >
        {/* Product Media Anchor Header */}
        {hasProductContext && (
          <AnimatedPressable
            style={styles.offerItemHeader}
            onPress={onViewListing}
            disabled={!onViewListing}
            activeOpacity={0.85}
            scaleValue={0.985}
            hapticFeedback="light"
            accessibilityRole="button"
            accessibilityLabel={offer.itemTitle ?? t('listingShare.viewListing')}
          >
            {offer.itemImage ? (
              <CachedImage uri={offer.itemImage} style={styles.offerItemThumb} contentFit="cover" />
            ) : (
              <View style={[styles.offerItemThumb, styles.offerItemThumbFallback]}>
                <AppIcon name="shirt-outline" size={IconSize.sm} color={colors.textMuted} decorative />
              </View>
            )}
            <View style={styles.offerItemMeta}>
              {offer.itemBrand && (
                <Text style={styles.offerBrandEyebrow} numberOfLines={1}>
                  {offer.itemBrand.toUpperCase()}
                </Text>
              )}
              <Text style={styles.offerItemTitle} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
                {offer.itemTitle ?? t('attachments.product')}
              </Text>
              {(offer.itemSize || offer.itemCondition) && (
                <View style={styles.offerTagRow}>
                  {offer.itemSize && (
                    <Text style={styles.offerTagText}>{offer.itemSize}</Text>
                  )}
                  {offer.itemSize && offer.itemCondition && (
                    <Text style={styles.offerTagDot}>·</Text>
                  )}
                  {offer.itemCondition && (
                    <Text style={styles.offerTagText}>{offer.itemCondition}</Text>
                  )}
                </View>
              )}
            </View>
            {onViewListing && (
              <AppIcon concept="chevron-right" size={IconSize.sm} color={colors.textMuted} decorative />
            )}
          </AnimatedPressable>
        )}

        {/* Sender Label (if in group or incoming) */}
        {senderLabel && !isMe && !hasProductContext && (
          <Text style={styles.offerSender}>{senderLabel}</Text>
        )}

        {/* Price Hero Section */}
        <View style={styles.offerHeroBody}>
          <View style={styles.offerHeroTop}>
            <Text style={styles.offerHeroEyebrow}>
              {counterRoundLabel ?? t('commerce:offer.offerAmount')}
            </Text>
            {showCountdown && (
              <View style={[styles.offerUrgencyChip, { backgroundColor: tone.subtle }]}>
                <AppIcon name={tone.icon} size={IconSize.micro} color={tone.color} decorative />
                <Text style={[styles.offerUrgencyText, { color: tone.color }]}>
                  {formatCountdown(msRemaining, t('offers.expired'))}
                </Text>
              </View>
            )}
          </View>

          <View style={styles.offerPriceRow}>
            {/* The offered amount is the number the Accept/Counter buttons
                below act on — it reflows instead of ellipsising at large OS
                text (the financial tier's own rule); the row grows with the
                value and default-scale geometry is unchanged. The struck
                original beside it is context and keeps its one line. */}
            <Text style={styles.offerPrice} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
              {priceLabel}
            </Text>
            {offer.originalPrice > offer.price && (
              <Text style={styles.offerStrike} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
                {origLabel}
              </Text>
            )}
            {discountPct >= 5 && (
              <View style={styles.offerDiscountBadge}>
                <Text style={styles.offerDiscountText}>-{discountPct}%</Text>
              </View>
            )}
          </View>
        </View>

        {/* The author's attached note — their words about this offer, quoted
            at the Offers row's secondary strength (same meta grammar, same
            ink, two-line clamp). Not a badge, not a chip: the note the
            composer captured, rendered where the negotiation lives. */}
        {note && (
          <Text
            style={styles.offerNoteText}
            numberOfLines={2}
            maxFontSizeMultiplier={MAX_FONT_SCALE.content}
          >
            {note}
          </Text>
        )}

        {/* Unknown-outcome marker (§37.7): the lifecycle tap's response was
            dropped while the offer is still pending — one quiet,
            warning-toned line on the card's existing meta grammar. Not a
            new chrome family, no motion; it clears when the row converges
            (offer-status sync / thread sync / replay resolution) and the
            action buttons below stay retap-safe throughout. */}
        {isReconciling && isPending && (
          <View style={styles.offerReconcilingRow}>
            <AppIcon name="sync-outline" size={IconSize.micro} color={colors.warningText} accessible={false} />
            <Text
              style={[styles.offerReconcilingText, { color: colors.warningText }]}
              numberOfLines={2}
              maxFontSizeMultiplier={MAX_FONT_SCALE.content}
            >
              {t('offers:make.recovery.checking')}
            </Text>
          </View>
        )}

        {/* Status Indicators */}
        {status === 'accepted' && (
          <View style={[styles.offerStatusBanner, styles.offerStatusAccepted]}>
            <AppIcon name="checkmark-circle" size={IconSize.sm} color={colors.successText} decorative />
            <View style={styles.offerStatusTextWrap}>
              <Text style={[styles.offerStatusTitle, { color: colors.successText }]}>
                {t('offers.accepted')}
              </Text>
              <Text style={styles.offerStatusSubtitle}>
                {t('offers.agreedAt', { price: priceLabel })}
              </Text>
            </View>
            {onViewOrder && (
              <AnimatedPressable
                style={styles.offerStatusActionBtn}
                onPress={onViewOrder}
                activeOpacity={0.8}
                scaleValue={0.97}
                hapticFeedback="light"
                accessibilityRole="button"
                accessibilityLabel={t('orders.viewOrder')}
                accessibilityHint={t('orders.viewOrderHint')}
              >
                <Text style={styles.offerStatusActionText}>{t('orders.viewOrder')}</Text>
              </AnimatedPressable>
            )}
          </View>
        )}

        {status === 'declined' && (
          <View style={[styles.offerStatusBanner, styles.offerStatusDeclined]}>
            <AppIcon name="closeCircle" size={IconSize.sm} color={colors.dangerText} decorative />
            <View style={styles.offerStatusTextWrap}>
              <Text style={[styles.offerStatusTitle, { color: colors.dangerText }]}>
                {t('offers.declined')}
              </Text>
              <Text style={styles.offerStatusSubtitle}>
                {t('offers.notAccepted')}
              </Text>
            </View>
            {onCounter && !isMe && (
              <AnimatedPressable
                style={styles.offerStatusActionBtn}
                onPress={onCounter}
                activeOpacity={0.8}
                scaleValue={0.97}
                hapticFeedback="light"
                accessibilityRole="button"
                accessibilityLabel={t('offers.makeNewOffer')}
                accessibilityHint={t('offers.composerHint')}
              >
                <Text style={styles.offerStatusActionText}>{t('offers.newOffer')}</Text>
              </AnimatedPressable>
            )}
          </View>
        )}

        {status === 'expired' && (
          <View style={[styles.offerStatusBanner, styles.offerStatusExpired]}>
            <AppIcon name="clock" size={IconSize.sm} color={colors.textMuted} decorative />
            <View style={styles.offerStatusTextWrap}>
              <Text style={[styles.offerStatusTitle, { color: colors.textMuted }]}>
                {t('offers.expired')}
              </Text>
              <Text style={styles.offerStatusSubtitle}>
                {t('offers.expiredBody')}
              </Text>
            </View>
            {onCounter && (
              <AnimatedPressable
                style={styles.offerStatusActionBtn}
                onPress={onCounter}
                activeOpacity={0.8}
                scaleValue={0.97}
                hapticFeedback="light"
                accessibilityRole="button"
                accessibilityLabel={t('offers.retryOffer')}
                accessibilityHint={t('offers.composerHint')}
              >
                <Text style={styles.offerStatusActionText}>{t('common.retry')}</Text>
              </AnimatedPressable>
            )}
          </View>
        )}

        {/* Sender Outgoing State: Waiting for response — the author can
            still retract a pending offer/counter (cancel for buyers,
            withdraw for sellers). */}
        {isPending && (isMe || viewerAuthoredPending) && (
          <View style={styles.offerWaitingRow}>
            <AppIcon name="paper-plane-outline" size={IconSize.xs} color={colors.textSecondary} decorative />
            <Text style={styles.offerWaitingText}>
              {waitingLabel ?? t('offers.sentWaiting')}
            </Text>
            {onWithdraw && (
              <AnimatedPressable
                onPress={onWithdraw}
                activeOpacity={0.8}
                scaleValue={0.97}
                hapticFeedback="light"
                accessibilityRole="button"
                accessibilityLabel={withdrawLabel ?? t('offers.withdrawA11y')}
              >
                <Text style={styles.offerWithdrawText} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{withdrawLabel ?? t('offers.withdraw')}</Text>
              </AnimatedPressable>
            )}
          </View>
        )}

        {/* Recipient Incoming State: Action buttons — suppressed when the
            viewer authored the pending offer themselves. */}
        {isPending && !isMe && !viewerAuthoredPending && (
          <View style={styles.offerActions}>
            <AnimatedPressable
              style={styles.offerPass}
              onPress={onDecline}
              activeOpacity={0.8}
              scaleValue={0.97}
              hapticFeedback="light"
              accessibilityRole="button"
              accessibilityLabel={declineLabel ?? t('offers.declineOffer')}
            >
              <Text style={styles.offerPassText} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{declineLabel ?? t('offers.pass')}</Text>
            </AnimatedPressable>

            {onCounter && (
              <AnimatedPressable
                style={styles.offerCounter}
                onPress={onCounter}
                activeOpacity={0.85}
                scaleValue={0.97}
                hapticFeedback="light"
                accessibilityRole="button"
                accessibilityLabel={t('offers.counterOffer')}
              >
                <Text style={styles.offerCounterText} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{t('offers.counter')}</Text>
              </AnimatedPressable>
            )}

            <AnimatedPressable
              style={styles.offerAccept}
              onPress={onAccept}
              activeOpacity={0.85}
              scaleValue={0.97}
              hapticFeedback="medium"
              accessibilityRole="button"
              accessibilityLabel={t('offers.acceptOffer')}
            >
              <Text style={styles.offerAcceptText} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{t('offers.accept')}</Text>
            </AnimatedPressable>
          </View>
        )}
      </View>
    );
  }

  // ── 2. PRODUCT SHARE CARD ──────────────────────────────────────────────────
  // Feed grammar, not a badge-over-image card: the discovery tile (ProductCard)
  // puts the price BELOW the media in the info section and reserves on-media
  // overlays for legibility only. A price pill floating on the image made the
  // in-thread share read as a different object grammar from the feed the same
  // listing lives in, so the card now mirrors the tile: media → brand → title
  // → price row (price + struck original, the tile's DEP-010/014 deal row) →
  // seller.
  if (type === 'listing_share' && listing) {
    const displayPrice = formattedPrice ?? formatFromFiat(listing.price, DEFAULT_CURRENCY_CODE, { displayMode: "fiat" });
    const hasPriceDrop =
      typeof listing.originalPrice === 'number' && listing.originalPrice > listing.price;
    return (
      <View style={[styles.shareCard, isMe ? styles.shareCardMe : styles.shareCardThem]}>
        {/* Editorial product image — no overlay chrome; the sold state keeps
            the tile's scrim + centered label treatment. */}
        <View style={styles.shareImageContainer}>
          <CachedImage uri={listing.image} style={styles.shareImage} contentFit="cover" />
          {listing.isSold && (
            <View style={styles.shareSoldOverlay}>
              <Text style={styles.shareSoldText}>{t('listingShare.sold')}</Text>
            </View>
          )}
        </View>

        {/* Product Details */}
        <View style={styles.shareContent}>
          {listing.brand && (
            <Text style={styles.shareBrandEyebrow} numberOfLines={1}>
              {listing.brand}
            </Text>
          )}
          <Text style={styles.shareTitle} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
            {listing.title}
          </Text>

          {/* Price row — the tile's hero price line: tabular price, struck
              original beside it when the share carries a drop, condition as
              quiet meta. Same facts, same reading order as the feed. */}
          <View style={styles.sharePriceRow}>
            {/* Same money grammar as the offer card above: the price
                reflows, the struck original keeps its one line. */}
            <Text style={styles.sharePrice} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
              {displayPrice}
            </Text>
            {hasPriceDrop && (
              <Text style={styles.sharePriceWas} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
                {formatFromFiat(listing.originalPrice!, DEFAULT_CURRENCY_CODE, { displayMode: "fiat" })}
              </Text>
            )}
            {listing.condition && (
              <Text style={styles.shareCondition} numberOfLines={1}>
                {listing.condition}
              </Text>
            )}
          </View>

          {/* Seller / Trust row */}
          {listing.sellerUsername && (
            <View style={styles.shareSellerRow}>
              <AppIcon name="person-circle-outline" size={IconSize.xs} color={colors.textSecondary} decorative />
              <Text style={styles.shareSellerText}>@{listing.sellerUsername}</Text>
              {sellerStanding ? (
                <View style={styles.shareRatingRow}>
                  <AppIcon name="star" variant="filled" size={IconSize.micro} color={colors.warningText} decorative />
                  <Text
                    style={styles.shareRatingText}
                    numberOfLines={1}
                    maxFontSizeMultiplier={MAX_FONT_SCALE.content}
                    accessibilityLabel={sellerStanding.spoken}
                  >
                    {sellerStanding.phrase}
                  </Text>
                </View>
              ) : null}
            </View>
          )}

          {/* Action Dock */}
          <View style={styles.shareActions}>
            <AnimatedPressable
              style={styles.sharePrimaryBtn}
              onPress={onViewListing}
              activeOpacity={0.85}
              scaleValue={0.97}
              hapticFeedback="light"
              accessibilityRole="button"
              accessibilityLabel={t('listingShare.viewItemA11y', { title: listing.title })}
            >
              <Text style={styles.sharePrimaryText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{t('listingShare.viewItem')}</Text>
              <AppIcon name="arrow-forward" size={IconSize.xs} color={colors.textInverse} decorative />
            </AnimatedPressable>

            {onMakeOffer && !listing.isSold && (
              <AnimatedPressable
                style={styles.shareSecondaryBtn}
                onPress={onMakeOffer}
                activeOpacity={0.85}
                scaleValue={0.97}
                hapticFeedback="light"
                accessibilityRole="button"
                accessibilityLabel={t('commerce:offer.makeOffer')}
              >
                <Text style={styles.shareSecondaryText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{t('commerce:offer.makeOffer')}</Text>
              </AnimatedPressable>
            )}
          </View>
        </View>
      </View>
    );
  }

  // ── 3. PURCHASE & ORDER CONFIRMATION ─────────────────────────────────────────
  if (type === 'purchase_status') {
    const lines = (text || '').split('\n');
    const headerTitle = lines[0] || t('orders.placed');
    const bodyCopy = lines.slice(1).join('\n');
    return (
      <View style={styles.purchaseReceiptCard}>
        <View style={styles.purchaseReceiptHeader}>
          <View style={[styles.receiptIconCircle, { backgroundColor: colors.successSubtle }]}>
            <AppIcon concept="check" size={IconSize.sm} color={colors.successText} decorative />
          </View>
          <View style={styles.receiptTitleWrap}>
            <Text style={styles.receiptTitle}>{headerTitle}</Text>
            {bodyCopy ? <Text style={styles.receiptBody}>{bodyCopy}</Text> : null}
          </View>
        </View>
        {onViewOrder && (
          <AnimatedPressable
            style={styles.receiptActionRow}
            onPress={onViewOrder}
            activeOpacity={0.8}
            scaleValue={0.98}
            hapticFeedback="light"
            accessibilityRole="button"
            accessibilityLabel={t('orders.viewReceipt')}
            accessibilityHint={t('orders.viewReceiptHint')}
          >
            <Text style={styles.receiptActionText}>{t('orders.viewReceipt')}</Text>
            <AppIcon concept="chevron-right" size={IconSize.xs} color={colors.brand} decorative />
          </AnimatedPressable>
        )}
      </View>
    );
  }

  // ── 4. TRUST & SAFETY NOTICE BANNER ──────────────────────────────────────────
  if (type === 'safety_notice' && text) {
    return (
      <View style={styles.safetyCard}>
        <View style={styles.safetyIconSquircle}>
          <AppIcon name="protection" variant="filled" size={IconSize.sm} color={colors.brand} decorative />
        </View>
        <View style={styles.safetyContent}>
          <Text style={styles.safetyHeadline}>{t('safety.protectionTitle')}</Text>
          <Text style={styles.safetyBody}>{text}</Text>
        </View>
      </View>
    );
  }

  // ── 5. COMMERCE LOGISTICS STATE CARD ─────────────────────────────────────────
  if (type === 'commerce_state' && commerceState) {
    return (
      <CommerceStateCard
        type={commerceState.type}
        orderId={commerceState.orderId}
        orderShortId={commerceState.orderShortId}
        itemTitle={commerceState.itemTitle}
        itemImage={commerceState.itemImage}
        trackingNumber={commerceState.trackingNumber}
        carrier={commerceState.carrier}
        extensionDays={commerceState.extensionDays}
        proposedShipBy={commerceState.proposedShipBy}
        refundedAmountGbp={commerceState.refundedAmountGbp}
        onPress={onViewOrder}
      />
    );
  }

  // ── 6. FROSTED SYSTEM NOTICE PILL ───────────────────────────────────────────
  if (type === 'system') {
    return (
      <View style={styles.systemPillWrap}>
        <View style={styles.systemPill}>
          {systemVerified && (
            <AppIcon name="protection" variant="filled" size={IconSize.sm} color={colors.brand} style={{ marginRight: Space.xs }} decorative />
          )}
          <Text style={styles.systemPillText}>
            {text || systemTitle}
          </Text>
        </View>
      </View>
    );
  }

  return null;
}

// ── Styles ───────────────────────────────────────────────────────────────────

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    // ── Offer Card Styles ─────────────────────────────
    offerCard: {
      width: '88%',
      maxWidth: 340,
      backgroundColor: colors.surface,
      borderRadius: Radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.borderSubtle,
      padding: Space.md - 2,
      gap: Space.sm,
    },
    offerCardThem: {
      alignSelf: 'flex-start',
      borderBottomLeftRadius: 3,
    },
    offerCardMe: {
      alignSelf: 'flex-end',
      borderBottomRightRadius: 3,
      backgroundColor: colors.surfaceAlt,
      borderColor: colors.border,
    },
    offerSender: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.medium,
      color: colors.textSecondary,
      marginBottom: Space.xxs,
    },
    offerItemHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingBottom: Space.xsSm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle,
    },
    offerItemThumb: {
      width: ThumbSize.row,
      height: ThumbSize.row,
      borderRadius: Radius.md - 2,
    },
    offerItemThumbFallback: {
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.borderSubtle,
    },
    offerItemMeta: {
      flex: 1,
      gap: Space.xxs,
    },
    offerBrandEyebrow: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.bold,
      color: colors.textMuted,
    },
    offerItemTitle: {
      fontSize: TypographyV2.captionElevated.size,
      fontFamily: FontFamily.semibold,
      color: colors.textPrimary,
    },
    offerTagRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
    },
    offerTagText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
    },
    offerTagDot: {
      fontSize: TypographyV2.meta.size,
      color: colors.textMuted,
    },
    offerHeroBody: {
      gap: Space.xs,
    },
    offerHeroTop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    offerHeroEyebrow: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.semibold,
      color: colors.textMuted,
      // Eyebrow caps come from the style, not String.toUpperCase() — casing is
      // a locale concern, not a string transform (i18n).
      textTransform: 'uppercase',
    },
    offerUrgencyChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xxs,
      borderRadius: Radius.full,
    },
    offerUrgencyText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.medium,
      fontVariant: ['tabular-nums'],
    },
    offerPriceRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: Space.xsSm,
    },
    offerPrice: {
      fontSize: TypographyV2.screenTitle.size,
      fontFamily: FontFamily.bold,
      color: colors.textPrimary,
      fontVariant: ['tabular-nums'],
    },
    offerStrike: {
      fontSize: TypographyV2.captionElevated.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      textDecorationLine: 'line-through',
      fontVariant: ['tabular-nums'],
    },
    offerDiscountBadge: {
      backgroundColor: colors.successSubtle,
      borderRadius: Radius.sm,
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xxs,
      marginLeft: Space.xxs,
    },
    offerDiscountText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.bold,
      color: colors.successText,
      fontVariant: ['tabular-nums'],
    },
    offerWaitingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingTop: Space.xs,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.borderSubtle,
    },
    // Unknown-outcome checking line — the waiting row's shape without the
    // hairline divider (it annotates the offer's state, it does not frame a
    // control row), one meta line, warning tone carried by the text's ink.
    offerReconcilingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
    },
    offerReconcilingText: {
      flex: 1,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
    },
    offerWaitingText: {
      flex: 1,
      fontSize: TypographyV2.caption.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
    },
    // The author's attached note — the Offers row's message grammar
    // (meta size + secondary ink), so one fact does not grow a second
    // treatment across the two surfaces that render it.
    offerNoteText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
    },
    offerWithdrawText: {
      fontSize: TypographyV2.caption.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textSecondary,
    },
    offerStatusBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      padding: Space.sm,
      borderRadius: Radius.md,
      marginTop: Space.xxs,
    },
    offerStatusAccepted: {
      backgroundColor: colors.successSubtle,
    },
    offerStatusDeclined: {
      backgroundColor: colors.dangerSubtle,
    },
    offerStatusExpired: {
      backgroundColor: colors.surfaceAlt,
    },
    offerStatusTextWrap: {
      flex: 1,
      gap: Space.xxs,
    },
    offerStatusTitle: {
      fontSize: TypographyV2.caption.size,
      fontFamily: FontFamily.semibold,
    },
    offerStatusSubtitle: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
    },
    offerStatusActionBtn: {
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xs,
    },
    offerStatusActionText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.medium,
      color: colors.textPrimary,
    },
    offerActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xsSm,
      marginTop: Space.xs,
      paddingTop: Space.xsSm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.borderSubtle,
    },
    offerPass: {
      paddingHorizontal: Space.sm,
      minHeight: 38,
      alignItems: 'center',
      justifyContent: 'center',
    },
    offerPassText: {
      fontSize: TypographyV2.captionElevated.size,
      fontFamily: FontFamily.medium,
      color: colors.textMuted,
    },
    offerCounter: {
      flex: 1,
      minHeight: 38,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: Radius.md,
      backgroundColor: colors.surfaceAlt,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    offerCounterText: {
      fontSize: TypographyV2.captionElevated.size,
      fontFamily: FontFamily.semibold,
      color: colors.textPrimary,
    },
    offerAccept: {
      flex: 1.3,
      minHeight: 38,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: Radius.md,
      backgroundColor: colors.brand,
    },
    offerAcceptText: {
      fontSize: TypographyV2.captionElevated.size,
      fontFamily: FontFamily.semibold,
      color: colors.textInverse,
    },

    // ── Listing Share Card Styles ─────────────────────
    shareCard: {
      width: '88%',
      maxWidth: 320,
      backgroundColor: colors.surface,
      borderRadius: Radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.borderSubtle,
      overflow: 'hidden',
    },
    shareCardThem: {
      alignSelf: 'flex-start',
      borderBottomLeftRadius: 3,
    },
    shareCardMe: {
      alignSelf: 'flex-end',
      borderBottomRightRadius: 3,
    },
    shareImageContainer: {
      width: '100%',
      aspectRatio: 1.2,
      position: 'relative',
    },
    shareImage: {
      width: '100%',
      height: '100%',
    },
    // Sold — the tile's treatment: scrim + centered uppercase label in fixed
    // scrim ink. The scrim is always dark, so a theme text token would flip
    // to invisible in dark mode (same contract as ProductCard.soldLabel).
    shareSoldOverlay: {
      ...StyleSheet.absoluteFill,
      backgroundColor: colors.overlay,
      alignItems: 'center',
      justifyContent: 'center',
    },
    shareSoldText: {
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.scrimTextPrimary,
      letterSpacing: LetterSpacing.caps,
      textTransform: 'uppercase',
    },
    shareContent: {
      padding: Space.md - 2,
      gap: Space.xsSm,
    },
    // Brand eyebrow — the tile's restraint: meta size, secondary ink, no
    // forced caps (casing is a locale concern; the tile does not transform).
    shareBrandEyebrow: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
    },
    shareTitle: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.semibold,
      color: colors.textPrimary,
      lineHeight: TypographyV2.captionElevated.lineHeight,
    },
    // Price row — the tile's hero line: tabular price as the anchor, struck
    // original beside it, condition as quiet meta trailing the row.
    sharePriceRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: Space.xsSm,
    },
    sharePrice: {
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary,
      letterSpacing: TypographyV2.body.letterSpacing,
      fontVariant: ['tabular-nums'],
    },
    sharePriceWas: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      textDecorationLine: 'line-through',
      fontVariant: ['tabular-nums'],
    },
    shareCondition: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      flexShrink: 1,
    },
    shareSellerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      marginTop: Space.xxs,
    },
    shareSellerText: {
      fontSize: TypographyV2.caption.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
    },
    shareRatingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xxs,
    },
    // The standing reads as the rest of the seller row — same type and colour as the handle
    // beside it. It used to be a bold primary number, which competed with the item's price
    // for a fact that is metadata about the person selling it.
    shareRatingText: {
      fontSize: TypographyV2.caption.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
    },
    shareActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      marginTop: Space.xsSm,
      paddingTop: Space.xsSm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.borderSubtle,
    },
    sharePrimaryBtn: {
      flex: 1,
      minHeight: Control.chrome,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.xsSm,
      backgroundColor: colors.brand,
      borderRadius: Radius.md,
      paddingHorizontal: Space.sm,
    },
    sharePrimaryText: {
      fontSize: TypographyV2.caption.size,
      fontFamily: FontFamily.semibold,
      color: colors.textInverse,
    },
    shareSecondaryBtn: {
      flex: 1,
      minHeight: Control.chrome,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceAlt,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      borderRadius: Radius.md,
      paddingHorizontal: Space.sm,
    },
    shareSecondaryText: {
      fontSize: TypographyV2.caption.size,
      fontFamily: FontFamily.semibold,
      color: colors.textPrimary,
    },

    // ── Purchase Receipt Styles ───────────────────────
    purchaseReceiptCard: {
      alignSelf: 'center',
      width: '90%',
      maxWidth: 340,
      backgroundColor: colors.surface,
      borderRadius: Radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.borderSubtle,
      padding: Space.md - 2,
      gap: Space.sm,
    },
    purchaseReceiptHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
    },
    receiptIconCircle: {
      width: 32,
      height: 32,
      borderRadius: Radius.full,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    receiptTitleWrap: {
      flex: 1,
      gap: Space.xxs,
    },
    receiptTitle: {
      fontSize: TypographyV2.captionElevated.size,
      fontFamily: FontFamily.semibold,
      color: colors.textPrimary,
    },
    receiptBody: {
      fontSize: TypographyV2.caption.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
      lineHeight: TypographyV2.caption.lineHeight,
    },
    receiptActionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingTop: Space.xs,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.borderSubtle,
    },
    receiptActionText: {
      fontSize: TypographyV2.caption.size,
      fontFamily: FontFamily.semibold,
      color: colors.brand,
    },

    // ── Safety Card Styles ────────────────────────────
    safetyCard: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: Space.sm,
      alignSelf: 'center',
      width: '90%',
      maxWidth: 340,
      backgroundColor: colors.brandSubtle,
      borderRadius: Radius.md,
      padding: Space.smPlus,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.borderSubtle,
    },
    safetyIconSquircle: {
      width: 28,
      height: 28,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    safetyContent: {
      flex: 1,
      gap: Space.xxs,
    },
    safetyHeadline: {
      fontSize: TypographyV2.caption.size,
      fontFamily: FontFamily.semibold,
      color: colors.textPrimary,
    },
    safetyBody: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
      lineHeight: TypographyV2.meta.lineHeight,
    },

    // ── System Notice Pill Styles ─────────────────────
    systemPillWrap: {
      alignItems: 'center',
      justifyContent: 'center',
      marginVertical: Space.xsSm,
      paddingHorizontal: Space.md,
      width: '100%',
    },
    systemPill: {
      flexDirection: 'row',
      backgroundColor: colors.surfaceAlt,
      paddingHorizontal: Space.md,
      paddingVertical: Space.xs + 1,
      borderRadius: Radius.full,
      maxWidth: '86%',
      alignItems: 'center',
      justifyContent: 'center',
    },
    systemPillText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.medium,
      color: colors.textSecondary,
      textAlign: 'center',
      lineHeight: TypographyV2.meta.lineHeight,
    },
  });
