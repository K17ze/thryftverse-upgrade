import React, { memo, useCallback, useMemo } from 'react';
import {
  View,
  StyleSheet,
  Pressable,
  Text } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { BottomSheet } from '../BottomSheet';
import { haptics } from '../../utils/haptics';
import { Control, LetterSpacing, Radius, Space, Stroke, Typography } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import {
  SORT_OPTIONS,
  PRICE_PRESETS,
  type AuctionBrowseState,
  type AuctionBrowseSort } from '../../utils/auctionHomeLogic';

// ════════════════════════════════════════════════════════════════
// FILTER SHEET — redesigned with hierarchical categories, checkmarked
// sort rows, price range/presets, and bottom CTA with count
// ════════════════════════════════════════════════════════════════
export const FilterSheet = memo(function FilterSheet({
  visible,
  onDismiss,
  categoryOptions,
  categoryLabels,
  categoryCounts,
  draftBrowse,
  setDraftBrowse,
  onReset,
  onApply,
  resultCount,
  facetsLoading }: {
  visible: boolean;
  onDismiss: () => void;
  categoryOptions: string[];
  categoryLabels?: Record<string, string>;
  categoryCounts?: Record<string, number>;
  draftBrowse: AuctionBrowseState;
  setDraftBrowse: React.Dispatch<React.SetStateAction<AuctionBrowseState>>;
  onReset: () => void;
  onApply: () => void;
  resultCount?: number;
  facetsLoading?: boolean;
}) {
  const { colors } = useAppTheme();
  const { formatFromFiat } = useFormattedPrice();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const toggleCategory = useCallback((cat: string) => {
    haptics.tap();
    setDraftBrowse((prev) => {
      const has = prev.categories.includes(cat);
      return {
        ...prev,
        categories: has
          ? prev.categories.filter((c) => c !== cat)
          : [...prev.categories, cat] };
    });
  }, [setDraftBrowse]);

  const setSort = useCallback((sort: AuctionBrowseSort) => {
    haptics.tap();
    setDraftBrowse((prev) => ({ ...prev, sort }));
  }, [setDraftBrowse]);

  const applyPricePreset = useCallback((preset: { min?: number; max?: number }) => {
    haptics.tap();
    setDraftBrowse((prev) => ({ ...prev, priceMin: preset.min, priceMax: preset.max }));
  }, [setDraftBrowse]);

  const clearPrice = useCallback(() => {
    haptics.tap();
    setDraftBrowse((prev) => ({ ...prev, priceMin: undefined, priceMax: undefined }));
  }, [setDraftBrowse]);

  const priceLabel = useMemo(() => {
    const fiat = { displayMode: 'fiat' as const };
    if (draftBrowse.priceMin != null && draftBrowse.priceMax != null) {
      return `${formatFromFiat(draftBrowse.priceMin, 'GBP', fiat)} – ${formatFromFiat(draftBrowse.priceMax, 'GBP', fiat)}`;
    }
    if (draftBrowse.priceMin != null) return `Over ${formatFromFiat(draftBrowse.priceMin, 'GBP', fiat)}`;
    if (draftBrowse.priceMax != null) return `Under ${formatFromFiat(draftBrowse.priceMax, 'GBP', fiat)}`;
    return 'Any price';
  }, [draftBrowse.priceMin, draftBrowse.priceMax, formatFromFiat]);

  return (
    <BottomSheet visible={visible} onDismiss={onDismiss} snapPoint={0.8}
      header={<View style={styles.sheetHeader}>
        <Text accessibilityRole="header" style={styles.filterSheetTitle}>Filter & Sort</Text>
        <Pressable onPress={onDismiss} accessibilityRole="button" accessibilityLabel="Close filters"
          style={({ pressed }) => [styles.closeButton, pressed && styles.filterOptionPressed]}>
          <AppIcon name="close" size={22} color="textPrimary" accessible={false} />
        </Pressable>
      </View>}
      footer={<View style={styles.filterActionsRow}>
          <Pressable
            style={({ pressed }) => [styles.filterResetBtn, pressed && styles.filterOptionPressed]}
            onPress={onReset}
            accessibilityRole="button"
            accessibilityLabel="Reset filters"
          >
            <Text style={styles.filterResetText}>Reset</Text>
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.filterApplyBtn, pressed && styles.filterOptionPressed]}
            onPress={onApply}
            accessibilityRole="button"
            accessibilityLabel={
              facetsLoading
                ? 'Show results; count updating'
                : resultCount != null
                  ? `Show ${resultCount} results`
                  : 'Show results'
            }
          >
            <Text style={styles.filterApplyText}>
              {facetsLoading
                ? 'Show results'
                : resultCount != null
                  ? `Show ${resultCount} ${resultCount === 1 ? 'result' : 'results'}`
                  : 'Show results'
              }
            </Text>
          </Pressable>
        </View>}>

      <View style={styles.filterSheetContent}>

        {/* ── Sort: checkmarked rows ── */}
        {/* 'Recommended' is omitted from the rows — on the browse path it
            resolves to the same endingSoon order server-side, so showing both
            rows would offer two labels for one ordering. The 'endingSoon'
            row displays selected for either state. */}
        <Text style={styles.filterSectionLabel}>Sort</Text>
        <View style={styles.filterSortRows}>
          {SORT_OPTIONS.filter((opt) => opt.key !== 'recommended').map((opt) => {
            const selected = draftBrowse.sort === opt.key
              || (opt.key === 'endingSoon' && draftBrowse.sort === 'recommended');
            return (
              <Pressable
                key={opt.key}
                style={({ pressed }) => [
                  styles.filterSortRow,
                  pressed && styles.filterOptionPressed,
                ]}
                onPress={() => setSort(opt.key)}
                accessibilityRole="radio"
                accessibilityLabel={`Sort by ${opt.label}`}
                accessibilityState={{ selected, checked: selected }}
              >
                <Text style={[styles.filterSortRowText, selected && styles.filterSortRowTextActive]}>
                  {opt.label}
                </Text>
                {selected && (
                  <AppIcon name="checkmark" size={IconSize.sm} color="textPrimary" accessible={false} />
                )}
              </Pressable>
            );
          })}
        </View>

        {/* ── Price range: presets + current label ── */}
        <Text style={styles.filterSectionLabel}>Price</Text>
        <View style={styles.filterPricePresets}>
          <Pressable
            style={({ pressed }) => [
              styles.filterPriceChip,
              draftBrowse.priceMin == null && draftBrowse.priceMax == null && styles.filterPriceChipActive,
              pressed && styles.filterOptionPressed,
            ]}
            onPress={clearPrice}
            accessibilityRole="button"
            accessibilityLabel="Any price"
            accessibilityState={{ selected: draftBrowse.priceMin == null && draftBrowse.priceMax == null }}
          >
            <Text style={[styles.filterPriceChipText, draftBrowse.priceMin == null && draftBrowse.priceMax == null && styles.filterPriceChipTextActive]}>
              Any
            </Text>
          </Pressable>
          {PRICE_PRESETS.map((preset) => {
            const selected = draftBrowse.priceMin === preset.min && draftBrowse.priceMax === preset.max;
            // Presets are GBP values — format through the fiat formatter so a
            // non-GBP user sees converted amounts, not a bare symbol swap.
            const fiat = { displayMode: 'fiat' as const };
            const presetLabel = preset.min != null && preset.max != null
              ? `${formatFromFiat(preset.min, 'GBP', fiat)} – ${formatFromFiat(preset.max, 'GBP', fiat)}`
              : preset.max != null
                ? `Under ${formatFromFiat(preset.max, 'GBP', fiat)}`
                : `Over ${formatFromFiat(preset.min ?? 0, 'GBP', fiat)}`;
            return (
              <Pressable
                key={presetLabel}
                    style={({ pressed }) => [
                  styles.filterPriceChip,
                  selected && styles.filterPriceChipActive,
                  pressed && styles.filterOptionPressed,
                ]}
                onPress={() => applyPricePreset(preset)}
                accessibilityRole="button"
                accessibilityLabel={presetLabel}
                accessibilityState={{ selected, checked: selected }}
              >
                <Text style={[styles.filterPriceChipText, selected && styles.filterPriceChipTextActive]}>
                  {presetLabel}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={styles.filterPriceCurrent}>{priceLabel}</Text>

        {/* ── Categories: hierarchical checkmarked rows ── */}
        {categoryOptions.length > 0 && (
          <>
            <Text style={styles.filterSectionLabel}>Categories</Text>
            <View style={styles.filterCategoryList}>
              {categoryOptions.map((cat) => {
                const selected = draftBrowse.categories.includes(cat);
                const displayLabel = categoryLabels?.[cat] ?? cat;
                const count = categoryCounts?.[cat];
                return (
                  <Pressable
                    key={cat}
                    style={({ pressed }) => [
                      styles.filterCategoryRow,
                      pressed && styles.filterOptionPressed,
                    ]}
                    onPress={() => toggleCategory(cat)}
                    accessibilityRole="checkbox"
                    accessibilityLabel={`Category ${displayLabel}${count != null ? `, ${count} auctions` : ''}`}
                    accessibilityState={{ selected, checked: selected }}
                  >
                    <View style={styles.filterCategoryRowLabel}>
                      <Text style={[styles.filterCategoryRowText, selected && styles.filterCategoryRowTextActive]}>
                        {displayLabel}
                      </Text>
                      {count != null && (
                        <Text style={styles.filterCategoryCount}>{count}</Text>
                      )}
                    </View>
                    <View style={styles.filterCheckbox}>
                      {selected && <AppIcon name="checkmark" size={IconSize.sm} color="textPrimary" accessible={false} />}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </>
        )}

      </View>
    </BottomSheet>
  );
});

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Space.lg },
    closeButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    filterSheetContent: { paddingHorizontal: Space.lg, paddingBottom: Space.lg },
    filterSheetTitle: {
      fontSize: TypographyV2.priceList.size,
      fontWeight: '700',
      color: colors.textPrimary,
      fontFamily: TypographyV2.priceList.fontFamily,
      flex: 1 },
    filterSectionLabel: {
      fontSize: TypographyV2.meta.size,
      fontWeight: '600',
      letterSpacing: LetterSpacing.wide + 0.08,
      color: colors.textSecondary,
      fontFamily: TypographyV2.meta.fontFamily,
      marginBottom: Space.sm,
      marginTop: Space.md },
    filterOptionPressed: {
      opacity: 0.7 },

    // ── Sort rows (checkmarked) ──
    filterSortRows: {
      gap: 0 },
    filterSortRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: 48,
      paddingVertical: Space.sm + 2,
      paddingHorizontal: 0,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle },
    filterSortRowText: {
      fontSize: TypographyV2.body.size,
      color: colors.textPrimary,
      fontFamily: TypographyV2.body.fontFamily },
    filterSortRowTextActive: {
      fontFamily: Typography.family.semibold,
      color: colors.textPrimary },

    // ── Price presets ──
    filterPricePresets: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Space.sm },
    filterPriceChip: {
      minHeight: 44,
      justifyContent: 'center',
      paddingVertical: Space.sm,
      paddingHorizontal: Space.md,
      borderRadius: Radius.md,
      backgroundColor: colors.surface,
      borderWidth: Stroke.hairline,
      borderColor: colors.border },
    filterPriceChipActive: {
      backgroundColor: colors.brand,
      borderColor: colors.brand },
    filterPriceChipText: {
      fontSize: TypographyV2.meta.size,
      color: colors.textPrimary,
      fontFamily: TypographyV2.meta.fontFamily },
    filterPriceChipTextActive: {
      color: colors.textInverse },
    filterPriceCurrent: {
      fontSize: TypographyV2.meta.size,
      color: colors.textMuted,
      fontFamily: TypographyV2.meta.fontFamily,
      marginTop: Space.sm },

    // ── Category rows (hierarchical with checkboxes) ──
    filterCategoryList: {
      gap: 0 },
    filterCategoryRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: 48,
      paddingVertical: Space.sm + 2,
      paddingHorizontal: 0,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle },
    filterCategoryRowText: {
      fontSize: TypographyV2.body.size,
      color: colors.textPrimary,
      fontFamily: TypographyV2.body.fontFamily },
    filterCategoryRowTextActive: {
      fontFamily: Typography.family.semibold },
    filterCategoryRowLabel: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      flex: 1 },
    filterCategoryCount: {
      fontSize: TypographyV2.meta.size,
      color: colors.textMuted,
      fontFamily: TypographyV2.meta.fontFamily,
      fontVariant: ['tabular-nums'] },
    filterCheckbox: {
      width: 22,
      height: 22,
      borderRadius: Radius.sm,
      borderWidth: Stroke.hairline,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center' },

    // ── Filter actions ──
    filterActionsRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingHorizontal: Space.lg, paddingVertical: Space.sm,
      borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderSubtle },
    filterResetBtn: {
      minHeight: Control.row,
      justifyContent: 'center',
      paddingVertical: Space.sm + 2,
      paddingHorizontal: Space.lg,
      borderRadius: Radius.md },
    filterResetText: {
      fontSize: TypographyV2.body.size,
      color: colors.textSecondary,
      fontFamily: TypographyV2.body.fontFamily },
    filterApplyBtn: {
      flex: 1,
      minHeight: Control.row,
      justifyContent: 'center',
      paddingVertical: Space.sm,
      borderRadius: Radius.md,
      backgroundColor: colors.brand,
      alignItems: 'center',
      marginLeft: Space.md },
    filterApplyText: {
      fontSize: TypographyV2.body.size,
      color: colors.textInverse,
      fontFamily: TypographyV2.body.fontFamily } });
}
