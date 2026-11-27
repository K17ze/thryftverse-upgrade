import React, { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppSearchBar } from '../ui/AppSearchBar';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { Control, HitSlop, PressScale } from '../../theme/designTokens';
import { MAX_FONT_SCALE } from '../../theme/typography.v2';
import { createUnifiedDiscoveryStyles } from '../../presentation/unifiedDiscoveryStyles';
// Side-effect import: initializes i18next so namespaced copy resolves even
// when the header mounts outside the app shell (tests, previews).
import '../../i18n/i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// ============================================================================
// SEARCH HEADER — one 44-48pt band: transparent Back target, one field and
// the single trailing Refine affordance (Pinterest search = Back + field +
// Refine; HIG search-fields = Search icon + Clear + scope/filter access).
// No filled container and no separate chrome row: the field's only resting
// boundary is a 1pt baseline that darkens on focus, the camera stays mounted
// at the field's trailing edge even with a query (Clear is also available),
// and FlagshipScreen's own scroll hairline separates the header once the feed
// moves.
// ============================================================================

interface Props {
  query: string;
  onQueryChange: (query: string) => void;
  onSearchFocusChange: (focused: boolean) => void;
  onSubmitSearch: () => void;
  onBack: () => void;
  onVisualSearch: () => void;
  /** Search-mode only: opens the filter sheet from the search band. Browse
   *  mode omits it, so that header stays Back + field + camera. */
  onRefine?: () => void;
  /** Drives the Refine label's truthful active state (never a bare badge). */
  activeFilterCount?: number;
}

export function DiscoverySearchHeader({
  query,
  onQueryChange,
  onSearchFocusChange,
  onSubmitSearch,
  onBack,
  onVisualSearch,
  onRefine,
  activeFilterCount = 0 }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('search');
  const styles = useMemo(() => createUnifiedDiscoveryStyles(colors), [colors]);
  const [isFocused, setIsFocused] = useState(false);

  const handleFocusChange = (focused: boolean) => {
    setIsFocused(focused);
    onSearchFocusChange(focused);
  };

  return (
    <View style={styles.headerRow}>
      <AnimatedPressable
        style={styles.headerBtn}
        onPress={onBack}
        accessibilityRole="button"
        accessibilityLabel={t('common:navigation.back')}
        accessibilityHint={t('navigation.backHint')}
        scaleValue={PressScale.icon}
        hapticFeedback="light"
        activeOpacity={0.62}
      >
        <AppIcon concept="back" size={IconSize.lg} color="textPrimary" accessible={false} />
      </AnimatedPressable>
      <View style={[styles.searchFieldWrap, isFocused && styles.searchFieldWrapFocused]}>
        <AppSearchBar
          placeholder={t('placeholderEverything')}
          value={query}
          onChangeText={onQueryChange}
          // AppSearchBar clears via onChangeText without dismissing focus.
          onCameraPress={onVisualSearch}
          containerStyle={styles.searchField}
          inputProps={{
            autoCapitalize: 'none',
            autoCorrect: false,
            maxLength: 120,
            returnKeyType: 'search',
            onFocus: () => handleFocusChange(true),
            onBlur: () => handleFocusChange(false),
            onSubmitEditing: onSubmitSearch }}
        />
      </View>
      {onRefine ? (
        <AnimatedPressable
          style={styles.headerRefineBtn}
          onPress={onRefine}
          accessibilityRole="button"
          accessibilityLabel={activeFilterCount > 0
            ? t('filters.a11yTriggerWithCount', { count: activeFilterCount })
            : t('filters.a11yTrigger')}
          accessibilityHint={t('filters.openSheetHint')}
          scaleValue={PressScale.icon}
          hapticFeedback="light"
          hitSlop={HitSlop.around(Control.hit, HitSlop.floor)}
          activeOpacity={0.62}
        >
          <AppIcon
            concept="options"
            size="standard"
            color={activeFilterCount > 0 ? 'brand' : 'textSecondary'}
            accessible={false}
          />
          <Text
            style={[styles.headerRefineText, activeFilterCount > 0 && styles.headerRefineTextActive]}
            maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
          >
            {activeFilterCount > 0
              ? t('filters.triggerWithCount', { count: activeFilterCount })
              : t('filters.trigger')}
          </Text>
        </AnimatedPressable>
      ) : null}
    </View>
  );
}
