import React, { useMemo } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import type { ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Radius, Space, FontFamily, Control, HitSlop } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { haptics } from '../../utils/haptics';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { BottomSheet } from '../BottomSheet';
import { calculatePlatformChargeGbp } from '../../utils/currencyAuthoringFlows';
import { groupedNumber } from '../../utils/currency';

/**
 * Platform-charge constants — mirror of the single source of truth in
 * utils/currencyAuthoringFlows.ts (COMMERCE_PLATFORM_CHARGE_*). The TOTAL
 * below always comes from `calculatePlatformChargeGbp` so the sheet can
 * never disagree with the proceeds line it explains; these constants only
 * drive the itemised component rows (eBay `listing_form_fee_*` grammar:
 * rate part, fixed part, minimum).
 */
const PLATFORM_CHARGE_RATE = 0.05;
const PLATFORM_CHARGE_FIXED_GBP = 0.7;
const PLATFORM_CHARGE_MIN_RATE = 0.02;

/** What the charge is levied on — the seller-entered subtotal. */
export type FeeBreakdownBasis = 'price' | 'startingBid' | 'totalValuation';

export interface FeeBreakdown {
  subtotalGbp: number;
  /** subtotal × rate — the percentage part of the charge. */
  rateComponentGbp: number;
  /** The flat per-sale part. */
  fixedComponentGbp: number;
  /** subtotal × minimum rate — only charged when it beats the formula. */
  minimumComponentGbp: number;
  /** True when the minimum-rate floor produced the fee (rate+fixed lost). */
  minimumApplied: boolean;
  /** Authoritative fee — identical to `calculatePlatformChargeGbp(subtotal)`. */
  totalFeeGbp: number;
  /** What the seller receives: subtotal − totalFee. */
  proceedsGbp: number;
}

/**
 * Itemise the platform charge for a seller-entered subtotal. Mirrors the
 * formula in `calculatePlatformChargeGbp`: max(subtotal·rate + fixed,
 * subtotal·minRate), rounded to pence; zero input → zero fee.
 */
export function buildFeeBreakdown(subtotalGbp: number): FeeBreakdown {
  const subtotal = Number.isFinite(subtotalGbp) ? Math.max(0, subtotalGbp) : 0;
  const rateComponent = Number((subtotal * PLATFORM_CHARGE_RATE).toFixed(2));
  const fixedComponent = subtotal > 0 ? PLATFORM_CHARGE_FIXED_GBP : 0;
  const minimumComponent = Number((subtotal * PLATFORM_CHARGE_MIN_RATE).toFixed(2));
  const totalFee = calculatePlatformChargeGbp(subtotal);
  // The minimum path applies when the floor beat the formula — i.e. the
  // authoritative total equals the minimum component rather than rate+fixed.
  const minimumApplied = subtotal > 0 && totalFee === minimumComponent &&
    minimumComponent > rateComponent + fixedComponent;
  return {
    subtotalGbp: subtotal,
    rateComponentGbp: rateComponent,
    fixedComponentGbp: fixedComponent,
    minimumComponentGbp: minimumComponent,
    minimumApplied,
    totalFeeGbp: totalFee,
    proceedsGbp: Number((subtotal - totalFee).toFixed(2)),
  };
}

export interface FeeBreakdownSheetProps {
  visible: boolean;
  onClose: () => void;
  /** The seller-entered subtotal in GBP — the charge formula
   *  (`buildFeeBreakdown`/`calculatePlatformChargeGbp`) is defined on GBP,
   *  so callers pass the display→GBP-converted amount and the matching
   *  GBP glyph as `currencySymbol`. Feeding a display-currency number
   *  here would misstate every non-GBP seller's fee and payout. */
  subtotal: number;
  currencySymbol: string;
  /** Which field the charge explains — changes the subtotal row label. */
  basis?: FeeBreakdownBasis;
}

interface FeeRowProps {
  label: string;
  value: string;
  strong?: boolean;
  hint?: boolean;
}

