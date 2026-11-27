import React, { useCallback, useState, useRef, useEffect, useMemo } from 'react';
import { AccessibilityInfo, findNodeHandle, View, Text, ScrollView, LayoutAnimation, UIManager, Platform } from 'react-native';
import Reanimated, { useSharedValue, useAnimatedRef, useAnimatedScrollHandler } from 'react-native-reanimated';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { AppIcon } from '../../components/common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { useCreatorSelector, type CreatorContextValue } from '../core/session/CreatorContext';
import { shallow } from 'zustand/shallow';
import { getAllLayersSorted } from '../core/projectStore/composition';
import { SheetContainer } from '../shared/CreatorAnimations';
import { SheetGestureBoundary } from '../shared/SheetScrollView';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { useHaptic } from '../../hooks/useHaptic';
import { Motion } from '../../theme/motionTokens';
import type { CreatorLayer } from '../core/projectStore/composition';
import { Control, HitSlop } from '../../theme/designTokens';
import {
  type OverflowAction,
  getLayerDisplayName,
  getLayerThumbnailSource } from './layersSheet/layersSheetShared';
import { styles } from './layersSheet/layersSheetStyles';
import { LayerRow, type LayerRowLayout, type LayerStackDrag } from './layersSheet/LayerRow';
import { LayerOverflowActionSheet } from './layersSheet/LayerOverflowActionSheet';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface CreatorLayersSheetProps {
  visible: boolean;
  onClose: () => void;
}

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

// Selector slices. The sheet's render inputs are the document, the active
// page and the selected layer; the layer operations are stable callbacks.
// Reading them through useCreatorSelector keeps the sheet mounted-but-quiet
// while unrelated context fields churn (autosave status, publish progress,
// recovery flags) — a document edit still re-renders it, as it must.
const selectLayersSheetState = (v: CreatorContextValue) => ({
  document: v.document,
  activePageIndex: v.activePageIndex,
  selectedLayerId: v.selectedLayerId,
});
const selectLayersSheetOps = (v: CreatorContextValue) => ({
  selectLayer: v.selectLayer,
  removeLayer: v.removeLayer,
  duplicateLayer: v.duplicateLayer,
  reorderLayer: v.reorderLayer,
  moveLayerInStack: v.moveLayerInStack,
  toggleLayerLock: v.toggleLayerLock,
  toggleLayerVisibility: v.toggleLayerVisibility,
});

