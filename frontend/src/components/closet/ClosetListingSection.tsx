import React from 'react';
import { EmptyState } from '../EmptyState';
import { FlagshipEmptyGraphic } from '../flagship';
import { ClosetMediaMosaic } from './ClosetMediaMosaic';
import { ClosetMosaicSkeleton } from './ClosetSkeletons';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { Listing } from '../../domain';

interface ClosetListingSectionProps {
  /** True while the first listings/saved-list sync is in flight. */
  showSkeleton: boolean;
  /** True when the saved-list hydrate failed — with an empty grid this is
   *  an error state, not a "nothing saved" state. */
  syncFailed?: boolean;
  /** Retry affordance for the failed-load empty state. */
  onRetry?: () => void;
  items: Listing[];
  onPressItem: (item: Listing) => void;
  /** Long-press a tile — opens the save-to-collection picker (saved only). */
  onItemLongPress?: (item: Listing) => void;
  onBrowse: () => void;
  /** 'saved' renders the bookmark mosaic + saved empty copy;
   *  'wishlist' renders the heart mosaic + wishlist empty copy. */
  variant: 'saved' | 'wishlist';
}

/**
 * Saved / Wishlist tab body — 3-column media mosaic with 3:4 portrait
 * thumbnails, media-first, over skeleton, error and empty states.
 */
export function ClosetListingSection({
  showSkeleton,
  syncFailed = false,
  onRetry,
  items,
  onPressItem,
  onItemLongPress,
  onBrowse,
  variant,
}: ClosetListingSectionProps) {
  const { t } = useAppTranslation('closet');
  if (showSkeleton) return <ClosetMosaicSkeleton />;
  if (items.length === 0) {
    if (syncFailed) {
      // Honest failure state — the user's saved items may exist server-side;
      // we simply could not load them. Never claim the list is empty.
      return (
        <EmptyState
          graphic={<FlagshipEmptyGraphic variant="bag" size={120} />}
          title={t('errors.loadFailedTitle')}
          subtitle={t('errors.loadFailedBody')}
          ctaLabel={t('common:buttons.retry')}
          onCtaPress={onRetry}
        />
      );
    }
    // Saved empty copy names the real affordance — the bookmark, not the
    // heart — and carries Depop's privacy reassurance ("Your saved items
    // can only be viewed by you", empty_state_saved_items_action).
    const subtitle =
      variant === 'saved'
        ? `${t('empty.savedBodyV2')} ${t('empty.savedPrivacy')}`
        : t('empty.wishlistBody');
    return (
      <EmptyState
        graphic={<FlagshipEmptyGraphic variant="bag" size={120} />}
        title={variant === 'saved' ? t('empty.savedTitle') : t('empty.wishlistTitle')}
        subtitle={subtitle}
        ctaLabel={t('common:buttons.browseAll')}
        onCtaPress={onBrowse}
      />
    );
  }
  return (
    <ClosetMediaMosaic
      items={items}
      onPressItem={onPressItem}
      onItemLongPress={variant === 'saved' ? onItemLongPress : undefined}
      showSaveButton={variant === 'saved'}
      showWishlistButton={variant === 'wishlist'}
    />
  );
}
