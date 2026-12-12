import React from 'react';
import { View, Text, StyleSheet, useWindowDimensions } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { Space, FontFamily } from '../../theme/designTokens';
import { AuctionDescription } from './AuctionDescription';
import { TypographyV2 } from '../../theme/typography.v2';
import { CommerceDetailSection } from '../commerce/detail/CommerceDetailSection';
import { CommerceDetailDisclosureRow } from '../commerce/detail/CommerceDetailDisclosureRow';
import { CommerceDetailFactRow } from '../commerce/detail/CommerceDetailFactRow';
import { CategoryEvidence } from '../commerce/CategoryEvidence';
import { CommerceSpecRow } from '../commerce/detail/CommerceSpecTable';
import { resolveEvidenceGroups } from '../../platform/commerce/categoryEvidence';
import {
  resolveAuctionBidHistoryDisclosure,
  resolveAuctionBidRecordCopy,
  resolveAuctionTermsSurfaceCopy,
  resolveAuctionItemBlockCopy,
} from '../../utils/auctionCopyResolution';
import {
  STANDING_BID_STATES,
  resolveStandingBid,
} from '../../../../packages/domain/auctionBidLedger';
import { formatBidActivityRow } from '../../utils/auctionDetailLogic';
import type { AuctionBidActivity, AuctionDetail } from '../../services/marketApi';

interface Props {
  auction: Pick<
    AuctionDetail,
    'id' | 'description' | 'category' | 'brand' | 'conditionLabel' | 'bidCount' | 'currentBidGbp' | 'buyerProtection'
  >;
  bidActivity: AuctionBidActivity[];
  serverNow: string | null;
  onViewAllBids: () => void;
  onShowRules: () => void;
}

/**
 * Zone E — item details, bid activity and auction rules.
 *
 * - Bid activity (spec 02_AUCTION §3): one compact pattern — section
 *   label, the standing bid, one "View bid history" action. No
 *   disclosure row AND three-row preview together.
 * - Auction rules (spec 04 §6): disclosure row, not a large card.
 *
 * The row states the leader the lot actually has, which is not the same as the newest row this screen
 * is holding. The detail carries `bidActivity` as a 20-row window in recency order; the engine's leader
 * is the highest un-withdrawn bid, and the lot's own `current_bid_gbp` is the price that row carries.
 * `resolveStandingBid` answers with the engine's rule and says so plainly when the window cannot back
 * it — a stale read, a truncated one, or a lot whose bids were all withdrawn. In that case this section
 * states no leader and still opens the history, because the history is the surface that can read the
 * whole book. Naming the newest row it happened to be holding would be a guess dressed as a fact.
 *
 * The bid-activity words come from the catalogue and the shared activity frames: this section and the
 * transaction line above it describe the same subject, so they take the same entry. The item block's
 * heading and the condition label come from the `listing` catalogue for the same reason — an auction lot
 * is a listing, and the listing detail already keeps those words, maintained in every locale. Minting an
 * auction copy of "Condition" would be a second place to be wrong about the same item, and a sentence
 * that could not be translated with the rest of the surface. The protection line and the terms row are
 * the lot's own facts and resolve from the auction catalogue.
 *
 * Two headings here were deleted rather than renamed. A section called "Payments & protection" whose only
 * content was one sentence, and a section called "Auction rules" containing a row called "How bidding
 * works" that opened a sheet titled "This auction": both named the thing twice, and the second never
 * used the words the reader actually arrives at. Both rows draw their own edge and their own box, so
 * neither needed a wrapper to stand.
 */
export function AuctionDetailInfoSections({
  auction,
  bidActivity,
  serverNow,
  onViewAllBids,
  onShowRules,
}: Props) {
  const { colors } = useAppTheme();
  const { formatFromFiat } = useFormattedPrice();
  const { width, fontScale } = useWindowDimensions();
  const recordCopy = resolveAuctionBidRecordCopy();
  const bidHistoryDisclosure = resolveAuctionBidHistoryDisclosure();
  const itemCopy = resolveAuctionItemBlockCopy();
  const termsCopy = resolveAuctionTermsSurfaceCopy();
  // Standing bids and history rows are different axes: the count is the book the engine says is open,
  // the window is whatever twenty rows this read happened to carry.
  const standing = resolveStandingBid({
    rows: bidActivity,
    liveCount: auction.bidCount,
    standingPriceGbp: auction.currentBidGbp,
  });
  const standingRow = standing.state === STANDING_BID_STATES.named ? standing.row : null;

  return (
    <>
      <CommerceDetailSection label={itemCopy.sectionLabel} divider variant="editorial">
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
          return (
            <>
              {evidenceGroups.length > 0 ? (
                <CategoryEvidence groups={evidenceGroups} embedded />
              ) : null}

              {/* eBay `vi_pages_labels_values_table` grammar — the
                  condition fact rides the same two-column spec row as
                  the evidence table above it, not a bespoke layout. */}
              {auction.conditionLabel ? (
                <CommerceSpecRow
                  key="condition"
                  label={itemCopy.conditionLabel}
                  value={auction.conditionLabel}
                  separated={evidenceGroups.length > 0}
                />
              ) : null}
            </>
          );
        })()}
      </CommerceDetailSection>

      {(auction.bidCount > 0 || bidActivity.length > 0) && (
        <CommerceDetailSection label={recordCopy.sectionLabel} divider variant="editorial">
        {standingRow ? (
          (() => {
            // The lot's own price points at this row: un-withdrawn, highest, and carrying the price the
            // auction states. Anything weaker than that is not a leader and is not stated as one.
            const topBid = formatBidActivityRow(standingRow, 0, formatFromFiat, serverNow);
            const stacked = fontScale > 1.2 || width < 390 || topBid.amountText.length > 14;
            return (
              <View style={[styles.bidActivityRow, stacked && styles.bidActivityStacked]}>
                <View style={styles.bidActivityLeft}>
                  <Text style={[styles.bidActivityLabel, { color: colors.textSecondary }]}>
                    {recordCopy.leadingBidLabel}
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
        {(auction.bidCount > 0 || bidActivity.length > 0) && (
          <CommerceDetailDisclosureRow
            label={bidHistoryDisclosure.label}
            onPress={onViewAllBids}
            accessibilityLabel={bidHistoryDisclosure.accessibilityLabel}
          />
        )}
        </CommerceDetailSection>
      )}

      {/* eBay "shop with confidence" grammar — the escrow fact is a flat icon-led row, gated on the
          real contract flag. It needs no section of its own: the row draws its own top edge and states
          its own box, so a heading above it would only name the one sentence below it. The dock strip
          states "Buyer protection"; this line states what that means for the money. */}
      {auction.buyerProtection === true ? (
        <CommerceDetailFactRow
          name="protection"
          text={termsCopy.protectionLine}
        />
      ) : null}

      {/* One row, labelled with the heading of the sheet it opens. This used to be a section called
         "Auction rules" containing a row called "How bidding works" that opened a sheet titled "This
         auction" — three names for one subject, and none of them the words the reader lands on. */}
      <CommerceDetailDisclosureRow
        label={termsCopy.rulesLabel}
        onPress={onShowRules}
        leadingIcon="information-circle-outline"
        accessibilityLabel={termsCopy.rulesLabel}
      />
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
});
