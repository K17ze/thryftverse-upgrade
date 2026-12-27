import React, { useMemo, useState, useEffect, useCallback } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, Modal, TextInput, KeyboardAvoidingView, Platform } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AppIcon } from '../components/common/AppIcon';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { useBackendData } from '../context/BackendDataContext';
import { searchUsers, UserSearchResult } from '../services/profileApi';
import { createDmConversationOnApi, createGroupConversationOnApi, deployBotToConversationOnApi, joinGroupByInviteOnApi } from '../services/chatApi';
import { parseApiError } from '../lib/apiClient';
import type { ChatAgent } from '../services/chatAgentsApi';
import { ChatAgentPicker } from '../components/chat/ChatAgentPicker';
import { useAIPreferenceEnabled } from '../hooks/useAIPreferences';
import { useAppTheme } from '../theme/ThemeContext';
import { Space, Radius, Control, Stroke} from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { useHaptic } from '../hooks/useHaptic';
import { CachedImage } from '../components/CachedImage';
import { AppSearchBar } from '../components/ui/AppSearchBar';
import { Caption, BodyEmphasis, Meta } from '../components/ui/Text';
import { EmptyState } from '../components/EmptyState';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { useAppTranslation } from '../i18n/useAppTranslation';

type Props = NativeStackScreenProps<RootStackParamList, 'NewMessage'>;

interface ContactItem {
  userId: string;
  name: string;
  avatar?: string;
  conversationId?: string;
  listingTitle?: string;
  listingId?: string;
  isExisting?: boolean;
}