export function CreatorLayersSheet({ visible, onClose }: CreatorLayersSheetProps) {
  const { document, activePageIndex, selectedLayerId } = useCreatorSelector(selectLayersSheetState, shallow);
  const { selectLayer, removeLayer, duplicateLayer, reorderLayer, moveLayerInStack, toggleLayerLock, toggleLayerVisibility } =
    useCreatorSelector(selectLayersSheetOps, shallow);
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const { t } = useAppTranslation('creator');
  const reduceMotion = useReducedMotion();
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overflowTarget, setOverflowTarget] = useState<{ pageId: string; layerId: string } | null>(null);
  const restoreTarget = useRef<{ pageId: string; layerId: string } | null>(null);
  const overflowHandled = useRef(false);
  const layerFocusNodes = useRef(new Map<string, View>());
  const headingRef = useRef<Text>(null);

  const page = document.pages[activePageIndex];
  const pageId = page?.id;
  const layers = useMemo(() => page ? getAllLayersSorted(page).reverse() : [], [page]);
  const selectedIndex = layers.findIndex(layer => layer.id === selectedLayerId);
  const selectedLayer = layers[selectedIndex];
  const selectedName = selectedLayer ? getLayerDisplayName(selectedLayer) : '';
  const canMoveUp = !!selectedLayer && !selectedLayer.locked && selectedIndex > 0;
  const canMoveDown = !!selectedLayer && !selectedLayer.locked && selectedIndex < layers.length - 1;
  const overflowLayer = visible && overflowTarget && overflowTarget.pageId === pageId
    ? layers.find(layer => layer.id === overflowTarget.layerId) ?? null
    : null;
  const overflowVisible = overflowLayer !== null;
  const rowLayouts = useSharedValue<Record<string, LayerRowLayout>>({});
  const stackDrag = useSharedValue<LayerStackDrag | null>(null);
  const scrollRef = useAnimatedRef<ScrollView>();
  const scrollOffset = useSharedValue(0);
  const viewportHeight = useSharedValue(0);
  const contentHeight = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler(event => { scrollOffset.value = event.contentOffset.y; });
  const activeScope = useRef({ pageId, visible });
  activeScope.current = { pageId, visible };
  const setRowFocusNode = useCallback((id: string, node: View | null) => {
    if (node) layerFocusNodes.current.set(id, node);
    else layerFocusNodes.current.delete(id);
  }, []);
  const restoreOverflowFocus = useCallback(() => {
    const target = restoreTarget.current;
    restoreTarget.current = null;
    if (!target || !activeScope.current.visible) return;
    const anchor = target.pageId === activeScope.current.pageId ? layerFocusNodes.current.get(target.layerId) : undefined;
    const node = findNodeHandle(anchor ?? headingRef.current);
    if (node) AccessibilityInfo.setAccessibilityFocus(node);
  }, []);
  useEffect(() => {
    stackDrag.value = null;
    setDraggingId(null);
    setOverflowTarget(null);
  }, [pageId, visible, stackDrag]);
  useEffect(() => {
    if (overflowTarget && !overflowVisible) setOverflowTarget(null);
  }, [overflowTarget, overflowVisible]);

  // Haptic: light on sheet open
  useEffect(() => {
    if (visible) {
      haptic.light();
    }
  }, [visible, haptic]);

  const handleClose = useCallback(() => {
    activeScope.current.visible = false;
    haptic.selection();
    setDraggingId(null);
    setOverflowTarget(null);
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
      if (!visible || !pageId) return;
      haptic.selection();
      const target = { pageId, layerId: layer.id };
      overflowHandled.current = false;
      restoreTarget.current = target;
      setOverflowTarget(target);
    },
    [haptic, pageId, visible],
  );

  const closeOverflow = useCallback(() => {
    overflowHandled.current = true;
    haptic.light();
    setOverflowTarget(null);
  }, [haptic]);

  const runOverflowAction = useCallback(
    (action: OverflowAction) => {
      const layer = overflowLayer;
      if (!layer || overflowHandled.current) return;
      if (layer.locked && (action === 'front' || action === 'back' || action === 'delete')) return;
      overflowHandled.current = true;
      setOverflowTarget(null);
      if (!reduceMotion) {
        LayoutAnimation.configureNext({
          duration: Motion.duration.slow,
          update: { type: LayoutAnimation.Types.easeInEaseOut },
          delete: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity } });
      }
      switch (action) {
        case 'toggleLock':
          handleQuickLock(layer.id);
          break;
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
    [overflowLayer, haptic, reorderLayer, duplicateLayer, removeLayer, reduceMotion, handleQuickLock],
  );

  const handleDragStart = useCallback((id: string) => {
    setDraggingId(id);
    haptic.selection();
  }, [haptic]);
  const handleDragFinish = useCallback(() => setDraggingId(null), []);
  const handleDrop = useCallback<typeof moveLayerInStack>((pageId, id, anchorId, side) => {
    if (!activeScope.current.visible || activeScope.current.pageId !== pageId) return;
    moveLayerInStack(pageId, id, anchorId, side);
  }, [moveLayerInStack]);

  return (
    <SheetContainer visible={visible} onClose={handleClose} maxHeight={0.7} childModalVisible={overflowVisible}>
      <View
        style={styles.header}
        accessibilityElementsHidden={overflowVisible}
        importantForAccessibility={overflowVisible ? 'no-hide-descendants' : 'auto'}
      >
        <Text ref={headingRef} accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>{t('layersSheet.title')}</Text>
        <AnimatedPressable onPress={handleClose} style={styles.doneBtn} accessibilityLabel={t('layersSheet.doneA11y')} accessibilityHint={t('layersSheet.closeHint')} accessibilityRole="button" hitSlop={HitSlop.around(Control.row)}>
          <Text style={[styles.doneBtnText, { color: colors.brand }]}>{t('layersSheet.done')}</Text>
        </AnimatedPressable>
      </View>

      <SheetGestureBoundary>
        <Reanimated.ScrollView
          ref={scrollRef}
          scrollEnabled={!draggingId}
          accessibilityElementsHidden={overflowVisible}
          importantForAccessibility={overflowVisible ? 'no-hide-descendants' : 'auto'}
          onScroll={onScroll}
          scrollEventThrottle={16}
          onLayout={event => { viewportHeight.value = event.nativeEvent.layout.height; }}
          onContentSizeChange={(_width, height) => { contentHeight.value = height; }}
          style={styles.scrollBody}
          contentContainerStyle={styles.scrollContent}
        >
          {layers.length === 0 ? (
            <View style={styles.emptyState}>
              <Text style={[styles.emptyText, { color: colors.textMuted }]}>{t('layersSheet.empty')}</Text>
            </View>
          ) : (
            layers.map((layer, index) => (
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
                isSelected={layer.id === selectedLayerId}
                isDragging={draggingId === layer.id}
                colors={colors}
                thumbSource={getLayerThumbnailSource(layer)}
                reduceMotion={reduceMotion}
                onSelect={handleSelect}
                onReorder={handleReorder}
                onVisibility={handleVisibility}
                onQuickDelete={handleQuickDelete}
                onQuickLock={handleQuickLock}
                onOverflow={openOverflow}
                onRowFocusTarget={setRowFocusNode}
                onDragStart={handleDragStart}
                onDragFinish={handleDragFinish}
                onDrop={handleDrop}
              />
            ))
          )}
        </Reanimated.ScrollView>
      </SheetGestureBoundary>

      {selectedLayer && layers.length > 1 && (
        <View
          style={[styles.orderBar, { borderTopColor: colors.borderSubtle }]}
          accessibilityElementsHidden={overflowVisible}
          importantForAccessibility={overflowVisible ? 'no-hide-descendants' : 'auto'}
        >
          <View
            style={styles.orderBarTarget}
            accessible
            accessibilityLabel={t('a11yCanvas.layerPosition', {
              base: selectedName,
              index: selectedIndex + 1,
              total: layers.length,
            })}
          >
            <Text style={[styles.orderBarName, { color: colors.textPrimary }]} numberOfLines={2}>
              {selectedName}
            </Text>
            <Text style={[styles.orderBarPosition, { color: colors.textSecondary }]}>
              {selectedLayer.locked
                ? t('a11yZOrder.lockedReadout')
                : t('a11yZOrder.positionReadout', { index: selectedIndex + 1, total: layers.length })}
            </Text>
          </View>
          <AnimatedPressable
            onPress={() => handleReorder(selectedLayer.id, 'forward')}
            disabled={!canMoveUp}
            style={styles.actionBtn}
            accessibilityRole="button"
            accessibilityLabel={t('layersSheet.moveUpA11y')}
            accessibilityHint={t('layersSheet.moveUpHint')}
            hitSlop={HitSlop.around(Control.hit, HitSlop.floor)}
          >
            <AppIcon name="arrow-up-outline" size="standard" color={canMoveUp ? 'textPrimary' : 'textMuted'} decorative />
          </AnimatedPressable>
          <AnimatedPressable
            onPress={() => handleReorder(selectedLayer.id, 'backward')}
            disabled={!canMoveDown}
            style={styles.actionBtn}
            accessibilityRole="button"
            accessibilityLabel={t('layersSheet.moveDownA11y')}
            accessibilityHint={t('layersSheet.moveDownHint')}
            hitSlop={HitSlop.around(Control.hit, HitSlop.floor)}
          >
            <AppIcon name="arrow-down-outline" size="standard" color={canMoveDown ? 'textPrimary' : 'textMuted'} decorative />
          </AnimatedPressable>
        </View>
      )}

      <LayerOverflowActionSheet
        layer={overflowLayer}
        canBringToFront={!!overflowLayer && !overflowLayer.locked && layers[0]?.id !== overflowLayer.id}
        canSendToBack={!!overflowLayer && !overflowLayer.locked && layers[layers.length - 1]?.id !== overflowLayer.id}
        colors={colors}
        reduceMotion={reduceMotion}
        onClose={closeOverflow}
        onRestoreFocus={restoreOverflowFocus}
        onAction={runOverflowAction}
      />
    </SheetContainer>
  );
}
