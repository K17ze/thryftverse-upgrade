import React from 'react';
import { View, Text, TextInput, type LayoutChangeEvent } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppSwitch } from '../primitives';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { sanitizeDecimalInput } from '../../utils/currencyAuthoringFlows';
import { PriceInput } from '../ui/PriceInput';
import { CURRENCIES } from '../../constants/currencies';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import TagInputWithSuggestions from './TagInputWithSuggestions';
import { SustainabilityTags } from './SustainabilityTags';
import { SellDisclosureRow, SellFieldLabel, SellHairline } from './SellFieldChrome';
import { sellFormStyles as styles, useSellFormThemedStyles } from './sellFormStyles';
import type { ListingMode } from '../../constants/listingModes';
import type { AutocompleteSuggestion } from '../../services/searchAutocompleteApi';

interface SellEnhanceSectionProps {
  expanded: boolean;
  onToggle: () => void;
  /** Publish-blocking error living inside this collapsed section (today:
   *  the minOfferPct floor — F1's `enhanceError`). Rendered on the header
   *  row so it stays visible while the section is collapsed. */
  error?: string | null;
  listingMode: ListingMode;

  /* tags */
  tags: string[];
  tagInput: string;
  onTagInputChange: (text: string) => void;
  onTagSubmit: () => void;
  onRemoveTag: (tag: string) => void;
  tagSuggestions: AutocompleteSuggestion[];
  tagSuggestionsVisible: boolean;
  onSuggestionsVisibleChange: (visible: boolean) => void;
  onSuggestionsClear: () => void;
  onSuggestionPick: (suggestion: AutocompleteSuggestion) => void;

  /* sustainability — seller-asserted eco attributes (optional) */
  sustainabilityTags: string[];
  onSustainabilityTagsChange: (tags: string[]) => void;
  /** Seller-declared material composition + parcel weight (kg) — the same
   *  sustainability inputs the edit flow collects; the create contract has
   *  always accepted them (POST /listings materialComposition/weightKg). */
  materialComposition: string;
  onMaterialCompositionChange: (text: string) => void;
  weightKg: string;
  onWeightKgChange: (text: string) => void;

  /* offer economics (sell_now only) */
  originalPrice: string;
  onOriginalPriceChange: (text: string) => void;
  acceptsOffers: boolean;
  onAcceptsOffersChange: (value: boolean) => void;
  minOfferPct: string;
  onMinOfferPctChange: (text: string) => void;
  hasValidPrice: boolean;
  numericPrice: number;
  hasDiscount: boolean;
  discountPercent: number;
  minOfferPctError?: string;
  onSectionLayout?: (e: LayoutChangeEvent) => void;
}

/**
 * "Enhance your listing" — Depop's collapsed optional-extras disclosure
 * (`enhance_your_listing`; tip: "Help buyers find your item by tagging it
 * with extra details"). Carries hashtag tags, the sustainability selector
 * (the field the form used to collect and publish with no UI — E3),
 * original price and the offer floor — every one optional, off the
 * required spine. The header surfaces `enhanceError` so a collapsed
 * section's publish-blocking error is still discoverable.
 */
