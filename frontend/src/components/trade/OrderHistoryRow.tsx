import React from 'react';
import { View, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from '../common/AppIcon';
import { StatusIconChip } from '../common/StatusIconChip';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, Control, FontFamily } from '../../theme/designTokens';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { AppStatusPill } from '../ui/AppStatusPill';
import { Meta, BodyEmphasis, Body } from '../ui/Text';
import { formatShortDateTime, formatFullDateTime } from '../../utils/dateFormat';
import { IconSize } from '../../theme/iconTokens';

export type OrderSide = 'buy' | 'sell';
// Use the canonical OrderStatus from coOwnModels (12-state machine per spec 10 §2.1-2.2)
export type OrderStatus = import('../../data/coOwnModels').OrderStatus;

const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  submitted: 'Submitted',
  accepted: 'Accepted',
  open: 'Open',
  partial: 'Partial',
  filled: 'Filled',
  cancel_pending: 'Cancelling',
  cancelled: 'Cancelled',
  replace_pending: 'Replacing',
  halted_open: 'Halted',
  expired: 'Expired',
  rejected: 'Rejected',
  // Legacy compat — map old status to display label
  partially_filled: 'Partial',
};

function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}


interface OrderHistoryRowProps {
  id: string;
  side: OrderSide;
  type: 'market' | 'limit' | 'protected';
  assetTitle: string;
  quantity: number;
  filledQuantity?: number;
  pricePerShare: string;
  totalAmount: string;
  fee?: string;
  status: OrderStatus;
  timestamp: string;
  onPress?: () => void;
  onCancel?: () => void;
  isCancelling?: boolean;
  /** True when the cancel request was definitively rejected by the server.
   *  The row stays visible and the cancel control shows "Cancel failed — retry". */
  cancelFailed?: boolean;
  issuerHandle?: string;
  issuerAvatar?: string;
  canMessageIssuer?: boolean;
  onPressIssuer?: () => void;
  onMessageIssuer?: () => void;
  // U36: multi-fill receipt detail. When `showReceipt` is true an expandable
  // "Receipt" affordance is rendered below the price row, revealing the
  // executed/remaining quantities, average execution price, fees, timestamps
  // and terminal reason. Fields the backend does not provide are labelled
  // "Not available" rather than fabricated.
  showReceipt?: boolean;
  remainingQuantity?: number;
  averageExecutionPrice?: string | null;
  updatedAt?: string | null;
  terminalReason?: string | null;
}

function resolveSideIcon(side: OrderSide): keyof typeof Ionicons.glyphMap {
  // Direction glyph — buy = position growing (arrow up), sell = position
  // leaving (arrow down). Matches the order book's bid/ask grammar.
  return side === 'buy' ? 'arrow-up' : 'arrow-down';
}

function resolveSideColor(side: OrderSide, colors: ThemeColors): string {
  // Semantic direction colours — the same coownUp/coownDown grammar the
  // book, depth chart and trade ticket use. Buy is never "neutral brand".
  return side === 'buy' ? colors.coownUp : colors.coownDown;
}

function resolveStatusTone(status: string) {
  switch (status) {
    case 'filled':
      return 'positive' as const;
    case 'open':
    case 'accepted':
    case 'submitted':
      return 'warning' as const;
    case 'partially_filled':
    case 'replace_pending':
      return 'accent' as const;
    case 'cancel_pending':
    case 'halted_open':
      return 'warning' as const;
    case 'cancelled':
    case 'expired':
    case 'draft':
      return 'neutral' as const;
    case 'rejected':
      return 'negative' as const;
    default:
      return 'neutral' as const;
  }
}

