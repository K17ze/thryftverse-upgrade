/**
 * SessionCards — live shopping discovery surfaces.
 *
 * Flagship grammar: media is the object, text lives on the flat canvas below
 * it (no scrims, no gradients, no card chrome). Every element renders only
 * data the session contract actually carries — when the backend does not
 * provide a field (seller avatar/name on real sessions, watcher counts,
 * current bid), the element is omitted rather than fabricated.
 */
import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Control, LetterSpacing, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { LiveBadge } from './LiveBadge';
import type { LiveLotAggregate, LiveSession } from '../../services/liveShoppingApi';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export const LIVE_CARD_WIDTH = 240;
const LIVE_CARD_MEDIA_HEIGHT = 220;
export const UPCOMING_THUMB_SIZE = 72;

function formatViewerCount(count: number): string {
  return count >= 1000 ? `${(count / 1000).toFixed(1)}K` : String(count);
}

/** Small viewer-count meta shown only when the session reports viewers. */
export function ViewerMeta({ count, onMedia = false }: { count: number; onMedia?: boolean }) {
  const { colors } = useAppTheme();
  if (count <= 0) return null;
  const color = onMedia ? colors.scrimTextPrimary : colors.textMuted;
  return (
    <View
      style={[
        styles.viewerChip,
        onMedia && { backgroundColor: colors.overlay },
      ]}
      accessible={false}
    >
      <AppIcon name="eye" size={IconSize.xs} color={color} accessible={false} />
      <Text style={[styles.viewerChipText, { color }]}>{formatViewerCount(count)}</Text>
    </View>
  );
}

// ── Live session card (horizontal rail) ──────────────────────────────────────

