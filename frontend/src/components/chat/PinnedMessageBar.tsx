import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Radius, Space } from '../../theme/designTokens';
import { IconSize } from '../../theme/iconTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AppIcon } from '../common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface PinnedMessageBarProps {
  senderLabel: string;
  text: string;
  /** Number of additional pinned messages beyond the one shown. */
  additionalCount?: number;
  onPress?: () => void;
}

/**
 * PinnedMessageBar — shows the most recent pinned message at the top of
 * the chat, above the message list. Matches the WhatsApp/Telegram pattern
 * where pinned messages are visible without scrolling and tappable to
 * scroll to the full message.
 *
 * Visual language:
 * - Subtle surface with a pin icon on the left
 * - Sender label + truncated message text (1 line)
 * - If multiple pinned messages, shows "X more" count
 * - Tapping scrolls to the pinned message; no dismiss (admins unpin from
 *   the message context menu)
 */
export function PinnedMessageBar({
  senderLabel,
  text,
  additionalCount = 0,
  onPress,
}: PinnedMessageBarProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  return (
    <Pressable
      onPress={onPress}
      style={styles.container}
      accessibilityRole="button"
      accessibilityLabel={t('conversation.pinnedMessageA11y', { name: senderLabel })}
      accessibilityHint={text}
    >
      {/* The pin glyph alone names the bar's state. It used to sit in a 28pt
          brandSubtle circle — containment around an icon that already reads
          as a pin is decorative chrome (AGENTS.md §4); the glyph is the
          label. */}
      <AppIcon name="pin" size={IconSize.sm} color={colors.brand} decorative />
      <View style={styles.content}>
        <Text style={styles.senderLabel} numberOfLines={1}>
          {senderLabel}
        </Text>
        <Text style={styles.text} numberOfLines={1}>
          {text}
        </Text>
      </View>
      {additionalCount > 0 ? (
        <View style={styles.countBadge}>
          <Text style={styles.countText}>+{additionalCount}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      backgroundColor: colors.surfaceAlt,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    content: {
      flex: 1,
      gap: 0,
    },
    // Sender name in normal case, meta weight — the pinned message is a
    // quiet banner, not a second header. The uppercase brand caption it
    // replaces labeled an object the pin glyph and the text already named.
    senderLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      lineHeight: TypographyV2.meta.lineHeight,
    },
    text: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textSecondary,
      lineHeight: TypographyV2.body.lineHeight,
    },
    // The extra-count is metadata, not a call to action: surface tone, not a
    // brand-fill badge competing with the thread's primary actions.
    countBadge: {
      backgroundColor: colors.surfaceAlt,
      borderRadius: Radius.full,
      paddingHorizontal: Space.xsSm,
      paddingVertical: Space.xxs,
      minWidth: 24,
      alignItems: 'center',
    },
    countText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
    },
  });
