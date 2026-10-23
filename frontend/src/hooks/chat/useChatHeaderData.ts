import { useCallback, useMemo } from "react";

import { unblockUser, PublicProfileUser } from "../../services/profileApi";
import { usePublicProfileQuery } from "../../platform/server/usePublicProfileQuery";
import { usePeerPresence } from "../../services/realtimeClient";

import { useToast } from "../../context/ToastContext";
import { useStore, type User } from "../../store/useStore";

import { t, getI18nLocale } from "../../i18n";
import { useAppTranslation } from "../../i18n/useAppTranslation";
import { formatRelativeTime } from "../../utils/dateFormat";
import { describeSellerStanding } from "../../utils/sellerStanding";

import type { ChatHeaderSignal } from "../../domain/chatHeaderSignal";
import type { Conversation } from "../../domain";

export interface UseChatHeaderDataOptions {
  conversation: Conversation | undefined;
  isGroup: boolean;
  routePartnerUserId?: string;
  currentUser: User | null | undefined;
  /** Sender-id → display-name map (owned by useHydratedChatMessages). */
  userLookup: Map<string, string>;
  isTyping: boolean;
}

export interface UseChatHeaderDataResult {
  resolvedPartnerId: string | null;
  partnerProfile: PublicProfileUser | null;
  partnerSummary:
    | NonNullable<Conversation["participantProfiles"]>[number]
    | undefined;
  sellerHandle: string;
  avatarUri: string | null;
  topBarTitle: string;
  /**
   * The one thing this header is allowed to state about the conversation, typed by what it
   * claims (domain/chatHeaderSignal.ts). Presence when the backend reports presence; the
   * peer's published seller record when the system has nothing live to say; a neutral label
   * when it has neither. It is never a placeholder standing in for an unknown.
   */
  topBarSignal: ChatHeaderSignal;
  topBarInitials: string;
  /** True only while the backend confirms the DM peer is online. */
  isPartnerOnline: boolean;
  isPartnerBlocked: boolean;
  handleUnblockPartner: () => void;
}

/**
 * Chat header data — partner resolution, public profile fetch, display
 * handle, avatar, top-bar strings, and blocked-partner state. Verbatim
 * derivation extracted from ChatScreen; inputs come from the orchestrator.
 */
