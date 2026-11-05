import React from 'react';
import { View, Text, type LayoutChangeEvent } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { DebouncedTextInput } from '../ui/DebouncedTextInput';
import { t } from '../../i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { SellFieldLabel, SellHairline } from './SellFieldChrome';
import { sellFormStyles as styles, useSellFormThemedStyles } from './sellFormStyles';

/** Create-path title cap — mirrors the edit form's 80-char ceiling and the
 *  server-side limit (E3: create had no cap while edit enforced 80). */
export const SELL_TITLE_MAX = 80;

interface SellTitleSectionProps {
  title: string;
  onChangeTitle: (text: string) => void;
  /** Fires on every keystroke (pre-debounce) so the screen can clear the
   *  field error without waiting for the debounced commit. */
  onImmediateChange: () => void;
  error?: string;
  onSectionLayout?: (e: LayoutChangeEvent) => void;
}

/**
 * First identity field — leads the authored core right after media so the
 * seller can start describing the item immediately. Capped at 80 chars
 * with a live `n/80` counter (eBay grammar: the cap is enforced
 * server-side too; the input must not silently truncate).
 */
export function SellTitleSection({
  title,
  onChangeTitle,
  onImmediateChange,
  error,
  onSectionLayout,
}: SellTitleSectionProps) {
  const { colors } = useAppTheme();
  const themed = useSellFormThemedStyles();
  const { t: tSell } = useAppTranslation('sell');
  return (
    <View style={styles.sectionGroup} onLayout={onSectionLayout}>
      <View style={styles.fieldGroup}>
        <SellFieldLabel
          label={t('listing.create.listingTitle')}
          status={title.trim().length > 0 ? 'filled' : 'required'}
        />
        <DebouncedTextInput
          style={[styles.fieldInput, themed.fieldInput]}
          value={title}
          debounceMs={300}
          onImmediateChange={onImmediateChange}
          onChangeText={onChangeTitle}
          placeholder={t('listing.create.titlePlaceholder')}
          placeholderTextColor={colors.textMuted}
          returnKeyType="next"
          maxLength={SELL_TITLE_MAX}
          accessibilityLabel={t('listing.create.listingTitle')}
        />
        <Text style={[styles.charCount, themed.charCount]}>
          {tSell('form.counter', { count: title.length, max: SELL_TITLE_MAX })}
        </Text>
        {error ? <Text style={[styles.fieldError, themed.fieldError]}>{error}</Text> : null}
        {title.trim().length > 0 && title.trim().length < 10 ? (
          <Text style={[styles.fieldHelper, themed.fieldHelper]}>{t('listing.create.descriptionHelper')}</Text>
        ) : null}
        <SellHairline />
      </View>
    </View>
  );
}
