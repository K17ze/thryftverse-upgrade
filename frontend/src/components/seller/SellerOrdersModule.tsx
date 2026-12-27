/**
 * SellerOrdersModule — the action radar of the Seller Hub.
 *
 * Composition (flat canvas, no card chrome — the thumbnail image IS the surface):
 *   1. Section header — "Orders" + "View all". The triage line under it
 *      states the seller's next action once: ship count + money at stake.
 *   2. Order queue — compact product images with readable prices and deadlines.
 *   3. Flat task rows — hairline-separated non-order tasks (offers, listing
 *      issues, catalogue, payout holds) with SLA due labels. No icon
 *      circles: the due label and title weight carry the urgency.
 *   4. Honest empty state — "All clear", qualified when sources are stale.
 *
 * Per Design.md + AGENTS.md anti-AI policy: no spinners (skeleton rows while
 * loading), no decorative chrome, tabular figures on every number.
 */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, FontFamily, Control, ThumbSize } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { CachedImage } from '../CachedImage';
import { IconSize } from '../../theme/iconTokens';
import { normaliseOrderStatus, isTerminalStatus, humaniseStatus } from '../../utils/orderDetailLogic';
// "Is this shipment in flight" is the shared vocabulary's answer, not a list of
// status spellings this module keeps.
import { isInTransitStatus } from '../../../../packages/domain/orderStatus';
import { formatShortDate } from '../../utils/dateFormat';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { SellerHubTask } from '../../services/sellerHubApi';

/** The repo's established shape for passing the catalogue resolver into the
 *  pure copy helpers below (ConversationManagementRow, AssetOwnershipSection). */
type AppTFunction = ReturnType<typeof useAppTranslation>['t'];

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
  /** Batch-label entry — generate labels for the dispatch queue at once
   *  (Depop multi_shipping_label grammar). Owners-only surface; absent hides it. */
  onBatchLabels?: () => void;
}

interface OrderSla {
  label: string;
  tone: 'danger' | 'soon' | 'pending';
}

/**
 * The order's operative deadline, derived from confirmed status and shipByDate:
 * 'Awaiting payment' buckets unpaid orders (ship when paid, never a
 * ship-by); every unshipped paid order carries its real "Ship by {date}"
 * deadline; overdue flips to danger. Terminal/dispatched orders render no
 * chip — the status line under the title already tells that story.
 */
function orderSla(
  order: Pick<SellerOrderPreview, 'status' | 'shipByDate'>,
  t: AppTFunction,
): OrderSla | null {
  const status = normaliseOrderStatus(order.status);
  if (status === 'created') return { label: t('sellerHub.slaAwaitingPayment'), tone: 'pending' };
  if (isTerminalStatus(status) || isInTransitStatus(status)) {
    return null;
  }
  if (!order.shipByDate) return null;
  const due = new Date(order.shipByDate);
  if (isNaN(due.getTime())) return null;
  const diffHours = (due.getTime() - Date.now()) / (1000 * 60 * 60);
  if (diffHours < 0) return { label: t('sellerHub.slaOverdue'), tone: 'danger' };
  if (diffHours < 24) return { label: t('sellerHub.slaHoursToShip', { count: Math.ceil(diffHours) }), tone: 'danger' };
  if (diffHours < 48) return { label: t('sellerHub.slaDaysToShip', { count: Math.ceil(diffHours / 24) }), tone: 'soon' };
  return { label: t('sellerHub.slaShipBy', { date: formatShortDate(due) }), tone: 'soon' };
}

/**
 * The task's SLA line, with urgency as a fact rather than a string match.
 * This used to substring-match English words ("Overdue", "Critical") against
 * the rendered label to decide the danger colour — the moment the label
 * resolved through the catalogue in another language, every task went
 * quiet-red-free. The tone is decided where the deadline is computed.
 */
function formatDueAt(dueAt: string | null, t: AppTFunction): { label: string; urgent: boolean } | null {
  if (!dueAt) return null;
  const due = new Date(dueAt);
  if (isNaN(due.getTime())) return null;
  const diffMs = due.getTime() - Date.now();
  const diffHours = diffMs / (1000 * 60 * 60);
  if (diffHours < 0) return { label: t('sellerHub.dueOverdueSla'), urgent: true };
  if (diffHours < 12) return { label: t('sellerHub.dueCriticalSla', { count: Math.ceil(diffHours) }), urgent: true };
  if (diffHours < 24) return { label: t('sellerHub.dueHoursRemaining', { count: Math.ceil(diffHours) }), urgent: false };
  const diffDays = Math.ceil(diffHours / 24);
  return { label: t('sellerHub.dueInDays', { count: diffDays }), urgent: false };
}

