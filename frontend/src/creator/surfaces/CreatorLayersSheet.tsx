import { Control, HitSlop } from '../../theme/designTokens';
import React, { useCallback, useState, useRef, useEffect, useMemo } from 'react';
import { View, Text, ScrollView, LayoutAnimation, UIManager, Platform } from 'react-native';
import Reanimated, { useSharedValue, useAnimatedRef, useAnimatedScrollHandler } from 'react-native-reanimated';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { AppIcon } from '../../components/common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { useCreator } from '../studio/CreatorContext';
import { getAllLayersSorted } from '../core/projectStore/composition';
import { SheetContainer, PressScale } from '../shared/CreatorAnimations';
import { useHaptic } from '../../hooks/useHaptic';
import { Motion } from '../../theme/motionTokens';
import type { CreatorLayer } from '../core/projectStore/composition';
import {
  type OverflowAction,
  getLayerThumbnailSource } from './layersSheet/layersSheetShared';
import { styles } from './layersSheet/layersSheetStyles';
import { LayerRow, type LayerRowLayout, type LayerStackDrag } from './layersSheet/LayerRow';
import { LayerOverflowActionSheet } from './layersSheet/LayerOverflowActionSheet';

export interface CreatorLayersSheetProps {
  visible: boolean;
  onClose: () => void;
}

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

