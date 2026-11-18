import { SellerPolicyDisclosure } from '../commerce/detail/SellerPolicyDisclosure';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  CommerceDetailSection,
  CommerceDetailDisclosureRow,
  ShippingReturnsInfo,
  SustainabilityImpact,
} from '../commerce/detail';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../theme/typography.v2';
import { ItemDetailQuantitySelector } from './ItemDetailQuantitySelector';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { ListingCommerceContext } from '../../platform/product';
import type { SupportedCurrencyCode } from '../../constants/currencies';

export interface ItemDetailBuyingSectionProps {
  /** Non-empty when the listing carries purchase terms worth surfacing —
   *  an empty string hides the terms disclosures. The availability fact
   *  and quantity stepper surface independently of this gate, so a legacy
   *  payload with stock but no terms never loses the purchase-intent
   *  controls. The value is the derivation gate only; owned facts are read
   *  from `commerce` so no entry point restates another's copy. */
  purchaseSummary: string;
  commerce: ListingCommerceContext;
  listingId: string;
  /** Opens the "Costs, delivery & protection" sheet. */
  onShowPurchaseDetails: () => void;
  /** Units the seller has available (`quantityAvailable` on the listing
   *  contract). Absent or null on older payloads — the section then states
   *  no availability fact at all. */
  quantityAvailable?: number | null;
  /** Buyer's chosen quantity. Defaults to 1 while the selector is offered. */
  selectedQuantity?: number;
  /** Emits the next clamped quantity. Without a handler the section still
   *  states availability but offers no stepper — an unwired control would
   *  be a dead affordance. */
  onSelectQuantity?: (next: number) => void;
}

/**
 * Zone F — purchase information under one ownership model (audit 04):
 *
 * - The purchase-intent block owns the availability fact and the quantity
 *   stepper. It surfaces independently of the terms gate, so a legacy
 *   payload with stock but no commerce terms still offers the buyer the
 *   quantity choice instead of silently checking out one unit.
 * - `ShippingReturnsInfo` owns the at-a-glance delivery/returns truth:
 *   its collapsed summary states shipping cost/status and returns
 *   status; expansion keeps the full policy detail.
 * - The "Costs & buyer protection" row owns the path to complete terms
 *   (the sheet). Its preview states only facts the sheet owns that the
 *   shipping disclosure does not — estimated total, buyer-protection
 *   coverage and authenticity — so shipping/returns copy is never
 *   duplicated across the two entry points. When the sheet owns no
 *   previewable facts the label carries the row alone.
 * - `SustainabilityImpact` owns environmental impact (unchanged).
 *
 * Progressive disclosure — summaries visible, details expand on tap.
 * Sits before the seller's other-listings rail.
 */
