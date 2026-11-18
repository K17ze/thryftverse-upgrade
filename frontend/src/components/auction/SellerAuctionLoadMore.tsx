import React from 'react';
import {
  View,
  StyleSheet,
  Text } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { AnimatedPressable } from '../AnimatedPressable';
import { Space, Radius } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

// Load-more affordance — previously rendered via SectionList's
// renderSectionFooter. With a single flattened section FlashList's
// ListFooterComponent occupies the same position (after all rows).
export function SellerAuctionLoadMore({
  loadingMore,
  loadMoreError,
  onPress }: {
  loadingMore: boolean;
  /** Set when the last page fetch failed — the button becomes a retry. */
  loadMoreError?: string | null;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.loadMoreWrap}>
      {loadMoreError ? (
        <Text style={styles.loadMoreErrorText}>{loadMoreError}</Text>
      ) : null}
      <AnimatedPressable
        style={styles.loadMoreBtn}
        onPress={onPress}
        disabled={loadingMore}
        scaleValue={0.97}
        activeOpacity={0.9}
        accessibilityRole="button"
        accessibilityLabel={loadMoreError ? 'Retry loading more auctions' : 'Load more auctions'}
      >
        {loadingMore ? (
          <Text style={styles.loadMoreText}>Loading…</Text>
        ) : loadMoreError ? (
          <>
            <AppIcon name="refresh" size={IconSize.xs} color="brand" decorative />
            <Text style={styles.loadMoreText}>Retry</Text>
          </>
        ) : (
          <>
            <AppIcon name="chevron-down" size={IconSize.xs} color="brand" decorative />
            <Text style={styles.loadMoreText}>Load more</Text>
          </>
        )}
      </AnimatedPressable>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  // ── Load more ──
  loadMoreWrap: {
    paddingVertical: Space.lg,
    alignItems: 'center' },
  loadMoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.lg,
    borderRadius: Radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.surface },
  loadMoreText: {
    fontSize: TypographyV2.body.size,
    color: colors.brand,
    fontFamily: TypographyV2.body.fontFamily },
  loadMoreErrorText: {
    fontSize: TypographyV2.meta.size,
    color: colors.textMuted,
    fontFamily: TypographyV2.meta.fontFamily,
    marginBottom: Space.sm } });
}
