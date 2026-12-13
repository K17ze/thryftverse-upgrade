import React, { useCallback, useRef } from 'react';
import { View, Text, StyleSheet, Image, AccessibilityInfo } from 'react-native';
import { AppIcon } from '../../components/common/AppIcon';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  useAnimatedRef,
  useAnimatedScrollHandler,
  scrollTo,
  withTiming,
  runOnJS,
  type AnimatedRef,
  type SharedValue,
} from 'react-native-reanimated';
import { Space, FontFamily, Stroke, HitSlop, Radius } from '../../theme/designTokens';
import { IconSize } from '../../theme/iconTokens';
import { Motion } from '../../theme/motionTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { useHaptic } from '../../hooks/useHaptic';
import { useAppTheme } from '../../theme/ThemeContext';
import type { CreatorPage } from '../core/projectStore/composition';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// ── Poster Frame Tray ──────────────────────────────────────────────
// A compact horizontal filmstrip of 9:16 frame thumbnails that floats
// above the tool dock. Per doc 04:
//   - appears when document has >1 Poster page
//   - each frame thumbnail: 9:16 crop, video duration marker, active outline
//   - long-press for overflow (duplicate/delete/duration)
//   - collapsible to restore full-screen canvas
//
// Reorder grammar (Snapchat/IG): hold a thumb to lift it, drag to the
// target slot — neighbours shift live on the UI thread — release to
// commit a single reorderPages call. A hold that never moves still
// opens the frame overflow menu, so both gestures share the press.
//
// The tray is media-dominant: thumbnails are the primary visual, chrome
// (active outline, duration badge) recedes. Transparent background with
// a subtle bottom gradient scrim for legibility.

const THUMB_WIDTH = 36;
const THUMB_HEIGHT = 64; // 9:16 ratio
const THUMB_GAP = 6;
const STRIDE = THUMB_WIDTH + THUMB_GAP;
const DRAG_HOLD_MS = 300;
const MENU_HOLD_MS = 600;
/** Horizontal distance from either strip edge that starts auto-scrolling
 *  while a frame drag is held — the strip follows the finger like Snap's
 *  thumbnail container does, so reorder targets off-screen are reachable. */
const EDGE_SCROLL_INSET = 44;
const EDGE_SCROLL_MAX_STEP = 14;
/** Downward travel (px) that carries the dragged thumb onto the drop-to-delete
 *  target below the strip. Deliberately longer than a slot stride — deleting a
 *  frame is destructive, so the arm distance cannot be crossed by accident. */
const TRASH_ARM_DISTANCE = 72;

export interface FrameTrayProps {
  pages: CreatorPage[];
  activePageIndex: number;
  /** The document's chosen cover page (metadata.coverPageIndex) — the thumb
   *  that represents the poster in drafts, feeds and the published story
   *  carries a quiet cover mark. Null/absent = no explicit cover chosen. */
  coverPageIndex?: number | null;
  onSelectPage: (index: number) => void;
  onLongPressPage: (index: number) => void;
  onAddPage: () => void;
  onCollapse: () => void;
  bottomOffset: number;
  onReorderPage?: (from: number, to: number) => void;
  /** Drag-to-trash: dropping a thumb on the target below the strip deletes the
   *  frame. The store's removePage is guarded (last frame is a no-op) and the
   *  deletion lands in undo history like the overflow-menu delete. */
  onDeletePage?: (index: number) => void;
  onVideoBadgePress?: (index: number) => void;
  videoInfoFrameIndex?: number | null;
}

interface FrameThumbProps {
  index: number;
  pageCount: number;
  page: CreatorPage;
  isActive: boolean;
  /** This thumb is the document's chosen cover. */
  isCover: boolean;
  videoInfoOpen: boolean;
  dragFrom: SharedValue<number>;
  dragTarget: SharedValue<number>;
  dragX: SharedValue<number>;
  dragY: SharedValue<number>;
  dragMoved: SharedValue<number>;
  /** 1 while the dragged thumb is over the drop-to-delete target. */
  trashArmed: SharedValue<number>;
  /** Strip scroll offset at drag start — autoscroll drifts the finger's
   *  content position, so slot math must add the drift. */
  scrollStartX: SharedValue<number>;
  scrollX: SharedValue<number>;
  viewportW: SharedValue<number>;
  contentW: SharedValue<number>;
  scrollRef: AnimatedRef<Animated.ScrollView>;
  onSelect: (index: number) => void;
  onMenuPress: (index: number) => void;
  onAccessibleMenuPress: (index: number) => void;
  onDragStart: () => void;
  onDragMoved: () => void;
  onSlotChange: () => void;
  onTrashArmChange: (armed: boolean) => void;
  onDragCommit: (from: number, to: number) => void;
  onTrashDrop: (index: number) => void;
  onVideoBadgePress?: (index: number) => void;
}

