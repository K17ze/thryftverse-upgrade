import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, FontFamily } from '../../theme/designTokens';;
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { CommerceDetailTransactionSurface } from '../commerce/detail';
import {
  auctionCopyKey,
  resolveAuctionActivityCopy,
  resolveAuctionBidderValueLabels,
} from '../../utils/auctionCopyResolution';
import {
  isAuctionBiddingOpen,
  isAuctionPreBidOpen,
  isAuctionTerminalStatus,
  resolveAuctionActivityFrame,
} from '../../../../packages/domain/auctionStatus';
import type { ResolvedAuctionStatus } from '../../../../packages/domain/auctionStatus';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { AuctionViewerState } from '../../services/marketApi';
import type { ReserveStatus } from '../../utils/auctionDetailLogic';

interface Props {
  /** The lot's resolved status. This surface used to be handed `isTerminal`, `isLive` and
   *  `isUpcoming` — three paraphrases of one value computed by its parent — and asked to infer from
   *  them which words to print. It now asks the same authority every other auction surface asks. */
  status: ResolvedAuctionStatus;
  priceLabel: string;
  priceText: string;
  /** Subordinate conversion line under the headline value (local fiat
   *  equivalent in dual-currency mode). Demoted — never headline size. */
  priceEquivalentText?: string | null;
  primaryState: { text: string; color: string } | null;
  reserveStatus: ReserveStatus | 'none';
  subordinateStateText: string | null;
  /** Scheduled lot's pre-bid tally. Only the frame the status earns reads it. */
  preBidCount?: number;
  viewerState: AuctionViewerState;
  bidCount: number;
  /** Public watcher count — eBay pairs demand signals ("8 bids · 23
   *  watchers") on the activity line. Omitted when zero or unset. */
  watcherCount?: number;
  /** Primary-unit text for the "Minimum to lead" row; null when the
   *  backend reports no minimum. */
  minimumNextBidText: string | null;
  /** Primary-unit text for the bidder's armed maximum ("Your max bid"); null
   *  unless the backend knows the viewer is the current leader. Optional so a
   *  panel rendered without auction state (tests, skeletons) still compiles. */
  viewerMaxBidText?: string | null;
}

/**
 * Zone C — auction transaction surface.
 *
 * State-driven hierarchy. A LIVE lot leads with the current bid at the
 * surface's hero scale, one primary state sentence beside it, and the
 * demand tally as a labelled row. A SCHEDULED lot's story is the start
 * countdown — the status banner owns that moment — so the price recedes
 * to a quiet lockup at list scale: "Starting bid" as a meta label, the
 * amount at priceList size, the fiat equivalent as one subordinate line,
 * and the pre-bid tally as a single quiet meta line (the tally already
 * names the book, so no eyebrow restates it). Reserve status is factual
 * only — a quiet inline line where the old pill sat, never persuasive
 * gap copy, and fail-closed: rendered only for a reserve the backend
 * actually reports.
 *
 * REA grounding (eBay 6.280.0.4, sha256 799f3f3b…): the bid module's
 * standing hierarchy is a first-class view-model object —
 * `ListingDetailQuery$LeadingBid` / `AuctionAutoRefreshQuery$LeadingBid`
 * with `convertedLeadingBid` and `isWinningBid` — and its state copy is
 * one sentence per standing, each carrying its own next step ("You're
 * already the highest bidder", "Another bidder is winning. Increase your
 * bid.", "Reserve price not met. Increase your bid."). This surface keeps
 * that grammar: the price is the dominant figure, exactly one state
 * sentence sits beside it in the standing's own colour, and the labelled
 * rows below carry facts (tally, minimum to lead, armed max) without a
 * second sentence competing with the first.
 */