export function ItemDetailBuyingSection({
  purchaseSummary,
  commerce,
  listingId,
  onShowPurchaseDetails,
  quantityAvailable,
  selectedQuantity,
  onSelectQuantity,
}: ItemDetailBuyingSectionProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('listing');
  const { formatFromFiat, currencyCode } = useFormattedPrice();

  // The listing contract's `quantityAvailable`. Absence (older payload), null
  // and values below the one-unit minimum all mean "no availability fact to
  // state" — this surface never invents "0 available" or "in stock".
  const availableQuantity =
    quantityAvailable != null && Number.isFinite(quantityAvailable)
      ? Math.floor(quantityAvailable)
      : 0;
  const availabilityLabel =
    availableQuantity >= 1
      ? availableQuantity === 1
        ? t('detail.buying.onlyOneAvailable')
        : t('detail.buying.availableCount', { count: availableQuantity })
      : null;
  // Unique pieces have nothing to choose, and availability on its own is an
  // informational fact — a stepper is offered only when there is more than
  // one unit and the screen wired the selection back.
  const showQuantitySelector =
    availabilityLabel != null
    && availableQuantity > 1
    && onSelectQuantity != null;

  // Purchase intent is independent of the terms gate: a legacy payload can
  // carry stock without any commerce terms, and the buyer must still see the
  // availability fact and reach the quantity stepper rather than silently
  // checking out a single unit. The terms disclosures keep their own gate.
  if (!purchaseSummary && !availabilityLabel) return null;

  // The server quote is per-unit — the detail endpoint takes no quantity —
  // so a multi-unit selection qualifies the previewed money fact as per-item,
  // mirroring the terms sheet. Nothing is multiplied client-side: the order
  // total is checkout's fact to state.
  const chosenQuantity =
    selectedQuantity != null && Number.isFinite(selectedQuantity)
      ? Math.max(1, Math.floor(selectedQuantity))
      : 1;
  const multiUnit = chosenQuantity > 1;

  const currency = (commerce.currency || currencyCode) as SupportedCurrencyCode;
  const costsFacts: string[] = [];
  if (commerce.estimatedTotal != null) {
    const total = formatFromFiat(commerce.estimatedTotal, currency, { displayMode: 'fiat' });
    // Mirror the terms sheet's qualifier: the estimated total excludes
    // shipping unless the seller pays it — the money fact must not
    // read as more inclusive than it is.
    costsFacts.push(
      commerce.shippingPayer === 'seller'
        ? t('detail.buying.estimatedTotal', { total })
        : t('detail.buying.estimatedTotalExclShipping', { total }),
    );
  } else if (commerce.buyerProtectionFee != null && commerce.buyerProtectionFee > 0) {
    costsFacts.push(
      t('detail.buying.buyerProtectionFee', {
        amount: formatFromFiat(commerce.buyerProtectionFee, currency, { displayMode: 'fiat' }),
      }),
    );
  }
  // The qualifier sits directly after the money fact it qualifies. Literal
  // copy follows the derived layer's convention (the listing namespace
  // ships no per-item key).
  if (multiUnit && costsFacts.length > 0) costsFacts.push('per item');
  if (commerce.protectionPolicy?.available) {
    costsFacts.push(commerce.protectionPolicy.label || t('detail.trust.buyerProtection'));
  }
  const authenticity = commerce.authenticity;
  if (authenticity && authenticity.status !== 'not_offered') {
    costsFacts.push(
      authenticity.label
        ?? (authenticity.status === 'verified'
          ? t('detail.buying.authenticityVerified')
          : authenticity.status === 'in_progress'
            ? t('detail.buying.authenticityInProgress')
            // 'eligible' — verification is available but not requested.
            : t('detail.buying.authenticityAvailable')),
    );
  }
  const costsSummary = costsFacts.length > 0 ? costsFacts.join(' · ') : undefined;

  return (
    <CommerceDetailSection variant="continuation">
      {availabilityLabel ? (
        <View style={styles.purchaseIntent}>
          <Text
            style={[styles.availability, { color: colors.textSecondary }]}
            maxFontSizeMultiplier={MAX_FONT_SCALE.content}
          >
            {availabilityLabel}
          </Text>
          {showQuantitySelector ? (
            <ItemDetailQuantitySelector
              quantity={selectedQuantity ?? 1}
              max={availableQuantity}
              onChange={onSelectQuantity}
            />
          ) : null}
        </View>
      ) : null}
      {purchaseSummary ? (
        <>
          <CommerceDetailDisclosureRow
            label={t('detail.buying.costsRowLabel')}
            summary={costsSummary}
            onPress={onShowPurchaseDetails}
          />
          <ShippingReturnsInfo
            commerce={commerce}
          />
          <SellerPolicyDisclosure policies={commerce.sellerPolicies} />
        </>
      ) : null}
      <SustainabilityImpact listingId={listingId} />
    </CommerceDetailSection>
  );
}

const styles = StyleSheet.create({
  // Purchase intent leads the zone: the availability fact, then the quantity
  // control when one exists. The disclosure row below keeps its own hairline
  // top border as the divider between intent and terms.
  purchaseIntent: {
    paddingVertical: Space.sm,
    gap: Space.xs,
  },
  availability: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
  },
});
