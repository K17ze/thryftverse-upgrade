import React from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { BottomSheet } from '../BottomSheet';
import { Headline, Meta } from '../ui/Text';
import { Space, FontFamily, HitSlop } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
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

/** Wire retraction reasons → the quiet label the bidder reads back on
 *  their own withdrawn rows. Never rendered to other viewers — they
 *  get the bare "Retracted". */
const RETRACTION_REASON_LABEL: Record<string, string> = {
  wrong_amount: 'wrong amount',
  description_changed: 'description changed',
  seller_unreachable: 'couldn’t reach the seller',
};

interface Props {
  visible: boolean;
  onDismiss: () => void;
  bidActivity: AuctionBidActivity[];
  bidActivityError: boolean;
  bidCount: number;
  serverNow: string | null;
  formatFromFiat: ReturnType<typeof useFormattedPrice>['formatFromFiat'];
  onRetry: () => void;
  /** The auction is still live — the bidder's own rows can retract. */
  isLive?: boolean;
  onRetractBid?: (bid: AuctionBidActivity) => void;
}

/**
 * Bid history bottom sheet — compact flat rows per 2026 Apple HIG.
 * No card container; hairline-separated rows on the sheet surface.
 * The top bid gets a subtle tint.
 */
export function AuctionBidHistorySheet({
  visible,
  onDismiss,
  bidActivity,
  bidActivityError,
  bidCount,
  serverNow,
  formatFromFiat,
  onRetry,
  isLive = false,
  onRetractBid,
}: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');

  // Server-projected retraction eligibility (GET …/bid-terms). When the
  // terms read has landed, `viewer.canRetract` is the only truthful gate —
  // a bidder inside the final close window with an aged bid sees no
  // affordance instead of a refusal after the fact. While the terms are
  // absent (read in flight / endpoint unreachable) the previous isLive
  // gate stands; the retract route re-derives the window regardless.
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

  // "Top bid" means the standing leader — a withdrawn row can't hold it.
  const topIndex = bidActivity.findIndex((bid) => bid.retractedAt == null);

  return (
    <BottomSheet
      visible={visible}
      onDismiss={onDismiss}
      snapPoint={0.6}
    >
      <View style={styles.sheetHeader}>
        <Headline style={styles.sheetTitle}>Bid history</Headline>
        {bidCount > 0 && (
          <Meta style={[styles.sheetSubtitle, { color: colors.textMuted }]}>
            {bidCount} {bidCount === 1 ? 'bid' : 'bids'}
          </Meta>
        )}
      </View>

      {bidActivityError && (
        <View style={[styles.subSectionError, { backgroundColor: colors.surfaceAlt }]}>
          <Text style={[styles.subSectionErrorText, { color: colors.textMuted }]}>Couldn't load bid history</Text>
          <Pressable
            onPress={onRetry}
            hitSlop={HitSlop.around(IconSize.md)}
            style={({ pressed }) => pressed && { opacity: 0.5 }}
            accessibilityRole="button"
            accessibilityLabel="Retry loading bid history"
          >
            <Text style={[styles.retryText, { color: colors.brand }]}>{t('common:buttons.retry')}</Text>
          </Pressable>
        </View>
      )}

      {!bidActivityError && bidActivity.length === 0 && (
        <Text style={[styles.noBidsText, { color: colors.textMuted }]}>No bids placed yet.</Text>
      )}

      {!bidActivityError && bidActivity.length > 0 && (
        <ScrollView style={styles.sheetScroll} showsVerticalScrollIndicator={false}>
          <View style={styles.bidList}>
            {bidActivity.map((bid, index) => {
              const row: BidActivityDisplayRow = formatBidActivityRow(bid, index, formatFromFiat, serverNow);
              const isTopBid = !row.isRetracted && index === topIndex;
              const canRetract =
                isLive &&
                row.isViewer &&
                !row.isRetracted &&
                !!onRetractBid &&
                serverCanRetract !== false;
              return (
                <View
                  key={bid.id}
                  testID={`bid-history-row-${bid.id}`}
                  style={[styles.bidRow, { borderBottomColor: colors.border }, isTopBid && { backgroundColor: colors.successSubtle }]}
                >
                  {/* eBay’s two-column ledger row: the money is the first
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
                    >
                      {row.amountText}
                    </Text>
                    <View style={styles.bidRowNameLine}>
                      {row.isViewer && (
                        <View style={[styles.viewerBadge, { backgroundColor: colors.brand }]}>
                          <Text style={[styles.viewerBadgeText, { color: colors.textInverse }]}>YOU</Text>
                        </View>
                      )}
                      <Text
                        testID={`bid-history-row-${bid.id}-handle`}
                        style={[styles.bidderName, { color: colors.textSecondary }]}
                        numberOfLines={1}
                      >
                        {row.bidderLabel}
                      </Text>
                      {isTopBid && (
                        <Text style={[styles.topBidLabel, { color: colors.successText }]}>Top bid</Text>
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
                          Automatic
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
                    {row.isRetracted && (
                      <Text
                        testID={`bid-history-row-${bid.id}-retraction`}
                        style={[styles.retractedLabel, { color: colors.textMuted }]}
                      >
                        Retracted
                        {row.isViewer && bid.retractedReason
                          ? ` (${RETRACTION_REASON_LABEL[bid.retractedReason] ?? 'bid withdrawn'})`
                          : ''}
                      </Text>
                    )}
                    {canRetract && (
                      <Pressable
                        onPress={() => onRetractBid?.(bid)}
                        hitSlop={HitSlop.around(IconSize.sm)}
                        style={({ pressed }) => pressed && { opacity: 0.5 }}
                        accessibilityRole="button"
                        accessibilityLabel={`Retract your bid of ${row.amountText}`}
                      >
                        <Text style={[styles.retractLabel, { color: colors.textSecondary }]}>Retract</Text>
                      </Pressable>
                    )}
                  </View>
                </View>
              );
            })}
          </View>
        </ScrollView>
      )}

      {/* Honest eligibility note — a participating bidder whose window has
          closed reads why the affordance is gone instead of guessing. */}
      {retractionClosedNote && !bidActivityError && bidActivity.length > 0 ? (
        <Text style={[styles.retractionNote, { color: colors.textMuted, borderTopColor: colors.border }]}>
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
  sheetSubtitle: {},
  sheetScroll: {
    flex: 1,
  },
  bidList: {},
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
  retryText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.semibold,
  },
});
