/**
 * FeedSignalSheet — the feed's only interest-filter surface.
 *
 * Why a sheet and not a chip rail: Home used to sit under a second 52dp
 * horizontal band of chips whose default "All" chip was the highest-contrast
 * control in the first viewport. That meant ~184dp of chrome before the first
 * product pixel, and "no filter" rendered as if it were a chosen state
 * (see the 2026 Home composition audit). The filter is a decision the reader
 * makes occasionally, not a mode they need to see at rest — so it lives one
 * tap away, and the resting grid keeps its height for media.
 *
 * Rows are flat text with a trailing check, hairline separators and 44pt
 * targets — the restrained sheet idiom already used by FeedHideReasonSheet,
 * not pill-everything chrome.
 */
import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Control, FontFamily } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { DynamicSignalChip } from '../../services/algorithmicSignalsService';
import { AppIcon } from '../common/AppIcon';
import { BottomSheet } from '../BottomSheet';

export interface FeedSignalSheetProps {
  visible: boolean;
  signals: DynamicSignalChip[];
  selectedSignal: DynamicSignalChip;
  onSelectSignal: (signal: DynamicSignalChip) => void;
  /** Opens the full personalisation tuner (YourAlgorithm). */
  onTuneFeed: () => void;
  onClose: () => void;
}

export function FeedSignalSheet({
  visible,
  signals,
  selectedSignal,
  onSelectSignal,
  onTuneFeed,
  onClose,
}: FeedSignalSheetProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('home');

  return (
    <BottomSheet visible={visible} onDismiss={onClose} snapPoint={0.6} scrollable>
      <View style={styles.content}>
        <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {t('feed.signalSheetTitle')}
        </Text>

        <View style={styles.rowList}>
          {signals.map((signal, index) => {
            const selected = selectedSignal.filterKey === signal.filterKey;
            return (
              <Pressable
                key={`signal-row-${signal.id}-${signal.filterKey}`}
                style={({ pressed }) => [
                  styles.row,
                  index < signals.length - 1 && styles.rowDivider,
                  pressed && styles.rowPressed,
                ]}
                onPress={() => onSelectSignal(signal)}
                accessibilityRole="button"
                accessibilityLabel={t('feed.signalA11y', { label: signal.label })}
                accessibilityState={{ selected }}
              >
                <Text
                  style={[styles.rowText, selected && styles.rowTextSelected]}
                  numberOfLines={1}
                  maxFontSizeMultiplier={MAX_FONT_SCALE.content}
                >
                  {signal.label}
                </Text>
                {selected ? (
                  <AppIcon name="check" size="sm" color="textPrimary" decorative />
                ) : null}
              </Pressable>
            );
          })}
        </View>

        <Pressable
          style={({ pressed }) => [styles.tuneRow, pressed && styles.rowPressed]}
          onPress={onTuneFeed}
          accessibilityRole="button"
          accessibilityLabel={t('feed.tuneFeedRow')}
        >
          <Text style={styles.tuneText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {t('feed.tuneFeedRow')}
          </Text>
          <AppIcon concept="chevron-right" size="sm" color="textSecondary" decorative />
        </Pressable>
      </View>
    </BottomSheet>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  content: {
    paddingBottom: Space.xl },
  title: {
    paddingHorizontal: Space.md,
    paddingBottom: Space.xs,
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: FontFamily.semibold,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing },
  rowList: {
    marginHorizontal: Space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border },
  row: {
    minHeight: Control.row,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
    paddingHorizontal: Space.xs },
  rowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle },
  rowPressed: {
    backgroundColor: colors.surfaceAlt },
  rowText: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.regular,
    color: colors.textPrimary },
  rowTextSelected: {
    fontFamily: FontFamily.semibold },
  tuneRow: {
    minHeight: Control.row,
    marginTop: Space.xs,
    marginHorizontal: Space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
    paddingHorizontal: Space.xs },
  tuneText: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.medium,
    color: colors.textSecondary } });
