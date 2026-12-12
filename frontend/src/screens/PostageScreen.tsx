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
import { classifyMutationFailure } from '../lib/requestOutcome';
import { PostagePreferences } from '../services/accountApi';
import { formatCountryPolicyScope } from '../utils/capabilityPolicy';
import { CapabilityCarrier, getUserCountryCapabilities } from '../services/capabilitiesApi';
import { RadioButton } from '../components/settings/RadioButton';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { SettingsSection } from '../components/settings/SettingsSection';
import { SettingsRow } from '../components/settings/SettingsRow';
import { AppInlineBanner } from '../components/ui/AppInlineBanner';
import { FlagshipScreen, FlagshipHeader, FlagshipState } from '../components/flagship';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { namespaceT } from '../i18n/i18n';
import { Control, Space, Radius, Typography } from '../theme/designTokens';
import { resolveEtaWindow } from '../../../packages/domain/orderCapabilities';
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

/** A carrier's delivery estimate. The plural category belongs to i18next: the
 *  number is passed as `count`, so each language chooses its own form. The
 *  window itself comes from resolveEtaWindow — the same rule the order surfaces
 *  use — so a carrier profile and an order can never state two different windows
 *  for the same quoted days. */
function formatEta(min: number, max: number): string {
  const window = resolveEtaWindow({ minDays: min, maxDays: max });
  if (!window) return '';
  return window.kind === 'range'
    ? namespaceT('postage')('eta.range', { min: window.minDays, max: window.maxDays })
    : namespaceT('postage')('eta.day', { count: window.days });
}

