import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { AppIcon } from '../components/common/AppIcon';
import type { IoniconsGlyphName, SemanticIconName } from '../theme/iconTokens';
import { CachedImage } from '../components/CachedImage';
import { ChatInfoRow, ChatInfoSection } from '../components/chat/ChatInfoSection';
import { FlagshipHeader, FlagshipScreen } from '../components/flagship';
import { Caption } from '../components/ui/Text';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { formatMonthHeading } from '../utils/dateFormat';
import { useAppTheme } from '../theme/ThemeContext';
import { useBackendData } from '../context/BackendDataContext';
import { useToast } from '../context/ToastContext';
import { useHaptic } from '../hooks/useHaptic';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { RootStackParamList } from '../navigation/types';
import { openProfile } from '../navigation/openProfile';
import { openProductDetail } from '../platform/product/openProductDetail';
import { useSellerTrust } from '../platform/product';
import { useStore } from '../store/useStore';
import { Radius, Space } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { deleteConversationOnApi, archiveConversationOnApi, fetchConversationFromApi } from '../services/chatApi';
import { blockUser, unblockUser, restrictUser, unrestrictUser } from '../services/profileApi';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { IconSize } from '../theme/iconTokens';

type Props = NativeStackScreenProps<RootStackParamList, 'ConversationInfo'>;

