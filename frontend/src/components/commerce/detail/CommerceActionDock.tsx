import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../../theme/ThemeContext';
import { FontFamily, LetterSpacing } from '../../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../../theme/typography.v2';
import { t } from '../../../i18n';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { offerShippingNote } from '../../../utils/checkoutFlow';
import { listingHoldExplanationKey, listingHoldLabelKey } from '../../../../../packages/domain/listingHold';
import { CommerceDetailStateDock } from './CommerceDetailStateDock';
import { formatShortDate } from '../../../utils/dateFormat';
import type { Listing } from '../../../services/listingsApi';
import type {
  ListingCapabilities,
  ListingCommerceContext,
  SellerTrustSummary,
} from '../../../platform/product/listingDetailContract';
import { hasKnownSellerTransactionState } from '../../../platform/product/listingDetailContract';

/**
 * Tier-aware sticky action dock.
 *
 * Wraps CommerceDetailStateDock with the category-adaptive CTA logic:
 *   - brokered: Enquire + Request viewing (no direct buy/offer)
 *   - specialist: Buy now + Enquire (expert review questions)
 *   - authenticated_luxury: Buy now + Make offer (authentication note)
 *   - standard: Buy now + Make offer (existing behaviour)
 *
 * Owner / sold / unavailable states render a factual state dock with
 * one next action. The actual navigation, auth, analytics and haptic
 * calls are passed as callbacks from the orchestrator — this
 * component owns only the tier branching and label generation.
 */
export interface CommerceActionDockProps {
  item: Listing;
  capabilities: ListingCapabilities;
  commerce: ListingCommerceContext;
  /** Seller trust summary — when `holidayMode` is on, the dock replaces
   *  purchase/offer affordances with an away notice (the backend rejects
   *  checkout and new offers with 409 SELLER_AWAY anyway). May be null
   *  while the trust query loads; absence never implies "not away". */
  seller?: SellerTrustSummary | null;
  /** Viewer blocked this seller — no purchase/offer/enquiry affordance
   *  may render (all fail server-side). */
  isSellerBlocked?: boolean;
  formattedPrice: string;
  formattedOriginal: string | null;
  hasDiscount: boolean;
  onManageListing: () => void;
  onBrowseSimilar: () => void;
  onBuyNow: () => void;
  onMakeOffer: () => void;
  offerPending?: boolean;
  onEnquire: () => void;
  onRequestViewing: () => void;
  onRetrySellerEligibility: () => void;
  sellerEligibilityRetrying?: boolean;
  /**
   * Interest ("ask to buy") state for a SOLD listing — the demand capture
   * the sold PDP offers buyers. Absent/null renders no action (the state
   * query may still be in flight); `sent` flips the action to its honest
   * terminal label. The backend write is idempotent, so a replay never
   * double-counts.
   */
  interest?: { sent: boolean; count: number } | null;
  onShowInterest?: () => void;
  interestPending?: boolean;
}