export function AuctionBidPanel({
  status,
  priceLabel,
  priceText,
  priceEquivalentText,
  primaryState,
  reserveStatus,
  subordinateStateText,
  preBidCount = 0,
  viewerState,
  bidCount,
  watcherCount = 0,
  minimumNextBidText,
  viewerMaxBidText = null,
}: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');

  if (isAuctionTerminalStatus(status)) return null;

  const isLive = isAuctionBiddingOpen(status);
  // The same domain gate the activity frame asks — a scheduled lot is the
  // one that accepts pre-bids — so the price treatment and the tally
  // vocabulary can never disagree about what this lot is.
  const isScheduled = isAuctionPreBidOpen(status);
  const activity = resolveAuctionActivityCopy(resolveAuctionActivityFrame(status), {
    bidCount,
    preBidCount,
    watcherCount,
  });
  const bidderValueLabels = resolveAuctionBidderValueLabels();
  const hasReservePosture = reserveStatus === 'met' || reserveStatus === 'not_met';

  return (
    <CommerceDetailTransactionSurface
      family="auction"
      flush
      surfaceColor={colors.surface}
      primaryLabel={isScheduled ? undefined : priceLabel}
      primaryValue={isScheduled ? undefined : priceText}
      primaryEquivalent={isScheduled ? undefined : priceEquivalentText ?? undefined}
      headlineAside={
        isScheduled || !primaryState ? undefined : (
          <Text
            style={[
              styles.primaryStateSentence,
              { color: primaryState.color },
            ]}
            maxFontSizeMultiplier={MAX_FONT_SCALE.content}
          >
            {primaryState.text}
          </Text>
        )
      }
      statusRow={hasReservePosture ? (
        <Text
          style={[
            styles.reserveInlineLine,
            { color: reserveStatus === 'met' ? colors.successText : colors.warningText },
          ]}
          numberOfLines={1}
          maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
        >
          {t(auctionCopyKey(
            reserveStatus === 'met' ? 'presentation.state.reserveMet' : 'presentation.state.reserveNotMet',
          ))}
        </Text>
      ) : undefined}
    >
      {/* Scheduled lot — the countdown banner above owns this state's hero
          moment, so the price recedes: quiet meta label, list-scale amount,
          one subordinate conversion line. The viewer's own state sentence
          (pre-bid placed, watching) keeps its place under the lockup. */}
      {isScheduled ? (
        <>
          <View style={styles.scheduledPriceLockup}>
            <Text
              style={[styles.scheduledPriceLabel, { color: colors.textSecondary }]}
              numberOfLines={1}
            >
              {priceLabel}
            </Text>
            <Text
              style={[styles.scheduledPriceValue, { color: colors.textPrimary }]}
              accessibilityRole="text"
              adjustsFontSizeToFit
              minimumFontScale={0.6}
              numberOfLines={1}
              maxFontSizeMultiplier={MAX_FONT_SCALE.content}
            >
              {priceText}
            </Text>
            {priceEquivalentText ? (
              <Text
                style={[styles.scheduledPriceEquivalent, { color: colors.textMuted }]}
                numberOfLines={1}
                maxFontSizeMultiplier={MAX_FONT_SCALE.content}
              >
                {priceEquivalentText}
              </Text>
            ) : null}
          </View>
          {primaryState ? (
            <Text
              style={[styles.scheduledStateLine, { color: primaryState.color }]}
              maxFontSizeMultiplier={MAX_FONT_SCALE.content}
            >
              {primaryState.text}
            </Text>
          ) : null}
        </>
      ) : null}
      {/* Subordinate metadata — countdown demotes here when the
          viewer-state sentence dominates so only one state element
          has primary visual weight. */}
      {subordinateStateText ? (
        <Text
          style={[styles.subordinateMetadata, { color: colors.textSecondary }]}
          maxFontSizeMultiplier={MAX_FONT_SCALE.content}
        >
          {subordinateStateText}
        </Text>
      ) : null}
      {isScheduled ? (
        /* One quiet meta line — the tally and the watcher count. The frame's
         * heading is not rendered above it: "No pre-bids yet · 1 watching"
         * already says what the book is, and an eyebrow restating it is
         * label-everything disease. */
        <Text
          style={[styles.scheduledActivityLine, { color: colors.textSecondary, borderTopColor: colors.border }]}
          numberOfLines={1}
          maxFontSizeMultiplier={MAX_FONT_SCALE.content}
        >
          {activity.value}
        </Text>
      ) : (
        <View style={[styles.transactionBidActivityRow, { borderTopColor: colors.border }]}>
          <Text style={[styles.transactionBidActivityLabel, { color: colors.textSecondary }]} numberOfLines={1}>
            {activity.label}
          </Text>
          {/* The heading and the tally beside it are one composition, decided once by
           * `resolveAuctionActivityFrame` — which frame a lot earns, what its tally counts, and whether a
           * zero count is a claim the row makes about itself. */}
          <Text style={[styles.transactionBidActivityValue, { color: colors.textPrimary }]} numberOfLines={1}>
            {activity.value}
          </Text>
        </View>
      )}
      {/* Minimum to lead (outbid) — actionable emphasis inside the
          surface. The dock carries the "Bid again" action. Primary
          unit only — the conversion already rides under the headline. */}
      {isLive && viewerState === 'outbid' && minimumNextBidText != null && (
        <View style={[styles.transactionMinRow, { borderTopColor: colors.border }]}>
          <Text style={[styles.transactionMinLabel, { color: colors.textSecondary }]} numberOfLines={1}>
            {bidderValueLabels.minimumToLead}
          </Text>
          <Text
            style={[styles.transactionMinValue, { color: colors.textPrimary }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
          >
            {minimumNextBidText}
          </Text>
        </View>
      )}
      {/* Armed maximum — the bidder's own ceiling, which is what actually decides
          every automatic bid placed for them. eBay ships this row ("Your max bid").
          The server only emits viewerMaxBidGbp while the viewer is the leader. */}
      {isLive && viewerMaxBidText != null && (
        <View style={[styles.transactionMinRow, { borderTopColor: colors.border }]}>
          <Text style={[styles.transactionMinLabel, { color: colors.textSecondary }]} numberOfLines={1}>
            {bidderValueLabels.yourMaxBid}
          </Text>
          <Text
            style={[styles.transactionMinValue, { color: colors.textPrimary }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
            accessibilityLabel={`${bidderValueLabels.yourMaxBid} ${viewerMaxBidText}`}
          >
            {viewerMaxBidText}
          </Text>
        </View>
      )}
    </CommerceDetailTransactionSurface>
  );
}

const styles = StyleSheet.create({
  // ── Transaction surface internal rows ──
  // Primary state sentence — one dominant line in the headline aside.
  // Uses tabular numerals so per-second countdown updates don't cause
  // layout shift. Color is applied inline from the primaryState memo
  // so only one accent communicates urgency.
  primaryStateSentence: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  // Subordinate metadata — countdown demotes here when the viewer-state
  // sentence dominates. Kept small and neutral so it never competes
  // with the primary state sentence.
  subordinateMetadata: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.regular,
    fontVariant: ['tabular-nums'],
    marginTop: Space.sm,
  },
  transactionBidActivityRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: Space.sm,
    marginTop: Space.md,
    paddingTop: Space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  transactionBidActivityLabel: {
    fontSize: TypographyV2.label.size,
    lineHeight: TypographyV2.label.lineHeight,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase',
  },
  transactionBidActivityValue: {
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
    fontFamily: FontFamily.bold,
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
  },
  transactionMinRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: Space.sm,
    paddingVertical: Space.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  transactionMinLabel: {
    fontSize: TypographyV2.label.size,
    lineHeight: TypographyV2.label.lineHeight,
    fontFamily: FontFamily.semibold,
    textTransform: 'uppercase',
    letterSpacing: TypographyV2.label.letterSpacing,
    flexShrink: 1,
  },
  transactionMinValue: {
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
    fontFamily: FontFamily.bold,
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
    flexShrink: 1,
    minWidth: 0,
  },
  // ── Scheduled-state lockup ──
  // The same demotion grammar the surface applies to a live lockup — meta
  // label over value over subordinate conversion — at list scale instead of
  // hero scale. The scheduled lot's hero moment is the start countdown in the
  // status banner; this panel states the opening price as context.
  scheduledPriceLockup: {
    flexDirection: 'column',
    gap: Space.xsSm,
  },
  scheduledPriceLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  scheduledPriceValue: {
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
    fontFamily: TypographyV2.priceList.fontFamily,
    letterSpacing: TypographyV2.priceList.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  scheduledPriceEquivalent: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  // The viewer's own state sentence on a scheduled lot ("Pre-bid placed",
  // "Watching — we'll notify you…"). Subordinate to the lockup above it.
  scheduledStateLine: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    fontVariant: ['tabular-nums'],
    marginTop: Space.sm,
  },
  // The pre-bid tally and watcher count as one quiet meta line — no eyebrow
  // above it, no bold value beside it. Same hairline rhythm as the labelled
  // activity row it replaces on this state.
  scheduledActivityLine: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    fontVariant: ['tabular-nums'],
    marginTop: Space.md,
    paddingTop: Space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  // Reserve posture as a quiet inline status line where the pill used to sit:
  // the words carry the state, the colour reinforces it. No fill, no border,
  // no glyph — containment without a meaning is chrome.
  reserveInlineLine: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
});
