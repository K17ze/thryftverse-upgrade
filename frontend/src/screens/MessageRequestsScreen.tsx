import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { ChromeGeometry, Space, Radius, Control } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { AppIcon } from '../components/common/AppIcon';
import { FlagshipScreen, FlagshipHeader, FlagshipState } from '../components/flagship';
import { useHaptic } from '../hooks/useHaptic';
import { useConnectivity } from '../hooks/useConnectivity';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { AvatarRing } from '../components/chat/AvatarRing';
import { CachedImage } from '../components/CachedImage';
import { Caption } from '../components/ui/Text';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { ConversationListSkeleton } from '../components/skeletons/ConversationListSkeleton';
import { useBackendData } from '../context/BackendDataContext';
import { blockUser } from '../services/profileApi';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { messageHitsMutedWords } from '../utils/mutedWords';
import { formatInboxTimestamp } from '../components/inbox/inboxViewModels';
import { CURRENCIES, type SupportedCurrencyCode } from '../constants/currencies';

type NavT = NativeStackNavigationProp<RootStackParamList>;

type PendingAction = 'accept' | 'delete' | 'block' | null;

export default function MessageRequestsScreen() {
  const navigation = useNavigation<NavT>();
  const { show } = useToast();
  const haptic = useHaptic();
  const { isOffline } = useConnectivity();
  const { formatFromFiat } = useFormattedPrice();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');

  const conversations = useStore((state) => state.conversations);
  const conversationsLoaded = useStore((state) => state.conversationsLoaded);
  const messageRequests = useStore((state) => state.messageRequests);
  const mutedWords = useStore((state) => state.mutedWords);
  const acceptMessageRequest = useStore((state) => state.acceptMessageRequest);
  const declineMessageRequest = useStore((state) => state.declineMessageRequest);
  const profileMediaOverrides = useStore((state) => state.profileMediaOverrides);
  const currentUser = useStore((state) => state.currentUser);
  const addBlockedUser = useStore((state) => state.addBlockedUser);

  const [pendingId, setPendingId] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const activeAction = useRef(false);
  const offlineRef = useRef(isOffline);
  useEffect(() => {
    offlineRef.current = isOffline;
  }, [isOffline]);
  const [confirmSheet, setConfirmSheet] = useState<{
    visible: boolean;
    title: string;
    message: string;
    confirmLabel?: string;
    onConfirm: () => void;
    variant?: 'default' | 'danger';
  }>({ visible: false, title: '', message: '', onConfirm: () => {} });

  const requestConversations = useMemo(() => {
    return conversations.filter((c) => messageRequests.includes(c.id));
  }, [conversations, messageRequests]);

  const styles = useMemo(() => createStyles(colors), [colors]);

  const { listings } = useBackendData();

  const resolveCounterpartyId = (id: string): string | undefined => {
    const convo = conversations.find((c) => c.id === id);
    return convo?.participantIds?.find(
      (pid) => pid !== 'me' && pid !== currentUser?.id
    );
  };

  const runRequestAction = async (id: string, action: Exclude<PendingAction, null>, run: () => Promise<void>) => {
    if (activeAction.current || offlineRef.current) return;
    activeAction.current = true;
    setPendingId(id);
    setPendingAction(action);
    try {
      await run();
    } finally {
      activeAction.current = false;
      setPendingId(null);
      setPendingAction(null);
    }
  };

  const handleAccept = (id: string) => runRequestAction(id, 'accept', async () => {
    haptic.medium();
    try {
      await acceptMessageRequest(id);
      show(t('requests.accepted'), 'success');
      navigation.navigate('Chat', { conversationId: id });
    } catch {
      show(t('requests.acceptError'), 'error');
    }
  });

  const handleDelete = (id: string) => {
    if (pendingId) return;
    setConfirmSheet({
      visible: true,
      title: t('requests.deleteConfirmationTitle'),
      message: t('requests.deleteConfirmationMessage'),
      confirmLabel: t('common.delete'),
      variant: 'danger',
      onConfirm: () => {
        setConfirmSheet((s) => ({ ...s, visible: false }));
        void runRequestAction(id, 'delete', async () => {
          haptic.heavy();
          try {
            // Archive is a separate state. A fresh message can reopen a
            // declined request and should stay discoverable when it does.
            await declineMessageRequest(id);
            show(t('requests.deleted'), 'info');
          } catch {
            show(t('requests.deleteError'), 'error');
          }
        });
      } });
  };

  const handleBlock = (id: string, name: string) => {
    if (pendingId) return;
    const counterpartyId = resolveCounterpartyId(id);
    if (!counterpartyId) {
      show(t('requests.blockError'), 'error');
      return;
    }
    setConfirmSheet({
      visible: true,
      title: t('requests.blockConfirmationTitle', { name }),
      message: t('requests.blockConfirmationMessage'),
      confirmLabel: t('common.block'),
      variant: 'danger',
      onConfirm: () => {
        setConfirmSheet((s) => ({ ...s, visible: false }));
        void runRequestAction(id, 'block', async () => {
          haptic.heavy();
          try {
            await blockUser(counterpartyId);
            addBlockedUser(counterpartyId);
          } catch {
            show(t('requests.blockError'), 'error');
            return;
          }
          show(t('requests.blocked', { name }), 'info');
          try {
            await declineMessageRequest(id);
          } catch {
            show(t('requests.declineError'), 'error');
          }
        });
      } });
  };

  const handleReport = (id: string, _name: string) => {
    if (pendingId) return;
    haptic.light();
    const counterpartyId = resolveCounterpartyId(id);
    if (!counterpartyId) {
      show(t('requests.reportError'), 'error');
      return;
    }
    navigation.navigate('Report', { type: 'user', targetId: counterpartyId });
  };

  const renderItem = ({ item }: { item: typeof requestConversations[0] }) => {
    const counterpartyId = item.participantIds?.find(
      (id) => id !== 'me' && id !== currentUser?.id
    );
    const counterpartyProfile = counterpartyId
      ? item.participantProfiles?.find((p) => p.id === counterpartyId)
      : undefined;
    const displayTitle = counterpartyProfile?.displayName || counterpartyProfile?.username ||
      item.title || t('common.thryftUser');
    const username = counterpartyProfile?.username;
    const avatarUri =
      item.avatar ??
      (counterpartyId ? profileMediaOverrides[counterpartyId]?.avatar ?? counterpartyProfile?.avatar ?? undefined : undefined);
    const context = item.context?.listing;
    const listing = item.itemId ? listings.find((l) => l.id === item.itemId) : undefined;
    const listingTitle = context?.title ?? listing?.title;
    const listingImage = context?.imageUrl ?? listing?.images?.[0];
    const currency = (context?.currency.toUpperCase() ?? 'GBP') as SupportedCurrencyCode;
    const price = context?.price ?? listing?.price;
    const priceLabel = price != null && Object.hasOwn(CURRENCIES, currency) ? formatFromFiat(price, currency) : null;
    const isPending = pendingId === item.id;

    const renderActionContent = (action: PendingAction, label: string) =>
      isPending && pendingAction === action ? (
        <ActivityIndicator size="small" color={action === 'accept' ? colors.textInverse : colors.textPrimary} />
      ) : (
        <Text
          style={[
            action === 'accept' ? styles.requestAcceptText : styles.requestDeclineText,
            isPending && styles.actionDisabled,
          ]}
        >
          {label}
        </Text>
      );

    return (
      <View>
        <View style={styles.requestRow}>
          {/* Identity — the dominant object */}
          <View style={styles.requestIdentity}>
            <AvatarRing
              uri={avatarUri}
              size={48}
              ringWidth={2}
              fallbackInitials={displayTitle.slice(0, 2).toUpperCase()}
            />
            <View style={styles.requestText}>
              <BodyEmphasisLine
                title={displayTitle}
                time={formatInboxTimestamp(item.lastMessageTime)}
                colors={colors}
              />
              {username ? (
                <Caption color={colors.textMuted} numberOfLines={1} style={styles.requestHandle}>
                  @{username}
                </Caption>
              ) : null}
              <Caption color={colors.textSecondary} numberOfLines={1} style={styles.requestPreview}>
                {/* Wave 98 — the request preview is inbox content too: a hit
                    on the viewer's muted words shows the neutral line. */}
                {messageHitsMutedWords(item.lastMessage, mutedWords)
                  ? t('mutedWords.previewHidden')
                  : item.lastMessage ?? t('requests.wantsToMessage')}
              </Caption>
            </View>
          </View>

          {/* Marketplace context — flat hairline row, not a nested card.
              No card-on-card: this shares the row's surface, separated by a hairline. */}
          {listingTitle && (
            <View style={styles.listingContext}>
              {listingImage ? (
                <CachedImage uri={listingImage} style={styles.listingThumb} contentFit="cover" />
              ) : (
                <View style={styles.listingThumbPlaceholder}>
                  <AppIcon name="bag" size="xs" color="textMuted" accessible={false} />
                </View>
              )}
              <Text style={styles.listingTitle} numberOfLines={2}>{listingTitle}</Text>
              {priceLabel && <Text style={styles.listingPrice}>{priceLabel}</Text>}
            </View>
          )}

          {/* Primary actions — Accept dominates, Delete is secondary.
              One hierarchy, not symmetry. */}
          <View style={styles.requestActions}>
            <AnimatedPressable
              style={styles.requestDecline}
              onPress={() => handleDelete(item.id)}
              activeOpacity={0.85}
              scaleValue={0.97}
              hapticFeedback="light"
              disabled={!!pendingId || isOffline}
              accessibilityRole="button"
              accessibilityLabel={t('requests.deleteMessageRequest')}
              accessibilityState={{ busy: isPending && pendingAction === 'delete', disabled: !!pendingId || isOffline }}
            >
              {renderActionContent('delete', t('common.delete'))}
            </AnimatedPressable>
            <AnimatedPressable
              style={[styles.requestAccept, isPending && pendingAction !== 'accept' && styles.actionDisabledBg]}
              onPress={() => handleAccept(item.id)}
              activeOpacity={0.85}
              scaleValue={0.97}
              hapticFeedback="medium"
              disabled={!!pendingId || isOffline}
              accessibilityRole="button"
              accessibilityLabel={t('requests.acceptMessageRequest')}
              accessibilityState={{ busy: isPending && pendingAction === 'accept', disabled: !!pendingId || isOffline }}
            >
              {renderActionContent('accept', t('common.accept'))}
            </AnimatedPressable>
          </View>

          {/* Safety actions — quiet, low-weight text links.
              Block is destructive (danger text), Report is secondary.
              Not equal full-width buttons — they recede until needed. */}
          <View style={styles.safetyActions}>
            <AnimatedPressable
              onPress={() => handleBlock(item.id, displayTitle)}
              activeOpacity={0.7}
              scaleValue={0.97}
              hapticFeedback="medium"
              disabled={!!pendingId || isOffline}
              accessibilityRole="button"
              accessibilityLabel={t('common.blockWithName', { name: displayTitle })}
              accessibilityState={{ busy: isPending && pendingAction === 'block', disabled: !!pendingId || isOffline }}
              style={styles.safetyLink}
            >
              <AppIcon name="ban" size="micro" color="dangerText" accessible={false} />
              <Text style={styles.safetyLinkTextDanger}>{t('common.block')}</Text>
            </AnimatedPressable>
            <View style={styles.safetyDivider} />
            <AnimatedPressable
              onPress={() => handleReport(item.id, displayTitle)}
              activeOpacity={0.7}
              scaleValue={0.97}
              hapticFeedback="light"
              disabled={isPending}
              accessibilityRole="button"
              accessibilityLabel={t('common.reportWithName', { name: displayTitle })}
              style={styles.safetyLink}
            >
              <AppIcon name="flag" size="micro" color="textMuted" accessible={false} />
              <Text style={styles.safetyLinkText}>{t('common.report')}</Text>
            </AnimatedPressable>
          </View>
        </View>
        <View style={styles.requestSeparator} />
      </View>
    );
  };

  const showLoading = !conversationsLoaded;
  const showEmpty = !showLoading && requestConversations.length === 0;

  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('requests.title')} onBack={() => navigation.goBack()} />}
      scrollEnabled={false}
    >
      {isOffline ? (
        <View style={styles.offlineNotice}>
          <AppIcon concept="offline" size="sm" color="textMuted" accessible={false} />
          <Caption color={colors.textMuted} style={styles.offlineNoticeText}>
            {t('requests.offlineNotice')}
          </Caption>
        </View>
      ) : null}
      {showLoading ? (
        <ConversationListSkeleton count={5} />
      ) : showEmpty ? (
        <FlagshipState
          variant="empty"
          icon="mail-outline"
          title={t('requests.noRequests')}
          subtitle={t('requests.noRequestsSubtitle')}
        />
      ) : (
        <FlashList
          data={requestConversations}
          keyExtractor={(c) => c.id}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
        />
      )}
      <ConfirmationSheet
        visible={confirmSheet.visible}
        onDismiss={() => setConfirmSheet((s) => ({ ...s, visible: false }))}
        title={confirmSheet.title}
        message={confirmSheet.message}
        confirmLabel={confirmSheet.confirmLabel ?? t('common.confirm')}
        variant={confirmSheet.variant ?? 'danger'}
        onConfirm={confirmSheet.onConfirm}
      />
    </FlagshipScreen>
  );
}

