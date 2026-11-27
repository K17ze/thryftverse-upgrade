import React from 'react';
import { View, Text, type LayoutChangeEvent } from 'react-native';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { PickerMode } from '../../utils/sellScreenLogic';
import { SellPickerRow, SellHairline } from './SellFieldChrome';
import { sellFormStyles as styles, useSellFormThemedStyles } from './sellFormStyles';

interface SellDetailsSectionProps {
  /** Display labels — the screen resolves the stored taxonomy ids through
   *  the vocabulary so the row never renders a kebab-case id. */
  categoryLabel: string;
  subcategoryLabel: string;
  /** False when the picked root has no children — the type row hides. */
  hasSubcategoryOptions: boolean;
  brand: string;
  size: string;
  /** Category-policy flags — brand/size read "optional" where the policy
   *  allows brandless/sizeless listings. */
  brandlessValid: boolean;
  sizelessValid: boolean;
  /** Keyed error record — the section reads category/size. */
  errors: Record<string, string>;
  onOpenPicker: (mode: Exclude<PickerMode, null>) => void;
  onSectionLayout?: (e: LayoutChangeEvent) => void;
}

/**
 * PRODUCT DETAILS — the attribute-pill block in Depop's ordering
 * (media → description → pills → size/qty → price). Category, type (the
 * taxonomy leaf stored as `subcategory`), brand and size open the shared
 * BottomSheetPicker; filled rows show a check, unfilled rows state
 * required/optional honestly from the category policy.
 */
export function SellDetailsSection({
  categoryLabel,
  subcategoryLabel,
  hasSubcategoryOptions,
  brand,
  size,
  brandlessValid,
  sizelessValid,
  errors,
  onOpenPicker,
  onSectionLayout,
}: SellDetailsSectionProps) {
  const themed = useSellFormThemedStyles();
  const { t } = useAppTranslation('listing');
  return (
    <View style={styles.sectionGroup} onLayout={onSectionLayout}>
      <Text style={[styles.sectionHeading, themed.sectionHeading]}>{t('create.details')}</Text>

      <SellPickerRow
        label={t('create.category')}
        value={categoryLabel}
        placeholder={t('create.selectCategory')}
        status={categoryLabel ? 'filled' : 'required'}
        onPress={() => onOpenPicker('Category')}
        accessibilityLabel={t('create.selectCategory')}
      />
      {errors.category ? <Text style={[styles.fieldError, themed.fieldError]}>{errors.category}</Text> : null}

      {/* "Type" — taxonomy leaf under the chosen root category. Only
          rendered when the category actually has children; this is the
          value the listings table stores as `subcategory`, which is
          what subcategory browse pages filter on. */}
      {hasSubcategoryOptions ? (
        <>
          <SellHairline />
          <SellPickerRow
            label={t('create.subcategory')}
            value={subcategoryLabel}
            placeholder={t('create.selectSubcategory')}
            status={subcategoryLabel ? 'filled' : 'optional'}
            onPress={() => onOpenPicker('Subcategory')}
            accessibilityLabel={t('create.selectSubcategory')}
          />
        </>
      ) : null}
      <SellHairline />

      <SellPickerRow
        label={t('create.brand')}
        value={brand}
        placeholder={t('create.selectBrand')}
        status={brand ? 'filled' : brandlessValid ? 'optional' : 'required'}
        onPress={() => onOpenPicker('Brand')}
        accessibilityLabel={t('create.selectBrand')}
      />
      {!brand ? (
        <Text style={[styles.fieldHelper, themed.fieldHelper]}>
          {brandlessValid
            ? t('create.brandHelperOptional')
            : t('create.brandHelperRequired')}
        </Text>
      ) : null}
      <SellHairline />

      <SellPickerRow
        label={t('create.size')}
        value={size}
        placeholder={t('create.selectSize')}
        status={size ? 'filled' : sizelessValid ? 'optional' : 'required'}
        onPress={() => onOpenPicker('Size')}
        accessibilityLabel={t('create.selectSize')}
      />
      {errors.size ? <Text style={[styles.fieldError, themed.fieldError]}>{errors.size}</Text> : null}
      <SellHairline />
    </View>
  );
}
