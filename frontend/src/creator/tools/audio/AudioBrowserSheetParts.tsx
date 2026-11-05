import React from 'react';
import { View, Text, Image, StyleSheet, Pressable, TextInput } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { Space, Radius, Typography, FontFamily, Control, Stroke, HitSlop } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../../theme/ThemeContext';
import { PressScale } from '../../shared/CreatorAnimations';
import { CreatorSlider } from '../../controls/CreatorSlider';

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
}: LibraryTabBodyProps) {
  const styles = useSheetStyles(colors);

  return (
    <View style={styles.uploadCard}>
      <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Your audio</Text>
      <Text style={[styles.emptyTitle, { color: colors.textMuted }]}>Upload an audio file you have permission to use.</Text>
      <PressScale
        onPress={onPickAudio}
        disabled={uploadingAudio}
        style={[styles.uploadButton, { backgroundColor: colors.brand }]}
        accessibilityRole="button"
        accessibilityLabel={uploadingAudio ? 'Uploading audio' : hasTrack ? 'Replace audio file' : 'Upload audio file'}
        accessibilityHint="Choose an audio file and upload it for this composition."
      >
        <AppIcon name={uploadingAudio ? 'hourglass-outline' : 'musical-notes-outline'} size="sm" color="textInverse" decorative />
        <Text style={[styles.uploadButtonText, { color: colors.textInverse }]}>{uploadingAudio ? 'Uploading audio…' : hasTrack ? 'Replace audio file' : 'Choose audio file'}</Text>
      </PressScale>
      {uploadError ? <Text style={[styles.uploadError, { color: colors.dangerText }]} accessibilityRole="alert">{uploadError}</Text> : null}
      {hasTrack ? (
        <>
          <TextInput
            value={trackTitle}
            onChangeText={onTrackTitleChange}
            maxLength={120}
            placeholder="Track title"
            placeholderTextColor={colors.textMuted}
            style={[styles.metadataInput, { color: colors.textPrimary, borderColor: colors.border }]}
            accessibilityLabel="Track title"
            accessibilityHint="Edit the title shown on the music layer."
          />
          <TextInput
            value={trackArtist}
            onChangeText={onTrackArtistChange}
            maxLength={120}
            placeholder="Artist (optional)"
            placeholderTextColor={colors.textMuted}
            style={[styles.metadataInput, { color: colors.textPrimary, borderColor: colors.border }]}
            accessibilityLabel="Artist"
            accessibilityHint="Add or edit the artist name shown on the music layer."
          />
          <View style={styles.artworkRow}>
            {artworkUrl ? <Image source={{ uri: artworkUrl }} style={styles.artworkPreview} accessibilityLabel="Uploaded cover artwork" accessibilityHint="Cover artwork for this audio track." /> : null}
            <PressScale
              onPress={onPickArtwork}
              disabled={uploadingArtwork}
              style={[styles.artworkButton, { borderColor: colors.border }]}
              accessibilityRole="button"
              accessibilityLabel={artworkUrl ? 'Replace cover artwork' : 'Add cover artwork'}
              accessibilityHint="Choose an image file and upload it as the track cover."
            >
              <Text style={[styles.artworkButtonText, { color: colors.textPrimary }]}>{uploadingArtwork ? 'Uploading cover…' : artworkUrl ? 'Replace cover art' : 'Add cover art'}</Text>
            </PressScale>
            {artworkUrl ? (
              <PressScale onPress={onRemoveArtwork} style={styles.removeArtworkButton} accessibilityRole="button" accessibilityLabel="Remove cover artwork" accessibilityHint="Removes the uploaded cover from this music layer.">
                <Text style={[styles.artworkButtonText, { color: colors.dangerText }]}>Remove</Text>
              </PressScale>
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
  const styles = useSheetStyles(colors);
  if (!hasOriginalAudio) {
    return (
      <View style={styles.emptyBody}>
        <Text style={[styles.emptyTitle, { color: colors.textMuted }]}>
          No original audio
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.originalBody}>
      <Pressable
        onPress={onToggleOriginal}
        style={styles.toggleRow}
        accessibilityLabel="Keep original audio"
        accessibilityHint="Uses the video's original audio"
        accessibilityRole="switch"
        accessibilityState={{ checked: keepOriginal }}
        
      >
        <View style={styles.toggleTextWrap}>
          <Text style={[styles.toggleTitle, { color: colors.textPrimary }]}>
            Keep Original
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
      </Pressable>

      {keepOriginal ? (
        <SliderRow
          label="Volume"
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
  const styles = useSheetStyles(colors);

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={HitSlop.around(Control.hit)}
      style={[
        styles.previewBtn,
        { borderColor: disabled ? colors.border : colors.brand },
      ]}
      accessibilityLabel={playing ? 'Stop preview' : 'Play preview'}
      accessibilityHint="Plays or stops the uploaded audio file"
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
        {playing ? 'Stop' : 'Preview'}
      </Text>
    </Pressable>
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
        accessibilityHint="Adjusts the value"
      />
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
      height: 36,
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
      width: 48,
      height: 48,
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
      fontSize: TypographyV2.body.size } });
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

