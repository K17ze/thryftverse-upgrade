import React from 'react';
import { Text, View } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { MAX_FONT_SCALE } from '../../theme/typography.v2';
import { createFilterStyles } from './filterStyles';
import { groupedNumber } from '../../utils/currency';

interface Props {
  label: string;
  selected: boolean;
  onPress: () => void;
  onLongPress?: () => void;
  /** 'radio' — single-select lists (sort, condition, price presets);
   *  'checkbox' — multi-select lists (brand, size). */
  role: 'radio' | 'checkbox';
  /** 'row' spans the option list; 'cell' shares a two-column grid row. */
  layout?: 'row' | 'cell';
  /** Hairline separator under the option — omit on the last row. */
  showDivider?: boolean;
  /** Hairline at the leading edge — the second column of a grid row. */
  showLeadingDivider?: boolean;
  /** Quiet leading marker (e.g. the saved-size star). */
  marker?: React.ReactNode;
  /** Dynamic facet count — the eBay refinement panel's right-aligned
   *  Caption1 result count on each option (text_result_count). Rendered as
   *  quiet trailing meta "(n)" before the selection indicator; only shown
   *  when > 0 so unrepresented facet values stay clean. */
  count?: number;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}

// Quiet selectable option — the sheet's single option grammar. A hairline-
// separated row (or half-width grid cell) with the label doing the work and
// selection expressed as a brand check (radio) or a hairline checkbox
// square (multi-select), matching the auction FilterSheet idiom.
// No fills, no pills, no boxed options; 44pt target, 14–22pt visuals.
function FilterOptionRowBase({
  label,
  selected,
  onPress,
  onLongPress,
  role,
  layout = 'row',
  showDivider = true,
  showLeadingDivider = false,
  marker,
  count,
  accessibilityLabel,
  accessibilityHint }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('filters');
  const styles = React.useMemo(() => createFilterStyles(colors), [colors]);
  const countLabel = count != null && count > 0 ? groupedNumber(count, 0) : undefined;
  const optionLabel = accessibilityLabel ?? label;

  return (
    <AnimatedPressable
      style={[
        layout === 'cell' ? styles.optionCell : styles.optionRow,
        showDivider && styles.optionDivider,
        showLeadingDivider && styles.optionCellDivider]}
      onPress={onPress}
      onLongPress={onLongPress}
      disableAnimation
      activeOpacity={0.6}
      hapticFeedback={role === 'radio' ? 'selection' : 'light'}
      accessibilityRole={role}
      // Both roles report through `checked`: radios announced via `selected`
      // are silent on VoiceOver, which reserves that state for tabs.
      accessibilityState={{ checked: selected }}
      accessibilityLabel={countLabel
        ? t('catalogue.optionCount', { label: optionLabel, count: countLabel, defaultValue: '{{label}}, {{count}} matches' })
        : optionLabel}
      accessibilityHint={accessibilityHint}
    >
      {marker}
      <Text
        style={[styles.optionText, selected && styles.optionTextSelected]}
        numberOfLines={1}
        // The row's 56pt floor is a minHeight, so larger OS text grows the
        // row instead of being clipped by a fixed height.
        maxFontSizeMultiplier={MAX_FONT_SCALE.content}
      >
        {label}
      </Text>
      {countLabel ? (
        <Text style={styles.optionCount} accessibilityElementsHidden maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          ({countLabel})
        </Text>
      ) : null}
      {role === 'radio' ? (
        // Fixed slot so the label never reflows when the check toggles.
        <View style={styles.optionCheckSlot}>
          {selected ? (
            <AppIcon concept="check" size={IconSize.md} color="brand" accessible={false} />
          ) : null}
        </View>
      ) : (
        <View style={[styles.optionCheckbox, selected && styles.optionCheckboxSelected]}>
          {selected ? (
            <AppIcon concept="check" size={IconSize.xs} color="brand" accessible={false} />
          ) : null}
        </View>
      )}
    </AnimatedPressable>
  );
}

const FilterOptionRow = React.memo(FilterOptionRowBase);
FilterOptionRow.displayName = 'FilterOptionRow';
export { FilterOptionRow };
