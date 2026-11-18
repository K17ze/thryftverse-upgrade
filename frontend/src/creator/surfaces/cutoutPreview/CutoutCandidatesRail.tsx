/**
 * CutoutCandidatesRail — the automatic-cutout candidate row.
 *
 * Benchmark (`snap_editor_scissor_tool`, research doc 121 §A.7): Snap's
 * `cutoutsProvider` presents N candidate cutouts with per-candidate
 * `cutoutLoadStates` and "Finding Stickers…" copy. Our provider (the
 * server `/media-enhancement` job pipeline — see
 * `core/cutout/cutoutCandidates.ts`) yields ONE subject candidate per
 * job, so the rail renders exactly one honest candidate. When the
 * provider probe reports unavailable the sheet renders no rail at all —
 * an absent capability is not a UI element (AGENTS.md §11).
 *
 * Selecting the candidate seeds the brush mask from the result's alpha
 * channel, so refinement/feather/export run through one pipeline.
 */
import React from 'react';
import { View, Text, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { AppIcon } from '../../../components/common/AppIcon';
import { IconSize } from '../../../theme/iconTokens';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import type { CutoutErrorCode } from '../../core/cutout/cutoutCandidates';
import { styles } from './cutoutPreviewStyles';

/** UI lifecycle of the single subject candidate. */
export type CandidateUiState = 'idle' | 'loading' | 'ready' | 'error';

interface CutoutCandidatesRailProps {
  state: CandidateUiState;
  /** Source image — the tile thumbnails what will be cut out. */
  imageUri: string;
  errorCode?: CutoutErrorCode | null;
  /** Provider attribution (e.g. 'photoroom') shown once ready. */
  providerLabel?: string | null;
  onRequest: () => void;
}

export function CutoutCandidatesRail({
  state,
  imageUri,
  errorCode,
  providerLabel,
  onRequest }: CutoutCandidatesRailProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('cutout');

  const busy = state === 'loading';
  const failed = state === 'error';
  const ready = state === 'ready';

  const statusText = failed
    ? errorCode === 'unavailable'
      ? t('candidates.unavailable')
      : t('candidates.failed')
    : busy
      ? t('candidates.finding')
      : ready
        ? t('candidates.ready')
        : t('candidates.autoHint');

  return (
    <View style={styles.candidateRail}>
      <AnimatedPressable
        onPress={onRequest}
        disabled={busy || ready}
        style={[
          styles.candidateTile,
          {
            borderColor: ready ? colors.brand : failed ? colors.dangerText : colors.border,
            opacity: ready ? 1 : busy ? 0.9 : 1 },
        ]}
        accessibilityLabel={t('candidates.auto')}
        accessibilityHint={
          failed ? t('candidates.retryHint') : t('candidates.autoHint')
        }
        accessibilityRole="button"
        accessibilityState={{ busy, selected: ready, disabled: busy || ready }}
      >
        <Image
          source={{ uri: imageUri }}
          style={styles.candidateThumb}
          contentFit="cover"
        />
        <View
          style={[
            styles.candidateBadge,
            { backgroundColor: ready ? colors.brand : colors.surfaceAlt },
          ]}
        >
          {busy ? (
            <ActivityIndicator size="small" color={colors.textSecondary} />
          ) : (
            <AppIcon
              name={failed ? 'refresh' : ready ? 'checkmark' : 'scan-outline'}
              size={IconSize.xs}
              color={ready ? 'textInverse' : 'textSecondary'}
              opticalCenter={false}
              accessible={false}
            />
          )}
        </View>
      </AnimatedPressable>
      <View style={styles.candidateTextCol}>
        <Text style={[styles.candidateLabel, { color: colors.textPrimary }]}>
          {t('candidates.auto')}
          {ready && providerLabel ? ` · ${providerLabel}` : ''}
        </Text>
        <Text
          style={[
            styles.candidateStatus,
            { color: failed ? colors.dangerText : colors.textMuted },
          ]}
          accessibilityLiveRegion="polite"
        >
          {statusText}
        </Text>
      </View>
    </View>
  );
}
