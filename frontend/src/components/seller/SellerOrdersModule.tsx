/**
 * SellerOrdersModule — the action radar of the Seller Hub.
 *
 * Composition (flat canvas, no card chrome — the thumbnail image IS the surface):
 *   1. Section header — "Orders" + "View all". The triage line under it
 *      states the seller's next action once: ship count + money at stake.
 *   2. Media rail — horizontal rail of real selling orders (104dp thumbnails,
 *      price, status) with SLA chips computed from shipByDate.
 *   3. Flat task rows — hairline-separated non-order tasks (offers, listing
 *      issues, catalogue, payout holds) with SLA due labels. No icon
 *      circles: the due label and title weight carry the urgency.
 *   4. Honest empty state — "All clear", qualified when sources are stale.
 *
 * Per Design.md + AGENTS.md anti-AI policy: no spinners (skeleton rail while
 * loading), no decorative chrome, tabular figures on every number.
 */

import React from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, FontFamily, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { CachedImage } from '../CachedImage';
import { IconSize } from '../../theme/iconTokens';
import { normaliseOrderStatus, isTerminalStatus } from '../../utils/orderDetailLogic';
import { formatShortDate } from '../../utils/dateFormat';
import type { SellerHubTask } from '../../services/sellerHubApi';

export interface SellerOrderPreview {
  id: string;
  title: string;
  imageUri: string | null;
  totalGbp: number;
  status: string;
  createdAt: string;
  shipByDate: string | null;
}

export interface SellerOrdersModuleProps {
  orders: SellerOrderPreview[];
  isOrdersLoading?: boolean;
  /** Orders fetch rejected — the host renders an inline retry; suppress rail + empty copy. */
  ordersFailed?: boolean;
  tasks: SellerHubTask[];
  topTask: SellerHubTask | null;
  pendingOrdersCount: number;
  /** Sum of evidenced consequence amounts across tasks. Zero omits money language. */
  atStakeGbp?: number;
  orders30dCount: number;
  tasksStale?: boolean;
  formatMoney: (value: number | null | undefined) => string;
  onOpenOrder: (orderId: string) => void;
  onNavigateToTask: (task: SellerHubTask) => void;
  onViewAllOrders: () => void;
}

interface OrderSla {
  label: string;
  tone: 'danger' | 'soon' | 'pending';
}

/**
 * The order's operative chip — eBay grammar (seller_hub_lists_list_status_*):
 * 'Awaiting payment' buckets unpaid orders (ship when paid, never a
 * ship-by); every unshipped paid order carries its real "Ship by {date}"
 * deadline; overdue flips to danger. Terminal/dispatched orders render no
 * chip — the status line under the title already tells that story.
 */
function orderSla(order: Pick<SellerOrderPreview, 'status' | 'shipByDate'>): OrderSla | null {
  const status = normaliseOrderStatus(order.status);
  if (status === 'created') return { label: 'Awaiting payment', tone: 'pending' };
  if (isTerminalStatus(status) || status === 'shipped' || status === 'in transit' || status === 'out for delivery') {
    return null;
  }
  if (!order.shipByDate) return null;
  const due = new Date(order.shipByDate);
  if (isNaN(due.getTime())) return null;
  const diffHours = (due.getTime() - Date.now()) / (1000 * 60 * 60);
  if (diffHours < 0) return { label: 'Overdue', tone: 'danger' };
  if (diffHours < 24) return { label: `${Math.ceil(diffHours)}h to ship`, tone: 'danger' };
  if (diffHours < 48) return { label: `${Math.ceil(diffHours / 24)}d to ship`, tone: 'soon' };
  return { label: `Ship by ${formatShortDate(due)}`, tone: 'soon' };
}

function formatDueAt(dueAt: string | null): string | null {
  if (!dueAt) return null;
  const due = new Date(dueAt);
  if (isNaN(due.getTime())) return null;
  const diffMs = due.getTime() - Date.now();
  const diffHours = diffMs / (1000 * 60 * 60);
  if (diffHours < 0) return 'Overdue SLA';
  if (diffHours < 12) return `Critical SLA · ${Math.ceil(diffHours)}h left`;
  if (diffHours < 24) return `SLA: ${Math.ceil(diffHours)}h remaining`;
  const diffDays = Math.ceil(diffHours / 24);
  return `Due in ${diffDays}d`;
}

