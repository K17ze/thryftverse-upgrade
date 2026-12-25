import React, { useMemo } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';

import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, HitSlop, IconSize } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useSellerReviewsInfinite } from '../../platform/server';
import { ReviewSummaryBlock, ProfileReviewRow } from '../profile/ProfileReviews';
import { CommerceDetailSection } from '../commerce/detail/CommerceDetailSection';
import { AppIcon } from '../common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';

/**
 * ItemDetailReviewsSection — the seller's reputation, ON the product page.
 *
 * The audit's strongest PDP finding was that mobile sent buyers off-page for
 * the single most conversion-relevant evidence block (the trust band's reviews
 * row navigated away). Vinted and eBay both keep the reputation evidence on
 * the item page: a rating breakdown plus a sample of real reviews, with the
 * full list one tap away. This section is that surface, composed from the same
 * flagship pieces the seller-profile reviews tab uses (ReviewSummaryBlock,
 * ProfileReviewRow) so the two can never drift.
 *
 * Restraint: the distribution histogram is the dominant object; a short sample
 * of reviews gives it texture; "See all reviews" is the escape into the full
 * paginated surface. The section is NOT a second review browser — it is the
 * evidence a buyer needs to decide, kept on the page where the decision happens.
 *
 * Truthfulness (fail-closed): the section renders only when the listing's own
 * seller projection states a review count (the screen gates the mount on
 * `seller.reviewCount > 0`, the same fact the trust band's reviews row keys
 * on). After load, an empty set self-omits — no section chrome, no fabricated
 * "no reviews" banner on a PDP. A failed read is an error with retry, never a
 * silent empty. The summary (average + distribution) renders only when the
 * server states it; the sample rows are the real fetched reviews.
 */

/** Sample depth kept inline — enough texture to trust the histogram, short
 *  enough that the discovery surfaces below stay reachable. */
const PREVIEW_LIMIT = 3;

export interface ItemDetailReviewsSectionProps {
  sellerId: string;
  /** Display name for the empty/error copy; falls back to a neutral label. */
  sellerLabel?: string | null;
  /** Opens the full paginated SellerReviews surface. */
  onSeeAll: () => void;
  onOpenReviewer?: (userId: string) => void;
  onOpenListing?: (listingId: string) => void;
}

