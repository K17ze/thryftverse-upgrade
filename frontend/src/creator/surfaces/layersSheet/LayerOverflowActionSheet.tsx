/**
 * LayerOverflowActionSheet — per-layer overflow action sheet for
 * CreatorLayersSheet (bring to front / send to back / lock / duplicate /
 * delete). Extracted verbatim from CreatorLayersSheet.tsx.
 */
import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, findNodeHandle, Modal, Platform, ScrollView, View, Text, StyleSheet, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { Ionicons } from '@expo/vector-icons';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming } from 'react-native-reanimated';
import { Space, Radius, Typography, Control } from '../../../theme/designTokens';
import { IconSize } from '../../../theme/iconTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { AppIcon } from '../../../components/common/AppIcon';
import { CreatorGlyph, IONICONS_MATCH_STROKE, type CreatorGlyphName } from '../../controls/CreatorGlyph';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { Motion } from '../../../theme/motionTokens';
import { SheetChrome, sheetFrameFor } from '../../../theme/sheetChrome';
import type { CreatorLayer } from '../../core/projectStore/composition';
import type { OverflowAction } from './layersSheetShared';
import { getLayerDisplayName } from './layersSheetShared';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

interface LayerOverflowActionSheetProps {
  layer: CreatorLayer | null;
  canBringToFront: boolean;
  canSendToBack: boolean;
  colors: ThemeColors;
  reduceMotion: boolean;
  onClose: () => void;
  onRestoreFocus: () => void;
  onAction: (action: OverflowAction) => void;
}

