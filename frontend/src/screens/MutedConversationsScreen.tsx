import React, { useCallback, useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { ChromeGeometry, Space} from '../theme/designTokens';
import { FlagshipScreen, FlagshipHeader, FlagshipState } from '../components/flagship';
import { EmptyState } from '../components/EmptyState';
import { ConversationManagementRowSkeleton } from '../components/chat/ConversationManagementRowSkeleton';
import { ConversationManagementRow } from '../components/chat/ConversationManagementRow';
import type { Conversation } from '../domain';
import { useToast } from '../context/ToastContext';
import { useConversationManagementData } from '../hooks/useConversationManagementData';
import { useAppTranslation } from '../i18n/useAppTranslation';

type NavT = NativeStackNavigationProp<RootStackParamList>;

export default function MutedConversationsScreen() {
  const navigation = useNavigation<NavT>();
  const { show } = useToast();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');
  const conversations = useStore((s) => s.conversations);
  const mutedIds = useStore((s) => s.mutedConversationIds);
  const toggleMuted = useStore((s) => s.toggleMutedConversation);
  const currentUser = useStore((s) => s.currentUser);
  const { ready, loadError, retry } = useConversationManagementData();

  const mutedConversations = useMemo(() => {
    return conversations.filter((c) => mutedIds.includes(c.id));
  }, [conversations, mutedIds]);

  const styles = useMemo(() => createStyles(colors), [colors]);

  // toggleMutedConversation is optimistic with server rollback: the row
  // leaves the list immediately and returns with an error toast if the
  // unmute DELETE fails.
  const handleUnmute = useCallback(
    (id: string) => {
      toggleMuted(id).catch(() => {
        show(t('muted.unmuteError'), 'error');
      });
    },
    [toggleMuted, show, t]
  );

  const renderItem = useCallback(
    ({ item: convo, index }: { item: Conversation; index: number }) => (
      <ConversationManagementRow
        conversation={convo}
        currentUserId={currentUser?.id}
        onOpen={() => navigation.navigate('Chat', { conversationId: convo.id })}
        actionIcon="notifications-outline"
        actionLabel={t('muted.unmute')}
        onAction={() => handleUnmute(convo.id)}
        isLast={index === mutedConversations.length - 1}
      />
    ),
    [navigation, currentUser, handleUnmute, mutedConversations, t]
  );

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={t('muted.title')}
          subtitle={t('muted.subtitle')}
          onBack={() => navigation.goBack()}
        />
      }
    >
      {!ready ? (
        <View style={styles.skeletonWrap}>
          <ConversationManagementRowSkeleton count={5} />
        </View>
      ) : loadError && mutedConversations.length === 0 ? (
        <FlagshipState
          variant="error"
          title={t('muted.loadError')}
          subtitle={t('muted.loadErrorSubtitle')}
          actionLabel={t('common.retry')}
          onAction={retry}
        />
      ) : mutedConversations.length === 0 ? (
        <EmptyState
          icon="notifications-off-outline"
          title={t('muted.noMuted')}
          subtitle={t('muted.noMutedSubtitle')}
        />
      ) : (
        <FlashList
          data={mutedConversations}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
        />
      )}
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    skeletonWrap: {
      paddingTop: Space.sm,
    },
    listContent: {
      paddingBottom: ChromeGeometry.screenBottomInset,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
  });
}
