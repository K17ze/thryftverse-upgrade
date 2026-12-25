/**
 * ItemDetailTrustBlock — transactional trust band, mounted after the seller
 * identity strip and before buying terms (and the always-on commitment dock).
 *
 * eBay parity (research doc 117, §1.5/§2.6): marketplace trust renders as
 * quiet one-line rows with a leading glyph — flat, hairline-separated,
 * never badges or cards. Every row is gated on a real backend fact and
 * self-omits when the field is absent:
 *
 *   - Buyer Protection — only when the PDP endpoint emits
 *     `protectionPolicy.available`. The server-authored label and refund-
 *     eligibility summary are rendered verbatim; the row drills into the
 *     "Costs, delivery & protection" sheet that owns the full terms.
 *   - Secure checkout — only while the listing can actually transact for
 *     this viewer (purchasable, seller not suspended/blocked). Card entry
 *     is handled by Stripe — the same claim the checkout surfaces make.
 *   - Member since — only when the seller payload carries a parseable
 *     `memberSince` (GET /sellers/:id → users.created_at).
 *   - See all reviews — only when `reviewCount > 0`. The row opens the
 *     standalone SellerReviews surface rather than the profile's Reviews tab
 *     (eBay's item page opens a reviews surface too); the seller profile keeps
 *     its own entry points elsewhere on the PDP.
 *
 * Nothing here is inferred or fabricated — a missing field omits the row.
 *
 * The glyph on the leading edge of each row is part of that design, not an
 * ornament: on a flat band separated only by hairlines it is what keeps a
 * protection promise, a checkout guarantee, a tenure fact and a review count
 * distinguishable at a glance. `TrustRowSpec.icon` is a closed union rather
 * than a free string so a novelty metaphor cannot enter this band, and the
 * glyph is `decorative` — the row already states the fact, and a labelled row
 * must not also read out a private-use codepoint (components/common/AppIcon.tsx
 * documents `decorative` as what a row's leading icon needs). This band was
 * present in the first version of this file and was dropped by commit
 * `babbfc56`, a mechanical hit-area and motion-token sweep that says nothing
 * about it; src/__tests__/itemDetailTrustBlock.test.tsx has been red on it
 * ever since. It is restored here at the 16pt metadata band this file's own
 * styles comment still names, with `IconSize.xs` kept for the disclosure
 * chevron so the mark of a fact and the affordance that drills into it are
 * two different weights.
 */
import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../navigation/types';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Control, Typography } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { IconSize } from '../../theme/iconTokens';
import { AppIcon } from '../common/AppIcon';
import { useHaptic } from '../../hooks/useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { formatMonthHeading } from '../../utils/dateFormat';
import type { ListingCommerceContext, SellerTrustSummary } from '../../platform/product';

export interface ItemDetailTrustBlockProps {
  /** Resolved seller trust summary (drives member-since / reviews rows). */
  seller: SellerTrustSummary | null;
  /** Server commerce context (drives the buyer-protection row). */
  commerce: ListingCommerceContext | null;
  /** True while the listing can still transact for this viewer — gates
   *  the secure-checkout line (a sold, paused or brokered listing cannot
   *  promise checkout). */
  canTransact?: boolean;
  /** Opens the "Costs, delivery & protection" terms sheet. */
  onShowPurchaseDetails?: () => void;
  /**
   * @deprecated The reviews row now opens the standalone SellerReviews route
   * directly. Retained so existing callers (ItemDetailFooterNotices) compile;
   * a caller that wants the seller profile should keep its own identity/shop
   * entry point rather than routing it through this band.
   */
  onViewSeller?: () => void;
}

type TrustNavigation = NativeStackNavigationProp<RootStackParamList>;

/** The band's glyph vocabulary, closed on purpose. A trust row may carry one of
 *  these four outline marks and nothing else: each names the kind of fact the row
 *  states, and the union is what stops a decorative metaphor reaching this band. */