export function LayerOverflowActionSheet({
  layer,
  canBringToFront,
  canSendToBack,
  colors,
  reduceMotion,
  onClose,
  onRestoreFocus,
  onAction }: LayerOverflowActionSheetProps) {
  const { t } = useAppTranslation('creator');
  const { height: windowHeight, width } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const translateY = useSharedValue(windowHeight);
  const backdropOpacity = useSharedValue(0);
  const titleRef = useRef<Text>(null);
  const visible = layer !== null;
  const wasVisible = useRef(false);

  useEffect(() => {
    const closed = wasVisible.current && !visible;
    wasVisible.current = visible;
    if (visible || !closed || Platform.OS === 'ios') return;
    const frame = requestAnimationFrame(onRestoreFocus);
    return () => cancelAnimationFrame(frame);
  }, [visible, onRestoreFocus]);

  const handleShow = () => {
    translateY.value = reduceMotion ? 0 : withTiming(0, { duration: Motion.duration.slow, easing: Motion.easing.entrance });
    backdropOpacity.value = reduceMotion ? 1 : withTiming(1, { duration: Motion.duration.normal });
    const node = titleRef.current && findNodeHandle(titleRef.current);
    if (node) AccessibilityInfo.setAccessibilityFocus(node);
  };

  useEffect(() => {
    if (!visible) {
      translateY.value = windowHeight;
      backdropOpacity.value = 0;
    }
  }, [visible, windowHeight, translateY, backdropOpacity]);

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }] }));

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: backdropOpacity.value }));

  const options: { key: OverflowAction; label: string; hint?: string; icon: React.ComponentProps<typeof Ionicons>['name']; glyph?: CreatorGlyphName; danger?: boolean; disabled?: boolean }[] = [
    { key: 'front', label: t('a11yZOrder.bringToFront'), hint: t('a11yZOrder.bringToFrontHint'), icon: 'arrow-up-outline', glyph: 'bring-forward', disabled: !canBringToFront },
    { key: 'back', label: t('a11yZOrder.sendToBack'), hint: t('a11yZOrder.sendToBackHint'), icon: 'arrow-down-outline', glyph: 'bring-back', disabled: !canSendToBack },
    { key: 'toggleLock', label: t(layer?.locked ? 'layersSheet.unlock' : 'layersSheet.lock'), icon: layer?.locked ? 'lock-open-outline' : 'lock-closed-outline' },
    { key: 'duplicate', label: t('layersSheet.overflowDuplicate'), hint: t('layersSheet.overflowDuplicateHint'), icon: 'copy-outline' },
    { key: 'delete', label: t('layersSheet.overflowDelete'), hint: t('layersSheet.overflowDeleteHint'), icon: 'trash-outline', danger: true, disabled: layer?.locked ?? false },
  ];

  return (
    <Modal
      visible={visible}
      transparent
      presentationStyle="overFullScreen"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
      onDismiss={onRestoreFocus}
      onShow={handleShow}
    >
    {layer && (
    <View
      style={StyleSheet.absoluteFill}
      accessibilityViewIsModal
      onAccessibilityEscape={onClose}
    >
      <Reanimated.View
        style={[StyleSheet.absoluteFill, backdropStyle, { backgroundColor: colors.overlay }]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <AnimatedPressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} focusable={false} />
      </Reanimated.View>
      <Reanimated.View
        style={[
          overflowStyles.sheet,
          {
            backgroundColor: colors.surfaceElevated,
            ...sheetFrameFor(width),
            paddingBottom: Math.max(bottom, Space.lg),
            borderTopLeftRadius: SheetChrome.radius,
            borderTopRightRadius: SheetChrome.radius },
          sheetStyle,
        ]}
      >
        {/* 1pt top hairline — same edge definition the shared sheet draws. */}
        <View style={[overflowStyles.hairlineTop, { backgroundColor: colors.border }]} />
        {/* Grabber — the measured 32x4 handle pill, decorative here: this
            sheet nests inside the layers sheet, so dismissal stays on the
            backdrop and the Cancel row rather than a second pan gesture. */}
        <View style={overflowStyles.handleContainer} accessible={false} importantForAccessibility="no-hide-descendants">
          <View style={[overflowStyles.handle, { backgroundColor: colors.textMuted }]} />
        </View>
        <ScrollView style={{ maxHeight: windowHeight * 0.72 }} keyboardShouldPersistTaps="handled">
        <Text ref={titleRef} accessibilityRole="header" style={[overflowStyles.title, { color: colors.textPrimary }]} numberOfLines={1}>
          {getLayerDisplayName(layer)}
        </Text>
        {options.map((opt) => (
          <AnimatedPressable
            key={opt.key}
            disabled={opt.disabled}
            accessibilityState={{ disabled: !!opt.disabled }}
            onPress={() => onAction(opt.key)}
            style={overflowStyles.optionRow}
            
            accessibilityLabel={opt.label}
            accessibilityHint={opt.hint}
            accessibilityRole="button"
          >
            {opt.glyph ? (
              <CreatorGlyph
                name={opt.glyph}
                size={IconSize.md}
                color={opt.disabled ? colors.textMuted : opt.danger ? colors.dangerText : colors.textPrimary}
                strokeWidth={IONICONS_MATCH_STROKE}
              />
            ) : (
              <AppIcon name={opt.icon} size="standard" color={opt.disabled ? 'textMuted' : opt.danger ? 'dangerText' : 'textPrimary'} decorative />
            )}
            <Text style={[overflowStyles.optionText, { color: opt.disabled ? colors.textMuted : opt.danger ? colors.dangerText : colors.textPrimary }]}>
              {opt.label}
            </Text>
          </AnimatedPressable>
        ))}
        <AnimatedPressable
          onPress={onClose}
          style={overflowStyles.cancelRow}
          
          accessibilityLabel={t('layersSheet.cancelA11y')}
          accessibilityHint={t('layersSheet.cancelHint')}
          accessibilityRole="button"
        >
          <Text style={[overflowStyles.cancelText, { color: colors.textSecondary }]}>{t('layersSheet.cancel')}</Text>
        </AnimatedPressable>
        </ScrollView>
      </Reanimated.View>
    </View>
    )}
    </Modal>
  );
}

const overflowStyles = StyleSheet.create({
  sheet: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingTop: Space.xs,
    paddingBottom: Space.lg,
    paddingHorizontal: Space.md },
  hairlineTop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: StyleSheet.hairlineWidth },
  handleContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Space.xs },
  handle: {
    width: SheetChrome.grabber.width,
    height: SheetChrome.grabber.height,
    borderRadius: SheetChrome.grabber.borderRadius,
    opacity: 0.3 },
  title: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.sectionTitle.size,
    marginTop: Space.sm },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    // Menu-row box: icon column + label on the shared 48pt row height
    // (Depop simple_list_item_height straddles it at 48-52).
    minHeight: Control.row,
    paddingVertical: Space.smMd,
    borderRadius: Radius.md,
    paddingHorizontal: Space.sm },
  optionText: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.body.size },
  cancelRow: {
    alignItems: 'center',
    minHeight: Control.row,
    paddingVertical: Space.smMd,
    borderRadius: Radius.md,
    marginTop: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'transparent' },
  cancelText: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.body.size } });
