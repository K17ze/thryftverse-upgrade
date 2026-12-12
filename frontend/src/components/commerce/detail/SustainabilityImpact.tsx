/**
 * SustainabilityImpact — environmental impact section for the product page.
 *
 * Fetches real impact data from the backend (`fetchListingImpact`) and
 * surfaces it with full methodology disclosure per AGENTS.md §11 (truthful
 * UI). Fail-closed: renders nothing when the backend reports no data.
 *
 * Per AGENTS.md §4: flat canvas section, hairline dividers, no card-on-card.
 * The methodology disclosure is a simple expandable Pressable — the one
 * permitted contained interaction.
 */
import React, { useState, useEffect, useCallback } from 'react';
import { AppIcon } from '../../common/AppIcon';
import { IconSize } from '../../../theme/iconTokens';
import { View, StyleSheet, Text } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../../theme/ThemeContext';
import { Control, Radius, Space, Stroke, PressScale } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { AnimatedPressable } from '../../AnimatedPressable';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { fetchListingImpact, type ListingImpactResponse } from '../../../services/impactApi';

export interface SustainabilityImpactProps {
  listingId: string;
}

export function SustainabilityImpact({ listingId }: SustainabilityImpactProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('listing');

  const [data, setData] = useState<ListingImpactResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchListingImpact(listingId)
      .then((res) => {
        if (cancelled) return;
        if (res.available) setData(res);
        else setData(null);
      })
      .catch(() => {
        if (!cancelled) setData(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [listingId]);

  const toggleExpanded = useCallback(() => {
    setExpanded((prev) => !prev);
  }, []);

  // Optional enrichment self-omits while loading: a centered spinner for
  // data that may never arrive occupies the PDP with a prototype seam. The
  // section appears when the row exists — fail-closed, and quiet.
  if (loading || !data) return null;

  const isNetPositive = data.co2eAvoidedKg > 0;
  // One catalog fact, not a sentence: "≈ 2.4 kg CO₂e avoided". The water
  // figure is a second quiet fact line, never a '·'-joined meta string.
  const kg = (n: number) => (Number.isFinite(n) ? String(Math.round(n * 10) / 10) : '0');
  const summaryFact = isNetPositive
    ? t('sustainability.avoidedFact', { kg: kg(data.co2eAvoidedKg) })
    : t('sustainability.extraFact', { kg: kg(Math.abs(data.co2eAvoidedKg)) });

  return (
    <View style={styles.container}>
      <Text
        style={[styles.header, { color: colors.textPrimary }]}
        accessibilityRole="header"
      >
        {t('sustainability.header')}
      </Text>

      <Text style={[styles.summary, { color: colors.textPrimary }]}>
        {summaryFact}
      </Text>
      {data.waterSavedL > 0 ? (
        <Text style={[styles.waterFact, { color: colors.textSecondary }]}>
          {t('sustainability.waterFact', { l: String(data.waterSavedL) })}
        </Text>
      ) : null}

      {/* Methodology disclosure — expandable */}
      <AnimatedPressable
        onPress={toggleExpanded}
        scaleValue={PressScale.tap}
        activeOpacity={0.85}
        style={styles.disclosureTrigger}
        accessibilityRole="button"
        accessibilityLabel={expanded ? t('sustainability.hideMethodologyA11y') : t('sustainability.showMethodologyA11y')}
        accessibilityState={{ expanded }}
      >
        <Text style={[styles.disclosureLabel, { color: colors.textSecondary }]}>
          {t('sustainability.methodology')}
        </Text>
        {/* Disclosure caret — IconSize.compact is the named affordance size on
            a detail row, same as every sibling disclosure on this surface. */}
        <AppIcon
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={IconSize.compact}
          color={colors.textSecondary}
          decorative
        />
      </AnimatedPressable>

      {expanded ? (
        <View
          style={[
            styles.methodology,
            {
              borderTopColor: colors.borderSubtle,
              borderBottomColor: colors.borderSubtle },
          ]}
        >
          <MethodRow label={t('sustainability.productionAvoided')} value={`${data.co2eProductionAvoidedKg} kg CO₂e`} colors={colors} styles={styles} />
          <MethodRow label={t('sustainability.eolAvoided')} value={`${data.co2eEolAvoidedKg} kg CO₂e`} colors={colors} styles={styles} />
          <MethodRow
            label={t('sustainability.shipping')}
            value={t('sustainability.shippingBreakdown', {
              kg: String(data.co2eShippingKg),
              km: String(data.distanceKm),
              carrier: data.carrierMode ?? '',
            })}
            colors={colors}
            styles={styles}
          />
          <MethodRow label={t('sustainability.packaging')} value={`${data.co2ePackagingKg} kg CO₂e`} colors={colors} styles={styles} />
          <MethodRow
            label={t('sustainability.displacementRate')}
            value={data.displacementRate.toString()}
            colors={colors}
            styles={styles}
            hint={t('sustainability.appliedToAvoided')}
          />
          <MethodRow
            label={t('sustainability.reboundEffect')}
            value={data.reboundEffect.toString()}
            colors={colors}
            styles={styles}
            hint={t('sustainability.accountedInNet')}
          />
          <MethodRow label={t('sustainability.methodologyVersion')} value={data.methodologyVersion} colors={colors} styles={styles} />
          <MethodRow label={t('sustainability.dataSources')} value={data.factorSources.join(', ')} colors={colors} styles={styles} />
        </View>
      ) : null}

      <Text style={[styles.disclaimer, { color: colors.textMuted }]}>
        {t('sustainability.disclaimer')}
      </Text>
    </View>
  );
}

function MethodRow({
  label,
  value,
  hint,
  colors,
  styles }: {
  label: string;
  value: string;
  hint?: string;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <View style={[styles.methodRow, { borderBottomColor: colors.borderSubtle }]}>
      <Text style={[styles.methodLabel, { color: colors.textSecondary }]}>
        {label}
        {hint ? <Text style={styles.methodHint}> ({hint})</Text> : null}
      </Text>
      <Text
        style={[styles.methodValue, { color: colors.textPrimary }]}
        numberOfLines={2}
      >
        {value}
      </Text>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      // The containing commerce section owns the page inset.
      paddingTop: Space.md,
      paddingBottom: Space.sm,
      gap: Space.sm },
    waterFact: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      marginTop: Space.xxs },
    header: {
      fontSize: TypographyV2.bodyStrong.size,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      fontFamily: TypographyV2.bodyStrong.fontFamily },
    summary: {
      fontSize: TypographyV2.bodyCopy.size,
      lineHeight: TypographyV2.bodyCopy.lineHeight,
      fontFamily: TypographyV2.bodyCopy.fontFamily },
    disclosureTrigger: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: Space.xs,
      minHeight: Control.row },
    disclosurePressed: {
      opacity: 0.85 },
    disclosureLabel: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily },
    methodology: {
      borderTopWidth: Stroke.hairline,
      borderBottomWidth: Stroke.hairline,
      paddingVertical: Space.xs },
    methodRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: Space.sm,
      paddingVertical: Space.xsSm,
      borderBottomWidth: Stroke.hairline },
    methodLabel: {
      flexShrink: 1,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily },
    methodHint: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
    methodValue: {
      flexShrink: 0,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      textAlign: 'right',
      fontVariant: ['tabular-nums'] },
    disclaimer: {
      fontSize: TypographyV2.metaCopy.size,
      lineHeight: TypographyV2.metaCopy.lineHeight,
      fontFamily: TypographyV2.metaCopy.fontFamily } });
}
