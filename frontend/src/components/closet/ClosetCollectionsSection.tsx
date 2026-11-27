import React from 'react';
import { useAppTheme } from '../../theme/ThemeContext';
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
  if (boards.length === 0) {
    return (
      <EmptyState
        graphic={<BoardEmptyGraphic icon="folder-open-outline" size={140} />}
        title={t('collections.emptyTitle')}
        subtitle={t('collections.emptyBody')}
        ctaLabel={t('collections.emptyCta')}
        onCtaPress={onCreateCollection}
      />
    );
  }
  return (
    <>
      <MoodboardCollectionGrid
        boards={boards}
        onPressBoard={onPressBoard}
      />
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
