/**
 * AccessibilityTransformSheet — keyboard/button-based alternative to
 * pinch-to-scale and two-finger rotate.
 *
 * Per spec 09_VISUAL_SYSTEM_MOTION_ACCESSIBILITY, users who cannot
 * perform multi-touch gestures (keyboard, switch control, voice) need
 * an alternative way to resize and rotate a selected layer. This sheet
 * provides:
 *   - the selected layer's current scale (as %) and rotation (as °)
 *   - shrink/grow and rotate-left/right buttons that step 5% / 5° per
 *     tap, or 25% / 45° when the "Coarse" toggle is on
 *   - numeric inputs for scale (20–500%) and rotation (−360–360°)
 *   - a "Reset transform" button restoring scale 1 and rotation 0
 *
 * Ranges mirror the layer schema: scale 0.2–5, rotation −360..360.
 *
 * Per AGENTS.md §11: every control performs a real mutation via
 * onTransform, which the host screen wires to updateLayer.
 * Per AGENTS.md §13: all buttons meet the 44pt minimum touch target.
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
import { CreatorGlyph, IONICONS_MATCH_STROKE } from '../controls/CreatorGlyph';
import { IconSize } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';

const TOUCH = Control.hit;
const SCALE_MIN = 0.2;
const SCALE_MAX = 5;
const ROT_MIN = -360;
const ROT_MAX = 360;
const SCALE_FINE = 0.05;
const SCALE_COARSE = 0.25;
const ROT_FINE = 5;
const ROT_COARSE = 45;

export interface AccessibilityTransformSheetProps {
  visible: boolean;
  layerId: string | null;
  /** Current scale (0.2–5) and rotation (degrees) of the selected layer. */
  transform: { scale: number; rotation: number } | null;
  onClose: () => void;
  /** Called with the new scale/rotation when the user commits a change. */
  onTransform: (scale: number, rotation: number) => void;
}

