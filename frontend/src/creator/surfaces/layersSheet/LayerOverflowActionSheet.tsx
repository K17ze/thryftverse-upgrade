/**
 * LayerOverflowActionSheet — per-layer overflow action sheet for
 * CreatorLayersSheet (bring to front / send to back / duplicate /
 * delete). Extracted verbatim from CreatorLayersSheet.tsx.
 */
import React, { useEffect, useRef } from 'react';
import { View, Text, StyleSheet, useWindowDimensions } from 'react-native';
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
import { SheetChrome } from '../../../theme/sheetChrome';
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
  onAction: (action: OverflowAction) => void;
}

export function LayerOverflowActionSheet({
  layer,
  canBringToFront,
  canSendToBack,
  colors,
  reduceMotion,
  onClose,
  onAction }: LayerOverflowActionSheetProps) {
  const { t } = useAppTranslation('creator');
  // The sheet renders nested inside CreatorLayersSheet's own SheetContainer,
  // so it deliberately does not adopt SheetContainer (a second swipe-to-
  // dismiss pan would fight the parent's). It still follows the same
  // chrome tokens and the same motion grammar: slide-up with the shared
  // deliberate entrance/exit timing, themed overlay scrim, SheetChrome
  // radius and grabber.
  const { height: windowHeight } = useWindowDimensions();
  const translateY = useSharedValue(windowHeight);
  const backdropOpacity = useSharedValue(0);
  const mounted = useRef(false);

  useEffect(() => {
    if (layer) {
      mounted.current = true;
      if (reduceMotion) {
        translateY.value = 0;
        backdropOpacity.value = 1;
      } else {
        // Same entrance as SheetContainer: 280ms ease-out timing, no spring.
        translateY.value = withTiming(0, { duration: Motion.duration.slow, easing: Motion.easing.entrance });
        backdropOpacity.value = withTiming(1, { duration: Motion.duration.normal, easing: Motion.easing.entrance });
      }
    } else if (mounted.current) {
      if (reduceMotion) {
        translateY.value = windowHeight;
        backdropOpacity.value = 0;
      } else {
        translateY.value = withTiming(windowHeight, { duration: Motion.duration.slow, easing: Motion.easing.exit });
        backdropOpacity.value = withTiming(0, { duration: Motion.duration.normal });
      }
    }
  }, [layer, reduceMotion, translateY, backdropOpacity, windowHeight]);

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }] }));

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: backdropOpacity.value }));

  if (!layer && !mounted.current) return null;

  const options: { key: OverflowAction; label: string; hint: string; icon: React.ComponentProps<typeof Ionicons>['name']; glyph?: CreatorGlyphName; danger?: boolean; disabled?: boolean }[] = [
    { key: 'front', label: t('layersSheet.overflowFront'), hint: t('layersSheet.overflowFrontHint'), icon: 'arrow-up-outline', glyph: 'bring-forward', disabled: !canBringToFront },
    { key: 'back', label: t('layersSheet.overflowBack'), hint: t('layersSheet.overflowBackHint'), icon: 'arrow-down-outline', glyph: 'bring-back', disabled: !canSendToBack },
    { key: 'duplicate', label: t('layersSheet.overflowDuplicate'), hint: t('layersSheet.overflowDuplicateHint'), icon: 'copy-outline' },
    { key: 'delete', label: t('layersSheet.overflowDelete'), hint: t('layersSheet.overflowDeleteHint'), icon: 'trash-outline', danger: true, disabled: layer?.locked ?? false },
  ];

  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 400 }]} pointerEvents={layer ? 'auto' : 'none'}>
      <Reanimated.View style={[StyleSheet.absoluteFill, backdropStyle, { backgroundColor: colors.overlay }]}>
        <AnimatedPressable style={StyleSheet.absoluteFill} onPress={onClose}  accessibilityLabel={t('layersSheet.closeActionsA11y')} accessibilityHint={t('layersSheet.closeActionsHint')} accessibilityRole="button" />
      </Reanimated.View>
      <Reanimated.View
        style={[
          overflowStyles.sheet,
          {
            backgroundColor: colors.surfaceElevated,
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
        <Text style={[overflowStyles.title, { color: colors.textPrimary }]} numberOfLines={1}>
          {layer ? getLayerDisplayName(layer) : ''}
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
      </Reanimated.View>
    </View>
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
