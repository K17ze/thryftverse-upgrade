import React from 'react';
import { View, Text, StyleSheet, useWindowDimensions } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { Space, FontFamily, Radius } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { SkeletonLoader } from '../SkeletonLoader';
import { MoodboardCollectionGrid } from '../profile/MoodboardCollectionGrid';
import type { BoardItem } from '../profile/boardItems';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface UserProfileBoardsTabProps {
  boards: BoardItem[];
  isLoading: boolean;
  hasError: boolean;
  onRetry: () => void;
  onPressBoard?: (id: string) => void;
  /** Member handle without the @ — drives the empty-state copy grammar. */
  username?: string;
}

/**
 * Boards tab body for the public profile — the member's public moodboards
 * in the same two-column collection grid the Closet surface uses. Like the
 * About tab this is a dedicated section rather than paged list rows; the
 * enclosing list stays empty and delegates here. The tab itself is hidden
 * upstream once the query settles empty, so the empty state below is only
 * reachable while 'Boards' is the selected tab (web grammar).
 */
export function UserProfileBoardsTab({
  boards,
  isLoading,
  hasError,
  onRetry,
  onPressBoard,
  username,
}: UserProfileBoardsTabProps) {
  const { colors } = useAppTheme();
  const { width } = useWindowDimensions();
  const { t } = useAppTranslation('profile');
  const MUTED = colors.textMuted;
  const TEXT = colors.textPrimary;

  if (isLoading) {
    const cardW = (width - Space.xl - Space.sm) / 2;
    return (
      <View
        style={styles.loadingGrid}
        accessibilityLabel={t('states.loadingBoards')}
        accessibilityState={{ busy: true }}
      >
        {Array.from({ length: 4 }, (_, index) => (
          <View key={index} style={{ width: cardW }}>
            <SkeletonLoader width="100%" height={cardW} borderRadius={Radius.xl} />
            <SkeletonLoader width="70%" height={14} borderRadius={Radius.xs} />
          </View>
        ))}
      </View>
    );
  }

  if (hasError) {
    return (
      <AnimatedPressable
        style={styles.listState}
        onPress={onRetry}
        accessibilityRole="button"
        accessibilityLabel={t('states.retryContentA11y')}
      >
        <AppIcon name="cloud-offline" size="hero" color="textMuted" decorative />
        <Text style={[styles.listStateTitle, { color: TEXT }]}>{t('states.loadErrorBoards')}</Text>
        <Text style={[styles.listStateSub, { color: MUTED }]}>{t('states.tapToRetry')}</Text>
      </AnimatedPressable>
    );
  }

  if (boards.length === 0) {
    const handle = username ? `@${username}` : '';
    return (
      <View style={styles.listState}>
        <AppIcon concept="gallery" size="hero" color="textMuted" decorative />
        <Text style={[styles.listStateTitle, { color: TEXT }]}>
          {t('states.emptyBoardsTitle', { username: handle })}
        </Text>
      </View>
    );
  }

  return (
    <MoodboardCollectionGrid
      boards={boards}
      onPressBoard={(id) => onPressBoard?.(id)}
    />
  );
}

const styles = StyleSheet.create({
  loadingGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
  },
  listState: { alignItems: 'center', justifyContent: 'center', paddingVertical: Space.xl, paddingHorizontal: Space.md, gap: Space.sm },
  listStateTitle: { fontSize: TypographyV2.bodyStrong.size, fontFamily: FontFamily.semibold },
  listStateSub: { fontSize: TypographyV2.meta.size, fontFamily: FontFamily.regular, textAlign: 'center' },
});
