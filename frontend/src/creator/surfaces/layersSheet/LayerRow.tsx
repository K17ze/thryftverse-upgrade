/**
 * LayerRow — a single layer row for CreatorLayersSheet: thumbnail,
 * name, visibility/overflow/drag actions in normal mode and reorder
 * chevrons in reorder mode. Extracted verbatim from
 * CreatorLayersSheet.tsx.
 */
import React, { useCallback, useEffect, useMemo } from 'react';
import { View, Text, type ScrollView } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Reanimated, {
  useSharedValue,
  useFrameCallback,
  scrollTo,
  type AnimatedRef,
  useAnimatedStyle,
  withTiming,
  runOnJS,
  type SharedValue } from 'react-native-reanimated';
import { HitSlop, IconGrammar } from '../../../theme/designTokens';
import { AppIcon } from '../../../components/common/AppIcon';
import { CreatorGlyph, IONICONS_MATCH_STROKE } from '../../controls/CreatorGlyph';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { SwipeableRow } from '../../../components/SwipeableRow';
import { Motion } from '../../../theme/motionTokens';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { getLayerAccentColor } from '../../../components/poster/shared/layerAccents';
import { LAYER_GLYPHS, LAYER_ICONS, getLayerColor, getLayerDisplayName } from './layersSheetShared';
import { styles } from './layersSheetStyles';
import { IconSize } from '../../../theme/iconTokens';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

export interface LayerRowLayout { id: string; pageId: string; index: number; y: number; height: number }
export interface LayerStackDrag { id: string; fromIndex: number; toIndex: number; height: number }

interface LayerRowProps {
  layer: CreatorLayer;
  index: number;
  total: number;
  pageId: string;
  dragEnabled: boolean;
  rowLayouts: SharedValue<Record<string, LayerRowLayout>>;
  stackDrag: SharedValue<LayerStackDrag | null>;
  scrollRef: AnimatedRef<ScrollView>;
  scrollOffset: SharedValue<number>;
  viewportHeight: SharedValue<number>;
  contentHeight: SharedValue<number>;
  isSelected: boolean;
  isDragging: boolean;
  reorderMode: boolean;
  colors: ThemeColors;
  thumbSource: { uri: string } | null;
  reduceMotion: boolean;
  onLongPressRow: (id: string) => void;
  onSelect: (id: string) => void;
  onReorder: (id: string, dir: 'forward' | 'backward') => void;
  onVisibility: (id: string) => void;
  onQuickDelete: (id: string) => void;
  onQuickLock: (id: string) => void;
  onOverflow: (layer: CreatorLayer) => void;
  onDragStart: (id: string) => void;
  onDragFinish: () => void;
  onDrop: (pageId: string, id: string, frontIndex: number) => void;
}

