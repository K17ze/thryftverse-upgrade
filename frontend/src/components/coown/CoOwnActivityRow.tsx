import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Motion } from '../../theme/motionTokens';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { LetterSpacing, Radius, RowGeometry, Space, Typography, ThumbSize } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { CachedImage } from '../CachedImage';

export type CoOwnActivityStatus = 'pending' | 'open' | 'partially_filled' | 'filled' | 'cancelled' | 'rejected' | 'expired';
export type CoOwnActivitySide = 'buy' | 'sell';
/** Doc 10 §3.3: settlement finality states. */
export type CoOwnSettlementState = 'executed' | 'settling' | 'settled' | 'reversed' | 'failed';

export interface CoOwnActivityRowProps {
  imageUri?: string | null;
  title: string;
  side: CoOwnActivitySide;
  units: number;
  unitPriceLabel: string;
  amountLabel: string;
  status: CoOwnActivityStatus;
  timestamp: string;
  onPress?: () => void;
  index?: number;
  // Phase 6: execution reference (order id, execution id, corporate-action id)
  executionRef?: string;
  /** Whether this row is on a public surface (hides user identity). */
  isPublic?: boolean;
  /** Filled units (for partially_filled status). */
  filledUnits?: number;
  /** Doc 10 §3.3: settlement finality state. */
  settlementState?: CoOwnSettlementState;
  /** Settlement ETA label (e.g. "ETA 2h"). */
  settlementEtaLabel?: string;
  /** WS3: Reason the settlement failed. Shown when settlementState is 'failed' or 'reversed'. */
  failureReason?: string | null;
  /** WS3: User-facing recovery action for a failed/reversed settlement. */
  recoveryAction?: string | null;
}

const STATUS_LABELS: Record<CoOwnActivityStatus, { label: string; color: 'success' | 'textSecondary' | 'danger' }> = {
  pending: { label: 'Pending', color: 'textSecondary' },
  open: { label: 'Open', color: 'success' },
  partially_filled: { label: 'Partial', color: 'success' },
  filled: { label: 'Filled', color: 'success' },
  cancelled: { label: 'Cancelled', color: 'textSecondary' },
  rejected: { label: 'Rejected', color: 'danger' },
  expired: { label: 'Expired', color: 'textSecondary' },
};

const SETTLEMENT_LABELS: Record<CoOwnSettlementState, { label: string; icon: React.ComponentProps<typeof Ionicons>['name'] }> = {
  executed: { label: 'Executed · settling', icon: 'sync-outline' },
  settling: { label: 'Settling', icon: 'hourglass-outline' },
  settled: { label: 'Settled', icon: 'checkmark-circle-outline' },
  reversed: { label: 'Reversed', icon: 'swap-horizontal-outline' },
  failed: { label: 'Settlement failed · reversed', icon: 'alert-circle-outline' },
};

