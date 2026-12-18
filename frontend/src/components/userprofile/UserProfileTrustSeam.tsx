import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { IconSize } from '../../theme/iconTokens';
import { AppIcon } from '../common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { describeSellerStanding } from '../../utils/sellerStanding';
import { formatCompactCount, formatFullCount } from '../../utils/numberFormat';
import { readerLocale } from '../../utils/readerLocale';
import type { SellerTrustSummary } from '../../platform/product';
import { SellerStandardsBadges, deriveSellerBadges } from '../commerce/detail/SellerStandardsBadges';

interface UserProfileTrustSeamProps {
  /** The GET /sellers/:id projection the profile already loads — rating,
   *  reviewCount, completedSales and the evidence-backed badges all ride on
   *  it. The seam adds no query of its own. */
  sellerTrust?: SellerTrustSummary | null;
}

/**
 * The visitor-facing trust seam — one quiet metadata band between the hero
 * and the tab rail, carrying the storefront reputation a buyer reads before
 * deciding to browse: the seller's standing, the record's completed sales,
 * and the badges the backend's trust-evidence rows earned.
 *
 * It is a composition of the EXISTING owners, never a fourth grammar:
 *
 *   - `utils/sellerStanding.ts` — the one reading of what a seller's record
 *     says about their standing (the same phrase + spoken pair every trading
 *     surface renders; a rating the record does not carry is not rendered).
 *   - `components/commerce/detail/SellerStandardsBadges.tsx` — the badge
 *     owner. `deriveSellerBadges` reads only the backend-persisted
 *     `trust.badges` field (fail-closed: no evidence row, no chip), and the
 *     component carries the tap-to-explain sheet the PDP's seller strip
 *     already ships. The seam reuses it; it does not fork it.
 *   - the completed-sales count, worded through the same
 *     `listing:detail.soldCount` key SellerInfoCard and
 *     CommerceDetailSellerRow use — compact for the eye, exact for the ear.
 *
 * Placement (UserProfileHeader, between the hero and the tab rail): the
 * evidence gap this closes is a first-viewport gap — a visitor's first
 * screen showed no rating, no badges, no sales count. The seam is quiet
 * metadata on the flat canvas (no card, no border, no container of its own),
 * so the hero stays the single dominant panel above the fold and the curated
 * media rail still begins inside it. It renders on every tab because it is
 * storefront chrome, not tab content — the same grammar the away banner and
 * announcement use. The owner's own profile (MyProfileScreen family) does
 * NOT carry this seam: the owner surface already states trust through the
 * share passport (rating, sales, verification tier), the Reviews tab and
 * SellerHub; a visitor-facing evaluation band on the seller's own profile
 * would duplicate those without adding a decision the owner can make.
 *
 * Fail-closed (§11): the seam exists only when the record states something —
 * a standing, an earned badge, or a sales count. A seller the record says
 * nothing about renders NO seam at all: no placeholder, no dash row, no
 * empty chip rail. The layout is untouched.
 *
 * Accessibility: the metadata line announces as one readable unit — the
 * composed spoken phrase ("Rated 4.8 out of 5 from 23 reviews, 1,234
 * sold"), never isolated glyphs. The badge chips below stay individually
 * accessible buttons: folding them into the line's label would bury the
 * tap-to-explain disclosure a screen-reader user is owed the same as a
 * sighted one. The line is capped at the utility tier (1.3) — compact
 * metadata inside fixed chrome, the ceiling the profile family's
 * dynamic-type sweeps already publish.
 */
export function UserProfileTrustSeam({ sellerTrust }: UserProfileTrustSeamProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('listing');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  // The standing is read the way every trading surface reads it, and the
  // badges through the one owner that renders them. Nothing below derives a
  // rating, a badge or a claim of its own.
  const standing = describeSellerStanding(t, {
    rating: sellerTrust?.rating,
    reviewCount: sellerTrust?.reviewCount,
  });
  const badges = deriveSellerBadges(sellerTrust ?? null);
  const salesCount =
    typeof sellerTrust?.completedSales === 'number' && Number.isFinite(sellerTrust.completedSales)
      ? Math.floor(sellerTrust.completedSales)
      : null;

  const said: string[] = [];
  const heard: string[] = [];
  if (standing) {
    said.push(standing.phrase);
    heard.push(standing.spoken);
  }
  if (salesCount != null && salesCount > 0) {
    // String counts keep i18next on the plain interpolation path — the same
    // split SellerInfoCard and CommerceDetailSellerRow make: a compact
    // "1.2K" for the eye, the exact figure for the ear.
    said.push(t('detail.soldCount', { count: formatCompactCount(salesCount) }));
    heard.push(t('detail.soldCount', { count: formatFullCount(salesCount, readerLocale()) }));
  }

  // Fail-closed: nothing stated, nothing rendered.
  if (said.length === 0 && badges.length === 0) return null;

  return (
    <View style={styles.seam}>
      {said.length > 0 ? (
        <View style={styles.lineRow} accessible accessibilityLabel={heard.join(', ')}>
          {standing?.ratingText != null ? (
            // The star is the shape of the number beside it, not a second
            // claim — decorative, because the line's own accessible name
            // states the rating in full (the SellerInfoCard subline grammar).
            <AppIcon name="star" size={IconSize.micro} color={colors.textSecondary} decorative />
          ) : null}
          <Text style={styles.line} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {said.join(' · ')}
          </Text>
        </View>
      ) : null}
      {/* Earned badges only — the component renders nothing when the record
          carries no evidence-backed badge, and each chip keeps its own
          tap-to-explain sheet. */}
      <SellerStandardsBadges sellerTrust={sellerTrust ?? null} size="sm" />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // Flat canvas — the seam is a metadata band, not a panel. No card, no
    // border, no radius: spacing and type carry it (§4 surface budget).
    seam: {
      paddingHorizontal: Space.md,
      paddingTop: Space.xs,
      paddingBottom: Space.xs,
      gap: Space.xs,
    },
    // Star + phrase as one row, the SellerInfoCard subline grammar.
    lineRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xxs,
    },
    line: {
      flexShrink: 1,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
      // Tabular figures so a rating and a sales count scan as numbers.
      fontVariant: ['tabular-nums'] as ['tabular-nums'],
    },
  });
}