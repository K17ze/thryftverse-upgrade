/**
 * ShippingReturnsInfo — expandable shipping & returns section for the
 * product page.
 *
 * Per AGENTS.md §4: flat canvas section with a hairline divider, no
 * nested card. Reuses `CommerceDetailMetricRow` for the detail rows so
 * the tabular-numeral rhythm matches the rest of the detail page.
 *
 * Truthful UI (AGENTS.md §11): every value is derived from the
 * `ListingCommerceContext`. Missing values render as muted "Confirmed at
 * checkout" copy, never fabricated. The carbon-neutral badge only
 * renders when `carbonNeutral` is explicitly true (the screen must pass
 * a truthful backend flag — none is fabricated here).
 */
import React, { useState, useCallback } from 'react';
import { AppIcon } from '../../common/AppIcon';
import { View, StyleSheet, Text } from 'react-native';
import { useAppTheme } from '../../../theme/ThemeContext';
import { Space, Radius, Control, PressScale } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { IconSize } from '../../../theme/iconTokens';
import { useHaptic } from '../../../hooks/useHaptic';
import { AnimatedPressable } from '../../AnimatedPressable';
import { useFormattedPrice } from '../../../hooks/useFormattedPrice';
import { CommerceDetailMetricRow } from './CommerceDetailMetricRow';
import { sellerCoveredPostageLabel, sellerCoveredPostageValue } from '../../../utils/checkoutFlow';
import type { ListingCommerceContext } from '../../../platform/product';
import type { SupportedCurrencyCode } from '../../../constants/currencies';

export interface ShippingReturnsInfoProps {
  commerce: ListingCommerceContext;
  /** Truthful backend flag — only render the carbon-neutral badge when true. */
  carbonNeutral?: boolean;
  /** Optional restocking fee (GBP) from a real backend field. When
   *  omitted the restocking row is not rendered — absence of data is
   *  never rendered as "No restocking fee" (a fabricated claim). */
  restockingFeeGbp?: number | null;
}

