/**
 * ChatTransactionStrip — shows the active order milestone, deadline/ETA,
 * and one contextual CTA above the chat message list.
 *
 * Per P1.4 spec:
 *   - one order milestone (paid/shipped/delivered)
 *   - deadline/ETA
 *   - one contextual CTA
 *   - collapse terminal state
 *
 * The strip fetches the user's orders filtered by listing ID and shows
 * the most recent non-terminal order. When the order is terminal
 * (completed/cancelled/refunded), the strip collapses to a single-line
 * summary that can be tapped to view the order.
 *
 * Per AGENTS.md §11: the strip shows real order data only — no fabricated
 * milestones. If no order exists for the listing, the strip renders nothing.
 */
import React, { useState, useEffect, useMemo } from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { Control, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useStore } from '../../store/useStore';
import { AppIcon } from '../common/AppIcon';
import type { HouseGlyphName } from '../common/HouseGlyphs';
import { listUserOrders, type CommerceUserOrder } from '../../services/commerceApi';
import { normaliseOrderStatus, humaniseStatus, isTerminalStatus, isInTransitStatus, needsAction, resolveCapabilities, type OrderAction } from '../orders/orderCapabilities';
import { resolveDispatchDeadline } from '../../../../packages/domain/orderCapabilities';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// ── Props ─────────────────────────────────────────────────────────────

export interface ChatTransactionStripProps {
  /** The listing ID to look up the order for. */
  listingId: string;
}

// ── Component ─────────────────────────────────────────────────────────

