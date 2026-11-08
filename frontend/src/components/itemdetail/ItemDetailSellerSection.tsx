import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import type { SellerTrustSummary } from '../../platform/product';
import { SellerInfoCard } from '../commerce/detail';
import { Space, FontFamily } from '../../theme/designTokens';;
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface ItemDetailSellerSectionProps {
  /** Resolved seller trust summary (null hides the whole section). */
  seller: SellerTrustSummary | null;
  /** Whether the current user owns this listing. */
  isOwner: boolean;
  /** Viewer blocked this seller — suppress follow/message affordances
   *  (both fail server-side anyway). */
  isSellerBlocked?: boolean;
  isFollowing: boolean;
  isFollowPending: boolean;
  onFollow: () => void;
  onMessage: () => void;
  onViewShop: () => void;
}

/**
 * Zone E — seller identity row. Seller identity sits in the second
 * viewport (after description, before shipping). This is the evidence
 * role: source credibility immediately after the item evidence, and the
 * sole profile navigation point on the screen.
 *
 * The "More from this seller" rail that used to live here was removed:
 * the same `more_from_seller` recommendation section already renders
 * once, richer, in `BundleUpsellRow` (bundle framing + BundleBag entry).
 * Two owners for one section double-counted impressions and repeated
 * the same listings — the rail props were hardcoded empty at the only
 * call site, so the dead path is gone rather than kept as a second
 * mount point.
 */
export function ItemDetailSellerSection({
  seller,
  isOwner,
  isSellerBlocked = false,
  isFollowing,
  isFollowPending,
  onFollow,
  onMessage,
  onViewShop,
}: ItemDetailSellerSectionProps) {
  const { colors } = useAppTheme();
  const { t: tt } = useAppTranslation('listing');

  if (!seller) return null;

  return (
    <View style={[styles.sellerTrustSection, { borderTopColor: colors.borderSubtle }]}>
      <SellerInfoCard
        seller={seller}
        isOwner={isOwner}
        isFollowing={isFollowing}
        isFollowPending={isFollowPending}
        onFollow={isSellerBlocked ? undefined : onFollow}
        onMessage={isSellerBlocked ? undefined : onMessage}
        onViewShop={onViewShop}
      />
      {/* Blocked-seller honesty — follow/message are suppressed
          above; say why instead of leaving a silent dead end. Same
          wording the action dock and Q&A composer use. */}
      {isSellerBlocked ? (
        <Text style={[styles.blockedNote, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {tt('detail.blockedSeller')}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // ── Seller row ──
  // The seller row is a distinct group from the identity chapter.
  // paddingVertical Space.md (16px) gives proper breathing room for
  // avatar + name + rating + actions. The hairline top border separates
  // it from the identity chapter without adding a card surface.
  // No padding here — SellerInfoCard handles its own internal padding.
  // This avoids double-padding that would push content inward.
  sellerTrustSection: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'transparent', // overridden inline with theme color
  },
  // Quiet capability note under the card — same truth the dock states
  // ("You blocked this seller"), muted meta copy, no extra chrome.
  blockedNote: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    paddingHorizontal: Space.md,
    paddingBottom: Space.sm,
  },
});