export default function NewMessageScreen({ navigation, route }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');

  const styles = useMemo(() => StyleSheet.create({
    searchWrap: {
      paddingHorizontal: Space.md,
      paddingTop: Space.sm,
      paddingBottom: Space.sm },
    searchBar: {
      backgroundColor: colors.surfaceAlt,
      borderRadius: Radius.full,
      minHeight: Control.row },
    quickActions: {
      paddingHorizontal: Space.md,
      paddingBottom: Space.md },
    quickActionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      minHeight: 64,
      paddingVertical: Space.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle },
    quickActionIcon: {
      width: Control.hit,
      height: Control.hit,
      justifyContent: 'center',
      alignItems: 'center' },
    quickActionBody: {
      flex: 1,
      gap: Space.xs / 4 },
    quickActionBadge: {
      minWidth: Space.smMd,
      height: Space.smMd,
      borderRadius: Radius.lg,
      backgroundColor: colors.brand,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: Space.xsSm },
    quickActionBadgeText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textInverse },
    searchingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm },
    sectionLabelWrap: {
      paddingHorizontal: Space.md,
      paddingBottom: Space.xs },
    listContent: {
      paddingHorizontal: Space.md,
      paddingBottom: Space.xxl },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm + 6,
      paddingVertical: Space.md,
      paddingHorizontal: Space.md,
      marginHorizontal: -Space.md,
      borderRadius: Radius.lg },
    contactAvatar: {
      width: Space.xl + Space.xl + 4,
      height: Space.xl + Space.xl + 4,
      borderRadius: Radius.full,
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: colors.surfaceAlt,
      overflow: 'hidden' },
    contactAvatarImage: {
      width: Space.xl + Space.xl + 4,
      height: Space.xl + Space.xl + 4,
      borderRadius: Radius.full },
    contactAvatarText: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.screenTitle.fontFamily,
      color: colors.textPrimary },
    rowBody: {
      flex: 1,
      gap: Space.xxs },
    separator: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.border,
      marginHorizontal: -Space.md } }), [colors]);

  const { show } = useToast();
  const haptic = useHaptic();

  const conversations = useStore((state) => state.conversations);
  const upsertConversation = useStore((state) => state.upsertConversation);
  const preselectedUserId = route.params?.preselectedUserId;
  const preselectedDisplayName = route.params?.preselectedDisplayName;
  const currentUser = useStore((state) => state.currentUser);
  const profileMediaOverrides = useStore((state) => state.profileMediaOverrides);
  const messageRequests = useStore((state) => state.messageRequests);
  const { listings } = useBackendData();

  const [searchQuery, setSearchQuery] = useState('');
  const [remoteResults, setRemoteResults] = useState<UserSearchResult[]>([]);
  const [isSearchingRemote, setIsSearchingRemote] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const [searchToken, setSearchToken] = useState(0);
  const [isJoiningGroup, setIsJoiningGroup] = useState(false);
  const [joinModalVisible, setJoinModalVisible] = useState(false);
  const [joinLinkInput, setJoinLinkInput] = useState('');
  const [agentPickerVisible, setAgentPickerVisible] = useState(false);
  // The user's device-local choice for chat agents (@thryftverse/ai_prefs).
  // When off (or the master switch is off), the "Chat with AI assistant" entry
  // and its picker are suppressed — no control leads to a suppressed picker.
  const chatAgentsEnabled = useAIPreferenceEnabled('chatAgents');
  const [isStartingAgentChat, setIsStartingAgentChat] = useState(false);

  // Join a group via invite link. Opens a cross-platform modal with a
  // text input for pasting the invite link. Works on both iOS and Android.
  const handleJoinGroupByLink = useCallback(() => {
    haptic.light();
    setJoinLinkInput('');
    setJoinModalVisible(true);
  }, [haptic]);

  const handleConfirmJoinGroup = useCallback(async () => {
    const link = joinLinkInput.trim();
    if (!link) return;
    setJoinModalVisible(false);
    setIsJoiningGroup(true);
    try {
      const token = link.includes('/join/')
        ? link.split('/join/').pop() ?? link
        : link;
      const result = await joinGroupByInviteOnApi(token);
      upsertConversation(result.conversation);
      show(t('newMessage.joinedGroup'), 'success');
      navigation.navigate('Chat', { conversationId: result.conversation.id });
    } catch (err) {
      show(parseApiError(err, t('newMessage.joinError')).message, 'error');
    } finally {
      setIsJoiningGroup(false);
    }
  }, [joinLinkInput, navigation, show, upsertConversation, t]);

  // Start a direct chat with an AI assistant — the REAL path, not the old
  // demo: create a solo group conversation (the caller becomes its owner),
  // deploy the published bot into it via POST /chat/conversations/:id/bots/:botId/deploy,
  // then open it. Deployed AI bots reply through the backend's enqueueAgentRun
  // pipeline, which fires on every message in the conversation.
  const handleStartAgentChat = useCallback(async (agent: ChatAgent) => {
    haptic.light();
    setIsStartingAgentChat(true);
    try {
      const convo = await createGroupConversationOnApi({
        title: agent.name,
        memberIds: [] });
      await deployBotToConversationOnApi(convo.id, agent.id);
      upsertConversation(convo);
      setAgentPickerVisible(false);
      navigation.navigate('Chat', { conversationId: convo.id });
    } catch (err) {
      show(parseApiError(err, t('newMessage.agentError')).message, 'error');
    } finally {
      setIsStartingAgentChat(false);
    }
  }, [haptic, navigation, show, upsertConversation, t]);

  const recentContacts = useMemo<ContactItem[]>(() => {
    const seen = new Set<string>();
    const items: ContactItem[] = [];

    for (const convo of conversations) {
      if (convo.type === 'group') continue;
      const partnerId = convo.participantIds?.find(
        (id) => id !== 'me' && id !== currentUser?.id
      );
      if (!partnerId || seen.has(partnerId)) continue;
      seen.add(partnerId);
      const name = convo.title ?? t('common.thryftUser');
      const linkedListing = convo.itemId
        ? listings.find((l) => l.id === convo.itemId)
        : undefined;

      items.push({
        userId: partnerId,
        name,
        avatar:
          convo.avatar ?? profileMediaOverrides[partnerId]?.avatar ?? undefined,
        conversationId: convo.id,
        listingTitle: linkedListing?.title,
        listingId: linkedListing?.id,
        isExisting: true });
    }
    return items;
  }, [conversations, currentUser?.id, profileMediaOverrides, listings, t]);

  // ── Remote user search via API ──
  // A failed search is NOT "no users found" — `searchFailed` drives an
  // honest error state with a retry instead of a misleading empty result.
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setRemoteResults([]);
      setIsSearchingRemote(false);
      setSearchFailed(false);
      return;
    }

    setIsSearchingRemote(true);
    let cancelled = false;
    const timer = setTimeout(() => {
      searchUsers(trimmed, 20)
        .then((results) => {
          if (cancelled) return;
          const filtered = results.filter((r) => r.id !== currentUser?.id);
          setRemoteResults(filtered);
          setSearchFailed(false);
        })
        .catch(() => {
          if (cancelled) return;
          setRemoteResults([]);
          setSearchFailed(true);
        })
        .finally(() => {
          if (!cancelled) setIsSearchingRemote(false);
        });
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, currentUser?.id, searchToken]);

  // Merge recent contacts (filtered by query) with remote search results
  const filtered = useMemo(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) return recentContacts;

    const q = trimmed.toLowerCase();
    const localMatches = recentContacts.filter((c) =>
      c.name.toLowerCase().includes(q)
    );
    const localIds = new Set(localMatches.map((c) => c.userId));

    const remoteItems: ContactItem[] = remoteResults
      .filter((r) => !localIds.has(r.id))
      .map((r) => {
        const existing = recentContacts.find((c) => c.userId === r.id);
        return {
          userId: r.id,
          name: r.displayName ?? r.username,
          avatar: r.avatar ?? undefined,
          conversationId: existing?.conversationId,
          isExisting: !!existing };
      });

    return [...localMatches, ...remoteItems];
  }, [recentContacts, searchQuery, remoteResults]);

  React.useEffect(() => {
    if (!preselectedUserId) return;
    const existing = recentContacts.find((c) => c.userId === preselectedUserId);
    if (existing?.conversationId) {
      navigation.navigate('Chat', { conversationId: existing.conversationId, partnerUserId: preselectedUserId });
      return;
    }
    if (preselectedDisplayName) {
      createDmConversationOnApi({ recipientUserId: preselectedUserId })
        .then((conversation) => {
          navigation.navigate('Chat', { conversationId: conversation.id, partnerUserId: preselectedUserId });
        })
        .catch(() => {
          show(t('newMessage.preselectError', { name: preselectedDisplayName }), 'error');
        });
    }
  }, [preselectedUserId, preselectedDisplayName, recentContacts, navigation, show, t]);

  const handlePress = async (contact: ContactItem) => {
    haptic.light();
    if (contact.conversationId) {
      navigation.navigate('Chat', { conversationId: contact.conversationId });
      return;
    }
    try {
      const conversation = await createDmConversationOnApi({
        recipientUserId: contact.userId,
        itemId: contact.listingId });
      navigation.navigate('Chat', { conversationId: conversation.id, partnerUserId: contact.userId });
    } catch {
      show(t('newMessage.startError'), 'error');
    }
  };

  const renderItem = ({ item }: { item: ContactItem }) => (
    <AnimatedPressable
      style={styles.row}
      onPress={() => handlePress(item)}
      activeOpacity={0.85}
      scaleValue={0.98}
      hapticFeedback="light"
      accessibilityLabel={item.isExisting ? t('newMessage.openConversationWith', { name: item.name }) : t('newMessage.noConversationWith', { name: item.name })}
      accessibilityRole="button"
    >
      <View style={styles.contactAvatar}>
        {item.avatar ? (
          <CachedImage uri={item.avatar} style={styles.contactAvatarImage} contentFit="cover" />
        ) : (
          <Text style={styles.contactAvatarText}>
            {item.name.slice(0, 2).toUpperCase()}
          </Text>
        )}
      </View>
      <View style={styles.rowBody}>
        <BodyEmphasis numberOfLines={1}>{item.name}</BodyEmphasis>
        {item.listingTitle ? (
          <Caption color={colors.textMuted} numberOfLines={1}>
            {item.listingTitle}
          </Caption>
        ) : item.isExisting ? (
          <Caption color={colors.textMuted}>{t('newMessage.existingConversation')}</Caption>
        ) : (
          <Caption color={colors.textMuted}>{t('newMessage.noConversationYetSub')}</Caption>
        )}
      </View>
      <AppIcon
        name={item.isExisting ? 'chevron-forward' : 'bag-handle-outline'}
        size="compact"
        color="textMuted"
        decorative
      />
    </AnimatedPressable>
  );

  const hasContacts = filtered.length > 0;
  const isSearching = searchQuery.trim().length > 0;

  return (
    <FlagshipScreen header={<FlagshipHeader title={t('newMessage.title')} onBack={() => navigation.goBack()} />} scrollEnabled={false}>
      <View style={styles.searchWrap}>
        <AppSearchBar
          placeholder={t('newMessage.searchPlaceholder')}
          value={searchQuery}
          onChangeText={setSearchQuery}
          containerStyle={styles.searchBar}
          inputProps={{ autoCapitalize: 'none', autoCorrect: false, accessibilityLabel: t('newMessage.searchA11y') }}
        />
      </View>

      {!isSearching && (
        <View style={styles.quickActions}>
          {/* Start group chat */}
          <AnimatedPressable
            style={styles.quickActionRow}
            onPress={() => navigation.navigate('CreateGroupChat')}
            activeOpacity={0.85}
            scaleValue={0.98}
            hapticFeedback="light"
            accessibilityLabel={t('newMessage.startGroup')}
            accessibilityHint={t('newMessage.startGroupHint')}
            accessibilityRole="button"
          >
            <View style={styles.quickActionIcon}>
              <AppIcon concept="people" size="md" color="brand" decorative />
            </View>
            <View style={styles.quickActionBody}>
              <BodyEmphasis numberOfLines={1}>{t('newMessage.startGroup')}</BodyEmphasis>
              <Caption color={colors.textMuted} numberOfLines={1}>{t('newMessage.startGroupSub')}</Caption>
            </View>
            <AppIcon concept="chevron-right" size="compact" color="textMuted" decorative />
          </AnimatedPressable>

          {/* Join group by invite link */}
          <AnimatedPressable
            style={styles.quickActionRow}
            onPress={handleJoinGroupByLink}
            activeOpacity={0.85}
            scaleValue={0.98}
            hapticFeedback="light"
            accessibilityLabel={t('newMessage.joinByLink')}
            accessibilityHint={t('newMessage.joinByLinkHint')}
            accessibilityRole="button"
          >
            <View style={styles.quickActionIcon}>
              <AppIcon name="link" size="md" color="brand" decorative />
            </View>
            <View style={styles.quickActionBody}>
              <BodyEmphasis numberOfLines={1}>{t('newMessage.joinByLink')}</BodyEmphasis>
              <Caption color={colors.textMuted} numberOfLines={1}>{t('newMessage.joinByLinkSub')}</Caption>
            </View>
            {isJoiningGroup ? (
              <ActivityIndicator size="small" color={colors.brand} />
            ) : (
              <AppIcon concept="chevron-right" size="compact" color="textMuted" decorative />
            )}
          </AnimatedPressable>

          {/* Chat with AI assistant — real deployed bots, not demo agents */}
          {chatAgentsEnabled ? (
          <AnimatedPressable
            style={styles.quickActionRow}
            onPress={() => setAgentPickerVisible(true)}
            activeOpacity={0.85}
            scaleValue={0.98}
            hapticFeedback="light"
            accessibilityLabel={t('newMessage.aiAssistant')}
            accessibilityHint={t('newMessage.aiAssistantHint')}
            accessibilityRole="button"
          >
            <View style={styles.quickActionIcon}>
              <AppIcon name="chatbubbles-outline" size="md" color="brand" decorative />
            </View>
            <View style={styles.quickActionBody}>
              <BodyEmphasis numberOfLines={1}>{t('newMessage.aiAssistant')}</BodyEmphasis>
              <Caption color={colors.textMuted} numberOfLines={1}>{t('newMessage.aiAssistantSub')}</Caption>
            </View>
            {isStartingAgentChat ? (
              <ActivityIndicator size="small" color={colors.brand} />
            ) : (
              <AppIcon concept="chevron-right" size="compact" color="textMuted" decorative />
            )}
          </AnimatedPressable>
          ) : null}

          {/* Message requests (only if there are any) */}
          {messageRequests.length > 0 && (
            <AnimatedPressable
              style={styles.quickActionRow}
              onPress={() => navigation.navigate('MessageRequests')}
              activeOpacity={0.85}
              scaleValue={0.98}
              hapticFeedback="light"
              accessibilityLabel={t('newMessage.requestsA11y', { count: messageRequests.length })}
              accessibilityRole="button"
            >
              <View style={styles.quickActionIcon}>
                <AppIcon name="mailUnread" size="md" color="textSecondary" decorative />
              </View>
              <View style={styles.quickActionBody}>
                <BodyEmphasis numberOfLines={1}>{t('newMessage.requests')}</BodyEmphasis>
                <Caption color={colors.textMuted} numberOfLines={1}>{t('newMessage.requestsPending', { count: messageRequests.length })}</Caption>
              </View>
              <View style={styles.quickActionBadge}>
                <Text style={styles.quickActionBadgeText}>{messageRequests.length}</Text>
              </View>
              <AppIcon concept="chevron-right" size="compact" color="textMuted" decorative />
            </AnimatedPressable>
          )}
        </View>
      )}

      {/* Search loading indicator */}
      {isSearching && isSearchingRemote && (
        <View style={styles.searchingRow}>
          <ActivityIndicator size="small" color={colors.brand} />
          <Caption color={colors.textMuted}>{t('newMessage.searching')}</Caption>
        </View>
      )}

      {hasContacts ? (
        <View style={{ flex: 1 }}>
          {!isSearching && (
            <View style={styles.sectionLabelWrap}>
              <Meta color={colors.textMuted}>{t('newMessage.recentContacts')}</Meta>
            </View>
          )}
          {isSearching && !isSearchingRemote && filtered.length === 0 ? (
            searchFailed ? (
              <EmptyState
                icon="cloud-offline-outline"
                title={t('newMessage.searchError')}
                subtitle={t('newMessage.searchErrorSubtitle')}
                ctaLabel={t('common.retry')}
                onCtaPress={() => setSearchToken((n) => n + 1)}
              />
            ) : (
              <EmptyState
                icon="search-outline"
                title={t('newMessage.noUsers')}
                subtitle={t('newMessage.noUsersSubtitle')}
                ctaLabel={t('newMessage.browseListings')}
                onCtaPress={() => navigation.navigate('Browse', { categoryId: 'all', title: 'Browse' })}
              />
            )
          ) : (
            <FlashList
              data={filtered}
              keyExtractor={(c) => c.userId}
              renderItem={renderItem}
              contentContainerStyle={styles.listContent}
              showsVerticalScrollIndicator={false}
              ItemSeparatorComponent={() => <View style={styles.separator} />}
            />
          )}
        </View>
      ) : (
        !isSearching ? (
          <EmptyState
            icon="people-outline"
            title={t('newMessage.noRecent')}
            subtitle={t('newMessage.noRecentSubtitle')}
            ctaLabel={t('newMessage.startGroup')}
            onCtaPress={() => navigation.navigate('CreateGroupChat')}
          />
        ) : !isSearchingRemote ? (
          searchFailed ? (
            <EmptyState
              icon="cloud-offline-outline"
              title={t('newMessage.searchError')}
              subtitle={t('newMessage.searchErrorSubtitle')}
              ctaLabel={t('common.retry')}
              onCtaPress={() => setSearchToken((n) => n + 1)}
            />
          ) : (
            <EmptyState
              icon="search-outline"
              title={t('newMessage.noUsers')}
              subtitle={t('newMessage.noUsersSubtitle')}
              ctaLabel={t('newMessage.browseListings')}
              onCtaPress={() => navigation.navigate('Browse', { categoryId: 'all', title: 'Browse' })}
            />
          )
        ) : null
      )}

      {/* AI Agent Picker — real published bots; picking one creates a solo
          group conversation and deploys the bot into it. */}
      <ChatAgentPicker
        visible={agentPickerVisible && chatAgentsEnabled}
        onClose={() => setAgentPickerVisible(false)}
        onDeploy={(agent) => { void handleStartAgentChat(agent); }}
      />

      {/* Join-by-link modal — cross-platform (iOS + Android) */}
      <Modal
        visible={joinModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setJoinModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.select({ ios: 'padding', android: undefined })}
          style={[joinStyles.overlay, { backgroundColor: colors.overlay }]}
        >
          <View style={[joinStyles.sheet, { backgroundColor: colors.surface }]}>
            <Text style={[joinStyles.title, { color: colors.textPrimary }]}>
              {t('newMessage.joinGroupTitle')}
            </Text>
            <Text style={[joinStyles.subtitle, { color: colors.textMuted }]}>
              {t('newMessage.joinGroupSubtitle')}
            </Text>
            <TextInput
              style={[joinStyles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.textPrimary }]}
              value={joinLinkInput}
              onChangeText={setJoinLinkInput}
              placeholder={t('newMessage.inviteLinkPlaceholder')}
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus
              accessibilityLabel={t('newMessage.inviteLinkA11y')}
            />
            <View style={joinStyles.actions}>
              <AnimatedPressable
                onPress={() => setJoinModalVisible(false)}
                style={joinStyles.actionBtn}
                accessibilityRole="button"
                accessibilityLabel={t('common.cancel')}
              >
                <Text style={[joinStyles.actionText, { color: colors.textMuted }]}>{t('common.cancel')}</Text>
              </AnimatedPressable>
              <AnimatedPressable
                onPress={handleConfirmJoinGroup}
                disabled={!joinLinkInput.trim()}
                style={[joinStyles.actionBtn, !joinLinkInput.trim() && { opacity: 0.4 }]}
                accessibilityRole="button"
                accessibilityLabel={t('newMessage.joinGroupTitle')}
              >
                <Text style={[joinStyles.actionText, { color: colors.brand }]}>{t('newMessage.join')}</Text>
              </AnimatedPressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </FlagshipScreen>
  );
}

const joinStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Space.lg },
  sheet: {
    width: '100%',
    maxWidth: 360,
    borderRadius: Radius.lg,
    padding: Space.lg,
    gap: Space.sm },
  title: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  subtitle: {
    fontSize: TypographyV2.meta.size },
  input: {
    minHeight: Control.row,
    borderRadius: Radius.md,
    borderWidth: Stroke.standard,
    paddingHorizontal: Space.md,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Space.md,
    marginTop: Space.xs },
  actionBtn: {
    minHeight: Control.row,
    paddingHorizontal: Space.md,
    justifyContent: 'center' },
  actionText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily } });
