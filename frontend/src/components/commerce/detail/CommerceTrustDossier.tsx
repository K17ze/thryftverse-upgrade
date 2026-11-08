import React from 'react';
import { View, StyleSheet, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme, type ThemeColors } from '../../../theme/ThemeContext';
import { Space, Control } from '../../../theme/designTokens';
import { IconSize } from '../../../theme/iconTokens';
import { AppIcon } from '../../common/AppIcon';
import { FontFamily } from '../../../theme/fontFamily';
import { TypographyV2, MAX_FONT_SCALE } from '../../../theme/typography.v2';
import { formatShortDate } from '../../../utils/dateFormat';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { describeSellerStanding } from '../../../utils/sellerStanding';
import { sellerCoveredPostageLabel } from '../../../utils/checkoutFlow';
import type { SellerTrustSummary, ListingCommerceContext } from '../../../platform/product/listingDetailContract';

/**
 * First-viewport seller trust dossier.
 *
 * Renders the inline trust-facts only — seller rating, response time,
 * dispatch time, and buyer protection fallback — as flat hairline-
 * separated rows. Seller identity is deliberately NOT repeated here:
 * the navigable SellerInfoCard in Zone E is the sole profile entry
 * point, and a second avatar/name row read as a duplicated link.
 */
export interface CommerceTrustDossierProps {
  seller: SellerTrustSummary | null;
  commerce: ListingCommerceContext;
}

