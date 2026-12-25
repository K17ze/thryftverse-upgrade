import React from 'react';
import { View, Text } from 'react-native';
import { AppInput } from '../ui/AppInput';
import { AppButton } from '../ui/AppButton';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { CachedImage } from '../CachedImage';
import { PriceInput } from '../ui/PriceInput';
import { SellPickerRow, SellHairline } from '../sell/SellFieldChrome';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, HitSlop } from '../../theme/designTokens';
import { MAX_FONT_SCALE } from '../../theme/typography.v2';
import { t } from '../../i18n';
import { validateBulkListing, type BulkListingItem } from '../../services/bulkListingApi';
import type { TaxonomyNode } from '../../contracts/taxonomy';
import { bulkListingStyles as styles, useBulkListingThemedStyles } from './bulkListingStyles';

interface BulkDraftSheetProps {
  form: BulkListingItem;
  setForm: React.Dispatch<React.SetStateAction<BulkListingItem>>;
  onPickPhotos: () => void;
  /** Server media spec's maxCount — the photo cap, never hardcoded. */
  maxPhotos: number;
  onRemovePhoto: (index: number) => void;
  onOpenPicker: (mode: 'Category' | 'Subcategory' | 'Condition' | 'Brand' | 'Size') => void;
  /** Children of the picked root category — the Type row only renders when
   *  the category actually has children (same reveal rule as the sell form). */
  subcategoryOptions: string[];
  /** Taxonomy category nodes — the live error preview evaluates the same
   *  policy-aware completeness as saveForm/publishAll. */
  categories: TaxonomyNode[];
  onSave: () => void;
  onCancel: () => void;
  isEditing: boolean;
}

/**
 * The add/edit draft sheet body — the sell form's flat field grammar (label
 * over input, hairline-separated picker rows), not bordered boxes: one
 * system across the listing department. The live validation preview runs the
 * same policy-aware check the save path runs, so a shoes draft missing size
 * is flagged here before it can be added.
 */
