import React, { useCallback } from 'react';
import { View, Text, StyleSheet, LayoutChangeEvent } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { CreatorGlyph, IONICONS_MATCH_STROKE, type CreatorGlyphName } from '../../controls/CreatorGlyph';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSharedValue, runOnJS } from 'react-native-reanimated';
import { Space, FontFamily, Radius, HitSlop } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { RadiusRoleValue } from '../../../theme/surfaceRadiusRules';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useHaptic } from '../../../hooks/useHaptic';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { formatTimecode } from '../../core/playback/timecode';
import { type PosterClip } from './TimelineTypes';
import {
  beginTimelineGesture,
  endTimelineGesture,
  isTimelineGestureActive,
} from './TimelineGestureRegistry';
import { getToolLabel, getSliderLabel } from '../../core/a11y/CanvasAccessibilityLabels';
import { IconSize } from '../../../theme/iconTokens';
import { ScrimChrome } from '../../shared/scrimChrome';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { SPEED_MAX, SPEED_MIN } from '../../../../modules/thryft-media-export/src/speedCurve';

// ───────────────────────────────────────────────────────────────────────────
// TimelineToolbar — context-sensitive toolbar for the selected clip.
//
// Only rendered when a clip is selected. A horizontal row of 44pt-touch tool
// buttons: Split, Speed, Volume, Replace, Duplicate, Delete. Speed and
// Volume expand into inline sliders. Delete uses the danger color and is
// visually separated from the non-destructive tools. The toolbar has a
// transparent background (no card) per the surface budget.
// ───────────────────────────────────────────────────────────────────────────

const TOOL_HIT = 44;
// The speed slider offers exactly the range the document accepts: these are the
// bounds the shared speed contract declares, the schema clamps to, and the
// `speed` field validates against — imported rather than re-typed here.

export interface TimelineToolbarProps {
  selectedClip: PosterClip | null;
  // ── Playback clock integration (optional) ──────────────────────────
  // When provided, the toolbar shows a play/pause button and current
  // timecode driven by the PlaybackClock — the single authority for
  // timeline time. The play/pause button reflects the clock's isPlaying
  // state, preventing desync between UI and playback.
  isPlaying?: boolean;
  currentTimeMs?: number;
  totalDurationMs?: number;
  onPlayPause?: () => void;
  onSeek?: (ms: number) => void;
  onSplit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onReplace: () => void;
  onSpeedChange: (speed: number) => void;
  onVolumeChange: (volume: number) => void;
  // Opens the variable speed curve editor sheet for the selected clip.
  // When provided, the speed slider row shows a "Curve" button beside it.
  onOpenSpeedCurve?: () => void;
  /**
   * Clip lock (Instagram Edits parity). When `isLocked` is true the
   * toolbar renders only the Unlock action — all mutating tools and
   * sliders are disabled because the timeline op router rejects them.
   */
  isLocked?: boolean;
  onToggleLock?: () => void;
}

