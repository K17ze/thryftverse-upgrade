import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  Pressable,
  TextInput,
} from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { HitSlop, Radius, Space, AvatarSize } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { Caption, BodyEmphasis } from '../ui/Text';
import { CachedImage } from '../CachedImage';
import { colorForId, initialsFromName } from '../../utils/avatarColor';
import { useStore } from '../../store/useStore';
import { messageHitsMutedWords } from '../../utils/mutedWords';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { Conversation } from '../../domain';
import { BottomSheet } from '../BottomSheet';
import { IconSize } from '../../theme/iconTokens';

interface ForwardSheetProps {
  visible: boolean;
  conversations: Conversation[];
  currentConversationId?: string;
  onForward: (conversationId: string) => void;
  onClose: () => void;
}

/**
 * ForwardSheet — WhatsApp/Telegram-style conversation picker for forwarding
 * a message. Shows a searchable list of recent conversations, excluding the
 * current one. Tapping a conversation forwards the message and dismisses.
 *
 * Visual language:
 * - Bottom sheet with grab handle, title, and search field
 * - Flat list of conversations with avatar, name, last message preview
 * - Search filters by title and last message
 * - No multi-select — WhatsApp forwards to one conversation at a time
 */
export function ForwardSheet({
  visible,
  conversations,
  currentConversationId,
  onForward,
  onClose,
}: ForwardSheetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');
  const currentUserId = useStore((s) => s.currentUser?.id);
  // Wave 98 — the fold covers every preview surface, including this picker's
  // destination rows: a muted-word hit previews the neutral line.
  const mutedWords = useStore((s) => s.mutedWords);
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [query, setQuery] = useState('');

  React.useEffect(() => {
    if (visible) setQuery('');
  }, [visible]);

  const filteredConversations = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return conversations
      .filter((c) => c.id !== currentConversationId)
      .filter((c) => {
        if (!normalized) return true;
        const title = c.title ?? c.lastMessage ?? '';
        return title.toLowerCase().includes(normalized);
      })
      .sort((a, b) => b.lastMessageTime.localeCompare(a.lastMessageTime))
      .slice(0, 50);
  }, [conversations, currentConversationId, query]);

  const handleSelect = (conversationId: string) => {
    onForward(conversationId);
    onClose();
  };

  return (
    <BottomSheet visible={visible} onDismiss={onClose} snapPoint={0.8} scrollable={false}>
          <View style={styles.content}>

          <View style={styles.header}>
            <BodyEmphasis color={colors.textPrimary} style={styles.title}>
              {t('forwardSheet.title')}
            </BodyEmphasis>
            <AnimatedPressable
              onPress={onClose}
              activeOpacity={0.7}
              scaleValue={0.97}
              hitSlop={{ top: HitSlop.around(IconSize.compact), bottom: HitSlop.around(IconSize.compact), left: HitSlop.around(IconSize.compact), right: HitSlop.around(IconSize.compact) }}
              accessibilityRole="button"
              accessibilityLabel={t('forwardSheet.closeA11y')}
            >
              <Text style={styles.closeText}>{t('common.cancel')}</Text>
            </AnimatedPressable>
          </View>

          <View style={styles.searchWrap}>
            <TextInput
              style={styles.searchInput}
              placeholder={t('forwardSheet.searchPlaceholder')}
              placeholderTextColor={colors.textMuted}
              value={query}
              onChangeText={setQuery}
              autoCorrect={false}
              autoCapitalize="none"
            />
          </View>

          <FlatList
            data={filteredConversations}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => {
              const title = item.title ?? t('common.conversationFallback');
              const initials = initialsFromName(title);
              // Same seed grammar as inbox rows and the thread top bar:
              // groups by conversation id, DMs by counterparty user id —
              // so one identity reads one color everywhere.
              const counterpartyId = item.type === 'group'
                ? null
                : item.participantIds?.find((id) => id !== 'me' && id !== currentUserId) ?? null;
              const avatarColor = colorForId(counterpartyId ?? item.id);
              return (
                <Pressable
                  onPress={() => handleSelect(item.id)}
                  style={styles.convRow}
                  accessibilityRole="button"
                  accessibilityLabel={t('forwardSheet.toA11y', { name: title })}
                >
                  {item.avatar ? (
                    <CachedImage uri={item.avatar} style={styles.avatar} />
                  ) : (
                    <View style={[styles.avatarFallback, { backgroundColor: avatarColor }]}>
                      <Text style={styles.avatarInitials}>{initials}</Text>
                    </View>
                  )}
                  <View style={styles.convInfo}>
                    <BodyEmphasis color={colors.textPrimary} numberOfLines={1}>
                      {title}
                    </BodyEmphasis>
                    <Caption color={colors.textMuted} numberOfLines={1}>
                      {messageHitsMutedWords(item.lastMessage, mutedWords)
                        ? t('mutedWords.previewHidden')
                        : item.lastMessage ?? ''}
                    </Caption>
                  </View>
                </Pressable>
              );
            }}
            ItemSeparatorComponent={() => <View style={styles.rowSeparator} />}
            ListEmptyComponent={
              <View style={styles.emptyState}>
                <Caption color={colors.textMuted}>{t('inbox.noMatches')}</Caption>
              </View>
            }
            style={styles.list}
            contentContainerStyle={styles.listContent}
          />
          </View>
    </BottomSheet>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    content: {
      paddingHorizontal: Space.mdLg,
      paddingBottom: Space.xl + 14,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: Space.sm,
    },
    title: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
    },
    closeText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.brand,
    },
    searchWrap: {
      backgroundColor: colors.surfaceAlt,
      borderRadius: Radius.lg,
      paddingHorizontal: Space.md,
      marginBottom: Space.sm,
    },
    searchInput: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary,
      paddingVertical: Space.smPlus,
    },
    list: {
      maxHeight: 400,
    },
    listContent: {
      paddingBottom: Space.sm,
    },
    convRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.smMd,
      paddingVertical: Space.smPlus,
      paddingHorizontal: Space.xs,
    },
    avatar: {
      width: AvatarSize.thread,
      height: AvatarSize.thread,
      borderRadius: Radius.full,
    },
    avatarFallback: {
      width: AvatarSize.thread,
      height: AvatarSize.thread,
      borderRadius: Radius.full,
      justifyContent: 'center',
      alignItems: 'center',
    },
    avatarInitials: {
      // Sibling grammar (ConnectionListScreen, PublicProfileConnectionsSheet):
      // avatar initials take the bodyStrong role pair, not a per-surface size.
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textInverse,
    },
    convInfo: {
      flex: 1,
      gap: Space.xxs,
    },
    rowSeparator: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.border,
      marginLeft: Space.xxl + Space.smMd,
    },
    emptyState: {
      paddingVertical: Space.xl,
      alignItems: 'center',
    },
  });
