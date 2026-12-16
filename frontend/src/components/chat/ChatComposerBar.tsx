import React, { useRef } from 'react';
import {
  View,
  TextInput,
  StyleSheet,
  Platform,
  ActivityIndicator,
  Text,
  ScrollView,
  Pressable } from 'react-native';
import { Space, Radius, HitSlop, Control } from '../../theme/designTokens';
import { IconSize } from '../../theme/iconTokens';
import { AppIcon } from '../common/AppIcon';
import { CachedImage } from '../CachedImage';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { VoiceMessageRecorder } from './VoiceMessageRecorder';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface AttachmentPreview {
  uri: string;
  type?: 'image' | 'video';
}

interface QuickReply {
  label: string;
  onPress: () => void;
}

interface ChatComposerBarProps {
  value: string;
  onChangeText: (text: string) => void;
  onSend: () => void;
  onAttachmentPress?: () => void;
  onCameraPress?: () => void;
  onRemoveAttachment?: (index: number) => void;
  placeholder?: string;
  isSending?: boolean;
  disabled?: boolean;
  attachments?: AttachmentPreview[];
  quickReplies?: QuickReply[];
  safetyWarning?: string;
  /** Danger-level warning shown prominently above the input */
  dangerWarning?: string;
  /** Caution-level warning shown with amber styling */
  cautionWarning?: string;
  onDismissDangerWarning?: () => void;
  onDismissCautionWarning?: () => void;
  onVoiceRecord: (draft: {
    uri: string;
    fileName: string;
    contentType: string;
    durationMs: number;
    sizeBytes: number;
  }) => void;
  isVoiceRecording?: boolean;
  onVoiceRecordingChange?: (isRecording: boolean) => void;
  onSelectionChange?: (event: { nativeEvent: { selection: { start: number; end: number } } }) => void;
}

const MAX_INPUT_HEIGHT = 120;
const MAX_CHARS = 2000;

/**
 * eBay's M2M composer attachment preview, decoded from the shipped DEX
 * (`M2mDimens.attachmentOuterSize = 116`, `attachmentImageCardSize = 100`): a
 * 100dp image card inside a 116dp frame, so the 8dp surround reads as an
 * attachment rather than a bare crop. The frame is the declared size; the image
 * fills it minus the surround.
 */
const ATTACHMENT_FRAME_SIZE = 116;
const ATTACHMENT_IMAGE_SIZE = 100;

