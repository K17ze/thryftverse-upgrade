/**
 * AudioBrowserSheet — extracted audio selection sheet for the creator studio.
 *
 * A bottom sheet for choosing audio applied to a composition:
 *  - Upload tab: the creator selects and uploads a real audio file, then
 *    supplies the user-authored title and optional artist / cover artwork.
 *  - Original Audio tab: toggle to keep the video's recorded audio and mix
 *    its volume.
 *
 * Track-specific controls (volume, start offset, preview, trim and fades)
 * stay disabled until a user-selected audio file has been uploaded.
 *
 * The slider uses the shared CreatorSlider control.
 */
import React from 'react';
import { View, Text, ScrollView } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { SheetContainer } from '../../shared/CreatorAnimations';
import { type AudioConfig } from './AudioTypes';
import { WaveformTrack } from '../../canvas/timeline/WaveformTrack';
import { useAudioBrowserController, type AudioBrowserTabKey } from './useAudioBrowserController';
import {
  LibraryTabBody,
  OriginalAudioTabBody,
  PreviewButton,
  SliderRow,
  useSheetStyles,
} from './AudioBrowserSheetParts';
import { AnimatedPressable } from '../../../components/AnimatedPressable';

// ── Types ──────────────────────────────────────────────────────────

export interface AudioBrowserSheetProps {
  visible: boolean;
  onClose: () => void;
  onConfirm: (config: AudioConfig) => void;
  initialConfig?: AudioConfig;
  /** Whether the video has original audio to mix. Default: false. */
  hasOriginalAudio?: boolean;
}

const TABS: Array<{ key: AudioBrowserTabKey; labelKey: string }> = [
  { key: 'library', labelKey: 'audio.tabUpload' },
  { key: 'original', labelKey: 'audio.tabOriginal' },
];

// ── Helpers ────────────────────────────────────────────────────────

function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0:00';
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

function formatPercent(v: number): string {
  const clamped = Math.min(1, Math.max(0, v));
  return `${Math.round(clamped * 100)}%`;
}

// ── Component ──────────────────────────────────────────────────────

