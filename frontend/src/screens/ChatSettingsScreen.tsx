import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { SettingsSection } from '../components/settings/SettingsSection';
import { SettingsRow } from '../components/settings/SettingsRow';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { BottomSheetPicker } from '../components/BottomSheetPicker';
import { useAppTranslation } from '../i18n/useAppTranslation';

type Props = NativeStackScreenProps<RootStackParamList, 'ChatSettings'>;
type AllowFrom = 'everyone' | 'following' | 'nobody';

export default function ChatSettingsScreen({ navigation }: Props) {
  const { show } = useToast();
  const { t } = useAppTranslation('messaging');
  const mutedIds = useStore((s) => s.mutedConversationIds);
  const archivedIds = useStore((s) => s.archivedConversationIds);
  const readReceipts = useStore((s) => s.readReceiptsEnabled);
  const setReadReceipts = useStore((s) => s.setReadReceiptsEnabled);
  const allowFrom = useStore((s) => s.allowMessagesFrom);
  const setAllowFrom = useStore((s) => s.setAllowMessagesFrom);
  const blockedCount = useStore((s) => s.blockedUsers.length);
  const restrictedCount = useStore((s) => s.restrictedUsers.length);
  const offersInChat = useStore((s) => s.offersInChatEnabled);
  const setOffersInChat = useStore((s) => s.setOffersInChatEnabled);
  const orderUpdatesInChat = useStore((s) => s.orderUpdatesInChatEnabled);
  const setOrderUpdatesInChat = useStore((s) => s.setOrderUpdatesInChatEnabled);
  const customAgents = useStore((s) => s.customBots);
  const messageRequests = useStore((s) => s.messageRequests);

  const [showAllowSheet, setShowAllowSheet] = useState(false);
  // Toggles render the locally persisted values immediately, but the server
  // is authoritative — mark them syncing until the hydrate settles so an
  // overwrite can't read as a user-initiated change.
  const [prefsSyncing, setPrefsSyncing] = useState(true);
  useEffect(() => {
    let mounted = true;
    useStore
      .getState()
      .hydrateChatPrivacy()
      .finally(() => {
        if (mounted) setPrefsSyncing(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const mutedCount = mutedIds.length;
  const archivedCount = archivedIds.length;
  const publishedAgentCount = customAgents.filter((agent) => !agent.isDraft && !agent.isDisabled).length;

  const countLabel = (count: number) => (count === 0 ? t('chatSettings.none') : String(count));

  const allowLabel: Record<AllowFrom, string> = {
    everyone: t('chatSettings.allow.everyone'),
    following: t('chatSettings.allow.following'),
    nobody: t('chatSettings.allow.nobody'),
  };
  const allowOptions = [allowLabel.everyone, allowLabel.following, allowLabel.nobody];

  const handleAllowSelect = (value: string) => {
    const key: AllowFrom =
      value === allowLabel.everyone ? 'everyone' : value === allowLabel.following ? 'following' : 'nobody';
    setAllowFrom(key).catch(() => {
      show(t('chatSettings.saveError'), 'error');
    });
    setShowAllowSheet(false);
  };

  const handleToggle = (apply: (v: boolean) => Promise<void>) => (v: boolean) => {
    apply(v).catch(() => {
      // The optimistic value already snapped back in the store — the toast
      // is the explanation for why it moved without a second tap.
      show(t('chatSettings.saveError'), 'error');
    });
  };

  return (
    <View style={{ flex: 1 }}>
    <FlagshipScreen header={<FlagshipHeader title={t('chatSettings.title')} onBack={() => navigation.goBack()} />}>
      <SettingsSection title={t('chatSettings.sections.messaging')}>
        <SettingsRow
          icon="chatbubble-outline"
          title={t('chatSettings.rows.whoCanMessage')}
          value={allowLabel[allowFrom]}
          onPress={() => setShowAllowSheet(true)}
          isFirst
        />
        <SettingsRow
          title={t('chatSettings.rows.readReceipts')}
          subtitle={t('chatSettings.rows.readReceiptsSub')}
          toggleValue={readReceipts}
          onToggle={handleToggle(setReadReceipts)}
          syncing={prefsSyncing}
        />
        <SettingsRow
          icon="notifications-off-outline"
          title={t('chatSettings.rows.muted')}
          value={countLabel(mutedCount)}
          onPress={() => navigation.navigate('MutedConversations')}
        />
        <SettingsRow
          icon="chatbox-outline"
          title={t('chatSettings.rows.mutedWords')}
          subtitle={t('chatSettings.rows.mutedWordsSub')}
          onPress={() => navigation.navigate('MutedWords')}
        />
        <SettingsRow
          icon="archive-outline"
          title={t('chatSettings.rows.archived')}
          value={countLabel(archivedCount)}
          onPress={() => navigation.navigate('ArchivedConversations')}
        />
        <SettingsRow
          icon="eye-off-outline"
          title={t('chatSettings.rows.restricted')}
          value={countLabel(restrictedCount)}
          onPress={() => navigation.navigate('RestrictedAccounts')}
        />
        <SettingsRow
          icon="ban-outline"
          title={t('chatSettings.rows.blocked')}
          value={countLabel(blockedCount)}
          onPress={() => navigation.navigate('BlockedUsers')}
          isLast
        />
      </SettingsSection>

      <SettingsSection title={t('chatSettings.sections.agents')} noCard>
        <SettingsRow
          title={t('chatSettings.rows.yourAgents')}
          subtitle={
            publishedAgentCount > 0
              ? t('chatSettings.rows.yourAgentsPublished', { count: publishedAgentCount })
              : t('chatSettings.rows.yourAgentsSub')
          }
          onPress={() => navigation.navigate('CustomBots')}
          isFirst
        />
        <SettingsRow
          title={t('chatSettings.rows.agentLibrary')}
          subtitle={t('chatSettings.rows.agentLibrarySub')}
          onPress={() => navigation.navigate('BotDirectory')}
          isLast
        />
      </SettingsSection>

      <SettingsSection title={t('chatSettings.sections.marketplace')} noCard>
        <SettingsRow
          title={t('chatSettings.rows.offersInChat')}
          subtitle={t('chatSettings.rows.offersInChatSub')}
          toggleValue={offersInChat}
          onToggle={handleToggle(setOffersInChat)}
          syncing={prefsSyncing}
          isFirst
        />
        <SettingsRow
          title={t('chatSettings.rows.orderUpdates')}
          subtitle={t('chatSettings.rows.orderUpdatesSub')}
          toggleValue={orderUpdatesInChat}
          onToggle={handleToggle(setOrderUpdatesInChat)}
          syncing={prefsSyncing}
        />
        <SettingsRow
          title={t('chatSettings.rows.safetyNotes')}
          subtitle={t('chatSettings.rows.safetyNotesSub')}
          onPress={() => navigation.navigate('HelpSupport')}
          isLast
        />
      </SettingsSection>

      <SettingsSection title={t('chatSettings.sections.requests')} noCard>
        <SettingsRow
          title={t('chatSettings.rows.pendingRequests')}
          subtitle={
            messageRequests.length > 0
              ? t('chatSettings.rows.pendingRequestsCount', { count: messageRequests.length })
              : t('chatSettings.rows.pendingRequestsNone')
          }
          // Always navigate — MessageRequests renders its own empty state,
          // so gating on count would make the row a dead end when it is 0.
          onPress={() => navigation.navigate('MessageRequests')}
          isFirst
          isLast
        />
      </SettingsSection>

      <SettingsSection title={t('chatSettings.sections.quickReplies')} noCard>
        <SettingsRow
          title={t('chatSettings.rows.manageQuickReplies')}
          subtitle={t('chatSettings.rows.manageQuickRepliesSub')}
          onPress={() => navigation.navigate('ManageQuickReplies', { role: 'buyer' })}
          isFirst
          isLast
        />
      </SettingsSection>

      <SettingsSection title={t('chatSettings.sections.notifications')} noCard>
        <SettingsRow
          title={t('chatSettings.rows.chatNotifications')}
          subtitle={t('chatSettings.rows.chatNotificationsSub')}
          onPress={() => navigation.navigate('NotificationPreferences')}
          isFirst
          isLast
        />
      </SettingsSection>
    </FlagshipScreen>

      {/* BottomSheetPickers MUST be rendered OUTSIDE FlagshipScreen's
          ScrollView. When inside the ScrollView, absoluteFill fills the
          scrollable content container — not the screen viewport — so the
          sheet renders below the fold and is invisible to the user. */}
      <BottomSheetPicker
        visible={showAllowSheet}
        onClose={() => setShowAllowSheet(false)}
        title={t('chatSettings.rows.whoCanMessage')}
        options={allowOptions}
        selectedValue={allowLabel[allowFrom]}
        onSelect={handleAllowSelect}
      />
    </View>
  );
}
