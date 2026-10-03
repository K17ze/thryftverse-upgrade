import React from 'react';
import { View, Text, StyleSheet, useWindowDimensions } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { Space, FontFamily } from '../../theme/designTokens';
import { AuctionDescription } from './AuctionDescription';
import { TypographyV2 } from '../../theme/typography.v2';
import { CommerceDetailSection } from '../commerce/detail/CommerceDetailSection';
import { CommerceDetailDisclosureRow } from '../commerce/detail/CommerceDetailDisclosureRow';
import { CommerceDetailUnavailableInline } from '../commerce/detail/CommerceDetailUnavailableInline';
import { CategoryEvidence } from '../commerce/CategoryEvidence';
import { resolveEvidenceGroups } from '../../platform/commerce/categoryEvidence';
import { formatBidActivityRow } from '../../utils/auctionDetailLogic';
import type { AuctionBidActivity, AuctionDetail } from '../../services/marketApi';

interface Props {
  auction: Pick<AuctionDetail, 'id' | 'description' | 'category' | 'brand' | 'conditionLabel' | 'bidCount'>;
  bidActivity: AuctionBidActivity[];
  bidActivityError: boolean;
  isLive: boolean;
  serverNow: string | null;
  onViewAllBids: () => void;
  onShowRules: () => void;
}

/**
 * Zone E — item details, bid activity and auction rules.
 *
 * - Item details (spec 02_AUCTION §5): description, category evidence,
 *   condition and authenticity inside one deliberate section — not
 *   independent unlabelled blocks.
 * - Bid activity (spec 02_AUCTION §3): one compact pattern — section
 *   label, latest bid row, bid count, one "View all bids" action. No
 *   disclosure row AND three-row preview together.
 * - Auction rules (spec 04 §6): disclosure row, not a large card.
 */
export function AuctionDetailInfoSections({
  auction,
  bidActivity,
  bidActivityError,
  serverNow,
  onViewAllBids,
  onShowRules,
}: Props) {
  const { colors } = useAppTheme();
  const { formatFromFiat } = useFormattedPrice();
  const { width, fontScale } = useWindowDimensions();

  return (
    <>
      <CommerceDetailSection label="Item details" divider variant="editorial">
        {auction.description && (
          <AuctionDescription key={`${auction.id}:${auction.description}`} description={auction.description} />
        )}

        {(() => {
          const evidenceGroups = resolveEvidenceGroups({
            category: auction.category,
            brand: auction.brand,
            // The dedicated condition row below owns this fact.
            description: auction.description,
          });
          return evidenceGroups.length > 0 ? (
            <CategoryEvidence groups={evidenceGroups} embedded />
          ) : null;
        })()}

        {auction.conditionLabel && (
          <View style={styles.itemDetailRow}>
            <Text style={[styles.itemDetailLabel, { color: colors.textSecondary }]}>
              Condition
            </Text>
            <Text style={[styles.itemDetailValue, { color: colors.textPrimary }]}>
              {auction.conditionLabel}
            </Text>
          </View>
        )}
      </CommerceDetailSection>

      {(auction.bidCount > 0 || bidActivityError) && (
        <CommerceDetailSection label="Bid activity" divider variant="editorial">
        {bidActivityError ? (
          <CommerceDetailUnavailableInline
            title="Bid activity unavailable"
            body="Pull to refresh and try again."
          />
        ) : auction.bidCount > 0 && bidActivity.length > 0 ? (
          (() => {
            // "Leading bid" means the standing leader — a withdrawn
            // row can never own it, even while it still heads the list.
            const leadingBid = bidActivity.find((bid) => bid.retractedAt == null) ?? bidActivity[0];
            const topBid = formatBidActivityRow(leadingBid, 0, formatFromFiat, serverNow);
            const stacked = fontScale > 1.2 || width < 390 || topBid.amountText.length > 14;
            return (
              <View style={[styles.bidActivityRow, stacked && styles.bidActivityStacked]}>
                <View style={styles.bidActivityLeft}>
                  <Text style={[styles.bidActivityLabel, { color: colors.textSecondary }]}>
                    Leading bid
                  </Text>
                  <Text style={[styles.bidActivityBidder, { color: colors.textPrimary }]}>
                    {topBid.bidderLabel}
                    {topBid.relativeTime ? `  ·  ${topBid.relativeTime}` : ''}
                  </Text>
                </View>
                <Text style={[styles.bidActivityAmount, stacked && styles.bidActivityAmountStacked, { color: colors.textPrimary }]}>
                  {topBid.amountText}
                </Text>
              </View>
            );
          })()
        ) : null}
        {auction.bidCount > 0 && (
          <CommerceDetailDisclosureRow
            label="View bid history"
            count={auction.bidCount}
            onPress={onViewAllBids}
            accessibilityLabel={`View all ${auction.bidCount} ${auction.bidCount === 1 ? 'bid' : 'bids'}`}
          />
        )}
        </CommerceDetailSection>
      )}

      <CommerceDetailSection label="Auction rules" divider>
        <CommerceDetailDisclosureRow
          label="How bidding works"
          onPress={onShowRules}
          leadingIcon="information-circle-outline"
          accessibilityLabel="View bidding rules"
        />
      </CommerceDetailSection>
    </>
  );
}

const styles = StyleSheet.create({
  // ── Bid activity (consolidated pattern per spec 02_AUCTION §3) ──
  bidActivityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
    paddingVertical: Space.sm,
  },
  bidActivityLeft: {
    flexDirection: 'column',
    gap: Space.xs,
    flexShrink: 1,
  },
  bidActivityStacked: { flexDirection: 'column', alignItems: 'flex-start' },
  bidActivityAmountStacked: { textAlign: 'left' },
  bidActivityLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.medium,
  },
  bidActivityBidder: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.regular,
    fontVariant: ['tabular-nums'],
  },
  bidActivityAmount: {
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
    fontFamily: FontFamily.bold,
    letterSpacing: TypographyV2.priceList.letterSpacing,
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
    flexShrink: 1,
  },
  // ── Item details rows (per spec 02_AUCTION §5) ──
  itemDetailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
    flexWrap: 'wrap',
    paddingVertical: Space.sm,
  },
  itemDetailLabel: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.regular,
  },
  itemDetailValue: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    flexShrink: 1,
  },
});
