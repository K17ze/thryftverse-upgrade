import React, { useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { AspectRatio, Control, HitSlop, Radius, Space } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { MEDIA_STAGE_SURFACE } from '../../constants/colors';
import { Video, ResizeMode } from '../compat/Video';
import type {
  OrderSaleReceipt,
  SaleReceiptClipStatus,
  SaleReceiptTimelineEntry,
} from '../../services/commerceApi';
import { readerLocale } from '../../utils/readerLocale';

interface Props {
  receipt: OrderSaleReceipt;
  /** Pre-formatted sale price (the screen owns the currency formatter). */
  salePriceLabel: string;
}

/** How many timeline rows show before the "all events" disclosure. */
const TIMELINE_VISIBLE = 8;

/** Honest clip-unavailable copy — one line per verdict, no invented detail. */
const CLIP_STATE_COPY: Record<Exclude<SaleReceiptClipStatus, 'available'>, string> = {
  pending: 'The clip unlocks once the show ends.',
  recording_disabled: 'Recording was off for this show.',
  no_recording: 'No recording was captured for this sale.',
  expired: 'This clip is no longer available — sale receipts are kept for a limited window.',
};

const shortDate = (iso: string): string => {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return '';
  return new Date(parsed).toLocaleDateString(readerLocale(), {
    day: 'numeric',
    month: 'short',
  });
};

const clockTime = (iso: string): string => {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return '';
  return new Date(parsed).toLocaleTimeString(readerLocale(), {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
};

const secondsLabel = (seconds: number): string => {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
};

function timelineLabel(entry: SaleReceiptTimelineEntry, priceLabel: string): string {
  const amount = entry.amountGbp != null ? ` for ${priceLabel}` : '';
  switch (entry.type) {
    case 'bid': return `Bid${amount}`;
    case 'lot.scheduled': return 'Lot scheduled';
    case 'lot.opened': return 'Lot opened';
    case 'lot.closing': return 'Closing';
    case 'lot.closed': return 'Bidding closed';
    case 'lot.sold': return `Sold${amount}`;
    case 'lot.passed': return 'Passed';
    case 'lot.cancelled': return 'Cancelled';
    case 'lot.extension':
      return entry.extensionCount != null ? `Extended (×${entry.extensionCount})` : 'Extended';
    case 'lot.order_created': return 'Order created';
    case 'lot.payment_reserved': return 'Payment reserved';
    case 'lot.payment_failed': return 'Payment failed';
    case 'lot.settlement_started': return 'Settlement started';
    case 'lot.settlement_completed': return 'Settlement completed';
    case 'lot.bid_accepted': return `Bid accepted${amount}`;
    case 'lot.bid_rejected': return 'Bid rejected';
    default: return entry.type;
  }
}

/**
 * OrderSaleReceiptSection — the live-sale "video receipt" (W28-A).
 * Flat canvas section (hairline separators are owned by the screen): the
 * clip player when a recording exists, an honest one-line state when it
 * does not, and the lot's real bid→sold event sequence underneath. The
 * clip URL comes from the party-gated receipt response only.
 */
function OrderSaleReceiptSectionBase({ receipt, salePriceLabel }: Props) {
  const { colors } = useAppTheme();
  const playerRef = useRef<{ currentTime?: number } | null>(null);
  const [showAll, setShowAll] = useState(false);

  const themed = useMemo(() => ({
    heading: { color: colors.textPrimary },
    meta: { color: colors.textMuted },
    body: { color: colors.textSecondary },
    clipFallback: { borderColor: colors.borderSubtle, backgroundColor: colors.surfaceAlt },
    soldDot: { backgroundColor: colors.successText },
    dot: { backgroundColor: colors.borderSubtle },
    link: { color: colors.brand },
  }), [colors]);

  const { clip } = receipt;
  const clipAvailable = clip.status === 'available' && !!clip.url;
  const visible = showAll ? receipt.timeline : receipt.timeline.slice(0, TIMELINE_VISIBLE);
  const hiddenCount = receipt.timeline.length - visible.length;

  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <AppIcon concept="video" size="md" color="textSecondary" decorative />
        <Text style={[styles.heading, themed.heading]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          Won live
        </Text>
      </View>
      <Text style={[styles.meta, themed.meta]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
        {`“${receipt.sessionTitle}” · sold for ${salePriceLabel} · ${shortDate(receipt.soldAt)}`}
      </Text>

      {clipAvailable ? (
        <View>
          <Video
            source={{ uri: clip.url! }}
            style={styles.clipPlayer}
            resizeMode={ResizeMode.CONTAIN}
            useNativeControls
            isMuted={false}
            playerRef={playerRef}
            onReadyForDisplay={() => {
              // Seek into the sale segment — the URL is the whole-show
              // recording; startSeconds marks where this lot opened.
              if (playerRef.current && clip.startSeconds != null && clip.startSeconds > 0) {
                try {
                  playerRef.current.currentTime = clip.startSeconds;
                } catch {
                  // Seek is best-effort — the clip still plays from 0.
                }
              }
            }}
            accessibilityLabel={`Sale moment from ${receipt.sessionTitle}`}
          />
          <Text style={[styles.meta, themed.meta]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {clip.startSeconds != null && clip.endSeconds != null
              ? `${secondsLabel(clip.startSeconds)}–${secondsLabel(clip.endSeconds)} into the show`
              : 'Sale moment from the show'}
            {receipt.receiptExpiresAt
              ? ` · available until ${shortDate(receipt.receiptExpiresAt)}`
              : ''}
          </Text>
        </View>
      ) : (
        <View style={[styles.clipFallback, themed.clipFallback]}>
          <AppIcon name="videocam-off-outline" size="standard" color="textMuted" decorative />
          <Text style={[styles.meta, themed.meta, styles.clipFallbackText]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {CLIP_STATE_COPY[
              clip.status === 'available' ? 'no_recording' : clip.status
            ]}
          </Text>
        </View>
      )}

      {visible.length > 0 ? (
        <View style={styles.timeline}>
          {visible.map((entry, index) => {
            const isSold = entry.type === 'lot.sold';
            const at = clockTime(entry.at);
            return (
              <View key={`${entry.type}:${entry.at}:${index}`} style={styles.timelineRow}>
                <View style={[styles.dot, isSold ? themed.soldDot : themed.dot]} />
                <Text
                  style={[
                    styles.timelineLabel,
                    isSold ? themed.heading : themed.body,
                    isSold && styles.timelineLabelSold,
                  ]}
                  maxFontSizeMultiplier={MAX_FONT_SCALE.content}
                  numberOfLines={1}
                >
                  {timelineLabel(entry, salePriceLabel)}
                </Text>
                {at ? (
                  <Text style={[styles.timelineTime, themed.meta]} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
                    {at}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}

      {hiddenCount > 0 ? (
        <Pressable
          onPress={() => setShowAll(true)}
          hitSlop={HitSlop.around(Control.row / 2)}
          accessibilityRole="button"
          accessibilityLabel={`Show all ${receipt.timeline.length} events`}
          style={styles.showAll}
        >
          <Text style={[styles.showAllText, themed.link]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            Show all {receipt.timeline.length} events
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const OrderSaleReceiptSection = React.memo(OrderSaleReceiptSectionBase);
OrderSaleReceiptSection.displayName = 'OrderSaleReceiptSection';
export { OrderSaleReceiptSection };

const styles = StyleSheet.create({
  section: {
    paddingVertical: Space.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    minHeight: Control.row / 2,
  },
  heading: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
  },
  meta: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginTop: Space.xxs,
  },
  clipPlayer: {
    width: '100%',
    aspectRatio: AspectRatio.wide,
    borderRadius: Radius.md,
    marginTop: Space.sm,
    // A video stage: the letterbox behind a clip stays black in both themes,
    // which is why it is a named constant rather than a theme surface.
    backgroundColor: MEDIA_STAGE_SURFACE,
    overflow: 'hidden',
  },
  clipFallback: {
    marginTop: Space.sm,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    aspectRatio: AspectRatio.wide,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.lg,
  },
  clipFallbackText: {
    textAlign: 'center',
  },
  timeline: {
    marginTop: Space.sm,
  },
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.xxs,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: Radius.full,
  },
  timelineLabel: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  timelineLabelSold: {
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  timelineTime: {
    marginTop: 0,
    fontVariant: ['tabular-nums'],
  },
  showAll: {
    marginTop: Space.xs,
    alignSelf: 'flex-start',
    minHeight: Control.row / 2,
    justifyContent: 'center',
  },
  showAllText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
});