export const TimelineToolbar = React.memo(function TimelineToolbar({
  selectedClip,
  isPlaying,
  currentTimeMs,
  totalDurationMs,
  onPlayPause,
  onSplit,
  onDuplicate,
  onDelete,
  onReplace,
  onSpeedChange,
  onVolumeChange,
  onOpenSpeedCurve,
  isLocked,
  onToggleLock,
}: TimelineToolbarProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();

  if (!selectedClip) return null;

  // Playback row is shown when the clock integration props are provided.
  const hasPlaybackIntegration = onPlayPause !== undefined && isPlaying !== undefined;

  return (
    <View style={toolbarStyles.container}>
      {/* ── Playback row (clock-driven) ─────────────────────────────── */}
      {/* Play/pause button + current timecode from the PlaybackClock. */}
      {hasPlaybackIntegration && (
        <View style={toolbarStyles.playbackRow}>
          <AnimatedPressable
            onPress={() => {
              // Snap TimelineHeader parity: "onTapPlayButton no-op due to
              // mid-dragging" — starting playback while a trim/slip/
              // reorder/scrub is mid-flight hijacks the gesture's commit.
              // The press is fully vetoed (no haptic either — nothing
              // happened).
              if (isTimelineGestureActive()) return;
              haptic.light();
              onPlayPause!();
            }}
            style={toolbarStyles.playBtn}
            accessibilityLabel={getToolLabel(isPlaying ? 'pause' : 'play')}
            accessibilityHint={t('composer.playPauseHint')}
            accessibilityRole="button"
            accessibilityState={{ selected: isPlaying }}
            hitSlop={HitSlop.around(IconSize.sm)}
          >
            <AppIcon
              name={isPlaying ? 'pause' : 'play'}
              size={IconSize.sm}
              color="scrimTextPrimary"
              opticalCenter={true}
              accessible={false}
            />
          </AnimatedPressable>
          <Text style={[toolbarStyles.timecode, { color: colors.scrimTextSecondary }]}>
            {formatTimecode(currentTimeMs ?? 0)} / {formatTimecode(totalDurationMs ?? 0)}
          </Text>
        </View>
      )}

      <View style={toolbarStyles.metaRow}>
        <Text style={[toolbarStyles.metaText, { color: colors.scrimTextSecondary }]}>
          {formatTimecode(selectedClip.durationMs)}
        </Text>
        <Text style={[toolbarStyles.metaDivider, { color: colors.scrimTextTertiary }]}>·</Text>
        <Text style={[toolbarStyles.metaText, { color: colors.scrimTextSecondary }]}>
          {selectedClip.speed.toFixed(2)}x
        </Text>
        <Text style={[toolbarStyles.metaDivider, { color: colors.scrimTextTertiary }]}>·</Text>
        <Text style={[toolbarStyles.metaText, { color: colors.scrimTextSecondary }]}>
          {Math.round(selectedClip.volume * 100)}%
        </Text>
      </View>

      <View style={toolbarStyles.toolsRow}>
        <ToolButton glyph="split" icon="cut-outline" label={t('composer.splitClip')} a11yLabel={getToolLabel('split')} onPress={onSplit} haptic={haptic} disabled={isLocked} />
        <ToolButton icon="copy-outline" label={t('composer.duplicateClip')} a11yLabel={getToolLabel('duplicate')} onPress={onDuplicate} haptic={haptic} disabled={isLocked} />
        <ToolButton icon="swap-horizontal-outline" label={t('composer.replaceClip')} a11yLabel={getToolLabel('replace')} onPress={onReplace} haptic={haptic} disabled={isLocked} />
        {onToggleLock && (
          <ToolButton
            icon={isLocked ? 'lock-closed' : 'lock-open-outline'}
            label={isLocked ? t('composer.unlockClip') : t('composer.lockClip')}
            onPress={onToggleLock}
            haptic={haptic}
          />
        )}
      </View>

      <View style={toolbarStyles.slidersColumn}>
        <View style={toolbarStyles.sliderWithActionRow}>
          <View style={toolbarStyles.sliderFlex}>
            <SliderRow
              glyph="speed-curve"
              icon="speedometer-outline"
              label={t('composer.speed')}
              value={selectedClip.speed}
              min={SPEED_MIN}
              max={SPEED_MAX}
              step={0.25}
              neutralValue={1}
              formatValue={(v) => `${v.toFixed(2)}x`}
              color={colors.brand}
              onChange={onSpeedChange}
              haptic={haptic}
              disabled={isLocked}
            />
          </View>
          {onOpenSpeedCurve && (
            <AnimatedPressable
              onPress={() => { if (!isLocked) { haptic.light(); onOpenSpeedCurve(); } }}
              style={{ ...toolbarStyles.curveButton, opacity: isLocked ? 0.35 : 1 }}
              accessibilityRole="button"
              accessibilityLabel={t('composer.speedCurve')}
              accessibilityHint={t('composer.speedCurveHint')}
              accessibilityState={{ disabled: !!isLocked }}
            >
              <CreatorGlyph name="speed-curve" size={IconSize.compact} color={colors.brand} strokeWidth={IONICONS_MATCH_STROKE} />
            </AnimatedPressable>
          )}
        </View>
        <SliderRow
          glyph="audio"
          icon="volume-medium-outline"
          label={t('composer.volume')}
          value={selectedClip.volume}
          min={0}
          max={1}
          step={0.05}
          formatValue={(v) => `${Math.round(v * 100)}%`}
          color={colors.brand}
          onChange={onVolumeChange}
          haptic={haptic}
          disabled={isLocked}
        />
      </View>

      <View style={[toolbarStyles.divider, { backgroundColor: ScrimChrome.hairline }]} />

      <View style={toolbarStyles.toolsRow}>
        <ToolButton
          icon="trash-outline"
          label={t('composer.deleteClip')}
          a11yLabel={getToolLabel('delete')}
          onPress={onDelete}
          danger
          haptic={haptic}
          disabled={isLocked}
        />
      </View>
    </View>
  );
});