export function AccessibilityTransformSheet({
  visible,
  layerId,
  transform,
  onClose,
  onTransform }: AccessibilityTransformSheetProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const { t } = useAppTranslation('creator');

  const [coarse, setCoarse] = useState(false);
  const [scaleText, setScaleText] = useState('');
  const [rotText, setRotText] = useState('');

  // Sync local inputs with the live layer transform whenever the sheet
  // opens or the transform changes while open.
  useEffect(() => {
    if (!visible || !transform) return;
    setScaleText(String(Math.round(transform.scale * 100)));
    setRotText(String(Math.round(transform.rotation)));
  }, [visible, transform]);

  const scaleStep = coarse ? SCALE_COARSE : SCALE_FINE;
  const rotStep = coarse ? ROT_COARSE : ROT_FINE;

  const clampScale = useCallback(
    (v: number) => Math.max(SCALE_MIN, Math.min(SCALE_MAX, v)),
    [],
  );
  const clampRot = useCallback(
    (v: number) => Math.max(ROT_MIN, Math.min(ROT_MAX, v)),
    [],
  );

  const announce = useCallback((scale: number, rotation: number) => {
    AccessibilityInfo.announceForAccessibility(
      t('a11yTransform.transformAnnouncement', {
        scale: Math.round(scale * 100),
        rotation: Math.round(rotation) }),
    );
  }, [t]);

  const nudgeScale = useCallback(
    (delta: number) => {
      if (!transform) return;
      const next = clampScale(transform.scale + delta);
      haptic.selection();
      onTransform(next, transform.rotation);
      announce(next, transform.rotation);
    },
    [transform, clampScale, haptic, onTransform, announce],
  );

  const nudgeRotation = useCallback(
    (delta: number) => {
      if (!transform) return;
      const next = clampRot(transform.rotation + delta);
      haptic.selection();
      onTransform(transform.scale, next);
      announce(transform.scale, next);
    },
    [transform, clampRot, haptic, onTransform, announce],
  );

  const handleApplyNumeric = useCallback(() => {
    if (!transform) return;
    const sv = parseInt(scaleText, 10);
    const rv = parseInt(rotText, 10);
    const ns = Number.isFinite(sv) ? clampScale(sv / 100) : transform.scale;
    const nr = Number.isFinite(rv) ? clampRot(rv) : transform.rotation;
    haptic.light();
    onTransform(ns, nr);
    Keyboard.dismiss();
    announce(ns, nr);
  }, [transform, scaleText, rotText, clampScale, clampRot, haptic, onTransform, announce]);

  const handleReset = useCallback(() => {
    if (!transform) return;
    haptic.medium();
    onTransform(1, 0);
    announce(1, 0);
  }, [transform, haptic, onTransform, announce]);

  const handleCoarseToggle = useCallback(() => {
    haptic.selection();
    setCoarse((p) => !p);
  }, [haptic]);

  const canEdit = !!layerId && !!transform;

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
            accessibilityLabel={t('a11yTransform.closeA11y')}
            accessibilityHint={t('a11yTransform.closeHint')}
            accessibilityRole="button"
            hitSlop={HitSlop.around(Control.hit)}
          >
            <AppIcon name="close" size={IconSize.lg} color="textSecondary" opticalCenter={true} accessible={false} />
          </AnimatedPressable>
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            {t('a11yTransform.title')}
          </Text>
          <View style={styles.closeBtnPlaceholder} />
        </View>

        {!canEdit ? (
          <View style={styles.emptyState}>
            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
              {t('a11yTransform.emptyTitle')}
            </Text>
            <Text style={[styles.emptySubtext, { color: colors.textMuted }]}>
              {t('a11yTransform.emptyHint')}
            </Text>
          </View>
        ) : (
          <View style={styles.body}>
            {/* ── Current transform readout ── */}
            <View
              style={[styles.readout, { borderBottomColor: colors.borderSubtle }]}
              accessibilityLiveRegion="polite"
            >
              <View style={styles.readoutCell}>
                <Text style={[styles.readoutLabel, { color: colors.textMuted }]}>
                  {t('a11yTransform.scale')}
                </Text>
                <Text style={[styles.readoutValue, { color: colors.textPrimary }]}>
                  {Math.round((transform?.scale ?? 1) * 100)}%
                </Text>
              </View>
              <View
                style={[styles.readoutDivider, { backgroundColor: colors.borderSubtle }]}
              />
              <View style={styles.readoutCell}>
                <Text style={[styles.readoutLabel, { color: colors.textMuted }]}>
                  {t('a11yTransform.rotation')}
                </Text>
                <Text style={[styles.readoutValue, { color: colors.textPrimary }]}>
                  {Math.round(transform?.rotation ?? 0)}°
                </Text>
              </View>
            </View>

            {/* ── Fine / Coarse toggle ── */}
            <View style={styles.toggleRow}>
              <Text style={[styles.toggleLabel, { color: colors.textSecondary }]}>
                {t('a11yTransform.stepSize')}
              </Text>
              <View style={styles.toggleGroup}>
                <AnimatedPressable
                  onPress={() => coarse && handleCoarseToggle()}
                  style={styles.toggleBtn}
                  accessibilityLabel={t('a11yTransform.fineA11y')}
                  accessibilityHint={t('a11yTransform.fineHint')}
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
                    {t('a11yTransform.fine')}
                  </Text>
                </AnimatedPressable>
                <AnimatedPressable
                  onPress={() => !coarse && handleCoarseToggle()}
                  style={styles.toggleBtn}
                  accessibilityLabel={t('a11yTransform.coarseA11y')}
                  accessibilityHint={t('a11yTransform.coarseHint')}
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
                    {t('a11yTransform.coarse')}
                  </Text>
                </AnimatedPressable>
              </View>
            </View>

            {/* ── Scale controls ── */}
            <View style={styles.controlRow}>
              <Text style={[styles.controlLabel, { color: colors.textSecondary }]}>
                {t('a11yTransform.scale')}
              </Text>
              <View style={styles.controlGroup}>
                <AnimatedPressable
                  onPress={() => nudgeScale(-scaleStep)}
                  style={styles.nudgeBtn}
                  accessibilityLabel={t('a11yTransform.shrink')}
                  accessibilityHint={t('a11yTransform.scaleStepHint', { amount: coarse ? 25 : 5 })}
                  accessibilityRole="button"
                  hitSlop={{ top: HitSlop.around(IconSize.hero), bottom: HitSlop.around(IconSize.hero), left: 8, right: 8 }}
                >
                  <AppIcon name="remove" size={IconSize.hero} color="textPrimary" opticalCenter={true} accessible={false} />
                </AnimatedPressable>
                <AnimatedPressable
                  onPress={() => nudgeScale(scaleStep)}
                  style={styles.nudgeBtn}
                  accessibilityLabel={t('a11yTransform.grow')}
                  accessibilityHint={t('a11yTransform.growHint', { amount: coarse ? 25 : 5 })}
                  accessibilityRole="button"
                  hitSlop={{ top: HitSlop.around(IconSize.hero), bottom: HitSlop.around(IconSize.hero), left: 8, right: 8 }}
                >
                  <AppIcon name="add" size={IconSize.hero} color="textPrimary" opticalCenter={true} accessible={false} />
                </AnimatedPressable>
              </View>
            </View>

            {/* ── Rotation controls ── */}
            <View style={styles.controlRow}>
              <Text style={[styles.controlLabel, { color: colors.textSecondary }]}>
                {t('a11yTransform.rotate')}
              </Text>
              <View style={styles.controlGroup}>
                <AnimatedPressable
                  onPress={() => nudgeRotation(-rotStep)}
                  style={styles.nudgeBtn}
                  accessibilityLabel={t('a11yTransform.rotateLeft')}
                  accessibilityHint={t('a11yTransform.rotateLeftHint', { amount: coarse ? 45 : 5 })}
                  accessibilityRole="button"
                  hitSlop={{ top: HitSlop.around(IconSize.hero), bottom: HitSlop.around(IconSize.hero), left: 8, right: 8 }}
                >
                  <CreatorGlyph name="undo" size={IconSize.hero} color={colors.textPrimary} strokeWidth={IONICONS_MATCH_STROKE} />
                </AnimatedPressable>
                <AnimatedPressable
                  onPress={() => nudgeRotation(rotStep)}
                  style={styles.nudgeBtn}
                  accessibilityLabel={t('a11yTransform.rotateRight')}
                  accessibilityHint={t('a11yTransform.rotateRightHint', { amount: coarse ? 45 : 5 })}
                  accessibilityRole="button"
                  hitSlop={{ top: HitSlop.around(IconSize.hero), bottom: HitSlop.around(IconSize.hero), left: 8, right: 8 }}
                >
                  <CreatorGlyph name="redo" size={IconSize.hero} color={colors.textPrimary} strokeWidth={IONICONS_MATCH_STROKE} />
                </AnimatedPressable>
              </View>
            </View>

            {/* ── Numeric inputs ── */}
            <View style={styles.inputRow}>
              <View style={styles.inputCell}>
                <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
                  {t('a11yTransform.scalePercent')}
                </Text>
                <TextInput
                  style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
                  value={scaleText}
                  onChangeText={setScaleText}
                  keyboardType="number-pad"
                  maxLength={3}
                  accessibilityLabel={t('a11yTransform.scaleA11y')}
                  accessibilityHint={t('a11yTransform.scaleRangeHint')}
                  returnKeyType="done"
                  onSubmitEditing={handleApplyNumeric}
                />
              </View>
              <View style={styles.inputCell}>
                <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
                  {t('a11yTransform.rotationDegrees')}
                </Text>
                <TextInput
                  style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
                  value={rotText}
                  onChangeText={setRotText}
                  keyboardType="numbers-and-punctuation"
                  maxLength={5}
                  accessibilityLabel={t('a11yTransform.rotationA11y')}
                  accessibilityHint={t('a11yTransform.rotationRangeHint')}
                  returnKeyType="done"
                  onSubmitEditing={handleApplyNumeric}
                />
              </View>
            </View>

            <AnimatedPressable
              onPress={handleApplyNumeric}
              style={[styles.applyBtn, { borderColor: colors.border }]}
              accessibilityLabel={t('a11yTransform.applyA11y')}
              accessibilityHint={t('a11yTransform.applyHint')}
              accessibilityRole="button"
            >
              <Text style={[styles.applyBtnText, { color: colors.textPrimary }]}>
                {t('a11yTransform.apply')}
              </Text>
            </AnimatedPressable>

            {/* ── Reset transform ── */}
            <AnimatedPressable
              onPress={handleReset}
              style={[styles.resetBtn, { backgroundColor: colors.brand }]}
              accessibilityLabel={t('a11yTransform.resetA11y')}
              accessibilityHint={t('a11yTransform.resetHint')}
              accessibilityRole="button"
            >
              <AppIcon name="refresh" size={IconSize.md} color="textInverse" opticalCenter={true} accessible={false} />
              <Text style={[styles.resetBtnText, { color: colors.textInverse }]}>
                {t('a11yTransform.reset')}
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
  controlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between' },
  controlLabel: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.body.size },
  controlGroup: {
    flexDirection: 'row',
    gap: Space.lg },
  nudgeBtn: {
    width: TOUCH,
    height: TOUCH,
    justifyContent: 'center',
    alignItems: 'center' },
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
  resetBtn: {
    flexDirection: 'row',
    height: ButtonGeometry.lg.minHeight, // ButtonGeometry.lg (48): this button's radius and label already match that rung - only the height was off-grid at 50,
    justifyContent: 'center',
    alignItems: 'center',
    gap: Space.sm,
    borderRadius: Radius.lg },
  resetBtnText: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.bodyStrong.size } });
