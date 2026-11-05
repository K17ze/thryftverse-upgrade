/**
 * PostageScreen — shipping preferences for sellers.
 *
 * Lets the seller choose a default carrier, toggle free shipping and bundle
 * postage discounts, and navigate to saved addresses. Carrier availability
 * is resolved from the user's country capabilities (real backend data).
 *
 * Per AGENTS.md §11 (Truthful UI): postage preferences are persisted to the
 * server via PATCH /users/me/postage and rehydrated on mount via
 * GET /users/me/postage. Sync is expected behaviour and not bannered.
 *
 * Design (per AGENTS.md §4):
 * - Flat composition, hairline separators, no card-on-card
 * - One flat summary block (no decorative hero card)
 * - Max three type sizes per viewport (bodyStrong, body, caption)
 * - All colors via useAppTheme(), all geometry via design tokens
 * - Carrier rows answer 4 questions: what, cost, when, conditions (ETA + tracking)
 * - Honest pricing: "from £X.XX" with a note that actual costs are calculated
 *   at checkout — no fabricated quotes on a preferences surface
 *
 * State coverage (per AGENTS.md §14):
 * - Loading: skeleton rows matching carrier row geometry (no layout shift)
 * - Error: FlagshipState with retry when capabilities fetch fails
 * - Empty: FlagshipState with retry when no carriers resolve for the region
 * - Populated: full carrier list + toggles
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { formatCountryPolicyScope } from '../utils/capabilityPolicy';
import { CapabilityCarrier, getUserCountryCapabilities } from '../services/capabilitiesApi';
import { RadioButton } from '../components/settings/RadioButton';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { SettingsSection } from '../components/settings/SettingsSection';
import { SettingsRow } from '../components/settings/SettingsRow';
import { FlagshipScreen, FlagshipHeader, FlagshipState } from '../components/flagship';
import { t } from '../i18n';

import { Control, Space, Radius, Typography } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';

type Props = NativeStackScreenProps<RootStackParamList, 'Postage'>;

type LoadState = 'loading' | 'populated' | 'error';

/** W26-B server canon — backend lib/orderPricing.ts
 *  BUNDLE_DISCOUNT_MIN_ITEMS / BUNDLE_DISCOUNT_MAX_PCT. Mirrored here the
 *  same way web/src/lib/commerce/bundlePricing.ts mirrors it for the web
 *  surface, so the seller-facing copy names the rule the server prices. */
const BUNDLE_DISCOUNT_MIN_ITEMS = 2;
/** Preset rates matching the web PostageView control — every option sits
 *  inside the server-validated 0–50 bound. */
const BUNDLE_DISCOUNT_PCT_OPTIONS = [5, 10, 15, 20, 25] as const;

interface CarrierRowData {
  key: string;
  label: string;
  priceFromGbp: number;
  etaMinDays: number;
  etaMaxDays: number;
  tracking: boolean;
  selected: boolean;
}

function toCarrierRow(c: CapabilityCarrier, selectedKey: string): CarrierRowData {
  return {
    key: c.id,
    label: c.label,
    priceFromGbp: c.priceFromGbp,
    etaMinDays: c.etaMinDays,
    etaMaxDays: c.etaMaxDays,
    tracking: c.tracking,
    selected: c.id === selectedKey };
}

function formatEta(min: number, max: number): string {
  if (min === max) return t('postage.eta.single', { days: min, plural: min === 1 ? '' : 's' });
  return t('postage.eta.range', { min, max });
}

