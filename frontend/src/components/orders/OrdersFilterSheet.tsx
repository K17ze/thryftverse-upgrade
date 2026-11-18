import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { Control, HitSlop, Radius, Space, Stroke, Typography } from '../../theme/designTokens';
import { SheetChrome } from '../../theme/sheetChrome';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { BottomSheet } from '../BottomSheet';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { IconSize } from '../../theme/iconTokens';

export type FilterClassification =
  | 'all'
  | 'needs_action'
  | 'active'
  | 'completed'
  | 'cancelled';

export interface OrdersFilterState {
  classification: FilterClassification;
  year: number | null;
}

interface OrdersFilterSheetProps {
  visible: boolean;
  currentFilter: OrdersFilterState;
  availableYears: number[];
  onApply: (filter: OrdersFilterState) => void;
  onClose: () => void;
}

const CLASSIFICATION_OPTIONS: { key: FilterClassification }[] = [
  { key: 'all' },
  { key: 'needs_action' },
  { key: 'active' },
  { key: 'completed' },
  { key: 'cancelled' },
];

export function OrdersFilterSheet({
  visible,
  currentFilter,
  availableYears,
  onApply,
  onClose }: OrdersFilterSheetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('orders');
  const [localClassification, setLocalClassification] =
    React.useState<FilterClassification>(currentFilter.classification);
  const [localYear, setLocalYear] = React.useState<number | null>(currentFilter.year);

  const classificationLabel = (key: FilterClassification): string =>
    key === 'all' ? t('list.tabs.all') : t(`list.filterClassification.${key}`);

  React.useEffect(() => {
    if (visible) {
      setLocalClassification(currentFilter.classification);
      setLocalYear(currentFilter.year);
    }
  }, [visible, currentFilter]);

  const handleApply = () => {
    onApply({
      classification: localClassification,
      year: localYear });
    onClose();
  };

  const handleClear = () => {
    setLocalClassification('all');
    setLocalYear(null);
  };

  return (
    <BottomSheet visible={visible} onDismiss={onClose} snapPoint={0.8} scrollable={false}>
      <View style={styles.content}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>
              {t('list.filterA11y')}
            </Text>
            <Pressable
              onPress={onClose}
              hitSlop={{ top: HitSlop.around(IconSize.standard), bottom: HitSlop.around(IconSize.standard), left: 12, right: 12 }}
              accessibilityRole="button"
              accessibilityLabel={t('filter.closeA11y')}
            >
              <AppIcon concept="close" size="standard" color="textPrimary" decorative />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
              {t('filter.status')}
            </Text>
            {CLASSIFICATION_OPTIONS.map((option) => {
              const isSelected = localClassification === option.key;
              const label = classificationLabel(option.key);
              return (
                <Pressable
                  key={option.key}
                  style={styles.optionRow}
                  onPress={() => setLocalClassification(option.key)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: isSelected }}
                  accessibilityLabel={t('filter.byClassification', { label })}
                >
                  <Text
                    style={[
                      styles.optionText,
                      { color: colors.textSecondary },
                      isSelected && { color: colors.textPrimary, fontFamily: Typography.family.semibold },
                    ]}
                  >
                    {label}
                  </Text>
                  {isSelected && (
                    <AppIcon concept="check" size="compact" color="brand" decorative />
                  )}
                </Pressable>
              );
            })}

            {availableYears.length > 0 && (
              <>
                <Text style={[styles.sectionLabel, { color: colors.textMuted, marginTop: Space.md }]}>
                  {t('filter.year')}
                </Text>
                <Pressable
                  style={styles.optionRow}
                  onPress={() => setLocalYear(null)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: localYear === null }}
                  accessibilityLabel={t('filter.allYears')}
                >
                  <Text
                    style={[
                      styles.optionText,
                      { color: colors.textSecondary },
                      localYear === null && { color: colors.textPrimary, fontFamily: Typography.family.semibold },
                    ]}
                  >
                    {t('filter.allYears')}
                  </Text>
                  {localYear === null && (
                    <AppIcon concept="check" size="compact" color="brand" decorative />
                  )}
                </Pressable>
                {availableYears.map((year) => {
                  const isSelected = localYear === year;
                  return (
                    <Pressable
                      key={year}
                      style={styles.optionRow}
                      onPress={() => setLocalYear(year)}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: isSelected }}
                      accessibilityLabel={t('filter.byYear', { year })}
                    >
                      <Text
                        style={[
                          styles.optionText,
                          { color: colors.textSecondary },
                          isSelected && { color: colors.textPrimary, fontFamily: Typography.family.semibold },
                        ]}
                      >
                        {year}
                      </Text>
                      {isSelected && (
                        <AppIcon concept="check" size="compact" color="brand" decorative />
                      )}
                    </Pressable>
                  );
                })}
              </>
            )}
          </ScrollView>

          <View style={[styles.footer, { borderTopColor: colors.borderSubtle }]}>
            <Pressable
              style={[styles.clearBtn, { borderColor: colors.border }]}
              onPress={handleClear}
              hitSlop={HitSlop.around(IconSize.compact)}
              accessibilityRole="button"
              accessibilityLabel={t('filter.clearAllA11y')}
            >
              <Text style={[styles.clearBtnText, { color: colors.textSecondary }]}>
                {t('list.clear')}
              </Text>
            </Pressable>
            <Pressable
              style={[styles.applyBtn, { backgroundColor: colors.brand }]}
              onPress={handleApply}
              hitSlop={HitSlop.around(IconSize.compact)}
              accessibilityRole="button"
              accessibilityLabel={t('filter.applyA11y')}
            >
              <Text style={[styles.applyBtnText, { color: colors.textInverse }]}>
                {t('filter.apply')}
              </Text>
            </Pressable>
          </View>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: Space.md,
    paddingBottom: Space.xl,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Space.md,
    minHeight: SheetChrome.header.minHeight },
  title: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing },
  sectionLabel: {
    fontSize: TypographyV2.label.size,
    lineHeight: TypographyV2.label.lineHeight,
    fontFamily: TypographyV2.label.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase',
    marginBottom: Space.xs },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Space.md,
    minHeight: Control.row },
  optionText: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  footer: {
    flexDirection: 'row',
    gap: Space.md,
    paddingTop: Space.md,
    borderTopWidth: StyleSheet.hairlineWidth },
  clearBtn: {
    flex: 1,
    paddingVertical: Space.md + 2,
    borderRadius: Radius.md,
    borderWidth: Stroke.standard,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: Control.row },
  clearBtnText: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  applyBtn: {
    flex: 1,
    paddingVertical: Space.md + 2,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: Control.row },
  applyBtnText: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily } });
