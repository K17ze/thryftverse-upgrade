import React from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { MediaPreview } from '../MediaPreview';
import { useAppTheme } from '../../theme/ThemeContext';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { TypographyV2 } from '../../theme/typography.v2';
import type { DiscoveryPhoto } from '../../presentation/discoveryGallery';
import { Radius, Space } from '../../theme/designTokens';
import { Motion } from '../../theme/motionTokens';
import { preloadCriticalImages } from '../../utils/imagePreloader';
import { resolveCachedImageSourceUri } from '../CachedImage';

type Media = DiscoveryPhoto;
interface Props {
  media: Media[]; width: number; height: number; title: string;
  /** Identifies the inspected photo so detail can preserve the selection. */
  onOpen: (mediaUri?: string) => void;
  onLongPress?: () => void;
  onCoverLoad?: (event: { source: { width: number; height: number } }) => void;
}

/** The caller keys this pager by listing/media sequence and width for recycling. */
export function DiscoveryMediaPager({ media, width, height, title, onOpen, onLongPress, onCoverLoad }: Props) {
  const { colors } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const [page, setPage] = React.useState(0);
  const openAtCurrent = React.useCallback(() => onOpen(media[page]?.uri), [onOpen, media, page]);
  const ref = React.useRef<FlatList<Media>>(null);
  const viewabilityConfig = React.useRef({ itemVisiblePercentThreshold: 90 }).current;
  const onViewableItemsChanged = React.useRef(({ viewableItems }: { viewableItems: Array<{ index: number | null; isViewable: boolean }> }) => {
    const visible = viewableItems.find((item) => item.isViewable && item.index != null);
    if (visible?.index != null) setPage(visible.index);
  }).current;
  // Warm only the next two gallery frames, using the same sized derivative
  // URI as CachedImage. This makes a quick horizontal swipe feel immediate
  // without fetching an entire seller gallery or downloading full originals.
  // The shared preloader also backs off on metered connections.
  React.useEffect(() => {
    const nextUris = media.slice(page + 1, page + 3).map((photo) =>
      resolveCachedImageSourceUri(photo.uri, {
        downscaleWidth: width,
        derivatives: photo.derivatives,
        mediaKind: photo.kind,
      }),
    );
    if (nextUris.length) {
      void preloadCriticalImages(nextUris, { priority: 'low', maxConcurrent: 2, cachePolicy: 'disk' });
    }
  }, [media, page, width]);
  const changePage = (next: number) => {
    const index = Math.max(0, Math.min(media.length - 1, next));
    if (index === page) return;
    ref.current?.scrollToIndex({ index, animated: !reducedMotion });
    setPage(index);
  };

  return (
    <View style={{ width, height }}>
      <FlatList ref={ref} data={media} horizontal pagingEnabled directionalLockEnabled
        showsHorizontalScrollIndicator={false} nestedScrollEnabled
        initialNumToRender={1} maxToRenderPerBatch={2} windowSize={3}
        keyExtractor={(item) => item.uri}
        getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
        viewabilityConfig={viewabilityConfig} onViewableItemsChanged={onViewableItemsChanged}
        accessible onAccessibilityTap={openAtCurrent}
        accessibilityRole="adjustable" accessibilityLabel={`${title}, photo ${page + 1} of ${media.length}`}
        accessibilityHint="Swipe to inspect photos. Activate to open item details."
        accessibilityValue={{ min: 1, max: media.length, now: page + 1 }}
        accessibilityActions={[{ name: 'increment', label: 'Next photo' }, { name: 'decrement', label: 'Previous photo' },
          { name: 'activate', label: 'Open item details' },
          ...(onLongPress ? [{ name: 'longpress' as const, label: 'Listing actions' }] : [])]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'activate') openAtCurrent();
          if (event.nativeEvent.actionName === 'increment') changePage(page + 1);
          if (event.nativeEvent.actionName === 'decrement') changePage(page - 1);
          if (event.nativeEvent.actionName === 'longpress') onLongPress?.();
        }}
        onScrollToIndexFailed={({ index }) => ref.current?.scrollToOffset({ offset: width * index, animated: false })}
        renderItem={({ item, index }) => (
          <Pressable style={({ pressed }) => [{ width, height }, pressed && styles.pressed]} accessible={false}
            onPress={(event) => { event.stopPropagation(); onOpen(item.uri); }}
            onLongPress={onLongPress ? (event) => { event.stopPropagation(); onLongPress(); } : undefined}
            delayLongPress={Motion.gestures.longPressMs}>
            <MediaPreview uri={item.uri} mediaKind={item.kind} blurhash={item.blurhash}
              posterUri={item.blurhash ? undefined : item.lqip}
              derivatives={item.derivatives} focalPoint={item.focalPoint}
              style={{ width, height }} contentFit="contain" downscaleWidth={width}
              isVisible={Math.abs(index - page) <= 1} shouldPlay={false}
              onLoad={index === 0 ? onCoverLoad : undefined} />
          </Pressable>
        )}
      />
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.counter, { backgroundColor: colors.mediaOverlayScrim }]}>
        <Text style={[styles.counterText, { color: colors.scrimTextPrimary }]}>{page + 1} / {media.length}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.96 },
  counter: { position: 'absolute', bottom: Space.sm, right: Space.sm, borderRadius: Radius.md, paddingHorizontal: Space.sm, paddingVertical: Space.xs },
  counterText: { fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight, fontVariant: ['tabular-nums'] },
});
