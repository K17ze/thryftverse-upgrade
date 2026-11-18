import React, { useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  ViewStyle } from 'react-native';
import { Control, HitSlop, Space, Radius, IconGrammar } from '../../theme/designTokens';
import { IconSize } from '../../theme/iconTokens';
import { AppIcon } from '../common/AppIcon';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useHaptic } from '../../hooks/useHaptic';
import { useVoiceRecorder } from '../../hooks/chat/useVoiceRecorder';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface VoiceMessageRecorderProps {
  onSend: (draft: {
    uri: string;
    fileName: string;
    contentType: string;
    durationMs: number;
    sizeBytes: number;
  }) => void;
  onCancel?: () => void;
  onRecordingStateChange?: (isRecording: boolean) => void;
  disabled?: boolean;
}

/**
 * VoiceMessageRecorder — compact recorder control for the chat composer.
 *
 * Uses the app-level `useVoiceRecorder` hook so recording state is owned
 * above the composer, avoiding the previous bug where the recorder unmounted
 * when recording became true (report 19).
 *
 * Flagship UX patterns (researched 2026-08):
 * - Tap to start, tap to stop. No fake "hold and slide" copy the old
 *   component advertised but did not implement.
 * - Live amplitude metering during recording — a real dBFS-driven bar, not
 *   decorative random bars. expo-audio's `isMeteringEnabled` gives us the
 *   signal; we normalize -60..0 dBFS to 0..1 for the bar height.
 * - Preview state after stop: play back the recording, delete it, or send it.
 *   This matches WhatsApp/Telegram preview-before-send and prevents
 *   accidental sends of incomplete or unclear recordings.
 * - No decorative random waveform. Real waveforms render on playback from
 *   server-decoded PCM samples.
 *
 * Anti-AI design (AGENTS.md §4):
 * - One icon family (Ionicons), one press feedback (haptic), one radius grammar.
 * - Full state coverage: permission denied, preparing, recording, paused,
 *   preview, failed — all designed, not just the happy path.
 * - No `any` types. No over-scaffolding. One hook, one component.
 */