export function CommerceTrustDossier({
  seller,
  commerce,
}: CommerceTrustDossierProps) {
  const { colors } = useAppTheme();
  const { t: tt } = useAppTranslation('listing');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  return (
    <>

      {/* ── Zone C — Trust facts (max 3) ──
          eBay's at-a-glance ordering: the transactional facts a buyer
          needs to decide whether to keep reading — seller rating,
          delivery, returns, buyer protection — before chatter facts
          like response time. Condition is already shown in the
          attribute row above, so it is not repeated here. Full
          commerce detail (carrier, return conditions, authenticity)
          lives in the Shipping & returns section below. Flat rows
          with hairline separators — no chips, no cards. Each row is
          one fact with an icon + label for clear scanning. */}
      {(() => {
        const trustRows: { icon: keyof typeof Ionicons.glyphMap; label: string; dotColor?: string }[] = [];
        // 0. Seller away — holiday mode pauses the shop; checkout and
        // offers are rejected server-side while it is on. The return date
        // is rendered only when the seller published one — never derived
        // from handling-time estimates. Normal dispatch/delivery claims
        // are suppressed while paused: quoting them would be untruthful.
        const sellerAway = seller?.holidayMode === true;
        if (sellerAway) {
          const backOn = seller?.holidayModeUntil
            ? formatShortDate(seller.holidayModeUntil)
            : null;
          trustRows.push({
            icon: 'sunny-outline',
            label: backOn
              ? tt('common:awayMode.dossierPausedWithDate', { date: backOn })
              : seller?.awayMessage || tt('common:awayMode.dossierPausedNoDate'),
          });
        }
        // 2. Seller rating — the trust signal the removed identity row
        // used to carry; kept as a fact row so the first viewport still
        // shows reputation without duplicating the Zone E seller card.
        // The phrase is the shared reading of the record (utils/sellerStanding.ts);
        // this row used to compose its own "4.8 · 12 reviews".
        const standing = describeSellerStanding(tt, {
          rating: seller?.rating,
          reviewCount: seller?.reviewCount,
        });
        if (standing) {
          trustRows.push({ icon: 'star', label: standing.phrase });
        }
        // 3. Delivery — when will it arrive? Only the seller's dispatch
        // promise or the emitted shipping method qualify; the contract's
        // estimatedDeliveryStart/End fields are dead (never emitted by the
        // PDP endpoint), so no delivery window is fabricated here.
        if (sellerAway) {
          // Suppress the dispatch/delivery row — see note above.
        } else if (seller?.dispatchTimeLabel) {
          // The dispatch mark is a parcel, not a sedan: `car-outline` read as
          // a private vehicle, not a shipment. `cube-outline` is the registry's
          // package mark (SemanticIconMap.box, "Package & delivery"; the
          // shipping/package concepts resolve to it) and mirrors Depop's
          // ic_parcel / ic_delivery product-page drawables.
          trustRows.push({
            icon: 'cube-outline',
            label: seller.dispatchTimeLabel,
          });
        } else if (commerce.shippingMethod) {
          trustRows.push({
            icon: commerce.shippingPayer === 'seller' ? 'gift-outline' : 'cube-outline',
            label: commerce.shippingPayer === 'seller'
              ? sellerCoveredPostageLabel()
              : commerce.shippingMethod,
          });
        }
        // 4. Returns — eBay's at-a-glance strip elevates the positive
        // returns fact (free_returns icon). A refusal to accept returns
        // is still truthful but is stated once, in the Shipping &
        // returns section — it is not a trust signal to elevate here.
        if (commerce.returnPolicy?.accepted === true) {
          trustRows.push({
            icon: 'arrow-undo-outline',
            label: commerce.returnPolicy.windowDays
              ? `${commerce.returnPolicy.windowDays}-day returns`
              : 'Returns accepted',
          });
        }
        // 5. Buyer protection — eBay elevates money-back as an at-a-
        // glance icon beside delivery/returns; it is also the M1
        // fallback trust signal for sellers with no reputation yet.
        if (commerce.protectionPolicy?.available) {
          // The protection-program mark is the shield (Depop
          // ic_buyer_protection / ic_shield) — the same glyph
          // ItemDetailTrustBlock's closed union carries for this fact,
          // not a generic check-circle.
          trustRows.push({
            icon: 'shield-checkmark-outline',
            label: commerce.protectionPolicy.label ?? 'Buyer Protection',
          });
        }
        // 6. Response time — "Usually responds in 2h" signal. Useful but
        // ranked below the transactional facts, matching eBay's at-a-
        // glance ordering (delivery/returns/guarantee before chatter).
        // Gated on real measured hours: the backend infers
        // responseTimeLabel from response-rate bands when
        // avgResponseHours is null, and that inferred label is not a
        // measured response time — do not render it.
        if (seller?.responseTimeLabel && seller.avgResponseHours != null && Number.isFinite(seller.avgResponseHours) && seller.avgResponseHours >= 0) {
          trustRows.push({
            icon: 'chatbubble-ellipses-outline',
            label: `Usually responds ${seller.responseTimeLabel}`,
          });
        }
        if (trustRows.length === 0) return null;
        const elevated = trustRows.slice(0, 3);
        return (
          <View style={styles.trustFactsSection}>
            {elevated.map((row, i) => (
              <View
                key={i}
                style={[
                  styles.trustFactRow,
                  i < elevated.length - 1 && { borderBottomColor: colors.borderSubtle },
                ]}
              >
                {row.dotColor ? (
                  <View style={[styles.trustFactDot, { backgroundColor: row.dotColor }]} />
                ) : (
                  <AppIcon
                    name={row.icon}
                    size={IconSize.sm}
                    color={colors.textSecondary}
                    decorative
                  />
                )}
                <Text style={[styles.trustFactText, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  {row.label}
                </Text>
              </View>
            ))}
          </View>
        );
      })()}
    </>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  // ── Trust facts (flat rows with hairline separators) ──
  // Flat rows, no chips, no cards. Each row is one fact with icon +
  // label, separated by hairlines. Flat canvas + hairlines are the
  // default utility structure.
  trustFactsSection: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
  },
  trustFactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.smPlus,
    minHeight: Control.row,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'transparent', // overridden inline with theme color
  },
  trustFactDot: {
    width: Space.xsSm,
    height: Space.xsSm,
    borderRadius: (Space.xsSm) / 2,
    flexShrink: 0,
  },
  trustFactText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.medium,
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
  },
});