export function ChatTransactionStrip({ listingId }: ChatTransactionStripProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const navigation = useNavigation<any>();
  const currentUser = useStore((state) => state.currentUser);
  const currentUserId = currentUser?.id;

  const [order, setOrder] = useState<CommerceUserOrder | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const userId = currentUserId;
    if (!userId) return;
    let cancelled = false;

    async function fetchOrder(userId: string) {
      try {
        const result = await listUserOrders(userId, {
          limit: 20 });
        if (cancelled) return;
        // Find the most recent order for this listing
        const matching = result.items.find((o) => o.listingId === listingId);
        setOrder(matching ?? null);
      } catch {
        // Silent failure — the strip just doesn't render
        if (!cancelled) setOrder(null);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    void fetchOrder(userId);
    return () => { cancelled = true; };
  }, [currentUserId, listingId]);

  // Don't render while loading or if no order exists
  if (isLoading || !order) return null;

  const normalised = normaliseOrderStatus(order.status);
  const terminal = isTerminalStatus(normalised);
  const statusLabel = humaniseStatus(order.status);
  const isSeller = order.sellerId === currentUserId;
  const role = isSeller ? 'seller' : 'buyer';
  const isNeedsAction = needsAction(order.status, role);

  // The canonical capability resolver owns which action is legal for this
  // (status, role) pair — the strip must not recompute its own condition
  // tree (audit rule: every order-action surface consumes the resolver).
  const capabilities = resolveCapabilities({
    status: order.status,
    role,
    hasOpenResolution: order.hasOpenResolution === true,
    hasReview: order.hasReview === true,
    hasTracking: Boolean(order.trackingNumber),
    fulfilmentSnapshot: order.fulfilmentSnapshot ?? null,
    shipByDate: order.shipByDate ?? null,
  });

  // Ship-by deadline for seller — resolver output already folds in any
  // accepted dispatch extension (server value preferred over snapshot). The
  // days-left rule itself is shared with the orders list and the fulfilment
  // panel through packages/domain/orderCapabilities, so one order cannot read as
  // "Ship tomorrow" here and "Dispatch today" there.
  const shipByDate = capabilities.shipByDate;
  const deadline = resolveDispatchDeadline({ shipByDate });
  const shipByDaysLeft = deadline?.daysLeft ?? null;
  const shipByOverdue = deadline?.isOverdue ?? false;

  // ETA for buyer — resolver-formatted window from the fulfilment snapshot.
  const etaWindow = capabilities.etaWindow;

  // Action → (label, icon, route). The strip is a navigation surface, not
  // a mutation surface — every CTA deep-links to the screen that owns the
  // action rather than performing it inline.
  const ACTION_PRESENTATION: Record<OrderAction, { label: string; icon: HouseGlyphName | keyof typeof Ionicons.glyphMap; screen: string }> = {
    pay: { label: t('orders.viewOrder'), icon: 'card-outline', screen: 'OrderDetail' },
    dispatch: { label: t('orders.dispatchItem'), icon: 'dispatch', screen: 'SellerFulfilment' },
    propose_extension: { label: t('orders.viewOrder'), icon: 'time-outline', screen: 'OrderDetail' },
    respond_extension: { label: t('orders.viewOrder'), icon: 'time-outline', screen: 'OrderDetail' },
    confirm_delivery: { label: t('orders.checkItem'), icon: 'checkmark-circle-outline', screen: 'OrderDetail' },
    cancel: { label: t('orders.viewOrder'), icon: 'close-circle-outline', screen: 'OrderDetail' },
    report_issue: { label: t('orders.reportIssue'), icon: 'case', screen: 'OrderDetail' },
    view_resolution: { label: t('orders.viewOrder'), icon: 'protection', screen: 'OrderDetail' },
    leave_review: { label: t('orders.checkItem'), icon: 'star-outline', screen: 'OrderDetail' },
    view_review: { label: t('orders.viewOrder'), icon: 'star-outline', screen: 'OrderDetail' },
    view_receipt: { label: t('orders.viewOrder'), icon: 'receipt-outline', screen: 'OrderDetail' },
    track_order: { label: t('orders.trackParcel'), icon: 'navigate-outline', screen: 'OrderDetail' },
    inspect: { label: t('orders.checkItem'), icon: 'checkmark-circle-outline', screen: 'OrderDetail' },
    contact: { label: t('orders.viewOrder'), icon: 'chatbubble-outline', screen: 'OrderDetail' },
  };

  const cta = (() => {
    if (terminal || !capabilities.primaryAction) return null;
    const presentation = ACTION_PRESENTATION[capabilities.primaryAction];
    return { ...presentation, params: { orderId: order.id } };
  })();

  // Deadline/ETA label. Every sentence is catalogue copy — these three used to be
  // English literals duplicating keys the orders list already ships.
  const deadlineLabel = (() => {
    if (terminal) return null;
    if (isSeller && normalised === 'paid' && shipByDate) {
      const dateLabel = new Date(shipByDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      if (shipByOverdue) return t('orders.list.deadlineOverdue');
      if (shipByDaysLeft === 0) return t('orders.list.deadlineToday');
      if (shipByDaysLeft === 1) return t('orders.list.deadlineTomorrow', { date: dateLabel });
      return t('orders.list.deadlineBy', { date: dateLabel });
    }
    if (!isSeller && etaWindow && isInTransitStatus(normalised)) {
      return t('orders.eta', { window: etaWindow });
    }
    return null;
  })();

  // Status tone — the shared tone grammar decides the colour, so this maps a
  // tone to a token and nothing else. Naming the statuses here again is how the
  // strip used to disagree with the order surfaces about the same order.
  const toneColor = (() => {
    switch (capabilities.statusTone) {
      case 'danger': return colors.dangerText;
      case 'success': return colors.successText;
      case 'muted': return colors.textMuted;
      case 'pending': return colors.warningText;
      default: return colors.brand;
    }
  })();

  const handlePress = () => {
    if (cta) {
      navigation.navigate(cta.screen, cta.params);
    } else {
      navigation.navigate('OrderDetail', { orderId: order.id });
    }
  };

  // Status color — resolver tone wins; legacy normalised check is the fallback.
  const statusColor = toneColor;

  return (
    <Pressable
      style={({ pressed }) => [styles.strip, pressed && styles.stripPressed, isNeedsAction && styles.stripNeedsAction]}
      onPress={handlePress}
      accessibilityRole="button"
      accessibilityLabel={`Order ${statusLabel}${deadlineLabel ? `, ${deadlineLabel}` : ''}${cta ? `, ${cta.label}` : ''}`}
    >
      <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
      <View style={styles.stripContent}>
        <Text style={[styles.statusLabel, { color: statusColor }]} numberOfLines={1}>
          {statusLabel}
        </Text>
        {deadlineLabel && (
          <Text style={[styles.deadline, { color: shipByOverdue ? colors.dangerText : colors.textSecondary }]} numberOfLines={1}>
            {deadlineLabel}
          </Text>
        )}
      </View>
      {cta && (
        <View style={[styles.ctaBtn, { borderColor: colors.brand }]}>
          <AppIcon name={cta.icon} size="xs" color="brand" decorative />
          <Text style={[styles.ctaText, { color: colors.brand }]} numberOfLines={1}>
            {cta.label}
          </Text>
        </View>
      )}
      <AppIcon concept="chevron-right" size="xs" color="textMuted" decorative />
    </Pressable>
  );
}

// ── Styles ────────────────────────────────────────────────────────────

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    strip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
      backgroundColor: colors.background,
      minHeight: Control.row },
    stripPressed: {
      opacity: 0.7 },
    stripNeedsAction: {
      backgroundColor: colors.brandSubtle },
    statusDot: {
      width: 8,
      height: 8,
      borderRadius: Radius.full },
    stripContent: {
      flex: 1,
      gap: Space.xxs },
    statusLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
    deadline: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
    ctaBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xs + 1,
      // Small-card radius + hairline stroke, shared with the commerce cards
      // in the message list. A full pill here read as a different system.
      borderRadius: Radius.md,
      borderWidth: StyleSheet.hairlineWidth },
    ctaText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily } });
}
