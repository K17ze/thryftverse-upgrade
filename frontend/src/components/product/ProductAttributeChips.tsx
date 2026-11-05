import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Control, Space, Radius } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

export interface ProductAttributeChipsProps {
  size?: string;
  condition?: string;
  category?: string;
  colour?: string;
  material?: string;
  /** When provided, the size chip becomes tappable and opens the size guide */
  onSizePress?: () => void;
}

export function ProductAttributeChips({
  size,
  condition,
  category,
  colour,
  material,
  onSizePress }: ProductAttributeChipsProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const chips: { label: string; value: string; onPress?: () => void }[] = [];
  if (size) chips.push({ label: 'Size', value: size, onPress: onSizePress });
  if (condition) chips.push({ label: 'Condition', value: condition });
  if (category) chips.push({ label: 'Category', value: category });
  if (colour) chips.push({ label: 'Colour', value: colour });
  if (material) chips.push({ label: 'Material', value: material });

  if (chips.length === 0) return null;

  return (
    <View style={styles.container}>
      {chips.map((chip) => {
        const isTappable = !!chip.onPress;
        const content = (
          <View style={[styles.chip, isTappable && styles.chipTappable]}>
            <View style={styles.chipLabelRow}>
              <Text style={styles.chipLabel}>{chip.label}</Text>
              {isTappable ? (
                <View style={styles.chipGuideIcon}>
                  <AppIcon name="resize-outline" size="micro" color="brand" decorative />
                </View>
              ) : null}
            </View>
            <Text style={styles.chipValue} numberOfLines={1}>
              {chip.value}
            </Text>
          </View>
        );

        if (isTappable && chip.onPress) {
          return (
            <Pressable
              key={chip.label}
              onPress={chip.onPress}
              style={({ pressed }) => [pressed && styles.chipPressed]}
              accessibilityRole="button"
              accessibilityLabel={`Size ${chip.value}, tap to view size guide`}
            >
              {content}
            </Pressable>
          );
        }

        return <View key={chip.label}>{content}</View>;
      })}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  container: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    gap: Space.sm },
  chip: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus,
    backgroundColor: colors.surface,
    borderRadius: Radius.md,
    minWidth: 80,
    minHeight: Control.row },
  chipTappable: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSubtle },
  chipPressed: {
    opacity: 0.7,
    transform: [{ scale: 0.97 }] },
  chipLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Space.xxs },
  chipLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted },
  chipGuideIcon: {
    width: 18,
    height: 18,
    borderRadius: Radius.lg,
    backgroundColor: colors.brandSubtle,
    alignItems: 'center',
    justifyContent: 'center' },
  chipValue: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary } });
}
