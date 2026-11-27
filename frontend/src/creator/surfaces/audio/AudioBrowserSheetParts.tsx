import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, Image, StyleSheet, TextInput } from 'react-native';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { AppIcon } from '../../../components/common/AppIcon';
import { ChromeGeometry, Space, Radius, Typography, FontFamily, Control, Stroke, HitSlop, ThumbSize } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { CreatorSlider } from '../../controls/CreatorSlider';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { useVoiceoverRecorder, formatVoiceoverElapsed, type VoiceoverRecording } from './useVoiceoverRecorder';

function formatPercent(value: number): string {
  return `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%`;
}
// ── Library tab body ─────────────────────────────────────────────────

interface LibraryTabBodyProps {
  colors: ThemeColors;
  onPickAudio: () => void;
  onPickArtwork: () => void;
  onRemoveArtwork: () => void;
  hasTrack: boolean;
  artworkUrl?: string;
  uploadingAudio: boolean;
  uploadingArtwork: boolean;
  uploadError: string | null;
  trackTitle: string;
  trackArtist: string;
  onTrackTitleChange: (value: string) => void;
  onTrackArtistChange: (value: string) => void;
  onUseVoiceover: (recording: VoiceoverRecording) => Promise<boolean>;
}

export function LibraryTabBody({
  colors,
  onPickAudio,
  onPickArtwork,
  onRemoveArtwork,
  hasTrack,
  artworkUrl,
  uploadingAudio,
  uploadingArtwork,
  uploadError,
  trackTitle,
  trackArtist,
  onTrackTitleChange,
  onTrackArtistChange,
  onUseVoiceover,
}: LibraryTabBodyProps) {
  const { t } = useAppTranslation('creator');
  const styles = useSheetStyles(colors);

  return (
    <View style={styles.uploadCard}>
      <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>{t('audio.yourAudioTitle')}</Text>
      <Text style={[styles.emptyTitle, { color: colors.textMuted }]}>{t('audio.uploadEmptyHint')}</Text>
      <AnimatedPressable
        onPress={onPickAudio}
        disabled={uploadingAudio}
        style={[styles.uploadButton, { backgroundColor: colors.brand }]}
        accessibilityRole="button"
        accessibilityLabel={t(uploadingAudio ? 'audio.uploadA11yUploading' : hasTrack ? 'audio.uploadA11yReplace' : 'audio.uploadA11yChoose')}
        accessibilityHint={t('audio.uploadHint')}
      >
        <AppIcon name={uploadingAudio ? 'hourglass-outline' : 'musical-notes-outline'} size="sm" color="textInverse" decorative />
        <Text style={[styles.uploadButtonText, { color: colors.textInverse }]}>{t(uploadingAudio ? 'audio.uploadBtnUploading' : hasTrack ? 'audio.uploadBtnReplace' : 'audio.uploadBtnChoose')}</Text>
      </AnimatedPressable>
      {uploadError ? <Text style={[styles.uploadError, { color: colors.dangerText }]} accessibilityRole="alert">{uploadError}</Text> : null}
      <VoiceoverRecorderPanel colors={colors} disabled={uploadingAudio} onUseRecording={onUseVoiceover} />
      {hasTrack ? (
        <>
          <TextInput
            value={trackTitle}
            onChangeText={onTrackTitleChange}
            maxLength={120}
            placeholder={t('audio.titlePlaceholder')}
            placeholderTextColor={colors.textMuted}
            style={[styles.metadataInput, { color: colors.textPrimary, borderColor: colors.border }]}
            accessibilityLabel={t('audio.titleA11y')}
            accessibilityHint={t('audio.titleHint')}
          />
          <TextInput
            value={trackArtist}
            onChangeText={onTrackArtistChange}
            maxLength={120}
            placeholder={t('audio.artistPlaceholder')}
            placeholderTextColor={colors.textMuted}
            style={[styles.metadataInput, { color: colors.textPrimary, borderColor: colors.border }]}
            accessibilityLabel={t('audio.artistA11y')}
            accessibilityHint={t('audio.artistHint')}
          />
          <View style={styles.artworkRow}>
            {artworkUrl ? <Image source={{ uri: artworkUrl }} style={styles.artworkPreview} accessibilityLabel={t('audio.artworkPreviewA11y')} accessibilityHint={t('audio.artworkPreviewHint')} /> : null}
            <AnimatedPressable
              onPress={onPickArtwork}
              disabled={uploadingArtwork}
              style={[styles.artworkButton, { borderColor: colors.border }]}
              accessibilityRole="button"
              accessibilityLabel={t(artworkUrl ? 'audio.artworkA11yReplace' : 'audio.artworkA11yAdd')}
              accessibilityHint={t('audio.artworkHint')}
            >
              <Text style={[styles.artworkButtonText, { color: colors.textPrimary }]}>{t(uploadingArtwork ? 'audio.artworkBtnUploading' : artworkUrl ? 'audio.artworkBtnReplace' : 'audio.artworkBtnAdd')}</Text>
            </AnimatedPressable>
            {artworkUrl ? (
              <AnimatedPressable onPress={onRemoveArtwork} style={styles.removeArtworkButton} accessibilityRole="button" accessibilityLabel={t('audio.removeArtworkA11y')} accessibilityHint={t('audio.removeArtworkHint')}>
                <Text style={[styles.artworkButtonText, { color: colors.dangerText }]}>{t('audio.removeLabel')}</Text>
              </AnimatedPressable>
            ) : null}
          </View>
        </>
      ) : null}
    </View>
  );
}

