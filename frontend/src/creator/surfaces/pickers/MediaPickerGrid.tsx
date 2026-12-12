/**
 * MediaPickerGrid — the media grid content area of the picker sheet.
 *
 * Owns the four content branches: the loading skeleton, the unreadable-library
 * state, the empty state, and the populated grid (limited-access banner, ordered
 * selection preview rail, virtualized FlashList with camera hero header).
 *
 * Extracted from MediaPicker.tsx (pure move — no behavior change). The one
 * exception: the grid used to render a spinner of its own and nothing when a
 * page failed, and its empty branch was the only non-loading branch, so a
 * library that could not be read was described as a camera-permission problem.
 * Both are corrected here; the states themselves are decided by MediaPicker.
 */
import React from 'react';
import {
  ListPrefetch } from '../../../constants/listPrefetch';
import {
  View,
  Text,
  ScrollView,
  type ImageStyle,
} from 'react-native';
import { Image } from 'expo-image';
import {
  FlashList,
  ListRenderItem } from '@shopify/flash-list';
import { AppIcon } from '../../../components/common/AppIcon';
import {
  IconGrammar,
  Control, HitSlop } from '../../../theme/designTokens';
import {
  type ThemeColors } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { PICKER_GRID_COLUMNS as GRID_COLUMNS, createStyles } from './pickerShared';
import { MediaPickerSkeleton } from './MediaPickerStates';
import type { MediaAsset } from './mediaPickerTypes';
import { IconSize } from '../../../theme/iconTokens';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import {
  ListPaginationFooter,
  type ListPaginationFooterState } from '../../../components/ListPaginationFooter';
import { MAX_FONT_SCALE } from '../../../theme/typography.v2';

