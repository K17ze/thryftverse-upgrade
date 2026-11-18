import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import type { ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import {
  getListingModeDescription,
  getListingModeIcon,
  getListingModeLabel,
  type ListingMode,
} from '../../constants/listingModes';

interface ListingModeSelectorProps {
  mode: ListingMode;
  onChange: (mode: ListingMode) => void;
}

/**
 * Compact "Selling format" disclosure row.
 *
 * Per audit 04: "Do not make fixed-price / auction / Co-Own look like three
 * equal tabs if 90% of users use one mode. Recommended: default `Sell`;
 * compact 'Selling format' row; sheet: Fixed price / Auction / Co-Own;
 * after selection, only relevant fields render."
 *
 * This component renders a single compact row showing the current format
 * with a chevron. The parent opens a BottomSheetPicker to change the format.
 * The three-equal-tabs pattern is replaced by progressive disclosure.
 */
export function ListingModeSelector({ mode, onChange }: ListingModeSelectorProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const label = getListingModeLabel(mode);
  const icon = getListingModeIcon(mode);
  const description = getListingModeDescription(mode);

  return (
    <View style={styles.container}>
      <Pressable
        style={({ pressed }) => [styles.formatRow, pressed && { opacity: 0.6 }]}
        onPress={() => onChange(mode)}
        accessibilityRole="button"
        accessibilityLabel={`Selling format: ${label}. Tap to change.`}
        accessibilityHint="Opens format options"
      >
        <View style={styles.formatRowLeft}>
          <AppIcon
            name={icon}
            size={IconSize.md}
            color="textSecondary"
            opticalCenter
            accessible={false}
            style={styles.formatIcon}
          />
          <View style={styles.formatTextWrap}>
            <Text style={styles.formatLabel}>Selling format</Text>
            <Text style={styles.formatValue}>
              {label}
            </Text>
          </View>
        </View>
        <View style={styles.formatRowRight}>
          <Text style={styles.formatChange}>Change</Text>
          <AppIcon name="chevron-forward" size={IconSize.sm} color="textMuted" opticalCenter accessible={false} />
        </View>
      </Pressable>
      {description ? (
        <Text style={styles.modeDescription}>{description}</Text>
      ) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      paddingHorizontal: Space.md },
    // ── Compact format row ──
    // Per audit 04: progressive disclosure, not three equal tabs.
    // Flat inline row — no surface fill, no border (per §4 surface budget).
    // The row reads as a labeled value with a "Change" affordance.
    formatRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: Space.sm,
      minHeight: Control.row + Space.sm },
    formatRowLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.smPlus,
      flexShrink: 1 },
    formatIcon: {
      flexShrink: 0 },
    formatTextWrap: {
      flexShrink: 1,
      gap: Space.xxs },
    formatLabel: {
      fontSize: TypographyV2.label.size,
      lineHeight: TypographyV2.label.lineHeight,
      fontFamily: TypographyV2.label.fontFamily,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: TypographyV2.label.letterSpacing },
    formatValue: {
      fontSize: TypographyV2.bodyStrong.size,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary },
    formatRowRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      flexShrink: 0 },
    formatChange: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.brand },
    modeDescription: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      marginTop: Space.xs,
      paddingHorizontal: Space.xs } });
}