// ── Original Audio tab body ─────────────────────────────────────────

interface OriginalAudioTabBodyProps {
  colors: ThemeColors;
  keepOriginal: boolean;
  hasOriginalAudio: boolean;
  originalVolume: number;
  onToggleOriginal: () => void;
  onVolumeChange: (v: number) => void;
}

export function OriginalAudioTabBody({
  colors,
  keepOriginal,
  hasOriginalAudio,
  originalVolume,
  onToggleOriginal,
  onVolumeChange }: OriginalAudioTabBodyProps) {
  const { t } = useAppTranslation('creator');
  const styles = useSheetStyles(colors);
  if (!hasOriginalAudio) {
    return (
      <View style={styles.emptyBody}>
        <Text style={[styles.emptyTitle, { color: colors.textMuted }]}>
          {t('audio.noOriginalAudio')}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.originalBody}>
      <AnimatedPressable
        onPress={onToggleOriginal}
        style={styles.toggleRow}
        accessibilityLabel={t('audio.keepOriginalA11y')}
        accessibilityHint={t('audio.keepOriginalHint')}
        accessibilityRole="switch"
        accessibilityState={{ checked: keepOriginal }}
        
      >
        <View style={styles.toggleTextWrap}>
          <Text style={[styles.toggleTitle, { color: colors.textPrimary }]}>
            {t('audio.keepOriginalTitle')}
          </Text>
        </View>
        <View
          style={[
            styles.switchTrack,
            {
              backgroundColor: keepOriginal ? colors.brand : colors.surfaceAlt,
              borderColor: keepOriginal ? colors.brand : colors.border },
          ]}
        >
          <View
            style={[
              styles.switchThumb,
              {
                backgroundColor: keepOriginal ? colors.textInverse : colors.textSecondary,
                transform: [{ translateX: keepOriginal ? 22 : 2 }] },
            ]}
          />
        </View>
      </AnimatedPressable>

      {keepOriginal ? (
        <SliderRow
          label={t('audio.volumeLabel')}
          valueText={formatPercent(originalVolume)}
          min={0}
          max={1}
          value={originalVolume}
          trackColor={colors.border}
          fillColor={colors.brand}
          thumbColor={colors.textPrimary}
          labelColor={colors.textPrimary}
          valueColor={colors.textMuted}
          onChange={onVolumeChange}
          disabled={false}
        />
      ) : null}
    </View>
  );
}

// ── Preview button ──────────────────────────────────────────────────

interface PreviewButtonProps {
  colors: ThemeColors;
  disabled: boolean;
  playing: boolean;
  onPress: () => void;
}

