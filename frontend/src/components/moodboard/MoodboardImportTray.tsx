/**
 * MoodboardImportTray — slim strip of in-flight photo/video imports.
 *
 * One square thumbnail per job (the local asset URI — the upload's true
 * subject), the real pipeline stage underneath, tap-to-retry on failure.
 * Renders nothing while no jobs exist. This is the honesty surface:
 * stages are reported verbatim from the upload pipeline — no spinners
 * without real work behind them.
 */
import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator } from 'react-native';
import { CachedImage } from '../CachedImage';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius, Control, Stroke, Elevation, GlyphShadow, HitSlop } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { HorizontalRail } from '../HorizontalRail';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type {
  MoodboardImportJob,
  MoodboardImportJobStage } from './useMoodboardImport';

export const IMPORT_TRAY_TILE = 56;

const COVER_FIT = 'cover' as const;
const SPINNER_SIZE = 'small' as const;
const POINTER_NONE = 'none' as const;

export interface MoodboardImportTrayProps {
  jobs: MoodboardImportJob[];
  isOffline: boolean;
  onRetry: (jobId: string) => void;
  onDismiss: (jobId: string) => void;
}

const STAGE_KEY: Record<MoodboardImportJobStage, string> = {
  queued: 'import.stageQueued',
  preparing: 'import.stagePreparing',
  uploading: 'import.stageUploading',
  finalizing: 'import.stageFinalizing',
  added: 'import.stageAdded',
  // The add op is durably queued in the offline outbox — NOT applied. The
  // caption states the pending sync; presenting this as 'Added' would be a
  // fabricated success (AGENTS.md §11).
  pendingSync: 'import.stagePendingSync',
  failed: 'import.stageFailed',
};

const ACTIVE_STAGES: ReadonlySet<MoodboardImportJobStage> = new Set([
  'preparing',
  'uploading',
  'finalizing',
]);

