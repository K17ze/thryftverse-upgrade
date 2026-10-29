import React from 'react';
import { View, Text, TextInput } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { t as legacyT } from '../../i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { EditListingFieldLabel } from './EditListingFieldChrome';
import { EDIT_LISTING_DESCRIPTION_MAX } from './editListingViewModels';
import { editListingStyles as styles, useEditListingThemedStyles } from './editListingStyles';

interface EditListingDescriptionSectionProps {
  description: string;
  onChangeDescription: (v: string) => void;
  isEditingRestricted: boolean;
}

/**
 * The DESCRIPTION section of the edit-listing form: multiline input plus the
 * live character counter with its three-tier copy (min/more/count).
 * Extracted verbatim from EditListingScreen.
 */
export function EditListingDescriptionSection({
  description,
  onChangeDescription,
  isEditingRestricted,
}: EditListingDescriptionSectionProps) {
  const { t } = useAppTranslation('listing');
  const { colors } = useAppTheme();
  const themed = useEditListingThemedStyles();
  const trimmedLen = description.trim().length;

  return (
    <View style={styles.sectionGroup}>
      <Text style={[styles.sectionHeading, themed.sectionHeading]}>{t('listing:create.description')}</Text>
      <View style={styles.fieldGroup}>
        <EditListingFieldLabel
          label={t('listing:create.description')}
          status={trimmedLen >= 10 ? 'filled' : 'required'}
        />
        <TextInput
          style={[styles.descInput, themed.descInput, isEditingRestricted && styles.fieldInputDisabled]}
          value={description}
          onChangeText={onChangeDescription}
          placeholder={t('listing:edit.descriptionPlaceholder')}
          placeholderTextColor={colors.textMuted}
          multiline
          numberOfLines={4}
          textAlignVertical="top"
          maxLength={EDIT_LISTING_DESCRIPTION_MAX}
          editable={!isEditingRestricted}
        />
        <Text style={[styles.charCount, trimmedLen < 10 ? themed.charCountWarn : themed.charCount]}>
          {trimmedLen < 10 ? legacyT('listing.create.charCountMin', { count: trimmedLen }) : description.length < 60 ? legacyT('listing.create.charCountMore', { count: description.length }) : legacyT('listing.create.charCount', { count: description.length })}
        </Text>
      </View>
    </View>
  );
}
