/**
 * AccessibilityMoveSheet — keyboard/button-based alternative to drag.
 *
 * Per spec 09_VISUAL_SYSTEM_MOTION_ACCESSIBILITY, users who cannot
 * perform drag gestures (keyboard, switch control, voice) need an
 * alternative way to move a selected layer. This sheet provides:
 *   - the selected layer's current position (x, y as percentages)
 *   - nudge buttons (up/down/left/right) that move 1% per tap, or
 *     10% when the "Coarse" toggle is on (Fine = 1%, Coarse = 10%)
 *   - numeric inputs for X and Y position (0–100%)
 *   - a "Center on Canvas" button
 *
 * Per AGENTS.md §11: every control performs a real mutation via
 * onMove, which the host screen wires to updateLayer.
 * Per AGENTS.md §13: all buttons meet the 44pt minimum touch target.
 *
 * Uses the shared SheetContainer from ../CreatorAnimations for
 * consistent motion and chrome.
 */
import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  ScrollView,
  Text,
  StyleSheet,
  TextInput,
  Keyboard,
  AccessibilityInfo } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ButtonGeometry, Space, Radius, Typography, FontFamily, Stroke, HitSlop, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { useHaptic } from '../../hooks/useHaptic';
import { SheetContainer } from '../shared/CreatorAnimations';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { AppIcon } from '../../components/common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';

const TOUCH = Control.hit;
const FINE_STEP = 0.01; // 1%
const COARSE_STEP = 0.1; // 10%

export interface AccessibilityMoveSheetProps {
  visible: boolean;
  layerId: string | null;
  /** Current normalized position (0–1) of the selected layer. */
  position: { x: number; y: number } | null;
  onClose: () => void;
  /** Called with the new normalized (0–1) x/y when the user commits a move. */
  onMove: (x: number, y: number) => void;
}

/**
 * Shows keyboard/button-based move alternatives for the selected layer.
 * The host screen passes the current position and an onMove callback
 * wired to updateLayer. Every nudge, numeric entry, and the center
 * button perform a real mutation.
 */