export function ChatComposerBar({
  value,
  onChangeText,
  onSend,
  onAttachmentPress,
  onCameraPress,
  onRemoveAttachment,
  placeholder,
  isSending = false,
  disabled = false,
  attachments = [],
  quickReplies = [],
  safetyWarning,
  dangerWarning,
  cautionWarning,
  onDismissDangerWarning,
  onDismissCautionWarning,
  onVoiceRecord,
  isVoiceRecording = false,
  onVoiceRecordingChange,
  onSelectionChange }: ChatComposerBarProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  // The field's own hint is part of the messaging catalogue: a reader in any of
  // the thirteen languages gets the composer in the language they are reading.
  // A caller may still name the room it belongs to; nothing here says it in English.
  const resolvedPlaceholder = placeholder ?? t('compose.placeholder');
  const inputRef = useRef<TextInput>(null);
  const hasText = value.trim().length > 0;
  const canSend = (hasText || attachments.length > 0) && !isSending && !disabled;
  const showQuickReplies = quickReplies.length > 0 && !hasText && attachments.length === 0 && !isVoiceRecording;

  return (
    <View style={styles.root}>
      {/* Danger-level safety nudge — real-time composer detection */}
      {dangerWarning ? (
        <View style={styles.dangerBanner}>
          <View style={styles.dangerBannerContent}>
            <AppIcon name="warning" variant="filled" size={IconSize.xs} color={colors.dangerText} decorative />
            {/* The danger warning is the composer's dominant content — the
                scam warning the user must actually read before sending. */}
            <Text style={styles.dangerBannerText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{dangerWarning}</Text>
          </View>
          {onDismissDangerWarning ? (
            <Pressable
              onPress={onDismissDangerWarning}
              hitSlop={HitSlop.around(IconSize.sm)}
              accessibilityLabel={t('compose.dismissSafetyWarning')}
              accessibilityRole="button"
            >
              <AppIcon name="closeCircle" variant="filled" size={IconSize.sm} color={colors.textMuted} decorative />
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* Info-level static safety reminder */}
      {safetyWarning && !dangerWarning && !cautionWarning ? (
        <View style={styles.safetyBanner}>
          <AppIcon name="lock" size={IconSize.micro} color={colors.textMuted} decorative />
          <Text style={styles.safetyBannerText} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{safetyWarning}</Text>
        </View>
      ) : null}

      {/* Caution-level warning — amber styling for high-pressure tactics */}
      {cautionWarning && !dangerWarning ? (
        <View style={styles.cautionBanner}>
          <View style={styles.cautionBannerContent}>
            <AppIcon name="alert" size={IconSize.xs} color={colors.warningText} decorative />
            <Text style={styles.cautionBannerText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{cautionWarning}</Text>
          </View>
          {onDismissCautionWarning ? (
            <Pressable
              onPress={onDismissCautionWarning}
              hitSlop={HitSlop.around(IconSize.sm)}
              accessibilityLabel={t('compose.dismissCautionWarning')}
              accessibilityRole="button"
            >
              <AppIcon name="closeCircle" variant="filled" size={IconSize.sm} color={colors.textMuted} decorative />
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {attachments.length > 0 ? (
        <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} style={styles.attachmentStrip} contentContainerStyle={styles.attachmentStripContent}>
          {attachments.map((att, i) => (
            // A real thumbnail, not a filename chip: eBay's composer previews the
            // attached image in a 100dp card inside a 116dp frame. `uri` is
            // already on the preview model, so the buyer can see what they are
            // about to send instead of trusting an icon.
            <View key={`${att.uri}-${i}`} style={styles.attachmentFrame}>
              <CachedImage
                uri={att.uri}
                style={styles.attachmentImage}
                contentFit="cover"
                accessibilityLabel={t('compose.attachmentPreviewA11y', { index: i + 1 })}
              />
              {att.type === 'video' ? (
                <View style={styles.attachmentVideoGlyph} pointerEvents="none" accessible={false}>
                  <AppIcon
                    decorative
                    name="play-circle"
                    variant="filled"
                    size={IconSize.lg}
                    color={colors.textInverse}
                  />
                </View>
              ) : null}
              {onRemoveAttachment ? (
                <Pressable
                  onPress={() => onRemoveAttachment(i)}
                  style={styles.attachmentRemove}
                  accessibilityLabel={t('compose.removeAttachment')}
                  accessibilityRole="button"
                >
                  <AppIcon name="closeCircle" variant="filled" size={IconSize.md} color={colors.textInverse} decorative />
                </Pressable>
              ) : null}
            </View>
          ))}
        </ScrollView>
      ) : null}

      {showQuickReplies ? (
        <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} style={styles.quickReplyStrip} contentContainerStyle={styles.quickReplyContent}>
          {quickReplies.map((qr, i) => (
            <Pressable
              key={i}
              onPress={qr.onPress}
              style={({ pressed }) => [
                styles.quickReplyChip,
                pressed && styles.quickReplyChipPressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel={t('compose.quickReply', { label: qr.label })}
            >
              <Text style={styles.quickReplyText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{qr.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      <View style={styles.inputRow}>
        {onAttachmentPress ? (
          <AnimatedPressable
            onPress={onAttachmentPress}
            style={styles.actionBtn}
            activeOpacity={0.7}
            scaleValue={0.97}
            hapticFeedback="light"
            accessibilityLabel={t('compose.addAttachment')}
            accessibilityRole="button"
            disabled={disabled || isSending || isVoiceRecording}
          >
            <AppIcon name="add-outline" size={IconSize.lg} color={colors.textSecondary} decorative />
          </AnimatedPressable>
        ) : null}

        {isVoiceRecording ? (
          <View style={styles.inputWrap}>
            <VoiceMessageRecorder
              onSend={onVoiceRecord}
              onRecordingStateChange={onVoiceRecordingChange}
              disabled={disabled || isSending}
            />
          </View>
        ) : (
          <View style={styles.inputWrap}>
            <TextInput
              ref={inputRef}
              style={styles.input}
              value={value}
              onChangeText={onChangeText}
              onSelectionChange={onSelectionChange}
              placeholder={resolvedPlaceholder}
              placeholderTextColor={colors.textMuted}
              multiline
              maxLength={MAX_CHARS}
              maxFontSizeMultiplier={MAX_FONT_SCALE.content}
              editable={!disabled && !isSending}
              autoCapitalize="sentences"
              autoCorrect
              textAlignVertical="center"
              accessibilityLabel={t('compose.inputAccessibility')}
              accessibilityRole="text"
              onSubmitEditing={canSend ? onSend : undefined}
            />
          </View>
        )}

        {hasText || attachments.length > 0 ? (
          <AnimatedPressable
            onPress={onSend}
            style={[styles.sendBtn, canSend && styles.sendBtnActive]}
            activeOpacity={0.7}
            scaleValue={0.97}
            hapticFeedback="medium"
            accessibilityLabel={isSending ? t('compose.sendingA11y') : t('compose.sendA11y')}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canSend, busy: isSending }}
            disabled={!canSend}
          >
            {isSending ? (
              <ActivityIndicator size="small" color={colors.textInverse} />
            ) : (
              <AppIcon name="send" variant="filled" size={IconSize.compact} color={canSend ? colors.textInverse : colors.textMuted} decorative />
            )}
          </AnimatedPressable>
        ) : (
          <>
            {onCameraPress ? (
              <AnimatedPressable
                onPress={onCameraPress}
                style={styles.actionBtn}
                activeOpacity={0.7}
                scaleValue={0.97}
                hapticFeedback="light"
                accessibilityLabel={t('compose.openCamera')}
                accessibilityRole="button"
                disabled={disabled || isSending}
              >
                <AppIcon name="camera" size={IconSize.lg} color={colors.textSecondary} decorative />
              </AnimatedPressable>
            ) : null}
            {/* Voice entry point — the recorder's idle state is the mic
                button; mounting it here is what makes voice reachable.
                While recording it reports state via onRecordingStateChange,
                which swaps the text input for the recorder above. */}
            {!isVoiceRecording ? (
              <VoiceMessageRecorder
                onSend={onVoiceRecord}
                onRecordingStateChange={onVoiceRecordingChange}
                disabled={disabled || isSending}
              />
            ) : null}
          </>
        )}
      </View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  root: {
    backgroundColor: colors.background,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border },
  safetyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs + 1,
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs + 1,
    backgroundColor: colors.dangerSubtle,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.dangerBorder },
  safetyBannerText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textMuted,
    lineHeight: TypographyV2.meta.lineHeight + 1 },
  dangerBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    backgroundColor: colors.dangerSubtle,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.dangerBorder },
  dangerBannerContent: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.xsSm,
    flex: 1,
    paddingRight: Space.sm },
  dangerBannerText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.dangerText,
    lineHeight: TypographyV2.meta.lineHeight },
  cautionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    backgroundColor: colors.warningSubtle,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.warningBorder },
  cautionBannerContent: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.xsSm,
    flex: 1,
    paddingRight: Space.sm },
  cautionBannerText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.warningText,
    lineHeight: TypographyV2.meta.lineHeight },
  attachmentStrip: {
    // eBay M2M's composer attachment frame is 116dp tall
    // (`M2mDimens.attachmentOuterSize`), so the strip must be tall enough to show
    // the thumbnail rather than clipping it at chip height.
    maxHeight: ATTACHMENT_FRAME_SIZE + Space.xs },
  attachmentStripContent: {
    flexDirection: 'row',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs },
  // The 8dp frame around a 100dp card is what makes the preview read as an
  // attachment card rather than a bare crop — eBay's
  // `M2mDimens.attachmentOuterSize = 116` / `attachmentImageCardSize = 100`.
  attachmentFrame: {
    width: ATTACHMENT_FRAME_SIZE,
    height: ATTACHMENT_FRAME_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.md,
    backgroundColor: colors.surfaceAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border },
  attachmentImage: {
    width: ATTACHMENT_IMAGE_SIZE,
    height: ATTACHMENT_IMAGE_SIZE,
    borderRadius: Radius.md },
  attachmentVideoGlyph: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center' },
  attachmentRemove: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center' },
  quickReplyStrip: {
    maxHeight: 48 },
  quickReplyContent: {
    flexDirection: 'row',
    gap: Space.xs + 1,
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs + 1 },
  quickReplyChip: {
    maxWidth: 200,
    minHeight: Control.chrome,
    justifyContent: 'center',
    paddingHorizontal: Space.smPlus,
    paddingVertical: Space.sm - 1,
    borderRadius: Radius.full,
    backgroundColor: 'transparent',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border },
  quickReplyChipPressed: {
    backgroundColor: colors.surfaceAlt },
  quickReplyText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textSecondary },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: Space.smPlus,
    paddingVertical: Platform.OS === 'ios' ? Space.sm : 6,
    gap: Space.xs },
  actionBtn: {
    width: Control.hit,
    height: Control.hit,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: Radius.full },
  inputWrap: {
    flex: 1,
    flexDirection: 'column',
    paddingHorizontal: Space.md - 2,
    paddingVertical: Platform.OS === 'ios' ? 6 : 4,
    minHeight: Control.hit,
    maxHeight: MAX_INPUT_HEIGHT + 24,
    backgroundColor: colors.surfaceAlt,
    borderRadius: Radius.xl,
    // Hairline field boundary. Both references draw the composer field as an
    // input boundary (IG: hairline stroke on transparent; Depop: hairline on
    // white) — the stroke grammar reserves a visible outline for input
    // boundaries, and a fill alone reads as a bubble that happens to sit at
    // the bottom rather than a field you type into.
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    justifyContent: 'center' },
  input: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.body.letterSpacing,
    lineHeight: TypographyV2.body.lineHeight,
    padding: 0,
    margin: 0,
    paddingTop: Platform.OS === 'ios' ? 4 : 6,
    paddingBottom: Platform.OS === 'ios' ? 4 : 6,
    maxHeight: MAX_INPUT_HEIGHT },
  sendBtn: {
    width: Control.hit,
    height: Control.hit,
    borderRadius: Radius.full,
    backgroundColor: colors.surfaceAlt,
    justifyContent: 'center',
    alignItems: 'center',
    alignSelf: 'flex-end' },
  sendBtnActive: {
    backgroundColor: colors.brand } });
