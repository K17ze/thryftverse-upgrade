import React, { memo, useEffect, useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Control, HitSlop, Radius, Space, Stroke } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2, TABULAR_NUMERAL_FRAGMENT } from '../../theme/typography.v2';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { IconSize, type IoniconsGlyphName } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import {
  normaliseOrderStatus,
  humaniseStatus,
  getStatusBadgeColors,
  isTerminalStatus,
  isCancelledStatus,
  needsAction,
  returnCaseActionLine,
  type OrderRole,
  type ReturnCaseAwaiting,
} from './orderCapabilities';
import { resolveDispatchDeadline } from '../../../../packages/domain/orderCapabilities';
import { formatShortDate, formatTime } from '../../utils/dateFormat';
import { resolveOrderHoldNotice } from '../../utils/orderDetailLogic';
import { getReservationNoticeState } from '../../utils/reservationNotice';

export interface OrderViewModel {
  id: string;
  listingId: string;
  title: string;
  image: string;
  totalGbp: number;
  /**
   * Units bought, from the order's frozen quote snapshot (migration 392 contract).
   * Absent on payloads that predate the list projection, and never rendered as a
   * "1×" badge — a single unit is the default, not information.
   */
  quantity?: number;
  status: string;
  createdAt: string;
  trackingNumber: string | null;
  shippingProvider: string | null;
  role: OrderRole;
  counterpartyUsername: string | null;
  /** Ship-by deadline (ISO 8601) — shown as an urgent badge when present. */
  shipByDate?: string | null;
  /** The exact service the buyer paid for (from the immutable snapshot). */
  serviceName?: string | null;
  /** Authoritative delivery timestamp (ISO 8601) — evidence for delivered orders. */
  deliveredAt?: string | null;
  /** Human-readable ETA window from the fulfilment snapshot, e.g. "2–3 days". */
  etaWindow?: string | null;
  /**
   * Capability-resolved next action for the viewer (e.g. "Track your parcel",
   * "Dispatch this order"). Computed by the parent via resolveCapabilities so
   * the row never reinterprets status strings. Null → no action row.
   */
  nextActionLabel?: string | null;
  /** Server-derived: an open protection claim / return / dispute is attached. */
  hasOpenResolution?: boolean;
  /**
   * Checkout-hold deadline + reservation status from the list payload —
   * drives the compact "Pay by {time}" line on unpaid orders with a live
   * hold. Absent on rows with no reservation.
   */
  checkoutExpiresAt?: string | null;
  reservationStatus?: 'active' | 'converted' | 'expired' | 'cancelled' | null;
  /** Whether the hold has lapsed — the server's answer, from the database
   *  clock. A list row must not decide this from the device clock. */
  reservationExpired?: boolean | null;
  /** Server-derived open return case: who it waits on, its status, and the
   *  seller's response deadline. Absent or null when there is none. */
  returnCaseAwaiting?: ReturnCaseAwaiting;
  returnCaseStatus?: string | null;
  returnCaseRespondBy?: string | null;
  /** A request for more evidence standing on this order's return case, unanswered. Stated by the
   *  same predicate the server counts this row's needs-action classification with. */
  returnCaseEvidenceRequested?: boolean;
}


interface OrderLedgerRowProps {
  order: OrderViewModel;
  formattedTotal: string;
  onPress: () => void;
}

