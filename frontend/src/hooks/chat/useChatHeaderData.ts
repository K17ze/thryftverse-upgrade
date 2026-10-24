import { useCallback, useMemo } from "react";

import { unblockUser, PublicProfileUser } from "../../services/profileApi";
import { usePublicProfileQuery } from "../../platform/server/usePublicProfileQuery";
import { usePeerPresence } from "../../services/realtimeClient";

import { useToast } from "../../context/ToastContext";
import { useStore, type User } from "../../store/useStore";

import { useAppTranslation } from "../../i18n/useAppTranslation";
import { describeChatActivityLine } from "../../utils/chatActivityLine";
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
   * claims (domain/chatHeaderSignal.ts), or null when the system has nothing to state. What is
   * happening in the thread right now - someone composing, how many people are in a group, what
   * the backend last saw of the peer - is worded by the shared activity-line resolver
   * (utils/chatActivityLine.ts) out of the messaging catalogue, in the language the reader is
   * reading. The peer's published seller record takes the line when nothing live is known. When
   * neither is known the header is quiet: it used to carry a neutral label there
   * ("Marketplace message"), which named what the screen already was (§11, §4).
   */
  topBarSignal: ChatHeaderSignal | null;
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
  // Everything else this header says about the conversation - who is composing, how many
  // people are in a group, what the backend last saw of the peer, and what to call a thread
  // when none of that is known - is worded by the messaging catalogue, the namespace the inbox
  // row, the conversation info sheet and the composer already read those claims from.
  const { t: messaging } = useAppTranslation("messaging");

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

  // The name the header falls back to when no participant record resolved. It is the same
  // string the inbox row falls back to (components/inbox/InboxRow.tsx), from the same
  // namespace, so one person who cannot be named is named the same way on both surfaces.
  const unnamedParticipant = () => messaging('messaging:common.thryftUser');

  const sellerHandle = resolvedPartnerId
    ? (partnerProfile?.displayName || partnerProfile?.username || partnerSummary?.displayName || partnerSummary?.username || userLookup.get(resolvedPartnerId) || unnamedParticipant())
    : unnamedParticipant();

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
    ? (conversation?.title?.trim() || messaging('messaging:common.untitledGroup'))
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

  // The live line under the title is one claim, and it is worded by the resolver that owns
  // it (utils/chatActivityLine.ts) out of the messaging catalogue. What this file decides is
  // only which claim the record supports: someone composing now, how many people are in a
  // group, or what the backend last saw of the peer - "Online now" from the live presence
  // feed, a last-seen time from their persisted profile, and nothing at all when presence is
  // unknown or the peer hides their activity status.
  const liveLine = useMemo(
    () =>
      describeChatActivityLine(messaging, isTyping
        ? { kind: 'typing' }
        : isGroup
          ? { kind: 'members', count: conversation?.participantIds?.length }
          : {
              kind: 'presence',
              isOnline: peerPresence?.isOnline,
              lastSeenAt: peerPresence?.lastSeenAt,
            }),
    [conversation?.participantIds, isGroup, isTyping, messaging, peerPresence],
  );

  const isPartnerOnline = !isGroup && peerPresence?.isOnline === true;

  // One line, filled by the strongest thing the system can truthfully say. What is happening
  // in the thread right now outranks a standing because it is about this conversation at this
  // moment; the standing is what takes the line when nothing live is known. When neither is
  // known the line is absent, and ChatTopBar draws nothing under the title - which is what it
  // already does with a null signal, and what the reference header does when its `signal`
  // field carries no claim (domain/chatHeaderSignal.ts).
  const topBarSignal = useMemo<ChatHeaderSignal | null>(() => {
    if (liveLine) return liveLine;
    if (partnerStanding) {
      return {
        kind: 'standing',
        text: partnerStanding.phrase,
        spoken: partnerStanding.spoken,
      };
    }
    return null;
  }, [liveLine, partnerStanding]);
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