export function AccessibilityMoveSheet({
  visible,
  layerId,
  position,
  onClose,
  onMove }: AccessibilityMoveSheetProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const { t } = useAppTranslation('creator');

  const [coarse, setCoarse] = useState(false);
  const [xText, setXText] = useState('');
  const [yText, setYText] = useState('');

  // Sync local inputs with the live layer position whenever the sheet
  // opens or the position changes while open.
  useEffect(() => {
    if (!visible || !position) return;
    setXText(String(Math.round(position.x * 100)));
    setYText(String(Math.round(position.y * 100)));
  }, [visible, position]);

  const step = coarse ? COARSE_STEP : FINE_STEP;

  const clamp = useCallback((v: number) => Math.max(0, Math.min(1, v)), []);

  const nudge = useCallback(
    (axis: 'x' | 'y', delta: number) => {
      if (!position) return;
      const next = {
        x: axis === 'x' ? clamp(position.x + delta) : position.x,
        y: axis === 'y' ? clamp(position.y + delta) : position.y };
      haptic.selection();
      onMove(next.x, next.y);
      AccessibilityInfo.announceForAccessibility(
        t('a11yMove.positionAnnouncement', {
          x: Math.round(next.x * 100),
          y: Math.round(next.y * 100) }),
      );
    },
    [position, clamp, haptic, onMove, t],
  );

  const handleApplyNumeric = useCallback(() => {
    if (!position) return;
    const xv = parseInt(xText, 10);
    const yv = parseInt(yText, 10);
    const nx = Number.isFinite(xv) ? clamp(xv / 100) : position.x;
    const ny = Number.isFinite(yv) ? clamp(yv / 100) : position.y;
    haptic.light();
    onMove(nx, ny);
    Keyboard.dismiss();
    AccessibilityInfo.announceForAccessibility(
      t('a11yMove.positionAnnouncement', {
        x: Math.round(nx * 100),
        y: Math.round(ny * 100) }),
    );
  }, [position, xText, yText, clamp, haptic, onMove, t]);

  const handleCenter = useCallback(() => {
    if (!position) return;
    haptic.medium();
    onMove(0.5, 0.5);
    AccessibilityInfo.announceForAccessibility(
      t('a11yMove.positionAnnouncement', { x: 50, y: 50 }),
    );
  }, [position, haptic, onMove, t]);

  const handleCoarseToggle = useCallback(() => {
    haptic.selection();
    setCoarse((p) => !p);
  }, [haptic]);

  const canEdit = !!layerId && !!position;

  return (
    <SheetContainer visible={visible} onClose={onClose} maxHeight={0.8}>
      <ScrollView
        style={{ flexShrink: 1 }}
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, Space.md) }}
        keyboardShouldPersistTaps="handled"
      >
      <View>
        {/* ── Header ── */}
        <View style={styles.header}>
          <AnimatedPressable
            onPress={onClose}
            style={styles.closeBtn}
            accessibilityLabel={t('a11yMove.closeA11y')}
            accessibilityHint={t('a11yMove.closeHint')}
            accessibilityRole="button"
            hitSlop={HitSlop.around(Control.hit)}
          >
            <AppIcon name="close" size={IconSize.lg} color="textSecondary" opticalCenter={true} accessible={false} />
          </AnimatedPressable>
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            {t('a11yMove.title')}
          </Text>
          <View style={styles.closeBtnPlaceholder} />
        </View>

        {!canEdit ? (
          <View style={styles.emptyState}>
            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
              {t('a11yMove.emptyTitle')}
            </Text>
            <Text style={[styles.emptySubtext, { color: colors.textMuted }]}>
              {t('a11yMove.emptyHint')}
            </Text>
          </View>
        ) : (
          <View style={styles.body}>
            {/* ── Current position readout — flat with hairline ── */}
            <View
              style={[styles.readout, { borderBottomColor: colors.borderSubtle }]}
              accessibilityLiveRegion="polite"
            >
              <View style={styles.readoutCell}>
                <Text style={[styles.readoutLabel, { color: colors.textMuted }]}>
                  X
                </Text>
                <Text style={[styles.readoutValue, { color: colors.textPrimary }]}>
                  {Math.round((position?.x ?? 0) * 100)}%
                </Text>
              </View>
              <View style={[styles.readoutDivider, { backgroundColor: colors.borderSubtle }]} />
              <View style={styles.readoutCell}>
                <Text style={[styles.readoutLabel, { color: colors.textMuted }]}>
                  Y
                </Text>
                <Text style={[styles.readoutValue, { color: colors.textPrimary }]}>
                  {Math.round((position?.y ?? 0) * 100)}%
                </Text>
              </View>
            </View>

            {/* ── Fine / Coarse toggle — underline selection ── */}
            <View style={styles.toggleRow}>
              <Text style={[styles.toggleLabel, { color: colors.textSecondary }]}>
                {t('a11yMove.stepSize')}
              </Text>
              <View style={styles.toggleGroup}>
                <AnimatedPressable
                  onPress={() => coarse && handleCoarseToggle()}
                  style={styles.toggleBtn}
                  accessibilityLabel={t('a11yMove.fineA11y')}
                  accessibilityHint={t('a11yMove.fineHint')}
                  accessibilityRole="button"
                  hitSlop={HitSlop.around(Control.chrome)}
                >
                  <Text
                    style={[
                      styles.toggleText,
                      {
                        color: !coarse ? colors.brand : colors.textSecondary,
                        textDecorationLine: !coarse ? 'underline' : 'none' },
                    ]}
                  >
                    {t('a11yMove.fine')}
                  </Text>
                </AnimatedPressable>
                <AnimatedPressable
                  onPress={() => !coarse && handleCoarseToggle()}
                  style={styles.toggleBtn}
                  accessibilityLabel={t('a11yMove.coarseA11y')}
                  accessibilityHint={t('a11yMove.coarseHint')}
                  accessibilityRole="button"
                  hitSlop={HitSlop.around(Control.chrome)}
                >
                  <Text
                    style={[
                      styles.toggleText,
                      {
                        color: coarse ? colors.brand : colors.textSecondary,
                        textDecorationLine: coarse ? 'underline' : 'none' },
                    ]}
                  >
                    {t('a11yMove.coarse')}
                  </Text>
                </AnimatedPressable>
              </View>
            </View>

            {/* ── Nudge pad ── */}
            <View style={styles.nudgePad}>
              <View style={styles.nudgeRow}>
                <View style={styles.nudgeSpacer} />
                <AnimatedPressable
                  onPress={() => nudge('y', -step)}
                  style={styles.nudgeBtn}
                  accessibilityLabel={t('a11yMove.nudgeUp')}
                  accessibilityHint={t('a11yMove.nudgeHint', { direction: t('a11yMove.up'), amount: coarse ? 10 : 1 })}
                  accessibilityRole="button"
                  hitSlop={{ top: HitSlop.around(IconSize.hero), bottom: HitSlop.around(IconSize.hero), left: 8, right: 8 }}
                >
                  <AppIcon name="up" size={IconSize.hero} color="textPrimary" opticalCenter={true} accessible={false} />
                </AnimatedPressable>
                <View style={styles.nudgeSpacer} />
              </View>
              <View style={styles.nudgeRow}>
                <AnimatedPressable
                  onPress={() => nudge('x', -step)}
                  style={styles.nudgeBtn}
                  accessibilityLabel={t('a11yMove.nudgeLeft')}
                  accessibilityHint={t('a11yMove.nudgeHint', { direction: t('a11yMove.left'), amount: coarse ? 10 : 1 })}
                  accessibilityRole="button"
                  hitSlop={{ top: HitSlop.around(IconSize.hero), bottom: HitSlop.around(IconSize.hero), left: 8, right: 8 }}
                >
                  <AppIcon name="back" size={IconSize.hero} color="textPrimary" opticalCenter={true} accessible={false} />
                </AnimatedPressable>
                <View style={styles.nudgeCenter}>
                  <AppIcon name="move" size={IconSize.md} color="textMuted" opticalCenter={true} accessible={false} />
                </View>
                <AnimatedPressable
                  onPress={() => nudge('x', step)}
                  style={styles.nudgeBtn}
                  accessibilityLabel={t('a11yMove.nudgeRight')}
                  accessibilityHint={t('a11yMove.nudgeHint', { direction: t('a11yMove.right'), amount: coarse ? 10 : 1 })}
                  accessibilityRole="button"
                  hitSlop={HitSlop.around(IconSize.hero)}
                >
                  <AppIcon name="forward" size={IconSize.hero} color="textPrimary" opticalCenter={true} accessible={false} />
                </AnimatedPressable>
              </View>
              <View style={styles.nudgeRow}>
                <View style={styles.nudgeSpacer} />
                <AnimatedPressable
                  onPress={() => nudge('y', step)}
                  style={styles.nudgeBtn}
                  accessibilityLabel={t('a11yMove.nudgeDown')}
                  accessibilityHint={t('a11yMove.nudgeHint', { direction: t('a11yMove.down'), amount: coarse ? 10 : 1 })}
                  accessibilityRole="button"
                  hitSlop={{ top: HitSlop.around(IconSize.hero), bottom: HitSlop.around(IconSize.hero), left: 8, right: 8 }}
                >
                  <AppIcon name="down" size={IconSize.hero} color="textPrimary" opticalCenter={true} accessible={false} />
                </AnimatedPressable>
                <View style={styles.nudgeSpacer} />
              </View>
            </View>

            {/* ── Numeric inputs ── */}
            <View style={styles.inputRow}>
              <View style={styles.inputCell}>
                <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
                  X (%)
                </Text>
                <TextInput
                  style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
                  value={xText}
                  onChangeText={setXText}
                  keyboardType="number-pad"
                  maxLength={3}
                  accessibilityLabel={t('a11yMove.xPositionA11y')}
                  accessibilityHint={t('a11yMove.percentRangeHint')}
                  returnKeyType="done"
                  onSubmitEditing={handleApplyNumeric}
                />
              </View>
              <View style={styles.inputCell}>
                <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
                  Y (%)
                </Text>
                <TextInput
                  style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
                  value={yText}
                  onChangeText={setYText}
                  keyboardType="number-pad"
                  maxLength={3}
                  accessibilityLabel={t('a11yMove.yPositionA11y')}
                  accessibilityHint={t('a11yMove.percentRangeHint')}
                  returnKeyType="done"
                  onSubmitEditing={handleApplyNumeric}
                />
              </View>
            </View>

            <AnimatedPressable
              onPress={handleApplyNumeric}
              style={[styles.applyBtn, { borderColor: colors.border }]}
              accessibilityLabel={t('a11yMove.applyA11y')}
              accessibilityHint={t('a11yMove.applyHint')}
              accessibilityRole="button"
            >
              <Text style={[styles.applyBtnText, { color: colors.textPrimary }]}>
                {t('a11yMove.apply')}
              </Text>
            </AnimatedPressable>

            {/* ── Center on canvas ── */}
            <AnimatedPressable
              onPress={handleCenter}
              style={[styles.centerBtn, { backgroundColor: colors.brand }]}
              accessibilityLabel={t('a11yMove.centerA11y')}
              accessibilityHint={t('a11yMove.centerHint')}
              accessibilityRole="button"
            >
              <AppIcon name="locate-outline" size={IconSize.md} color="textInverse" opticalCenter={true} accessible={false} />
              <Text style={[styles.centerBtnText, { color: colors.textInverse }]}>
                {t('a11yMove.center')}
              </Text>
            </AnimatedPressable>
          </View>
        )}
      </View>
      </ScrollView>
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
    paddingVertical: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth },
  readoutCell: {
    flex: 1,
    alignItems: 'center',
    gap: Space.xs },
  readoutDivider: {
    width: StyleSheet.hairlineWidth,
    alignSelf: 'stretch' },
  readoutLabel: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.label.size,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase' },
  readoutValue: {
    fontFamily: Typography.family.bold,
    fontSize: TypographyV2.body.size,
    fontVariant: ['tabular-nums'] },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between' },
  toggleLabel: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.body.size },
  toggleGroup: {
    flexDirection: 'row',
    gap: Space.md },
  toggleBtn: {
    paddingHorizontal: Space.xs,
    height: TOUCH - 8,
    justifyContent: 'center',
    alignItems: 'center' },
  toggleText: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.meta.size },
  nudgePad: {
    alignItems: 'center',
    gap: Space.xs },
  nudgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs },
  nudgeBtn: {
    width: TOUCH,
    height: TOUCH,
    justifyContent: 'center',
    alignItems: 'center' },
  nudgeCenter: {
    width: TOUCH,
    height: TOUCH,
    justifyContent: 'center',
    alignItems: 'center' },
  nudgeSpacer: {
    width: TOUCH,
    height: TOUCH },
  inputRow: {
    flexDirection: 'row',
    gap: Space.md },
  inputCell: {
    flex: 1,
    gap: Space.xs },
  inputLabel: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.label.size,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase' },
  input: {
    fontFamily: FontFamily.medium,
    fontSize: TypographyV2.bodyStrong.size,
    borderWidth: Stroke.standard,
    borderRadius: Radius.lg,
    paddingHorizontal: Space.md,
    height: TOUCH,
    fontVariant: ['tabular-nums'] },
  applyBtn: {
    height: ButtonGeometry.lg.minHeight, // ButtonGeometry.lg (48): this button's radius and label already match that rung - only the height was off-grid at 50,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: Radius.lg,
    borderWidth: Stroke.standard },
  applyBtnText: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.bodyStrong.size },
  centerBtn: {
    flexDirection: 'row',
    height: ButtonGeometry.lg.minHeight, // ButtonGeometry.lg (48): this button's radius and label already match that rung - only the height was off-grid at 50,
    justifyContent: 'center',
    alignItems: 'center',
    gap: Space.sm,
    borderRadius: Radius.lg },
  centerBtnText: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.bodyStrong.size } });
