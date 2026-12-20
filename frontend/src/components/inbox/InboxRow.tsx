import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Control, RowGeometry, Stroke, FontFamily, AvatarSize } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { AvatarRing } from '../chat/AvatarRing';
import { InboxConversationRow, INBOX_AVATAR_SLOT_WIDTH } from '../chat/InboxConversationRow';
import type { Conversation } from '../../domain';
import { colorForId, initialsFromName } from '../../utils/avatarColor';
import { deriveInboxCommerceBadge } from '../../utils/conversationClassification';
import { useConversationTyping } from '../../services/realtimeClient';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useStore } from '../../store/useStore';
import { messageHitsMutedWords } from '../../utils/mutedWords';
import { formatInboxTimestamp, deriveInboxDeliveryStatus } from './inboxViewModels';

function ListingContextThumbnail({ uri }: { uri?: string | null }) {
  const { colors } = useAppTheme();
  const listingThemed = useMemo(() => ({
    contextThumb: { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
  }), [colors]);
  if (!uri) {
    return (
      <View style={[styles.contextThumb, listingThemed.contextThumb]} accessible={false} importantForAccessibility="no-hide-descendants">
        <AppIcon concept="cart" size="xs" color="textMuted" decorative />
      </View>
    );
  }
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants">
      <CachedImage
        uri={uri}
        style={styles.contextThumbImage}
        containerStyle={[styles.contextThumb, listingThemed.contextThumb]}
        contentFit="cover"
      />
    </View>
  );
}

export interface InboxRowProps {
  item: Conversation;
  index: number;
  currentUserId?: string;
  participantNameLookup: Map<string, string>;
  isRequest: boolean;
  isArchived?: boolean;
  requestActionsDisabled?: boolean;
  isMuted: boolean;
  profileMediaOverrides: Record<string, { avatar: string | null; cover: string | null }>;
  itemThumbUri?: string | null;
  itemListingTitle?: string;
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
  isArchived = false,
  requestActionsDisabled = false,
  isMuted,
  profileMediaOverrides,
  itemThumbUri,
  itemListingTitle,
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
    requestTime: { color: colors.textMuted },
    requestRowAccent: { borderLeftColor: colors.brand },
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

  // Wave 98 — receiver-side muted-word preview suppression. The inbox row
  // previews the newest message; when that preview hits one of the viewer's
  // muted words, the row shows the neutral line instead of the content. The
  // conversation is untouched — this is what the RECEIVER sees, and opening
  // the thread still works exactly as before.
  const mutedWords = useStore((s) => s.mutedWords);
  const previewText = messageHitsMutedWords(item.lastMessage, mutedWords)
    ? tr('mutedWords.previewHidden')
    : item.lastMessage ?? '';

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
        <View style={styles.requestAvatarSlot}>
          {avatarEl}
        </View>
        <View style={styles.messageBody}>
          <View style={styles.messageTop}>
            <Text style={[styles.nameText, t.nameText, styles.nameUnread]} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{displayTitle}</Text>
            <Text style={[styles.requestTime, t.requestTime]} numberOfLines={1}>
              {formatInboxTimestamp(item.lastMessageTime)}
            </Text>
          </View>
          <Text style={[styles.snippet, t.snippet]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{previewText}</Text>
          {(item.context?.listing || item.itemId) && (
            <View style={styles.requestListingContext}>
              <ListingContextThumbnail uri={contextThumbUri ?? itemThumbUri} />
              <Text style={[styles.requestListingText, { color: colors.textSecondary }]} numberOfLines={1}>
                {item.context?.listing?.title ?? itemListingTitle ?? tr('requests.aboutListing')}
              </Text>
            </View>
          )}
          <View style={styles.requestActions}>
            <AnimatedPressable
              style={[styles.requestBtnDecline, t.requestBtnDecline]}
              onPress={() => onDeclineRequest(item.id)}
              disabled={requestActionsDisabled}
              activeOpacity={0.85}
              scaleValue={0.97}
              hapticFeedback="light"
              hitSlop={{ top: 4, bottom: 4 }}
              accessibilityLabel={tr('requests.declineMessageRequest')}
              accessibilityRole="button"
              accessibilityState={{ disabled: requestActionsDisabled }}
            >
              <Text style={[styles.requestBtnDeclineText, t.requestBtnDeclineText]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{tr('common.decline')}</Text>
            </AnimatedPressable>
            <AnimatedPressable
              style={[styles.requestBtnAccept, t.requestBtnAccept]}
              onPress={() => onAcceptRequest(item.id)}
              disabled={requestActionsDisabled}
              activeOpacity={0.85}
              scaleValue={0.97}
              hapticFeedback="medium"
              hitSlop={{ top: 4, bottom: 4 }}
              accessibilityLabel={tr('requests.acceptMessageRequest')}
              accessibilityRole="button"
              accessibilityState={{ disabled: requestActionsDisabled }}
            >
              <Text style={[styles.requestBtnAcceptText, t.requestBtnAcceptText]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{tr('common.accept')}</Text>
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
      lastMessage={previewText}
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
      accessibilityHint={isArchived ? undefined : tr('inbox.rowHint')}
      swipeActions={{
        left: {
          icon: 'checkmark-done-outline',
          label: item.unread ? tr('inbox.markRead') : tr('inbox.markUnread'),
          onPress: () => onToggleRead(item.id),
          color: colors.brand,
        },
        right: {
          icon: isArchived ? 'arrow-undo-outline' : 'archive-outline',
          label: isArchived ? tr('common.restore') : tr('inbox.archive'),
          onPress: () => onArchive(item.id),
          color: colors.surfaceAlt,
        },
      }}
      testID={index === 0 ? 'golden-inbox-first-conversation' : undefined}
    />
  );
  return (
    <View>
      {isRequest ? requestRow : conversationRow}
      {/* One row grammar: request rows and conversation rows both end on the
          same hairline, aligned to the same 56dp-derived text column. */}
      <View style={[styles.rowSeparator, t.rowSeparator]} />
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
  // The request row uses the same 56dp leading column as the conversation row
  // so both text baselines start at the same x and share one hairline grammar.
  requestAvatarSlot: {
    width: INBOX_AVATAR_SLOT_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // One metadata rung for the list: the request row's timestamp uses the same
  // tabular figures and type rung as InboxConversationRow's timestamp.
  requestTime: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'] as ['tabular-nums'],
  },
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
  // Flat request row: the brand rail is the only attention accent. No tinted
  // card fill and no rounded card shell — the row ends on the same hairline
  // as every conversation row below it.
  requestRowAccent: {
    borderLeftWidth: Stroke.emphasis,
    marginLeft: Space.md - Stroke.emphasis,
    marginRight: Space.md,
  },
  requestRowInner: {
    flexDirection: 'row',
    gap: Space.sm,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Space.xsSm,
    paddingLeft: 0,
    // RowGeometry.withMedia: the same inbox row class and the same 48dp avatar column. What makes this one
    // taller is its own content — the request copy, then its action buttons — so it declares the media floor
    // and lets the rest be what it is. 68 was a hand-typed guess at that total.
    minHeight: RowGeometry.withMedia,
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
    minHeight: Control.row,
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
    minHeight: Control.row,
    paddingVertical: Space.smPlus,
    borderRadius: RadiusRoleValue.compactControl,
  },
  requestBtnAcceptText: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.semibold,
  },
});