function JobTile({
  job,
  onRetry,
  onDismiss,
}: {
  job: MoodboardImportJob;
  onRetry: (jobId: string) => void;
  onDismiss: (jobId: string) => void;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('moodboard');
  const failed = job.stage === 'failed';
  const active = ACTIVE_STAGES.has(job.stage);
  // "Busy" is stated only while real work is in flight or a job still waits
  // to start — an applied job or an op queued in the outbox has no work for
  // this client to do, and announcing busy there would be untruthful.
  const inFlight = active || job.stage === 'queued';
  const fileLabel = job.asset.filename ?? t('import.media');

  return (
    <View style={styles.jobTile}>
      <AnimatedPressable
        style={[
          styles.jobThumbWrap,
          {
            backgroundColor: colors.surfaceAlt,
            // A failed job rings itself in danger — the retry affordance reads
            // before the stage caption does.
            borderColor: failed ? colors.dangerBorder : colors.borderSubtle },
        ]}
        onPress={failed ? () => onRetry(job.id) : undefined}
        disabled={!failed}
        activeOpacity={0.85}
        scaleValue={0.97}
        accessibilityRole="button"
        accessibilityLabel={
          failed
            ? t('import.retryJob', { name: fileLabel })
            : t('import.importingJob', { name: fileLabel, stage: t(STAGE_KEY[job.stage]) })
        }
        accessibilityHint={failed ? t('import.retryHint') : inFlight ? t('import.busyHint') : undefined}
        accessibilityState={failed ? { disabled: false } : { busy: inFlight }}
      >
        <CachedImage
          uri={job.asset.uri}
          style={styles.jobThumb}
          contentFit={COVER_FIT}
          accessible={false}
        />
        {/* Stage overlay — spinner for active work, refresh glyph for a
            failed job that can be retried by tapping the tile. */}
        {(active || failed) && (
          <View
            style={[styles.jobOverlay, { backgroundColor: colors.mediaOverlayScrim }]}
            pointerEvents={POINTER_NONE}
          >
            {active ? (
              <ActivityIndicator size={SPINNER_SIZE} color={colors.scrimTextPrimary} />
            ) : (
              <AppIcon
                name="refresh"
                size={IconSize.md}
                color={colors.scrimTextPrimary}
                glyphStyle={GlyphShadow.glyph}
                accessible={false}
              />
            )}
          </View>
        )}
        {/* Dismiss affordance — only on jobs the user can act on (failed,
            still queued, or waiting on the outbox drain); active and applied
            jobs leave on their own. Dismissing a pendingSync job only clears
            the tray row — the queued op is durable and still lands. */}
        {(failed || job.stage === 'queued' || job.stage === 'pendingSync') && (
          <AnimatedPressable
            style={[styles.jobDismiss, { backgroundColor: colors.mediaOverlayScrim }]}
            onPress={() => onDismiss(job.id)}
            activeOpacity={0.8}
            scaleValue={0.97}
            hitSlop={HitSlop.around(IconSize.micro)}
            accessibilityRole="button"
            accessibilityLabel={t('import.removeJob', { name: fileLabel })}
            accessibilityHint={t('import.removeJobHint')}
          >
            <AppIcon
              name="close"
              size={IconSize.micro}
              color={colors.scrimTextPrimary}
              accessible={false}
            />
          </AnimatedPressable>
        )}
      </AnimatedPressable>
      <Text
        style={[
          styles.jobStage,
          { color: failed ? colors.dangerText : colors.textMuted },
        ]}
        numberOfLines={1}
      >
        {t(STAGE_KEY[job.stage])}
      </Text>
    </View>
  );
}

export const MoodboardImportTray = React.memo(function MoodboardImportTray({
  jobs,
  isOffline,
  onRetry,
  onDismiss,
}: MoodboardImportTrayProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('moodboard');
  if (jobs.length === 0) return null;

  // Jobs waiting on connectivity: not yet started, or committed while the
  // connection dropped and sitting in the outbox until the next drain.
  const waiting = isOffline && jobs.some(
    (job) => job.stage === 'queued' || job.stage === 'pendingSync');

  return (
    <View style={styles.tray}>
      <HorizontalRail
        contentContainerStyle={styles.trayContent}
        showsHorizontalScrollIndicator={false}
      >
        {jobs.map((job) => (
          <JobTile key={job.id} job={job} onRetry={onRetry} onDismiss={onDismiss} />
        ))}
      </HorizontalRail>
      {waiting && (
        <Text style={[styles.waitingText, { color: colors.textMuted }]}>
          {t('import.waitingOffline')}
        </Text>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  tray: {
    paddingTop: Space.xs,
    paddingBottom: Space.sm,
    gap: Space.xs },
  trayContent: {
    paddingHorizontal: Space.md,
    gap: Space.sm },
  jobTile: {
    width: IMPORT_TRAY_TILE,
    gap: Space.xxs },
  // Shadow host — carries elevation + hairline ring; stays unclipped so the
  // iOS shadow isn't buried (the image inside clips itself at the same radius).
  jobThumbWrap: {
    width: IMPORT_TRAY_TILE,
    height: IMPORT_TRAY_TILE,
    borderRadius: Radius.lg,
    borderWidth: Stroke.hairline,
    ...Elevation.subtle },
  // Image fills the padding box so the hairline ring stays visible at the edge.
  jobThumb: {
    width: '100%',
    height: '100%',
    borderRadius: Radius.lg },
  // Scrim overlay matches the tile radius so it doesn't square off the host.
  jobOverlay: {
    ...StyleSheet.absoluteFill,
    borderRadius: Radius.lg,
    alignItems: 'center',
    justifyContent: 'center' },
  jobDismiss: {
    position: 'absolute',
    top: Space.xxs,
    right: Space.xxs,
    width: Control.iconCompact,
    height: Control.iconCompact,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center' },
  jobStage: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  waitingText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    paddingHorizontal: Space.md } });