export function MediaPickerGrid({
  isLoading,
  loadError,
  onRetryLoad,
  isEmpty,
  isLimitedAccess,
  onManageLimitedAccess,
  selectedIds,
  assets,
  onToggleSelect,
  onTakePhoto,
  gridData,
  renderItem,
  onEndReached,
  onRefresh,
  isRefreshing,
  paginationState,
  onRetryPage,
  header,
  colors,
  styles }: {
  isLoading: boolean;
  /** The library could not be read at all — not the same as having no media. */
  loadError: boolean;
  onRetryLoad: () => void;
  isEmpty: boolean;
  /** iOS 14+ / Android 14+ limited photo access — shows the banner. */
  isLimitedAccess: boolean;
  onManageLimitedAccess: () => void;
  /** Ordered selection ids — preserved as an array (tap order). */
  selectedIds: string[];
  /** Full asset list — the rail resolves thumbnails by id. */
  assets: MediaAsset[];
  onToggleSelect: (asset: MediaAsset) => void;
  onTakePhoto: () => void;
  gridData: MediaAsset[];
  renderItem: ListRenderItem<MediaAsset>;
  /** Omitted when the next page already failed — scrolling must not re-fire it. */
  onEndReached: (() => void) | undefined;
  onRefresh: () => void;
  isRefreshing: boolean;
  /** Null when the window is idle: nothing is on its way and nothing failed. */
  paginationState: ListPaginationFooterState | null;
  onRetryPage: () => void;
  /** ListHeaderComponent — the full-width camera hero. */
  header: React.ReactElement;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
}) {
  const { t } = useAppTranslation('creator');
  if (isLoading) {
    return <MediaPickerSkeleton colors={colors} styles={styles} />;
  }

  if (loadError) {
    // A library this picker could not read is not a library with nothing in it,
    // and it is not a permission problem either — permission was granted, the
    // read failed. Saying so is what keeps "Try again" meaningful here.
    return (
      <View style={styles.mediaEmptyState}>
        <Text
          style={[styles.mediaEmptyTitle, { color: colors.textPrimary }]}
          maxFontSizeMultiplier={MAX_FONT_SCALE.content}
        >
          {t('stickers.media.loadFailedTitle')}
        </Text>
        <Text
          style={[styles.mediaEmptySubtitle, { color: colors.textSecondary }]}
          maxFontSizeMultiplier={MAX_FONT_SCALE.content}
        >
          {t('stickers.media.loadFailedBody')}
        </Text>
        <AnimatedPressable
          onPress={onRetryLoad}
          accessibilityLabel={t('stickers.media.loadFailedRetryA11y')}
          accessibilityHint={t('stickers.media.loadFailedRetryHint')}
          accessibilityRole="button"
        >
          <Text
            style={[styles.mediaEmptyLink, { color: colors.brand }]}
            maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
          >
            {t('stickers.media.loadFailedRetry')}
          </Text>
        </AnimatedPressable>
      </View>
    );
  }

  if (isEmpty) {
    return (
      <View style={styles.mediaEmptyState}>
        <Text
          style={[styles.mediaEmptyTitle, { color: colors.textPrimary }]}
          maxFontSizeMultiplier={MAX_FONT_SCALE.content}
        >
          {t('stickers.media.cameraAccessTitle')}
        </Text>
        <Text
          style={[styles.mediaEmptySubtitle, { color: colors.textSecondary }]}
          maxFontSizeMultiplier={MAX_FONT_SCALE.content}
        >
          {t('stickers.media.cameraAccessMessage')}
        </Text>
        <AnimatedPressable
          onPress={onTakePhoto}
          
          accessibilityLabel={t('stickers.media.openCameraA11y')}
          accessibilityHint={t('stickers.media.cameraHint')}
          accessibilityRole="button"
        >
          <Text
            style={[styles.mediaEmptyLink, { color: colors.brand }]}
            maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
          >
            {t('stickers.media.openCamera')}
          </Text>
        </AnimatedPressable>
      </View>
    );
  }

  return (
    <>
      {/* Limited-access banner (iOS 14+ / Android 14+) */}
      {isLimitedAccess && (
        <AnimatedPressable
          style={[styles.limitedAccessBanner, { borderColor: colors.border }]}
          onPress={onManageLimitedAccess}
          accessibilityLabel={t('stickers.media.limitedAccessA11y')}
          accessibilityHint={t('stickers.media.limitedAccessHint')}
          accessibilityRole="button"
        >
          <AppIcon concept="image" size={IconGrammar.metadata} color="textSecondary" opticalCenter={true} accessible={false} />
          <Text style={[styles.limitedAccessText, { color: colors.textSecondary }]}>
            {t('stickers.media.limitedAccessText')}
          </Text>
          <AppIcon concept="chevron-right" size="sm" color="textMuted" decorative />
        </AnimatedPressable>
      )}

      {/* Selection preview rail — ordered thumbnails with order badge + remove */}
      {selectedIds.length > 0 && (
        <View style={styles.selectionPreviewRail}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.selectionPreviewScroll}
          >
            {selectedIds.map((id, index) => {
              const asset = assets.find((a) => a.id === id);
              if (!asset) return null;
              const isMostRecent = index === selectedIds.length - 1;
              return (
                <View
                  key={id}
                  style={[styles.selectionPreviewItem, isMostRecent && styles.selectionPreviewItemSelected]}
                >
                  <Image
                    source={{ uri: asset.uri }}
                    style={styles.selectionPreviewThumb as ImageStyle}
                    contentFit="cover"
                  />
                  <View style={[styles.selectionPreviewOrder, { backgroundColor: colors.brand }]}>
                    <Text style={[styles.selectionPreviewOrderText, { color: colors.textInverse }]}>
                      {index + 1}
                    </Text>
                  </View>
                  <AnimatedPressable
                    style={[styles.selectionPreviewRemove, { backgroundColor: colors.dangerSubtle }]}
                    onPress={() => onToggleSelect(asset)}
                    hitSlop={HitSlop.around(IconSize.micro)}
                    accessibilityLabel={t('stickers.media.removeSelectionA11y', { type: asset.mediaType, index: index + 1 })}
                    accessibilityHint={t('stickers.media.removeSelectionHint')}
                    accessibilityRole="button"
                  >
                    <AppIcon concept="close" size="micro" color="dangerText" decorative />
                  </AnimatedPressable>
                </View>
              );
            })}
          </ScrollView>
        </View>
      )}

      {/* Full grid via FlashList for virtualization */}
      <FlashList
        data={gridData}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        numColumns={GRID_COLUMNS}
        contentContainerStyle={styles.mediaGridContent}
        ListHeaderComponent={header}
        onEndReached={paginationState === 'error' ? undefined : onEndReached}
        onEndReachedThreshold={ListPrefetch.feed}
        onRefresh={onRefresh}
        refreshing={isRefreshing}
        ListFooterComponent={paginationState ? (
          <ListPaginationFooter
            state={paginationState}
            labels={{
              loading: t('stickers.media.pagination.loadingMore'),
              failed: t('stickers.media.pagination.loadMoreFailed'),
              retry: t('stickers.media.pagination.retry'),
              end: t('stickers.media.pagination.end'),
            }}
            onRetry={onRetryPage}
          />
        ) : null}
      />
    </>
  );
}