export function ItemDetailReviewsSection({
  sellerId,
  sellerLabel,
  onSeeAll,
  onOpenReviewer,
  onOpenListing,
}: ItemDetailReviewsSectionProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t: tCommon } = useAppTranslation('common');
  const { t: tProfile } = useAppTranslation('profile');
  const { t: tListing } = useAppTranslation('listing');

  // Same cache entry as the profile's Reviews tab — a buyer who has already
  // read this seller's reviews pays nothing for the inline sample.
  const reviewsQuery = useSellerReviewsInfinite(sellerId);
  const pages = reviewsQuery.data?.pages ?? [];
  const summary = pages[0]?.summary ?? null;
  const reviews = useMemo(() => pages.flatMap((page) => page.items ?? []), [pages]);

  const isLoading = reviewsQuery.isLoading;
  const isError = reviewsQuery.isError;
  const hasReviews = (summary?.reviewCount ?? reviews.length) > 0;

  const label = tCommon('trust.reviews');

  // A failed read is a failed read — say so and offer the one thing the buyer
  // can do. Never a silent empty that reads as "this seller has no reviews".
  if (isError) {
    return (
      <CommerceDetailSection label={label} divider variant="compact">
        <View style={styles.errorWrap}>
          <Text style={styles.errorText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {tProfile('states.loadErrorReviews')}
          </Text>
          <Pressable
            onPress={() => void reviewsQuery.refetch()}
            accessibilityRole="button"
            accessibilityLabel={tCommon('buttons.retry')}
            hitSlop={HitSlop.around(IconSize.sm)}
            style={styles.retry}
          >
            <Text style={styles.retryText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              {tCommon('buttons.retry')}
            </Text>
          </Pressable>
        </View>
      </CommerceDetailSection>
    );
  }

  // Loading: a skeleton in the shape of the final composition — one summary
  // block plus a few review rows — so the section lands without a layout jump.
  if (isLoading) {
    return (
      <CommerceDetailSection label={label} divider variant="compact" accessibilityLabel={`${label} — ${tCommon('states.loading')}`}>
        <View style={styles.skeletonSummary} accessibilityRole="progressbar">
          <View style={styles.skeletonAvg} />
          <View style={styles.skeletonDist}>
            {[0, 1, 2, 3, 4].map((i) => (
              <View key={i} style={styles.skeletonBar} />
            ))}
          </View>
        </View>
        {[0, 1, 2].map((i) => (
          <View key={i} style={styles.skeletonRow}>
            <View style={styles.skeletonAvatar} />
            <View style={styles.skeletonRowLines}>
              <View style={styles.skeletonLine} />
              <View style={[styles.skeletonLine, styles.skeletonLineShort]} />
            </View>
          </View>
        ))}
      </CommerceDetailSection>
    );
  }

  // Loaded and empty: self-omit. No section chrome, no banner — the mount gate
  // (seller.reviewCount > 0) makes this rare, and a stale-zero projection must
  // not paint an empty reputation block on a live PDP.
  if (!hasReviews) return null;

  const preview = reviews.slice(0, PREVIEW_LIMIT);

  return (
    <CommerceDetailSection
      label={label}
      divider
      variant="compact"
      trailing={
        <Pressable
          onPress={onSeeAll}
          accessibilityRole="button"
          accessibilityLabel={tListing('detail.trust.seeAllReviews')}
          accessibilityHint={tListing('detail.trust.seeAllReviewsHint')}
          hitSlop={HitSlop.around(IconSize.sm)}
          style={styles.seeAll}
        >
          <Text style={styles.seeAllText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {tListing('detail.trust.seeAllReviews')}
          </Text>
          <AppIcon
            name="chevron-forward"
            size={IconSize.xs}
            color="brand"
            accessible={false}
          />
        </Pressable>
      }
    >
      {summary ? <ReviewSummaryBlock summary={summary} /> : null}
      {preview.map((review) => (
        <View key={review.id} role="listitem" style={styles.reviewRow}>
          <ProfileReviewRow
            item={review}
            onOpenReviewer={onOpenReviewer}
            onOpenListing={onOpenListing}
          />
        </View>
      ))}
    </CommerceDetailSection>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    errorWrap: { gap: Space.sm, paddingVertical: Space.sm },
    errorText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textSecondary,
    },
    retry: { alignSelf: 'flex-start', paddingVertical: Space.xxs },
    retryText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.brand,
    },
    seeAll: { flexDirection: 'row', alignItems: 'center', gap: Space.xxs },
    seeAllText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.brand,
    },
    reviewRow: { marginTop: Space.sm },
    // Skeleton — the shape of the final composition, not a spinner.
    skeletonSummary: { gap: Space.sm, marginBottom: Space.sm },
    skeletonAvg: {
      width: 120,
      height: 28,
      borderRadius: Radius.sm,
      backgroundColor: colors.surfaceAlt,
    },
    skeletonDist: { gap: Space.xs },
    skeletonBar: {
      height: 8,
      width: '70%',
      borderRadius: Radius.full,
      backgroundColor: colors.surfaceAlt,
    },
    skeletonRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: Space.sm,
      marginTop: Space.sm,
    },
    skeletonAvatar: {
      width: 36,
      height: 36,
      borderRadius: Radius.full,
      backgroundColor: colors.surfaceAlt,
    },
    skeletonRowLines: { flex: 1, gap: Space.xs },
    skeletonLine: {
      height: 10,
      width: '90%',
      borderRadius: Radius.full,
      backgroundColor: colors.surfaceAlt,
    },
    skeletonLineShort: { width: '55%' },
  });
}