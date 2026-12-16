import React from 'react';
import { FlashList } from '@shopify/flash-list';
import {
  resolveAuctionBidLedgerCopy,
  resolveBidLedgerCoverageCopy,
  resolveBidRetractionCopy,
} from '../../utils/auctionCopyResolution';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
} from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { BottomSheet } from '../BottomSheet';
import { Headline } from '../ui/Text';
import { Space, FontFamily, HitSlop } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import {
  formatBidActivityRow,
  type BidActivityDisplayRow,
} from '../../utils/auctionDetailLogic';
import type { AuctionBidActivity } from '../../services/marketApi';
import type { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useAuctionBidTerms } from './AuctionBidTermsContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { IconSize } from '../../theme/iconTokens';
import { isAuctionBiddingOpen } from '../../../../packages/domain/auctionStatus';
import type { ResolvedAuctionStatus } from '../../../../packages/domain/auctionStatus';
import { resolveBidRetractionRecord, topStandingBidRow } from '../../../../packages/domain/auctionBidLedger';
import type { AuctionBidLedgerState } from '../../hooks/auctiondetail/useAuctionBidLedger';

interface Props {
  visible: boolean;
  onDismiss: () => void;
  /** The ledger this sheet reads, with what the read can claim about itself. */
  ledger: AuctionBidLedgerState;
  serverNow: string | null;
  formatFromFiat: ReturnType<typeof useFormattedPrice>['formatFromFiat'];
  /** The lot's resolved state. The retract affordance is only offered while bidding is open, and the
   *  surface asks the shared gate for that rather than taking a boolean that means whatever a caller
   *  last computed. */
  status: ResolvedAuctionStatus;
  /** The server projects a retraction reason to the bid's owner *and* to the auction's seller; a
   *  surface that renders one for the seller has to know it is reading as the seller. */
  viewerIsSeller: boolean;
  onRetractBid?: (bid: AuctionBidActivity) => void;
  /** The seller's row action — remove a bidder's bid on this lot. Offered only when the caller is
   *  the seller and bidding is open; the route re-derives both regardless (seller gate before the
   *  bid lookup, live-only, not window-bound), so a non-seller viewer never sees the control even
   *  if this is wired. */
  onRemoveBid?: (bid: AuctionBidActivity) => void;
}

/**
 * Bid history — the ledger of a lot's bids, compact flat rows per 2026 Apple HIG.
 * No card container; hairline-separated rows on the sheet surface. The standing leader gets a subtle
 * tint.
 *
 * This is a ledger, not a preview. It reads the endpoint the ledger has (`GET /auctions/:id/bids`,
 * bounded by the server at its own maximum) instead of reusing the auction detail's 20-row window, and
 * whatever it can say about its own completeness it says at the end of the rows.
 *
 * Its header carries no total. `bid_count` counts standing bids and this list also holds the withdrawn
 * ones, so the auction's number is not the number of records below it — a lot with four standing bids
 * and two withdrawn ones would be headed "4 bids" over six rows. What this surface can prove it holds,
 * it states where the rows end.
 */