// ── Tool button ───────────────────────────────────────────────────────
interface ToolButtonProps {
  icon: string;
  /** Purpose-built glyph — wins over `icon` when set (creator tool family). */
  glyph?: CreatorGlyphName;
  label: string;
  a11yLabel?: string;
  onPress: () => void;
  danger?: boolean;
  disabled?: boolean;
  haptic: ReturnType<typeof useHaptic>;
}

const ToolButton = React.memo(function ToolButton({
  icon,
  glyph,
  label,
  a11yLabel,
  onPress,
  danger,
  disabled,
  haptic,
}: ToolButtonProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const tint = danger ? colors.dangerText : colors.scrimTextPrimary;
  return (
    <AnimatedPressable
      onPress={() => {
        if (disabled) return;
        if (danger) haptic.heavy();
        else haptic.light();
        onPress();
      }}
      style={{ ...toolbarStyles.tool, opacity: disabled ? 0.35 : 1 }}
      accessibilityLabel={a11yLabel ?? label}
      accessibilityHint={t('composer.toolHint')}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      hitSlop={HitSlop.around(IconSize.lg)}
    >
      {glyph ? (
        <CreatorGlyph name={glyph} size={IconSize.lg} color={tint} strokeWidth={IONICONS_MATCH_STROKE} />
      ) : (
        <AppIcon name={icon} size={IconSize.lg} color={danger ? 'dangerText' : 'scrimTextPrimary'} opticalCenter={true} accessible={false} />
      )}
      <Text style={[toolbarStyles.toolLabel, { color: tint }]} numberOfLines={1}>
        {label}
      </Text>
    </AnimatedPressable>
  );
});

// ── Slider row (speed / volume) ───────────────────────────────────────
interface SliderRowProps {
  icon: string;
  /** Purpose-built glyph — wins over `icon` when set (creator tool family). */
  glyph?: CreatorGlyphName;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  neutralValue?: number;
  formatValue: (value: number) => string;
  color: string;
  onChange: (value: number) => void;
  disabled?: boolean;
  haptic: ReturnType<typeof useHaptic>;
}

