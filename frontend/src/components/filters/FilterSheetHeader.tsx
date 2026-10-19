import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTheme } from '../../theme/ThemeContext';
import { Control } from '../../theme/designTokens';
// Side-effect import: initializes i18next for this component's namespaced
// copy even when mounted outside the app shell (tests, previews).
import '../../i18n/i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { createFilterStyles } from './filterStyles';

interface Props {
  /** Count of currently-active filter selections — drives the header badge. */
  activeFilterCount: number;
  /** Dismisses the sheet (same as a backdrop tap / pull-down). */
  onClose: () => void;
  /** Clears the whole draft selection — the refinement panel's header-level
   *  Reset ("Clear all" beside the title). Disabled when nothing is active. */
  onClearAll: () => void;
  clearAllDisabled: boolean;
}

// Extends the 44pt close target slightly beyond its box so the sheet's top
// corner stays forgiving.
const CLOSE_HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 };

// Fixed chrome at the top of the filter sheet: iOS grabber plus a single
// title row — left-aligned section title with the active-count badge, and
// on the trailing edge the header-level "Clear all" (the refinement panel's
// Reset) beside a transparent 44pt close target. The bottom dock carries
// only the single "Show results" CTA.
function FilterSheetHeaderBase({ activeFilterCount, onClose, onClearAll, clearAllDisabled }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('filters');
  const styles = React.useMemo(() => createFilterStyles(colors), [colors]);

  return (
    <>
      {/* Grabber — visual only, hidden from screen readers (house grammar). */}
      <View
        style={styles.handleContainer}
        accessible={false}
        importantForAccessibility="no-hide-descendants"
      >
        <View
          style={[
            styles.handle,
            { backgroundColor: colors.border }]}
        />
      </View>

      <View style={styles.header}>
        <View style={styles.headerTitleRow}>
          <Text style={styles.headerTitle} accessibilityRole="header">{t('title')}</Text>
          {activeFilterCount > 0 && (
            <View style={styles.activeCountBadge}>
              <Text style={styles.activeCountBadgeText}>{activeFilterCount}</Text>
            </View>
          )}
        </View>
        <View style={styles.headerTitleRow}>
          <Pressable
            style={styles.headerClearBtn}
            onPress={onClearAll}
            disabled={clearAllDisabled}
            hitSlop={CLOSE_HIT_SLOP}
            accessibilityRole="button"
            accessibilityLabel={t('clearAllA11y')}
            accessibilityState={{ disabled: clearAllDisabled }}
          >
            <Text style={[styles.headerClearText, clearAllDisabled && styles.headerClearTextDisabled]}>
              {t('clearAll')}
            </Text>
          </Pressable>
          <Pressable
            style={styles.closeBtn}
            onPress={onClose}
            hitSlop={CLOSE_HIT_SLOP}
            accessibilityRole="button"
            accessibilityLabel={t('closeA11y')}
          >
            <AppIcon name="close" size={Control.icon} color="textSecondary" accessible={false} />
          </Pressable>
        </View>
      </View>
    </>
  );
}

const FilterSheetHeader = React.memo(FilterSheetHeaderBase);
FilterSheetHeader.displayName = 'FilterSheetHeader';
export { FilterSheetHeader };
