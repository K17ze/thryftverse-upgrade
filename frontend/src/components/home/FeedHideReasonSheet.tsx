/**
 * FeedHideReasonSheet — the "why are you hiding this" sheet.
 *
 * Pinterest parity (evidence doc 116, E10/E11): the hide affordance opens a
 * short reason list — the reason IS the feedback signal, not a formality.
 * Rows are flat text on a sheet panel: hairline separators, 44pt targets,
 * one type size — the restraint idiom, not pill-everything chrome.
 */

import React from 'react';
import {
  View,
  Text,
  Modal,
  Pressable,
  StyleSheet,
  useWindowDimensions } from 'react-native';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming } from 'react-native-reanimated';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { Space, Radius, Elevation, Control, FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { FeedHideReason } from '../../services/hideFeedbackApi';

// `as const` keeps the label keys literal so `t(row.labelKey)` resolves to
// a typed string under the feed namespace instead of an overload union.
const REASONS = [
  { reason: 'not_for_me', labelKey: 'hide.reasonNotForMe' },
  { reason: 'seen_too_often', labelKey: 'hide.reasonSeenTooOften' },
  { reason: 'low_quality', labelKey: 'hide.reasonLowQuality' },
  { reason: 'offensive', labelKey: 'hide.reasonOffensive' },
] as const satisfies ReadonlyArray<{ reason: FeedHideReason; labelKey: string }>;

export interface FeedHideReasonSheetProps {
  visible: boolean;
  /** The tile's display title — shown for confirmation context. */
  itemTitle?: string;
  onSelectReason: (reason: FeedHideReason) => void;
  onClose: () => void;
}

export function FeedHideReasonSheet({
  visible,
  itemTitle,
  onSelectReason,
  onClose,
}: FeedHideReasonSheetProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('feed');
  const { height } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const translateY = useSharedValue(height);
  const backdropOpacity = useSharedValue(0);

  React.useEffect(() => {
    if (visible) {
      const duration = reducedMotion ? 0 : 240;
      translateY.value = withTiming(0, { duration });
      backdropOpacity.value = withTiming(1, { duration });
    } else {
      // Re-arm below the fold so the next open slides in again.
      translateY.value = height;
      backdropOpacity.value = 0;
    }
  }, [visible, reducedMotion, height, translateY, backdropOpacity]);

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }] }));
  const backdropStyle = useAnimatedStyle(() => ({
    opacity: backdropOpacity.value }));

  return (
    <Modal
      transparent
      visible={visible}
      animationType="none"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={styles.root}>
        <Reanimated.View style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={t('common:buttons.cancel')}
          />
        </Reanimated.View>

        <Reanimated.View
          style={[styles.sheet, sheetStyle]}
          accessibilityViewIsModal
        >
          <View style={styles.handleWrap}>
            <View style={styles.handle} />
          </View>

          <Text style={styles.title} maxFontSizeMultiplier={1.8}>
            {t('hide.sheetTitle')}
          </Text>
          {itemTitle ? (
            <Text style={styles.subtitle} numberOfLines={1} maxFontSizeMultiplier={1.8}>
              {itemTitle}
            </Text>
          ) : null}
          <Text style={styles.prompt} maxFontSizeMultiplier={1.8}>
            {t('hide.sheetSubtitle')}
          </Text>

          <View style={styles.reasonList}>
            {REASONS.map((row, index) => (
              <Pressable
                key={row.reason}
                style={({ pressed }) => [
                  styles.reasonRow,
                  index < REASONS.length - 1 && styles.reasonRowDivider,
                  pressed && styles.reasonRowPressed,
                ]}
                onPress={() => onSelectReason(row.reason)}
                accessibilityRole="button"
                accessibilityLabel={t(row.labelKey)}
              >
                <Text style={styles.reasonText} maxFontSizeMultiplier={1.8}>
                  {t(row.labelKey)}
                </Text>
              </Pressable>
            ))}
          </View>

          <Pressable
            style={({ pressed }) => [styles.cancelRow, pressed && styles.reasonRowPressed]}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={t('common:buttons.cancel')}
          >
            <Text style={styles.cancelText} maxFontSizeMultiplier={1.8}>
              {t('common:buttons.cancel')}
            </Text>
          </Pressable>
        </Reanimated.View>
      </View>
    </Modal>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end' },
  backdrop: {
    backgroundColor: colors.overlay },
  sheet: {
    backgroundColor: colors.surfaceElevated,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    paddingBottom: Space.xl,
    ...Elevation.modal },
  handleWrap: {
    alignItems: 'center',
    paddingTop: Space.smPlus,
    paddingBottom: Space.xs },
  handle: {
    width: 36,
    height: 4,
    borderRadius: Radius.full,
    backgroundColor: colors.border },
  title: {
    textAlign: 'center',
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: FontFamily.semibold,
    color: colors.textPrimary,
    letterSpacing: -0.2 },
  subtitle: {
    textAlign: 'center',
    marginTop: Space.xxs,
    paddingHorizontal: Space.lg,
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.medium,
    color: colors.textSecondary },
  prompt: {
    textAlign: 'center',
    marginTop: Space.xs,
    marginBottom: Space.smMd,
    paddingHorizontal: Space.lg,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted },
  reasonList: {
    marginHorizontal: Space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border },
  reasonRow: {
    minHeight: Control.row,
    justifyContent: 'center',
    paddingHorizontal: Space.xs },
  reasonRowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle },
  reasonRowPressed: {
    backgroundColor: colors.surfaceAlt },
  reasonText: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.medium,
    color: colors.textPrimary },
  cancelRow: {
    minHeight: Control.row,
    marginTop: Space.xs,
    marginHorizontal: Space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center' },
  cancelText: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.semibold,
    color: colors.textSecondary } });
