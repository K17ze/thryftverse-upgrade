import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import type { Ionicons } from '@expo/vector-icons';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { Control, Space, Radius } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface AudienceOption {
  /** Canonical value persisted to the account — never translated. */
  key: string;
  labelKey: string;
  subtitleKey: string;
  icon: keyof typeof Ionicons.glyphMap;
}

const AUDIENCE_OPTIONS: AudienceOption[] = [
  { key: 'Women', labelKey: 'audience.women.label', subtitleKey: 'audience.women.subtitle', icon: 'female-outline' },
  { key: 'Men', labelKey: 'audience.men.label', subtitleKey: 'audience.men.subtitle', icon: 'male-outline' },
  { key: 'Kids', labelKey: 'audience.kids.label', subtitleKey: 'audience.kids.subtitle', icon: 'happy-outline' },
  { key: 'All', labelKey: 'audience.all.label', subtitleKey: 'audience.all.subtitle', icon: 'grid-outline' },
];

interface AudiencePreferenceGridProps {
  selectedGenders: string[];
  onSelect: (gender: string) => void;
}

export function AudiencePreferenceGrid({
  selectedGenders,
  onSelect }: AudiencePreferenceGridProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('personalisation');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.grid}>
      {AUDIENCE_OPTIONS.map((option) => {
        const isSelected = selectedGenders.includes(option.key);
        const isAllExclusive = option.key === 'All';
        const label = t(option.labelKey);
        const subtitle = t(option.subtitleKey);
        return (
          <Pressable
            key={option.key}
            style={[
              styles.tile,
              isSelected && styles.tileSelected,
            ]}
            onPress={() => onSelect(option.key)}
            accessibilityRole="button"
            accessibilityState={{ selected: isSelected }}
            accessibilityLabel={t('audience.a11y', {
              label,
              subtitle,
              exclusive: isAllExclusive ? t('audience.a11yExclusive') : '',
              selected: isSelected ? t('audience.a11ySelected') : '' })}
          >
            <View style={styles.tileHeader}>
              <AppIcon
                name={option.icon}
                size={IconSize.md}
                color={isSelected ? 'textPrimary' : 'textSecondary'}
                accessible={false}
              />
              {isSelected && (
                <AppIcon name="check" size={IconSize.sm} color="textPrimary" accessible={false} />
              )}
            </View>
            <Text
              style={[
                styles.tileLabel,
                isSelected && styles.tileLabelSelected,
              ]}
            >
              {label}
            </Text>
            <Text style={styles.tileSubtitle} numberOfLines={2}>
              {subtitle}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Space.sm },
  tile: {
    width: '48%',
    flexGrow: 1,
    padding: Space.md,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    minHeight: Control.row },
  tileSelected: {
    borderColor: colors.textPrimary,
    backgroundColor: colors.surfaceAlt },
  tileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Space.sm },
  tileLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textSecondary,
    marginBottom: Space.xxs },
  tileLabelSelected: {
    color: colors.textPrimary },
  tileSubtitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    lineHeight: TypographyV2.meta.lineHeight } });
