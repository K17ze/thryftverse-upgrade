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
  Pressable,
  StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Control, FontFamily } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { FeedHideReason } from '../../services/hideFeedbackApi';
import { BottomSheet } from '../BottomSheet';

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
  return (
    <BottomSheet visible={visible} onDismiss={onClose} snapPoint={0.55} scrollable={false}>
        <View style={styles.content}>

          <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {t('hide.sheetTitle')}
          </Text>
          {itemTitle ? (
            <Text style={styles.subtitle} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {itemTitle}
            </Text>
          ) : null}
          <Text style={styles.prompt} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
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
                <Text style={styles.reasonText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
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
            <Text style={styles.cancelText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {t('common:buttons.cancel')}
            </Text>
          </Pressable>
        </View>
    </BottomSheet>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  content: {
    paddingBottom: Space.xl,
  },
  title: {
    textAlign: 'center',
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: FontFamily.semibold,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing },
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