export function CreatorLayersSheet({ visible, onClose }: CreatorLayersSheetProps) {
  const { document, activePageIndex, selectedLayerId, selectLayer, removeLayer, duplicateLayer, reorderLayer, moveLayerInStack, toggleLayerLock, toggleLayerVisibility } = useCreator();
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const reduceMotion = useReducedMotion();
  const [reorderMode, setReorderMode] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overflowLayer, setOverflowLayer] = useState<CreatorLayer | null>(null);

  const page = document.pages[activePageIndex];
  const layers = useMemo(() => page ? getAllLayersSorted(page).reverse() : [], [page]);
  const rowLayouts = useSharedValue<Record<string, LayerRowLayout>>({});
  const stackDrag = useSharedValue<LayerStackDrag | null>(null);
  const scrollRef = useAnimatedRef<ScrollView>();
  const scrollOffset = useSharedValue(0);
  const viewportHeight = useSharedValue(0);
  const contentHeight = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler(event => { scrollOffset.value = event.contentOffset.y; });
  const activeScope = useRef({ pageId: page?.id, visible });
  activeScope.current = { pageId: page?.id, visible };
  useEffect(() => {
    stackDrag.value = null;
    setDraggingId(null);
    setReorderMode(false);
    setOverflowLayer(null);
  }, [page?.id, visible, stackDrag]);

  // Haptic: light on sheet open
  useEffect(() => {
    if (visible) {
      haptic.light();
    }
  }, [visible, haptic]);

  const handleExitReorder = useCallback(() => {
    setDraggingId(null);
    setReorderMode(false);
  }, []);

  const handleLongPressRow = useCallback((id: string) => {
    haptic.light();
    setReorderMode(true);
    selectLayer(id);
  }, [haptic, selectLayer]);

  const handleClose = useCallback(() => {
    activeScope.current.visible = false;
    haptic.selection();
    setReorderMode(false);
    setDraggingId(null);
    setOverflowLayer(null);
    onClose();
  }, [haptic, onClose]);

  const handleSelect = useCallback((id: string) => {
    haptic.selection();
    selectLayer(id);
  }, [haptic, selectLayer]);

  const handleReorder = useCallback((id: string, dir: 'forward' | 'backward') => {
    haptic.selection();
    if (!reduceMotion) {
      LayoutAnimation.configureNext({
        duration: Motion.duration.slow,
        update: { type: LayoutAnimation.Types.easeInEaseOut } });
    }
    reorderLayer(id, dir);
  }, [haptic, reorderLayer, reduceMotion]);

  const handleVisibility = useCallback((id: string) => {
    haptic.light();
    toggleLayerVisibility(id);
  }, [haptic, toggleLayerVisibility]);

  const handleQuickDelete = useCallback((id: string) => {
    haptic.warning();
    if (!reduceMotion) {
      LayoutAnimation.configureNext({
        duration: Motion.duration.slow,
        update: { type: LayoutAnimation.Types.easeInEaseOut },
        delete: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity } });
    }
    removeLayer(id);
  }, [haptic, reduceMotion, removeLayer]);

  const handleQuickLock = useCallback((id: string) => {
    haptic.light();
    toggleLayerLock(id);
  }, [haptic, toggleLayerLock]);

  const openOverflow = useCallback(
    (layer: CreatorLayer) => {
      haptic.selection();
      setOverflowLayer(layer);
    },
    [haptic],
  );

  const closeOverflow = useCallback(() => {
    haptic.light();
    setOverflowLayer(null);
  }, [haptic]);

  const runOverflowAction = useCallback(
    (action: OverflowAction) => {
      const layer = overflowLayer;
      if (!layer) return;
      setOverflowLayer(null);
      if (!reduceMotion) {
        LayoutAnimation.configureNext({
          duration: Motion.duration.slow,
          update: { type: LayoutAnimation.Types.easeInEaseOut },
          delete: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity } });
      }
      switch (action) {
        case 'front':
          haptic.selection();
          reorderLayer(layer.id, 'front');
          break;
        case 'back':
          haptic.selection();
          reorderLayer(layer.id, 'back');
          break;
        case 'duplicate':
          haptic.selection();
          duplicateLayer(layer.id);
          break;
        case 'delete':
          haptic.medium();
          removeLayer(layer.id);
          break;
      }
    },
    [overflowLayer, haptic, reorderLayer, duplicateLayer, removeLayer, reduceMotion],
  );

  const handleDragStart = useCallback((id: string) => {
    setDraggingId(id);
    haptic.selection();
  }, [haptic]);
  const handleDragFinish = useCallback(() => setDraggingId(null), []);
  const handleDrop = useCallback((pageId: string, id: string, frontIndex: number) => {
    if (!activeScope.current.visible || activeScope.current.pageId !== pageId) return;
    moveLayerInStack(pageId, id, frontIndex);
    haptic.selection();
  }, [moveLayerInStack, haptic]);

  return (
    <SheetContainer visible={visible} onClose={handleClose} maxHeight={0.7}>
      <View style={styles.header}>
        <PressScale onPress={handleClose} style={styles.closeBtn} accessibilityLabel="Close layers" accessibilityHint="Closes the layers panel" accessibilityRole="button" hitSlop={HitSlop.around(Control.hit)}>
          <AppIcon concept="close" size="standard" color="textSecondary" decorative />
        </PressScale>
        <Text style={[styles.title, { color: colors.textPrimary }]}>{reorderMode ? 'Reorder' : 'Layers'}</Text>
        <PressScale onPress={reorderMode ? handleExitReorder : handleClose} style={styles.doneBtn} accessibilityLabel={reorderMode ? 'Done reordering' : 'Done'} accessibilityHint={reorderMode ? 'Exits reorder mode' : 'Closes the layers panel'} accessibilityRole="button" hitSlop={HitSlop.around(Control.hit)}>
          <Text style={[styles.doneBtnText, { color: colors.brand }]}>Done</Text>
        </PressScale>
      </View>

      <Reanimated.ScrollView ref={scrollRef} scrollEnabled={!draggingId}
        onScroll={onScroll} scrollEventThrottle={16}
        onLayout={event => { viewportHeight.value = event.nativeEvent.layout.height; }}
        onContentSizeChange={(_width, height) => { contentHeight.value = height; }}
        style={styles.scrollBody} contentContainerStyle={styles.scrollContent}>
        {layers.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={[styles.emptyText, { color: colors.textMuted }]}>No layers yet</Text>
          </View>
        ) : (
          <>
            {reorderMode && (
              <Text style={[styles.reorderHint, { color: colors.textMuted }]}>
                Drag to reorder
              </Text>
            )}
            {layers.map((layer, index) => {
            const isSelected = layer.id === selectedLayerId;
            const thumbSource = getLayerThumbnailSource(layer);
            const isDragging = draggingId === layer.id;
            return (
              <LayerRow
                key={`${page.id}:${layer.id}`}
                layer={layer}
                index={index}
                total={layers.length}
                pageId={page.id}
                dragEnabled={visible}
                rowLayouts={rowLayouts}
                stackDrag={stackDrag}
                scrollRef={scrollRef}
                scrollOffset={scrollOffset}
                viewportHeight={viewportHeight}
                contentHeight={contentHeight}
                isSelected={isSelected}
                isDragging={isDragging}
                reorderMode={reorderMode}
                colors={colors}
                thumbSource={thumbSource}
                reduceMotion={reduceMotion}
                onLongPressRow={handleLongPressRow}
                onSelect={handleSelect}
                onReorder={handleReorder}
                onVisibility={handleVisibility}
                onQuickDelete={handleQuickDelete}
                onQuickLock={handleQuickLock}
                onOverflow={openOverflow}
                onDragStart={handleDragStart}
                onDragFinish={handleDragFinish}
                onDrop={handleDrop}
              />
            );
          })}
          </>
        )}
      </Reanimated.ScrollView>

      <LayerOverflowActionSheet
        layer={overflowLayer}
        canBringToFront={!!overflowLayer && !overflowLayer.locked && layers[0]?.id !== overflowLayer.id}
        canSendToBack={!!overflowLayer && !overflowLayer.locked && layers[layers.length - 1]?.id !== overflowLayer.id}
        colors={colors}
        reduceMotion={reduceMotion}
        onClose={closeOverflow}
        onAction={runOverflowAction}
      />
    </SheetContainer>
  );
}