export const LiveSessionCard = React.memo(function LiveSessionCard({
  session,
  formatBid,
  onPress,
}: {
  session: LiveSession;
  formatBid: (gbp: number) => string;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('liveShopping');
  const bidLabel = session.currentBid != null ? formatBid(session.currentBid) : null;
  const hasMedia = !!session.thumbnail;
  // Screen-reader summary mirrors what the card actually shows: the
  // viewer count is omitted at zero (the chip renders nothing then),
  // seller and bid clauses only when present.
  const a11ySummary = [
    session.title,
    session.sellerName ? t('card.a11yBy', { name: session.sellerName }) : null,
    session.viewerCount > 0 ? t('card.a11yViewers', { count: session.viewerCount }) : null,
    bidLabel ? t('card.a11yBid', { price: bidLabel }) : null,
  ].filter(Boolean).join('. ');

  return (
    <AnimatedPressable
      style={styles.liveCard}
      onPress={onPress}
      activeOpacity={0.9}
      scaleValue={0.98}
      accessibilityRole="button"
      accessibilityLabel={`${a11ySummary}. ${t('card.a11yTap')}.`}
    >
      <View style={[styles.liveMedia, { backgroundColor: colors.surfaceAlt }]}>
        {hasMedia ? (
          <CachedImage
            uri={session.thumbnail}
            style={StyleSheet.absoluteFill}
            containerStyle={StyleSheet.absoluteFill}
            contentFit="cover"
            accessible={false}
          />
        ) : (
          <View style={styles.mediaFallback} accessible={false}>
            <AppIcon name="videocam" size={IconSize.hero} color="textMuted" decorative />
          </View>
        )}
        <View style={styles.liveMediaTopRow}>
          <LiveBadge compact />
          <ViewerMeta count={session.viewerCount} onMedia />
        </View>
      </View>

      <View style={styles.cardBody}>
        {session.sellerName ? (
          <View style={styles.sellerRow}>
            {session.sellerAvatar ? (
              <CachedImage
                uri={session.sellerAvatar}
                style={styles.avatar}
                contentFit="cover"
                accessible={false}
              />
            ) : null}
            <Text style={[styles.sellerName, { color: colors.textSecondary }]} numberOfLines={1}>
              {session.sellerName}
            </Text>
            {session.sellerVerified ? (
              <AppIcon name="verified" size={IconSize.sm} color="commerceTrust" accessible={false} />
            ) : null}
          </View>
        ) : null}
        <Text style={[styles.cardTitle, { color: colors.textPrimary }]} numberOfLines={2}>
          {session.title}
        </Text>
        {bidLabel ? (
          <View style={styles.bidRow}>
            <Text style={[styles.bidLabel, { color: colors.textMuted }]}>{t('card.currentBid')}</Text>
            <Text style={[styles.bidValue, { color: colors.textPrimary }]}>{bidLabel}</Text>
          </View>
        ) : null}
      </View>
    </AnimatedPressable>
  );
});

// ── Upcoming session row (flat, hairline-separated) ──────────────────────────

export const UpcomingSessionRow = React.memo(function UpcomingSessionRow({
  session,
  formatScheduled,
  onToggleReminder,
  reminderPending = false,
  remindError = null,
}: {
  session: LiveSession;
  formatScheduled: (iso: string) => string;
  /**
   * Remind-me toggle. When undefined the affordance is hidden entirely —
   * the screen drops it when the backend does not expose the remind
   * endpoints (404) rather than faking reminder state.
   */
  onToggleReminder?: (session: LiveSession) => void;
  reminderPending?: boolean;
  remindError?: string | null;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('liveShopping');
  const scheduledLabel = session.scheduledAt ? formatScheduled(session.scheduledAt) : '';
  const reminded = session.reminderSet === true;
  const a11ySummary = [
    session.title,
    session.sellerName ? t('card.a11yBy', { name: session.sellerName }) : null,
    scheduledLabel || null,
    reminded ? t('upcoming.notified') : null,
  ].filter(Boolean).join('. ');

  return (
    <View
      style={[styles.upcomingRow, { borderBottomColor: colors.border }]}
      accessibilityRole="text"
      accessibilityLabel={`${a11ySummary}.`}
    >
      <View style={[styles.upcomingThumb, { backgroundColor: colors.surfaceAlt }]}>
        {session.thumbnail ? (
          <CachedImage
            uri={session.thumbnail}
            style={StyleSheet.absoluteFill}
            containerStyle={StyleSheet.absoluteFill}
            contentFit="cover"
            accessible={false}
          />
        ) : (
          <AppIcon name="clock" size={IconSize.md} color="textMuted" style={styles.upcomingThumbIcon} decorative />
        )}
      </View>
      <View style={styles.upcomingBody}>
        {scheduledLabel ? (
          <Text style={[styles.upcomingScheduled, { color: colors.brand }]}>{scheduledLabel}</Text>
        ) : null}
        {session.sellerName ? (
          <View style={styles.sellerRow}>
            <Text style={[styles.upcomingSeller, { color: colors.textSecondary }]} numberOfLines={1}>
              {session.sellerName}
            </Text>
            {session.sellerVerified ? (
              <AppIcon name="verified" size={IconSize.sm} color="commerceTrust" accessible={false} />
            ) : null}
          </View>
        ) : null}
        <Text style={[styles.upcomingTitle, { color: colors.textPrimary }]} numberOfLines={2}>
          {session.title}
        </Text>
        {session.watchers > 0 ? (
          <View style={styles.upcomingMetaRow}>
            <AppIcon name="people" size={IconSize.xs} color="textMuted" accessible={false} />
            <Text style={[styles.upcomingMeta, { color: colors.textMuted }]}>
              {session.watchers} {t('upcoming.waiting')}
            </Text>
          </View>
        ) : null}
        {remindError ? (
          <Text style={[styles.upcomingMeta, { color: colors.dangerText }]}>{remindError}</Text>
        ) : null}
      </View>
      {onToggleReminder ? (
        <AnimatedPressable
          style={styles.remindHit}
          onPress={() => onToggleReminder(session)}
          disabled={reminderPending}
          hapticFeedback="selection"
          scaleValue={0.97}
          accessibilityRole="button"
          accessibilityLabel={reminded ? t('upcoming.notified') : t('upcoming.notifyMe')}
          accessibilityState={{ selected: reminded, busy: reminderPending }}
        >
          {reminderPending ? (
            <ActivityIndicator size="small" color={colors.brand} />
          ) : (
            <AppIcon
              name="notifications"
              variant={reminded ? 'filled' : 'outline'}
              size={IconSize.md}
              color={reminded ? 'brand' : 'textSecondary'}
              accessible={false}
            />
          )}
        </AnimatedPressable>
      ) : null}
    </View>
  );
});

// ── Replay card (ended sessions) ─────────────────────────────────────────────

export const ReplaySessionCard = React.memo(function ReplaySessionCard({
  session,
  onPress,
}: {
  session: LiveSession;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('liveShopping');

  const durationLabel = (() => {
    if (!session.startedAt || !session.endedAt) return '';
    const diffMin = Math.round(
      (new Date(session.endedAt).getTime() - new Date(session.startedAt).getTime()) / 60_000,
    );
    if (diffMin < 60) return `${diffMin}m`;
    return `${Math.floor(diffMin / 60)}h ${diffMin % 60}m`;
  })();

  const endedLabel = (() => {
    if (!session.endedAt) return '';
    const diffHr = Math.round((Date.now() - new Date(session.endedAt).getTime()) / 3_600_000);
    if (diffHr < 1) return t('replay.justEnded');
    if (diffHr < 24) return t('replay.hoursAgo', { count: diffHr });
    return t('replay.daysAgo', { count: Math.floor(diffHr / 24) });
  })();

  // Recording truth (R101): the play affordance only renders when the
  // backend reports a real recordingUrl. A session whose recording is
  // still processing says so on the meta line instead of implying a
  // playable replay.
  const hasRecording = !!session.recordingUrl;
  const processingLabel =
    !hasRecording && session.recordingEnabled ? t('replay.processing') : null;

  return (
    <AnimatedPressable
      style={styles.liveCard}
      onPress={onPress}
      activeOpacity={0.9}
      scaleValue={0.98}
      accessibilityRole="button"
      accessibilityLabel={t('card.a11yReplay', {
        summary: [
          session.title,
          session.sellerName ? t('card.a11yBy', { name: session.sellerName }) : null,
          endedLabel || null,
          durationLabel || null,
        ].filter(Boolean).join('. '),
      })}
    >
      <View style={[styles.replayMedia, { backgroundColor: colors.surfaceAlt }]}>
        {session.thumbnail ? (
          <CachedImage
            uri={session.thumbnail}
            style={StyleSheet.absoluteFill}
            containerStyle={StyleSheet.absoluteFill}
            contentFit="cover"
            accessible={false}
          />
        ) : (
          <View style={styles.mediaFallback} accessible={false}>
            <AppIcon
              decorative
              name={hasRecording ? 'play' : 'videocam'}
              size={IconSize.xl}
              color="textMuted"
            />
          </View>
        )}
        {session.thumbnail && hasRecording ? (
          <View style={styles.replayPlayIcon} accessible={false}>
            <AppIcon name="play" size={IconSize.md} color="scrimTextPrimary" decorative />
          </View>
        ) : null}
        {durationLabel ? (
          <View style={[styles.replayDuration, { backgroundColor: colors.overlay }]}>
            <Text style={[styles.replayDurationText, { color: colors.scrimTextPrimary }]}>
              {durationLabel}
            </Text>
          </View>
        ) : null}
      </View>
      <View style={styles.cardBody}>
        {session.sellerName ? (
          <View style={styles.sellerRow}>
            <Text style={[styles.sellerName, { color: colors.textSecondary }]} numberOfLines={1}>
              {session.sellerName}
            </Text>
            {session.sellerVerified ? (
              <AppIcon name="verified" size={IconSize.sm} color="commerceTrust" accessible={false} />
            ) : null}
          </View>
        ) : null}
        <Text style={[styles.cardTitle, { color: colors.textPrimary }]} numberOfLines={2}>
          {session.title}
        </Text>
        {endedLabel ? (
          <Text style={[styles.replayEnded, { color: colors.textMuted }]}>{endedLabel}</Text>
        ) : null}
        {processingLabel ? (
          <Text style={[styles.replayEnded, { color: colors.textMuted }]}>{processingLabel}</Text>
        ) : null}
      </View>
    </AnimatedPressable>
  );
});

// ── Replay lot card (lots from a replayed stream) ────────────────────────────

/**
 * One lot of a replayed session, with its clip egress state (migration 353).
 * The card is pressable ONLY when the lot's egress confirmed a playable clip
 * — 'recording' states the honest pending, 'failed' states the terminal
 * failure, and an inert card never implies a player that does not exist.
 * Same card grammar as ReplaySessionCard: media is the object, text lives on
 * the flat canvas below it.
 */
export const ReplayLotCard = React.memo(function ReplayLotCard({
  lot,
  playing,
  onPress,
  formatPrice,
}: {
  lot: LiveLotAggregate;
  /** This lot's clip is the one on the stage. */
  playing: boolean;
  /** Present only when the lot carries a confirmed playable clip. */
  onPress?: () => void;
  /** The screen owns the currency formatter (same rule as LiveSessionCard). */
  formatPrice: (gbp: number) => string;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('liveReplay');

  const title = lot.snapshot?.title || t('lots.lotNumber', { number: lot.lotNumber });
  const statusLabel =
    lot.status === 'sold'
      ? t('lots.soldFor', { price: formatPrice(lot.highBidMinor / 100) })
      : lot.status === 'passed'
        ? t('lots.passed')
        : lot.status === 'cancelled'
          ? t('lots.cancelled')
          : null;
  // Clip grammar: only a webhook-confirmed URL is playable. The terminal
  // 'ended'/'failed' states are written only by the verified egress_ended
  // webhook — this card never infers one from the lot's status.
  const playable = lot.clipEgressStatus === 'ended' && !!lot.clipUrl;
  const clipLabel = playable
    ? playing
      ? t('lots.playing')
      : t('lots.playClip')
    : lot.clipEgressStatus === 'recording'
      ? t('lots.clipProcessing')
      : lot.clipEgressStatus === 'failed'
        ? t('lots.clipFailed')
        : null;

  const a11ySummary = [title, statusLabel, clipLabel].filter(Boolean).join('. ');

  const content = (
    <>
      <View style={[styles.replayMedia, { backgroundColor: colors.surfaceAlt }]}>
        {lot.snapshot?.imageUrl ? (
          <CachedImage
            uri={lot.snapshot.imageUrl}
            style={StyleSheet.absoluteFill}
            containerStyle={StyleSheet.absoluteFill}
            contentFit="cover"
            accessible={false}
          />
        ) : (
          <View style={styles.mediaFallback} accessible={false}>
            <AppIcon decorative name="videocam" size={IconSize.xl} color="textMuted" />
          </View>
        )}
        {playable ? (
          <View style={styles.replayPlayIcon} accessible={false}>
            <AppIcon name="play" size={IconSize.md} color="scrimTextPrimary" decorative />
          </View>
        ) : null}
      </View>
      <View style={styles.cardBody}>
        <Text style={[styles.cardTitle, { color: colors.textPrimary }]} numberOfLines={2}>
          {title}
        </Text>
        {statusLabel ? (
          <Text style={[styles.replayEnded, { color: colors.textMuted }]}>{statusLabel}</Text>
        ) : null}
        {clipLabel ? (
          <Text
            style={[
              styles.replayEnded,
              // The playing state is the one brand rung on the card — the
              // stage above already switched to this lot's clip.
              { color: playing ? colors.brand : colors.textMuted },
            ]}
          >
            {clipLabel}
          </Text>
        ) : null}
      </View>
    </>
  );

  if (!onPress) {
    return (
      <View style={styles.liveCard} accessibilityRole="text" accessibilityLabel={`${a11ySummary}.`}>
        {content}
      </View>
    );
  }

  return (
    <AnimatedPressable
      style={styles.liveCard}
      onPress={onPress}
      activeOpacity={0.9}
      scaleValue={0.98}
      accessibilityRole="button"
      accessibilityLabel={`${a11ySummary}. ${t('lots.a11yPlayClip')}`}
      accessibilityState={{ selected: playing }}
    >
      {content}
    </AnimatedPressable>
  );
});

const styles = StyleSheet.create({
  liveCard: {
    width: LIVE_CARD_WIDTH,
  },
  liveMedia: {
    width: '100%',
    height: LIVE_CARD_MEDIA_HEIGHT,
    borderRadius: Radius.lg,
    overflow: 'hidden',
  },
  liveMediaTopRow: {
    position: 'absolute',
    top: Space.sm,
    left: Space.sm,
    right: Space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  mediaFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxsXs,
    paddingHorizontal: Space.xsSm,
    paddingVertical: Space.xxsXs,
    borderRadius: Radius.sm,
  },
  viewerChipText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  cardBody: {
    paddingTop: Space.sm,
    gap: Space.xxs,
  },
  sellerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  avatar: {
    width: Space.lg,
    height: Space.lg,
    borderRadius: Radius.full,
  },
  sellerName: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    flexShrink: 1,
  },
  cardTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
  },
  bidRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginTop: Space.xxs,
  },
  bidLabel: {
    fontSize: TypographyV2.label.size,
    fontFamily: TypographyV2.label.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing,
  },
  bidValue: {
    fontSize: TypographyV2.priceList.size,
    fontFamily: TypographyV2.priceList.fontFamily,
    letterSpacing: TypographyV2.priceList.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  // ── Upcoming row ──
  upcomingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  upcomingThumb: {
    width: UPCOMING_THUMB_SIZE,
    height: UPCOMING_THUMB_SIZE,
    borderRadius: Radius.md,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  upcomingThumbIcon: {
    position: 'absolute',
  },
  upcomingBody: {
    flex: 1,
    gap: Space.xxs,
  },
  upcomingScheduled: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  upcomingSeller: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  upcomingTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
  },
  upcomingMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginTop: Space.xxs,
  },
  upcomingMeta: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  remindHit: {
    minWidth: 44,
    minHeight: Control.hit,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // ── Replay card ──
  replayMedia: {
    width: '100%',
    height: 160,
    borderRadius: Radius.lg,
    overflow: 'hidden',
  },
  replayPlayIcon: {
    position: 'absolute',
    bottom: Space.sm,
    left: Space.sm,
  },
  replayDuration: {
    position: 'absolute',
    bottom: Space.sm,
    right: Space.sm,
    paddingHorizontal: Space.xsSm,
    paddingVertical: Space.xxsXs,
    borderRadius: Radius.sm,
  },
  replayDurationText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  replayEnded: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
});