function OrderLedgerRowImpl({ order, formattedTotal, onPress }: OrderLedgerRowProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('orders');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const statusLabel = humaniseStatus(order.status);
  // Badge tint + ink come as one semantic pair — the *Subtle background and
  // the *Text foreground the theme publishes for the status tone. No alpha
  // suffix is concatenated onto a resolved colour here.
  const statusBadge = getStatusBadgeColors(order.status, colors);
  const statusColor = statusBadge.foreground;
  const cancelled = isCancelledStatus(order.status);
  const terminal = isTerminalStatus(order.status);
  const dateLabel = formatShortDate(order.createdAt);
  // Capability-resolved at the parent — the row never reinterprets status.
  const nextAction = order.nextActionLabel ?? null;
  const returnCaseAwaiting = order.returnCaseAwaiting ?? null;
  const isNeedsAction = needsAction(
    order.status,
    order.role,
    returnCaseAwaiting,
    order.returnCaseEvidenceRequested === true,
  );
  // A return case waiting on the viewer replaces the generic "Resolution in
  // progress" line with what they have to do and by when. A case that has asked
  // the viewer for evidence does the same for a viewer it is not waiting on for
  // its decision - the two facts are not the same fact, and the row states the
  // one that concerns the person reading it.
  const returnLine = returnCaseActionLine({
    role: order.role,
    awaiting: returnCaseAwaiting,
    status: order.returnCaseStatus ?? null,
    respondBy: order.returnCaseRespondBy ?? null,
    evidenceRequested: order.returnCaseEvidenceRequested === true,
    formatDate: formatShortDate,
  });

  // Ship-by deadline urgency (seller view, paid status) — the shared rule, so
  // this row, the chat strip and the fulfilment panel all read one order's
  // deadline the same way. The local version measured a rolling 24-hour clock
  // against `Date.now()` at whatever moment this row happened to render.
  const shipByDeadline = resolveDispatchDeadline({ shipByDate: order.shipByDate });
  const shipByDaysLeft = shipByDeadline?.daysLeft ?? null;
  const shipByOverdue = shipByDeadline?.isOverdue ?? false;
  const shipByUrgent = shipByDeadline?.isUrgent ?? false;
  const showDeadlineBadge = isNeedsAction && order.role === 'seller' && order.shipByDate;

  const contextVerb = order.role === 'buyer' ? t('list.contextBought') : t('list.contextSold');
  const counterpartyLabel = order.counterpartyUsername
    ? `@${order.counterpartyUsername}`
    : null;
  const contextParts = [contextVerb];
  if (counterpartyLabel) contextParts.push(counterpartyLabel);
  if (dateLabel) contextParts.push(dateLabel);
  const contextLine = contextParts.join(' · ');

  // Carrier evidence — one truthful line. Priority:
  //   delivered/completed → authoritative delivery date (+ carrier)
  //   in-flight           → carrier · tracking number (+ purchased ETA window)
  //   no tracking yet     → the exact service the buyer paid for (+ ETA window)
  // Terminal non-delivered states (cancelled/refunded/returned) show none —
  // the status badge is the whole story.
  const statusKey = normaliseOrderStatus(order.status);
  const isDeliveredState = statusKey === 'delivered' || statusKey === 'completed';
  const etaSuffix = order.etaWindow ? ` · ${t('list.etaEstimated', { window: order.etaWindow })}` : '';

  let evidenceIcon: IoniconsGlyphName = 'car-outline';
  let evidenceLine: string | null = null;
  if (isDeliveredState && order.deliveredAt) {
    evidenceIcon = 'checkmark-circle-outline';
    evidenceLine = `${t('list.deliveredOn', { date: formatShortDate(order.deliveredAt) })}${
      order.shippingProvider ? ` · ${order.shippingProvider.toUpperCase()}` : ''}`;
  } else if (terminal) {
    evidenceLine = null;
  } else if (order.trackingNumber) {
    evidenceLine = `${
      order.shippingProvider ? order.shippingProvider.toUpperCase() + ' · ' : ''
    }${order.trackingNumber}${etaSuffix}`;
  } else if (order.serviceName) {
    evidenceLine = `${order.serviceName}${etaSuffix}`;
  }

  // Short order number for scannable reference — first 8 chars uppercased
  const shortOrderNumber = order.id.slice(0, 8).toUpperCase();

  const accessibilityLabel = `${t('list.rowA11y', {
    id: shortOrderNumber,
    title: order.title,
    status: statusLabel,
    total: formattedTotal,
    // `context` is a reserved i18next option — it selects a contextual key variant rather
    // than naming an interpolation slot — so the row's detail line passes under its own name.
    detail: contextLine,
  })}${evidenceLine ? `, ${evidenceLine}` : ''}${nextAction ? `, ${t('list.nextActionA11y', { action: nextAction })}` : ''}${showDeadlineBadge ? `, ${t('list.deadlineBy', { date: formatShortDate(order.shipByDate!) })}` : ''}${returnLine ? `, ${returnLine.text}` : order.hasOpenResolution ? `, ${t('list.resolutionInProgress')}` : ''}`;

  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed, isNeedsAction && styles.rowNeedsAction]}
      onPress={onPress}
      hitSlop={{ top: HitSlop.around(IconSize.compact), bottom: HitSlop.around(IconSize.compact), left: HitSlop.around(IconSize.compact), right: HitSlop.around(IconSize.compact) }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      <CachedImage
        uri={order.image}
        style={styles.thumb}
        containerStyle={styles.thumbContainer}
        contentFit="cover"
      />

      <View style={styles.content}>
        {/* Top row: status badge + order number */}
        <View style={styles.topRow}>
          <View style={[styles.statusBadge, { backgroundColor: statusBadge.background }]}>
            <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
            <Text style={[styles.statusText, { color: statusColor }]} numberOfLines={1}>
              {statusLabel}
            </Text>
          </View>
          <Text style={styles.orderNumber}>#{shortOrderNumber}</Text>
        </View>

        {/* Item title */}
        <Text style={styles.title} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{order.title}</Text>

        {/* Units bought. eBay's order card carries a 12sp `order_card_quantity`
            line for the same reason: a 3× order and a 1× order are different
            purchases, and the row should say so before the buyer opens it. Only
            rendered above one unit — "1×" on every row is noise, not information. */}
        {typeof order.quantity === 'number' && order.quantity > 1 && (
          <Text style={styles.quantity} numberOfLines={1}>
            {t('list.quantity', { count: order.quantity })}
          </Text>
        )}

        {/* Bottom row: context (verb · counterparty · date) + total */}
        <View style={styles.bottomRow}>
          <Text style={styles.context} numberOfLines={1}>
            {cancelled
              ? (dateLabel ? `${t('status.cancelled.label')} · ${dateLabel}` : t('status.cancelled.label'))
              : contextLine}
          </Text>
          {/* The order total is the row's money — financial ceiling. It
              carries no numberOfLines, so at large text it wraps with the
              context line beside it instead of truncating. */}
          <Text style={styles.total} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{formattedTotal}</Text>
        </View>

        {evidenceLine && (
          <View style={styles.inlineMetaRow}>
            <AppIcon
              name={evidenceIcon}
              size={IconSize.micro}
              color={isDeliveredState ? 'successText' : 'textMuted'}
              accessible={false}
            />
            <Text
              style={[styles.tracking, isDeliveredState && { color: colors.successText }]}
              numberOfLines={1}
            >
              {evidenceLine}
            </Text>
          </View>
        )}

        {/* Deadline badge — shown for seller needs-action orders with a ship-by date */}
        {showDeadlineBadge && (
          <View style={[
            styles.deadlineBadge,
            shipByOverdue
              ? { backgroundColor: colors.dangerSubtle, borderColor: colors.dangerBorder }
              : shipByUrgent
                ? { backgroundColor: colors.warningSubtle, borderColor: colors.warningBorder }
                : { backgroundColor: colors.brandSubtle, borderColor: colors.border },
          ]}>
            <AppIcon
              name={shipByOverdue ? 'alert-circle' : 'time-outline'}
              size={IconSize.micro}
              color={shipByOverdue ? colors.dangerText : shipByUrgent ? colors.warningText : colors.textSecondary}
              accessible={false}
            />
            <Text style={[
              styles.deadlineText,
              { color: shipByOverdue ? colors.dangerText : shipByUrgent ? colors.warningText : colors.textSecondary },
            ]}>
              {shipByOverdue
                ? t('list.deadlineOverdue')
                : shipByUrgent && shipByDaysLeft === 0
                  ? t('list.deadlineToday')
                  : shipByUrgent
                    ? t('list.deadlineTomorrow', { date: formatShortDate(order.shipByDate!) })
                    : t('list.deadlineBy', { date: formatShortDate(order.shipByDate!) })}
            </Text>
          </View>
        )}

        {/* Checkout-hold deadline — a live "Pay by {time}" on unpaid orders
            whose reservation still stands. Held rows only: a lapsed or
            converted hold is a detail-screen story, not a list line. */}
        <HoldDeadlineLine
          status={order.status}
          expiresAt={order.checkoutExpiresAt}
          reservationStatus={order.reservationStatus}
          reservationExpired={order.reservationExpired}
        />

        {/* Open resolution — a protection claim, return, or dispute is in
            flight on this order. A single muted line, not a badge: it's a
            state signal, not an action. */}
        {returnLine ? (
          <View style={styles.inlineMetaRow}>
            <AppIcon
              name={returnLine.overdue ? 'alert-circle' : 'return-down-back-outline'}
              size={IconSize.micro}
              color={returnLine.overdue ? 'dangerText' : 'warningText'}
              accessible={false}
            />
            <Text
              style={[styles.tracking, { color: returnLine.overdue ? colors.dangerText : colors.warningText }]}
              numberOfLines={1}
            >
              {returnLine.text}
            </Text>
          </View>
        ) : order.hasOpenResolution && (
          <View style={styles.inlineMetaRow}>
            <AppIcon name="protection" size={IconSize.sm} color="warningText" accessible={false} />
            <Text style={[styles.tracking, { color: colors.warningText }]} numberOfLines={1}>
              {t('list.resolutionInProgress')}
            </Text>
          </View>
        )}

        {/* Next action — capability-resolved hint (e.g. "Track your parcel",
            "Dispatch this order", "Check your item"). */}
        {nextAction && (
          <View style={styles.nextActionRow}>
            <AppIcon name="arrow-forward-circle-outline" size={IconSize.micro} color="brand" accessible={false} />
            <Text style={styles.nextActionText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{nextAction}</Text>
          </View>
        )}
      </View>

      <AppIcon concept="forward" size={IconSize.sm} color="textMuted" style={styles.chevron} accessible={false} />
    </Pressable>
  );
}