export function SellEnhanceSection({
  expanded,
  onToggle,
  error,
  listingMode,
  tags,
  tagInput,
  onTagInputChange,
  onTagSubmit,
  onRemoveTag,
  tagSuggestions,
  tagSuggestionsVisible,
  onSuggestionsVisibleChange,
  onSuggestionsClear,
  onSuggestionPick,
  sustainabilityTags,
  onSustainabilityTagsChange,
  materialComposition,
  onMaterialCompositionChange,
  weightKg,
  onWeightKgChange,
  originalPrice,
  onOriginalPriceChange,
  acceptsOffers,
  onAcceptsOffersChange,
  minOfferPct,
  onMinOfferPctChange,
  hasValidPrice,
  numericPrice,
  hasDiscount,
  discountPercent,
  minOfferPctError,
  onSectionLayout,
}: SellEnhanceSectionProps) {
  const { colors } = useAppTheme();
  const themed = useSellFormThemedStyles();
  const { t: tSell } = useAppTranslation('sell');
  const { t } = useAppTranslation('listing');
  const { currencySymbol } = useFormattedPrice();

  const pct = Number(minOfferPct);
  // `numericPrice` is the GBP list price (priceGbp on the wire) — the floor
  // hint must name GBP, not the reader's display currency.
  const floorHint = (() => {
    if (minOfferPct.trim() !== '' && hasValidPrice && Number.isInteger(pct) && pct >= 0 && pct <= 100) {
      return t('create.minOfferFloorHint', { amount: `${CURRENCIES.GBP.symbol}${((numericPrice * pct) / 100).toFixed(2)}` });
    }
    if (minOfferPct.trim() === '') {
      return t('create.minOfferHelper');
    }
    return null;
  })();

  return (
    <View style={styles.sectionGroup} onLayout={onSectionLayout}>
      <SellDisclosureRow
        label={t('create.enhanceTitle')}
        hint={t('create.enhanceHint')}
        expanded={expanded}
        onToggle={onToggle}
        accessibilityLabel={t('create.enhanceTitle')}
        accessibilityHint={t('create.enhanceHint')}
        error={error}
      />
      <SellHairline />

      {expanded ? (
        <>
          {/* Tags — Depop's "tagging it with extra details". They publish
              as description hashtags (composeDescriptionWithTags), the
              same mechanism Depop uses for tag discoverability. */}
          <View style={styles.fieldGroup}>
            <SellFieldLabel label={t('create.tags')} status="optional" />
            <TagInputWithSuggestions
              tags={tags}
              tagInput={tagInput}
              onTagInputChange={onTagInputChange}
              onTagSubmit={onTagSubmit}
              onRemoveTag={onRemoveTag}
              tagSuggestions={tagSuggestions}
              tagSuggestionsVisible={tagSuggestionsVisible}
              onSuggestionsVisibleChange={onSuggestionsVisibleChange}
              onSuggestionsClear={onSuggestionsClear}
              onSuggestionPick={onSuggestionPick}
            />
            <Text style={[styles.fieldHelper, themed.fieldHelper]}>{t('create.tagsHelper')}</Text>
            {tags.length > 0 && tags.length < 3 ? (
              <Text style={[styles.fieldHelper, themed.fieldHelper]}>{t('create.addMoreTags', { count: 3 - tags.length })}</Text>
            ) : null}
            <SellHairline />
          </View>

          {/* Sustainability — seller-asserted eco attributes. Optional; the
              field publishes through sustainabilityTags and previously had
              no UI on the create path at all. */}
          <View style={styles.fieldGroup}>
            <SellFieldLabel label={tSell('sustainability.label')} status="optional" />
            <SustainabilityTags
              selectedTags={sustainabilityTags}
              onTagsChange={onSustainabilityTagsChange}
            />
            <SellHairline />
          </View>

          {/* Material composition + parcel weight — the seller-declared
              sustainability inputs the edit flow already collects and the
              create contract always accepted. Same grammar as the edit
              section (label + optional status, hairline, decimal-pad weight).
              Weight feeds the parcel-size recommendation and the emissions
              impact; an empty field publishes nothing (never a fabricated 0). */}
          <View style={styles.fieldGroup}>
            <SellFieldLabel label={t('edit.materialComposition')} status={materialComposition.trim().length > 0 ? 'filled' : 'optional'} />
            <TextInput
              style={[styles.fieldInput, themed.fieldInput]}
              value={materialComposition}
              onChangeText={onMaterialCompositionChange}
              placeholder={t('edit.materialPlaceholder')}
              placeholderTextColor={colors.textMuted}
              returnKeyType="next"
            />
            <SellHairline />
          </View>

          <View style={styles.fieldGroup}>
            <SellFieldLabel label={t('edit.weight')} status={weightKg.trim().length > 0 ? 'filled' : 'optional'} />
            <TextInput
              style={[styles.fieldInput, themed.fieldInput]}
              value={weightKg}
              onChangeText={(v) => onWeightKgChange(sanitizeDecimalInput(v))}
              placeholder={t('edit.weightPlaceholder')}
              placeholderTextColor={colors.textMuted}
              keyboardType="decimal-pad"
            />
            <Text style={[styles.fieldHelper, themed.fieldHelper]}>{t('edit.impactHelper')}</Text>
            <SellHairline />
          </View>

          {/* No auto-relist toggle here, honestly: the composer promised
              "we'll relist it up to 3 times" but the relist engine
              (backend lib/listingClone.ts performAutoRelist) has no
              trigger — fixed-price listings never expire, so nothing ever
              reaches an "ended unsold" state to fire it. A control that
              promises behaviour the system lacks must not render (§11);
              the dormant engine and its contract stay documented there
              until a real terminal-unsold transition exists. */}

          {listingMode === 'sell_now' ? (
            <View style={styles.fieldGroup}>
              {/* Original price — discount framing against the list price;
                  labeled explicitly. */}
              <Text style={[styles.fieldLabel, themed.fieldLabel]}>{t('create.originalPrice')}</Text>
              {/* Persists as `originalPriceGbp` — GBP-denominated entry. */}
              <PriceInput
                variant="field"
                currencyCode="GBP"
                value={originalPrice}
                onChangeText={(v) => onOriginalPriceChange(sanitizeDecimalInput(v))}
                placeholder="0"
                maxLength={8}
                accessibilityLabel={t('create.originalPrice')}
              />
              {hasDiscount ? (
                <Text style={[styles.discountPreview, themed.discountPreview]}>{t('create.discountOffOriginal', { percent: discountPercent })}</Text>
              ) : null}
              {!originalPrice && hasValidPrice ? (
                <Text style={[styles.fieldHelper, themed.fieldHelper]}>{t('create.originalPriceHelper')}</Text>
              ) : null}
              <SellHairline />

              {/* ── Accept offers ──
                  Seller opt-out for the Make-offer path (migration 378).
                  Off closes offer creation server-side (OFFERS_DISABLED)
                  and hides the CTA on the PDP; the floor below only makes
                  sense while offers are on, so the row dims with the toggle. */}
              <AppSwitch
                value={acceptsOffers}
                onValueChange={onAcceptsOffersChange}
                label={t('create.acceptsOffersLabel')}
                testID="sell-accepts-offers"
              />
              <Text style={[styles.fieldHelper, themed.fieldHelper]}>
                {acceptsOffers
                  ? t('create.acceptsOffersHelperOn')
                  : t('create.acceptsOffersHelperOff')}
              </Text>

              {/* ── Minimum offer floor ──
                  Seller-declared % of list price below which offers are
                  rejected server-side (OFFER_BELOW_FLOOR). Optional — empty
                  means "no floor". Only editable while offers are open. */}
              <View style={!acceptsOffers ? styles.fieldMuted : undefined}>
                <Text style={[styles.fieldLabel, themed.fieldLabel]}>{t('create.minOfferLabel')}</Text>
                <View style={styles.priceInputRow}>
                  <TextInput
                    style={[styles.priceInput, themed.priceInput]}
                    placeholder={t('create.minOfferPlaceholder')}
                    placeholderTextColor={colors.textMuted}
                    keyboardType="number-pad"
                    value={minOfferPct}
                    onChangeText={onMinOfferPctChange}
                    editable={acceptsOffers}
                    maxLength={3}
                    accessibilityLabel={t('create.minOfferLabel')}
                  />
                  <Text style={[styles.currencySymbol, themed.currencySymbol]}>%</Text>
                </View>
                {floorHint ? (
                  <Text style={[styles.fieldHelper, themed.fieldHelper]}>{floorHint}</Text>
                ) : null}
                {minOfferPctError ? <Text style={[styles.fieldError, themed.fieldError]}>{minOfferPctError}</Text> : null}
              </View>
              <SellHairline />
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}
