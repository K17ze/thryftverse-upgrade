import React from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space } from '../../theme/designTokens';
import { AppButton } from '../ui/AppButton';
import { createFilterStyles } from './filterStyles';
// Side-effect import: initializes i18next for this component's namespaced
// copy even when mounted outside the app shell (tests, previews).
import '../../i18n/i18n';

interface Props {
  /** 'Loading options...' | 'Apply filters' | `Show ${count} items`. */
  applyLabel: string;
  /** showFilterLoadingState — disables and dims Apply. */
  applyDisabled: boolean;
  onApply: () => void;
}

// Sticky bottom dock content — a single full-width primary CTA, the
// refinement panel's pinned "Show results" button (Reset lives in the
// sheet header; the dock carries no secondary chrome). Positioning lives
// with the caller (the sheet's dock wrapper); this owns the safe-area-aware
// padding.
function FilterFooterBase({ applyLabel, applyDisabled, onApply }: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createFilterStyles(colors), [colors]);
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, Space.md) }]}>
      <AppButton
        style={[styles.applyBtn, applyDisabled && styles.applyBtnDisabled]}
        title={applyLabel}
        titleStyle={[styles.applyBtnText, applyDisabled && styles.applyBtnTextDisabled]}
        onPress={onApply}
        disabled={applyDisabled}
        variant="primary"
        size="lg"
        align="center"
        accessibilityLabel={applyLabel}
      />
    </View>
  );
}

const FilterFooter = React.memo(FilterFooterBase);
FilterFooter.displayName = 'FilterFooter';
export { FilterFooter };