/**
 * Fee-breakdown sheet — the tap target behind every "You receive" proceeds
 * row. eBay `listing_form_fee_*` grammar: itemised charge components, the
 * "final fee applied when the item sells" note, and the legal line under
 * the totals.
 */
export function FeeBreakdownSheet({
  visible,
  onClose,
  subtotal,
  currencySymbol,
  basis = 'price',
}: FeeBreakdownSheetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('sell');
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const fee = useMemo(() => buildFeeBreakdown(subtotal), [subtotal]);
  const money = (amount: number) => `${currencySymbol}${groupedNumber(amount, 2)}`;
  const ratePct = (PLATFORM_CHARGE_RATE * 100).toFixed(0);
  const minPct = (PLATFORM_CHARGE_MIN_RATE * 100).toFixed(0);

  const subtotalLabel =
    basis === 'startingBid' ? t('fees.basis.startingBid')
    : basis === 'totalValuation' ? t('fees.basis.totalValuation')
    : t('fees.basis.price');

  const Row = ({ label, value, strong, hint }: FeeRowProps) => (
    <View style={styles.row}>
      <Text style={[hint ? styles.rowHint : strong ? styles.rowLabelStrong : styles.rowLabel]}>
        {label}
      </Text>
      <Text style={[strong ? styles.rowValueStrong : styles.rowValue]}>{value}</Text>
    </View>
  );

  return (
    <BottomSheet visible={visible} onDismiss={onClose} snapPoint={0.5} scrollable={false}>
      <View style={[styles.sheet, { paddingBottom: insets.bottom + Space.md }]}>
        <View style={styles.headerRow}>
          <Text style={styles.title}>{t('fees.title')}</Text>
          <Pressable
            hitSlop={HitSlop.around(Control.hit)}
            onPress={() => { onClose(); haptics.tap(); }}
            accessibilityRole="button"
            accessibilityLabel={t('fees.close')}
          >
            <AppIcon name="close" size={IconSize.md} color="textMuted" accessible={false} />
          </Pressable>
        </View>

        <Row label={subtotalLabel} value={money(fee.subtotalGbp)} />
        <Row
          label={t('fees.rateComponent', { pct: ratePct })}
          value={money(fee.rateComponentGbp)}
        />
        <Row label={t('fees.fixedComponent')} value={money(fee.fixedComponentGbp)} />
        {fee.minimumApplied ? (
          <Row
            label={t('fees.minApplied', { pct: minPct })}
            value={money(fee.minimumComponentGbp)}
            hint
          />
        ) : null}

        <View style={styles.divider} />

        <Row label={t('fees.totalFee')} value={money(fee.totalFeeGbp)} strong />
        <Row label={t('fees.youReceive')} value={money(fee.proceedsGbp)} strong />

        <Text style={styles.note}>{t('fees.finalNote')}</Text>
        <Text style={styles.legal}>{t('fees.legal')}</Text>
      </View>
    </BottomSheet>
  );
}

export default FeeBreakdownSheet;

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    sheet: {
      paddingHorizontal: Space.md },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingBottom: Space.sm },
    title: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: FontFamily.semibold,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      color: colors.textPrimary },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: Space.xsSm,
      minHeight: Control.row },
    rowLabel: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.regular,
      color: colors.textSecondary },
    rowLabelStrong: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: FontFamily.semibold,
      color: colors.textPrimary },
    rowHint: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.regular,
      color: colors.textMuted,
      fontStyle: 'italic' },
    rowValue: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.medium,
      fontVariant: ['tabular-nums'],
      color: colors.textPrimary },
    rowValueStrong: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: FontFamily.bold,
      fontVariant: ['tabular-nums'],
      color: colors.textPrimary },
    divider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.border,
      marginVertical: Space.xs },
    note: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.regular,
      lineHeight: TypographyV2.meta.lineHeight,
      color: colors.textSecondary,
      marginTop: Space.sm },
    legal: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.regular,
      lineHeight: TypographyV2.meta.lineHeight,
      color: colors.textMuted,
      marginTop: Space.xs } });
}