export function ShippingReturnsInfo({
  commerce,
  carbonNeutral = false,
  restockingFeeGbp = null }: ShippingReturnsInfoProps) {
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const { formatFromFiat, currencyCode } = useFormattedPrice();
  const [expanded, setExpanded] = useState(false);

  const toggle = useCallback(() => {
    haptic.light();
    setExpanded((prev) => !prev);
  }, [haptic]);

  // ── Structured shipping model (migration-395 shipping_options JSONB) ──
  // When the PDP emit carries `shippingOptions`, it is the authoritative
  // shipping truth — the legacy shippingMethod/shippingPayer columns are
  // the fallback for payloads that predate the structured model. Every
  // value below is read verbatim from the payload; nothing is inferred.
  const shippingOptions = commerce.shippingOptions ?? null;
  const shippingOpts = (shippingOptions?.options ?? []).filter(
    (o) =>
      typeof o?.priceGbp === 'number' &&
      Number.isFinite(o.priceGbp) &&
      o.priceGbp >= 0 &&
      typeof o?.label === 'string' &&
      o.label.trim().length > 0,
  );
  const shippingMode = shippingOptions?.mode;
  const fiat = (gbp: number) =>
    formatFromFiat(gbp, (commerce.currency || currencyCode) as SupportedCurrencyCode, { displayMode: 'fiat' });

  // ── Shipping summary line (always visible) ──
  // `mode: 'free'` is the seller's declared free-shipping flag — same
  // buyer-facing meaning as the legacy shippingPayer='seller' column.
  const isFreeShipping =
    shippingMode === 'free' || (!shippingOptions && commerce.shippingPayer === 'seller');
  const hasKnownShippingCost = !isFreeShipping && commerce.shippingPrice != null;
  const shippingCostLabel = (() => {
    if (isFreeShipping) return sellerCoveredPostageLabel();
    if (shippingMode === 'flat' && shippingOpts.length > 0) {
      // Declared per-service prices. Multiple services never collapse to
      // one invented number — "from £X" states the cheapest declared
      // option honestly (eBay's multi-service grammar).
      const prices = shippingOpts.map((o) => o.priceGbp);
      const min = Math.min(...prices);
      const allSame = prices.every((p) => p === min);
      return allSame
        ? `Shipping: ${fiat(min)}`
        : `Shipping from ${fiat(min)}`;
    }
    if (!shippingOptions && commerce.shippingPrice != null) {
      return `Shipping: ${fiat(commerce.shippingPrice)}`;
    }
    return 'Shipping calculated at checkout';
  })();

  const returnsLabel = commerce.returnPolicy
    ? commerce.returnPolicy.accepted === true
      ? commerce.returnPolicy.windowDays
        ? `${commerce.returnPolicy.windowDays}-day returns`
        : 'Returns accepted'
      : commerce.returnPolicy.accepted === false
        ? 'No returns'
        // accepted === null — undetermined; prefer the server-authored
        // summary, else the truthful checkout-confirmation fallback.
        : commerce.returnPolicy.summary ?? 'Confirmed at checkout'
    : 'Confirmed at checkout';

  const returnsSummary = commerce.returnPolicy?.accepted == null && !commerce.returnPolicy?.summary
    ? 'Return policy confirmed at checkout'
    : returnsLabel;
  const summaryLine = `${shippingCostLabel} · ${returnsSummary}`;
  // eBay delivery row reads "£3.49 Royal Mail" — carrier is a real
  // contract field, so a known method rides the at-a-glance line. The
  // a11y summary keeps its audited short form.
  const deliveryFact = commerce.shippingMethod
    ? `${shippingCostLabel} · ${commerce.shippingMethod}`
    : shippingCostLabel;

  return (
    <View style={styles.container}>
      <AnimatedPressable
        onPress={toggle}
        scaleValue={PressScale.tap}
        activeOpacity={0.85}
        style={styles.headerRow}
        accessibilityLabel={`Shipping and returns. ${summaryLine}`}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityHint={expanded ? 'Hide shipping and returns details' : 'Show shipping and returns details'}
      >
        <View style={styles.headerLeft}>
          <Text style={[styles.label, { color: colors.textPrimary }]}>
            Shipping & returns
          </Text>
          {/* eBay `vi_pages_icon_and_text_with_action` at-a-glance
              grammar: delivery and returns are always-visible icon-led
              facts, not a sentence the buyer must parse. The expanded
              table below owns the detail. */}
          <View style={styles.factRows}>
            <View style={styles.factRow}>
              {/* The delivery mark is a parcel, not a sedan — `cube-outline`
                  is the registry's package glyph (SemanticIconMap.box /
                  concepts shipping, package), mirroring Depop's ic_parcel /
                  ic_delivery drawables. */}
              <AppIcon
                name="cube-outline"
                size={IconSize.sm}
                color={colors.textSecondary}
                decorative
              />
              <Text style={[styles.factText, { color: colors.textSecondary }]} numberOfLines={1}>
                {deliveryFact}
              </Text>
            </View>
            <View style={styles.factRow}>
              <AppIcon
                name="arrow-undo-outline"
                size={IconSize.sm}
                color={colors.textSecondary}
                decorative
              />
              <Text style={[styles.factText, { color: colors.textSecondary }]} numberOfLines={1}>
                {returnsSummary}
              </Text>
            </View>
          </View>
        </View>
        <AppIcon
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={IconSize.compact}
          color={colors.textMuted}
          decorative
        />
      </AnimatedPressable>

      {expanded ? (
        <View style={styles.body}>
          {/* Shipping */}
          <Text style={[styles.groupLabel, { color: colors.textMuted }]}>
            Shipping
          </Text>
          <CommerceDetailMetricRow
            label="Shipping cost"
            value={isFreeShipping
              ? sellerCoveredPostageValue()
              : shippingMode === 'flat' && shippingOpts.length > 0
                ? shippingOpts.length === 1
                  ? fiat(shippingOpts[0].priceGbp)
                  : `From ${fiat(Math.min(...shippingOpts.map((o) => o.priceGbp)))}`
                : !shippingOptions && commerce.shippingPrice != null
                  ? fiat(commerce.shippingPrice)
                  : 'Calculated at checkout'}
            muted={!isFreeShipping && shippingOpts.length === 0 && commerce.shippingPrice == null}
          />
          {/* Estimated delivery — only a real declared estimate renders.
              A single shared estimate across services states it plainly;
              divergent estimates defer to the per-service rows below. */}
          <CommerceDetailMetricRow
            label="Estimated delivery"
            value={(() => {
              if (!shippingOptions) return 'Confirmed at checkout';
              const estimates = [...new Set(
                shippingOpts
                  .map((o) => (typeof o.estimatedDays === 'string' ? o.estimatedDays.trim() : ''))
                  .filter((d) => d.length > 0),
              )];
              if (estimates.length === 1) return `${estimates[0]} days`;
              if (estimates.length > 1) return 'Varies by shipping option';
              return 'Confirmed at checkout';
            })()}
            muted={!shippingOptions || shippingOpts.length === 0}
          />
          {/* Dispatch handling time — only when the payload carries a real
              dispatchDays number (0 = same business day per the GAP
              vocabulary). Absent stays silent, never a guessed default. */}
          {typeof shippingOptions?.dispatchDays === 'number' &&
          Number.isFinite(shippingOptions.dispatchDays) &&
          shippingOptions.dispatchDays >= 0 ? (
            <CommerceDetailMetricRow
              label="Dispatch"
              value={
                shippingOptions.dispatchDays === 0
                  ? 'Same business day'
                  : `Within ${shippingOptions.dispatchDays} business day${shippingOptions.dispatchDays === 1 ? '' : 's'}`
              }
            />
          ) : null}
          {shippingOptions?.localPickup === true ? (
            <CommerceDetailMetricRow label="Collection" value="Local pickup available" />
          ) : null}
          {/* Per-service rows — the seller's declared options verbatim.
              'calculated' mode never prints a price (it is computed at
              checkout); 'flat'/'free' print the declared priceGbp. */}
          {shippingMode === 'calculated'
            ? shippingOpts.map((o) => (
                <CommerceDetailMetricRow
                  key={`ship-opt-${o.key}`}
                  label={o.label}
                  value="Calculated at checkout"
                  muted
                />
              ))
            : shippingMode !== 'free'
              ? shippingOpts.map((o) => (
                  <CommerceDetailMetricRow
                    key={`ship-opt-${o.key}`}
                    label={o.label}
                    value={`${fiat(o.priceGbp)}${typeof o.estimatedDays === 'string' && o.estimatedDays.trim() ? ` · est. ${o.estimatedDays.trim()} days` : ''}`}
                  />
                ))
              : null}
          <CommerceDetailMetricRow
            label="Carrier"
            value={commerce.shippingMethod ?? 'Confirmed at checkout'}
            muted={!commerce.shippingMethod}
          />
          {carbonNeutral ? (
            <View style={[styles.badgeRow, { backgroundColor: colors.successSubtle }]}>
              <AppIcon
                name="leaf"
                size={IconSize.xs}
                color={colors.successText}
                decorative
              />
              <Text style={[styles.badgeText, { color: colors.successText }]}>
                Carbon-neutral shipping
              </Text>
            </View>
          ) : null}

          {/* Returns */}
          <Text style={[styles.groupLabel, { color: colors.textMuted, marginTop: Space.md }]}>
            Returns
          </Text>
          <CommerceDetailMetricRow
            label="Return window"
            value={returnsLabel}
            muted={!commerce.returnPolicy}
          />
          {/* Seller-policy mechanics resolved server-side by
              resolvePdpReturnPolicy — refund form and return-postage
              payer. Both are real payload fields; absent stays silent. */}
          {commerce.returnPolicy?.refundType ? (
            <CommerceDetailMetricRow
              label="Refund"
              value={commerce.returnPolicy.refundType === 'money_back_or_replacement'
                ? 'Money back or replacement'
                : 'Money back'}
            />
          ) : null}
          {commerce.returnPolicy?.returnShippingPayer ? (
            <CommerceDetailMetricRow
              label="Return postage"
              value={commerce.returnPolicy.returnShippingPayer === 'seller'
                ? 'Seller pays'
                : 'Buyer pays'}
            />
          ) : null}
          {/* Restocking fee — only rendered when a real backend value
              exists. An explicit 0 means "No restocking fee"; null means
              unknown and the row is omitted rather than fabricating a
              negative claim. */}
          {restockingFeeGbp != null ? (
            <CommerceDetailMetricRow
              label="Restocking fee"
              value={restockingFeeGbp > 0
                ? formatFromFiat(restockingFeeGbp, (commerce.currency || currencyCode) as SupportedCurrencyCode, { displayMode: 'fiat' })
                : 'No restocking fee'}
            />
          ) : null}
          {commerce.returnPolicy?.conditions ? (
            <Text style={[styles.conditions, { color: colors.textSecondary }]}>
              {commerce.returnPolicy.conditions}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    // The containing commerce section owns the page inset.
    paddingTop: Space.md,
    paddingBottom: Space.sm },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
    minHeight: Control.row },
  pressed: {
    opacity: 0.85 },
  headerLeft: {
    flex: 1,
    gap: Space.xxs },
  label: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  factRows: {
    gap: Space.xxs,
    paddingTop: Space.xxs },
  factRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm },
  factText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    flexShrink: 1 },
  body: {
    paddingTop: Space.sm },
  groupLabel: {
    fontSize: TypographyV2.label.size,
    lineHeight: TypographyV2.label.lineHeight,
    fontFamily: TypographyV2.label.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing,
    paddingBottom: Space.xs },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.smPlus,
    paddingVertical: Space.sm,
    borderRadius: Radius.md,
    marginTop: Space.sm,
    alignSelf: 'flex-start' },
  badgeText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  conditions: {
    fontSize: TypographyV2.bodyCopy.size,
    lineHeight: TypographyV2.bodyCopy.lineHeight,
    fontFamily: TypographyV2.bodyCopy.fontFamily,
    paddingTop: Space.sm } });
