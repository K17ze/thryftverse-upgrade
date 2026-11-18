import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Control, Stroke, FontFamily, AvatarSize } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { SwipeableRow } from '../SwipeableRow';
import { Caption } from '../ui/Text';
import { AvatarRing } from '../chat/AvatarRing';
import { InboxConversationRow, INBOX_AVATAR_SLOT_WIDTH } from '../chat/InboxConversationRow';
import { useBackendData } from '../../context/BackendDataContext';
import type { Conversation } from '../../domain';
import { colorForId, initialsFromName } from '../../utils/avatarColor';
import { deriveInboxCommerceBadge } from '../../utils/conversationClassification';
import { useConversationTyping } from '../../services/realtimeClient';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { formatInboxTimestamp, deriveInboxDeliveryStatus } from './inboxViewModels';

function ListingContextThumbnail({ itemId }: { itemId: string }) {
  const { colors } = useAppTheme();
  const { listings } = useBackendData();
  const listing = useMemo(() => listings.find((l) => l.id === itemId), [listings, itemId]);
  const listingThemed = useMemo(() => ({
    contextThumb: { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
  }), [colors]);
  if (!listing?.images?.[0]) {
    return (
      <View style={[styles.contextThumb, listingThemed.contextThumb]} accessible={false} importantForAccessibility="no-hide-descendants">
        <AppIcon name="bag-handle-outline" size="xs" color="textMuted" decorative />
      </View>
    );
  }
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants">
      <CachedImage
        uri={listing.images[0]}
        style={styles.contextThumbImage}
        containerStyle={[styles.contextThumb, listingThemed.contextThumb]}
        contentFit="cover"
      />
    </View>
  );
}

/**
 * Request-row listing label — prefers the server-authoritative
 * context.listing.title; the ranked feed is only an opportunistic fallback
 * (it is not a catalog of all listings), then the generic copy. Lives in
 * its own leaf so the BackendDataContext subscription — which re-fires on
 * every feed sync — never re-renders the whole row.
 */
function RequestListingLabel({ itemId, contextTitle }: { itemId: string; contextTitle?: string }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');
  const { listings } = useBackendData();
  const feedTitle = useMemo(() => listings.find((l) => l.id === itemId)?.title, [listings, itemId]);
  return (
    <Text style={[styles.requestListingText, { color: colors.textSecondary }]} numberOfLines={1}>
      {contextTitle ?? feedTitle ?? t('requests.aboutListing')}
    </Text>
  );
}

export interface InboxRowProps {
  item: Conversation;
  index: number;
  currentUserId?: string;
  participantNameLookup: Map<string, string>;
  isRequest: boolean;
  isMuted: boolean;
  profileMediaOverrides: Record<string, { avatar: string | null; cover: string | null }>;
  itemThumbUri?: string | null;
  onOpenConversation: (conversationId: string) => void;
  onQuickActions: (conversationId: string) => void;
  onToggleRead: (conversationId: string) => void;
  onArchive: (conversationId: string) => void;
  onAcceptRequest: (conversationId: string) => void;
  onDeclineRequest: (conversationId: string) => void;
}