export function CoOwnActivityRow({
  imageUri,
  title,
  side,
  units,
  unitPriceLabel,
  amountLabel,
  status,
  timestamp,
  onPress,
  index = 0,
  executionRef,
  isPublic,
  filledUnits,
  settlementState,
  settlementEtaLabel,
  failureReason,
  recoveryAction,
}: CoOwnActivityRowProps) {
  const { colors } = useAppTheme();
  const statusCfg = STATUS_LABELS[status];
  const statusColor = statusCfg.color === 'success' ? colors.successText : statusCfg.color === 'danger' ? colors.dangerText : colors.textSecondary;
  // Pill fills are the `*Subtle` partners of the status ink — the token
  // contract that replaced `color + 'NN'` hex-alpha. Neutral status ink
  // (textSecondary) takes `surfaceAlt`, the quiet-chip fill.
  const statusPillColor = statusCfg.color === 'success' ? colors.successSubtle : statusCfg.color === 'danger' ? colors.dangerSubtle : colors.surfaceAlt;
  const isBuy = side === 'buy';

  // Phase 6: status transition indicator
  const showFilledInfo = status === 'partially_filled' && filledUnits != null;

  // Doc 10 §3.3: settlement finality badge
  const settlementCfg = settlementState ? SETTLEMENT_LABELS[settlementState] : null;
  const settlementColor = settlementState === 'settled'
    ? colors.successText
    : settlementState === 'failed' || settlementState === 'reversed'
      ? colors.dangerText
      : colors.textSecondary;
  const settlementPillColor = settlementState === 'settled'
    ? colors.successSubtle
    : settlementState === 'failed' || settlementState === 'reversed'
      ? colors.dangerSubtle
      : colors.surfaceAlt;

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.root, { backgroundColor: colors.background, opacity: pressed ? 0.7 : 1 }]}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${isBuy ? 'bought' : 'sold'} ${units} units${showFilledInfo ? `, ${filledUnits} filled` : ''}, ${amountLabel}, ${statusCfg.label}${settlementCfg ? `, settlement ${settlementCfg.label}` : ''}${executionRef ? `, reference ${executionRef}` : ''}, ${amountLabel || 'amount unavailable'}, ${timestamp}`}
    >
      <View style={styles.imageWrap}>
        {imageUri ? (
          <CachedImage uri={imageUri} style={styles.image} contentFit="cover" transition={Motion.transitions.mediaLoad.duration} />
        ) : (
          <View style={[styles.image, styles.imageFallback, { backgroundColor: colors.surfaceAlt }]}>
            <AppIcon name="trade" size="compact" color="textMuted" decorative />
          </View>
        )}
      </View>

      <View style={styles.body}>
        <View style={styles.titleRow}>
          <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={1}>{title}</Text>
          <Text style={[styles.amount, { color: amountLabel ? colors.textPrimary : colors.textSecondary }]}>
            {amountLabel || 'Amount unavailable'}
          </Text>
        </View>
        <View style={styles.metaRow}>
          <View style={[styles.sidePill, { backgroundColor: isBuy ? colors.coownUpSubtle : colors.coownDownSubtle }]}>
            <Text style={[styles.sideText, { color: isBuy ? colors.coownUp : colors.coownDown }]}>
              {isBuy ? 'BUY' : 'SELL'}
            </Text>
          </View>
          <Text style={[styles.unitsText, { color: colors.textSecondary }]}>
            {units} units × {unitPriceLabel}
          </Text>
          {/* Phase 6: filled units for partial fills */}
          {showFilledInfo && (
            <Text style={[styles.filledText, { color: colors.coownUp }]}>
              ({filledUnits} filled)
            </Text>
          )}
        </View>
        <View style={styles.footerRow}>
          <View style={[styles.statusPill, { backgroundColor: statusPillColor }]}>
            <Text style={[styles.statusText, { color: statusColor }]}>{statusCfg.label}</Text>
          </View>
          {/* Doc 10 §3.3: settlement finality badge */}
          {settlementCfg && (
            <View style={[styles.settlementPill, { backgroundColor: settlementPillColor }]}>
              <AppIcon name={settlementCfg.icon} size="micro" color={settlementColor} decorative />
              <Text style={[styles.settlementText, { color: settlementColor }]} numberOfLines={1}>
                {settlementCfg.label}{settlementEtaLabel ? ` · ${settlementEtaLabel}` : ''}
              </Text>
            </View>
          )}
          {/* Phase 6: execution reference — immutable, no user identity on public rows */}
          {executionRef && (
            <Text style={[styles.refText, { color: colors.textMuted }]} numberOfLines={1}>
              ref {executionRef}
            </Text>
          )}
          <Text style={[styles.timestamp, { color: colors.textMuted }]}>{timestamp}</Text>
        </View>
        {/* WS3: Settlement failure reason + recovery action.
            Equity-market pattern: failed trades must disclose the cause
            and the user's recovery path — not just a badge. */}
        {(settlementState === 'failed' || settlementState === 'reversed') && failureReason && (
          <View style={[styles.failureRow, { backgroundColor: colors.dangerSubtle }]}>
            <AppIcon concept="error" size="micro" color="dangerText" decorative />
            <Text style={[styles.failureText, { color: colors.dangerText }]} numberOfLines={2}>
              {failureReason}{recoveryAction ? ` · ${recoveryAction}` : ''}
            </Text>
          </View>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Activity row around a ThumbSize.row image: 48 + Space.xs x2 = RowGeometry.withMedia (56), down from a
  // 72pt row built around a hand-sized 52 image with Space.smPlus padding around it.
  root: {
    flexDirection: 'row',
    gap: Space.md,
    minHeight: RowGeometry.withMedia,
    paddingVertical: Space.xs,
    paddingHorizontal: Space.md,
  },
  imageWrap: {
    borderRadius: Radius.md,
    overflow: 'hidden',
  },
  image: {
    width: ThumbSize.row,
    height: ThumbSize.row,
  },
  imageFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
    gap: Space.xs,
  },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Space.sm,
  },
  title: {
    flex: 1,
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  amount: {
    flexShrink: 1,
    textAlign: 'right',
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
  },
  sidePill: {
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xxs,
    borderRadius: Radius.full,
  },
  sideText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: Typography.family.bold,
  },
  unitsText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: Space.xxs,
  },
  statusPill: {
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xxs,
    borderRadius: Radius.full,
  },
  statusText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: Typography.family.semibold,
  },
  timestamp: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  // Phase 6: filled + ref
  filledText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  refText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  // Doc 10 §3.3: settlement pill
  settlementPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xxs,
    borderRadius: Radius.full,
  },
  settlementText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: Typography.family.semibold,
  },
  // WS3: failure/recovery disclosure
  failureRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.xs,
    marginTop: Space.xs,
    paddingVertical: Space.xs,
    paddingHorizontal: Space.sm,
    borderRadius: Radius.sm,
  },
  failureText: {
    flex: 1,
    // A settlement failure reason is multi-line explanation copy on a row that is otherwise
    // meta-sized, so it belongs to the copy role rather than a multiplier invented here.
    fontSize: TypographyV2.metaCopy.size,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    lineHeight: TypographyV2.metaCopy.lineHeight,
  },
});