export function PreviewButton({ colors, disabled, playing, onPress }: PreviewButtonProps) {
  const { t } = useAppTranslation('creator');
  const styles = useSheetStyles(colors);

  return (
    <AnimatedPressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={HitSlop.around(Control.hit)}
      style={[
        styles.previewBtn,
        { borderColor: disabled ? colors.border : colors.brand },
      ]}
      accessibilityLabel={t(playing ? 'audio.previewStopA11y' : 'audio.previewPlayA11y')}
      accessibilityHint={t('audio.previewHint')}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
    >
      <AppIcon
        name={playing ? 'pause' : 'play'}
        variant="filled"
        size="sm"
        color={disabled ? 'textMuted' : 'brand'}
        decorative
      />
      <Text
        style={[
          styles.previewBtnText,
          { color: disabled ? colors.textMuted : colors.brand },
        ]}
      >
        {t(playing ? 'audio.previewStop' : 'audio.previewPlay')}
      </Text>
    </AnimatedPressable>
  );
}

// ── Slider row (delegates track to shared CreatorSlider) ───────────

interface SliderRowProps {
  label: string;
  valueText: string;
  min: number;
  max: number;
  value: number;
  trackColor: string;
  fillColor: string;
  thumbColor: string;
  labelColor: string;
  valueColor: string;
  onChange: (value: number) => void;
  disabled?: boolean;
}

export function SliderRow({
  label,
  valueText,
  min,
  max,
  value,
  labelColor,
  valueColor,
  onChange,
  disabled = false }: SliderRowProps) {
  const { t } = useAppTranslation('creator');
  const { colors } = useAppTheme();
  const styles = useSheetStyles(colors);
  const opacity = disabled ? 0.4 : 1;

  return (
    <View style={[styles.sliderRow, { opacity }]}>
      <View style={styles.sliderHeader}>
        <Text style={[styles.sliderLabel, { color: labelColor, fontFamily: FontFamily.regular }]}>
          {label}
        </Text>
        <Text style={[styles.sliderValue, { color: valueColor, fontFamily: FontFamily.medium }]}>
          {valueText}
        </Text>
      </View>
      <CreatorSlider
        value={value}
        min={min}
        max={max}
        step={0}
        onValueChange={onChange}
        onCommit={onChange}
        disabled={disabled}
        accessibilityLabel={label}
        accessibilityHint={t('audio.sliderHint')}
      />
    </View>
  );
}

// ── Voiceover recorder ──────────────────────────────────────────────

interface VoiceoverRecorderPanelProps {
  colors: ThemeColors;
  /** True while an upload is in flight — recording stays available but
   *  "Use" is gated so two uploads can't race. */
  disabled: boolean;
  /** Hands the finished take to the controller; resolves true when the
   *  take was consumed (panel resets), false to keep it for retry. */
  onUseRecording: (recording: VoiceoverRecording) => Promise<boolean>;
}

