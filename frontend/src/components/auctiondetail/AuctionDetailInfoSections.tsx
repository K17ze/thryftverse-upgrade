import React from 'react';
import { View, Text, StyleSheet, useWindowDimensions } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { Space, FontFamily, PressScale } from '../../theme/designTokens';
import { AuctionDescription } from './AuctionDescription';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { useHaptic } from '../../hooks/useHaptic';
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
 *
 * Ledger rows — REA grounding (eBay 6.280.0.4, sha256 799f3f3b…, evidence ev_f1cf78fc): the bid
 * surface is a card ledger (`vi_bid_history_card` / `vi_bid_history_retract_card` /
 * `vi_bid_history_starting_card` under `BidHistoryActivity`), and every ledger row reads the same
 * three facts in the same order — who, how much, how long ago. The body used to state the standing
 * leader and nothing else, so the lot's record was only scannable after opening the sheet. The
 * standing row is now anchored by up to two recent un-withdrawn rows in that same row grammar —
 * the recency window minus the standing row, never a restatement of it. This is not the old
 * three-row preview pattern: the preview duplicated the leader and left the section claiming the
 * same fact twice; these rows carry facts the standing row does not, and each opens the history
 * that can read the whole book.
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
  const haptic = useHaptic();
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
  // The recent window: un-withdrawn rows in recency order, minus the standing row the section already
  // states. Two rows is the scannable budget — enough to read the pace of the book, few enough that
  // the section never becomes the ledger it links to. Gated on a named standing bid: a window the
  // engine cannot anchor to a leader is a stale read, and ledger rows without their anchor would
  // invite the guess the standing resolver exists to refuse.
  const recentRows = React.useMemo(() => {
    if (!standingRow) return [];
    return bidActivity
      .filter((row) => row.retractedAt == null && row.id !== standingRow.id)
      .slice(0, 2);
  }, [bidActivity, standingRow]);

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
                  <Text style={[styles.bidActivityLabel, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                    {recordCopy.leadingBidLabel}
                  </Text>
                  <Text style={[styles.bidActivityBidder, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                    {topBid.bidderLabel}
                    {topBid.relativeTime ? `  ·  ${topBid.relativeTime}` : ''}
                  </Text>
                </View>
                {/* The standing bid amount — the lot's dominant figure. The
                    row already stacks above fontScale 1.2, so the financial
                    ceiling bounds growth and the stacked layout carries it. */}
                <Text style={[styles.bidActivityAmount, stacked && styles.bidActivityAmountStacked, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
                  {topBid.amountText}
                </Text>
              </View>
            );
          })()
        ) : null}
        {/* The recent window — same row grammar as the standing row (who · how
            long ago left, how much right), one hairline rhythm, each row opening
            the ledger that holds the whole book. A non-zero format index keeps
            `isTopBid` false: none of these rows claims the lead. */}
        {recentRows.map((row) => {
          const display = formatBidActivityRow(row, 1, formatFromFiat, serverNow);
          const stacked = fontScale > 1.2 || width < 390 || display.amountText.length > 14;
          const rowLabel = [
            display.bidderLabel,
            display.amountText,
            display.relativeTime,
            bidHistoryDisclosure.label,
          ].filter(Boolean).join(', ');
          return (
            <AnimatedPressable
              key={row.id}
              onPress={() => {
                haptic.light();
                onViewAllBids();
              }}
              scaleValue={PressScale.tap}
              activeOpacity={0.85}
              style={[
                styles.ledgerRow,
                stacked && styles.bidActivityStacked,
                { borderTopColor: colors.borderSubtle },
              ]}
              accessibilityRole="button"
              accessibilityLabel={rowLabel}
            >
              <Text
                style={[styles.ledgerBidder, { color: colors.textPrimary }]}
                numberOfLines={1}
                maxFontSizeMultiplier={MAX_FONT_SCALE.content}
              >
                {display.bidderLabel}
                {display.relativeTime ? `  ·  ${display.relativeTime}` : ''}
              </Text>
              <Text
                style={[
                  styles.ledgerAmount,
                  stacked && styles.bidActivityAmountStacked,
                  { color: colors.textPrimary },
                ]}
                maxFontSizeMultiplier={MAX_FONT_SCALE.financial}
              >
                {display.amountText}
              </Text>
            </AnimatedPressable>
          );
        })}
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
  // ── Recent ledger rows ──
  // Same rhythm as the standing row and the disclosure rows below: a hairline
  // draws each edge, the amount keeps the transaction surface's numeric weight,
  // and the bidder line stays one quiet body line — the row is scannable, not
  // labelled. No eyebrow: the standing row above already names the section.
  ledgerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
    paddingVertical: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  ledgerBidder: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.regular,
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
  },
  ledgerAmount: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: FontFamily.semibold,
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
    flexShrink: 0,
  },
});
