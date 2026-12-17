/**
 * LiveStreamStateScreens — the three non-live states of the viewer:
 * connecting (skeleton matching the live layout), error (with offline
 * variant), and ended (with the stream-end summary from the contract).
 * Each is a full FlagshipScreen — the live stage itself never uses one.
 */
import React, { useMemo } from 'react';
import { View, Text, StyleSheet, useWindowDimensions, ActivityIndicator } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import {
  FlagshipScreen,
  FlagshipHeader,
  FlagshipState,
  FlagshipMetricLine,
  SkeletonBlock,
  SkeletonTextLine } from '../flagship';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { formatScheduledCountdown } from '../live/sessionTime';
import { useServerCountdown } from './livestreamUtils';
import type { StreamEndEventPayload } from '../../services/liveShoppingApi';

interface ConnectingProps {
  isOffline: boolean;
  onBack: () => void;
  onRetry: () => void;
}

export function LiveStreamConnectingScreen({ isOffline, onBack, onRetry }: ConnectingProps) {
  const { colors } = useAppTheme();
  const { height: screenHeight } = useWindowDimensions();
  const styles = useMemo(() => createStyles(colors, screenHeight), [colors, screenHeight]);
  const { t } = useAppTranslation('liveStreamViewer');

  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('live.label')} onBack={onBack} />}
      scrollEnabled={false}
      contentStyle={styles.stateFlush}
    >
      <FlagshipState
        variant={isOffline ? 'offline' : 'loading'}
        title={isOffline ? undefined : t('connecting.title')}
        subtitle={isOffline ? undefined : t('connecting.subtitle')}
        skeleton={isOffline ? undefined : (
          <View style={styles.connectSkeleton}>
            <SkeletonBlock width="100%" height={screenHeight * 0.42} radius={Radius.none} />
            <View style={styles.connectSkeletonChat}>
              <SkeletonTextLine width="70%" height={12} />
              <SkeletonTextLine width="52%" height={12} />
              <SkeletonTextLine width="64%" height={12} />
            </View>
            <SkeletonBlock width="100%" height={56} radius={Radius.lg} />
          </View>
        )}
        actionLabel={isOffline ? t('error.reconnect') : undefined}
        onAction={isOffline ? onRetry : undefined}
      />
    </FlagshipScreen>
  );
}

export function LiveStreamErrorScreen({ isOffline, onBack, onRetry }: ConnectingProps) {
  const { colors } = useAppTheme();
  const { height: screenHeight } = useWindowDimensions();
  const styles = useMemo(() => createStyles(colors, screenHeight), [colors, screenHeight]);
  const { t } = useAppTranslation('liveStreamViewer');

  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('live.label')} onBack={onBack} />}
      scrollEnabled={false}
      contentStyle={styles.stateFlush}
    >
      <FlagshipState
        variant={isOffline ? 'offline' : 'error'}
        title={t('error.title')}
        subtitle={t('error.subtitle')}
        actionLabel={t('error.reconnect')}
        onAction={onRetry}
        secondaryActionLabel={t('error.goBack')}
        onSecondaryAction={onBack}
      />
    </FlagshipScreen>
  );
}

/** Removed state — the host kicked this viewer (live.viewer.kicked). No
 *  reconnect affordance: the server rejects fresh viewer tokens for the
 *  kicked user, so offering retry would be a dead control. */
export function LiveStreamRemovedScreen({ onBack }: { onBack: () => void }) {
  const { colors } = useAppTheme();
  const { height: screenHeight } = useWindowDimensions();
  const styles = useMemo(() => createStyles(colors, screenHeight), [colors, screenHeight]);
  const { t } = useAppTranslation('liveStreamViewer');

  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('live.label')} onBack={onBack} />}
      scrollEnabled={false}
      contentStyle={styles.stateFlush}
    >
      <FlagshipState
        variant="error"
        title={t('removed.title')}
        subtitle={t('removed.subtitle')}
        actionLabel={t('error.goBack')}
        onAction={onBack}
      />
    </FlagshipScreen>
  );
}