function taskTitle(task: SellerHubTask): string {
  return task.count > 1 ? `${task.count} ${task.actionLabel.toLowerCase()}` : task.actionLabel;
}

function isUrgentDue(dueLabel: string | null): boolean {
  return !!dueLabel && (dueLabel.includes('Overdue') || dueLabel.includes('Critical'));
}

function consequenceCopy(task: SellerHubTask): string {
  if (task.type === 'ship_order') return 'Payout held.';
  // Task-type copy where the generic kind language would misstate the risk:
  // a verification demand risks recourse, not rating; an open import batch
  // is paused pipeline work, not restricted visibility; a return case the
  // seller has not answered does not quietly cost a rating - once the response
  // window closes the buyer can ask the platform to decide it for them
  // (backend/api/src/routes/returns.ts:185-215).
  if (task.type === 'verification_demand') return 'Recourse risk if missed.';
  if (task.type === 'catalogue_awaiting') return 'Import in progress.';
  if (task.type === 'respond_return_case') return 'Escalates if you stay silent.';
  switch (task.consequence?.kind) {
    case 'money':
      return 'Payout held.';
    case 'buyer':
      return 'Buyer waiting.';
    case 'trust':
      return 'Affects rating.';
    case 'listing':
      return 'Visibility restricted.';
    default:
      return 'Respond soon.';
  }
}