function taskTitle(task: SellerHubTask): string {
  return task.count > 1 ? `${task.count} ${task.actionLabel.toLowerCase()}` : task.actionLabel;
}

function consequenceCopy(task: SellerHubTask, t: AppTFunction): string {
  if (task.type === 'ship_order') return t('sellerHub.consequencePayoutHeld');
  // Task-type copy where the generic kind language would misstate the risk:
  // a verification demand risks recourse, not rating; an open import batch
  // is paused pipeline work, not restricted visibility; a return case the
  // seller has not answered does not quietly cost a rating - once the response
  // window closes the buyer can ask the platform to decide it for them
  // (backend/api/src/routes/returns.ts:185-215).
  if (task.type === 'verification_demand') return t('sellerHub.consequenceRecourse');
  if (task.type === 'catalogue_awaiting') return t('sellerHub.consequenceImport');
  if (task.type === 'respond_return_case') return t('sellerHub.consequenceEscalates');
  switch (task.consequence?.kind) {
    case 'money':
      return t('sellerHub.consequencePayoutHeld');
    case 'buyer':
      return t('sellerHub.consequenceBuyerWaiting');
    case 'trust':
      return t('sellerHub.consequenceRating');
    case 'listing':
      return t('sellerHub.consequenceVisibility');
    default:
      return t('sellerHub.consequenceRespondSoon');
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
  onBatchLabels,
}) => {
  const { colors } = useAppTheme();
  const styles = createStyles(colors);
  const { t } = useAppTranslation('myProfile');

  // Awaiting-payment bucket — the eBay "Waiting for payment" lane, counted
  // from real fetched order facts (status 'created'), never from a guess.
  const awaitingPaymentCount = orders.filter(
    (order) => normaliseOrderStatus(order.status) === 'created'
  ).length;

  // Non-order tasks only — ship_order work is carried by the order queue.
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
        <Text style={styles.sectionTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{t('sellerHub.orders')}</Text>
        <View style={styles.headerActions}>
          {onBatchLabels && (
            <AnimatedPressable
              onPress={onBatchLabels}
              activeOpacity={0.7}
              scaleValue={0.97}
              hapticFeedback="light"
              accessibilityRole="button"
              accessibilityLabel={t('sellerHub.batchLabelsA11y')}
              style={styles.viewAllHit}
            >
              <Text style={styles.viewAllText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('sellerHub.batchLabels')}</Text>
            </AnimatedPressable>
          )}
          <AnimatedPressable
            onPress={onViewAllOrders}
            activeOpacity={0.7}
            scaleValue={0.97}
            hapticFeedback="light"
            accessibilityRole="button"
            accessibilityLabel={t('sellerHub.viewAllOrdersA11y', { count: orders30dCount })}
            style={styles.viewAllHit}
          >
            <Text style={styles.viewAllText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('sellerHub.viewAll')}</Text>
          </AnimatedPressable>
        </View>
      </View>

      {/* The triage line states the next action once: ship count, payment
          count and money at stake. Nested <Text> does not inherit
          maxFontSizeMultiplier, so each fact-bearing segment restates the
          ceiling (the ' · ' separators are punctuation chrome). */}
      {(pendingOrdersCount > 0 || awaitingPaymentCount > 0 || atStakeGbp > 0) && (
        <Text style={styles.triageLine} accessibilityRole="text" maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {pendingOrdersCount > 0 ? (
            <Text style={[styles.triageShip, { color: colors.dangerText }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {t('sellerHub.toShip', { count: pendingOrdersCount })}
            </Text>
          ) : null}
          {pendingOrdersCount > 0 && (awaitingPaymentCount > 0 || atStakeGbp > 0) ? (
            <Text style={{ color: colors.textMuted }}> · </Text>
          ) : null}
          {awaitingPaymentCount > 0 ? (
            <Text style={{ color: colors.warningText }} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {t('sellerHub.awaitingPaymentCount', { count: awaitingPaymentCount })}
            </Text>
          ) : null}
          {awaitingPaymentCount > 0 && atStakeGbp > 0 ? (
            <Text style={{ color: colors.textMuted }}> · </Text>
          ) : null}
          {atStakeGbp > 0 ? (
            <Text style={{ color: colors.textSecondary }} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {t('sellerHub.atStake', { amount: formatMoney(atStakeGbp) })}
            </Text>
          ) : null}
        </Text>
      )}

      {/* Order work queue: media identifies the item; text carries the deadline. */}
      {isOrdersLoading ? (
        <View style={styles.railContent} accessibilityLabel={t('sellerHub.loadingOrdersA11y')} accessibilityRole="progressbar">
          {[0, 1, 2].map((i) => (
            <View key={i} style={styles.skeletonCard}>
              <View style={styles.skeletonThumb} />
              <View style={styles.orderCopy}>
                <View style={[styles.skeletonLine, { width: '80%' }]} />
                <View style={[styles.skeletonLine, { width: '55%' }]} />
              </View>
            </View>
          ))}
        </View>
      ) : ordersFailed ? null : orders.length > 0 ? (
        <View style={styles.railContent}>
          {orders.map((order) => {
            const sla = orderSla(order, t);
            return (
              <AnimatedPressable key={order.id} style={styles.orderCard}
                onPress={() => onOpenOrder(order.id)} activeOpacity={0.7} scaleValue={0.98}
                accessibilityRole="button"
                accessibilityLabel={`${order.title}, ${formatMoney(order.totalGbp)}, ${sla?.label ?? humaniseStatus(normaliseOrderStatus(order.status))}`}
                accessibilityHint={t('sellerHub.openOrderHint')}>
                {order.imageUri ? (
                  <CachedImage uri={order.imageUri} style={styles.thumb} contentFit="contain" downscaleWidth={104} />
                ) : (
                  <View style={[styles.thumb, styles.thumbEmpty]}>
                    <AppIcon concept="package" size={IconSize.sm} color="textMuted" accessible={false} />
                  </View>
                )}
                <View style={styles.orderCopy}>
                  <Text style={styles.orderTitle} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{order.title}</Text>
                  <Text style={styles.orderPrice} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{formatMoney(order.totalGbp)}</Text>
                  {sla ? (
                    <Text style={[styles.orderStatus, {
                      color: sla.tone === 'danger' ? colors.dangerText
                        : sla.tone === 'pending' ? colors.warningText : colors.textSecondary,
                    }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{sla.label}</Text>
                  ) : <Text style={styles.orderStatus} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{humaniseStatus(normaliseOrderStatus(order.status))}</Text>}
                </View>
              </AnimatedPressable>
            );
          })}
        </View>
      ) : null}

      {/* ── Orders-only empty state ── */}
      {ordersEmpty ? (
        <View style={styles.emptyRow}>
          <Text style={styles.emptyTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('sellerHub.noOrdersYet')}</Text>
        </View>
      ) : null}

      {/* ── Flat task rows — hairline separated, no icon chrome ── */}
      {visibleTasks.length > 0 ? (
        <View style={styles.taskList}>
          {visibleTasks.map((task) => {
            const due = formatDueAt(task.dueAt, t);
            const dueLabel = due?.label ?? null;
            const urgent = due?.urgent ?? false;
            const critical = task.priority === 'critical';
            const subtitle =
              task.consequence?.amountGbp != null && task.consequence.amountGbp > 0
                ? `${t('sellerHub.atStake', { amount: formatMoney(task.consequence.amountGbp) })} · ${consequenceCopy(task, t)}`
                : consequenceCopy(task, t);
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
                  <Text style={[styles.taskTitle, { color: critical ? colors.dangerText : colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
                    {taskTitle(task)}
                  </Text>
                  {/* The consequence line carries the at-stake amount when
                      the task has one — it reflows at large text instead of
                      ellipsising the money away on one line. */}
                  <Text style={styles.taskConsequence} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                    {subtitle}
                  </Text>
                </View>
                {dueLabel ? (
                  <Text style={[styles.taskDue, { color: urgent ? colors.dangerText : colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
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
          <Text style={styles.clearTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{t('sellerHub.allClear')}</Text>
          {/* The stale qualifier is an honesty caveat — it reflows rather
              than truncating at large text. */}
          <Text style={styles.clearSub} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {tasksStale ? t('sellerHub.allClearStale') : t('sellerHub.allClearSub')}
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
    headerActions: {
      flexDirection: 'row',
      alignItems: 'center',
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

    // Compact order rows; only product media has visible containment.
    railContent: {
      paddingHorizontal: Space.md,
      paddingVertical: Space.xxs,
    },
    orderCard: {
      flexDirection: 'row', alignItems: 'center', gap: Space.sm,
      minHeight: 88, paddingVertical: Space.sm,
      borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSubtle,
    },
    orderCopy: { flex: 1, minWidth: 0 },
    thumb: { width: ThumbSize.sm, height: ThumbSize.sm, borderRadius: Radius.md },
    thumbEmpty: { backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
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
    skeletonCard: { flexDirection: 'row', alignItems: 'center', gap: Space.sm, minHeight: 88 },
    skeletonThumb: {
      width: ThumbSize.sm,
      height: ThumbSize.sm,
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