export function AudioBrowserSheet({
  visible,
  onClose,
  onConfirm,
  initialConfig,
  hasOriginalAudio = false }: AudioBrowserSheetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const styles = useSheetStyles(colors);
  const controller = useAudioBrowserController({ visible, initialConfig, hasOriginalAudio, onClose, onConfirm });
  const {
    activeTab, config, selectedTrack, trackTitle, setTrackTitle, trackArtist, setTrackArtist,
    uploadingAudio, uploadingArtwork, uploadError, audioPlayerError, selectedDurationMs,
    keepOriginal, handlePickAudio, handlePickArtwork, handleRemoveArtwork, handleTabSwitch, handleUseVoiceover,
    handlePreviewPress, handleToggleOriginal, handleVolumeChange, handleOriginalVolumeChange,
    handleStartOffsetChange, handleFadeInChange, handleFadeOutChange, handleTrimStartChange,
    handleTrimEndChange, handleConfirm, handleClose, hasSelectedTrack, previewDisabled,
    trackVolumeDisabled, startOffsetDisabled, playing,
  } = controller;
  return (
    <SheetContainer visible={visible} onClose={handleClose} maxHeight={0.85}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* ── Header ──────────────────────────────────────────────── */}
        <View style={styles.header}>
          <AnimatedPressable
            onPress={handleClose}
            style={styles.closeBtn}
            accessibilityLabel={t('audio.closeA11y')}
            accessibilityHint={t('audio.closeHint')}
          >
            <AppIcon concept="close" size="standard" color="textSecondary" decorative />
          </AnimatedPressable>
          <Text style={[styles.title, { color: colors.textPrimary }]}>{t('audio.title')}</Text>
          <AnimatedPressable
            onPress={handleConfirm}
            style={styles.doneBtn}
            accessibilityLabel={t('common:buttons.done')}
            accessibilityRole="button"
            accessibilityHint={t('audio.doneHint')}
          >
            <Text style={[styles.doneBtnText, { color: colors.brand }]}>{t('common:buttons.done')}</Text>
          </AnimatedPressable>
        </View>

        {/* ── Tabs ────────────────────────────────────────────────── */}
        <View style={styles.tabBar}>
          {TABS.map((tab) => {
            const isActive = activeTab === tab.key;
            // The Original Audio tab is only meaningful when the video has
            // original audio; otherwise it is truthfully disabled.
            const tabDisabled = tab.key === 'original' && !hasOriginalAudio;
            const tabColor = isActive
              ? colors.brand
              : tabDisabled
                ? colors.textMuted
                : colors.textSecondary;
            return (
              <AnimatedPressable
                key={tab.key}
                onPress={() => handleTabSwitch(tab.key)}
                disabled={tabDisabled}
                accessibilityLabel={t(tab.labelKey)}
                accessibilityHint={t('audio.tabHint')}
                accessibilityRole="tab"
                accessibilityState={{ selected: isActive, disabled: tabDisabled }}
                style={styles.tab}
              >
                <Text
                  style={[
                    styles.tabLabel,
                    { color: tabColor },
                    isActive && styles.tabLabelActive,
                  ]}
                >
                  {t(tab.labelKey)}
                </Text>
                <View
                  style={[
                    styles.tabUnderline,
                    { backgroundColor: isActive ? colors.brand : 'transparent' },
                  ]}
                />
              </AnimatedPressable>
            );
          })}
        </View>

        {/* ── Tab body ────────────────────────────────────────────── */}
        {activeTab === 'library' ? (
          <LibraryTabBody
            colors={colors}
            onPickAudio={handlePickAudio}
            onPickArtwork={handlePickArtwork}
            onRemoveArtwork={handleRemoveArtwork}
            hasTrack={hasSelectedTrack}
            artworkUrl={selectedTrack?.artworkUrl ?? config.artworkUrl}
            uploadingAudio={uploadingAudio}
            uploadingArtwork={uploadingArtwork}
            uploadError={uploadError}
            trackTitle={trackTitle}
            trackArtist={trackArtist}
            onTrackTitleChange={setTrackTitle}
            onTrackArtistChange={setTrackArtist}
            onUseVoiceover={handleUseVoiceover}
          />
        ) : (
          <OriginalAudioTabBody
            colors={colors}
            keepOriginal={keepOriginal}
            hasOriginalAudio={hasOriginalAudio}
            originalVolume={config.originalVolume}
            onToggleOriginal={handleToggleOriginal}
            onVolumeChange={handleOriginalVolumeChange}
          />
        )}

        {/* ── Selected-track controls ─────────────────────────────── */}
        <View style={styles.sectionDivider} />

        <View style={styles.trackControls}>
          {hasSelectedTrack && selectedTrack ? (
            <>
              <View style={styles.trackMetaRow}>
                <View style={styles.trackMetaInfo}>
                  <Text style={[styles.trackTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                    {trackTitle || selectedTrack.title}
                  </Text>
                  {trackArtist ? (
                    <Text style={[styles.trackArtist, { color: colors.textMuted }]} numberOfLines={1}>
                      {trackArtist}
                    </Text>
                  ) : null}
                </View>
                <Text style={[styles.trackDuration, { color: colors.textMuted }]}>
                  {formatDuration(selectedDurationMs)}
                </Text>
              </View>

              <SliderRow
                label={t('audio.volumeLabel')}
                valueText={formatPercent(config.volume)}
                min={0}
                max={1}
                value={config.volume}
                trackColor={colors.border}
                fillColor={colors.brand}
                thumbColor={colors.textPrimary}
                labelColor={colors.textPrimary}
                valueColor={colors.textMuted}
                onChange={handleVolumeChange}
                disabled={trackVolumeDisabled}
              />

              <SliderRow
                label={t('audio.startLabel')}
                valueText={formatDuration(config.startOffsetMs)}
                min={0}
                max={selectedDurationMs}
                value={config.startOffsetMs}
                trackColor={colors.border}
                fillColor={colors.brand}
                thumbColor={colors.textPrimary}
                labelColor={colors.textPrimary}
                valueColor={colors.textMuted}
                onChange={handleStartOffsetChange}
                disabled={startOffsetDisabled}
              />

              {/* ── Waveform visualization ── */}
              <View style={styles.waveformSection}>
                <WaveformTrack
                  samples={selectedTrack.waveform}
                  audioUri={selectedTrack.uri}
                  trackWidth={280}
                  color={colors.brand}
                  height={36}
                />
              </View>

              {/* ── Fade controls (timeline integration) ── */}
              <SliderRow
                label={t('audio.fadeInLabel')}
                valueText={formatDuration(config.fadeInMs)}
                min={0}
                max={selectedDurationMs}
                value={config.fadeInMs}
                trackColor={colors.border}
                fillColor={colors.brand}
                thumbColor={colors.textPrimary}
                labelColor={colors.textPrimary}
                valueColor={colors.textMuted}
                onChange={handleFadeInChange}
                disabled={trackVolumeDisabled}
              />

              <SliderRow
                label={t('audio.fadeOutLabel')}
                valueText={formatDuration(config.fadeOutMs)}
                min={0}
                max={selectedDurationMs}
                value={config.fadeOutMs}
                trackColor={colors.border}
                fillColor={colors.brand}
                thumbColor={colors.textPrimary}
                labelColor={colors.textPrimary}
                valueColor={colors.textMuted}
                onChange={handleFadeOutChange}
                disabled={trackVolumeDisabled}
              />

              {/* ── Trim controls (timeline integration) ── */}
              <SliderRow
                label={t('audio.trimInLabel')}
                valueText={formatDuration(config.trimStartMs ?? 0)}
                min={0}
                max={selectedDurationMs}
                value={config.trimStartMs ?? 0}
                trackColor={colors.border}
                fillColor={colors.brand}
                thumbColor={colors.textPrimary}
                labelColor={colors.textPrimary}
                valueColor={colors.textMuted}
                onChange={handleTrimStartChange}
                disabled={trackVolumeDisabled}
              />

              <SliderRow
                label={t('audio.trimOutLabel')}
                valueText={formatDuration(config.trimEndMs ?? selectedDurationMs)}
                min={0}
                max={selectedDurationMs}
                value={config.trimEndMs ?? selectedDurationMs}
                trackColor={colors.border}
                fillColor={colors.brand}
                thumbColor={colors.textPrimary}
                labelColor={colors.textPrimary}
                valueColor={colors.textMuted}
                onChange={handleTrimEndChange}
                disabled={trackVolumeDisabled}
              />

              <PreviewButton
                colors={colors}
                disabled={previewDisabled}
                playing={playing}
                onPress={handlePreviewPress}
              />
              {audioPlayerError ? <Text style={[styles.uploadError, { color: colors.dangerText }]}>{audioPlayerError}</Text> : null}
            </>
          ) : (
            <View style={styles.noTrackState}>
              <Text style={[styles.noTrackText, { color: colors.textMuted }]}>
                {t('audio.noTrack')}
              </Text>
            </View>
          )}
        </View>

      </ScrollView>
    </SheetContainer>
  );
}