export function BulkDraftSheet({
  form,
  setForm,
  onPickPhotos,
  maxPhotos,
  onRemovePhoto,
  onOpenPicker,
  subcategoryOptions,
  categories,
  onSave,
  onCancel,
  isEditing }: BulkDraftSheetProps) {
  const { colors } = useAppTheme();
  const themed = useBulkListingThemedStyles();
  const validation = validateBulkListing(form, { categories });
  // Errors only once the seller has started the draft — an untouched form is
  // not a wall of red.
  const showErrors = !validation.valid && (form.title !== '' || form.price > 0 || form.images.length > 0);

  return (
    <View style={styles.formWrap}>
      <Text style={[styles.formTitle, themed.formTitle]} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
        {isEditing ? t('bulkListing.editDraft') : t('bulkListing.newDraft')}
      </Text>

      {/* Photos */}
      <View style={styles.photoRow}>
        {form.images.map((uri, i) => (
          <View key={`${uri}-${i}`} style={[styles.photoTile, themed.photoTile]}>
            <CachedImage uri={uri} style={styles.photoImg} containerStyle={styles.photoImgWrap} contentFit="cover" />
            <AnimatedPressable
              style={[styles.photoRemove, themed.photoRemove]}
              hitSlop={HitSlop.around(Space.md + 2)}
              onPress={() => onRemovePhoto(i)}
              accessibilityRole="button"
              accessibilityLabel={t('bulkListing.a11y.removePhoto')}
            >
              <AppIcon name="close" size={IconSize.micro} color="textInverse" accessible={false} />
            </AnimatedPressable>
          </View>
        ))}
        {form.images.length < maxPhotos && (
          <AnimatedPressable
            style={[styles.photoAdd, themed.photoAdd]}
            onPress={onPickPhotos}
            accessibilityRole="button"
            accessibilityLabel={t('bulkListing.a11y.addPhotos')}
          >
            <AppIcon concept="camera" size={IconSize.md} color="brand" accessible={false} />
            <Text style={[styles.photoAddText, themed.photoAddText]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('bulkListing.add')}</Text>
          </AnimatedPressable>
        )}
      </View>

      <AppInput
        label={t('bulkListing.field.title')}
        value={form.title}
        onChangeText={(text) => setForm((prev) => ({ ...prev, title: text }))}
        placeholder={t('bulkListing.field.titlePlaceholder')}
        containerStyle={styles.fieldBlock}
      />

      <AppInput
        label={t('bulkListing.field.description')}
        value={form.description}
        onChangeText={(text) => setForm((prev) => ({ ...prev, description: text }))}
        placeholder={t('bulkListing.field.descPlaceholder')}
        multiline
        containerStyle={styles.fieldBlock}
        inputStyle={{ minHeight: Space.xxl + Space.xxl }}
      />

      {/* Price — `form.price` publishes as `priceGbp` verbatim, so the
          in-field glyph names GBP (DEP-048). */}
      <View style={styles.fieldBlock}>
        <Text style={[styles.fieldLabel, themed.fieldLabel]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
          {t('bulkListing.field.price', { code: 'GBP' })}
        </Text>
        <PriceInput
          variant="field"
          currencyCode="GBP"
          value={form.price > 0 ? String(form.price) : ''}
          onChangeText={(text) => {
            // Strict single parse — a multi-dot entry is NaN, never silently
            // truncated into a price the seller didn't type.
            const numeric = Number(text.replace(/[^0-9.]/g, ''));
            setForm((prev) => ({ ...prev, price: Number.isFinite(numeric) ? numeric : 0 }));
          }}
          placeholder="0.00"
          accessibilityLabel={t('bulkListing.a11y.editPrice')}
        />
      </View>

      {/* Taxonomy — the sell form's flat picker rows. Brand and size are the
          vocabulary's open fields (the write path accepts off-taxonomy
          values, kept via the picker's custom-entry row); category/condition
          are closed vocabularies. */}
      <SellPickerRow
        label={t('bulkListing.field.brand')}
        value={form.brand}
        placeholder={t('bulkListing.select')}
        status="none"
        onPress={() => onOpenPicker('Brand')}
        accessibilityLabel={t('bulkListing.a11y.selectBrand')}
      />
      <SellHairline />
      <SellPickerRow
        label={t('bulkListing.field.category')}
        value={form.category}
        placeholder={t('bulkListing.select')}
        status="none"
        onPress={() => onOpenPicker('Category')}
        accessibilityLabel={t('bulkListing.a11y.selectCategory')}
      />
      <SellHairline />
      <SellPickerRow
        label={t('bulkListing.field.condition')}
        value={form.condition}
        placeholder={t('bulkListing.select')}
        status="none"
        onPress={() => onOpenPicker('Condition')}
        accessibilityLabel={t('bulkListing.a11y.selectCondition')}
      />
      {/* Type — second-level taxonomy, only when the picked category has
          children. The value also feeds the category-policy check, so a
          size-bound type like Shoes can't publish without a size. */}
      {subcategoryOptions.length > 0 && (
        <>
          <SellHairline />
          <SellPickerRow
            label={t('bulkListing.field.subcategory')}
            value={form.subcategory}
            placeholder={t('bulkListing.select')}
            status="none"
            onPress={() => onOpenPicker('Subcategory')}
            accessibilityLabel={t('bulkListing.a11y.selectSubcategory')}
          />
        </>
      )}
      <SellHairline />
      <SellPickerRow
        label={t('bulkListing.field.size')}
        value={form.size}
        placeholder={t('bulkListing.select')}
        status="none"
        onPress={() => onOpenPicker('Size')}
        accessibilityLabel={t('bulkListing.a11y.selectSize')}
      />

      {showErrors && (
        <View style={styles.formErrorList} accessibilityLiveRegion="polite">
          {validation.errors.map((err, i) => (
            <Text key={i} style={[styles.formErrorText, themed.formErrorText]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {err}
            </Text>
          ))}
        </View>
      )}

      <View style={styles.formActions}>
        <AppButton title={t('bulkListing.cancel')} variant="ghost" size="md" onPress={onCancel} style={{ flex: 1 }} />
        <AppButton
          title={isEditing ? t('bulkListing.saveChanges') : t('bulkListing.addToBatch')}
          variant="primary"
          size="md"
          onPress={onSave}
          style={{ flex: 1 }}
          hapticFeedback="light"
        />
      </View>
    </View>
  );
}