export default function PostageScreen({ navigation }: Props) {
  const { colors } = useAppTheme();
  const { t: tp } = useAppTranslation('postage');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const currentUser = useStore((state) => state.currentUser);
  const { show } = useToast();
  const postagePreferences = useStore((state) => state.postagePreferences);
  const updatePostagePreferences = useStore((state) => state.updatePostagePreferences);
  const hydratePostagePreferences = useStore((state) => state.hydratePostagePreferences);
  const savedAddress = useStore((state) => state.savedAddress);
  const { formatFromFiat } = useFormattedPrice();

  // The carriers this region offers. Which one is chosen is NOT held here a
  // second time — the store already owns the chosen carrier, and a write that
  // fails rolls the store back. A local copy of the selection would have kept
  // showing the carrier the server refused, with the summary above it agreeing.
  const [regionCarriers, setRegionCarriers] = useState<CapabilityCarrier[]>([]);
  const [carrierScopeLabel, setCarrierScopeLabel] = useState<string | null>(null);
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [pendingWrite, setPendingWrite] = useState(false);
  // Whether the seller's stored defaults actually arrived. They are not a
  // screen-local detail: the cached copy in the store carries a carrier key and
  // a bundle discount, so a screen that renders them after a failed read states
  // a shipping default the app never read.
  const [preferencesLoaded, setPreferencesLoaded] = useState(false);

  const carriers = useMemo(
    () => regionCarriers.map((c) => toCarrierRow(c, postagePreferences.carrierKey)),
    [regionCarriers, postagePreferences.carrierKey],
  );

  const hydrate = useCallback(async () => {
    if (!currentUser?.id) {
      setRegionCarriers([]);
      setCarrierScopeLabel(null);
      setPreferencesLoaded(false);
      setLoadState('error');
      return;
    }
    setLoadState('loading');
    try {
      // The two reads answer separately. A region whose carriers arrived and
      // whose stored defaults did not is a different situation from a page that
      // could read nothing, and the page says which one it is in.
      const [capabilities, preferencesResult] = await Promise.allSettled([
        getUserCountryCapabilities(currentUser.id),
        hydratePostagePreferences(),
      ]);
      if (capabilities.status === 'fulfilled') {
        setRegionCarriers(capabilities.value.postage.carriers);
        setCarrierScopeLabel(formatCountryPolicyScope(capabilities.value));
      } else {
        setRegionCarriers([]);
        setCarrierScopeLabel(null);
      }
      setPreferencesLoaded(preferencesResult.status === 'fulfilled');
      setLoadState(capabilities.status === 'fulfilled' ? 'populated' : 'error');
    } catch {
      setRegionCarriers([]);
      setCarrierScopeLabel(null);
      setPreferencesLoaded(false);
      setLoadState('error');
    }
  }, [currentUser?.id, hydratePostagePreferences]);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  /**
   * One settings write at a time. Every control on this page patches the same
   * server row, so two overlapping writes last-write-win on the server while
   * the screen shows both as applied — the seller would be editing a row that
   * had already moved under them.
   *
   * On failure the store has already rolled the visible value back, and the
   * wording says which kind of failure this was: a request that never left the
   * device (nothing changed, safe to retry), a request whose answer never came
   * (the server may have applied it — never claim it did or didn't), or a
   * refusal (the setting is unchanged). Nothing on this page claims success
   * before the answer arrives.
   */
  const commitPreference = useCallback(async (updates: Partial<PostagePreferences>) => {
    if (pendingWrite) return;
    setPendingWrite(true);
    try {
      await updatePostagePreferences(updates);
    } catch (error) {
      const outcome = classifyMutationFailure(error);
      show(
        outcome === 'not_sent'
          ? tp('mutation.offline')
          : outcome === 'unknown'
            ? tp('mutation.unconfirmed')
            : tp('mutation.failed'),
        'error',
      );
    } finally {
      setPendingWrite(false);
    }
  }, [pendingWrite, show, tp, updatePostagePreferences]);

  const selectCarrier = useCallback((key: string) => {
    void commitPreference({ carrierKey: key });
  }, [commitPreference]);

  const handleFreeShippingToggle = useCallback((v: boolean) => {
    void commitPreference({ freeShipping: v });
  }, [commitPreference]);

  const handleBundleDiscountToggle = useCallback((v: boolean) => {
    void commitPreference({ bundleDiscount: v });
  }, [commitPreference]);

  const handleBundleDiscountPct = useCallback((pct: number) => {
    void commitPreference({ bundleDiscountPct: pct });
  }, [commitPreference]);

  const handleCombinedPostageToggle = useCallback((v: boolean) => {
    void commitPreference({ combinedPostage: v });
  }, [commitPreference]);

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
  const addressCount = savedAddress ? tp('settings:rows.oneSaved') : tp('settings:rows.noneSaved');

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={tp('settings:rows.shippingPreferences')}
          subtitle={tp('header.subtitle')}
          onBack={() => navigation.goBack()}
        />
      }
    >
      {/* ── Flat summary block — dominant object is the selected carrier.
           Only once the region's carriers are actually known: while the page
           is still loading, "Select a default carrier" would be the screen
           claiming the seller has no default, which is a read it has not made
           yet. ── */}
      {loadState === 'populated' ? (
        <View style={styles.summaryBlock}>
          <Text style={[styles.summaryTitle, { color: colors.textPrimary }]}>
            {selectedCarrier ? selectedCarrier.label : tp('summary.selectCarrier')}
          </Text>
          <Text style={[styles.summarySubtitle, { color: colors.textSecondary }]}>
            {selectedCarrier
              ? `${tp('carrier.from', { price: formatFromFiat(selectedCarrier.priceFromGbp, 'GBP', { displayMode: 'fiat' }), eta: formatEta(selectedCarrier.etaMinDays, selectedCarrier.etaMaxDays) })}${selectedCarrier.tracking ? tp('carrier.trackingSuffix') : ''}`
              : tp('summary.selectCarrierHint')}
          </Text>
        </View>
      ) : null}

      {/* The stored defaults could not be read, so what this page shows is the
          copy on this device. Saying so is the difference between a settings
          page and a guess: the carrier named above, and the switches below, are
          values the app is about to write on top of. A partial PATCH still
          leaves the server's other values alone, so editing is safe — being
          silent about the failed read is what would not be. */}
      {loadState === 'populated' && !preferencesLoaded ? (
        <AppInlineBanner
          severity="warning"
          placement="ruled"
          title={tp('state.preferencesFailedTitle')}
          detail={tp('state.preferencesFailedDetail')}
          iconConcept="refresh"
          action={{
            kind: 'whole',
            onPress: () => void hydrate(),
            label: tp('common:buttons.retry'),
            accessibilityHint: tp('state.preferencesRetryHint'),
          }}
        />
      ) : null}

      {/* ── Default carrier ── */}
      {loadState === 'error' ? (
        <FlagshipState
          variant="error"
          title={tp('error.loadFailed')}
          subtitle={tp('stateCopy:variants.error.body')}
          actionLabel={tp('common:buttons.retry')}
          onAction={() => void hydrate()}
        />
      ) : loadState === 'loading' ? (
        <SettingsSection title={tp('section.defaultCarrier')}>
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
          title={tp('empty.title')}
          subtitle={tp('empty.subtitle')}
          actionLabel={tp('common:buttons.retry')}
          onAction={() => void hydrate()}
        />
      ) : (
        <SettingsSection
          title={tp('section.defaultCarrier')}
          description={carrierScopeLabel ? tp('section.region', { scope: carrierScopeLabel }) : undefined}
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
              accessibilityLabel={`${tp('carrier.a11yLabel', { label: c.label, price: formatFromFiat(c.priceFromGbp, 'GBP', { displayMode: 'fiat' }), eta: formatEta(c.etaMinDays, c.etaMaxDays) })}${c.tracking ? tp('carrier.trackingIncludedSuffix') : ''}`}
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
                {/* Same wording the summary above uses for the same fact — one
                    carrier quote, one sentence about it. */}
                <Text style={[styles.carrierMeta, { color: colors.textMuted }]}>
                  {tp('carrier.from', { price: formatFromFiat(c.priceFromGbp, 'GBP', { displayMode: 'fiat' }), eta: formatEta(c.etaMinDays, c.etaMaxDays) })}
                  {c.tracking ? tp('carrier.trackingSuffix') : ''}
                </Text>
              </View>
              <RadioButton selected={c.selected} />
            </AnimatedPressable>
          ))}
          <Text style={[styles.pricingNote, { color: colors.textMuted }]}>
            {tp('carrier.pricingNote')}
          </Text>
        </SettingsSection>
      )}

      {/* ── Shipping options ── */}
      <SettingsSection title={tp('section.shippingOptions')}>
        <SettingsRow
          icon="gift-outline"
          iconColor={colors.brand}
          title={tp('options.freeShippingTitle')}
          subtitle={tp('options.freeShippingSubtitle')}
          toggleValue={freeShipping}
          onToggle={handleFreeShippingToggle}
          disabled={pendingWrite}
          isFirst
        />
        {/* W26-B: the discount prices off the item subtotal (never
            postage) — the copy names the rule the server enforces. */}
        <SettingsRow
          icon="car-outline"
          iconColor={colors.brand}
          title={tp('options.bundleTitle')}
          subtitle={tp('options.bundleSubtitle', { min: BUNDLE_DISCOUNT_MIN_ITEMS })}
          toggleValue={bundleDiscount}
          onToggle={handleBundleDiscountToggle}
          disabled={pendingWrite}
        />
        {/* W30-A: the seller's combined-postage opt-in — a buyer checking
            out 2+ of this seller's items pays one postage (the max single
            quote) instead of the per-item sum. Priced server-side; the
            switch is the intent, never the charge itself. */}
        <SettingsRow
          icon="cube-outline"
          iconColor={colors.brand}
          title={tp('options.combinedTitle')}
          subtitle={tp('options.combinedSubtitle', { min: BUNDLE_DISCOUNT_MIN_ITEMS })}
          toggleValue={combinedPostage}
          onToggle={handleCombinedPostageToggle}
          disabled={pendingWrite}
          isLast={!bundleDiscount}
        />
        {/* The rate the server prices — only meaningful while the switch
            is on. 0% is stored but discounts nothing; the row guides the
            seller to a real figure. Same flat chip grammar as the web
            PostageView control, never a custom control. */}
        {bundleDiscount ? (
          <View style={styles.pctBlock}>
            <Text style={[styles.pctLabel, { color: colors.textSecondary }]}>
              {tp('options.rateLabel')}
            </Text>
            {bundleDiscountPct <= 0 ? (
              <Text style={[styles.pctHint, { color: colors.textMuted }]}>
                {tp('options.rateHint')}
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
                    disabled={pendingWrite}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    accessibilityLabel={tp('options.rateA11y', { percent: pct })}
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
      <SettingsSection title={tp('section.delivery')}>
        <SettingsRow
          icon="location-outline"
          title={tp('settings:rows.savedAddresses')}
          subtitle={tp('delivery.addressesSubtitle')}
          value={addressCount}
          onPress={() => navigation.navigate('SavedAddresses')}
          isFirst
          isLast
        />
      </SettingsSection>

      {/* ── Footer note ── */}
      <Text style={[styles.footerNote, { color: colors.textMuted }]}>
        {tp('footer.overrideNote')}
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
      paddingVertical: Space.smMd,
      minHeight: Control.row },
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
      paddingVertical: Space.smMd,
      minHeight: Control.row },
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
      paddingVertical: Space.smMd },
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