function FrameThumb({
  index,
  pageCount,
  page,
  isActive,
  isCover,
  videoInfoOpen,
  dragFrom,
  dragTarget,
  dragX,
  dragY,
  dragMoved,
  trashArmed,
  scrollStartX,
  scrollX,
  viewportW,
  contentW,
  scrollRef,
  onSelect,
  onMenuPress,
  onAccessibleMenuPress,
  onDragStart,
  onDragMoved,
  onSlotChange,
  onTrashArmChange,
  onDragCommit,
  onTrashDrop,
  onVideoBadgePress }: FrameThumbProps) {
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const { colors } = useAppTheme();

  const mediaLayer = page.layers.find((l) => l.type === 'media');
  const isVideo = mediaLayer?.payload?.mediaType === 'video';
  const durationMs = page.durationMs ?? (mediaLayer?.payload?.videoDurationMs as number | undefined);

  const pan = Gesture.Pan()
    .activateAfterLongPress(DRAG_HOLD_MS)
    .onStart(() => {
      'worklet';
      dragFrom.value = index;
      dragTarget.value = index;
      dragX.value = 0;
      dragY.value = 0;
      dragMoved.value = 0;
      trashArmed.value = 0;
      scrollStartX.value = scrollX.value;
      runOnJS(onDragStart)();
    })
    .onChange((e) => {
      'worklet';
      dragX.value = e.translationX;
      dragY.value = e.translationY;
      // Any deliberate travel marks this hold as a reorder/delete gesture —
      // the overflow menu (600ms long-press) must not open mid-drag, even
      // before the first slot boundary or the trash arm line is crossed.
      if (dragMoved.value === 0 && Math.hypot(e.translationX, e.translationY) > 8) {
        dragMoved.value = 1;
        runOnJS(onDragMoved)();
      }
      // Drag below the strip → over the drop-to-delete target. One-way in,
      // but freely revocable by dragging back up before release.
      const armed = e.translationY > TRASH_ARM_DISTANCE ? 1 : 0;
      if (armed !== trashArmed.value) {
        trashArmed.value = armed;
        runOnJS(onTrashArmChange)(armed === 1);
      }
      // Edge autoscroll: while held near either strip edge the content
      // follows the finger (Snap thumbnail-container behaviour), making
      // off-screen slots reachable. Velocity scales with edge penetration.
      if (!armed && viewportW.value > 0) {
        if (e.absoluteX < EDGE_SCROLL_INSET) {
          const step = Math.ceil(((EDGE_SCROLL_INSET - e.absoluteX) / EDGE_SCROLL_INSET) * EDGE_SCROLL_MAX_STEP);
          scrollTo(scrollRef, Math.max(0, scrollX.value - step), 0, false);
        } else if (e.absoluteX > viewportW.value - EDGE_SCROLL_INSET) {
          const step = Math.ceil(((e.absoluteX - (viewportW.value - EDGE_SCROLL_INSET)) / EDGE_SCROLL_INSET) * EDGE_SCROLL_MAX_STEP);
          const maxX = Math.max(0, contentW.value - viewportW.value);
          scrollTo(scrollRef, Math.min(maxX, scrollX.value + step), 0, false);
        }
      }
      // Slot math must include how far the strip scrolled since the drag
      // started — translationX alone would land on the wrong slot after
      // an edge autoscroll moved the content under a stationary finger.
      const drift = scrollX.value - scrollStartX.value;
      const t = Math.max(0, Math.min(pageCount - 1, Math.round((index * STRIDE + e.translationX + drift) / STRIDE)));
      if (t !== dragTarget.value) {
        dragTarget.value = t;
        runOnJS(onSlotChange)();
      }
    })
    .onEnd(() => {
      'worklet';
      if (trashArmed.value === 1) {
        runOnJS(onTrashDrop)(index);
        return;
      }
      const target = dragTarget.value;
      runOnJS(onDragCommit)(index, target);
    })
    .onFinalize(() => {
      'worklet';
      dragFrom.value = -1;
      dragX.value = 0;
      dragY.value = 0;
      trashArmed.value = 0;
    });

  const longPress = Gesture.LongPress()
    .minDuration(MENU_HOLD_MS)
    .onStart(() => {
      'worklet';
      runOnJS(onMenuPress)(index);
    });

  const gesture = Gesture.Simultaneous(pan, longPress);

  const animStyle = useAnimatedStyle(() => {
    'worklet';
    const f = dragFrom.value;
    if (f === -1) {
      return { transform: [{ translateX: 0 }, { scale: 1 }], zIndex: 0, opacity: 1 };
    }
    if (f === index) {
      // The lifted thumb follows the finger on both axes — downward travel
      // is how it reaches the drop-to-delete target below the strip. Armed:
      // shrink + fade so it reads as leaving the document, not reordering.
      const armed = trashArmed.value === 1;
      return {
        transform: [
          { translateX: dragX.value },
          { translateY: dragY.value },
          { scale: armed ? 0.82 : 1.08 },
        ],
        zIndex: 20,
        opacity: armed ? 0.55 : 1,
      };
    }
    const t = dragTarget.value;
    const shift = f < t
      ? (index > f && index <= t ? -STRIDE : 0)
      : (index >= t && index < f ? STRIDE : 0);
    return {
      // Rail re-flow during drag — same action as the composer rail's
      // re-rank, so it runs at the same named rung (PosterComposer uses
      // railSwap for this exact shift).
      transform: [{ translateX: withTiming(shift, { duration: Motion.duration.railSwap }) }, { scale: 1 }],
      zIndex: 0,
      opacity: 1 };
  });

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={[styles.thumbTarget, animStyle]}>
        <AnimatedPressable
          onPress={() => onSelect(index)}

          accessibilityLabel={isCover
            ? t('frameTray.frameCoverA11y', { index: index + 1 })
            : (isActive
              ? t('frameTray.frameA11yActive', { index: index + 1 })
              : t('frameTray.frameA11y', { index: index + 1 }))}
          accessibilityHint={t('frameTray.thumbHint')}
          accessibilityRole="button"
          accessibilityState={{ selected: isActive }}
          accessibilityActions={[{ name: 'frameOptions', label: t('frameTray.optionsAction') }]}
          onAccessibilityAction={(event) => {
            if (event.nativeEvent.actionName === 'frameOptions') onAccessibleMenuPress(index);
          }}
        >
          <View
            style={[
              styles.thumb,
              { backgroundColor: colors.surfaceAlt },
              isActive && { borderColor: colors.brand, borderWidth: 2 },
            ]}
          >
            {mediaLayer?.payload?.mediaUri ? (
              <Image
                source={{ uri: mediaLayer.payload.mediaUri }}
                style={styles.thumbImage}
                resizeMode="cover"
              />
            ) : (
              <View style={styles.thumbPlaceholder}>
                <AppIcon concept="image" size="sm" color="scrimTextSecondary" decorative />
              </View>
            )}
            {/* Cover mark — the frame that represents the poster. One quiet
                glyph on a scrim; the active outline and duration badge keep
                their own corners, so this never stacks chrome on chrome. */}
            {isCover && (
              <View
                style={[styles.coverMark, { backgroundColor: colors.mediaOverlayScrim }]}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                <AppIcon concept="star" size="micro" color="scrimTextPrimary" decorative />
              </View>
            )}
            {/* Video duration marker — tappable to show trim info */}
            {isVideo && durationMs != null && (
              <AnimatedPressable
                style={[styles.durationBadge, { backgroundColor: colors.mediaOverlayScrim }]}
                onPress={(e) => {
                  e.stopPropagation();
                  haptic.light();
                  onVideoBadgePress?.(index);
                }}
                accessibilityLabel={t('frameTray.videoBadgeA11y', { index: index + 1, seconds: Math.ceil(durationMs / 1000) })}
                accessibilityHint={videoInfoOpen ? t('frameTray.trimHideHint') : t('frameTray.trimShowHint')}
                accessibilityRole="button"
                accessibilityState={{ expanded: videoInfoOpen }}
                hitSlop={{ top: HitSlop.around(8), bottom: HitSlop.around(8), left: 4, right: 4 }}
              >
                <AppIcon name="play" variant="filled" size="micro" color="scrimTextPrimary" decorative />
                <Text style={[styles.durationText, { color: colors.scrimTextPrimary }]}>
                  {Math.ceil(durationMs / 1000)}s
                </Text>
              </AnimatedPressable>
            )}
          </View>
          {/* Frame number — subtle, below thumbnail */}
          <Text style={[
            styles.thumbLabel,
            { color: isActive ? colors.scrimTextPrimary : colors.scrimTextSecondary },
            isActive && styles.thumbLabelActive,
          ]}>
            {index + 1}
          </Text>
        </AnimatedPressable>
      </Animated.View>
    </GestureDetector>
  );
}