export const SellerOrdersModule: React.FC<SellerOrdersModuleProps> = ({
  orders,
  isOrdersLoading = false,
  ordersFailed = false,
  tasks,
  topTask,
  pendingOrdersCount,
  atStakeGbp = 0,
  orders30dCount,
  tasksStale = false,
  formatMoney,
  onOpenOrder,
  onNavigateToTask,
  onViewAllOrders,
}) => {
  const { colors } = useAppTheme();
  const styles = createStyles(colors);

  // Awaiting-payment bucket — the eBay "Waiting for payment" lane, counted
  // from real fetched order facts (status 'created'), never from a guess.
  const awaitingPaymentCount = orders.filter(
    (order) => normaliseOrderStatus(order.status) === 'created'
  ).length;

  // Non-order tasks only — ship_order work is carried by the media rail above.
  const nonShipTasks = tasks.filter((task) => task.type !== 'ship_order');
  const orderedTasks =
    topTask && topTask.type !== 'ship_order'
      ? [topTask, ...nonShipTasks.filter((task) => task.id !== topTask.id)]
      : nonShipTasks;
  const visibleTasks = orderedTasks.slice(0, 4);

  const ordersEmpty = !isOrdersLoading && !ordersFailed && orders.length === 0;
  const showClearRow = !ordersEmpty && !ordersFailed && visibleTasks.length === 0;

  return (
    <View style={styles.container}>
      {/* ── Section header — title + View all; the triage line below
             states ship count and money at stake exactly once. ── */}
      <View style={styles.headerRow}>
        <Text style={styles.sectionTitle}>Orders</Text>
        <AnimatedPressable
          onPress={onViewAllOrders}
          activeOpacity={0.7}
          scaleValue={0.97}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel={`View all orders, ${orders30dCount} in the last 30 days`}
          style={styles.viewAllHit}
        >
          <Text style={styles.viewAllText}>View all</Text>
        </AnimatedPressable>
      </View>

      {(pendingOrdersCount > 0 || awaitingPaymentCount > 0 || atStakeGbp > 0) && (
        <Text style={styles.triageLine} accessibilityRole="text">
          {pendingOrdersCount > 0 ? (
            <Text style={[styles.triageShip, { color: colors.dangerText }]}>
              {pendingOrdersCount} to ship
            </Text>
          ) : null}
          {pendingOrdersCount > 0 && (awaitingPaymentCount > 0 || atStakeGbp > 0) ? (
            <Text style={{ color: colors.textMuted }}> · </Text>
          ) : null}
          {awaitingPaymentCount > 0 ? (
            <Text style={{ color: colors.warningText }}>
              {awaitingPaymentCount} awaiting payment
            </Text>
          ) : null}
          {awaitingPaymentCount > 0 && atStakeGbp > 0 ? (
            <Text style={{ color: colors.textMuted }}> · </Text>
          ) : null}
          {atStakeGbp > 0 ? (
            <Text style={{ color: colors.textSecondary }}>
              {formatMoney(atStakeGbp)} at stake
            </Text>
          ) : null}
        </Text>
      )}

      {/* ── Media rail (skeleton while loading) ── */}
      {isOrdersLoading ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.railContent}
        >
          {[0, 1, 2].map((i) => (
            <View key={i} style={styles.skeletonCard}>
              <View style={styles.skeletonThumb} />
              <View style={[styles.skeletonLine, { width: 84 }]} />
              <View style={[styles.skeletonLine, { width: 52 }]} />
            </View>
          ))}
        </ScrollView>
      ) : ordersFailed ? null : orders.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.railContent}
        >
          {orders.map((order) => {
            const sla = orderSla(order);
            return (
              <AnimatedPressable
                key={order.id}
                style={styles.orderCard}
                onPress={() => onOpenOrder(order.id)}
                activeOpacity={0.7}
                scaleValue={0.97}
                hapticFeedback="light"
                accessibilityRole="button"
                accessibilityLabel={`Order ${order.title}, ${formatMoney(order.totalGbp)}${order.status ? `, ${order.status}` : ''}`}
              >
                <View style={styles.thumbWrap}>
                  {order.imageUri ? (
                    <CachedImage
                      uri={order.imageUri}
                      style={styles.thumb}
                      contentFit="cover"
                      downscaleWidth={208}
                    />
                  ) : (
                    <View style={[styles.thumb, styles.thumbEmpty]}>
                      <AppIcon concept="package" size={IconSize.sm} color="textMuted" accessible={false} />
                    </View>
                  )}
                  {sla ? (
                    <View
                      style={[
                        styles.slaChip,
                        {
                          backgroundColor:
                            sla.tone === 'danger'
                              ? colors.dangerSubtle
                              : sla.tone === 'pending'
                              ? colors.warningSubtle
                              : colors.surfaceAlt,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.slaChipText,
                          {
                            color:
                              sla.tone === 'danger'
                                ? colors.dangerText
                                : sla.tone === 'pending'
                                ? colors.warningText
                                : colors.textSecondary,
                          },
                        ]}
                      >
                        {sla.label}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <Text style={styles.orderTitle} numberOfLines={1}>
                  {order.title}
                </Text>
                <Text style={styles.orderPrice}>{formatMoney(order.totalGbp)}</Text>
                {order.status ? (
                  <Text style={styles.orderStatus} numberOfLines={1}>
                    {order.status}
                  </Text>
                ) : null}
              </AnimatedPressable>
            );
          })}
        </ScrollView>
      ) : null}

      {/* ── Orders-only empty state ── */}
      {ordersEmpty ? (
        <View style={styles.emptyRow}>
          <Text style={styles.emptyTitle}>No orders yet</Text>
        </View>
      ) : null}

      {/* ── Flat task rows — hairline separated, no icon chrome ── */}
      {visibleTasks.length > 0 ? (
        <View style={styles.taskList}>
          {visibleTasks.map((task) => {
            const dueLabel = formatDueAt(task.dueAt);
            const urgent = isUrgentDue(dueLabel);
            const critical = task.priority === 'critical';
            const subtitle =
              task.consequence?.amountGbp != null && task.consequence.amountGbp > 0
                ? `${formatMoney(task.consequence.amountGbp)} at stake · ${consequenceCopy(task)}`
                : consequenceCopy(task);
            return (
              <AnimatedPressable
                key={task.id}
                style={styles.taskRow}
                onPress={() => onNavigateToTask(task)}
                activeOpacity={0.7}
                scaleValue={0.985}
                hapticFeedback="light"
                accessibilityRole="button"
                accessibilityLabel={`${taskTitle(task)}${dueLabel ? `, ${dueLabel}` : ''}`}
              >
                <View style={styles.taskInfo}>
                  <Text style={[styles.taskTitle, { color: critical ? colors.dangerText : colors.textPrimary }]}>
                    {taskTitle(task)}
                  </Text>
                  <Text style={styles.taskConsequence} numberOfLines={1}>
                    {subtitle}
                  </Text>
                </View>
                {dueLabel ? (
                  <Text style={[styles.taskDue, { color: urgent ? colors.dangerText : colors.textMuted }]}>
                    {dueLabel}
                  </Text>
                ) : null}
                <AppIcon concept="forward" size={IconSize.xs} color="textMuted" accessible={false} />
              </AnimatedPressable>
            );
          })}
        </View>
      ) : showClearRow ? (
        /* ── Clear state — honest, and qualified when sources are stale ── */
        <View style={styles.clearRow}>
          <Text style={styles.clearTitle}>All clear</Text>
          <Text style={styles.clearSub} numberOfLines={1}>
            {tasksStale ? 'Status may be out of date — pull to refresh' : 'Nothing waiting on you'}
          </Text>
        </View>
      ) : null}
    </View>
  );
};

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      marginTop: Space.lg,
    },

    // ── Section header ──
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Space.md,
      marginBottom: Space.xxs,
    },
    sectionTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      fontFamily: FontFamily.bold,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing,
      color: colors.textPrimary,
    },
    viewAllHit: {
      minHeight: Control.row,
      justifyContent: 'center',
      paddingLeft: Space.sm,
    },
    viewAllText: {
      fontSize: TypographyV2.caption.size,
      lineHeight: TypographyV2.caption.lineHeight,
      fontFamily: FontFamily.semibold,
      color: colors.brand,
    },
    triageLine: {
      paddingHorizontal: Space.md,
      marginBottom: Space.xs,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.semibold,
      fontVariant: ['tabular-nums'],
    },
    triageShip: {
      fontVariant: ['tabular-nums'],
    },

    // ── Media rail — flat canvas, image radius IS the containment ──
    railContent: {
      paddingHorizontal: Space.md,
      gap: Space.sm,
      paddingVertical: Space.xxs,
    },
    orderCard: {
      width: 112,
    },
    thumbWrap: {
      width: 104,
      height: 104,
    },
    thumb: {
      width: 104,
      height: 104,
      borderRadius: Radius.md,
    },
    thumbEmpty: {
      backgroundColor: colors.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center',
    },
    slaChip: {
      position: 'absolute',
      top: Space.xs,
      left: Space.xs,
      borderRadius: Radius.full,
      paddingHorizontal: Space.xs,
      paddingVertical: Space.xxs,
    },
    slaChipText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.semibold,
      fontVariant: ['tabular-nums'],
      letterSpacing: TypographyV2.meta.letterSpacing,
    },
    orderTitle: {
      marginTop: Space.xs,
      fontSize: TypographyV2.caption.size,
      lineHeight: TypographyV2.caption.lineHeight,
      fontFamily: FontFamily.medium,
      letterSpacing: TypographyV2.caption.letterSpacing,
      color: colors.textPrimary,
    },
    orderPrice: {
      marginTop: Space.xxs,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.semibold,
      letterSpacing: TypographyV2.meta.letterSpacing,
      fontVariant: ['tabular-nums'],
      color: colors.textPrimary,
    },
    orderStatus: {
      marginTop: Space.xxs,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.regular,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textMuted,
    },

    // ── Flat task rows — hairline separated, no card chrome ──
    taskList: {
      paddingHorizontal: Space.md,
    },
    taskRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingVertical: Space.sm,
      minHeight: Control.row,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle,
    },
    taskInfo: {
      flex: 1,
      gap: Space.xxs,
    },
    taskTitle: {
      fontSize: TypographyV2.caption.size,
      lineHeight: TypographyV2.caption.lineHeight,
      fontFamily: FontFamily.medium,
    },
    taskConsequence: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.regular,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textMuted,
    },
    taskDue: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.semibold,
      fontVariant: ['tabular-nums'],
    },

    // ── Clear + empty states — plain typographic rows ──
    clearRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: Space.sm,
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      minHeight: Control.row,
    },
    clearTitle: {
      fontSize: TypographyV2.caption.size,
      lineHeight: TypographyV2.caption.lineHeight,
      fontFamily: FontFamily.semibold,
      color: colors.textPrimary,
    },
    clearSub: {
      flex: 1,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.regular,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textMuted,
    },
    emptyRow: {
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      minHeight: Control.row,
      justifyContent: 'center',
    },
    emptyTitle: {
      fontSize: TypographyV2.caption.size,
      lineHeight: TypographyV2.caption.lineHeight,
      fontFamily: FontFamily.regular,
      color: colors.textSecondary,
    },

    // ── Skeletons — media-shaped, no spinners ──
    skeletonCard: {
      width: 112,
    },
    skeletonThumb: {
      width: 104,
      height: 104,
      borderRadius: Radius.md,
      backgroundColor: colors.surfaceAlt,
    },
    skeletonLine: {
      height: 10,
      marginTop: Space.xs,
      borderRadius: Radius.sm,
      backgroundColor: colors.surfaceAlt,
    },
  });
}