interface EndedProps {
  summary: StreamEndEventPayload | null;
  onBack: () => void;
  /** Set only when the ended session carries a playable recordingUrl —
   *  renders "Watch replay" as the primary action and demotes Done. */
  onWatchReplay?: () => void;
}

export function LiveStreamEndedScreen({ summary, onBack, onWatchReplay }: EndedProps) {
  const { colors } = useAppTheme();
  const { height: screenHeight } = useWindowDimensions();
  const styles = useMemo(() => createStyles(colors, screenHeight), [colors, screenHeight]);
  const { t } = useAppTranslation('liveStreamViewer');
  const { formatFromFiat } = useFormattedPrice();

  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('ended.title')} onBack={onBack} />}
      scrollEnabled={false}
      contentStyle={styles.stateFlush}
    >
      <View style={styles.endedWrap}>
        <AppIcon name="check" variant="filled" size={IconSize.display} color="successText" accessible={false} />
        <Text style={[styles.endedTitle, { color: colors.textPrimary }]} accessibilityRole="header">
          {t('ended.title')}
        </Text>
        <Text style={[styles.endedSubtitle, { color: colors.textSecondary }]}>
          {t('ended.subtitle')}
        </Text>
        {summary ? (
          <View style={styles.endedStats}>
            {summary.totalViewers != null ? (
              <FlagshipMetricLine
                label={t('ended.viewers')}
                value={String(summary.totalViewers)}
                separated
              />
            ) : null}
            {summary.lotsSold != null ? (
              <FlagshipMetricLine
                label={t('ended.lotsSold')}
                value={String(summary.lotsSold)}
                separated
              />
            ) : null}
            {summary.totalSales != null ? (
              <FlagshipMetricLine
                label={t('ended.totalSales')}
                value={formatFromFiat(summary.totalSales, 'GBP') ?? ''}
                separated
              />
            ) : null}
          </View>
        ) : null}
        {onWatchReplay ? (
          <AnimatedPressable
            onPress={onWatchReplay}
            style={[styles.endedDoneBtn, { backgroundColor: colors.brand }]}
            hapticFeedback="light"
            accessibilityRole="button"
            accessibilityLabel={t('ended.watchReplay')}
          >
            <Text style={[styles.endedDoneText, { color: colors.textInverse }]}>
              {t('ended.watchReplay')}
            </Text>
          </AnimatedPressable>
        ) : null}
        <AnimatedPressable
          onPress={onBack}
          style={[
            styles.endedDoneBtn,
            onWatchReplay
              ? { backgroundColor: 'transparent' }
              : { backgroundColor: colors.brand },
          ]}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel={t('ended.done')}
        >
          <Text
            style={[
              styles.endedDoneText,
              { color: onWatchReplay ? colors.textSecondary : colors.textInverse },
            ]}
          >
            {t('ended.done')}
          </Text>
        </AnimatedPressable>
      </View>
    </FlagshipScreen>
  );
}

/** The notify-me toggle's state — omitted entirely when the affordance is
 *  hidden (the host's own show, a signed-out viewer, or a backend without
 *  the remind endpoints). */
export interface ScheduledReminderProps {
  reminded: boolean;
  pending: boolean;
  error: string | null;
  onToggle: () => void;
}

interface ScheduledProps {
  scheduledStartAt?: string;
  onBack: () => void;
  reminder?: ScheduledReminderProps;
}