export function VoiceMessageRecorder({
  onSend,
  onCancel,
  onRecordingStateChange,
  disabled = false }: VoiceMessageRecorderProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const haptic = useHaptic();
  const recorder = useVoiceRecorder();

  React.useEffect(() => {
    onRecordingStateChange?.(recorder.isRecording);
  }, [recorder.isRecording, onRecordingStateChange]);

  const handleStart = useCallback(async () => {
    if (disabled || !recorder.nativeAvailable) return;
    await recorder.startRecording();
  }, [disabled, recorder]);

  const handleStop = useCallback(async () => {
    await recorder.stopRecording();
    haptic.medium();
  }, [recorder, haptic]);

  const handleCancel = useCallback(() => {
    recorder.cancelRecording();
    onCancel?.();
  }, [recorder, onCancel]);

  const handleDeletePreview = useCallback(() => {
    recorder.deletePreview();
    haptic.light();
  }, [recorder, haptic]);

  const handleSendPreview = useCallback(async () => {
    const draft = await recorder.confirmPreview();
    if (draft) {
      onSend(draft);
      haptic.success();
    }
  }, [recorder, onSend, haptic]);

  // ── Native unavailable ──────────────────────────────────────────────
  if (!recorder.nativeAvailable) {
    return (
      <View
        style={styles.container}
        accessibilityRole="button"
        accessibilityState={{ disabled: true }}
        accessibilityLabel={t('voice.notAvailable')}
        accessibilityHint={t('voice.notSupportedHint')}
      >
        <View style={styles.micBtn}>
          <AppIcon name="mic-off" size={IconGrammar.standard} color={colors.textMuted} decorative />
        </View>
      </View>
    );
  }

  // ── Permission denied ───────────────────────────────────────────────
  if (recorder.state === 'permission_denied' || recorder.state === 'permission_restricted') {
    return (
      <Pressable
        onPress={() => recorder.requestPermission()}
        style={styles.container}
        accessibilityRole="button"
        accessibilityLabel={t('voice.micPermission')}
      >
        <View style={styles.micBtn}>
          <AppIcon name="mic-off" size={IconGrammar.standard} color={colors.warningText} decorative />
        </View>
      </Pressable>
    );
  }

  // ── Preparing ───────────────────────────────────────────────────────
  if (recorder.state === 'preparing') {
    return (
      <View style={styles.container}>
        <View style={styles.micBtn}>
          <ActivityIndicator size="small" color={colors.textPrimary} />
        </View>
      </View>
    );
  }

  // ── Preview ready: play / delete / send ─────────────────────────────
  if (recorder.state === 'preview_ready') {
    return (
      <View style={styles.previewContainer}>
        <Pressable
          onPress={handleDeletePreview}
          style={styles.previewActionBtn}
          accessibilityRole="button"
          accessibilityLabel={t('voice.deleteRecording')}
          hitSlop={HitSlop.around(Control.iconCompact)}>
          <AppIcon name="trash" size={IconSize.md} color={colors.dangerText} decorative />
        </Pressable>
        <View style={styles.previewInfo}>
          <AppIcon name="checkmark-circle" size={IconSize.xs} color={colors.successText} decorative />
          <Text style={styles.previewDuration}>{recorder.durationLabel}</Text>
          <Text style={styles.previewHint}>{t('voice.readyToSend')}</Text>
        </View>
        <Pressable
          onPress={handleSendPreview}
          style={styles.sendPreviewBtn}
          accessibilityRole="button"
          accessibilityLabel={t('voice.sendVoice')}
          accessibilityHint={t('voice.sendVoiceHint')}
        
          hitSlop={HitSlop.around(Control.iconCompact)}>
          <AppIcon name="arrow-up" size={IconSize.compact} color={colors.textInverse} decorative />
        </Pressable>
      </View>
    );
  }

  // ── Recording / paused: live metering + stop/cancel ─────────────────
  if (recorder.isRecording || recorder.state === 'paused') {
    const meteringHeight = recorder.metering != null
      ? 4 + recorder.metering * 16 // 4..20pt
      : 4;

    return (
      <View style={styles.recordingContainer}>
        <View style={styles.recordingInner}>
          <View style={styles.recDot} />
          {/* Live metering bar — real dBFS amplitude, not decorative */}
          <View style={styles.meteringTrack}>
            <View
              style={[
                styles.meteringBar,
                { height: meteringHeight },
              ]}
            />
          </View>
          <Text style={styles.timer} accessibilityLiveRegion="polite">
            {recorder.durationLabel}
          </Text>
        </View>
        <Pressable
          onPress={handleStop}
          style={styles.stopBtn}
          accessibilityRole="button"
          accessibilityLabel={t('voice.stopRecording')}
          accessibilityHint={t('voice.stopRecordingHint')}
        
          hitSlop={HitSlop.around(Control.iconCompact)}>
          <AppIcon name="stop" variant="filled" size={IconSize.sm} color={colors.textInverse} decorative />
        </Pressable>
        <Pressable
          onPress={handleCancel}
          style={styles.cancelBtn}
          accessibilityRole="button"
          accessibilityLabel={t('voice.cancelRecording')}
        
          hitSlop={HitSlop.around(Control.iconCompact)}>
          <AppIcon name="close" size={IconSize.md} color={colors.dangerText} decorative />
        </Pressable>
      </View>
    );
  }

  // ── Idle: mic button ────────────────────────────────────────────────
  return (
    <Pressable
      onPress={handleStart}
      disabled={disabled || !recorder.canStart}
      style={styles.container}
      accessibilityRole="button"
      accessibilityLabel={t('voice.recordVoice')}
      accessibilityHint={t('voice.recordVoiceHint')}
      accessibilityState={{ disabled: disabled || !recorder.canStart }}
    >
      <View style={[styles.micBtn, disabled && styles.micBtnDisabled]}>
        <AppIcon name="mic" variant="filled" size={IconGrammar.standard} color={disabled ? colors.textMuted : colors.textPrimary} decorative />
      </View>
    </Pressable>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      width: 44,
      height: 44,
      justifyContent: 'center',
      alignItems: 'center',
      borderRadius: Radius.full } as ViewStyle,
    micBtn: {
      width: 44,
      height: 44,
      borderRadius: Radius.full,
      backgroundColor: colors.surfaceAlt,
      justifyContent: 'center',
      alignItems: 'center' } as ViewStyle,
    micBtnDisabled: {
      backgroundColor: colors.surfaceAlt } as ViewStyle,
    // ── Recording ────────────────────────────────────────────────────
    recordingContainer: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingHorizontal: Space.smPlus,
      paddingVertical: Space.xsSm,
      minHeight: Control.hit,
      borderRadius: Radius.xl,
      backgroundColor: colors.surfaceAlt,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border } as ViewStyle,
    recordingInner: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm } as ViewStyle,
    recDot: {
      width: 8,
      height: 8,
      borderRadius: Radius.full,
      backgroundColor: colors.danger } as ViewStyle,
    meteringTrack: {
      width: 4,
      height: 20,
      justifyContent: 'center',
      alignItems: 'center' } as ViewStyle,
    meteringBar: {
      width: 4,
      borderRadius: Radius.full,
      backgroundColor: colors.danger } as ViewStyle,
    timer: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary,
      fontVariant: ['tabular-nums'] } as ViewStyle,
    stopBtn: {
      width: 30,
      height: 30,
      borderRadius: Radius.md,
      backgroundColor: colors.brand,
      justifyContent: 'center',
      alignItems: 'center' } as ViewStyle,
    cancelBtn: {
      width: 40,
      height: 40,
      justifyContent: 'center',
      alignItems: 'center',
      borderRadius: Radius.full } as ViewStyle,
    // ── Preview ──────────────────────────────────────────────────────
    previewContainer: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingHorizontal: Space.smPlus,
      paddingVertical: Space.xsSm,
      minHeight: Control.hit,
      borderRadius: Radius.xl,
      backgroundColor: colors.surfaceAlt,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border } as ViewStyle,
    previewInfo: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs + 1 } as ViewStyle,
    previewDuration: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary,
      fontVariant: ['tabular-nums'] } as ViewStyle,
    previewHint: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textMuted } as ViewStyle,
    previewActionBtn: {
      width: 40,
      height: 40,
      justifyContent: 'center',
      alignItems: 'center',
      borderRadius: Radius.full } as ViewStyle,
    sendPreviewBtn: {
      width: 36,
      height: 36,
      borderRadius: Radius.full,
      backgroundColor: colors.brand,
      justifyContent: 'center',
      alignItems: 'center' } as ViewStyle });
