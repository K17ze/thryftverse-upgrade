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
import { listingPhotoGuidance } from './photoGuidance';
import { sellFormStyles as styles } from './sellFormStyles';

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
  /** Server-stated recommended photo count —
   *  `ListingMediaSpec.recommendedPhotoCount`. The count rule's threshold;
   *  the guidance copy states this number, so the seller reads the number
   *  the API states (wave 92 item 4). */
  recommendedPhotoCount: number;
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
 *
 * The photo guidance is the ordered server-stated set from
 * `listingPhotoGuidance` — count guidance while the draft is below the
 * recommended minimum, then the resolution verdict over real measured
 * dimensions. The studio below owns the maximum-count rule (its "N of M"
 * counter and limit line already state the policy's own number).
 */
export function SellMediaSection({
  showDraftHint,
  items,
  queueItems,
  maxCount,
  photoQualityFloor,
  recommendedPhotoCount,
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

  // The ordered, server-stated guidance set for this draft. Every rule's
  // number comes from the policy; every verdict from real measured facts.
  // Fail-closed throughout: no measured facts render no line.
  const guidance = listingPhotoGuidance({
    coachingFloorPx: photoQualityFloor,
    recommendedPhotoCount,
    items,
    queueItems,
  });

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

      {/* The ordered guidance set — eBay's per-facet coaching (R3§3), each
          rule rendered in the existing hint grammar. Count first (the
          seller has started but not reached the server-stated recommendation),
          then the resolution verdict (real measured dimensions under the
          server-stated floor — never a score, never blocking). */}
      {guidance.activeRules.map((rule) =>
        rule.facet === 'count' ? (
          <View key="photo-count-guidance" style={styles.draftHintRow} testID="sell-photo-tips">
            <AppIcon name="camera" size={IconSize.sm} color="brand" opticalCenter accessible={false} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.draftHintText, { color: colors.textSecondary }]}>
                {`${tListing('create.photoTips')} — ${tListing('create.photoTipsMin', { count: rule.recommendedPhotoCount })}`}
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
        ) : (
          <View key="photo-resolution-guidance" style={styles.draftHintRow} testID="sell-photo-low-resolution">
            <AppIcon name="alert-circle" size={IconSize.sm} color="warningText" opticalCenter accessible={false} />
            <Text style={[styles.draftHintText, { color: colors.warningText }]}>
              {tListing('create.photoLowResolution', {
                count: rule.lowCount,
                floor: rule.floorPx,
              })}
            </Text>
          </View>
        ),
      )}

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