export function LayerRow({
  layer,
  index,
  total,
  pageId,
  dragEnabled,
  rowLayouts,
  stackDrag,
  scrollRef,
  scrollOffset,
  viewportHeight,
  contentHeight,
  isSelected,
  isDragging,
  reorderMode,
  colors,
  thumbSource,
  reduceMotion,
  onLongPressRow,
  onSelect,
  onReorder,
  onVisibility,
  onQuickDelete,
  onQuickLock,
  onOverflow,
  onDragStart,
  onDragFinish,
  onDrop }: LayerRowProps) {
  const { t } = useAppTranslation('creator');
  const dragY = useSharedValue(0);
  const dragRows = useSharedValue<LayerRowLayout[]>([]);
  const dragCenter = useSharedValue(0);
  const dragging = useSharedValue(false);
  const startScroll = useSharedValue(0);
  const translation = useSharedValue(0);
  const updateDrag = useCallback((movement: number) => {
    'worklet';
    const rows = dragRows.value;
    const first = rows[0], last = rows[rows.length - 1];
    if (!first || !last) return;
    dragY.value = Math.max(first.y + first.height / 2 - dragCenter.value,
      Math.min(last.y + last.height / 2 - dragCenter.value, movement));
    const center = dragCenter.value + dragY.value;
    let target = index, closest = Number.POSITIVE_INFINITY;
    for (const row of rows) {
      const distance = Math.abs(row.y + row.height / 2 - center);
      if (distance < closest) { closest = distance; target = row.index; }
    }
    const currentDrag = stackDrag.value;
    if (currentDrag && currentDrag.toIndex !== target) stackDrag.value = { ...currentDrag, toIndex: target };
  }, [dragRows, dragY, dragCenter, index, stackDrag]);
  const edgeScrollFrame = useFrameCallback(frame => {
    if (!dragging.value || stackDrag.value?.id !== layer.id || viewportHeight.value <= 0) return;
    // Pointer position stays in viewport coordinates as the content scrolls.
    const pointer = dragCenter.value - startScroll.value + translation.value;
    const edge = Math.min(56, viewportHeight.value / 4);
    const velocity = pointer < edge ? -Math.min(1, (edge - pointer) / edge)
      : pointer > viewportHeight.value - edge ? Math.min(1, (pointer - viewportHeight.value + edge) / edge) : 0;
    if (velocity === 0) return;
    const next = Math.max(0, Math.min(Math.max(0, contentHeight.value - viewportHeight.value),
      scrollOffset.value + velocity * 360 * Math.min(frame.timeSincePreviousFrame ?? 16, 32) / 1000));
    if (next === scrollOffset.value) return;
    scrollOffset.value = next;
    scrollTo(scrollRef, 0, next, false);
    updateDrag(translation.value + next - startScroll.value);
  }, false);
  useEffect(() => {
    edgeScrollFrame.setActive(isDragging && dragEnabled);
    return () => edgeScrollFrame.setActive(false);
  }, [edgeScrollFrame, isDragging, dragEnabled]);
  const layerId = layer.id;
  const layoutKey = `${pageId}:${layerId}`;
  const canMove = dragEnabled && !layer.locked && total > 1;
  const layerName = getLayerDisplayName(layer);
  const rowA11y = t('layersSheet.rowA11y', {
    name: layerName,
    index: index + 1,
    total,
    locked: layer.locked ? `, ${t('layers.stateLocked')}` : '',
    hidden: layer.hidden ? `, ${t('layers.stateHidden')}` : '',
    selected: isSelected ? `, ${t('layers.stateSelected')}` : '' });
  useEffect(() => () => {
    const next = { ...rowLayouts.value };
    delete next[layoutKey];
    rowLayouts.value = next;
  }, [layoutKey, rowLayouts]);
  const panGesture = useMemo(() => Gesture.Pan()
    .enabled(canMove)
    .activateAfterLongPress(300)
    .onStart(() => {
      const current = rowLayouts.value[layoutKey];
      const rows = Object.values(rowLayouts.value).filter(row => row.pageId === pageId).sort((a, b) => a.index - b.index);
      if (!current || rows.length !== total) return;
      dragRows.value = rows;
      dragCenter.value = current.y + current.height / 2;
      startScroll.value = scrollOffset.value;
      translation.value = 0;
      dragging.value = true;
      stackDrag.value = { id: layerId, fromIndex: index, toIndex: index, height: current.height };
      runOnJS(onDragStart)(layerId);
    })
    .onUpdate(event => {
      if (!dragging.value) return;
      translation.value = event.translationY;
      updateDrag(event.translationY + scrollOffset.value - startScroll.value);
    })
    .onEnd((_event, success) => {
      if (!success || !dragging.value) return;
      const target = stackDrag.value?.toIndex ?? index;
      if (target !== index) runOnJS(onDrop)(pageId, layerId, target);
    })
    .onFinalize(() => {
      dragY.value = 0;
      if (stackDrag.value?.id === layerId) stackDrag.value = null;
      if (dragging.value) runOnJS(onDragFinish)();
      dragging.value = false;
    }), [canMove, layerId, layoutKey, pageId, index, total, rowLayouts, stackDrag, dragRows, dragCenter, dragging, dragY, startScroll, scrollOffset, translation, updateDrag, onDragStart, onDragFinish, onDrop]);
  const rowAnimatedStyle = useAnimatedStyle(() => {
    const active = stackDrag.value;
    let offset = 0;
    if (active && active.id !== layerId) {
      if (index > active.fromIndex && index <= active.toIndex) offset = -active.height;
      if (index < active.fromIndex && index >= active.toIndex) offset = active.height;
    }
    return {
      // Rows making way for the dragged layer is exactly what the
      // layerLift rung names; an off-scale 160 here would desync the
      // sheet's own reflow from the drag gesture driving it.
      transform: [{ translateY: dragging.value ? dragY.value : (reduceMotion ? offset : withTiming(offset, { duration: Motion.duration.layerLift })) }],
      zIndex: dragging.value ? 1 : 0 };
  });

  // Refined thumbnail appearance: subtle opacity fade (0→1, 150ms, ease-out).
  // Replaces the old excessive spring scale. Respects reduceMotion.
  const thumbOpacity = useSharedValue(reduceMotion ? 1 : 0);
  useEffect(() => {
    if (reduceMotion) {
      thumbOpacity.value = 1;
    } else {
      thumbOpacity.value = withTiming(1, { duration: Motion.duration.deleteDismiss, easing: Motion.easing.entrance });
    }
  }, [reduceMotion, thumbOpacity]);
  const thumbAnimatedStyle = useAnimatedStyle(() => ({ opacity: thumbOpacity.value }));

  const rowContent = (
    <View
      style={[
        styles.layerRow,
        {
          borderBottomColor: colors.borderSubtle,
          opacity: layer.locked ? 0.5 : (layer.hidden ? 0.3 : 1) },
        isSelected && !reorderMode && { backgroundColor: colors.brandSubtle },
        isDragging && { backgroundColor: colors.surface },
      ]}
    >
      <AnimatedPressable
        onPress={() => { if (!reorderMode) onSelect(layer.id); }}
        onLongPress={() => onLongPressRow(layer.id)}
        style={styles.rowMain}
        accessibilityLabel={rowA11y}
        accessibilityHint={reorderMode ? t('layersSheet.rowHintReorder') : t('layersSheet.rowHint')}
        accessibilityRole="button"
        
      >
        <Reanimated.View style={[styles.thumbnail, { backgroundColor: `${getLayerColor(layer.type, colors)}20` }, layer.hidden && styles.thumbnailHidden, thumbAnimatedStyle]}>
          {thumbSource ? (
            <ExpoImage source={thumbSource} style={styles.thumbnailImage} contentFit="cover" cachePolicy="memory-disk" recyclingKey={thumbSource.uri} enforceEarlyResizing />
          ) : LAYER_GLYPHS[layer.type] ? (
            <CreatorGlyph
              name={LAYER_GLYPHS[layer.type]!}
              size={IconGrammar.standard}
              color={layer.hidden ? colors.textMuted : getLayerAccentColor(layer.type)}
              strokeWidth={IONICONS_MATCH_STROKE}
            />
          ) : (
            <AppIcon name={LAYER_ICONS[layer.type]} size="standard" color={layer.hidden ? 'textMuted' : getLayerAccentColor(layer.type)} decorative />
          )}
          {layer.type === 'media' && layer.payload.mediaType === 'video' && (
            <View style={[styles.videoBadge, { backgroundColor: colors.overlay }]}>
              <AppIcon concept="play" variant="filled" size="micro" color="textInverse" decorative />
            </View>
          )}
          {layer.locked && (
            <View style={[styles.lockBadge, { backgroundColor: colors.surfaceElevated }]}>
              <AppIcon concept="lock" variant="filled" size="micro" color="warningText" decorative />
            </View>
          )}
        </Reanimated.View>
        <Text
          style={[styles.layerName, { color: colors.textPrimary }, layer.hidden && { textDecorationLine: 'line-through', color: colors.textMuted }]}
          numberOfLines={2}
        >
          {getLayerDisplayName(layer)}
        </Text>
      </AnimatedPressable>

      <View style={styles.rowActions}>
        {reorderMode ? (
          <>
            <AnimatedPressable
              onPress={() => onReorder(layer.id, 'forward')}
              disabled={layer.locked || index === 0}
              accessibilityState={{ disabled: layer.locked || index === 0 }}
              style={styles.actionBtnLarge}
              accessibilityLabel={t('layersSheet.moveUpA11y')}
              accessibilityHint={t('layersSheet.moveUpHint')}
              accessibilityRole="button"
              
            >
              <AppIcon concept="chevron-up" size="standard" color={layer.locked || index === 0 ? 'textMuted' : 'brand'} decorative />
            </AnimatedPressable>
            <AnimatedPressable
              onPress={() => onReorder(layer.id, 'backward')}
              disabled={layer.locked || index === total - 1}
              accessibilityState={{ disabled: layer.locked || index === total - 1 }}
              style={styles.actionBtnLarge}
              accessibilityLabel={t('layersSheet.moveDownA11y')}
              accessibilityHint={t('layersSheet.moveDownHint')}
              accessibilityRole="button"
              
            >
              <AppIcon concept="chevron-down" size="standard" color={layer.locked || index === total - 1 ? 'textMuted' : 'brand'} decorative />
            </AnimatedPressable>
          </>
        ) : (
          <>
            <AnimatedPressable
              onPress={() => onVisibility(layer.id)}
              style={styles.actionBtn}
              accessibilityLabel={layer.hidden ? t('layersSheet.showA11y') : t('layersSheet.hideA11y')}
              accessibilityHint={t('layersSheet.visibilityHint')}
              accessibilityRole="button"
              hitSlop={HitSlop.around(IconSize.lg)}
            >
              <AppIcon name={layer.hidden ? 'eye-off-outline' : 'eye-outline'} size="lg" color="textSecondary" decorative />
            </AnimatedPressable>
            <AnimatedPressable
              onPress={() => onOverflow(layer)}
              style={styles.actionBtn}
              accessibilityLabel={t('layersSheet.moreA11y')}
              accessibilityHint={t('layersSheet.moreHint')}
              accessibilityRole="button"
              hitSlop={HitSlop.around(IconSize.md)}
            >
              <AppIcon name="ellipsis-horizontal" size="md" color="textMuted" decorative />
            </AnimatedPressable>
          </>
        )}
        <GestureDetector gesture={panGesture}>
          <Reanimated.View>
            <AnimatedPressable onPress={() => onLongPressRow(layer.id)} disabled={!canMove}
              style={styles.actionBtn} accessibilityRole="button"
              accessibilityState={{ disabled: !canMove }}
              accessibilityLabel={t('layersSheet.reorderA11y', { name: layerName })}
              accessibilityHint={t('layersSheet.dragHandleHint')}>
              <AppIcon name="reorder-three-outline" size="standard" color="textMuted" decorative />
            </AnimatedPressable>
          </Reanimated.View>
        </GestureDetector>
      </View>
    </View>
  );

  return (
    <Reanimated.View style={rowAnimatedStyle} onLayout={event => {
      const { y, height } = event.nativeEvent.layout;
      rowLayouts.value = { ...rowLayouts.value, [layoutKey]: { id: layer.id, pageId, index, y, height } };
    }}>
      <SwipeableRow
        accessibilityLabel={rowA11y}
        accessibilityHint={reorderMode
          ? t('layersSheet.swipeHintReorder')
          : t('layersSheet.swipeHint')}
        extraAccessibilityActions={[
          ...(!layer.locked && index > 0 ? [{ name: 'moveUp', label: t('layersSheet.moveUpA11y'), onPress: () => onReorder(layer.id, 'forward') }] : []),
          ...(!layer.locked && index < total - 1 ? [{ name: 'moveDown', label: t('layersSheet.moveDownA11y'), onPress: () => onReorder(layer.id, 'backward') }] : []),
          { name: 'visibility', label: layer.hidden ? t('layersSheet.showA11y') : t('layersSheet.hideA11y'), onPress: () => onVisibility(layer.id) },
          { name: 'more', label: t('layersSheet.moreA11y'), onPress: () => onOverflow(layer) },
        ]}
        // Mirror the inner AnimatedPressable handlers so the accessible row exposes
        // truthful activate/longpress actions — touches still resolve to the
        // inner pressable first via responder negotiation (same pattern as
        // InboxScreen's conversation rows).
        onPress={reorderMode ? undefined : () => onSelect(layer.id)}
        onLongPress={() => onLongPressRow(layer.id)}
        longPressActionLabel={t('layersSheet.reorderLayerA11y')}
        leftAction={reorderMode ? undefined : {
          icon: layer.locked ? 'lock-open-outline' : 'lock-closed',
          label: layer.locked ? t('layersSheet.unlock') : t('layersSheet.lock'),
          onPress: () => onQuickLock(layer.id),
          color: colors.commerceTrust }}
        rightAction={reorderMode || layer.locked ? undefined : {
          icon: 'trash-outline',
          label: t('layersSheet.delete'),
          onPress: () => onQuickDelete(layer.id),
          color: colors.dangerText }}
        swipeThreshold={80}
      >
        {rowContent}
      </SwipeableRow>
    </Reanimated.View>
  );
}
