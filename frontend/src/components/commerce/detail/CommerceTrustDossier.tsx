import React from 'react';
import { View, StyleSheet, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme, type ThemeColors } from '../../../theme/ThemeContext';
import { Space, Control } from '../../../theme/designTokens';
import { IconSize } from '../../../theme/iconTokens';
import { AppIcon } from '../../common/AppIcon';
import type { HouseGlyphName } from '../../common/HouseGlyphs';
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
        // Either one of this app's drawn nouns or a real Ionicons key. The rows render
        // through AppIcon below, which resolves both; typing this to the Ionicons
        // library alone is what kept the drawn vocabulary out of the trust band.
        const trustRows: { icon: HouseGlyphName | keyof typeof Ionicons.glyphMap; label: string; dotColor?: string }[] = [];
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
            // Holiday mode pauses the shop, and a sun is a weather metaphor for that.
            // A paused control states it.
            icon: 'pause-circle-outline',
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
          // The drawn parcel. This row used to ask for 'cube-outline', justified in the
          // comment that stood here as "the registry's package mark", while the registry
          // answer to that need — SemanticIconMap.box — resolves to the same borrowed
          // cube. HouseGlyphs now draws `box`, so the app states its own noun instead of
          // borrowing a cube from another library, which is what Depop does with
          // ic_parcel / ic_delivery / ic_shipping_notification.
          trustRows.push({
            icon: 'box',
            label: seller.dispatchTimeLabel,
          });
        } else if (commerce.shippingMethod) {
          // Seller-paid postage is stated by the label, not by a gift box: the mark is
          // the parcel either way. Two different pictures for one fact is how a trust
          // band starts reading as decoration.
          trustRows.push({
            icon: 'box',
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
          // Buyer protection is a noun this app owns, so it is drawn here: the house
          // `protection` shield, the same mark the inspection banner, the return-case
          // card, the item-detail trust band and the notification feed now use. The
          // borrowed 'shield-checkmark-outline' this row asked for resolves through
          // iconTokens.ts:348 to a checkmark in a circle — indistinguishable from any
          // other passed fact in the same strip. Depop draws `ic_buyer_protection`.
          trustRows.push({
            icon: 'protection',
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
