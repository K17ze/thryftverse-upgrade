import React, { useState } from 'react';
import { View, Text, ScrollView, TextInput } from 'react-native';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { Control } from '../../theme/designTokens';
import { useSettingsPreferences } from '../../context/SettingsPreferencesContext';
import { useToast } from '../../context/ToastContext';
import type { FilterPreset } from '../../preferences/settingsPreferences';
import type { ConditionOption, SortOption } from './filterTypes';
import { createFilterStyles } from './filterStyles';
// Side-effect import: initializes i18next for this component's namespaced
// copy even when mounted outside the app shell (tests, previews).
import '../../i18n/i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { IconSize } from '../../theme/iconTokens';

interface Props {
  /** Whether any filter selection is active — gates the "Save current" affordances. */
  hasActiveSelection: boolean;
  /** Current draft selection snapshot written into a saved preset. */
  selection: {
    sort: SortOption;
    brands: string[];
    sizes: string[];
    condition: ConditionOption;
    priceMin: number | null;
    priceMax: number | null;
    openToOffers?: boolean;
    freeDelivery?: boolean;
    minSellerRating?: number | null;
  };
  /** Applies a preset's full selection values to the draft selection. */
  onApplyPreset: (preset: FilterPreset) => void;
}

// Filter presets — quick apply chips + save-current flow. Owns the
// save-in-progress name input state; the applied selection lives upstream.
function FilterPresetsBase({ hasActiveSelection, selection, onApplyPreset }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('filters');
  const styles = React.useMemo(() => createFilterStyles(colors), [colors]);
  const { filterPresets, saveFilterPreset, removeFilterPreset } = useSettingsPreferences();
  const { show } = useToast();
  const [isSavingPreset, setIsSavingPreset] = useState(false);
  const [presetName, setPresetName] = useState('');

  const handleApplyPreset = (preset: FilterPreset) => {
    onApplyPreset(preset);
    show(t('presets.appliedToast', { name: preset.name }), 'success');
  };

  const handleSavePreset = () => {
    const trimmed = presetName.trim();
    if (!trimmed) return;
    saveFilterPreset({
      name: trimmed,
      sort: selection.sort,
      brands: selection.brands,
      sizes: selection.sizes,
      condition: selection.condition,
      priceMin: selection.priceMin,
      priceMax: selection.priceMax,
      openToOffers: selection.openToOffers,
      freeDelivery: selection.freeDelivery,
      minSellerRating: selection.minSellerRating });
    show(t('presets.savedToast', { name: trimmed }), 'success');
    setPresetName('');
    setIsSavingPreset(false);
  };

  return (
    <>
      {/* Filter presets — quick apply chips + save current */}
      {(filterPresets.length > 0 || isSavingPreset) && (
        <View style={styles.presetsWrap}>
          <View style={styles.presetsHeaderRow}>
            <Text style={styles.presetsLabel}>{t('presets.title')}</Text>
            {!isSavingPreset && hasActiveSelection && (
              <AnimatedPressable
                onPress={() => setIsSavingPreset(true)}
                accessibilityLabel={t('presets.saveA11y')}
                accessibilityRole="button"
              >
                <Text style={styles.presetsSaveLink}>{t('presets.saveCurrent')}</Text>
              </AnimatedPressable>
            )}
          </View>

          {isSavingPreset ? (
            <View style={styles.presetInputWrap}>
              <TextInput
                style={styles.presetInput}
                placeholder={t('presets.namePlaceholder')}
                placeholderTextColor={colors.textMuted}
                value={presetName}
                onChangeText={setPresetName}
                autoFocus
                maxLength={30}
                returnKeyType="done"
                onSubmitEditing={handleSavePreset}
              />
              <AnimatedPressable
                style={[styles.presetSaveBtn, !presetName.trim() && styles.presetSaveBtnDisabled]}
                onPress={handleSavePreset}
                accessibilityLabel={t('presets.save')}
                accessibilityRole="button"
              >
                <AppIcon concept="check" size={Control.iconCompact} color={colors.surface} accessible={false} />
              </AnimatedPressable>
              <AnimatedPressable
                style={styles.presetCancelBtn}
                onPress={() => { setIsSavingPreset(false); setPresetName(''); }}
                accessibilityLabel={t('presets.cancel')}
                accessibilityRole="button"
              >
                <AppIcon name="close" size={Control.iconCompact} color={colors.textMuted} accessible={false} />
              </AnimatedPressable>
            </View>
          ) : (
            <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.presetsScroll}>
              {filterPresets.map((preset) => (
                <View key={preset.id} style={styles.presetChipWrap}>
                  <AnimatedPressable
                    style={styles.presetChip}
                    onPress={() => handleApplyPreset(preset)}
                    accessibilityLabel={t('presets.applyA11y', { name: preset.name })}
                    accessibilityRole="button"
                  >
                    <AppIcon name="bookmark" size={IconSize.micro} color={colors.brand} accessible={false} />
                    <Text style={styles.presetChipText} numberOfLines={1}>{preset.name}</Text>
                  </AnimatedPressable>
                  <AnimatedPressable
                    style={styles.presetRemoveBtn}
                    onPress={() => removeFilterPreset(preset.id)}
                    accessibilityLabel={t('presets.removeA11y', { name: preset.name })}
                    accessibilityRole="button"
                  >
                    <AppIcon name="close-circle" size={IconSize.sm} color={colors.textMuted} accessible={false} />
                  </AnimatedPressable>
                </View>
              ))}
            </ScrollView>
          )}
        </View>
      )}

      {/* Inline "Save current" entry when no presets exist yet */}
      {filterPresets.length === 0 && !isSavingPreset && hasActiveSelection && (
        <AnimatedPressable
          style={styles.presetsEmptyCta}
          onPress={() => setIsSavingPreset(true)}
          accessibilityLabel={t('presets.saveA11y')}
          accessibilityRole="button"
        >
          <AppIcon concept="bookmark" size={Control.iconCompact} color={colors.brand} accessible={false} />
          <Text style={styles.presetsEmptyCtaText}>{t('presets.emptyCta')}</Text>
        </AnimatedPressable>
      )}
    </>
  );
}

const FilterPresets = React.memo(FilterPresetsBase);
FilterPresets.displayName = 'FilterPresets';
export { FilterPresets };