// Same cadence as OrderHoldNotice on the detail surface, and used the same
// way: only for payloads that carry no server answer about the hold. The line
// shows the clock time the hold ends, not a live countdown, so when the server
// has answered there is no clock to poll.
const HOLD_TICK_MS = 15_000;

/**
 * Compact list-row "Pay by {time}" — rendered only while an unpaid order
 * still holds the item (resolveOrderHoldNotice → 'held'). When the fields
 * are absent (older payloads, no reservation) or the hold has converted or
 * lapsed, the row renders nothing rather than a guessed deadline.
 *
 * Liveness comes from the backend's `reservationExpired` — the database clock
 * that owns the deadline and that POST /payments/intents enforces — so a row
 * cannot read "Pay by 14:32" on a phone whose clock is slow and offer Pay on
 * an order the API will refuse, or drop the line on a phone whose clock is
 * fast while the hold is still open.
 */
function HoldDeadlineLine({
  status,
  expiresAt,
  reservationStatus,
  reservationExpired,
}: {
  status: string;
  expiresAt: string | null | undefined;
  reservationStatus: OrderViewModel['reservationStatus'];
  reservationExpired: OrderViewModel['reservationExpired'];
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const serverAnswered = reservationExpired !== undefined && reservationExpired !== null;
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (serverAnswered) return;
    const id = setInterval(() => setNowMs(Date.now()), HOLD_TICK_MS);
    return () => clearInterval(id);
  }, [serverAnswered]);

  const clockState = serverAnswered ? null : getReservationNoticeState(expiresAt, nowMs);
  const state = resolveOrderHoldNotice(status, reservationStatus, reservationExpired, clockState);
  if (state !== 'held' || !expiresAt) return null;

  return (
    <View style={[styles.inlineMetaRow, styles.holdLineContainer]}>
      <AppIcon name="clock" size={IconSize.micro} color="warningText" accessible={false} />
      <Text style={[styles.holdLine, { color: colors.warningText }]} numberOfLines={1}>
        {t('order.payBy', { time: formatTime(expiresAt) })}
      </Text>
    </View>
  );
}

