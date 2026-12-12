/**
 * ORDER STATUS LADDER — deliberately retained, currently orphaned.
 *
 * The in-chat commerce card was re-authored to stop rendering this stepper
 * (a point-in-time chat announcement has no observed progress to ladder),
 * which left this component with zero production consumers. It is kept, not
 * deleted: it is the full five-stage ladder the ORDER surfaces own — the
 * order-detail receipt is the legitimate future home for a progress ladder,
 * and commerceChatCardStateTruth.test.tsx imports `OrderStepperStage` as the
 * reference type for its zero-ladders regression guard. If no order surface
 * adopts it, delete this file and that import together.
 */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { LetterSpacing, Radius, Space, Stroke, Typography } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { formatShortDateTime } from '../../utils/dateFormat';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// ── Types ────────────────────────────────────────────────────────────────────

export type OrderStepperStage =
  | 'placed'
  | 'paid'
  | 'shipped'
  | 'in_transit'
  | 'delivered';

export interface OrderStatusStepperProps {
  /** Current stage of the order */
  currentStage: OrderStepperStage;
  /** Whether the order has been cancelled/refunded/returned */
  isFailure?: boolean;
  /** Failure label when isFailure is true */
  failureLabel?: string;
  /** Optional timestamps for completed stages (ISO strings) */
  stageTimestamps?: Partial<Record<OrderStepperStage, string>>;
}

// ── Stage config ─────────────────────────────────────────────────────────────

interface StageConfig {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  labelKey:
    | 'stepper.placed'
    | 'status.paid.label'
    | 'status.shipped.label'
    | 'status.in transit.label'
    | 'status.delivered.label';
}

const STAGE_CONFIG: Record<OrderStepperStage, StageConfig> = {
  placed: { icon: 'receipt-outline', labelKey: 'stepper.placed' },
  paid: { icon: 'checkmark-circle-outline', labelKey: 'status.paid.label' },
  shipped: { icon: 'car-outline', labelKey: 'status.shipped.label' },
  in_transit: { icon: 'car-outline', labelKey: 'status.in transit.label' },
  delivered: { icon: 'checkmark-done-circle-outline', labelKey: 'status.delivered.label' } };

const STAGE_ORDER: OrderStepperStage[] = ['placed', 'paid', 'shipped', 'in_transit', 'delivered'];

// ── Component ────────────────────────────────────────────────────────────────

export function OrderStatusStepper({
  currentStage,
  isFailure = false,
  failureLabel,
  stageTimestamps }: OrderStatusStepperProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('orders');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const currentIndex = STAGE_ORDER.indexOf(currentStage);
  const resolvedFailureLabel = failureLabel ?? t('status.cancelled.label');

  function formatStageDate(value?: string): string | undefined {
    if (!value) return undefined;
    const formatted = formatShortDateTime(value);
    return formatted || undefined;
  }

  if (isFailure) {
    return (
      <View style={[styles.container, styles.failureContainer]}>
        <View style={[styles.stageIconWrap, styles.failureIconWrap]}>
          <AppIcon name="closeCircle" variant="filled" size="md" color="dangerText" decorative />
        </View>
        <Text style={[styles.failureLabel, { color: colors.dangerText }]}>{resolvedFailureLabel}</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {STAGE_ORDER.map((stage, index) => {
        const config = STAGE_CONFIG[stage];
        const isCompleted = index < currentIndex;
        const isCurrent = index === currentIndex;
        const isPending = index > currentIndex;
        const isLast = index === STAGE_ORDER.length - 1;

        const iconColor = isCompleted || isCurrent ? colors.brand : colors.textMuted;
        const labelColor = isCompleted || isCurrent ? colors.textPrimary : colors.textMuted;
        const lineColor = isCompleted ? colors.brand : colors.border;

        return (
          <React.Fragment key={stage}>
            <View style={styles.stageColumn}>
              <View
                style={[
                  styles.stageIconWrap,
                  { backgroundColor: isCompleted || isCurrent ? colors.brandSubtle : colors.surfaceAlt },
                  isCurrent && styles.stageIconWrapActive,
                ]}
              >
                <AppIcon name={config.icon} size="sm" color={iconColor} decorative />
              </View>
              <Text
                style={[
                  styles.stageLabel,
                  { color: labelColor },
                  isCurrent && styles.stageLabelActive,
                ]}
                numberOfLines={1}
              >
                {t(config.labelKey)}
              </Text>
              {isCompleted && stageTimestamps?.[stage] ? (
                <Text style={styles.stageTimestamp} numberOfLines={1}>
                  {formatStageDate(stageTimestamps[stage])}
                </Text>
              ) : null}
            </View>
            {!isLast && (
              <View style={styles.connectorWrap}>
                <View style={[styles.connectorLine, { backgroundColor: lineColor }]} />
              </View>
            )}
          </React.Fragment>
        );
      })}
    </View>
  );
}

// ── Styles ───────────────────────────────────────────────────────────────────

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: Space.smPlus },
  stageColumn: {
    alignItems: 'center',
    gap: Space.xs,
    width: Space.xxl + Space.xl },
  stageIconWrap: {
    width: Space.xlXxl,
    height: Space.xlXxl,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center' },
  stageIconWrapActive: {
    borderWidth: Stroke.emphasis,
    borderColor: colors.brand },
  stageLabel: {
    fontSize: TypographyV2.meta.size - 2,
    fontFamily: TypographyV2.meta.fontFamily,
    textAlign: 'center' },
  stageLabelActive: {
    fontFamily: Typography.family.semibold },
  stageTimestamp: {
    fontSize: TypographyV2.meta.size - 4,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    textAlign: 'center',
    marginTop: Space.xs / 4 },
  connectorWrap: {
    flex: 1,
    height: Space.xlXxl,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.xxs },
  connectorLine: {
    width: '100%',
    height: Stroke.emphasis,
    borderRadius: Radius.sm,
    marginTop: -Space.xsSm },
  failureContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.smPlus },
  failureIconWrap: {
    backgroundColor: colors.dangerSubtle },
  failureLabel: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily } });
