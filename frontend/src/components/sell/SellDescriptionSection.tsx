import React from 'react';
import { View, Text, type LayoutChangeEvent } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { DebouncedTextInput } from '../ui/DebouncedTextInput';
import { t } from '../../i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { SellFieldLabel, SellHairline } from './SellFieldChrome';
import { sellFormStyles as styles, useSellFormThemedStyles } from './sellFormStyles';

/** Create-path description cap — mirrors the edit form's 600-char ceiling
 *  and the server-side limit (E3: create had no cap while edit enforced 600). */
export const SELL_DESCRIPTION_MAX = 600;

interface SellDescriptionSectionProps {
  description: string;
  onChangeDescription: (text: string) => void;
  onImmediateChange: () => void;
  error?: string;
  onSectionLayout?: (e: LayoutChangeEvent) => void;
}

/**
 * Description — Depop order puts it ahead of the attribute pills
 * (listing_images_and_description groups photos+description as the
 * listing's authored core). The free-text field leads so sellers narrate
 * the item before they tag it. Capped at 600 chars; the counter shows the
 * remaining state the whole way (min-10 hint → detail hint → n/600).
 */
export function SellDescriptionSection({
  description,
  onChangeDescription,
  onImmediateChange,
  error,
  onSectionLayout,
}: SellDescriptionSectionProps) {
  const { colors } = useAppTheme();
  const themed = useSellFormThemedStyles();
  const { t: tSell } = useAppTranslation('sell');
  const trimmed = description.trim().length;
  return (
    <View style={styles.sectionGroup} onLayout={onSectionLayout}>
      <Text style={[styles.sectionHeading, themed.sectionHeading]}>{t('listing.create.description')}</Text>

      <View style={styles.fieldGroup}>
        <SellFieldLabel
          label={t('listing.create.description')}
          status={trimmed >= 10 ? 'filled' : 'required'}
        />
        <DebouncedTextInput
          style={[styles.fieldInput, themed.fieldInput, styles.fieldInputMultiline]}
          value={description}
          debounceMs={400}
          onImmediateChange={onImmediateChange}
          onChangeText={onChangeDescription}
          placeholder={t('listing.create.descriptionPlaceholder')}
          placeholderTextColor={colors.textMuted}
          multiline
          textAlignVertical="top"
          maxLength={SELL_DESCRIPTION_MAX}
          accessibilityLabel={t('listing.create.description')}
        />
        <Text style={[styles.fieldHelper, trimmed < 10 ? themed.charCountWarn : themed.fieldHelper]}>
          {trimmed < 10
            ? t('listing.create.charCountMin', { count: description.length })
            : description.length < 60
              ? t('listing.create.charCountMore', { count: description.length })
              : tSell('form.counter', { count: description.length, max: SELL_DESCRIPTION_MAX })}
        </Text>
        {error ? <Text style={[styles.fieldError, themed.fieldError]}>{error}</Text> : null}
        <SellHairline />
      </View>
    </View>
  );
}
