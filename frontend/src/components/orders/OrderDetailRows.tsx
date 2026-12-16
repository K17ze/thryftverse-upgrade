import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';

// --- Transaction row (monetary line item) ---

export function TxRow({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  const { colors } = useAppTheme();
  const txThemed = useMemo(() => ({
    label: { color: colors.textSecondary },
    labelBold: { color: colors.textPrimary },
    value: { color: colors.textPrimary },
    valueBold: { color: colors.textPrimary } }), [colors]);
  return (
    <View style={txStyles.row}>
      <Text style={[txStyles.label, txThemed.label, bold && txStyles.labelBold, bold && txThemed.labelBold]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{label}</Text>
      {/* The transaction value is a monetary figure (the bold variant is the
          paid total) — financial ceiling; it wraps, never ellipsises. */}
      <Text style={[txStyles.value, txThemed.value, bold && txStyles.valueBold, bold && txStyles.valueBold]} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{value}</Text>
    </View>
  );
}

// --- Detail row (label + value pair) ---

export function DetailRow({ label, value }: { label: string; value: string }) {
  const { colors } = useAppTheme();
  const detailThemed = useMemo(() => ({
    label: { color: colors.textSecondary },
    value: { color: colors.textPrimary } }), [colors]);
  return (
    <View style={styles.detailRow}>
      <Text style={[styles.detailLabel, detailThemed.label]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{label}</Text>
      {/* The value is the row's dominant datum (tracking number, destination,
          package summary) — content ceiling, wraps at large text. */}
      <Text style={[styles.detailValue, detailThemed.value]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{value}</Text>
    </View>
  );
}

const txStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Space.xsSm },
  label: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  labelBold: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing },
  // Transaction values use tabular-nums per spec — all monetary values aligned
  value: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'],
    textAlign: 'right' },
  // Total uses priceList per spec — hero financial value
  valueBold: {
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
    fontFamily: TypographyV2.priceList.fontFamily,
    letterSpacing: TypographyV2.priceList.letterSpacing,
    fontVariant: ['tabular-nums'],
    textAlign: 'right' } });

const styles = StyleSheet.create({
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Space.sm,
    gap: Space.md },
  detailLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  detailValue: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    textAlign: 'right',
    flex: 1 } });
