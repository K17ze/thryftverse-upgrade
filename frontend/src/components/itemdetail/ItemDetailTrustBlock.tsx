/**
 * ItemDetailTrustBlock — bottom-of-scroll transactional trust tail.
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
 *   - See all reviews — only when `reviewCount > 0` and the seller
 *     profile (which hosts the Reviews tab) is navigable.
 *
 * Nothing here is inferred or fabricated — a missing field omits the row.
 */
import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { IconSize } from '../../theme/iconTokens';
import { AppIcon } from '../common/AppIcon';
import { useHaptic } from '../../hooks/useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { getI18nLocale } from '../../i18n/i18n';
import { parseServerDate } from '../../utils/dateFormat';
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
  /** Opens the seller profile — the surface that hosts reviews. */
  onViewSeller?: () => void;
}

interface TrustRowSpec {
  key: string;
  icon: string;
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
  onViewSeller,
}: ItemDetailTrustBlockProps) {
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const { t } = useAppTranslation('listing');

  // "Member since October 2021" — the eBay tenure grammar. Rendered only
  // from a parseable backend timestamp; never derived from listing age.
  const memberSinceLabel = React.useMemo(() => {
    const d = parseServerDate(seller?.memberSince);
    return d
      ? d.toLocaleDateString(getI18nLocale(), { year: 'numeric', month: 'long' })
      : null;
  }, [seller?.memberSince]);

  const rows: TrustRowSpec[] = [];

  if (commerce?.protectionPolicy?.available) {
    rows.push({
      key: 'buyerProtection',
      icon: 'shield-checkmark-outline',
      label: commerce.protectionPolicy.label || t('detail.trust.buyerProtection'),
      detail: commerce.protectionPolicy.summary || undefined,
      onPress: onShowPurchaseDetails,
      accessibilityHint: onShowPurchaseDetails
        ? t('detail.trust.buyerProtectionHint')
        : undefined,
    });
  }

  if (canTransact) {
    rows.push({
      key: 'secureCheckout',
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

  if (seller?.reviewCount != null && seller.reviewCount > 0 && onViewSeller) {
    rows.push({
      key: 'reviews',
      icon: 'star-outline',
      label: t('detail.trust.seeAllReviews'),
      trailing: String(seller.reviewCount),
      onPress: onViewSeller,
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
            <AppIcon
              name={row.icon}
              size={IconSize.sm}
              color="textSecondary"
              accessible={false}
            />
            <View style={styles.labelCluster}>
              <Text
                style={[styles.label, { color: colors.textPrimary }]}
                maxFontSizeMultiplier={2}
              >
                {row.label}
              </Text>
              {row.detail ? (
                <Text
                  style={[styles.detail, { color: colors.textMuted }]}
                  maxFontSizeMultiplier={2}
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
                  name="chevron-forward"
                  size={IconSize.xs}
                  color="textMuted"
                  accessible={false}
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
  // disclosure rows: no cards, no chips, one glyph band (16pt metadata).
  container: {
    marginHorizontal: Space.md,
    marginTop: Space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.sm + 2,
    minHeight: Control.row,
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
