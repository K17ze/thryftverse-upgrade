import React from 'react';
import { View, Text, ScrollView } from 'react-native';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTheme } from '../../theme/ThemeContext';
import { createFilterStyles } from './filterStyles';
// Side-effect import: initializes i18next for this component's namespaced
// copy even when mounted outside the app shell (tests, previews).
import '../../i18n/i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';

/** One removable draft selection — the label is the value itself
 *  ("Nike", "8", "New", "£20 – £50"); the domain lives in the a11y label. */
export interface AppliedFilterChip {
  key: string;
  label: string;
  a11yRemoveLabel: string;
  onRemove: () => void;
}

interface Props {
  /** Draft selections shown as removable chips — one per facet value. */
  chips: AppliedFilterChip[];
  /** Clears the whole draft selection (the refinement panel's "Clear all"). */
  onClearAll: () => void;
}

// Applied-selection rail — the refinement grammar's selected-facets strip
// (eBay: `refinement_selected` + `refine_list_item_clear_all`). One hairline
// chip per draft selection with per-facet removal, trailing quiet
// "Clear all". Rendered only when a selection exists — honest by absence.
function FilterAppliedRailBase({ chips, onClearAll }: Props) {
  const { t } = useAppTranslation('filters');
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createFilterStyles(colors), [colors]);

  if (chips.length === 0) return null;

  return (
    <View style={styles.appliedRail}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.appliedRailScroll}
        keyboardShouldPersistTaps="handled"
      >
        {chips.map((chip) => (
          <View key={chip.key} style={styles.appliedChip}>
            <Text style={styles.appliedChipText} numberOfLines={1}>
              {chip.label}
            </Text>
            <AnimatedPressable
              style={styles.appliedChipRemove}
              onPress={chip.onRemove}
              disableAnimation
              activeOpacity={0.6}
              hapticFeedback="light"
              accessibilityRole="button"
              accessibilityLabel={chip.a11yRemoveLabel}
            >
              <AppIcon name="close" size={IconSize.micro} color="textMuted" accessible={false} />
            </AnimatedPressable>
          </View>
        ))}
        <AnimatedPressable
          style={styles.appliedClearAll}
          onPress={onClearAll}
          disableAnimation
          activeOpacity={0.6}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel={t('applied.clearAllA11y')}
        >
          <Text style={styles.appliedClearAllText}>{t('applied.clearAll')}</Text>
        </AnimatedPressable>
      </ScrollView>
    </View>
  );
}

const FilterAppliedRail = React.memo(FilterAppliedRailBase);
FilterAppliedRail.displayName = 'FilterAppliedRail';
export { FilterAppliedRail };