function InboxRowBase({
  item,
  index,
  currentUserId,
  participantNameLookup,
  isRequest,
  isMuted,
  profileMediaOverrides,
  itemThumbUri,
  onOpenConversation,
  onQuickActions,
  onToggleRead,
  onArchive,
  onAcceptRequest,
  onDeclineRequest,
}: InboxRowProps) {
  const { colors } = useAppTheme();
  const { t: tr } = useAppTranslation('messaging');
  const t = useMemo(() => ({
    rowSeparator: { backgroundColor: colors.border },
    groupAvatar: { backgroundColor: colors.surfaceAlt },
    groupAvatarText: { color: colors.textPrimary },
    botIndicator: { backgroundColor: colors.surface, borderColor: colors.border },
    nameText: { color: colors.textPrimary },
    snippet: { color: colors.textSecondary },
    requestRowAccent: { borderLeftColor: colors.brand, backgroundColor: colors.brandSubtle },
    requestBtnDecline: { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
    requestBtnDeclineText: { color: colors.textPrimary },
    requestBtnAccept: { backgroundColor: colors.brand },
    requestBtnAcceptText: { color: colors.textInverse },
  }), [colors]);

  const isGroup = item.type === 'group';
  const counterpartyId = item.participantIds?.find((id) => id !== 'me' && id !== currentUserId);
  const displayTitle = isGroup
    ? item.title ?? tr('common.untitledGroup')
    : (counterpartyId ? participantNameLookup.get(counterpartyId) ?? tr('common.thryftUser') : tr('common.thryftUser'));
  const safeDisplayTitle = String(displayTitle ?? tr('common.thryftUser'));

  // Typing state — fed by useInboxTypingEvents (the inbox already subscribes
  // to every conversation topic; this reads the shared map, no per-row
  // subscription).
  const isTyping = useConversationTyping(item.id);

  // Commerce context — the server projection carries offer/order state and
  // the listing image, so the row can show "Offer pending"/"Paid" plus the
  // context thumbnail without opening the thread.
  const commerceBadge = deriveInboxCommerceBadge(item.context);
  const contextThumbUri = item.context?.listing?.imageUrl ?? null;

  const counterpartySummary = counterpartyId
    ? item.participantProfiles?.find((participant) => participant.id === counterpartyId)
    : undefined;
  const avatarEl = isGroup ? (
    <View style={[styles.groupAvatar, t.groupAvatar, !item.avatar && { backgroundColor: colorForId(item.id) }]}>
      {item.avatar ? (
        <CachedImage
          uri={item.avatar}
          style={styles.groupAvatarImage}
          contentFit="cover"
        />
      ) : (
        <Text style={[styles.groupAvatarText, t.groupAvatarText, !item.avatar && { color: colors.textInverse }]}>
          {initialsFromName(item.title)}
        </Text>
      )}
      {(item.botIds?.length ?? 0) > 0 && (
        <View style={[styles.botIndicator, t.botIndicator]} accessible={false} importantForAccessibility="no-hide-descendants">
          <AppIcon name="bulb-outline" size="xs" color="brand" decorative />
        </View>
      )}
    </View>
  ) : (
    <AvatarRing
      uri={item.avatar ?? (counterpartyId ? profileMediaOverrides[counterpartyId]?.avatar ?? counterpartySummary?.avatar ?? undefined : undefined)}
      // eBay's inbox card draws the thread avatar art at 48dp inside its 56dp
      // container (AvatarSize.thread / INBOX_AVATAR_SLOT_WIDTH).
      size={AvatarSize.thread}
      isUnread={item.unread}
          ringWidth={Stroke.emphasis}
      fallbackInitials={safeDisplayTitle === tr('common.thryftUser') ? 'T' : safeDisplayTitle.slice(0, 2).toUpperCase()}
      seedId={counterpartyId}
    />
  );
  const requestRow = (
    <View style={[styles.requestRowAccent, t.requestRowAccent]}>
      <View style={styles.requestRowInner}>
        {avatarEl}
        <View style={styles.messageBody}>
          <View style={styles.messageTop}>
            <Text style={[styles.nameText, t.nameText, styles.nameUnread]}>{displayTitle}</Text>
            <Caption color="textMuted">{formatInboxTimestamp(item.lastMessageTime)}</Caption>
          </View>
          <Text style={[styles.snippet, t.snippet]} numberOfLines={1}>{item.lastMessage}</Text>
          {item.itemId && (
            <View style={styles.requestListingContext}>
              <ListingContextThumbnail itemId={item.itemId} />
              <RequestListingLabel itemId={item.itemId} contextTitle={item.context?.listing?.title} />
            </View>
          )}
          <View style={styles.requestActions}>
            <AnimatedPressable
              style={[styles.requestBtnDecline, t.requestBtnDecline]}
              onPress={() => onDeclineRequest(item.id)}
              activeOpacity={0.85}
              scaleValue={0.97}
              hapticFeedback="light"
              hitSlop={{ top: 4, bottom: 4 }}
              accessibilityLabel={tr('requests.declineMessageRequest')}
              accessibilityRole="button"
            >
              <Text style={[styles.requestBtnDeclineText, t.requestBtnDeclineText]}>{tr('common.decline')}</Text>
            </AnimatedPressable>
            <AnimatedPressable
              style={[styles.requestBtnAccept, t.requestBtnAccept]}
              onPress={() => onAcceptRequest(item.id)}
              activeOpacity={0.85}
              scaleValue={0.97}
              hapticFeedback="medium"
              hitSlop={{ top: 4, bottom: 4 }}
              accessibilityLabel={tr('requests.acceptMessageRequest')}
              accessibilityRole="button"
            >
              <Text style={[styles.requestBtnAcceptText, t.requestBtnAcceptText]}>{tr('common.accept')}</Text>
            </AnimatedPressable>
          </View>
        </View>
      </View>
    </View>
  );
  // Delivery state is derived from the last stored message only — a
  // conversation fresh from the list endpoint carries a synthetic preview
  // message (sender 'system'), which yields no glyph. After a thread visit
  // or an optimistic send the real message is present and its status /
  // readStatus drives the check-clock-alert glyph truthfully.
  const lastStoredMessage = item.messages.length
    ? item.messages[item.messages.length - 1]
    : undefined;
  const conversationRow = (
    <InboxConversationRow
      displayTitle={safeDisplayTitle}
      lastMessage={item.lastMessage ?? ''}
      lastMessageTime={formatInboxTimestamp(item.lastMessageTime)}
      unread={!!item.unread}
      // Authoritative server count — honors read cursor, moderation, and
      // per-user deletions. Zero collapses to the plain unread dot when the
      // user only marked the thread unread manually.
      unreadCount={item.unreadCount && item.unreadCount > 0 ? item.unreadCount : undefined}
      deliveryStatus={deriveInboxDeliveryStatus(lastStoredMessage)}
      isPinned={!!item.isPinned}
      isMuted={isMuted}
      isGroup={isGroup}
      memberCount={isGroup ? item.participantIds?.length : undefined}
      draftText={item.draftText}
      itemId={item.itemId}
      itemThumbUri={itemThumbUri}
      contextThumbUri={contextThumbUri}
      commerceStatusLabel={commerceBadge?.label}
      commerceStatusTone={commerceBadge?.tone}
      // Server-computed direction of the newest visible message. Undefined (older
      // payloads) renders nothing, never a guessed badge.
      replyKind={item.lastMessageReplyType}
      // Repeat-trade signal — the server only emits these counts when > 0 and only
      // for commerce the viewer is a party to, so an absent count is "cannot
      // prove", not "zero".
      signalLabel={
        (item.context?.counterparty?.priorPurchasesFromSeller ?? 0) > 0
          ? tr('inbox.boughtBefore')
          : (item.context?.counterparty?.priorCompletedOrders ?? 0) > 0
            ? tr('inbox.soldBefore')
            : undefined
      }
      isTyping={isTyping}
      avatarElement={avatarEl}
      onPress={() => onOpenConversation(item.id)}
      onLongPress={() => onQuickActions(item.id)}
      testID={index === 0 ? 'golden-inbox-first-conversation' : undefined}
    />
  );
  return (
    <View>
      {isRequest ? requestRow : (
        <SwipeableRow
          accessibilityLabel={safeDisplayTitle}
          accessibilityHint={tr('inbox.rowHint')}
          // The same handlers the inner row uses — the row is a single
          // grouped accessibility element, so activate/longpress and the
          // swipe actions are dispatched through SwipeableRow's
          // accessibilityActions. Touches that land on the inner
          // pressable still resolve to it first (responder negotiation).
          onPress={() => onOpenConversation(item.id)}
          onLongPress={() => onQuickActions(item.id)}
          leftAction={{
            icon: 'checkmark-done-outline',
            label: item.unread ? tr('inbox.markRead') : tr('inbox.markUnread'),
            onPress: () => onToggleRead(item.id),
            color: colors.brand,
          }}
          rightAction={{
            icon: 'archive-outline',
            label: tr('inbox.archive'),
            onPress: () => onArchive(item.id),
            color: colors.surfaceAlt,
          }}
        >
          {conversationRow}
        </SwipeableRow>
      )}
      {!isRequest && <View style={[styles.rowSeparator, t.rowSeparator]} />}
    </View>
  );
}

export const InboxRow = React.memo(InboxRowBase);

const styles = StyleSheet.create({
  rowSeparator: {
    height: StyleSheet.hairlineWidth,
    // Starts where the row's text column starts: container inset + the
    // declared 56dp avatar column + the row's own gap. Reading the same
    // constant the row's leading slot uses keeps the two from drifting.
    marginLeft: Space.md + INBOX_AVATAR_SLOT_WIDTH + Space.sm,
    marginRight: Space.md,
  },
  groupAvatar: {
    width: AvatarSize.thread,
    height: AvatarSize.thread,
    borderRadius: RadiusRoleValue.pillAvatar,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    overflow: 'hidden',
  },
  groupAvatarImage: {
    width: AvatarSize.thread,
    height: AvatarSize.thread,
    borderRadius: RadiusRoleValue.pillAvatar,
  },
  groupAvatarText: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: FontFamily.bold,
  },
  botIndicator: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: Control.iconCompact,
    height: Control.iconCompact,
    borderRadius: RadiusRoleValue.pillAvatar,
    borderWidth: Stroke.emphasis,
    justifyContent: 'center',
    alignItems: 'center',
  },
  messageBody: { flex: 1, justifyContent: 'center', gap: Space.xxs },
  messageTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: Space.xs,
    alignItems: 'center',
  },
  nameText: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  nameUnread: {
    fontFamily: FontFamily.bold,
  },
  snippet: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.regular,
    lineHeight: TypographyV2.body.lineHeight,
    flex: 1,
  },
  contextThumb: {
    width: Space.lg + Space.xs,
    height: Space.lg + Space.xs,
    borderRadius: RadiusRoleValue.compactControl,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  contextThumbImage: {
    width: Space.lg + Space.xs,
    height: Space.lg + Space.xs,
  },
  requestListingContext: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    marginTop: Space.xs,
  },
  requestListingText: {
    fontFamily: FontFamily.semibold,
  },
  requestRowAccent: {
    borderLeftWidth: Stroke.emphasis,
    marginHorizontal: Space.md,
    marginVertical: Space.xs,
    borderRadius: RadiusRoleValue.mediaThumbnail,
  },
  requestRowInner: {
    flexDirection: 'row',
    gap: Space.sm,
    alignItems: 'center',
    paddingVertical: Space.smPlus,
    paddingHorizontal: Space.md,
    paddingLeft: Space.md - 2,
    minHeight: 68,
  },
  requestActions: {
    flexDirection: 'row',
    gap: Space.sm,
    marginTop: Space.sm,
  },
  requestBtnDecline: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Space.smPlus,
    borderRadius: RadiusRoleValue.compactControl,
    borderWidth: StyleSheet.hairlineWidth,
  },
  requestBtnDeclineText: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.semibold,
  },
  requestBtnAccept: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Space.smPlus,
    borderRadius: RadiusRoleValue.compactControl,
  },
  requestBtnAcceptText: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.semibold,
  },
});