export function OrderHistoryRow({
  side,
  type,
  assetTitle,
  quantity,
  filledQuantity,
  pricePerShare,
  totalAmount,
  fee,
  status,
  timestamp,
  onPress,
  onCancel,
  isCancelling = false,
  cancelFailed = false,
  issuerHandle,
  issuerAvatar,
  canMessageIssuer = false,
  onPressIssuer,
  onMessageIssuer,
  showReceipt = false,
  remainingQuantity,
  averageExecutionPrice = null,
  updatedAt = null,
  terminalReason = null,
}: OrderHistoryRowProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const [isReceiptOpen, setIsReceiptOpen] = React.useState(false);

  const executed = filledQuantity ?? 0;
  const remaining = remainingQuantity ?? Math.max(0, quantity - executed);
  const NOT_AVAILABLE = 'Not available';

  return (
    <View style={styles.container}>
      <View style={styles.iconWrap}>
        {/* Buy/sell direction status disc — the shared status-chip grammar;
            the side colour (coownUp/coownDown) is the accent, so the disc
            tints itself from the same semantic hue the glyph carries. */}
        <StatusIconChip
          icon={resolveSideIcon(side)}
          accentColor={resolveSideColor(side, colors)}
          size="md"
        />
      </View>

      <View style={styles.body}>
        <Pressable
          onPress={onPress}
          disabled={!onPress}
          accessibilityRole={onPress ? 'button' : undefined}
          accessibilityLabel={`${side} ${quantity} units of ${assetTitle}, ${statusLabel(status)}, ${totalAmount}`}
          style={({ pressed }) => [pressed && { opacity: 0.7 }]}
        >
        <View style={styles.topRow}>
          <BodyEmphasis style={styles.title} numberOfLines={1}>
            {assetTitle}
          </BodyEmphasis>
          <AppStatusPill tone={resolveStatusTone(status)} label={statusLabel(status)} size="sm" />
        </View>

        <View style={styles.metaRow}>
          <Meta style={styles.metaLabel} numberOfLines={1}>
            <Meta style={[styles.sideWord, { color: resolveSideColor(side, colors) }]}>
              {side.toUpperCase()}
            </Meta>
            {'  '}{type}  {status === 'partially_filled' && filledQuantity != null
              ? `${filledQuantity} of ${quantity} filled`
              : `${quantity} units`}
          </Meta>
          <Meta style={styles.timestamp} numberOfLines={1}>{formatShortDateTime(timestamp)}</Meta>
        </View>

        <View style={styles.priceRow}>
          <Body style={styles.price} numberOfLines={1}>{pricePerShare} / unit</Body>
          <BodyEmphasis style={styles.total} numberOfLines={1}>{totalAmount}</BodyEmphasis>
        </View>
        </Pressable>

        {/* U36: expandable multi-fill receipt. Explains one order across
            fills — executed/remaining quantity, average execution, fees,
            timestamps, terminal reason, and a route back to the exact asset. */}
        {showReceipt ? (
          <View style={styles.receiptWrap}>
            <Pressable
              style={styles.receiptToggle}
              onPress={() => setIsReceiptOpen((prev) => !prev)}
              accessibilityRole="button"
              accessibilityLabel={isReceiptOpen ? 'Hide receipt details' : 'Show receipt details'}
              accessibilityState={{ expanded: isReceiptOpen }}
            >
              <Meta style={styles.receiptToggleLabel}>Receipt</Meta>
              <AppIcon
                name={isReceiptOpen ? 'chevron-up' : 'chevron-down'}
                size={IconSize.xs}
                color="textMuted"
                decorative
              />
            </Pressable>

            {isReceiptOpen ? (
              <View style={styles.receiptDetail}>
                <View style={styles.receiptRow}>
                  <Meta style={styles.receiptLabel}>Executed</Meta>
                  <Meta style={styles.receiptValue}>{executed} units</Meta>
                </View>
                <View style={styles.receiptRow}>
                  <Meta style={styles.receiptLabel}>Remaining</Meta>
                  <Meta style={styles.receiptValue}>{remaining} units</Meta>
                </View>
                <View style={styles.receiptRow}>
                  <Meta style={styles.receiptLabel}>Avg execution</Meta>
                  <Meta style={styles.receiptValue}>
                    {averageExecutionPrice ?? NOT_AVAILABLE}
                  </Meta>
                </View>
                <View style={styles.receiptRow}>
                  <Meta style={styles.receiptLabel}>Fees</Meta>
                  <Meta style={styles.receiptValue}>{fee ?? NOT_AVAILABLE}</Meta>
                </View>
                <View style={styles.receiptRow}>
                  <Meta style={styles.receiptLabel}>Created</Meta>
                  <Meta style={[styles.receiptValue, styles.receiptMono]}>
                    {formatFullDateTime(timestamp)}
                  </Meta>
                </View>
                <View style={styles.receiptRow}>
                  <Meta style={styles.receiptLabel}>Updated</Meta>
                  <Meta style={[styles.receiptValue, styles.receiptMono]}>
                    {updatedAt ? formatFullDateTime(updatedAt) : NOT_AVAILABLE}
                  </Meta>
                </View>
                <View style={styles.receiptRow}>
                  <Meta style={styles.receiptLabel}>Reason</Meta>
                  <Meta style={styles.receiptValue}>{terminalReason ?? NOT_AVAILABLE}</Meta>
                </View>
                <Pressable
                  style={styles.receiptAssetLink}
                  onPress={onPress}
                  accessibilityRole="link"
                  accessibilityLabel={`View asset ${assetTitle}`}
                >
                  <Meta style={styles.receiptAssetLinkText}>View asset</Meta>
                  <AppIcon concept="chevron-right" size="micro" color="textSecondary" decorative />
                </Pressable>
              </View>
            ) : null}
          </View>
        ) : null}

        {onCancel ? (
          <AnimatedPressable
            onPress={onCancel}
            disabled={isCancelling}
            accessibilityState={{ disabled: isCancelling, busy: isCancelling }}
            style={styles.cancelAction}
            scaleValue={0.97}
            accessibilityRole="button"
            accessibilityLabel={
              cancelFailed
                ? `Retry cancel ${side} order for ${assetTitle}`
                : `Cancel ${side} order for ${assetTitle}`
            }
          >
            <AppIcon
              name={cancelFailed ? 'alert-circle-outline' : 'close-circle-outline'}
              size={IconSize.sm}
              color={cancelFailed ? 'dangerText' : 'textSecondary'}
              decorative
            />
            <Meta style={[styles.cancelText, cancelFailed && { color: colors.dangerText }]}>
              {cancelFailed
                ? 'Cancel failed — retry'
                : isCancelling
                  ? 'Cancelling…'
                  : 'Cancel remaining'}
            </Meta>
          </AnimatedPressable>
        ) : null}

        {issuerHandle && onPressIssuer && (
          <View style={styles.issuerRow}>
            <AnimatedPressable
              style={styles.issuerChip}
              onPress={onPressIssuer}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={`Open @${issuerHandle} profile`}
              accessibilityHint="Shows issuer profile details"
            >
              {issuerAvatar ? (
                <CachedImage uri={issuerAvatar} style={styles.issuerAvatar} containerStyle={styles.issuerAvatarWrap} contentFit="cover" />
              ) : (
                <View style={styles.issuerAvatarPlaceholder}>
                  <AppIcon concept="person" size="micro" color="textMuted" decorative />
                </View>
              )}
              <Meta style={styles.issuerText} numberOfLines={1}>@{issuerHandle}</Meta>
            </AnimatedPressable>
            {onMessageIssuer && (
              <AnimatedPressable
                style={[styles.messageBtn, !canMessageIssuer && styles.messageBtnDisabled]}
                onPress={onMessageIssuer}
                disabled={!canMessageIssuer}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={canMessageIssuer ? `Message @${issuerHandle}` : 'Issuer is you'}
                accessibilityHint={canMessageIssuer ? 'Opens chat with issuer' : 'Messaging yourself is disabled'}
              >
                <AppIcon name={canMessageIssuer ? 'chatbubble-ellipses-outline' : 'checkmark'} size="micro" color="textPrimary" decorative />
              </AnimatedPressable>
            )}
          </View>
        )}
      </View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: Space.md,
    paddingVertical: Space.smMd,
    backgroundColor: colors.background,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  iconWrap: {
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Space.xs,
    marginTop: Space.xxs,
  },
  body: {
    flex: 1,
    minWidth: 0,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Space.xxs,
    gap: Space.sm,
  },
  title: {
    flex: 1,
    minWidth: 0,
    flexShrink: 1,
    marginRight: Space.sm,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: Space.xs,
    gap: Space.sm,
  },
  metaLabel: {
    flexShrink: 1,
    minWidth: 0,
  },
  // Side word carries the direction colour AND heavier weight — direction
  // is never colour-only (the word itself is the label).
  sideWord: {
    fontFamily: FontFamily.semibold,
  },
  timestamp: {
    flexShrink: 0,
    fontVariant: ['tabular-nums'],
  },
  priceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Space.sm,
  },
  price: {
    color: colors.textSecondary,
    flexShrink: 1,
    minWidth: 0,
  },
  total: {
    fontVariant: ['tabular-nums'],
    flexShrink: 0,
  },
  cancelAction: {
    alignSelf: 'flex-start',
    minHeight: Control.row,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs + 1,
    marginTop: Space.xs,
    paddingRight: Space.sm,
  },
  cancelText: {
    color: colors.textSecondary,
  },
  issuerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: Space.sm,
    paddingTop: Space.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  issuerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
  },
  issuerAvatarWrap: {
    width: 20,
    height: 20,
    borderRadius: Radius.full,
    overflow: 'hidden',
  },
  issuerAvatar: {
    width: 20,
    height: 20,
    borderRadius: Radius.full,
  },
  issuerAvatarPlaceholder: {
    width: 20,
    height: 20,
    borderRadius: Radius.full,
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  issuerText: {
    color: colors.textSecondary,
  },
  messageBtn: {
    width: 28,
    height: 28,
    borderRadius: Radius.full,
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  messageBtnDisabled: {
    opacity: 0.5,
  },
  // U36: expandable receipt
  receiptWrap: {
    marginTop: Space.sm,
    paddingTop: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  receiptToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    // Text-sized disclosure row: Control.row (48pt) already clears the floor.
    // Naming Control.hit declares the >=44pt target; slop here would steal
    // touch area from the price row above.
    minWidth: Control.hit,
    minHeight: Control.row,
  },
  receiptToggleLabel: {
    color: colors.textSecondary,
  },
  receiptDetail: {
    marginTop: Space.xs,
    gap: Space.xs,
  },
  receiptRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: Space.md,
  },
  receiptLabel: {
    color: colors.textMuted,
    flexShrink: 0,
  },
  receiptValue: {
    textAlign: 'right',
    flex: 1,
  },
  receiptMono: {
    fontVariant: ['tabular-nums'],
  },
  receiptAssetLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    // Same declaration as receiptToggle: a 48pt text row names the hit floor
    // instead of padding into the receipt rows above it.
    minWidth: Control.hit,
    minHeight: Control.row,
    marginTop: Space.xs,
  },
  receiptAssetLinkText: {
    color: colors.textSecondary,
  },
});
