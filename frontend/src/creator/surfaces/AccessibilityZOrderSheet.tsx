/**
 * AccessibilityZOrderSheet — keyboard/button-based alternative to
 * drag-to-reorder for z-order (layer stacking).
 *
 * Per spec 09_VISUAL_SYSTEM_MOTION_ACCESSIBILITY, users who cannot
 * perform drag gestures need an alternative way to reorder layers.
 * This sheet provides:
 *   - the selected layer's current z-index position
 *   - Bring to Front / Send to Back / Forward One / Backward One
 *   - a mini layer stack list with the current position highlighted
 *
 * Per AGENTS.md §11: every control performs a real mutation via
 * onReorder, which the host screen wires to reorderLayer.
 * Per AGENTS.md §13: all buttons meet the 44pt minimum touch target.
 *
 * Uses the shared SheetContainer from ../CreatorAnimations for
 * consistent motion and chrome.
 */
import React, { useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Space, Radius, Typography, FontFamily, Stroke, HitSlop, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { useHaptic } from '../../hooks/useHaptic';
import { SheetContainer } from '../shared/CreatorAnimations';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { AppIcon } from '../../components/common/AppIcon';
import { CreatorGlyph, IONICONS_MATCH_STROKE } from '../controls/CreatorGlyph';
import { IconSize } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';

const TOUCH = Control.hit;

export interface ZOrderLayer {
  id: string;
  label: string;
  zIndex: number;
  locked?: boolean;
}

export interface AccessibilityZOrderSheetProps {
  visible: boolean;
  layers: ZOrderLayer[];
  selectedLayerId: string | null;
  onClose: () => void;
  onReorder: (
    layerId: string,
    direction: 'front' | 'back' | 'forward' | 'backward',
  ) => void;
}

type ReorderDirection = 'front' | 'back' | 'forward' | 'backward';

interface ReorderAction {
  direction: ReorderDirection;
  label: string;
  icon: string;
  disabled: boolean;
  hint: string;
}

/**
 * Shows keyboard/button-based z-order alternatives for the selected
 * layer. The host screen passes the layer stack and an onReorder
 * callback wired to reorderLayer. Every button performs a real
 * mutation.
 */
export function AccessibilityZOrderSheet({
  visible,
  layers,
  selectedLayerId,
  onClose,
  onReorder,
}: AccessibilityZOrderSheetProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const { t } = useAppTranslation('creator');

  const sortedLayers = useMemo(
    () => [...layers].sort((a, b) => b.zIndex - a.zIndex),
    [layers],
  );

  const selectedIndex = sortedLayers.findIndex((l) => l.id === selectedLayerId);
  const selected = sortedLayers[selectedIndex];
  const canEdit = !!selected && !selected.locked && sortedLayers.length > 1;

  const isFront = selectedIndex === 0;
  const isBack = selectedIndex === sortedLayers.length - 1;

  const handleReorder = useCallback(
    (direction: ReorderDirection) => {
      if (!selectedLayerId || !canEdit) return;
      haptic.medium();
      onReorder(selectedLayerId, direction);
    },
    [selectedLayerId, onReorder, haptic, canEdit],
  );

  const reorderActions: ReorderAction[] = [
    {
      direction: 'front',
      label: t('a11yZOrder.bringToFront'),
      icon: 'arrow-up-circle-outline',
      disabled: !canEdit || isFront,
      hint: t('a11yZOrder.bringToFrontHint') },
    {
      direction: 'forward',
      label: t('a11yZOrder.bringForward'),
      icon: 'chevron-up-circle-outline',
      disabled: !canEdit || isFront,
      hint: t('a11yZOrder.bringForwardHint') },
    {
      direction: 'backward',
      label: t('a11yZOrder.sendBackward'),
      icon: 'chevron-down-circle-outline',
      disabled: !canEdit || isBack,
      hint: t('a11yZOrder.sendBackwardHint') },
    {
      direction: 'back',
      label: t('a11yZOrder.sendToBack'),
      icon: 'arrow-down-circle-outline',
      disabled: !canEdit || isBack,
      hint: t('a11yZOrder.sendToBackHint') },
  ];

  return (
    <SheetContainer visible={visible} onClose={onClose} maxHeight={0.8}>
      <View style={{ paddingBottom: Math.max(insets.bottom, Space.md) }}>
        {/* ── Header ── */}
        <View style={styles.header}>
          <AnimatedPressable
            onPress={onClose}
            style={styles.closeBtn}
            accessibilityLabel={t('a11yZOrder.closeA11y')}
            accessibilityHint={t('a11yZOrder.closeHint')}
            accessibilityRole="button"
            hitSlop={HitSlop.around(Control.hit)}
          >
            <AppIcon name="close" size={IconSize.lg} color="textSecondary" opticalCenter={true} accessible={false} />
          </AnimatedPressable>
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            {t('a11yZOrder.title')}
          </Text>
          <View style={styles.closeBtnPlaceholder} />
        </View>

        {!selected ? (
          <View style={styles.emptyState}>
            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
              {t('a11yZOrder.emptyTitle')}
            </Text>
            <Text style={[styles.emptySubtext, { color: colors.textMuted }]}>
              {t('a11yZOrder.emptyHint')}
            </Text>
          </View>
        ) : (
          <View style={styles.body}>
            {/* ── Current position readout — flat with hairline ── */}
            <View
              style={[styles.readout, { borderBottomColor: colors.borderSubtle }]}
              accessibilityLiveRegion="polite"
            >
              <CreatorGlyph name="layers" size={IconSize.md} color={colors.textMuted} strokeWidth={IONICONS_MATCH_STROKE} />
              <Text style={[styles.readoutText, { color: colors.textPrimary }]}>
                {selected.locked
                  ? t('a11yZOrder.lockedReadout')
                  : t('a11yZOrder.positionReadout', { index: selectedIndex + 1, total: sortedLayers.length })}
              </Text>
            </View>

            {/* ── Reorder action buttons — flat with hairline borders ── */}
            <View style={styles.actionGrid}>
              {reorderActions.map((action) => (
                <AnimatedPressable
                  key={action.direction}
                  onPress={() => handleReorder(action.direction)}
                  disabled={action.disabled}
                  style={[
                    styles.actionBtn,
                    { borderColor: colors.borderSubtle, opacity: action.disabled ? 0.4 : 1 },
                  ]}
                  accessibilityLabel={action.label}
                  accessibilityHint={action.hint}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: action.disabled }}
                  hitSlop={{ top: HitSlop.around(IconSize.hero), bottom: HitSlop.around(IconSize.hero), left: 8, right: 8 }}
                >
                  <AppIcon name={action.icon} size={IconSize.hero} color="textPrimary" opticalCenter={true} accessible={false} />
                  <Text
                    style={[styles.actionBtnText, { color: colors.textPrimary }]}
                    numberOfLines={1}
                  >
                    {action.label}
                  </Text>
                </AnimatedPressable>
              ))}
            </View>

            {/* ── Mini layer stack — flat with hairline separators ── */}
            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
              {t('a11yZOrder.layerStack')}
            </Text>
            <View style={[styles.stackContainer, { borderTopColor: colors.borderSubtle }]}>
              <ScrollView
                style={styles.stackScroll}
                contentContainerStyle={styles.stackContent}
                showsVerticalScrollIndicator={false}
              >
                {sortedLayers.map((layer, i) => {
                  const isSelected = layer.id === selectedLayerId;
                  return (
                    <View
                      key={layer.id}
                      style={[
                        styles.stackRow,
                        i > 0 && { borderTopColor: colors.borderSubtle, borderTopWidth: StyleSheet.hairlineWidth },
                      ]}
                      accessibilityState={{ selected: isSelected }}
                    >
                      <Text
                        style={[
                          styles.stackIndex,
                          { color: isSelected ? colors.brand : colors.textMuted },
                        ]}
                      >
                        {i + 1}
                      </Text>
                      <Text
                        style={[
                          styles.stackLabel,
                          {
                            color: isSelected ? colors.textPrimary : colors.textSecondary,
                            fontWeight: isSelected ? '600' : '400' },
                        ]}
                        numberOfLines={1}
                      >
                        {layer.label}
                      </Text>
                      {isSelected && (
                        <Text style={[styles.stackSelectedText, { color: colors.brand }]}>
                          {t('a11yZOrder.selected')}
                        </Text>
                      )}
                    </View>
                  );
                })}
              </ScrollView>
            </View>
          </View>
        )}
      </View>
    </SheetContainer>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm },
  title: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.sectionTitle.size },
  closeBtn: {
    width: TOUCH,
    height: TOUCH,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: Radius.sm },
  closeBtnPlaceholder: {
    width: TOUCH },
  body: {
    paddingHorizontal: Space.md,
    paddingBottom: Space.lg,
    gap: Space.md },
  emptyState: {
    alignItems: 'center',
    paddingVertical: Space.xl,
    gap: Space.sm,
    paddingHorizontal: Space.lg },
  emptyText: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.bodyStrong.size,
    textAlign: 'center' },
  emptySubtext: {
    fontFamily: Typography.family.regular,
    fontSize: TypographyV2.meta.size,
    textAlign: 'center' },
  readout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.xs,
    paddingVertical: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth },
  readoutText: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.bodyStrong.size,
    fontVariant: ['tabular-nums'] },
  actionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Space.sm },
  actionBtn: {
    flexGrow: 1,
    flexBasis: '47%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    height: TOUCH,
    borderRadius: Radius.lg,
    borderWidth: Stroke.standard },
  actionBtnText: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.body.size,
    flexShrink: 1 },
  sectionLabel: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.label.size,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase' },
  stackContainer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    maxHeight: 220 },
  stackScroll: {},
  stackContent: {
    paddingVertical: Space.xs },
  stackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.xs,
    paddingVertical: Space.sm,
    minHeight: TOUCH },
  stackIndex: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.bodyStrong.size,
    width: 24,
    textAlign: 'center',
    fontVariant: ['tabular-nums'] },
  stackLabel: {
    flex: 1,
    fontFamily: FontFamily.regular,
    fontSize: TypographyV2.body.size },
  stackSelectedText: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.meta.size,
    letterSpacing: TypographyV2.meta.letterSpacing } });
