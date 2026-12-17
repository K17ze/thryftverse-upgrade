/**
 * LiveBidHistorySheet — the in-stream bid ledger for one lot: what the
 * dock's "N bids" count expands into.
 *
 * The row grammar is the auction department's bid-history ledger
 * (AuctionBidHistorySheet family) — one grammar, not two: the money is the
 * first datum, the server-masked handle sits beneath it, the relative time
 * owns the right column, server-generated proxy rows carry the "Automatic"
 * label, and the standing leader is tinted and marked "Top bid". The rows
 * render through the SAME formatter the auction sheet uses
 * (`formatBidActivityRow`) and the SAME copy block
 * (`resolveAuctionBidLedgerCopy`).
 *
 * Identity privacy: the live ledger endpoint masks every handle at the
 * source and withholds the armed ceiling (the bidder's private commitment —
 * exposing it would leak the number to beat). This surface renders the
 * masked handle and nothing else, and states no "you" badge: the endpoint
 * projects no row ownership, so the surface cannot know which row is the
 * viewer's — fail-closed, no badge rather than a guess.
 *
 * Live prepend: while open, `live.bid.placed` rows for this lot prepend
 * without a refetch — the broadcast already carries the masked handle.
 * Server-generated defence/advance rows are ledger-only (the broadcast
 * carries the incoming row only), so the complete book arrives on the next
 * read; the sheet refetches whenever it is (re)opened.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, FlatList, Pressable, useWindowDimensions } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, FontFamily } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import {
  fetchLotBidHistory,
  subscribeToBids,
  type LiveLot,
  type LiveLotBidRow } from '../../services/liveShoppingApi';
import {
  formatBidActivityRow } from '../../utils/auctionDetailLogic';
import { resolveAuctionBidLedgerCopy } from '../../utils/auctionCopyResolution';
import { LiveSheetScaffold } from './LiveSheetScaffold';

interface LiveBidHistorySheetProps {
  sessionId: string;
  lot: LiveLot;
  onClose: () => void;
}

export function LiveBidHistorySheet({ sessionId, lot, onClose }: LiveBidHistorySheetProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('liveStreamViewer');
  const { t: tCommerce } = useAppTranslation('commerce');
  const { formatFromFiat } = useFormattedPrice();
  const { height: screenHeight } = useWindowDimensions();
  // The ledger copy is the auction department's — the same words for the
  // same ledger facts (title, loading, empty, unavailable, Top bid,
  // Automatic), so one ledger reads with one vocabulary on both surfaces.
  const copy = useMemo(() => resolveAuctionBidLedgerCopy(), []);

  // The lot's live_lots aggregate id — the identity the ledger endpoint
  // and the bid broadcast both key on (the attempt's pinning rule).
  const lotId = lot.lotId ?? lot.id;

  const [rows, setRows] = useState<LiveLotBidRow[] | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');

  const load = useCallback(async () => {
    setLoadState('loading');
    try {
      const ledger = await fetchLotBidHistory(sessionId, lotId);
      setRows(ledger);
      setLoadState('ready');
    } catch {
      // The read failing is stated here, at the list — an honest error
      // state, never an empty ledger pretending the read succeeded.
      setLoadState('error');
    }
  }, [sessionId, lotId]);

  // Fetch on (re)open — every open re-reads, so the proxy defence/advance
  // rows the broadcast never carries arrive with the next read.
  useEffect(() => {
    void load();
  }, [load]);

  // Prepend without refetch — the broadcast's row is a committed ledger
  // row (masked handle, incoming bid only). Deduped by id: the fetch that
  // lands after a broadcast already contains it.
  useEffect(() => {
    const matchesLot = (id: string) => id === lotId || id === lot.id || id === lot.listingId;
    const unsub = subscribeToBids(sessionId, (payload) => {
      if (!payload.lotId || !matchesLot(payload.lotId)) return;
      const bid = payload.bid;
      if (!bid?.id) return;
      setRows((prev) => {
        // The read hasn't landed — its response will contain the row.
        if (!prev) return prev;
        if (prev.some((row) => row.id === bid.id)) return prev;
        return [
          {
            id: bid.id,
            amount: bid.amount,
            bidderHandleMasked: bid.bidderHandleMasked ?? '',
            // The broadcast carries the incoming row only; server-generated
            // defence/advance rows are ledger-only.
            isAuto: false,
            isProxy: bid.isProxy === true,
            createdAt: bid.timestamp,
          },
          ...prev,
        ];
      });
    });
    return unsub;
  }, [sessionId, lotId, lot.id, lot.listingId]);

  // The standing leader — the engine's own ordering (highest amount,
  // earliest created among ties). Computed over the rows THIS sheet holds;
  // a broadcast prepend can never outrun the read's book without the
  // amount to prove it.
  const topRowId = useMemo(() => {
    if (!rows || rows.length === 0) return null;
    let top = rows[0];
    for (const row of rows) {
      if (
        row.amount > top.amount
        || (row.amount === top.amount && row.createdAt < top.createdAt)
      ) {
        top = row;
      }
    }
    return top.id;
  }, [rows]);

  const renderRow = useCallback(
    ({ item }: { item: LiveLotBidRow }) => {
      // The auction ledger's row formatter — amount text, masked-handle
      // pass-through (the wire value is already server-masked), relative
      // time. Its isTopBid (index-based) is not this sheet's leader rule;
      // the tint and label below read topRowId instead.
      const row = formatBidActivityRow(
        {
          id: item.id,
          bidderUsername: item.bidderHandleMasked,
          amountGbp: item.amount,
          createdAt: item.createdAt,
          isViewer: false,
          isAuto: item.isAuto,
        },
        0,
        formatFromFiat,
      );
      const isTop = item.id === topRowId;
      return (
        <View
          testID={`live-bid-row-${item.id}`}
          style={[
            styles.bidRow,
            { borderBottomColor: colors.border },
            isTop && { backgroundColor: colors.successSubtle },
          ]}
        >
          {/* The ledger row: money first (top-left, primary), masked handle
              beneath, relative time in the right column — the auction
              sheet's anatomy exactly. */}
          <View style={styles.bidRowLeft}>
            <Text
              testID={`live-bid-row-${item.id}-amount`}
              style={[styles.bidAmount, { color: colors.textPrimary }]}
              maxFontSizeMultiplier={MAX_FONT_SCALE.financial}
            >
              {row.amountText}
            </Text>
            <View style={styles.bidRowNameLine}>
              <Text
                testID={`live-bid-row-${item.id}-handle`}
                style={[styles.bidderName, { color: colors.textSecondary }]}
                numberOfLines={1}
                maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
              >
                {row.bidderLabel}
              </Text>
              {isTop ? (
                <Text style={[styles.topBidLabel, { color: colors.successText }]}>
                  {copy.topBid}
                </Text>
              ) : null}
              {row.isAuto ? (
                <Text
                  testID={`live-bid-row-${item.id}-auto`}
                  style={[styles.autoBidLabel, { color: colors.textMuted }]}
                >
                  {copy.automatic}
                </Text>
              ) : null}
            </View>
          </View>
          <View style={styles.bidRowRight}>
            {row.relativeTime ? (
              <Text
                testID={`live-bid-row-${item.id}-time`}
                style={[styles.bidRelativeTime, { color: colors.textMuted }]}
              >
                {row.relativeTime}
              </Text>
            ) : null}
          </View>
        </View>
      );
    },
    [colors, copy, formatFromFiat, styles, topRowId],
  );

  return (
    <LiveSheetScaffold onClose={onClose} overlayAccessibilityLabel={t('a11y.closeBidSheet')}>
      <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>{copy.title}</Text>

      {loadState === 'error' ? (
        <View style={[styles.errorBlock, { backgroundColor: colors.surfaceAlt }]}>
          <Text style={[styles.errorText, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {copy.unavailable}
          </Text>
          <Pressable
            onPress={() => void load()}
            accessibilityRole="button"
            accessibilityLabel={copy.retryUnavailable}
            style={({ pressed }) => (pressed ? { opacity: 0.5 } : undefined)}
          >
            <Text style={[styles.retryText, { color: colors.brand }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              {tCommerce('common:buttons.retry')}
            </Text>
          </Pressable>
        </View>
      ) : null}

      {loadState === 'loading' && rows === null ? (
        <Text style={[styles.stateText, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {copy.loading}
        </Text>
      ) : null}

      {loadState === 'ready' && rows !== null && rows.length === 0 ? (
        <Text style={[styles.stateText, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {copy.empty}
        </Text>
      ) : null}

      {rows !== null && rows.length > 0 ? (
        <FlatList
          testID="live-bid-history-ledger"
          data={rows}
          keyExtractor={(item) => item.id}
          renderItem={renderRow}
          style={[styles.ledgerList, { maxHeight: screenHeight * 0.45 }]}
          showsVerticalScrollIndicator={false}
        />
      ) : null}
    </LiveSheetScaffold>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  sheetTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
    textAlign: 'center' },
  // The ledger rows — the auction sheet's anatomy: hairline-separated flat
  // rows on the sheet surface, no card container, the standing leader
  // subtly tinted.
  bidRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Space.sm,
    paddingVertical: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth },
  bidRowLeft: {
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: Space.xs,
    flex: 1 },
  bidRowNameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs },
  // The masked handle is the least critical datum on the name line, so it
  // absorbs the shrink at large text / long handles instead of pushing the
  // Top bid and Automatic labels off the row.
  bidderName: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: FontFamily.semibold,
    flexShrink: 1,
    minWidth: 0 },
  bidAmount: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: FontFamily.bold,
    fontVariant: ['tabular-nums'] },
  bidRowRight: {
    flexDirection: 'column',
    alignItems: 'flex-end',
    gap: Space.xs },
  bidRelativeTime: {
    fontSize: TypographyV2.label.size,
    lineHeight: TypographyV2.label.lineHeight,
    fontFamily: FontFamily.regular,
    fontVariant: ['tabular-nums'] },
  topBidLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.meta.letterSpacing },
  autoBidLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.medium,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontStyle: 'italic' },
  ledgerList: {
    flexGrow: 0 },
  stateText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.regular,
    textAlign: 'center' },
  errorBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderRadius: Space.sm },
  errorText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.regular },
  retryText: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.semibold } });