export function VoiceoverRecorderPanel({ colors, disabled, onUseRecording }: VoiceoverRecorderPanelProps) {
  const { t } = useAppTranslation('creator');
  const styles = useSheetStyles(colors);
  const { status, elapsedSeconds, recording, start, stop, reset } = useVoiceoverRecorder();
  const [using, setUsing] = React.useState(false);
  const [previewError, setPreviewError] = useState(false);
  const previewSource = useMemo(() => recording ? { uri: recording.uri } : undefined, [recording?.uri]);
  const previewPlayer = useAudioPlayer(previewSource);
  const previewStatus = useAudioPlayerStatus(previewPlayer);

  useEffect(() => {
    setPreviewError(false);
    if (!recording) previewPlayer.pause();
    return () => { previewPlayer.pause(); };
  }, [recording?.uri, previewPlayer]);

  const handlePreview = useCallback(async () => {
    if (!recording) return;
    setPreviewError(false);
    try {
      if (previewStatus.playing) {
        previewPlayer.pause();
      } else {
        if (previewStatus.didJustFinish) await previewPlayer.seekTo(0);
        previewPlayer.play();
      }
    } catch {
      setPreviewError(true);
    }
  }, [previewPlayer, previewStatus.didJustFinish, previewStatus.playing, recording]);

  const handleUse = async () => {
    if (!recording || using) return;
    previewPlayer.pause();
    setUsing(true);
    try {
      const consumed = await onUseRecording(recording);
      if (consumed) reset();
    } finally {
      setUsing(false);
    }
  };

  return (
    <View style={styles.voiceoverPanel}>
      {status === 'idle' || status === 'requesting' ? (
        <AnimatedPressable
          onPress={() => { void start(); }}
          disabled={status === 'requesting' || disabled}
          style={[styles.voiceoverRow, { borderColor: colors.border }]}
          accessibilityRole="button"
          accessibilityLabel={t('audio.voiceover.recordA11y')}
          accessibilityHint={t('audio.voiceover.recordHint')}
        >
          <AppIcon name="mic-outline" size="sm" color="textSecondary" decorative />
          <Text style={[styles.voiceoverRowText, { color: colors.textSecondary }]}>
            {t(status === 'requesting' ? 'audio.voiceover.requesting' : 'audio.voiceover.record')}
          </Text>
        </AnimatedPressable>
      ) : null}

      {status === 'recording' ? (
        <View style={[styles.voiceoverRow, styles.voiceoverActiveRow, { borderColor: colors.danger }]}>
          <View style={[styles.voiceoverDot, { backgroundColor: colors.danger }]} />
          <Text style={[styles.voiceoverRowText, { color: colors.textPrimary }]}>
            {formatVoiceoverElapsed(elapsedSeconds)}
          </Text>
          <AnimatedPressable
            onPress={() => { void stop(); }}
            style={[styles.voiceoverStopBtn, { backgroundColor: colors.danger }]}
            accessibilityRole="button"
            accessibilityLabel={t('audio.voiceover.stopA11y')}
            accessibilityHint={t('audio.voiceover.stopHint')}
          >
            <Text style={[styles.voiceoverStopText, { color: colors.textInverse }]}>{t('audio.voiceover.stop')}</Text>
          </AnimatedPressable>
        </View>
      ) : null}

      {status === 'recorded' && recording ? (
        <View>
          <View style={[styles.voiceoverRow, { borderColor: colors.border }]}>
            <AppIcon name="checkmark-circle-outline" size="sm" color="textSecondary" decorative />
            <Text style={[styles.voiceoverRowText, { color: colors.textPrimary, flex: 1 }]}>
              {formatVoiceoverElapsed(recording.durationMs / 1000)}
            </Text>
            <AnimatedPressable
              onPress={() => { void handleUse(); }}
              disabled={disabled || using}
              style={[styles.voiceoverUseBtn, { backgroundColor: colors.brand }]}
              accessibilityRole="button"
              accessibilityLabel={t('audio.voiceover.useA11y')}
              accessibilityHint={t('audio.voiceover.useHint')}
            >
              <Text style={[styles.voiceoverStopText, { color: colors.textInverse }]}>{t(using ? 'audio.uploadBtnUploading' : 'audio.voiceover.use')}</Text>
            </AnimatedPressable>
            <AnimatedPressable
              onPress={() => { previewPlayer.pause(); reset(); }}
              style={styles.voiceoverGhostBtn}
              accessibilityRole="button"
              accessibilityLabel={t('audio.voiceover.discardA11y')}
              accessibilityHint={t('audio.voiceover.discardHint')}
            >
              <Text style={[styles.voiceoverRowText, { color: colors.textMuted }]}>{t('audio.voiceover.discard')}</Text>
            </AnimatedPressable>
          </View>
          <PreviewButton
            colors={colors}
            disabled={disabled || !previewStatus.isLoaded}
            playing={previewStatus.playing}
            onPress={() => { void handlePreview(); }}
          />
          {previewError ? <Text style={[styles.uploadError, { color: colors.dangerText }]} accessibilityRole="alert">{t('audio.previewUnavailable')}</Text> : null}
        </View>
      ) : null}

      {status === 'denied' ? (
        <Text style={[styles.uploadError, { color: colors.dangerText }]} accessibilityRole="alert">
          {t('audio.voiceover.denied')}
        </Text>
      ) : null}
      {status === 'error' ? (
        <View style={styles.voiceoverErrorRow}>
          <Text style={[styles.uploadError, { color: colors.dangerText, flex: 1 }]} accessibilityRole="alert">
            {t('audio.voiceover.failed')}
          </Text>
          <AnimatedPressable onPress={reset} accessibilityRole="button" accessibilityLabel={t('audio.voiceover.retryA11y')}>
            <Text style={[styles.voiceoverRowText, { color: colors.brand }]}>{t('common:buttons.retry')}</Text>
          </AnimatedPressable>
        </View>
      ) : null}
    </View>
  );
}