function BodyEmphasisLine({
  title,
  time,
  colors }: {
  title: string;
  time?: string;
  colors: ThemeColors;
}) {
  return (
    <View style={styles$inline.requestTop}>
      <Text
        numberOfLines={1}
        style={[styles$inline.requestName, { color: colors.textPrimary }]}
      >
        {title}
      </Text>
      {time ? (
        <Text style={[styles$inline.requestTime, { color: colors.textMuted }]}>{time}</Text>
      ) : null}
    </View>
  );
}

const styles$inline = StyleSheet.create({
  requestTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm },
  requestName: {
    flex: 1,
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing },
  requestTime: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.body.fontFamily } });

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    screenRoot: {
      flex: 1,
      backgroundColor: colors.background },
    offlineNotice: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: Space.md,
      paddingVertical: Space.xsSm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle },
    offlineNoticeText: {
      flex: 1 },
    listContent: {
      paddingHorizontal: Space.md,
      paddingTop: Space.sm,
      paddingBottom: ChromeGeometry.screenBottomInset },
    requestRow: {
      paddingVertical: Space.md,
      paddingHorizontal: Space.sm,
      gap: Space.sm },
    requestIdentity: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: Space.smPlus },
    requestText: {
      flex: 1,
      justifyContent: 'center',
      gap: Space.xxs },
    requestHandle: {
      marginTop: -Space.xxs },
    requestPreview: {
      lineHeight: TypographyV2.meta.lineHeight + 2,
      marginTop: Space.xxs },
    // ── Marketplace context — flat hairline row, not a nested card ──
    listingContext: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingTop: Space.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border },
    listingThumb: {
      width: Space.xl + 4,
      height: Space.xl + 4,
      borderRadius: Radius.sm },
    listingThumbPlaceholder: {
      width: Space.xl + 4,
      height: Space.xl + 4,
      borderRadius: Radius.sm,
      backgroundColor: colors.surface,
      justifyContent: 'center',
      alignItems: 'center' },
    listingTitle: {
      flex: 1,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textSecondary },
    listingPrice: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary },
    // ── Primary actions ──
    requestActions: {
      flexDirection: 'row',
      gap: Space.sm },
    requestDecline: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: Control.row,
      borderRadius: Radius.md,
      backgroundColor: colors.surfaceAlt,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border },
    requestDeclineText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary },
    requestAccept: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: Control.row,
      borderRadius: Radius.md,
      backgroundColor: colors.textPrimary },
    requestAcceptText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textInverse },
    actionDisabled: {
      opacity: 0.4 },
    actionDisabledBg: {
      opacity: 0.5 },
    // ── Safety actions — quiet text links, not equal buttons ──
    safetyActions: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.sm },
    safetyLink: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingVertical: Space.xs,
      paddingHorizontal: Space.sm,
      minHeight: Control.chrome },
    safetyLinkTextDanger: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.dangerText },
    safetyLinkText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textMuted },
    safetyDivider: {
      width: 1,
      height: 14,
      backgroundColor: colors.border },
    requestSeparator: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.border,
      marginLeft: Space.md,
      marginRight: Space.md } });
}