export default function PostageScreen({ navigation }: Props) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const currentUser = useStore((state) => state.currentUser);
  const { show } = useToast();
  const postagePreferences = useStore((state) => state.postagePreferences);
  const updatePostagePreferences = useStore((state) => state.updatePostagePreferences);
  const hydratePostagePreferences = useStore((state) => state.hydratePostagePreferences);
  const savedAddress = useStore((state) => state.savedAddress);
  const { formatFromFiat } = useFormattedPrice();

  const [carriers, setCarriers] = useState<CarrierRowData[]>([]);
  const [carrierScopeLabel, setCarrierScopeLabel] = useState<string | null>(null);
  const [loadState, setLoadState] = useState<LoadState>('loading');

  const hydrate = useCallback(async () => {
    if (!currentUser?.id) {
      setCarriers([]);
      setCarrierScopeLabel(null);
      setLoadState('error');
      return;
    }
    setLoadState('loading');
    try {
      const [capabilities] = await Promise.all([
        getUserCountryCapabilities(currentUser.id),
        hydratePostagePreferences(),
      ]);
      const sourceCarriers = capabilities.postage.carriers;
      // Read the freshly-hydrated carrier key from the store
      const currentKey = useStore.getState().postagePreferences.carrierKey;
      setCarriers(sourceCarriers.map((c) => toCarrierRow(c, currentKey)));
      setCarrierScopeLabel(formatCountryPolicyScope(capabilities));
      setLoadState('populated');
    } catch {
      setCarriers([]);
      setCarrierScopeLabel(null);
      setLoadState('error');
    }
  }, [currentUser?.id, hydratePostagePreferences]);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  const selectCarrier = useCallback((key: string) => {
    const carrier = carriers.find((c) => c.key === key);
    setCarriers((prev) => prev.map((c) => ({ ...c, selected: c.key === key })));
    updatePostagePreferences({ carrierKey: key });
    if (carrier) {
      show(t('postage.toast.carrierSet', { label: carrier.label }), 'success');
    }
  }, [carriers, updatePostagePreferences, show]);

  const handleFreeShippingToggle = useCallback((v: boolean) => {
    updatePostagePreferences({ freeShipping: v });
    show(v ? t('postage.toast.freeShippingEnabled') : t('postage.toast.freeShippingDisabled'), 'success');
  }, [updatePostagePreferences, show]);

  const handleBundleDiscountToggle = useCallback((v: boolean) => {
    updatePostagePreferences({ bundleDiscount: v });
    show(v ? t('postage.toast.bundleEnabled') : t('postage.toast.bundleDisabled'), 'success');
  }, [updatePostagePreferences, show]);

  const handleBundleDiscountPct = useCallback((pct: number) => {
    updatePostagePreferences({ bundleDiscountPct: pct });
    show(`${pct}% bundle discount set`, 'success');
  }, [updatePostagePreferences, show]);

  const handleCombinedPostageToggle = useCallback((v: boolean) => {
    updatePostagePreferences({ combinedPostage: v });
    show(v ? 'Combined postage on' : 'Combined postage off', 'success');
  }, [updatePostagePreferences, show]);

  const freeShipping = postagePreferences.freeShipping;
  const bundleDiscount = postagePreferences.bundleDiscount;
  // Persisted prefs from an older build may not carry the field yet — the
  // mount-time hydrate replaces them with the server row; until then read
  // 0 so the control never renders a phantom rate.
  const bundleDiscountPct = postagePreferences.bundleDiscountPct ?? 0;
  // Same pre-hydrate guard — persisted prefs from an older build may not
  // carry the flag; absent reads as off (the server's default).
  const combinedPostage = postagePreferences.combinedPostage ?? false;
  const selectedCarrier = carriers.find((c) => c.selected);
  const addressCount = savedAddress ? t('postage.address.saved') : t('postage.address.noneSaved');

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={t('postage.header.title')}
          subtitle={t('postage.header.subtitle')}
          onBack={() => navigation.goBack()}
        />
      }
    >
      {/* ── Flat summary block — dominant object is the selected carrier ── */}
      <View style={styles.summaryBlock}>
        <Text style={[styles.summaryTitle, { color: colors.textPrimary }]}>
          {selectedCarrier ? selectedCarrier.label : t('postage.summary.selectCarrier')}
        </Text>
        <Text style={[styles.summarySubtitle, { color: colors.textSecondary }]}>
          {selectedCarrier
            ? `${t('postage.carrier.from', { price: formatFromFiat(selectedCarrier.priceFromGbp, 'GBP', { displayMode: 'fiat' }), eta: formatEta(selectedCarrier.etaMinDays, selectedCarrier.etaMaxDays) })}${selectedCarrier.tracking ? t('postage.carrier.trackingSuffix') : ''}`
            : t('postage.summary.selectCarrierHint')}
        </Text>
      </View>

      {/* ── Default carrier ── */}
      {loadState === 'error' ? (
        <FlagshipState
          variant="error"
          title={t('postage.error.loadFailed')}
          subtitle={t('postage.error.checkConnection')}
          actionLabel={t('postage.error.retry')}
          onAction={() => void hydrate()}
        />
      ) : loadState === 'loading' ? (
        <SettingsSection title={t('postage.section.defaultCarrier')}>
          {[0, 1, 2].map((i) => (
            <View
              key={i}
              style={[
                styles.skeletonRow,
                i < 2 && styles.carrierRowBorder,
                { backgroundColor: colors.surfaceAlt },
              ]}
              accessibilityRole="none"
            >
              <View style={styles.skeletonText}>
                <View style={[styles.skeletonBar, styles.skeletonLabel, { backgroundColor: colors.surface }]} />
                <View style={[styles.skeletonBar, styles.skeletonMeta, { backgroundColor: colors.surface }]} />
              </View>
              <View style={[styles.skeletonRadio, { backgroundColor: colors.surface }]} />
            </View>
          ))}
        </SettingsSection>
      ) : carriers.length === 0 ? (
        <FlagshipState
          variant="empty"
          icon="car-outline"
          title={t('postage.empty.title')}
          subtitle={t('postage.empty.subtitle')}
          actionLabel={t('postage.error.retry')}
          onAction={() => void hydrate()}
        />
      ) : (
        <SettingsSection
          title={t('postage.section.defaultCarrier')}
          description={carrierScopeLabel ? t('postage.section.region', { scope: carrierScopeLabel }) : undefined}
        >
          {carriers.map((c, idx) => (
            <AnimatedPressable
              key={c.key}
              style={[
                styles.carrierRow,
                idx < carriers.length - 1 && styles.carrierRowBorder,
              ]}
              onPress={() => selectCarrier(c.key)}
              hapticFeedback="light"
              accessibilityRole="radio"
              accessibilityState={{ checked: c.selected }}
              accessibilityLabel={`${t('postage.carrier.a11yLabel', { label: c.label, price: formatFromFiat(c.priceFromGbp, 'GBP', { displayMode: 'fiat' }), eta: formatEta(c.etaMinDays, c.etaMaxDays) })}${c.tracking ? t('postage.carrier.trackingIncludedSuffix') : ''}`}
            >
              <View style={styles.carrierText}>
                <Text
                  style={[
                    styles.carrierLabel,
                    { color: colors.textPrimary },
                    c.selected && { fontFamily: Typography.family.semibold },
                  ]}
                >
                  {c.label}
                </Text>
                <Text style={[styles.carrierMeta, { color: colors.textMuted }]}>
                  from {formatFromFiat(c.priceFromGbp, 'GBP', { displayMode: 'fiat' })} · {formatEta(c.etaMinDays, c.etaMaxDays)}
                  {c.tracking ? ' · tracking' : ''}
                </Text>
              </View>
              <RadioButton selected={c.selected} />
            </AnimatedPressable>
          ))}
          <Text style={[styles.pricingNote, { color: colors.textMuted }]}>
            Actual shipping costs are calculated at checkout based on item size, weight, and destination.
          </Text>
        </SettingsSection>
      )}

      {/* ── Shipping options ── */}
      <SettingsSection title="Shipping options">
        <SettingsRow
          icon="gift-outline"
          iconColor={colors.brand}
          title="Offer free shipping"
          subtitle="You cover postage"
          toggleValue={freeShipping}
          onToggle={handleFreeShippingToggle}
          isFirst
        />
        {/* W26-B: the discount prices off the item subtotal (never
            postage) — the copy names the rule the server enforces. */}
        <SettingsRow
          icon="car-outline"
          iconColor={colors.brand}
          title="Bundle discount"
          subtitle={`Reward buyers who take ${BUNDLE_DISCOUNT_MIN_ITEMS}+ items in one order`}
          toggleValue={bundleDiscount}
          onToggle={handleBundleDiscountToggle}
        />
        {/* W30-A: the seller's combined-postage opt-in — a buyer checking
            out 2+ of this seller's items pays one postage (the max single
            quote) instead of the per-item sum. Priced server-side; the
            switch is the intent, never the charge itself. */}
        <SettingsRow
          icon="cube-outline"
          iconColor={colors.brand}
          title="Combined postage"
          subtitle="Buyers pay one postage when they take 2+ items in one order"
          toggleValue={combinedPostage}
          onToggle={handleCombinedPostageToggle}
          isLast={!bundleDiscount}
        />
        {/* The rate the server prices — only meaningful while the switch
            is on. 0% is stored but discounts nothing; the row guides the
            seller to a real figure. Same flat chip grammar as the web
            PostageView control, never a custom control. */}
        {bundleDiscount ? (
          <View style={styles.pctBlock}>
            <Text style={[styles.pctLabel, { color: colors.textSecondary }]}>
              Discount per item in a bundle
            </Text>
            {bundleDiscountPct <= 0 ? (
              <Text style={[styles.pctHint, { color: colors.textMuted }]}>
                Pick a rate — 0% discounts nothing
              </Text>
            ) : null}
            <View style={styles.pctChips}>
              {BUNDLE_DISCOUNT_PCT_OPTIONS.map((pct) => {
                const selected = bundleDiscountPct === pct;
                return (
                  <AnimatedPressable
                    key={pct}
                    style={[
                      styles.pctChip,
                      selected && { backgroundColor: colors.surfaceAlt },
                    ]}
                    onPress={() => handleBundleDiscountPct(pct)}
                    hapticFeedback="light"
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    accessibilityLabel={`${pct}% bundle discount`}
                  >
                    <Text
                      style={[
                        styles.pctChipLabel,
                        { color: selected ? colors.textPrimary : colors.textSecondary },
                      ]}
                    >
                      {pct}%
                    </Text>
                  </AnimatedPressable>
                );
              })}
            </View>
          </View>
        ) : null}
      </SettingsSection>

      {/* ── Delivery addresses ── */}
      <SettingsSection title="Delivery">
        <SettingsRow
          icon="location-outline"
          title="Saved addresses"
          subtitle="Manage delivery addresses for checkout"
          value={addressCount}
          onPress={() => navigation.navigate('SavedAddresses')}
          isFirst
          isLast
        />
      </SettingsSection>

      {/* ── Footer note ── */}
      <Text style={[styles.footerNote, { color: colors.textMuted }]}>
        You can override these defaults for individual items when creating a listing.
      </Text>
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    summaryBlock: {
      paddingHorizontal: Space.md,
      paddingTop: Space.sm,
      paddingBottom: Space.md,
      marginBottom: Space.md },
    summaryTitle: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing },
    summarySubtitle: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      marginTop: Space.xxs,
      letterSpacing: TypographyV2.meta.letterSpacing,
      lineHeight: TypographyV2.meta.lineHeight },
    carrierRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm + Space.xs,
      minHeight: 56 },
    carrierRowBorder: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border },
    carrierText: {
      flex: 1,
      marginRight: Space.sm },
    carrierLabel: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing,
      lineHeight: TypographyV2.body.lineHeight },
    carrierMeta: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      marginTop: Space.xxs,
      letterSpacing: TypographyV2.meta.letterSpacing,
      lineHeight: TypographyV2.meta.lineHeight },
    pricingNote: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      lineHeight: TypographyV2.meta.lineHeight,
      letterSpacing: TypographyV2.meta.letterSpacing,
      paddingHorizontal: Space.md,
      paddingTop: Space.sm },
    // ── Loading skeleton rows (match carrier row geometry, no layout shift) ──
    skeletonRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm + Space.xs,
      minHeight: 56 },
    skeletonText: {
      flex: 1,
      marginRight: Space.sm },
    skeletonBar: {
      borderRadius: Radius.sm },
    skeletonLabel: {
      width: '45%',
      height: TypographyV2.body.size },
    skeletonMeta: {
      width: '65%',
      height: TypographyV2.meta.size,
      marginTop: Space.xxs },
    skeletonRadio: {
      width: 22,
      height: 22,
      borderRadius: Radius.full },
    // ── Bundle rate picker (flat block under the toggle — hairline
    //    separation comes from the row above losing isLast). ──
    pctBlock: {
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm + Space.xs },
    pctLabel: {
      fontSize: TypographyV2.captionElevated.size,
      fontFamily: TypographyV2.captionElevated.fontFamily,
      letterSpacing: TypographyV2.captionElevated.letterSpacing,
      lineHeight: TypographyV2.captionElevated.lineHeight },
    pctHint: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      lineHeight: TypographyV2.meta.lineHeight,
      marginTop: Space.xxs },
    pctChips: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      marginTop: Space.sm },
    pctChip: {
      minHeight: Control.chrome,
      minWidth: 44,
      paddingHorizontal: Space.sm,
      borderRadius: Radius.sm,
      alignItems: 'center',
      justifyContent: 'center' },
    pctChipLabel: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      fontVariant: ['tabular-nums'] as ['tabular-nums'] },
    footerNote: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      lineHeight: TypographyV2.meta.lineHeight,
      letterSpacing: TypographyV2.meta.letterSpacing,
      paddingHorizontal: Space.md,
      marginTop: Space.sm } });
}