export function LiveStreamScheduledScreen({ scheduledStartAt, onBack, reminder }: ScheduledProps) {
  const { colors } = useAppTheme();
  const { height: screenHeight } = useWindowDimensions();
  const styles = useMemo(() => createStyles(colors, screenHeight), [colors, screenHeight]);
  const { t } = useAppTranslation('liveStreamViewer');
  // The remind copy is the directory's — one vocabulary for one action
  // (liveShopping.upcoming.*), the same keys the upcoming rows ship.
  const { t: tDirectory } = useAppTranslation('liveShopping');

  // The scheduled time the server stated. An unparseable timestamp states
  // no time rather than a fabricated one — the generic subtitle carries it.
  const scheduledMs = scheduledStartAt ? Date.parse(scheduledStartAt) : NaN;
  const hasValidTime = Number.isFinite(scheduledMs);
  // Tick: one re-render per second while a valid scheduled time exists so
  // the relative label stays current — the lot dock's countdown rule
  // (server-time anchored, interval cleaned up on unmount). The label itself
  // derives from the clock synchronously; the hook only drives the refresh.
  useServerCountdown(hasValidTime ? scheduledStartAt : null, hasValidTime);
  const countdownLabel = hasValidTime
    ? formatScheduledCountdown(scheduledStartAt as string, tDirectory)
    : null;

  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('live.label')} onBack={onBack} />}
      scrollEnabled={false}
      contentStyle={styles.stateFlush}
    >
      <View style={styles.endedWrap}>
        <AppIcon name="calendar" variant="filled" size={IconSize.display} color="brand" accessible={false} />
        <Text style={[styles.endedTitle, { color: colors.textPrimary }]} accessibilityRole="header">
          {t('scheduled.title')}
        </Text>
        <Text
          style={[
            styles.endedSubtitle,
            // The countdown is the screen's key information — the directory
            // states the same fact in brand on its upcoming rows.
            { color: countdownLabel ? colors.brand : colors.textSecondary },
          ]}
        >
          {countdownLabel || t('scheduled.subtitle')}
        </Text>
        {reminder ? (
          <>
            {reminder.error ? (
              <Text style={[styles.remindError, { color: colors.dangerText }]}>
                {reminder.error}
              </Text>
            ) : null}
            <AnimatedPressable
              onPress={reminder.onToggle}
              disabled={reminder.pending}
              style={[styles.endedDoneBtn, { backgroundColor: colors.brand }]}
              hapticFeedback="selection"
              accessibilityRole="button"
              accessibilityLabel={
                reminder.reminded ? tDirectory('upcoming.notified') : tDirectory('upcoming.notifyMe')
              }
              accessibilityState={{ selected: reminder.reminded, busy: reminder.pending }}
            >
              {reminder.pending ? (
                <ActivityIndicator size="small" color={colors.textInverse} />
              ) : (
                <View style={styles.remindBtnRow}>
                  <AppIcon
                    name="notifications"
                    variant={reminder.reminded ? 'filled' : 'outline'}
                    size={IconSize.sm}
                    color={colors.textInverse}
                    accessible={false}
                  />
                  <Text style={[styles.endedDoneText, { color: colors.textInverse }]}>
                    {reminder.reminded ? tDirectory('upcoming.notified') : tDirectory('upcoming.notifyMe')}
                  </Text>
                </View>
              )}
            </AnimatedPressable>
            <AnimatedPressable
              onPress={onBack}
              style={[styles.endedDoneBtn, { backgroundColor: 'transparent' }]}
              hapticFeedback="light"
              accessibilityRole="button"
              accessibilityLabel={t('ended.done')}
            >
              <Text style={[styles.endedDoneText, { color: colors.textSecondary }]}>
                {t('ended.done')}
              </Text>
            </AnimatedPressable>
          </>
        ) : (
          <AnimatedPressable
            onPress={onBack}
            style={[styles.endedDoneBtn, { backgroundColor: colors.brand }]}
            hapticFeedback="light"
            accessibilityRole="button"
            accessibilityLabel={t('ended.done')}
          >
            <Text style={[styles.endedDoneText, { color: colors.textInverse }]}>{t('ended.done')}</Text>
          </AnimatedPressable>
        )}
      </View>
    </FlagshipScreen>
  );
}

const createStyles = (colors: ThemeColors, screenHeight: number) => StyleSheet.create({
  stateFlush: {
    paddingHorizontal: 0,
    paddingTop: 0,
    justifyContent: 'center' },
  connectSkeleton: {
    flex: 1,
    gap: Space.md },
  connectSkeletonChat: {
    paddingHorizontal: Space.md,
    gap: Space.sm },
  endedWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.xl,
    gap: Space.md },
  endedTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing },
  endedSubtitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  endedStats: {
    width: '100%',
    marginTop: Space.sm },
  endedDoneBtn: {
    width: '100%',
    minHeight: Control.row,
    borderRadius: Radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Space.sm },
  endedDoneText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  remindBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs },
  remindError: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    marginTop: Space.xs } });
