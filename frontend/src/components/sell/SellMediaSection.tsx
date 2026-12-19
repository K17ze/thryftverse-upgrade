import React from 'react';
import { View, Text, type LayoutChangeEvent } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTheme } from '../../theme/ThemeContext';
import { EmptyState } from '../EmptyState';
import { ListingMediaStudio } from '../listing/ListingMediaStudio';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { ListingMediaDraftItem, MediaEditResult } from '../../utils/mediaUploadAsset';
import type { UploadQueueItem } from '../../services/mediaUploadQueue';
import { countLowResolutionPhotos } from './photoQualityCoaching';
import { sellFormStyles as styles } from './sellFormStyles';

/** The "Min N photos recommended" threshold the photoTips copy states —
 *  the hint hides at-or-above it (the guidance has done its job). */
export const SELL_PHOTO_TIPS_RECOMMENDED = 3;

interface SellMediaSectionProps {
  /** "Draft restored" one-line hint — a restored draft with media but no
   *  title yet (screen computes; section stays a pure renderer). */
  showDraftHint: boolean;
  items: ListingMediaDraftItem[];
  queueItems: UploadQueueItem[];
  maxCount: number;
  /** Server-stated photo-quality coaching floor (short side, px) —
   *  `ListingMediaSpec.coachingMinImageShortSide`. The verdict line renders
   *  only from real measured dimensions against this floor; a non-positive
   *  floor renders nothing (fail-closed). */
  photoQualityFloor: number;
  errorText?: string;
  isOffline: boolean;
  onPickFromLibrary: () => void;
  onPickFromCamera: () => void;
  onReorder: (newOrderedIds: string[]) => void;
  onRemoveItem: (itemId: string) => void;
  onRetryItem: (itemId: string) => void;
  onTransformItem: (itemId: string, edit: MediaEditResult) => void;
  /** Layout tracker for the scroll-to-first-error 'media' target. */
  onSectionLayout?: (e: LayoutChangeEvent) => void;
}

/**
 * The media block — the dominant first-viewport object in Depop's listing
 * grammar (media → description → pills → price → shipping). The empty
 * state is the primary action; once items exist the studio owns add,
 * reorder, remove, retry and transform.
 */
export function SellMediaSection({
  showDraftHint,
  items,
  queueItems,
  maxCount,
  photoQualityFloor,
  errorText,
  isOffline,
  onPickFromLibrary,
  onPickFromCamera,
  onReorder,
  onRemoveItem,
  onRetryItem,
  onTransformItem,
  onSectionLayout,
}: SellMediaSectionProps) {
  const { colors } = useAppTheme();
  // photoTips lives in the namespaced catalogue (listing.create.*) — the
  // flat table never carried these keys, which is why they sat dead.
  const { t: tListing } = useAppTranslation('listing');

  // Server-stated quality coaching — the count of photos whose REAL measured
  // short side (server-confirmed geometry when present, picker-measured
  // otherwise) falls under the floor. Fail-closed: unmeasured photos are
  // never counted, so zero measured facts renders no line at all.
  const lowResolutionCount = countLowResolutionPhotos(items, queueItems, photoQualityFloor);
  return (
    <View onLayout={onSectionLayout} collapsable={false}>
      {/* Draft-restored hint — confirms previous work is back without being
          intrusive; auto-hides once the user starts editing. */}
      {showDraftHint ? (
        <View style={styles.draftHintRow}>
          <AppIcon name="document" size={IconSize.sm} color="brand" opticalCenter accessible={false} />
          <Text style={[styles.draftHintText, { color: colors.textSecondary }]}>
            {tListing('create.draftRestored')}
          </Text>
        </View>
      ) : null}

      {/* Photo-guidance hint — eBay's "min N photos" coaching (R3§3).
          Rendered only while the seller has started but not yet reached
          the recommended count; the keys were already in the catalogue
          but never rendered (R5#3 dead keys). */}
      {items.length > 0 && items.length < SELL_PHOTO_TIPS_RECOMMENDED ? (
        <View style={styles.draftHintRow} testID="sell-photo-tips">
          <AppIcon name="camera" size={IconSize.sm} color="brand" opticalCenter accessible={false} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.draftHintText, { color: colors.textSecondary }]}>
              {`${tListing('create.photoTips')} — ${tListing('create.photoTipsMin')}`}
            </Text>
            <Text style={[styles.draftHintText, { color: colors.textMuted }]}>
              {[
                tListing('create.photoTipLighting'),
                tListing('create.photoTipAngles'),
                tListing('create.photoTipBackground'),
              ].join(' · ')}
            </Text>
          </View>
        </View>
      ) : null}

      {/* Low-resolution note — the quiet per-photo verdict. Rendered only
          when real measured dimensions cross the server-stated floor: one
          muted warning line in the existing hint grammar, never a score,
          never blocking. Unmeasured photos produce no verdict (fail-closed). */}
      {lowResolutionCount > 0 ? (
        <View style={styles.draftHintRow} testID="sell-photo-low-resolution">
          <AppIcon name="alert-circle" size={IconSize.sm} color="warningText" opticalCenter accessible={false} />
          <Text style={[styles.draftHintText, { color: colors.warningText }]}>
            {tListing('create.photoLowResolution', {
              count: lowResolutionCount,
              floor: photoQualityFloor,
            })}
          </Text>
        </View>
      ) : null}

      {items.length === 0 ? (
        <EmptyState
          icon="camera"
          title={tListing('create.addPhotosTitle')}
          subtitle={tListing('create.addPhotosSubtitle')}
          ctaLabel={tListing('create.uploadFromLibrary')}
          onCtaPress={onPickFromLibrary}
          secondaryCtaLabel={tListing('create.takePhoto')}
          onSecondaryCtaPress={onPickFromCamera}
        />
      ) : (
        <ListingMediaStudio
          items={items}
          queueItems={queueItems}
          maxCount={maxCount}
          errorText={errorText}
          onPickFromLibrary={onPickFromLibrary}
          onPickFromCamera={onPickFromCamera}
          onReorder={onReorder}
          onRemoveItem={onRemoveItem}
          onRetryItem={onRetryItem}
          onTransformItem={onTransformItem}
          isOffline={isOffline}
        />
      )}
    </View>
  );
}