export default function ConversationInfoScreen({ navigation, route }: Props) {
  const { colors } = useAppTheme();
  const { t: tr } = useAppTranslation('messaging');
  // Reused profile-hero copy ("Joined {date}") for the counterparty trust
  // line — same grammar the public profile already ships.
  const { t: trProfile } = useAppTranslation('profile');
  const { conversationId } = route.params ?? {};

  const t = useMemo(() => ({
    avatar: { backgroundColor: colors.surfaceAlt },
    avatarText: { color: colors.textPrimary },
    displayName: { color: colors.textPrimary },
    handle: { color: colors.textMuted },
    trustText: { color: colors.textSecondary },
    trustTextMuted: { color: colors.textMuted },
    quickActions: { borderColor: colors.border } }), [colors]);
  const { show } = useToast();
  const haptic = useHaptic();
  const { formatFromFiat } = useFormattedPrice();
  const { listings } = useBackendData();
  const conversations = useStore((state) => state.conversations);
  const deleteConversation = useStore((state) => state.deleteConversation);
  const archiveConversation = useStore((state) => state.archiveConversation);
  const mutedIds = useStore((state) => state.mutedConversationIds);
  const toggleMuted = useStore((state) => state.toggleMutedConversation);
  const blockedUsers = useStore((state) => state.blockedUsers);
  const addBlockedUser = useStore((state) => state.addBlockedUser);
  const removeBlockedUser = useStore((state) => state.removeBlockedUser);
  const setConversationRestricted = useStore((state) => state.setConversationRestricted);
  const setConversationBlocked = useStore((state) => state.setConversationBlocked);
  const restrictedUsers = useStore((state) => state.restrictedUsers);
  const addRestrictedUser = useStore((state) => state.addRestrictedUser);
  const removeRestrictedUser = useStore((state) => state.removeRestrictedUser);
  const profileMediaOverrides = useStore((state) => state.profileMediaOverrides);
  const currentUser = useStore((state) => state.currentUser);

  const conversation = useMemo(
    () => conversations.find((item) => item.id === conversationId),
    [conversations, conversationId]
  );

  const [isTogglingMute, setIsTogglingMute] = useState(false);
  // Server-truth media count (GET /conversations/:id emits mediaCount with
  // the same predicates the media index applies). Detail fetch failure is
  // non-fatal: the locally hydrated message count stays as the fallback.
  const [detailMediaCount, setDetailMediaCount] = useState<number | null>(null);
  useEffect(() => {
    if (!conversationId) return;
    let cancelled = false;
    fetchConversationFromApi(conversationId)
      .then((detail) => {
        if (!cancelled && typeof detail.mediaCount === 'number') {
          setDetailMediaCount(detail.mediaCount);
        }
      })
      .catch(() => {
        // Non-fatal: the local message count stays as the fallback.
      });
    return () => { cancelled = true; };
  }, [conversationId]);
  // Counterparty seller trust (Depop parity: `chat_rating_talkback` +
  // `chat_date_joined` — the reference chat identity surfaces rating,
  // review count and join date). Hook stays unconditional; the query only
  // enables for a resolved DM counterparty.
  const counterpartyUserId = conversation?.type !== 'group'
    ? conversation?.participantIds?.find((id) => id !== 'me' && id !== currentUser?.id)
    : undefined;
  const { data: counterpartyTrust } = useSellerTrust(counterpartyUserId);
  const [confirmSheet, setConfirmSheet] = useState<{
    visible: boolean;
    title: string;
    message: string;
    confirmLabel?: string;
    onConfirm: () => void;
    variant?: 'default' | 'danger';
  }>({ visible: false, title: '', message: '', onConfirm: () => {} });

  if (!conversation) {
    return (
      <FlagshipScreen
        header={<FlagshipHeader title={tr('conversationInfo.title')} onBack={() => navigation.goBack()} />}
        scrollEnabled={false}
      >
        <View style={styles.center}>
          <Caption color={colors.textMuted}>{tr('conversationInfo.notFound')}</Caption>
        </View>
      </FlagshipScreen>
    );
  }

  const counterpartyId = conversation.participantIds?.find(
    (id) => id !== 'me' && id !== currentUser?.id,
  );
  const isMuted = mutedIds.includes(conversationId);
  const isBlocked =
    (counterpartyId ? blockedUsers.includes(counterpartyId) : false) ||
    Boolean(conversation.isBlocked);
  // The server flag on the conversation payload is authoritative; the local
  // set covers the gap before hydration completes.
  const isRestricted =
    (counterpartyId ? restrictedUsers.includes(counterpartyId) : false) ||
    Boolean(conversation.isRestricted);
  const counterpartyProfile = counterpartyId
    ? conversation.participantProfiles?.find((p) => p.id === counterpartyId)
    : undefined;
  const displayName =
    counterpartyProfile?.displayName ||
    counterpartyProfile?.username ||
    conversation.title ||
    tr('common.thryftUser');
  const avatarUrl =
    conversation.avatar ||
    (counterpartyId ? profileMediaOverrides[counterpartyId]?.avatar || null : null);
  const handle = counterpartyId
    ? counterpartyProfile?.username
      ? `@${counterpartyProfile.username}`
      : tr('conversationInfo.member')
    : tr('conversationInfo.directMessage');
  // The locally hydrated message window can hold only a fraction of the
  // real media library — prefer the server count wherever it exists.
  const localMediaCount = conversation.messages?.filter((message) => message.mediaUri).length ?? 0;
  const mediaCount = conversation.mediaCount ?? detailMediaCount ?? localMediaCount;
  // Identity trust line — every segment renders only from a real server
  // field (rating / review count / join date / identity verification),
  // matching the profile hero's honest-segment rule.
  const counterpartyRating = counterpartyTrust?.rating ?? null;
  const counterpartyReviewCount = counterpartyTrust?.reviewCount ?? 0;
  // Same rule as the profile hero's joining date: the month authority names it,
  // in the reader's language, and nothing renders when the date cannot be read.
  const counterpartyJoined = counterpartyTrust?.memberSince
    ? formatMonthHeading(counterpartyTrust.memberSince) || null
    : null;
  const counterpartyVerified =
    counterpartyProfile?.identityVerified === true || counterpartyTrust?.verified === true;
  const linkCount =
    conversation.messages?.filter((message) => message.text && /https?:\/\//.test(message.text)).length ?? 0;
  const offerCount = conversation.messages?.filter((message) => message.type === 'offer').length ?? 0;
  const linkedListing = conversation.itemId
    ? listings.find((listing) => listing.id === conversation.itemId)
    : undefined;

  const viewProfile = () => {
    if (counterpartyId) openProfile(navigation, counterpartyId, currentUser?.id);
  };

  const toggleMute = async () => {
    haptic.light();
    setIsTogglingMute(true);
    try {
      await toggleMuted(conversationId);
      show(isMuted ? tr('inbox.unmuted') : tr('inbox.muted'), 'success');
    } catch {
      show(tr('inbox.muteError'), 'error');
    } finally {
      setIsTogglingMute(false);
    }
  };

  const reportUser = () => {
    if (!counterpartyId) return;
    haptic.light();
    navigation.navigate('Report', { type: 'user', targetId: counterpartyId });
  };

  const archive = async () => {
    haptic.medium();
    try {
      await archiveConversationOnApi(conversationId);
      archiveConversation(conversationId);
      show(tr('inbox.archivedDone'), 'success');
      navigation.navigate('MainTabs', { screen: 'Inbox' });
    } catch {
      show(tr('inbox.archiveError'), 'error');
    }
  };

  const applyUnrestrict = async () => {
    if (!counterpartyId) return;
    try {
      await unrestrictUser(counterpartyId);
      removeRestrictedUser(counterpartyId);
      setConversationRestricted(conversationId, false);
      show(tr('conversationInfo.unrestricted'), 'success');
    } catch {
      show(tr('conversationInfo.restrictError'), 'error');
    }
  };

  const toggleRestrict = () => {
    if (!counterpartyId) return;
    haptic.medium();
    if (isRestricted) {
      // Unrestrict is reversible and silent — no confirmation needed.
      void applyUnrestrict();
      return;
    }
    setConfirmSheet({
      visible: true,
      title: tr('conversationInfo.restrictTitle', { name: displayName }),
      message: tr('conversationInfo.restrictMessage'),
      confirmLabel: tr('conversationInfo.restrictConfirm'),
      onConfirm: () => {
        setConfirmSheet((s) => ({ ...s, visible: false }));
        void (async () => {
          try {
            await restrictUser(counterpartyId);
            addRestrictedUser(counterpartyId);
            setConversationRestricted(conversationId, true);
            show(tr('conversationInfo.restricted'), 'info');
          } catch {
            show(tr('conversationInfo.restrictError'), 'error');
          }
        })();
      } });
  };

  const applyBlock = async () => {
    if (!counterpartyId) return;
    try {
      await blockUser(counterpartyId);
      addBlockedUser(counterpartyId);
      setConversationBlocked(conversationId, true);
      show(tr('conversationInfo.blocked'), 'info');
    } catch {
      show(tr('conversationInfo.blockError'), 'error');
    }
  };

  const toggleBlock = () => {
    if (!counterpartyId) return;
    haptic.heavy();
    if (isBlocked) {
      // Unblock is reversible and protective — no confirmation needed (the
      // same rule the restrict row states). The write stays honest: a failed
      // unblock toasts the failure, never a fake success.
      void (async () => {
        try {
          await unblockUser(counterpartyId);
          removeBlockedUser(counterpartyId);
          setConversationBlocked(conversationId, false);
          show(tr('conversationInfo.unblocked'), 'success');
        } catch {
          show(tr('conversationInfo.blockError'), 'error');
        }
      })();
      return;
    }
    // Blocking cuts the channel (neither side can start a new DM) and removes
    // the peer's listings from this member's feed/search — the Depop
    // reporting_block confirmation grammar, and the same confirm-sheet rule
    // the restrict row already follows. The impact copy states only what the
    // server enforces (§11 — no invented consequences).
    setConfirmSheet({
      visible: true,
      title: tr('conversationInfo.blockTitle', { name: displayName }),
      message: tr('conversationInfo.blockMessage'),
      confirmLabel: tr('conversationInfo.blockConfirm'),
      variant: 'danger',
      onConfirm: () => {
        setConfirmSheet((s) => ({ ...s, visible: false }));
        void applyBlock();
      } });
  };

  const deleteForMe = () => {
    setConfirmSheet({
      visible: true,
      title: tr('inbox.removeTitle'),
      message: tr('inbox.removeMessage'),
      confirmLabel: tr('common.remove'),
      variant: 'danger',
      onConfirm: async () => {
        setConfirmSheet((s) => ({ ...s, visible: false }));
        haptic.heavy();
        try {
          await deleteConversationOnApi(conversationId, 'me');
          deleteConversation(conversationId);
          show(tr('inbox.removed'), 'info');
          navigation.navigate('MainTabs', { screen: 'Inbox' });
        } catch {
          show(tr('archived.removeError'), 'error');
        }
      } });
  };

  return (
    <FlagshipScreen
      header={<FlagshipHeader title={tr('conversationInfo.title')} onBack={() => navigation.goBack()} />}
      scrollEnabled={false}
    >
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <AnimatedPressable
          style={styles.identity}
          onPress={viewProfile}
          disabled={!counterpartyId}
          activeOpacity={0.7}
          scaleValue={0.985}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel={tr('conversationInfo.viewProfile', { name: displayName })}
        >
          <View style={[styles.avatar, t.avatar]}>
            {avatarUrl ? (
              <CachedImage
                uri={avatarUrl}
                style={styles.avatarImage}
                containerStyle={styles.avatarImage}
                contentFit="cover"
              />
            ) : (
              <Text style={[styles.avatarText, t.avatarText]}>{displayName.charAt(0).toUpperCase()}</Text>
            )}
          </View>
          <View style={styles.displayNameRow}>
            <Text style={[styles.displayName, t.displayName]} numberOfLines={1}>
              {displayName}
            </Text>
            {counterpartyVerified ? (
              <AppIcon
                name="checkmark-circle"
                size={IconSize.sm}
                color={colors.brand}
                accessibilityLabel={tr('common.verifiedUser')}
              />
            ) : null}
          </View>
          <Text style={[styles.handle, t.handle]} numberOfLines={1}>
            {handle}
          </Text>
          {/* Trust line — Depop chat identity grammar: ★ rating (N) ·
              Joined {date}. Renders nothing for a counterparty with no
              track record; the verified badge above carries identity. */}
          {counterpartyRating != null || counterpartyJoined ? (
            <View style={styles.trustLine}>
              {counterpartyRating != null ? (
                <View style={styles.trustRating}>
                  <AppIcon name="star" size="xs" color="ratingStar" accessible={false} />
                  <Text style={[styles.trustText, t.trustText]}>{counterpartyRating.toFixed(1)}</Text>
                  {counterpartyReviewCount > 0 ? (
                    <Text style={[styles.trustText, t.trustTextMuted]}>({counterpartyReviewCount})</Text>
                  ) : null}
                </View>
              ) : null}
              {counterpartyRating != null && counterpartyJoined ? (
                <Text style={[styles.trustText, t.trustTextMuted]} accessible={false}>·</Text>
              ) : null}
              {counterpartyJoined ? (
                <Text style={[styles.trustText, t.trustTextMuted]}>
                  {trProfile('hero.joined', { date: counterpartyJoined })}
                </Text>
              ) : null}
            </View>
          ) : null}
        </AnimatedPressable>

        <View style={[styles.quickActions, t.quickActions]}>
          <QuickAction icon="profile" label={tr('conversationInfo.profile')} onPress={viewProfile} />
          <QuickAction
            icon="images"
            label={tr('conversationInfo.media')}
            onPress={() => navigation.navigate('SharedConversationMedia', { conversationId })}
          />
          <QuickAction
            icon={isMuted ? 'notificationsOff' : 'notifications'}
            label={isMuted ? tr('muted.unmute') : tr('inbox.mute')}
            onPress={toggleMute}
            busy={isTogglingMute}
          />
        </View>

        <ChatInfoSection title={tr('conversationInfo.sharedSection')}>
          <ChatInfoRow
            icon="images-outline"
            label={tr('conversationInfo.photosAndVideos')}
            detail={mediaCount > 0 ? String(mediaCount) : undefined}
            onPress={() => navigation.navigate('SharedConversationMedia', { conversationId })}
            showChevron
          />
          {linkCount > 0 ? (
            <ChatInfoRow icon="link-outline" label={tr('conversationInfo.linksShared')} detail={String(linkCount)} />
          ) : null}
          {offerCount > 0 ? (
            <ChatInfoRow icon="cash-outline" label={tr('conversationInfo.offersExchanged')} detail={String(offerCount)} />
          ) : null}
        </ChatInfoSection>

        {conversation.itemId ? (
          <ChatInfoSection title={tr('conversationInfo.marketplaceSection')}>
            <ChatInfoRow
              icon="bag-handle-outline"
              label={linkedListing?.title || tr('conversationInfo.linkedListing')}
              subtitle={tr('conversationInfo.linkedListingSub')}
              detail={linkedListing ? formatFromFiat(linkedListing.price, 'GBP') : undefined}
              onPress={() => openProductDetail(navigation, { referenceKind: 'listing', canonicalId: conversation.itemId!, sourceSurface: 'ConversationInfo' })}
              showChevron
            />
          </ChatInfoSection>
        ) : null}

        <ChatInfoSection title={tr('conversationInfo.conversationSection')}>
          <ChatInfoRow
            icon="archive-outline"
            label={tr('conversationInfo.archive')}
            subtitle={tr('conversationInfo.archiveSub')}
            onPress={archive}
          />
        </ChatInfoSection>

        <ChatInfoSection title={tr('conversationInfo.privacySection')} danger>
          <ChatInfoRow
            icon={isRestricted ? 'eye-outline' : 'eye-off-outline'}
            label={isRestricted ? tr('conversationInfo.unrestrictUser') : tr('conversationInfo.restrictUser')}
            subtitle={isRestricted ? tr('conversationInfo.unrestrictSub') : tr('conversationInfo.restrictSub')}
            onPress={toggleRestrict}
          />
          <ChatInfoRow
            icon={isBlocked ? 'person-add-outline' : 'person-remove-outline'}
            label={isBlocked ? tr('conversationInfo.unblockUser') : tr('conversationInfo.blockUser')}
            subtitle={isBlocked ? tr('conversationInfo.unblockSub') : tr('conversationInfo.blockSub')}
            onPress={toggleBlock}
            danger={!isBlocked}
          />
          <ChatInfoRow
            icon="flag-outline"
            label={tr('conversationInfo.reportUser')}
            onPress={reportUser}
            showChevron
          />
          <ChatInfoRow icon="trash-outline" label={tr('inbox.removeTitleRow')} onPress={deleteForMe} danger />
        </ChatInfoSection>
      </ScrollView>
      <ConfirmationSheet
        visible={confirmSheet.visible}
        onDismiss={() => setConfirmSheet((s) => ({ ...s, visible: false }))}
        title={confirmSheet.title}
        message={confirmSheet.message}
        confirmLabel={confirmSheet.confirmLabel ?? tr('common.confirm')}
        variant={confirmSheet.variant ?? 'default'}
        onConfirm={confirmSheet.onConfirm}
      />
    </FlagshipScreen>
  );
}

function QuickAction({
  icon,
  label,
  onPress,
  busy }: {
  icon: SemanticIconName | IoniconsGlyphName;
  label: string;
  onPress: () => void;
  busy?: boolean;
}) {
  const { colors } = useAppTheme();
  const quickThemed = useMemo(() => ({
    quickActionLabel: { color: colors.textSecondary } }), [colors]);
  return (
    <AnimatedPressable
      style={styles.quickAction}
      onPress={onPress}
      activeOpacity={0.68}
      scaleValue={0.97}
      hapticFeedback="light"
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy }}
      disabled={busy}
    >
      {busy ? (
        <ActivityIndicator size="small" color={colors.textPrimary} />
      ) : (
        <AppIcon name={icon} size="lg" color="textPrimary" accessible={false} />
      )}
      <Text style={[styles.quickActionLabel, quickThemed.quickActionLabel]}>{label}</Text>
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: Space.md,
    paddingBottom: Space.xxl,
    gap: Space.lg },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center' },
  identity: {
    alignItems: 'center',
    paddingTop: Space.sm,
    paddingBottom: Space.xs },
  avatar: {
    width: Space.xxl + Space.xl - Space.xs,
    height: Space.xxl + Space.xl - Space.xs,
    borderRadius: Radius.full,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Space.sm },
  avatarImage: {
    width: Space.xxl + Space.xl - Space.xs,
    height: Space.xxl + Space.xl - Space.xs,
    borderRadius: Radius.full },
  avatarText: {
    fontFamily: TypographyV2.screenTitle.fontFamily,
    fontSize: TypographyV2.screenTitle.size + 3 },
  displayNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    maxWidth: '88%' },
  displayName: {
    flexShrink: 1,
    fontFamily: TypographyV2.screenTitle.fontFamily,
    fontSize: TypographyV2.screenTitle.size,
    lineHeight: TypographyV2.screenTitle.lineHeight,
    letterSpacing: TypographyV2.screenTitle.letterSpacing },
  trustLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginTop: Space.xxsXs },
  trustRating: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs },
  trustText: {
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontSize: TypographyV2.meta.size,
    fontVariant: ['tabular-nums'] },
  handle: {
    fontFamily: TypographyV2.body.fontFamily,
    fontSize: TypographyV2.meta.size,
    marginTop: Space.xxsXs },
  quickActions: {
    minHeight: Space.xxl + Space.xxl + Space.lg,
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth },
  quickAction: {
    flex: 1,
    minHeight: Space.xxl + Space.xxl + Space.lg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xxsXs },
  quickActionLabel: {
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontSize: TypographyV2.meta.size } });