export function FrameTray({
  pages,
  activePageIndex,
  coverPageIndex,
  onSelectPage,
  onLongPressPage,
  onAddPage,
  onCollapse,
  bottomOffset,
  onReorderPage,
  onDeletePage,
  onVideoBadgePress,
  videoInfoFrameIndex }: FrameTrayProps) {
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const { colors } = useAppTheme();

  const dragFrom = useSharedValue(-1);
  const dragTarget = useSharedValue(-1);
  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);
  const dragMoved = useSharedValue(0);
  const dragMovedRef = useRef(false);
  const menuOpenRef = useRef(false);

  // ── Strip scroll state (UI thread) ────────────────────────────────
  // The strip is an animated scroll view so the drag worklet can autoscroll
  // it at the edges without a JS round-trip per frame.
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const scrollX = useSharedValue(0);
  const scrollStartX = useSharedValue(0);
  const viewportW = useSharedValue(0);
  const contentW = useSharedValue(0);
  const viewportWRef = useRef(0);
  const contentWRef = useRef(0);
  const onStripScroll = useAnimatedScrollHandler({
    onScroll: (e) => { scrollX.value = e.contentOffset.x; },
  });

  // ── Drop-to-delete target state ───────────────────────────────────
  // dragFrom !== -1 shows the target; trashArmed lights it.
  const trashArmed = useSharedValue(0);

  const handleSelect = useCallback((index: number) => {
    if (index === activePageIndex) {
      haptic.light();
      onCollapse();
      return;
    }
    haptic.light();
    onSelectPage(index);
  }, [activePageIndex, haptic, onSelectPage, onCollapse]);

  const handleDragStart = useCallback(() => {
    menuOpenRef.current = false;
    dragMovedRef.current = false;
    haptic.medium();
  }, [haptic]);

  const handleDragMoved = useCallback(() => {
    dragMovedRef.current = true;
    haptic.light();
  }, [haptic]);

  const handleSlotChange = useCallback(() => {
    haptic.selection();
  }, [haptic]);

  const handleMenuPress = useCallback((index: number) => {
    if (dragMovedRef.current) return;
    menuOpenRef.current = true;
    haptic.medium();
    onLongPressPage(index);
  }, [haptic, onLongPressPage]);

  // An assistive action must not depend on the state of a previous drag.
  const handleAccessibleMenuPress = useCallback((index: number) => {
    haptic.medium();
    onLongPressPage(index);
  }, [haptic, onLongPressPage]);

  const handleDragCommit = useCallback((from: number, to: number) => {
    const moved = dragMovedRef.current;
    dragMovedRef.current = false;
    if (menuOpenRef.current || !moved || from === to || !onReorderPage) return;
    haptic.medium();
    onReorderPage(from, to);
    AccessibilityInfo.announceForAccessibility(t('frameTray.movedAnnounce', { position: to + 1 }));
  }, [haptic, onReorderPage, t]);

  const handleTrashArmChange = useCallback((armed: boolean) => {
    // Entering the delete target is the "you're about to delete" edge —
    // same warning haptic the canvas TrashZone entry fires.
    if (armed) haptic.medium();
  }, [haptic]);

  const handleTrashDrop = useCallback((index: number) => {
    dragMovedRef.current = false;
    if (menuOpenRef.current || !onDeletePage) return;
    haptic.medium();
    onDeletePage(index);
    AccessibilityInfo.announceForAccessibility(t('frameTray.deletedAnnounce', { index: index + 1 }));
  }, [haptic, onDeletePage, t]);

  // Selection made elsewhere (page dots, canvas swipe, overflow actions)
  // recentres the strip on the active frame — the tray follows the canvas,
  // not the other way round.
  React.useEffect(() => {
    const vw = viewportWRef.current;
    if (vw <= 0) return;
    const x = Math.max(
      0,
      Math.min(
        Math.max(0, contentWRef.current - vw),
        activePageIndex * STRIDE - (vw - THUMB_WIDTH) / 2,
      ),
    );
    scrollRef.current?.scrollTo({ x, animated: true });
  }, [activePageIndex, scrollRef]);

  const trashTargetStyle = useAnimatedStyle(() => {
    'worklet';
    const dragging = dragFrom.value !== -1;
    const armed = trashArmed.value === 1;
    return {
      // Drag-arm chrome: a press-gated state change, not a layout move —
      // the pressRelease rung (SelectionHandles uses it for the same
      // arm/disarm feedback).
      opacity: withTiming(dragging ? 1 : 0, { duration: Motion.duration.pressRelease }),
      transform: [{ scale: withTiming(armed ? 1.18 : 1, { duration: Motion.duration.pressRelease }) }],
    };
  });

  const trashBandStyle = useAnimatedStyle(() => {
    'worklet';
    return {
      opacity: withTiming(trashArmed.value === 1 ? 1 : 0.6, { duration: Motion.duration.pressRelease }),
    };
  });

  return (
    <View style={[styles.container, { bottom: bottomOffset }]} pointerEvents="box-none">
      <Animated.ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        pointerEvents="box-none"
        accessibilityLabel={t('frameTray.stripA11y')}
        accessibilityHint={t('frameTray.stripHint')}
        onScroll={onStripScroll}
        scrollEventThrottle={16}
        onLayout={(e) => {
          viewportW.value = e.nativeEvent.layout.width;
          viewportWRef.current = e.nativeEvent.layout.width;
        }}
        onContentSizeChange={(w) => {
          contentW.value = w;
          contentWRef.current = w;
        }}
      >
        {pages.map((page, i) => (
          <FrameThumb
            key={page.id}
            index={i}
            pageCount={pages.length}
            page={page}
            isActive={i === activePageIndex}
            isCover={coverPageIndex === i}
            videoInfoOpen={videoInfoFrameIndex === i}
            dragFrom={dragFrom}
            dragTarget={dragTarget}
            dragX={dragX}
            dragY={dragY}
            dragMoved={dragMoved}
            trashArmed={trashArmed}
            scrollStartX={scrollStartX}
            scrollX={scrollX}
            viewportW={viewportW}
            contentW={contentW}
            scrollRef={scrollRef}
            onSelect={handleSelect}
            onMenuPress={handleMenuPress}
            onAccessibleMenuPress={handleAccessibleMenuPress}
            onDragStart={handleDragStart}
            onDragMoved={handleDragMoved}
            onSlotChange={handleSlotChange}
            onTrashArmChange={handleTrashArmChange}
            onDragCommit={handleDragCommit}
            onTrashDrop={handleTrashDrop}
            onVideoBadgePress={onVideoBadgePress}
          />
        ))}

        {/* Add frame button */}
        {pages.length < 10 && (
          <AnimatedPressable
            style={[styles.addBtn, { borderColor: colors.scrimTextTertiary }]}
            onPress={() => { haptic.light(); onAddPage(); }}
            hitSlop={HitSlop.around(IconSize.standard)}
            accessibilityLabel={t('frameTray.addA11y')}
            accessibilityHint={t('frameTray.addHint')}
            accessibilityRole="button"
          >
            <AppIcon concept="add" size="standard" color="scrimTextSecondary" decorative />
          </AnimatedPressable>
        )}
      </Animated.ScrollView>

      {/* Drop-to-delete target — appears only while a frame is dragged,
          same grammar as the canvas TrashZone: dim until the thumb enters,
          then solid danger. pointerEvents none so it never eats the pan. */}
      <Animated.View style={[styles.trashTarget, trashTargetStyle]} pointerEvents="none">
        <Animated.View style={[styles.trashBand, trashBandStyle, { backgroundColor: colors.dangerSubtle }]}>
          <AppIcon concept="delete" size="compact" color="dangerText" decorative />
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 96 },
  scrollContent: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: THUMB_GAP,
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs },
  thumbTarget: {
    alignItems: 'center',
    gap: Space.xxs },
  thumb: {
    width: THUMB_WIDTH,
    height: THUMB_HEIGHT,
    borderRadius: RadiusRoleValue.compactControl,
    overflow: 'hidden' },
  thumbImage: {
    width: '100%',
    height: '100%' },
  thumbPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center' },
  durationBadge: {
    position: 'absolute',
    bottom: 2,
    left: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs,
    paddingHorizontal: Space.xs,
    paddingVertical: Space.xxs,
    borderRadius: RadiusRoleValue.compactControl },
  coverMark: {
    position: 'absolute',
    top: 2,
    right: 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RadiusRoleValue.compactControl },
  durationText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.medium },
  thumbLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.medium },
  thumbLabelActive: {
    fontFamily: FontFamily.semibold },
  addBtn: {
    width: THUMB_WIDTH,
    height: THUMB_HEIGHT,
    borderRadius: RadiusRoleValue.compactControl,
    borderWidth: Stroke.standard,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center' },
  // Sits in the chrome gap below the strip — close enough that a short
  // downward drag lands on it, far enough that passing touches never arm it.
  trashTarget: {
    position: 'absolute',
    alignSelf: 'center',
    bottom: -52 },
  trashBand: {
    width: 34,
    height: 34,
    // 34px round drop target — the fixed-circle idiom, not a half-width magic.
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center' } });