// ── Styles ─────────────────────────────────────────────────────────

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    content: {
      paddingHorizontal: Space.md,
      paddingBottom: Space.xl },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: Space.sm },
    title: {
      flex: 1,
      textAlign: 'center',
      fontFamily: Typography.family.semibold,
      fontSize: TypographyV2.sectionTitle.size },
    closeBtn: {
      width: Control.hit,
      height: Control.hit,
      justifyContent: 'center',
      alignItems: 'center' },
    doneBtn: {
      width: Control.hit,
      height: Control.hit,
      justifyContent: 'center',
      alignItems: 'center' },
    doneBtnText: {
      fontFamily: Typography.family.semibold,
      fontSize: TypographyV2.bodyStrong.size },
    // ── Tabs ──
    tabBar: {
      flexDirection: 'row',
      gap: Space.lg,
      paddingVertical: Space.xs,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
      marginBottom: Space.md },
    tab: {
      alignItems: 'center',
      paddingVertical: Space.xs },
    tabLabel: {
      fontFamily: Typography.family.medium,
      fontSize: TypographyV2.body.size },
    tabLabelActive: {
      fontFamily: Typography.family.semibold },
    tabUnderline: {
      height: Stroke.emphasis,
      borderRadius: Stroke.emphasis / 2,
      width: 24,
      marginTop: Space.xxs },
    // ── Empty / original bodies ──
    emptyBody: {
      paddingVertical: Space.xl,
      alignItems: 'center',
      gap: Space.sm },
    emptyTitle: {
      fontFamily: Typography.family.regular,
      fontSize: TypographyV2.bodyStrong.size },
    searchBar: {
      flexDirection: 'row',
      alignItems: 'center',
      height: ChromeGeometry.searchField, // the published search capsule (48) rather than a 36pt bar invented for this sheet — Design.md publishes 44–48 for a search field and this app cites 48 from Pinterest/eBay

      borderRadius: Radius.sm,
      paddingHorizontal: Space.sm,
      marginBottom: Space.md },
    searchIcon: {
      marginRight: Space.xs },
    searchInput: {
      flex: 1,
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.captionElevated.size,
      padding: 0 },
    originalBody: {
      paddingVertical: Space.sm,
      gap: Space.md },
    // ── Toggle ──
    toggleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: Space.sm,
      minHeight: Control.row },
    toggleTextWrap: {
      flex: 1,
      paddingRight: Space.md,
      gap: Space.xxs },
    toggleTitle: {
      fontFamily: Typography.family.semibold,
      fontSize: TypographyV2.body.size },
    switchTrack: {
      width: 46,
      height: 28,
      borderRadius: Radius.full,
      borderWidth: Stroke.standard,
      justifyContent: 'center' },
    switchThumb: {
      position: 'absolute',
      width: 22,
      height: 22,
      borderRadius: Radius.full },
    // ── Track controls ──
    sectionDivider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.border,
      marginVertical: Space.md },
    trackControls: {
      gap: Space.sm },
    uploadCard: {
      gap: Space.sm,
      padding: Space.md,
      borderWidth: Stroke.hairline,
      borderColor: colors.border,
      borderRadius: Radius.md },
    uploadButton: {
      minHeight: Control.row,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.xs,
      borderRadius: Radius.md,
      paddingHorizontal: Space.md },
    uploadButtonText: {
      fontFamily: Typography.family.semibold,
      fontSize: TypographyV2.body.size },
    uploadError: {
      fontFamily: TypographyV2.body.fontFamily,
      fontSize: TypographyV2.body.size },
    metadataInput: {
      minHeight: Control.row,
      borderWidth: Stroke.standard,
      borderRadius: Radius.sm,
      paddingHorizontal: Space.smMd,
      fontFamily: TypographyV2.body.fontFamily,
      fontSize: TypographyV2.body.size },
    artworkRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm },
    artworkPreview: {
      width: ThumbSize.row,
      height: ThumbSize.row,
      borderRadius: Radius.xs,
      backgroundColor: colors.surfaceAlt },
    artworkButton: {
      minHeight: Control.row,
      borderWidth: Stroke.standard,
      borderRadius: Radius.sm,
      justifyContent: 'center',
      paddingHorizontal: Space.smMd },
    removeArtworkButton: {
      minHeight: Control.row,
      justifyContent: 'center',
      paddingHorizontal: Space.sm },
    artworkButtonText: {
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      fontSize: TypographyV2.body.size },
    sectionTitle: {
      fontFamily: Typography.family.semibold,
      fontSize: TypographyV2.bodyStrong.size },
    trackMetaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: Space.xs },
    trackMetaInfo: {
      flex: 1,
      gap: Space.xxs,
      paddingRight: Space.md },
    trackTitle: {
      fontFamily: Typography.family.semibold,
      fontSize: TypographyV2.body.size },
    trackArtist: {
      fontFamily: Typography.family.regular,
      fontSize: TypographyV2.meta.size },
    trackDuration: {
      fontFamily: Typography.family.medium,
      fontSize: TypographyV2.meta.size,
      fontVariant: ['tabular-nums'] },
    // ── Waveform ──
    waveformSection: {
      gap: Space.xxs,
      paddingVertical: Space.xs },
    waveformLabel: {
      fontFamily: Typography.family.regular,
      fontSize: TypographyV2.meta.size },
    noTrackState: {
      paddingVertical: Space.lg,
      alignItems: 'center',
      gap: Space.xs },
    noTrackText: {
      fontFamily: Typography.family.medium,
      fontSize: TypographyV2.body.size },
    // ── Slider ──
    sliderRow: {
      paddingVertical: Space.sm },
    sliderHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: Space.xs },
    sliderLabel: {
      fontSize: TypographyV2.meta.size },
    sliderValue: {
      fontSize: TypographyV2.meta.size,
      fontVariant: ['tabular-nums'] },
    // ── Preview ──
    previewBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.xs,
      paddingVertical: Space.sm,
      borderRadius: Radius.md,
      borderWidth: Stroke.standard,
      marginTop: Space.xs,
      minHeight: Control.row },
    previewBtnText: {
      fontFamily: Typography.family.semibold,
      fontSize: TypographyV2.body.size },
    voiceoverPanel: {
      gap: Space.xs,
      marginTop: Space.xs },
    voiceoverRow: {
      minHeight: Control.row,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      borderWidth: Stroke.standard,
      borderRadius: Radius.sm,
      paddingHorizontal: Space.smMd },
    voiceoverActiveRow: {
      borderWidth: Stroke.standard },
    voiceoverDot: {
      width: 8,
      height: 8,
      borderRadius: 4 },
    voiceoverRowText: {
      fontFamily: TypographyV2.body.fontFamily,
      fontSize: TypographyV2.body.size },
    voiceoverStopBtn: {
      minHeight: Control.row,
      borderRadius: Radius.sm,
      justifyContent: 'center',
      paddingHorizontal: Space.md },
    voiceoverStopText: {
      fontFamily: Typography.family.semibold,
      fontSize: TypographyV2.body.size },
    voiceoverUseBtn: {
      minHeight: Control.row,
      borderRadius: Radius.sm,
      justifyContent: 'center',
      paddingHorizontal: Space.md },
    voiceoverGhostBtn: {
      minHeight: Control.row,
      justifyContent: 'center',
      paddingHorizontal: Space.sm },
    voiceoverErrorRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm } });
}

const styleCache = new WeakMap<ThemeColors, ReturnType<typeof createStyles>>();
export function useSheetStyles(colors: ThemeColors): ReturnType<typeof createStyles> {
  let cached = styleCache.get(colors);
  if (!cached) {
    cached = createStyles(colors);
    styleCache.set(colors, cached);
  }
  return cached;
}

