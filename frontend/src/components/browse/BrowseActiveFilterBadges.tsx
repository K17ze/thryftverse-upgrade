import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
// Side-effect import: initializes i18next so namespaced copy resolves even
// when this row mounts outside the app shell (tests, previews).
import '../../i18n/i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { ThemeColors } from '../../theme/ThemeContext';
import type { BrowseFilterState } from '../../store/useStore';
import type { BrowseStyles } from './browseStyles';
import { Control } from '../../theme/designTokens';

interface BrowseActiveFilterBadgesProps {
  styles: BrowseStyles;
  colors: ThemeColors;
  browseFilters: BrowseFilterState;
  updateBrowseFilters: (updates: Partial<BrowseFilterState>) => void;
  onClearAll: () => void;
  /**
   * Optional remover for the query chip. The query is seeded from the route
   * (search context) rather than the filter sheet, so the caller owns what
   * removing it means — omit to keep the chip non-removable.
   */
  onRemoveQuery?: () => void;
}

export function BrowseActiveFilterBadges({
  styles,
  colors,
  browseFilters,
  updateBrowseFilters,
  onClearAll,
  onRemoveQuery }: BrowseActiveFilterBadgesProps) {
  const { t } = useAppTranslation('browse');
  const { formatFromFiat } = useFormattedPrice();

  // Badges are collected then joined with hairline dividers — every active
  // filter dimension (query, price, brand, size, condition) gets a badge, so
  // a price-only or query-only filter never produces an empty badge row.
  const badges: {
    key: string;
    label: string;
    accessibilityLabel: string;
    onRemove: (() => void) | null }[] = [];

  const query = browseFilters.query.trim();
  if (query.length > 0) {
    badges.push({
      key: 'query',
      label: t('badges.queryLabel', { query }),
      accessibilityLabel: t('common:filters.removeQuery', { value: query }),
      onRemove: onRemoveQuery ?? null });
  }

  const hasPrice = browseFilters.priceMin != null || browseFilters.priceMax != null;
  if (hasPrice) {
    // Filter values are GBP — format through the fiat formatter so a
    // non-GBP user sees converted amounts on the badge.
    const fiat = { displayMode: 'fiat' as const };
    const priceLabel =
      browseFilters.priceMin != null && browseFilters.priceMax != null
        ? t('common:filters.priceRange', {
            min: formatFromFiat(browseFilters.priceMin, 'GBP', fiat),
            max: formatFromFiat(browseFilters.priceMax, 'GBP', fiat) })
        : browseFilters.priceMin != null
          ? t('common:filters.priceOver', { price: formatFromFiat(browseFilters.priceMin, 'GBP', fiat) })
          : t('common:filters.priceUnder', { price: formatFromFiat(browseFilters.priceMax ?? 0, 'GBP', fiat) });
    badges.push({
      key: 'price',
      label: priceLabel,
      accessibilityLabel: t('common:filters.removePrice'),
      onRemove: () => updateBrowseFilters({ priceMin: null, priceMax: null }) });
  }

  for (const brand of browseFilters.brands) {
    badges.push({
      key: `brand-${brand}`,
      label: brand,
      accessibilityLabel: t('common:filters.removeBrand', { value: brand }),
      onRemove: () => updateBrowseFilters({ brands: browseFilters.brands.filter((b) => b !== brand) }) });
  }

  for (const size of browseFilters.sizes) {
    badges.push({
      key: `size-${size}`,
      label: size,
      accessibilityLabel: t('common:filters.removeSize', { value: size }),
      onRemove: () => updateBrowseFilters({ sizes: browseFilters.sizes.filter((s) => s !== size) }) });
  }

  // Declared colour/material badges (migration 418) — same grammar as the
  // brand/size badges: one removable chip per applied value, case-insensitive
  // removal so a differently-cased seed still clears.
  for (const colour of browseFilters.colours) {
    badges.push({
      key: `colour-${colour.toLowerCase()}`,
      label: colour,
      accessibilityLabel: t('common:filters.removeColour', { value: colour }),
      onRemove: () => updateBrowseFilters({ colours: browseFilters.colours.filter((c) => c.toLowerCase() !== colour.toLowerCase()) }) });
  }

  for (const material of browseFilters.materials) {
    badges.push({
      key: `material-${material.toLowerCase()}`,
      label: material,
      accessibilityLabel: t('common:filters.removeMaterial', { value: material }),
      onRemove: () => updateBrowseFilters({ materials: browseFilters.materials.filter((m) => m.toLowerCase() !== material.toLowerCase()) }) });
  }

  if (browseFilters.condition !== 'Any') {
    badges.push({
      key: 'condition',
      label: browseFilters.condition,
      accessibilityLabel: t('common:filters.removeCondition'),
      onRemove: () => updateBrowseFilters({ condition: 'Any' }) });
  }

  // The two newest facets get badges too — an applied offers/rating
  // constraint the results screen never shows is a filter that looks like
  // magic (same grammar as the discovery results chip rail).
  if (browseFilters.minSellerRating != null) {
    badges.push({
      key: 'sellerRating',
      label: t('filters:applied.sellerRating', { rating: String(browseFilters.minSellerRating) }),
      accessibilityLabel: t('common:filters.removeSellerRating'),
      onRemove: () => updateBrowseFilters({ minSellerRating: null }) });
  }

  if (browseFilters.openToOffers) {
    badges.push({
      key: 'openToOffers',
      label: t('common:filters.openToOffers'),
      accessibilityLabel: t('common:filters.removeOffers'),
      onRemove: () => updateBrowseFilters({ openToOffers: false }) });
  }

  if (browseFilters.freeDelivery) {
    badges.push({
      key: 'freeDelivery',
      label: t('common:filters.freeDelivery'),
      accessibilityLabel: t('common:filters.removeFreeDelivery'),
      onRemove: () => updateBrowseFilters({ freeDelivery: false }) });
  }

  return (
    <View style={styles.activeBadgeRow}>
      {badges.map((badge, idx) => (
        <React.Fragment key={badge.key}>
          {idx > 0 ? <View style={styles.activeBadgeDivider} /> : null}
          <View style={styles.activeBadge}>
            <Text style={styles.activeBadgeText}>{badge.label}</Text>
            {badge.onRemove ? (
              <Pressable
                style={styles.activeBadgeClose}
                onPress={() => {
                  // Removing a filter chip is an S0 state change — silent
                  // by rule (AGENTS §27.9).
                  badge.onRemove?.();
                }}
                accessibilityRole="button"
                accessibilityLabel={badge.accessibilityLabel}
                hitSlop={Control.glyphHitSlop}>
                <AppIcon name="close" size={IconSize.micro} color="textPrimary" accessible={false} />
              </Pressable>
            ) : null}
          </View>
        </React.Fragment>
      ))}
      <Pressable
        style={styles.clearAllBtn}
        onPress={onClearAll}
        accessibilityRole="button"
        accessibilityLabel={t('common:filters.clearAllA11y')}
      >
        <Text style={styles.clearAllText}>{t('common:buttons.clearAll')}</Text>
      </Pressable>
    </View>
  );
}