export function AuctionBidHistorySheet({
  visible,
  onDismiss,
  ledger,
  serverNow,
  formatFromFiat,
  status,
  viewerIsSeller,
  onRetractBid,
  onRemoveBid,
}: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const copy = resolveAuctionBidLedgerCopy();
  const coverageCopy = resolveBidLedgerCoverageCopy(ledger.coverage);
  // The footer is a statement about the reading, so it exists only when there is one to make. A
  // hairline above nothing is chrome standing in for a claim.
  const statesLedgerEnd =
    coverageCopy !== null ||
    ledger.olderReadFailed ||
    ledger.canLoadOlder ||
    ledger.reachedEnd;
  const biddingOpen = isAuctionBiddingOpen(status);

  // Server-projected retraction eligibility (GET …/bid-terms). When the
  // terms read has landed, `viewer.canRetract` is the only truthful gate —
  // a bidder inside the final close window with an aged bid sees no
  // affordance instead of a refusal after the fact. While the terms are
  // absent (read in flight / endpoint unreachable) the open-bidding gate
  // stands; the retract route re-derives the window regardless.
  const bidTerms = useAuctionBidTerms();
  const viewerRetraction = bidTerms?.retraction.viewer ?? null;
  const serverCanRetract =
    bidTerms == null ? undefined : viewerRetraction?.canRetract === true;
  // Participant whose window has closed — honest explanation instead of a
  // silently missing affordance.
  const retractionClosedNote =
    bidTerms != null &&
    viewerRetraction?.participant === true &&
    viewerRetraction.canRetract === false &&
    viewerRetraction.reason === 'window_closed'
      ? t('auction.bidHistory.retractionClosed', {
          hours: bidTerms.retraction.closeWindowHours,
          minutes: bidTerms.retraction.recentBidMinutes,
        })
      : null;

  // "Top bid" means the standing leader — a withdrawn row can't hold it. The same ordering the engine
  // uses and the record section uses, so the two surfaces cannot name different leaders for one lot.
  const topRow = topStandingBidRow(ledger.rows);
  const topIndex = topRow ? ledger.rows.indexOf(topRow) : -1;

  const renderRow = React.useCallback(
    ({ item: bid, index }: { item: AuctionBidActivity; index: number }) => {
      const row: BidActivityDisplayRow = formatBidActivityRow(bid, index, formatFromFiat, serverNow);
      const isTopBid = !row.isRetracted && index === topIndex;
      const canRetract =
        biddingOpen &&
        row.isViewer &&
        !row.isRetracted &&
        !!onRetractBid &&
        serverCanRetract !== false;
      // The seller's own act, on the bidder's rows. eBay's reference app
      // carries no seller-side cancel at all — its bid history (REA,
      // viewitem.bidhistory: BidHistoryActivity + RetractCard rows) is the
      // bidder's retraction record — so this action is the platform's
      // extension of the same withdrawal route, and its gate mirrors the
      // route's own: seller identity + live window only. The seller path is
      // not bound by the bidder's retraction window (backend
      // runAuctionBidRetraction skips evaluateBidRetractionWindow for
      // actor='seller'), so no bid-terms read gates this control.
      const canRemoveBid =
        biddingOpen &&
        viewerIsSeller &&
        !row.isRetracted &&
        !!onRemoveBid;
      // What a struck row may say — who the evidence says acted, and whether there is a reason to
      // state — is decided by the ledger authority from the row's own value, not by a local label map.
      const retraction = row.isRetracted
        ? resolveBidRetractionCopy(resolveBidRetractionRecord(bid.retractedReason))
        : null;
      return (
        <View
          testID={`bid-history-row-${bid.id}`}
          style={[
            styles.bidRow,
            { borderBottomColor: colors.border },
            isTopBid && { backgroundColor: colors.successSubtle },
          ]}
        >
          {/* eBay's two-column ledger row: the money is the first
              datum (top-left, primary), the masked handle sits
              beneath it (secondary), and the timestamp owns the
              right column. Withdrawal evidence stacks under the
              timestamp rather than beside the handle. */}
          <View style={styles.bidRowLeft}>
            <Text
              testID={`bid-history-row-${bid.id}-amount`}
              style={[
                styles.bidAmount,
                { color: row.isRetracted ? colors.textMuted : colors.textPrimary },
                row.isRetracted && styles.retractedAmount,
              ]}
              maxFontSizeMultiplier={MAX_FONT_SCALE.financial}
            >
              {row.amountText}
            </Text>
            <View style={styles.bidRowNameLine}>
              {row.isViewer && (
                <View style={[styles.viewerBadge, { backgroundColor: colors.brand }]}>
                  <Text style={[styles.viewerBadgeText, { color: colors.textInverse }]}>
                    {copy.viewerBadge}
                  </Text>
                </View>
              )}
              {/* The masked handle keeps its one-line ellipsis by design —
                  it is the least critical datum on the name line and
                  absorbs the shrink so the state badges never move. */}
              <Text
                testID={`bid-history-row-${bid.id}-handle`}
                style={[styles.bidderName, { color: colors.textSecondary }]}
                numberOfLines={1}
                maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
              >
                {row.bidderLabel}
              </Text>
              {isTopBid && (
                <Text style={[styles.topBidLabel, { color: colors.successText }]}>
                  {copy.topBid}
                </Text>
              )}
              {/* G-11: proxy defence rows carry the leader's id at
                  a higher amount — unmarked they read as the same
                  person bidding repeatedly. eBay marks automatic
                  bids distinctly; we do the same. */}
              {row.isAuto && (
                <Text
                  testID={`bid-history-row-${bid.id}-auto`}
                  style={[styles.autoBidLabel, { color: colors.textMuted }]}
                >
                  {copy.automatic}
                </Text>
              )}
            </View>
          </View>
          <View style={styles.bidRowRight}>
            {row.relativeTime && (
              <Text
                testID={`bid-history-row-${bid.id}-time`}
                style={[styles.bidRelativeTime, { color: colors.textMuted }]}
              >
                {row.relativeTime}
              </Text>
            )}
            {retraction && (
              <Text
                testID={`bid-history-row-${bid.id}-retraction`}
                style={[styles.retractedLabel, { color: colors.textMuted }]}
              >
                {retraction.label}
                {/* The reason sits beside the record in the surface's punctuation, and only where there
                    is one to state and the reader is someone the server projected it to. */}
                {retraction.reason && (row.isViewer || viewerIsSeller)
                  ? ` (${retraction.reason})`
                  : ''}
              </Text>
            )}
            {canRetract && (
              <Pressable
                onPress={() => onRetractBid?.(bid)}
                hitSlop={HitSlop.around(IconSize.sm)}
                style={({ pressed }) => pressed && { opacity: 0.5 }}
                accessibilityRole="button"
                accessibilityLabel={copy.retractAccessibilityLabel(row.amountText)}
              >
                <Text style={[styles.retractLabel, { color: colors.textSecondary }]}>
                  {copy.retractLabel}
                </Text>
              </Pressable>
            )}
            {canRemoveBid && (
              <Pressable
                testID={`bid-history-row-${bid.id}-remove`}
                onPress={() => onRemoveBid?.(bid)}
                hitSlop={HitSlop.around(IconSize.sm)}
                style={({ pressed }) => pressed && { opacity: 0.5 }}
                accessibilityRole="button"
                accessibilityLabel={copy.removeAccessibilityLabel(row.amountText)}
              >
                <Text style={[styles.retractLabel, { color: colors.textSecondary }]}>
                  {copy.removeLabel}
                </Text>
              </Pressable>
            )}
          </View>
        </View>
      );
    },
    [
      biddingOpen,
      colors,
      copy,
      formatFromFiat,
      onRemoveBid,
      onRetractBid,
      serverCanRetract,
      serverNow,
      topIndex,
      viewerIsSeller,
    ],
  );

  return (
    <BottomSheet
      visible={visible}
      onDismiss={onDismiss}
      snapPoint={0.6}
    >
      <View style={styles.sheetHeader}>
        <Headline style={styles.sheetTitle}>{copy.title}</Headline>
      </View>

      {/* The read failing is stated here, at the list, and the rows that did arrive stay beneath it —
          a partial ledger the reader can still read is worth more than a screen that replaced it. */}
      {ledger.isError && (
        <View style={[styles.subSectionError, { backgroundColor: colors.surfaceAlt }]}>
          <Text style={[styles.subSectionErrorText, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{copy.unavailable}</Text>
          <Pressable
            onPress={ledger.retry}
            hitSlop={HitSlop.around(IconSize.md)}
            style={({ pressed }) => pressed && { opacity: 0.5 }}
            accessibilityRole="button"
            accessibilityLabel={copy.retryUnavailable}
          >
            <Text style={[styles.retryText, { color: colors.brand }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('common:buttons.retry')}</Text>
          </Pressable>
        </View>
      )}

      {!ledger.isError && ledger.rows.length === 0 && ledger.isReading && (
        <Text style={[styles.noBidsText, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{copy.loading}</Text>
      )}

      {!ledger.isError && ledger.rows.length === 0 && !ledger.isReading && (
        <Text style={[styles.noBidsText, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{copy.empty}</Text>
      )}

      {ledger.rows.length > 0 && (
        <FlashList<AuctionBidActivity>
          testID="bid-history-ledger"
          data={ledger.rows}
          keyExtractor={(item) => String(item.id)}
          renderItem={renderRow}
          // What this reading reaches, and what comes next, belongs at the end of the rows it
          // describes — where the reader has just scrolled to.
          ListFooterComponent={
            statesLedgerEnd ? (
            <View style={[styles.ledgerEnd, { borderTopColor: colors.border }]}>
              {coverageCopy ? (
                <Text style={[styles.coverageNote, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                  {coverageCopy}
                </Text>
              ) : null}

              {/* A continuation that failed is not a failed read: the rows above still stand, and the
                  reader is told only that the next page did not come. */}
              {ledger.olderReadFailed ? (
                <View style={styles.olderError}>
                  <Text style={[styles.olderErrorText, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                    {copy.loadMoreFailed}
                  </Text>
                  <Pressable
                    onPress={ledger.loadOlder}
                    hitSlop={HitSlop.around(IconSize.md)}
                    style={({ pressed }) => pressed && { opacity: 0.5 }}
                    accessibilityRole="button"
                    accessibilityLabel={copy.retryMore}
                  >
                    <Text style={[styles.retryText, { color: colors.brand }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{copy.retryMore}</Text>
                  </Pressable>
                </View>
              ) : null}

              {ledger.canLoadOlder ? (
                <Pressable
                  testID="bid-history-load-older"
                  // A control that will not answer is a control the surface has to explain: the read
                  // already on screen is in flight, and a second page asked for now would race it.
                  disabled={ledger.isReadingOlder}
                  onPress={ledger.loadOlder}
                  hitSlop={HitSlop.around(IconSize.md)}
                  style={({ pressed }) => ({
                    opacity: pressed || ledger.isReadingOlder ? 0.5 : 1,
                  })}
                  accessibilityRole="button"
                  accessibilityLabel={copy.loadMore}
                  accessibilityHint={copy.loadMoreHint}
                >
                  <Text style={[styles.loadOlderText, { color: colors.brand }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                    {ledger.isReadingOlder ? copy.loadMoreLoading : copy.loadMore}
                  </Text>
                </Pressable>
              ) : ledger.reachedEnd ? (
                /* The closing line only appears after the reader asked for more — it answers a question
                   that control raised, instead of announcing an ending nobody was looking for. */
                <Text style={[styles.coverageNote, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                  {copy.endOfList}
                </Text>
              ) : null}
            </View>
            ) : null
          }
        />
      )}

      {/* Honest eligibility note — a participating bidder whose window has
          closed reads why the affordance is gone instead of guessing. */}
      {retractionClosedNote && ledger.rows.length > 0 ? (
        <Text style={[styles.retractionNote, { color: colors.textMuted, borderTopColor: colors.border }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
          {retractionClosedNote}
        </Text>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingBottom: Space.md,
  },
  sheetTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: FontFamily.bold,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
  },
  bidRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  bidRowLeft: {
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: Space.xs,
    flex: 1,
  },
  viewerBadge: {
    borderRadius: RadiusRoleValue.compactControl,
    paddingHorizontal: Space.xsSm,
    paddingVertical: Space.xxs,
  },
  viewerBadgeText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.bold,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  bidderName: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: FontFamily.semibold,
    // The masked handle is the least critical datum on the name line, so it
    // absorbs the shrink at large text / long handles instead of pushing the
    // YOU, Top bid and Automatic state badges off the row.
    flexShrink: 1,
    minWidth: 0,
  },
  bidRowNameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  bidRelativeTime: {
    fontSize: TypographyV2.label.size,
    lineHeight: TypographyV2.label.lineHeight,
    fontFamily: FontFamily.regular,
    fontVariant: ['tabular-nums'],
  },
  bidRowRight: {
    flexDirection: 'column',
    alignItems: 'flex-end',
    gap: Space.xs,
  },
  bidAmount: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: FontFamily.bold,
    fontVariant: ['tabular-nums'],
  },
  retractLabel: {
    fontSize: TypographyV2.label.size,
    lineHeight: TypographyV2.label.lineHeight,
    fontFamily: FontFamily.semibold,
  },
  retractedLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  retractedAmount: {
    textDecorationLine: 'line-through',
  },
  topBidLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  autoBidLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.medium,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontStyle: 'italic',
  },
  noBidsText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.regular,
  },
  subSectionError: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderRadius: RadiusRoleValue.mediaThumbnail,
  },
  subSectionErrorText: {},
  retractionNote: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    paddingTop: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  // The coverage line is the same class of statement as the eligibility note: a fact about the reading,
  // set apart from the rows by a hairline rather than by a surface. The hairline belongs to the footer
  // as a whole — three statements about one reading must not each draw their own rule.
  ledgerEnd: {
    gap: Space.sm,
    paddingTop: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  coverageNote: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
  },
  olderError: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
  },
  olderErrorText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    flex: 1,
  },
  loadOlderText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.semibold,
  },
  retryText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.semibold,
  },
});