export function CommerceActionDock({
  item,
  capabilities,
  commerce,
  seller,
  isSellerBlocked = false,
  formattedPrice,
  formattedOriginal,
  hasDiscount,
  onManageListing,
  onBrowseSimilar,
  onBuyNow,
  onMakeOffer,
  offerPending = false,
  onEnquire,
  onRequestViewing,
  onRetrySellerEligibility,
  sellerEligibilityRetrying = false,
  interest = null,
  onShowInterest,
  interestPending = false,
}: CommerceActionDockProps) {
  const { colors } = useAppTheme();
  const { t: tt } = useAppTranslation('listing');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const checkOfferAction = offerPending ? {
    label: tt('offers:make.recovery.check', { defaultValue: 'Check offer' }),
    onPress: onMakeOffer,
  } : undefined;

  // ── Shipping hint ──
  // Only facts the PDP endpoint actually emits: who pays shipping. The
  // dead estimatedDeliveryStart/End contract fields were removed — no
  // dispatch/courier signal is persisted, so no delivery window is ever
  // fabricated next to the commitment action.
  const shippingHint = offerShippingNote(commerce.shippingPayer, commerce.shippingMethod) || undefined;

  // ── Zone I — Sticky action dock ──
  //   Buyer: price + Buy now + Make offer.
  //   Seller: Manage listing.
  //   Sold/unavailable: factual state + one next action.

  if (capabilities.isOwner) {
    return (
      <CommerceDetailStateDock
        value={formattedPrice}
        valueLabel={tt('detail.dock.yourListing')}
        thumbnailUri={item.images?.[0]}
        primaryAction={{
          label: t('product.manageListing'),
          onPress: onManageListing,
        }}
      />
    );
  }

  if (capabilities.isSold) {
    // Demand capture: a sold listing's buyer can register interest (the
    // backend write is sold-gated and idempotent). The action sits as the
    // secondary — the sold badge already states the terminal fact, and
    // "more like this" stays the primary next step.
    const interestAction = onShowInterest
      ? {
          label: interest?.sent
            ? tt('detail.interest.sent')
            : tt('detail.interest.show'),
          onPress: onShowInterest,
          disabled: interestPending,
          loading: interestPending,
        }
      : undefined;
    return (
      <CommerceDetailStateDock
        stateBadge={
          <Text style={[styles.dockStateBadge, { color: colors.successText }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {tt('detail.dock.sold')}
          </Text>
        }
        // No subtitle: the badge already states the terminal fact — a second
        // line repeating "sold" is the same word twice, not more information.
        secondaryAction={interestAction ?? checkOfferAction}
        primaryAction={{
          label: tt('detail.similar.moreLikeThis'),
          onPress: onBrowseSimilar,
        }}
      />
    );
  }

  if (!capabilities.isAvailable) {
    // A queued listing, a moderated listing and a listing someone else's checkout is holding are all
    // named by the listing vocabulary itself — the same words the inventory row and the Closet tile
    // show, in the same languages those surfaces show them in. "Scheduled" says when it will be
    // buyable and "Reserved" says a checkout has it; the old 'status_unknown' answer said nothing.
    const heldOrQueuedKey = capabilities.unavailableReason === 'scheduled'
      ? 'status.scheduled'
      : capabilities.unavailableReason === 'under_review'
        ? 'status.risk_pending'
        : null;
    // A hold is named by its provenance or not at all. Only a checkout hold has a word of its own
    // ("Reserved"), so an auction lot or a co-owned asset says "Paused" and stops there: the
    // alternative would be `unavailablePausedBody`, which claims the seller did it, and for those
    // rows the seller did not.
    const holdCopy = capabilities.unavailableReason === 'on_hold'
      ? {
          label: tt(listingHoldLabelKey(capabilities.holdSource) ?? 'status.paused.label'),
          subtitle: tt(listingHoldExplanationKey(capabilities.holdSource)
            ?? 'detail.dock.unavailableGenericBody'),
        }
      : null;
    const reasonKey = (() => {
      switch (capabilities.unavailableReason) {
        case 'paused': return 'unavailablePaused';
        case 'draft': return 'unavailableDraft';
        case 'missing_price': return 'unavailableMissingPrice';
        case 'missing_seller': return 'unavailableMissingSeller';
        case 'status_unknown': return 'unavailableUnknown';
        default: return 'unavailableGeneric';
      }
    })();
    const unavailableCopy = holdCopy
      ? holdCopy
      : heldOrQueuedKey
        ? {
            label: tt(`${heldOrQueuedKey}.label`),
            subtitle: tt(`${heldOrQueuedKey}.explanation`),
          }
        : {
            label: tt(`detail.dock.${reasonKey}`),
            subtitle: tt(`detail.dock.${reasonKey}Body`),
          };
    return (
      <CommerceDetailStateDock
        stateBadge={
          <Text style={[styles.dockStateBadge, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {unavailableCopy.label}
          </Text>
        }
        subtitle={unavailableCopy.subtitle}
        secondaryAction={checkOfferAction}
        primaryAction={{
          label: t('product.browseSimilar'),
          onPress: onBrowseSimilar,
        }}
      />
    );
  }

  // ── Seller suspended — no purchase affordance ──
  // users.reach_state === 'suspended' means the account is restricted:
  // the backend reports 0 active listings for the seller and any buy or
  // offer can only fail. Render a factual state dock instead of the
  // purchase actions.
  if (seller?.reachState === 'suspended') {
    return (
      <CommerceDetailStateDock
        stateBadge={
          <Text style={[styles.dockStateBadge, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {tt('detail.dock.unavailableGeneric')}
          </Text>
        }
        subtitle={tt('detail.dock.sellerRestricted')}
        secondaryAction={checkOfferAction}
        primaryAction={{
          label: t('product.browseSimilar'),
          onPress: onBrowseSimilar,
        }}
      />
    );
  }

  // ── Seller blocked by viewer — no purchase affordance ──
  // The viewer's own block decision is a client-side truth (store). Buy,
  // offer, enquire and message all fail server-side for blocked users,
  // so the dock shows the relationship state instead of dead CTAs.
  if (isSellerBlocked) {
    return (
      <CommerceDetailStateDock
        stateBadge={
          <Text style={[styles.dockStateBadge, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {tt('detail.dock.blocked')}
          </Text>
        }
        subtitle={tt('detail.blockedSeller')}
        secondaryAction={checkOfferAction}
        primaryAction={{
          label: t('product.browseSimilar'),
          onPress: onBrowseSimilar,
        }}
      />
    );
  }

  // ── Seller away — shop paused ──
  // Holiday mode pauses the seller's account: checkout and new offers are
  // rejected server-side (409 SELLER_AWAY), so the dock mirrors that state
  // rather than offering actions that can only fail. The return date is
  // rendered only when the seller actually published one — it is never
  // fabricated from handling-time estimates.
  if (seller?.holidayMode) {
    const backOn = seller.holidayModeUntil
      ? formatShortDate(seller.holidayModeUntil)
      : null;
    return (
      <CommerceDetailStateDock
        value={formattedPrice}
        originalValue={hasDiscount && formattedOriginal ? formattedOriginal : undefined}
        thumbnailUri={item.images?.[0]}
        stateBadge={
          <Text style={[styles.dockStateBadge, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {tt('common:awayMode.dockBadge')}
          </Text>
        }
        subtitle={
          backOn
            ? tt('common:awayMode.dockPausedWithDate', { date: backOn })
            : seller.awayMessage || tt('common:awayMode.dockPausedNoDate')
        }
        secondaryAction={checkOfferAction}
        primaryAction={{
          label: t('product.browseSimilar'),
          onPress: onBrowseSimilar,
        }}
      />
    );
  }

  // Legacy payloads may omit one or both seller gates. Unknown eligibility
  // stays closed and offers a real query retry rather than a dead CTA.
  if (!hasKnownSellerTransactionState(seller)) {
    return (
      <CommerceDetailStateDock
        stateBadge={
          <Text style={[styles.dockStateBadge, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {tt('detail.dock.unavailableUnknown')}
          </Text>
        }
        subtitle={tt('detail.dock.unavailableUnknownBody')}
        secondaryAction={checkOfferAction}
        primaryAction={{
          label: tt('common:buttons.retry'),
          onPress: onRetrySellerEligibility,
          disabled: sellerEligibilityRetrying,
          loading: sellerEligibilityRetrying,
        }}
      />
    );
  }

  // ── Tier-adaptive dock actions ──
  // Category-adaptive CTAs by commerce tier:
  //   - brokered: Enquire + Request viewing (no direct buy/offer)
  //   - specialist: Buy now + Enquire (expert review questions)
  //   - authenticated_luxury: Buy now + Make offer (authentication
  //     note shows in the trust strip)
  //   - standard: Buy now + Make offer (existing behaviour)
  // The enquiry/viewing actions open a DM conversation with the
  // seller, following the same createDmConversationOnApi → Chat
  // navigation pattern used by the SellerInfoCard message action.
  const enquireAction = capabilities.canEnquire
    ? {
        label: tt('detail.dock.enquire'),
        onPress: onEnquire,
      }
    : undefined;

  const requestViewingAction = capabilities.canRequestViewing
    ? {
        label: tt('detail.dock.requestViewing'),
        onPress: onRequestViewing,
      }
    : undefined;

  const buyNowAction = {
    label: t('product.buyNow'),
    onPress: onBuyNow,
  };

  const makeOfferAction = checkOfferAction ?? (capabilities.canOffer
    ? {
        label: tt('detail.makeOffer'),
        onPress: onMakeOffer,
      }
    : undefined);

  // Brokered assets: enquire + request viewing replace buy/offer.
  if (capabilities.commerceTier === 'brokered') {
    return (
      <CommerceDetailStateDock
        value={formattedPrice}
        originalValue={hasDiscount && formattedOriginal ? formattedOriginal : undefined}
        thumbnailUri={item.images?.[0]}
        shippingHint={shippingHint}
        commerceTier="brokered"
        primaryAction={enquireAction}
        secondaryAction={requestViewingAction}
      />
    );
  }

  // Specialist items: buy now + enquire (for expert review questions).
  if (capabilities.commerceTier === 'specialist') {
    return (
      <CommerceDetailStateDock
        value={formattedPrice}
        originalValue={hasDiscount && formattedOriginal ? formattedOriginal : undefined}
        thumbnailUri={item.images?.[0]}
        shippingHint={shippingHint}
        showProtectionStrip={commerce.protectionPolicy?.available ?? false}
        commerceTier="specialist"
        primaryAction={buyNowAction}
        secondaryAction={enquireAction}
      />
    );
  }

  // Authenticated luxury: buy now + make offer; authentication
  // note shows in the trust strip.
  if (capabilities.commerceTier === 'authenticated_luxury') {
    return (
      <CommerceDetailStateDock
        value={formattedPrice}
        originalValue={hasDiscount && formattedOriginal ? formattedOriginal : undefined}
        thumbnailUri={item.images?.[0]}
        shippingHint={shippingHint}
        showProtectionStrip={commerce.protectionPolicy?.available ?? false}
        commerceTier="authenticated_luxury"
        primaryAction={buyNowAction}
        secondaryAction={makeOfferAction}
      />
    );
  }

  // Standard tier: existing buy now + make offer behaviour.
  return (
    <CommerceDetailStateDock
      value={formattedPrice}
      originalValue={hasDiscount && formattedOriginal ? formattedOriginal : undefined}
      thumbnailUri={item.images?.[0]}
      shippingHint={shippingHint}
      showProtectionStrip={commerce.protectionPolicy?.available ?? false}
      commerceTier="standard"
      primaryAction={buyNowAction}
      secondaryAction={makeOfferAction}
    />
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  // ── Dock state badge ──
  dockStateBadge: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: FontFamily.semibold,
    letterSpacing: LetterSpacing.normal,
  },
});