export const OrderLedgerRow = memo(OrderLedgerRowImpl);

export const THUMB_SIZE = 80;

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: Space.md,
    paddingHorizontal: Space.md,
    minHeight: 76,
    gap: Space.md,
  },
  rowPressed: {
    opacity: 0.7,
  },
  rowNeedsAction: {
    // Subtle left accent for needs-action rows — the eye finds urgent work first
    borderLeftWidth: Stroke.emphasis,
    borderLeftColor: colors.brand,
    paddingLeft: Space.md - Stroke.emphasis,
  },
  thumbContainer: {
    width: THUMB_SIZE,
    height: THUMB_SIZE * 1.25,
    borderRadius: Radius.md,
    overflow: 'hidden',
  },
  thumb: {
    width: '100%',
    height: '100%',
  },
  content: {
    flex: 1,
    gap: Space.xxsXs,
  },
  // Top row: status badge (left) + order number (right)
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
    marginBottom: Space.xxs,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xxsXs,
    borderRadius: Radius.full,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: Radius.sm,
  },
  statusText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  // Order number — monospace-feel reference, muted
  orderNumber: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    color: colors.textMuted,
    ...TABULAR_NUMERAL_FRAGMENT,
  },
  title: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.textPrimary,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
  },
  // Units line — the 12sp meta role in secondary ink, one 4pt step under the
  // title (eBay's `order_card_quantity` = 12sp sits in the same position).
  quantity: {
    marginTop: Space.xs,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    lineHeight: TypographyV2.meta.lineHeight,
    color: colors.textSecondary,
  },
  // Bottom row: context (left) + total (right) — scannable financial summary
  bottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
    marginTop: Space.xxs,
  },
  total: {
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
    fontFamily: TypographyV2.priceList.fontFamily,
    letterSpacing: TypographyV2.priceList.letterSpacing,
    color: colors.textPrimary,
    ...TABULAR_NUMERAL_FRAGMENT,
  },
  context: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    color: colors.textMuted,
  },
  // Icon + meta text inline row — single grammar for evidence / hold / resolution lines
  inlineMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  tracking: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    color: colors.textMuted,
    marginTop: Space.xxs,
  },
  chevron: {
    marginTop: Space.xxs,
  },
  nextActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginTop: Space.xs,
  },
  nextActionText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    color: colors.brand,
  },
  // Checkout-hold deadline — compact warning line on live-hold rows
  holdLineContainer: {
    marginTop: Space.xs,
  },
  holdLine: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    ...TABULAR_NUMERAL_FRAGMENT,
  },
  // Deadline badge — urgent ship-by indicator for seller needs-action rows
  deadlineBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xxsXs,
    borderRadius: Radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: Space.xs,
    alignSelf: 'flex-start',
  },
  deadlineText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
});
