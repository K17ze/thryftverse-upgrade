import React, { useMemo } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { BottomSheet } from '../BottomSheet';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Space, Radius, Stroke, FontFamily } from '../../theme/designTokens';
import { SheetChrome } from '../../theme/sheetChrome';
import { TypographyV2 } from '../../theme/typography.v2';
import { describeChatSenderName } from '../../utils/chatSenderName';
import type { MessageReaction } from '../../domain';

/**
 * Who reacted to a message — the group-chat half of the reaction chips.
 *
 * In a 1:1 thread the reactor is always the counterparty, so a names sheet
 * would be ceremony; this surface exists only where "who" is informative.
 * The reactor set is `userIds` on each reaction (the server's row set, kept
 * current by the realtime handler); the names resolve from the conversation's
 * own member map — never from a fetch, so there is no loading state to
 * invent. A reactor the record cannot name gets the family's honest identity
 * word (`describeChatSenderName`), never a fabricated one, and the count is
 * the reactor set's length — the sheet never claims more people than it
 * names.
 */
interface MessageReactionsSheetProps {
  visible: boolean;
  onClose: () => void;
  /** The message's reactions — userIds are the reactor set named here. */
  reactions: MessageReaction[];
  currentUserId?: string;
  /** sender-id → display name — the conversation's own member map. */
  userLookup: ReadonlyMap<string, string>;
}

export function MessageReactionsSheet({
  visible,
  onClose,
  reactions,
  currentUserId,
  userLookup,
}: MessageReactionsSheetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');
  const styles = useMemo(() => createStyles(colors), [colors]);

  const rows = useMemo(
    () =>
      reactions.map((reaction) => {
        const names = reaction.userIds.map((userId) =>
          // The reader is never a stranger in their own reaction list —
          // "You" first (the family's self word in member and shared-media
          // lists), then the record's name, then the honest identity word
          // for a person it cannot name.
          userId === currentUserId
            ? t('messaging:common.you')
            : describeChatSenderName(t, {
                senderId: userId,
                currentUserId,
                names: userLookup,
              }),
        );
        return {
          emoji: reaction.emoji,
          count: reaction.count ?? reaction.userIds.length,
          names,
        };
      }),
    [reactions, t, currentUserId, userLookup],
  );

  return (
    <BottomSheet
      visible={visible}
      onDismiss={onClose}
      snapPoint={0.4}
      header={
        <View style={styles.header}>
          <Text style={styles.title}>{t('conversation.reactionsTitle')}</Text>
          <Pressable
            onPress={onClose}
            style={styles.closeButton}
            accessibilityRole="button"
            accessibilityLabel={t('common:buttons.close')}
            // The 44×44 box IS the target (HitSlop.floor) — a stated "no
            // compensation needed here" per the hit-area derivation grammar.
            hitSlop={0}
          >
            <AppIcon concept="close" size="sm" color="textPrimary" decorative />
          </Pressable>
        </View>
      }
    >
      <View style={styles.list}>
        {rows.map((row) => (
          <View
            key={row.emoji}
            accessible
            accessibilityLabel={t('conversation.reactorsA11y', {
              emoji: row.emoji,
              names: row.names.join(', '),
            })}
            style={styles.row}
          >
            <View style={styles.reactionLine}>
              <Text style={styles.emoji}>{row.emoji}</Text>
              {row.count > 1 ? <Text style={styles.count}>{row.count}</Text> : null}
            </View>
            <Text style={styles.names}>{row.names.join(', ')}</Text>
          </View>
        ))}
      </View>
    </BottomSheet>
  );
}

const createStyles = (colors: ReturnType<typeof useAppTheme>['colors']) =>
  StyleSheet.create({
    header: {
      // A sheet header, so the sheet authority owns its height — the same
      // one ReferencedMessageContextSheet and DocumentReviewSheet state.
      minHeight: SheetChrome.header.minHeight,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    title: {
      color: colors.textPrimary,
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: FontFamily.semibold,
    },
    closeButton: {
      width: 44,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
    },
    list: {
      paddingVertical: Space.sm,
    },
    row: {
      paddingVertical: Space.sm,
      gap: Space.xxsXs,
    },
    reactionLine: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
    },
    emoji: {
      fontSize: TypographyV2.body.size,
    },
    count: {
      color: colors.textMuted,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
    },
    names: {
      color: colors.textSecondary,
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
    },
  });