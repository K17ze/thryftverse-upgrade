import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AnimatedPressable } from '../AnimatedPressable';
import { FlagshipFormSection } from '../flagship';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { Radius, Space, Stroke } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../theme/typography.v2';
import type { PayoutRequestPayload } from '../../services/walletApi';
import { formatFullDate, formatShortDateTime } from '../../utils/dateFormat';
import { t } from '../../i18n';
import {
  buildPayoutTimeline,
  resolvePayoutStatusConfig,
  type PayoutTimelineStep,
  type WithdrawalsLoadState,
} from './withdrawViewModels';

interface Props {
  withdrawals: PayoutRequestPayload[];
  loadState: WithdrawalsLoadState;
  onRetry: () => void;
  /** More history exists beyond the loaded page — shows the load-more row. */
  hasMore?: boolean;
  isLoadingMore?: boolean;
  onLoadMore?: () => void;
  /** The last attempt to read older history failed. The row stays, because
   *  the cursor is unchanged and pressing it again re-reads that same page. */
  pageError?: boolean;
}

// Recent withdrawals — honest payout status.
// Flat list, hairline separators, colored dot + text.
// No card-on-card, no decorative pills.
export function WithdrawHistorySection({ withdrawals, loadState, onRetry, hasMore, isLoadingMore, onLoadMore, pageError }: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { formatFromFiat } = useFormattedPrice();
  const [expandedId, setExpandedId] = React.useState<string | null>(null);

  return (
    <View>
      <FlagshipFormSection variant="flat" title="Recent withdrawals">
        {loadState === 'loading' && (
          <Text
            style={[styles.withdrawalsStatusText, { color: colors.textMuted }]}
            accessibilityLabel="Loading recent withdrawals"
          >
            Loading…
          </Text>
        )}

        {loadState === 'error' && (
          <AnimatedPressable
            onPress={onRetry}
            accessibilityRole="button"
            accessibilityLabel="Retry loading recent withdrawals"
          >
            <Text style={[styles.withdrawalsStatusText, { color: colors.textSecondary }]}>
              Could not load withdrawals — tap to retry
            </Text>
          </AnimatedPressable>
        )}

        {loadState === 'loaded' && withdrawals.length === 0 && (
          <Text style={[styles.withdrawalsStatusText, { color: colors.textMuted }]}>
            No withdrawals yet
          </Text>
        )}

        {loadState === 'loaded' && withdrawals.length > 0 && (
          <View>
            {withdrawals.map((item, index) => {
              const statusConfig = resolvePayoutStatusConfig(item.status);
              const statusColor = colors[statusConfig.colorKey];
              const isLast = index === withdrawals.length - 1;
              // A withdrawal row is a money record the reader may have to quote back to support
              // weeks later, so it carries the year — and it is written in the language the reader
              // chose, not in one country's convention.
              const formattedDate = formatFullDate(item.createdAt);
              const expanded = expandedId === item.id;
              return (
                <View
                  key={item.id}
                  style={!isLast && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }}
                >
                <AnimatedPressable
                  onPress={() => setExpandedId(expanded ? null : item.id)}
                  style={styles.withdrawalRow}
                  accessibilityRole="button"
                  accessibilityState={{ expanded }}
                  accessibilityHint={expanded ? t('withdraw.timeline.hideSteps') : t('withdraw.timeline.showSteps')}
                  accessibilityLabel={`Withdrawal of ${formatFromFiat(item.amountGbp, 'GBP', { displayMode: 'fiat' })}, ${statusConfig.label}, ${formattedDate}`}
                >
                  <View style={styles.withdrawalLeft}>
                    <Text
                      style={[styles.withdrawalAmount, { color: colors.textPrimary }]}
                      numberOfLines={1}
                    >
                      {formatFromFiat(item.amountGbp, 'GBP', { displayMode: 'fiat' })}
                    </Text>
                    <Text style={[styles.withdrawalDate, { color: colors.textMuted }]}>
                      {formattedDate}
                    </Text>
                  </View>
                  <View style={styles.withdrawalRight}>
                    <View style={styles.withdrawalStatusLine}>
                      <View style={[styles.withdrawalDot, { backgroundColor: statusColor }]} />
                      <Text
                        style={[styles.withdrawalStatusLabel, { color: colors.textPrimary }]}
                        numberOfLines={1}
                      >
                        {statusConfig.label}
                      </Text>
                    </View>
                    {statusConfig.subtitle ? (
                      <Text
                        style={[styles.withdrawalStatusSubtitle, { color: colors.textMuted }]}
                        numberOfLines={2}
                      >
                        {statusConfig.subtitle}
                      </Text>
                    ) : null}
                  </View>
                </AnimatedPressable>
                {expanded && <PayoutTimeline steps={buildPayoutTimeline(item)} colors={colors} styles={styles} />}
                </View>
              );
            })}
            {/* Bounded continuation — the first page is "recent"; older
                withdrawals load on explicit request, never silently capped.
                A failed page keeps the row, because the cursor never moved:
                pressing it again re-reads the same page. What must not be
                invisible is that the last attempt failed. */}
            {hasMore && onLoadMore ? (
              <>
                {pageError ? (
                  <Text
                    style={[styles.historyErrorText, { color: colors.textMuted }]}
                    accessibilityLiveRegion="polite"
                    maxFontSizeMultiplier={MAX_FONT_SCALE.content}
                  >
                    {t('withdraw.history.loadMoreFailed')}
                  </Text>
                ) : null}
                <AnimatedPressable
                  onPress={onLoadMore}
                  disabled={isLoadingMore}
                  style={styles.loadMoreRow}
                  accessibilityRole="button"
                  accessibilityLabel={t('withdraw.history.loadMoreA11y')}
                >
                  <Text
                    style={[styles.loadMoreText, { color: colors.brand }]}
                    maxFontSizeMultiplier={MAX_FONT_SCALE.content}
                  >
                    {isLoadingMore ? t('withdraw.history.loading') : t('withdraw.history.loadMore')}
                  </Text>
                </AnimatedPressable>
              </>
            ) : null}
          </View>
        )}
      </FlagshipFormSection>
    </View>
  );
}

