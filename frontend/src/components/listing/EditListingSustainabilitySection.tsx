import React from 'react';
import { View, Text, TextInput } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { sanitizeDecimalInput } from '../../utils/currencyAuthoringFlows';
// The chip selector is the sell flow's component, imported (not
// reimplemented) so both surfaces toggle the same tag vocabulary.
import { SustainabilityTags } from '../sell/SustainabilityTags';
import {
  EditListingHairline,
  EditListingFieldLabel,
} from './EditListingFieldChrome';
import { editListingStyles as styles, useEditListingThemedStyles } from './editListingStyles';

interface EditListingSustainabilitySectionProps {
  tags: string[];
  onTagsChange: (tags: string[]) => void;
  materialComposition: string;
  onMaterialCompositionChange: (v: string) => void;
  weightKg: string;
  onWeightKgChange: (v: string) => void;
  isEditingRestricted: boolean;
}

/**
 * The SUSTAINABILITY section of the edit-listing form: the shared
 * eco-attribute chip selector plus the seller-declared material
 * composition and parcel weight inputs. Create publishes all three
 * through the publication contract and the PATCH schema accepts them
 * (sustainability_tags / material_composition / weight_kg), so edit
 * surfaces them rather than silently freezing creation-time values.
 * All three are optional — empty material/weight is omitted from the
 * PATCH, and an empty tag array clears the stored set.
 */
export function EditListingSustainabilitySection({
  tags,
  onTagsChange,
  materialComposition,
  onMaterialCompositionChange,
  weightKg,
  onWeightKgChange,
  isEditingRestricted,
}: EditListingSustainabilitySectionProps) {
  const { t } = useAppTranslation('listing');
  const { colors } = useAppTheme();
  const themed = useEditListingThemedStyles();

  return (
    <View style={styles.sectionGroup}>
      <Text style={[styles.sectionHeading, themed.sectionHeading]}>{t('listing:edit.sustainability')}</Text>

      <SustainabilityTags selectedTags={tags} onTagsChange={onTagsChange} />

      <View style={styles.fieldGroup}>
        <EditListingFieldLabel
          label={t('listing:edit.materialComposition')}
          status={materialComposition.trim().length > 0 ? 'filled' : 'optional'}
        />
        <TextInput
          style={[styles.fieldInput, themed.fieldInput, isEditingRestricted && styles.fieldInputDisabled]}
          value={materialComposition}
          onChangeText={onMaterialCompositionChange}
          placeholder={t('listing:edit.materialPlaceholder')}
          placeholderTextColor={colors.textMuted}
          returnKeyType="next"
          editable={!isEditingRestricted}
        />
        <EditListingHairline />
      </View>

      <View style={styles.fieldGroup}>
        <EditListingFieldLabel
          label={t('listing:edit.weight')}
          status={weightKg.trim().length > 0 ? 'filled' : 'optional'}
        />
        <TextInput
          style={[styles.fieldInput, themed.fieldInput, isEditingRestricted && styles.fieldInputDisabled]}
          value={weightKg}
          onChangeText={(v) => onWeightKgChange(sanitizeDecimalInput(v))}
          placeholder={t('listing:edit.weightPlaceholder')}
          placeholderTextColor={colors.textMuted}
          keyboardType="decimal-pad"
          editable={!isEditingRestricted}
        />
        <Text style={[styles.fieldRequiredHint, themed.fieldRequiredHint]}>
          {t('listing:edit.impactHelper')}
        </Text>
      </View>
    </View>
  );
}
