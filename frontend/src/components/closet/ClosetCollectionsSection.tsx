import React from 'react';
import { View, Text } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { MAX_FONT_SCALE } from '../../theme/typography.v2';
import { AppIcon } from '../common/AppIcon';
import { EmptyState } from '../EmptyState';
import { AppButton } from '../ui/AppButton';
import { MoodboardCollectionGrid } from '../profile/MoodboardCollectionGrid';
import { BoardEmptyGraphic } from '../profile/BoardEmptyGraphic';
import { ClosetBoardSkeleton } from './ClosetSkeletons';
import type { ClosetBoard } from '../../domain/closet';
import { closetStyles } from './closetStyles';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface ClosetCollectionsSectionProps {
  /** collectionsLoading && no cached collections. */
  showSkeleton: boolean;
  /** collectionsSyncError && no cached collections. */
  showSyncError: boolean;
  boards: ClosetBoard[];
  /** Migration 434 — archived collections (Pinterest archive_board grammar).
   *  Rendered as one quiet section below the active grid; empty by default. */
  archivedBoards?: ClosetBoard[];
  onRetry: () => void;
  onCreateCollection: () => void;
  onPressBoard: (id: string) => void;
}

/**
 * Collections ("Closets") tab body — board grid over skeleton, sync-error
 * and empty states, plus the FAB-style create button.
 */
export function ClosetCollectionsSection({
  showSkeleton,
  showSyncError,
  boards,
  archivedBoards = [],
  onRetry,
  onCreateCollection,
  onPressBoard,
}: ClosetCollectionsSectionProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('closet');
  if (showSkeleton) return <ClosetBoardSkeleton />;
  if (showSyncError) {
    return (
      <EmptyState
        icon="cloud-offline-outline"
        title={t('collections.syncTitle')}
        subtitle={t('collections.syncBody')}
        ctaLabel={t('common:buttons.retry')}
        onCtaPress={onRetry}
      />
    );
  }
  // Migration 434 — the archived section renders below the empty state too:
  // a buyer with only archived collections still finds their way back in.
  const archivedSection = archivedBoards.length > 0 ? (
    <View style={closetStyles.archivedSection}>
      <Text style={[closetStyles.archivedHeading, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
        {t('collections.archivedHeading', { count: archivedBoards.length })}
      </Text>
      <MoodboardCollectionGrid
        boards={archivedBoards}
        onPressBoard={onPressBoard}
      />
    </View>
  ) : null;
  if (boards.length === 0) {
    return (
      <>
        <EmptyState
          graphic={<BoardEmptyGraphic icon="folder-open-outline" size={140} />}
          title={t('collections.emptyTitle')}
          subtitle={t('collections.emptyBody')}
          ctaLabel={t('collections.emptyCta')}
          onCtaPress={onCreateCollection}
        />
        {archivedSection}
      </>
    );
  }
  return (
    <>
      <MoodboardCollectionGrid
        boards={boards}
        onPressBoard={onPressBoard}
      />
      {archivedSection}
      {/* FAB-style create button on Collections tab */}
      <AppButton
        title={t('collections.create')}
        icon={<AppIcon concept="add" size="sm" color={colors.background} decorative />}
        onPress={onCreateCollection}
        style={closetStyles.createCollectionBtn}
      />
    </>
  );
}