type TrustGlyph =
  | 'protection'
  | 'lock-closed-outline'
  | 'calendar-outline'
  | 'star-outline'
  // The C2C legal row states a fact class the band had no mark for: legal
  // information. The info circle is that mark — not a decorative metaphor.
  | 'information-circle-outline';

interface TrustRowSpec {
  key: string;
  icon: TrustGlyph;
  label: string;
  detail?: string;
  trailing?: string;
  onPress?: () => void;
  accessibilityHint?: string;
}

export function ItemDetailTrustBlock({
  seller,
  commerce,
  canTransact = false,
  onShowPurchaseDetails,
}: ItemDetailTrustBlockProps) {
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const { t } = useAppTranslation('listing');
  // The reviews row owns its destination: the trust band is rendered on the
  // PDP, inside the root stack, so the same navigator that mounted the screen
  // can push the reviews surface. Passing a callback through two wrappers only
  // to reach this one row is what previously left the row pointing at the
  // seller profile after the standalone screen was added.
  const navigation = useNavigation<TrustNavigation>();

  // "Member since October 2021" — the eBay tenure grammar. Rendered only
  // from a parseable backend timestamp; never derived from listing age.
  // `formatMonthHeading` is the app's owner of a month band: the same name a
  // wallet month rail or a membership line gives that month, in the reader's
  // language and region. `getI18nLocale()` alone drops the region, and a device
  // locale would write a seller's tenure in a language the reader is not reading.
  const memberSinceLabel = React.useMemo(() => {
    const value = seller?.memberSince;
    if (!value) return null;
    return formatMonthHeading(value) || null;
  }, [seller?.memberSince]);

  const rows: TrustRowSpec[] = [];

  if (commerce?.protectionPolicy?.available) {
    rows.push({
      key: 'buyerProtection',
      // `protection` is the drawn house shield — the same mark the inspection banner,
      // the return-case card and the notification feed now use for this fact, and the
      // shield Design.md:978 specifies for this strip. A trust row is not entitled to a
      // metaphor of its own, and the borrowed 'shield-checkmark-outline' it used to ask
      // for renders through iconTokens.ts:348 as a checkmark in a circle — the picture
      // every other passed field prints.
      icon: 'protection',
      label: commerce.protectionPolicy.label || t('detail.trust.buyerProtection'),
      detail: commerce.protectionPolicy.summary || undefined,
      onPress: onShowPurchaseDetails,
      accessibilityHint: onShowPurchaseDetails
        ? t('detail.trust.buyerProtectionHint')
        : undefined,
    });
  }

  // C2C legal framing (Vinted B10, OBS 2026-12-22): a private-seller sale
  // does not carry the statutory business-sale protections a buyer gets from
  // a trader. Stated at the decision point, fail-closed on the verification
  // tier — a verified seller is a trader and the row stays off.
  if (seller && seller.verified !== true) {
    rows.push({
      key: 'c2cDisclosure',
      icon: 'information-circle-outline',
      label: t('detail.trust.c2cDisclosure'),
      detail: t('detail.trust.c2cDisclosureDetail'),
    });
  }

  if (canTransact) {
    rows.push({
      key: 'secureCheckout',
      // A closed lock is what this claim actually is: card entry is handled by
      // Stripe, and the row says no more than the checkout surfaces do.
      icon: 'lock-closed-outline',
      label: t('detail.trust.secureCheckout'),
      detail: t('detail.trust.secureCheckoutDetail'),
    });
  }

  if (memberSinceLabel) {
    rows.push({
      key: 'memberSince',
      icon: 'calendar-outline',
      label: t('detail.trust.memberSince', { date: memberSinceLabel }),
    });
  }

  if (seller?.reviewCount != null && seller.reviewCount > 0) {
    rows.push({
      key: 'reviews',
      // The mark here is the subject of the destination — the seller's reviews —
      // not a rating. The count is stated as text; this glyph claims nothing about
      // the score, and no star is drawn on a row that carries no rating.
      icon: 'star-outline',
      label: t('detail.trust.seeAllReviews'),
      trailing: String(seller.reviewCount),
      onPress: () => navigation.navigate('SellerReviews', {
        sellerId: seller.id,
        sellerName: seller.username || undefined,
      }),
      accessibilityHint: t('detail.trust.seeAllReviewsHint'),
    });
  }

  if (rows.length === 0) return null;

  return (
    <View style={[styles.container, { borderTopColor: colors.borderSubtle }]}>
      {rows.map((row, index) => {
        const isLast = index === rows.length - 1;
        const content = (
          <>
            {/* Leading glyph, first thing in the row. `decorative` hides it from
                assistive tech: a labelled row already states the fact, and a
                private-use codepoint read out inside it is noise
                (components/common/AppIcon.tsx:80-89). */}
            <AppIcon
              name={row.icon}
              size={IconSize.sm}
              color={colors.textSecondary}
              decorative
              style={styles.rowGlyph}
            />
            <View style={styles.labelCluster}>
              <Text
                style={[styles.label, { color: colors.textPrimary }]}
                maxFontSizeMultiplier={MAX_FONT_SCALE.content}
              >
                {row.label}
              </Text>
              {row.detail ? (
                <Text
                  style={[styles.detail, { color: colors.textMuted }]}
                  maxFontSizeMultiplier={MAX_FONT_SCALE.content}
                >
                  {row.detail}
                </Text>
              ) : null}
            </View>
            {row.onPress ? (
              <View style={styles.trailingCluster}>
                {row.trailing ? (
                  <Text style={[styles.trailing, { color: colors.textSecondary }]}>
                    {row.trailing}
                  </Text>
                ) : null}
                <AppIcon
                  concept="forward"
                  size={IconSize.xs}
                  color={colors.textMuted}
                  decorative
                />
              </View>
            ) : null}
          </>
        );
        const rowStyle = [
          styles.row,
          !isLast && styles.rowSeparated,
          !isLast && { borderBottomColor: colors.borderSubtle },
        ];
        return row.onPress ? (
          <Pressable
            key={row.key}
            testID={`item-trust-row-${row.key}`}
            onPress={() => {
              haptic.light();
              row.onPress!();
            }}
            style={({ pressed }) => [rowStyle, pressed && styles.pressed]}
            accessibilityLabel={[row.label, row.detail, row.trailing]
              .filter(Boolean)
              .join(', ')}
            accessibilityRole="button"
            accessibilityHint={row.accessibilityHint}
          >
            {content}
          </Pressable>
        ) : (
          <View key={row.key} testID={`item-trust-row-${row.key}`} style={rowStyle}>
            {content}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  // Flat canvas + hairlines — same grammar as the Zone C dossier and the
  // disclosure rows: no cards, no chips. One 16pt outline glyph marks the fact a
  // row states; the IconSize.xs chevron on a drillable row stays a step lighter
  // so the mark of a fact and the affordance that opens its terms are not the
  // same weight (AGENTS.md §4, icon grammar).
  container: {
    marginHorizontal: Space.md,
    // Section-gap rung (eBay `baseline_unit_3x` = 24dp rhythm) between the
    // identity chapter above and this hairline-separated trust band.
    marginTop: Space.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.smPlus,
    minHeight: Control.row,
  },
  // The mark holds its width against a wrapping summary line; it is positioned by
  // the row's own alignment, not by a container of its own.
  rowGlyph: {
    flexShrink: 0,
  },
  rowSeparated: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'transparent', // overridden inline with theme color
  },
  pressed: {
    opacity: 0.85,
  },
  labelCluster: {
    flex: 1,
    minWidth: 0,
    gap: Space.xxs,
  },
  label: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
  },
  detail: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  trailingCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    flexShrink: 0,
  },
  trailing: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
  },
});
