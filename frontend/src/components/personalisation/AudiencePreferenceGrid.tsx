import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import type { Ionicons } from '@expo/vector-icons';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { Control, Space, Radius, State } from '../../theme/designTokens';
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
  /** True while the account write for a previous selection is still open. The
   *  tiles cannot be honoured during that window, so they are disabled rather
   *  than left looking live — a tile that presses and then deselects itself
   *  back reads as a control that does not work. */
  disabled?: boolean;
}

export function AudiencePreferenceGrid({
  selectedGenders,
  onSelect,
  disabled = false,
}: AudiencePreferenceGridProps) {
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
              disabled && styles.tileDisabled,
            ]}
            onPress={() => onSelect(option.key)}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityState={{ selected: isSelected, disabled }}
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
    // The tile sits inside the grouped SettingsSection card, which is itself
    // `surface` (438ef1472). A `surface` tile on a `surface` card is the same
    // colour on the same colour — the fill disappears and only the hairline
    // reads. `background` restores the tile's contrast against whatever
    // container it sits in, the relationship it was authored with on the flat
    // canvas. Selection stays the only persistent fill (surfaceAlt + strong
    // border + check).
    backgroundColor: colors.background,
    minHeight: Control.row },
  tileSelected: {
    borderColor: colors.textPrimary,
    backgroundColor: colors.surfaceAlt },
  // Canonical disabled dim — the same 0.48 every other disabled control in the
  // app uses, so a tile that cannot be written looks like one.
  tileDisabled: { opacity: State.disabledOpacity },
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