export function useChatHeaderData({
  conversation,
  isGroup,
  routePartnerUserId,
  currentUser,
  userLookup,
  isTyping,
}: UseChatHeaderDataOptions): UseChatHeaderDataResult {
  const blockedUsers = useStore((state) => state.blockedUsers);
  const addBlockedUser = useStore((state) => state.addBlockedUser);
  const removeBlockedUser = useStore((state) => state.removeBlockedUser);
  const setConversationBlocked = useStore((state) => state.setConversationBlocked);
  const profileMediaOverrides = useStore(
    (state) => state.profileMediaOverrides,
  );
  // The seller's standing is worded by the catalogue, in the same namespace the item card,
  // the seller card and the listing card use it from (utils/sellerStanding.ts).
  const { t: catalogue } = useAppTranslation("commerce");

  const resolvedPartnerId = useMemo(() => {
    if (isGroup) return null;

    if (routePartnerUserId) return routePartnerUserId;

    if (conversation?.sellerId) return conversation.sellerId;

    return (
      conversation?.participantIds?.find(
        (id) => id !== "me" && id !== currentUser?.id,
      ) ?? null
    );
  }, [
    conversation?.participantIds,
    conversation?.sellerId,
    currentUser?.id,
    isGroup,
    routePartnerUserId,
  ]);

  // Live dyad presence — snapshot from the conversation presence endpoint
  // plus `presence.update` realtime events. `null` while undetermined or
  // when the peer hides their activity status; the header renders nothing
  // in that case (never a fabricated indicator).
  const peerPresence = usePeerPresence(
    isGroup ? undefined : conversation?.id,
    isGroup ? null : resolvedPartnerId,
  );

  // The partner's record is read through the same server query the profile page and the
  // creator header use (platform/server/usePublicProfileQuery → GET the profile aggregate),
  // not through a fetch owned by this screen. One cache key, one authority: the same person
  // resolves to the same record whoever is looking, and the standing the header states is the
  // aggregate's published review facts rather than anything this screen assembled.
  const profileQuery = usePublicProfileQuery(isGroup ? null : resolvedPartnerId);
  const partnerProfile: PublicProfileUser | null = profileQuery.data ?? null;

  const partnerSummary = resolvedPartnerId
    ? conversation?.participantProfiles?.find((participant) => participant.id === resolvedPartnerId)
    : undefined;

  const isPartnerBlocked = !isGroup && resolvedPartnerId
    ? blockedUsers.includes(resolvedPartnerId) || Boolean(conversation?.isBlocked)
    : false;

  const { show } = useToast();

  const handleUnblockPartner = useCallback(() => {
    if (!resolvedPartnerId) return;
    const partnerId = resolvedPartnerId;
    const conversationId = conversation?.id;
    removeBlockedUser(partnerId);
    if (conversationId) setConversationBlocked(conversationId, false);
    unblockUser(partnerId).catch(() => {
      // Roll back the optimistic unblock — without the server write the
      // partner stays blocked and the banner must not pretend otherwise.
      addBlockedUser(partnerId);
      if (conversationId) setConversationBlocked(conversationId, true);
      show('Could not unblock — try again', 'error');
    });
  }, [resolvedPartnerId, conversation?.id, addBlockedUser, removeBlockedUser, setConversationBlocked, show]);

  const sellerHandle = resolvedPartnerId
    ? (partnerProfile?.displayName || partnerProfile?.username || partnerSummary?.displayName || partnerSummary?.username || userLookup.get(resolvedPartnerId) || t('chat.fallbackUserName'))
    : t('chat.fallbackUserName');

  const avatarUri = !isGroup
    ? conversation?.avatar ||
      (resolvedPartnerId
        ? profileMediaOverrides[resolvedPartnerId]?.avatar
        : undefined) ||
      partnerProfile?.avatar ||
      partnerSummary?.avatar ||
      null
    : conversation?.avatar ?? null;
  const topBarTitle = isGroup
    ? (conversation?.title ?? t('chat.groupChatLabel'))
    : sellerHandle;
  // The standing comes from the profile aggregate's published review facts - the same
  // ratingAverage / reviewCount pair the seller's own profile page renders. A null
  // ratingAverage means the record states nothing, and describeSellerStanding returns null, so
  // the header states nothing either: no zero, no invented number (§11).
  //
  // It is stated here only when the thread has no item card to state it on. A thread bound to a
  // listing renders ChatListingContextBar, which now carries the standing of that listing's owner
  // from the server projection - the same claim, in the place a marketplace card is read from
  // (AGENTS.md §36.3: search card → PDP → checkout; eBay's conversation payload carries the item
  // card and its trust line, not a reputation field in TitleBar). Two surfaces saying it at once
  // is the duplicate-claim tell §4 names. The seat is the other half of the reason: a
  // profile aggregate is a *seller's* record, and in a thread about a listing the peer is very
  // often the buyer - calling them "4.8 · 34 reviews" there would attribute a seller's record to
  // the wrong person. On the item card the claim is about the item's owner, whoever that is.
  const itemCardCarriesStanding = !isGroup && Boolean(conversation?.context?.listing);
  const partnerStanding = useMemo(
    () =>
      isGroup || itemCardCarriesStanding
        ? null
        : describeSellerStanding(catalogue, {
            rating: profileQuery.aggregate?.stats?.ratingAverage,
            reviewCount: profileQuery.aggregate?.stats?.reviewCount,
          }),
    [catalogue, isGroup, itemCardCarriesStanding, profileQuery.aggregate],
  );

  // Presence subtitle is only derived from a real backend signal: "Online"
  // while the peer is connected, "Active {time}" from their persisted
  // last-seen, and the plain context label when presence is unknown or the
  // peer hides their activity status.
  const presenceSubtitle = !isGroup && peerPresence
    ? peerPresence.isOnline
      ? t('chat.presence.online')
      : peerPresence.lastSeenAt
        ? t('chat.presence.lastActive', {
            time: formatRelativeTime(peerPresence.lastSeenAt, getI18nLocale()),
          })
        : null
    : null;

  const isPartnerOnline = !isGroup && peerPresence?.isOnline === true;

  // One line, filled by the strongest thing the system can truthfully say. A live presence
  // fact outranks a standing because it is about this conversation right now; the standing is
  // what takes the line when nothing live is known — replacing the generic label that used to
  // stand there — and the neutral label remains only when neither is known.
  const topBarSignal = useMemo<ChatHeaderSignal>(() => {
    if (isTyping) return { kind: 'typing', text: 'typing…' };
    if (isGroup) {
      return {
        kind: 'members',
        text: `${conversation?.participantIds?.length ?? 0} members`,
      };
    }
    if (presenceSubtitle) return { kind: 'presence', text: presenceSubtitle };
    if (partnerStanding) {
      return {
        kind: 'standing',
        text: partnerStanding.phrase,
        spoken: partnerStanding.spoken,
      };
    }
    return { kind: 'none', text: t('chat.marketplaceChatLabel') };
  }, [conversation?.participantIds, isGroup, isTyping, partnerStanding, presenceSubtitle]);
  const topBarInitials = isGroup
    ? (conversation?.title
        ?.split(" ")
        .map((w) => w[0])
        .join("")
        .slice(0, 2)
        .toUpperCase() ?? "G")
    : sellerHandle.slice(0, 2).toUpperCase();

  return {
    resolvedPartnerId,
    partnerProfile,
    partnerSummary,
    sellerHandle,
    avatarUri,
    topBarTitle,
    topBarSignal,
    topBarInitials,
    isPartnerOnline,
    isPartnerBlocked,
    handleUnblockPartner,
  };
}