/**
 * Vertical step rail for one withdrawal. Completed steps show the server
 * time that evidences them; the open step says what it is waiting on
 * rather than guessing an arrival date.
 */
function PayoutTimeline({
  steps,
  colors,
  styles,
}: {
  steps: PayoutTimelineStep[];
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <View style={styles.timeline} accessibilityRole="list">
      {steps.map((step, index) => {
        const isLast = index === steps.length - 1;
        const dotColor =
          step.state === 'complete'
            ? colors.successText
            : step.state === 'terminal_failure'
              ? colors.dangerText
              : step.state === 'current'
                ? colors.warningText
                : colors.border;
        const meta = step.at
          ? formatShortDateTime(step.at)
          : step.state === 'current' && step.key === 'arrived'
            ? t('withdraw.timeline.awaitingBank')
            : null;
        return (
          <View
            key={step.key}
            style={styles.timelineStep}
            accessibilityLabel={[step.label, meta, step.detail].filter(Boolean).join(', ')}
          >
            <View style={styles.timelineRail}>
              <View
                style={[
                  styles.timelineDot,
                  step.state === 'upcoming'
                    ? { borderWidth: Stroke.standard, borderColor: dotColor }
                    : { backgroundColor: dotColor },
                ]}
              />
              {!isLast && <View style={[styles.timelineConnector, { backgroundColor: colors.border }]} />}
            </View>
            <View style={styles.timelineBody}>
              <Text
                style={[
                  styles.timelineLabel,
                  { color: step.state === 'upcoming' ? colors.textMuted : colors.textPrimary },
                ]}
              >
                {step.label}
              </Text>
              {meta ? <Text style={[styles.timelineMeta, { color: colors.textMuted }]}>{meta}</Text> : null}
              {step.detail ? <Text style={[styles.timelineMeta, { color: colors.textSecondary }]}>{step.detail}</Text> : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  timeline: {
    paddingBottom: Space.sm,
    paddingLeft: Space.xxs },
  timelineStep: {
    flexDirection: 'row',
    minHeight: 40 },
  timelineRail: {
    width: 16,
    alignItems: 'center' },
  timelineDot: {
    width: 7,
    height: 7,
    borderRadius: Radius.full,
    marginTop: 5 },
  timelineConnector: {
    width: StyleSheet.hairlineWidth,
    flex: 1,
    marginVertical: Space.xxs },
  timelineBody: {
    flex: 1,
    paddingLeft: Space.xs,
    paddingBottom: Space.xs },
  timelineLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  timelineMeta: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginTop: Space.xxs },
  withdrawalsStatusText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    paddingVertical: Space.sm },
  withdrawalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Space.smPlus },
  loadMoreRow: {
    alignItems: 'center',
    paddingVertical: Space.smPlus,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    marginTop: Space.xs },
  historyErrorText: {
    paddingHorizontal: Space.xs,
    paddingTop: Space.smPlus,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  loadMoreText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  withdrawalLeft: {
    flex: 1,
    marginRight: Space.sm },
  withdrawalAmount: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    fontVariant: ['tabular-nums'],
    marginBottom: Space.xxs },
  withdrawalDate: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  withdrawalRight: {
    alignItems: 'flex-end',
    maxWidth: '45%' },
  withdrawalStatusLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginBottom: Space.xxs },
  withdrawalDot: {
    width: 7,
    height: 7,
    borderRadius: Radius.full },
  withdrawalStatusLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  withdrawalStatusSubtitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    textAlign: 'right' },
});