const SliderRow = React.memo(function SliderRow({
  icon,
  glyph,
  label,
  value,
  min,
  max,
  step,
  formatValue,
  color,
  onChange,
  disabled,
  haptic,
}: SliderRowProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const widthSV = useSharedValue(0);

  const handleLayout = useCallback((e: LayoutChangeEvent) => {
    widthSV.value = e.nativeEvent.layout.width;
  }, [widthSV]);

  const range = max - min;
  const ratio = range > 0 ? (value - min) / range : 0;
  const pct = Math.round(ratio * 100);
  const fillLeft = min < 0 ? Math.min(50, pct) : 0;
  const fillWidth = min < 0 ? Math.abs(pct - 50) : pct;
  // Last emitted value — the step-quantized value repeats for many gesture
  // events within a step, so dedupe before crossing the bridge.
  const lastEmittedSV = useSharedValue(Number.NaN);
  const panGesture = React.useMemo(
    () =>
      Gesture.Pan()
        .onBegin((e) => {
          'worklet';
          const w = widthSV.value;
          if (w <= 0) return;
          const r = Math.max(0, Math.min(1, e.x / w));
          const v = Math.max(min, Math.min(max, min + Math.round((r * range) / step) * step));
          lastEmittedSV.value = v;
          runOnJS(haptic.selection)();
          runOnJS(onChange)(v);
        })
        .onStart(() => {
          'worklet';
          runOnJS(beginTimelineGesture)(`slider:${label}`);
        })
        .onChange((e) => {
          'worklet';
          const w = widthSV.value;
          if (w <= 0) return;
          const r = Math.max(0, Math.min(1, e.x / w));
          const v = Math.max(min, Math.min(max, min + Math.round((r * range) / step) * step));
          if (v !== lastEmittedSV.value) {
            lastEmittedSV.value = v;
            runOnJS(onChange)(v);
          }
        })
        .onFinalize(() => {
          'worklet';
          runOnJS(endTimelineGesture)(`slider:${label}`);
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [min, max, range, step, onChange, haptic, lastEmittedSV, label]
  );

  return (
    <View style={[toolbarStyles.sliderRow, disabled && toolbarStyles.disabledOpacity]}>
      {glyph ? (
        <CreatorGlyph name={glyph} size={IconSize.sm} color={colors.scrimTextSecondary} strokeWidth={IONICONS_MATCH_STROKE} />
      ) : (
        <AppIcon name={icon} size={IconSize.sm} color="scrimTextSecondary" opticalCenter={true} accessible={false} />
      )}
      <Text style={[toolbarStyles.sliderLabel, { color: colors.scrimTextSecondary }]}>{label}</Text>
      <GestureDetector gesture={disabled ? Gesture.Pan().enabled(false) : panGesture}>
        <View
          style={toolbarStyles.sliderTrack}
          onLayout={handleLayout}
          accessibilityLabel={getSliderLabel(label, value, min, max, formatValue)}
          accessibilityHint={t('composer.sliderHint')}
          accessibilityRole="adjustable"
          accessibilityState={{ disabled: !!disabled }}
        >
          <View style={[toolbarStyles.sliderTrackBg, { backgroundColor: ScrimChrome.inactiveTrack }]} />
          <View
            style={[
              toolbarStyles.sliderFill,
              { left: `${fillLeft}%`, width: `${fillWidth}%`, backgroundColor: color },
            ]}
          />
          <View style={[toolbarStyles.sliderThumb, { left: `${pct}%`, backgroundColor: color }]} />
        </View>
      </GestureDetector>
      <Text style={[toolbarStyles.sliderValue, { color: colors.scrimTextPrimary }]}>
        {formatValue(value)}
      </Text>
    </View>
  );
});

const toolbarStyles = StyleSheet.create({
  container: {
    // Transparent background — no card per surface budget.
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    gap: Space.xs,
  },
  playbackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.xxs,
  },
  playBtn: {
    width: TOOL_HIT,
    height: TOOL_HIT,
    borderRadius: RadiusRoleValue.compactControl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timecode: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontVariant: ['tabular-nums'],
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingVertical: Space.xxs,
  },
  metaText: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontVariant: ['tabular-nums'],
  },
  metaDivider: {
    fontFamily: FontFamily.regular,
    fontSize: TypographyV2.meta.size,
  },
  toolsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    minHeight: TOOL_HIT,
  },
  tool: {
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 60,
    minHeight: TOOL_HIT,
    paddingHorizontal: Space.xs,
  },
  toolLabel: {
    fontFamily: FontFamily.medium,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    marginTop: Space.xxs,
  },
  slidersColumn: {
    gap: Space.xs,
    paddingVertical: Space.xxs,
  },
  sliderWithActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  sliderFlex: {
    flex: 1,
  },
  curveButton: {
    width: TOOL_HIT,
    height: TOOL_HIT,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sliderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    minHeight: TOOL_HIT,
  },
  sliderLabel: {
    fontFamily: FontFamily.medium,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    minWidth: 48,
  },
  sliderTrack: {
    flex: 1,
    height: TOOL_HIT,
    justifyContent: 'center',
    position: 'relative',
  },
  sliderTrackBg: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 4,
    borderRadius: RadiusRoleValue.compactControl,
  },
  sliderFill: {
    height: 4,
    borderRadius: RadiusRoleValue.compactControl,
  },
  sliderThumb: {
    position: 'absolute',
    width: 18,
    height: 18,
    borderRadius: RadiusRoleValue.pillAvatar,
    marginLeft: -9,
  },
  sliderValue: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    minWidth: 52,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: Space.xxs,
  },
  disabledOpacity: {
    opacity: 0.35,
  },
});
