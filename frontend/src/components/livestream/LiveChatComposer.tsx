/**
 * LiveChatComposer — the chat input row pinned at the bottom of the live
 * surface: hairline-underlined field + send hit area. Two colour surfaces:
 * the viewer's dark stage overlay ('scrim', default) and the host console's
 * standard screen canvas ('canvas').
 */

import React, { useMemo } from 'react';
import { View, Text, StyleSheet, TextInput } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Control, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface LiveChatComposerProps {
  value: string;
  onChangeText: (text: string) => void;
  onSend: () => void;
  /** Host muted this viewer (live.viewer.muted) — the server rejects their
   *  sends, so the composer disables honestly instead of failing on send. */
  muted?: boolean;
  /**
   * Colour surface the composer sits on. 'scrim' (default) is the dark
   * video overlay of the viewer stage; 'canvas' is the standard screen
   * canvas — the host console uses it so the field and send glyph read on
   * the light surface instead of borrowing the scrim palette.
   */
  surface?: 'scrim' | 'canvas';
  /** Placeholder override — defaults to the viewer chat placeholder. */
  placeholder?: string;
  /**
   * Viewer reaction affordance — a trailing heart hit area carrying the
   * session like aggregate. Omitted entirely when undefined (the host
   * console has no like action). Same transparent hit-target grammar as
   * the send control; the count is hidden while zero (honest absence).
   */
  onLike?: () => void;
  likeCount?: number;
}

export function LiveChatComposer({
  value,
  onChangeText,
  onSend,
  muted = false,
  surface = 'scrim',
  placeholder,
  onLike,
  likeCount }: LiveChatComposerProps) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('liveStreamViewer');
  const onCanvas = surface === 'canvas';

  return (
    <View style={[styles.composerRow, { paddingBottom: insets.bottom || Space.sm }]}>
      <TextInput
        style={[
          styles.composerInput,
          {
            color: onCanvas ? colors.textPrimary : colors.scrimTextPrimary,
            borderColor: onCanvas ? colors.border : colors.scrimTextTertiary },
          muted && { opacity: 0.5 },
        ]}
        placeholder={muted ? t('chat.mutedPlaceholder') : (placeholder ?? t('chat.placeholder'))}
        placeholderTextColor={onCanvas ? colors.textMuted : colors.scrimTextSecondary}
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={onSend}
        returnKeyType="send"
        editable={!muted}
        accessibilityLabel={t('a11y.chatInput')}
        accessibilityState={{ disabled: muted }}
      />
      <AnimatedPressable
        onPress={onSend}
        disabled={muted || !value.trim()}
        style={[styles.iconHit, (muted || !value.trim()) && { opacity: 0.4 }]}
        hapticFeedback="light"
        accessibilityRole="button"
        accessibilityLabel={t('a11y.sendMessage')}
        accessibilityState={{ disabled: muted }}
      >
        <AppIcon
          name="send"
          size={IconSize.md}
          color={onCanvas ? 'textPrimary' : 'scrimTextPrimary'}
          accessible={false}
        />
      </AnimatedPressable>
      {onLike ? (
        <AnimatedPressable
          onPress={onLike}
          style={styles.iconHit}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel={
            typeof likeCount === 'number' && likeCount > 0
              ? t('a11y.likeStreamCount', { count: likeCount })
              : t('a11y.likeStream')
          }
        >
          <AppIcon
            name="heart"
            size={IconSize.md}
            color={onCanvas ? 'textPrimary' : 'scrimTextPrimary'}
            accessible={false}
          />
          {typeof likeCount === 'number' && likeCount > 0 ? (
            <Text style={[styles.likeCount, { color: onCanvas ? colors.textMuted : colors.scrimTextSecondary }]}>
              {likeCount}
            </Text>
          ) : null}
        </AnimatedPressable>
      ) : null}
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  composerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.md,
    paddingTop: Space.xs },
  composerInput: {
    flex: 1,
    minHeight: Control.row,
    paddingHorizontal: Space.sm,
    borderBottomWidth: Stroke.standard,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  iconHit: {
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center' },
  likeCount: {
    fontSize: TypographyV2.meta.size - 2,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'] } });
