import React from 'react';
import { View, Text, TextInput, type LayoutChangeEvent } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppSwitch } from '../primitives';
import { t } from '../../i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { sanitizeDecimalInput } from '../../utils/currencyAuthoringFlows';
import { PriceInput } from '../price/PriceInput';
import { CURRENCIES } from '../../constants/currencies';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import TagInputWithSuggestions from './TagInputWithSuggestions';
import { SustainabilityTags } from './SustainabilityTags';
import { SellDisclosureRow, SellFieldLabel, SellHairline } from './SellFieldChrome';
import { sellFormStyles as styles, useSellFormThemedStyles } from './sellFormStyles';
import type { ListingMode } from '../listing/ListingModeSelector';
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

  /* auto-relist (GAP #9) — "if your item doesn't sell, relist up to 3
   *  times". Maps to `autoRelistMax: 3` on the wire. Optional so legacy
   *  callers/fixtures keep compiling; the row only renders when a change
   *  handler is supplied (an unwired toggle would be a dead control). */
  autoRelist?: boolean;
  onAutoRelistChange?: (value: boolean) => void;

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
  autoRelist,
  onAutoRelistChange,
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
  const { currencySymbol } = useFormattedPrice();

  const pct = Number(minOfferPct);
  // `numericPrice` is the GBP list price (priceGbp on the wire) — the floor
  // hint must name GBP, not the reader's display currency.
  const floorHint = (() => {
    if (minOfferPct.trim() !== '' && hasValidPrice && Number.isInteger(pct) && pct >= 0 && pct <= 100) {
      return t('listing.create.minOfferFloorHint', { amount: `${CURRENCIES.GBP.symbol}${((numericPrice * pct) / 100).toFixed(2)}` });
    }
    if (minOfferPct.trim() === '') {
      return t('listing.create.minOfferHelper');
    }
    return null;
  })();

  return (
    <View style={styles.sectionGroup} onLayout={onSectionLayout}>
      <SellDisclosureRow
        label={t('listing.create.enhanceTitle')}
        hint={t('listing.create.enhanceHint')}
        expanded={expanded}
        onToggle={onToggle}
        accessibilityLabel={t('listing.create.enhanceTitle')}
        accessibilityHint={t('listing.create.enhanceHint')}
        error={error}
      />
      <SellHairline />

      {expanded ? (
        <>
          {/* Tags — Depop's "tagging it with extra details". They publish
              as description hashtags (composeDescriptionWithTags), the
              same mechanism Depop uses for tag discoverability. */}
          <View style={styles.fieldGroup}>
            <SellFieldLabel label={t('listing.create.tags')} status="optional" />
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
            <Text style={[styles.fieldHelper, themed.fieldHelper]}>{t('listing.create.tagsHelper')}</Text>
            {tags.length > 0 && tags.length < 3 ? (
              <Text style={[styles.fieldHelper, themed.fieldHelper]}>{t('listing.create.addMoreTags', { count: 3 - tags.length, plural: 3 - tags.length > 1 ? 's' : '' })}</Text>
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

          {/* Auto-relist — eBay's "Auto-relist this item" toggle (GAP #9).
              On → `autoRelistMax: 3` on create/patch; the unsold-ended
              sweep decrements auto_relist_count and relists. Co-own has
              no single listing row, so the row hides there. */}
          {listingMode !== 'co_own' && onAutoRelistChange ? (
            <View style={styles.fieldGroup}>
              <AppSwitch
                value={autoRelist === true}
                onValueChange={onAutoRelistChange}
                label={tSell('autorelist.label')}
                testID="sell-auto-relist"
              />
              <Text style={[styles.fieldHelper, themed.fieldHelper]}>
                {tSell('autorelist.hint')}
              </Text>
              <SellHairline />
            </View>
          ) : null}

          {listingMode === 'sell_now' ? (
            <View style={styles.fieldGroup}>
              {/* Original price — discount framing against the list price;
                  labeled explicitly. */}
              <Text style={[styles.fieldLabel, themed.fieldLabel]}>{t('listing.create.originalPrice')}</Text>
              {/* Persists as `originalPriceGbp` — GBP-denominated entry. */}
              <PriceInput
                variant="field"
                currencyCode="GBP"
                value={originalPrice}
                onChangeText={(v) => onOriginalPriceChange(sanitizeDecimalInput(v))}
                placeholder="0"
                maxLength={8}
                accessibilityLabel={t('listing.create.originalPrice')}
              />
              {hasDiscount ? (
                <Text style={[styles.discountPreview, themed.discountPreview]}>{t('listing.create.discountOffOriginal', { percent: discountPercent })}</Text>
              ) : null}
              {!originalPrice && hasValidPrice ? (
                <Text style={[styles.fieldHelper, themed.fieldHelper]}>{t('listing.create.originalPriceHelper')}</Text>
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
                label={t('listing.create.acceptsOffersLabel')}
                testID="sell-accepts-offers"
              />
              <Text style={[styles.fieldHelper, themed.fieldHelper]}>
                {acceptsOffers
                  ? t('listing.create.acceptsOffersHelperOn')
                  : t('listing.create.acceptsOffersHelperOff')}
              </Text>

              {/* ── Minimum offer floor ──
                  Seller-declared % of list price below which offers are
                  rejected server-side (OFFER_BELOW_FLOOR). Optional — empty
                  means "no floor". Only editable while offers are open. */}
              <View style={!acceptsOffers ? styles.fieldMuted : undefined}>
                <Text style={[styles.fieldLabel, themed.fieldLabel]}>{t('listing.create.minOfferLabel')}</Text>
                <View style={styles.priceInputRow}>
                  <TextInput
                    style={[styles.priceInput, themed.priceInput]}
                    placeholder={t('listing.create.minOfferPlaceholder')}
                    placeholderTextColor={colors.textMuted}
                    keyboardType="number-pad"
                    value={minOfferPct}
                    onChangeText={onMinOfferPctChange}
                    editable={acceptsOffers}
                    maxLength={3}
                    accessibilityLabel={t('listing.create.minOfferLabel')}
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
