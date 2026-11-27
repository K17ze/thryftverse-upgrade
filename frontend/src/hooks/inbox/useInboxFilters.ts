import { useEffect, useMemo, useState } from 'react';
import { useBackendData } from '../../context/BackendDataContext';
import { useStore } from '../../store/useStore';
import { classifyConversation } from '../../utils/conversationClassification';
import { selectInboxConversations } from '../../components/inbox/inboxViewModels';
import type { InboxSegment } from './types';

/**
 * Owns the inbox filter surface state (search, segment rail, expanded
 * secondary filters, listing-scoped filter) and the derived conversation
 * projections: participant name lookup, the listing-scoped subset, the
 * visible sorted list, and the per-segment unread badge counts.
 */
export function useInboxFilters(routeListingId?: string) {
  const currentUser = useStore((state) => state.currentUser);
  const conversations = useStore((state) => state.conversations);
  const archivedIds = useStore((state) => state.archivedConversationIds);
  const messageRequests = useStore((state) => state.messageRequests);
  const { listings } = useBackendData();

  // ── Listing context filter (P2-06) ──
  // When navigated from ManageListing → Questions, the inbox scopes to
  // conversations about that specific listing. A local state override
  // lets the user clear the filter via "Show all" without navigating away.
  const [listingFilterId, setListingFilterId] = useState<string | undefined>(routeListingId);

  const [searchQuery, setSearchQuery] = useState('');
  const [segment, setSegment] = useState<InboxSegment>('all');
  const [filterExpanded, setFilterExpanded] = useState(false);

  useEffect(() => {
    setListingFilterId(routeListingId);
    if (!routeListingId) return;
    // A listing handoff starts from its conversations, even if the mounted
    // Inbox was previously displaying Archive or another search.
    setSearchQuery('');
    setSegment('all');
    setFilterExpanded(false);
  }, [routeListingId]);

  const participantNameLookup = useMemo(() => {
    const map = new Map<string, string>();
    map.set('me', currentUser?.username ?? 'you');
    if (currentUser?.id) {
      map.set(currentUser.id, currentUser.username);
    }
    for (const conversation of conversations) {
      for (const participant of conversation.participantProfiles ?? []) {
        map.set(participant.id, participant.displayName || participant.username);
      }
    }
    return map;
  }, [conversations, currentUser?.id, currentUser?.username]);

  // ── Listing-scoped filter ──
  // When a listingId filter is active, only conversations whose context
  // listing or itemId matches are shown. The filter is applied before
  // segment/search so the user sees a focused subset.
  const filteredByListing = useMemo(() => {
    if (!listingFilterId) return conversations;
    return conversations.filter((c) => {
      const contextListingId = c.context?.listing?.id;
      return contextListingId === listingFilterId || c.itemId === listingFilterId;
    });
  }, [conversations, listingFilterId]);

  const filteredListingTitle = useMemo(() => {
    if (!listingFilterId) return null;
    const listing = listings.find((l) => l.id === listingFilterId);
    return listing?.title
      ?? filteredByListing.find((conversation) => conversation.context?.listing?.id === listingFilterId)?.context?.listing?.title
      ?? null;
  }, [listings, listingFilterId, filteredByListing]);

  const visibleConversations = useMemo(() => selectInboxConversations({
    conversations: filteredByListing,
    archivedIds,
    requestIds: messageRequests,
    segment,
    searchQuery,
    currentUserId: currentUser?.id,
    participantNames: participantNameLookup,
  }), [filteredByListing, searchQuery, segment, currentUser?.id, participantNameLookup, archivedIds, messageRequests]);

  const buyingUnreadCount = useMemo(
    () => filteredByListing.filter(
      (c) => !archivedIds.includes(c.id) && !messageRequests.includes(c.id) && c.unread && classifyConversation(c, currentUser?.id).isBuying
    ).length,
    [filteredByListing, archivedIds, messageRequests, currentUser?.id]
  );
  const sellingUnreadCount = useMemo(
    () => filteredByListing.filter(
      (c) => !archivedIds.includes(c.id) && !messageRequests.includes(c.id) && c.unread && classifyConversation(c, currentUser?.id).isSelling
    ).length,
    [filteredByListing, archivedIds, messageRequests, currentUser?.id]
  );
  const requestsCount = listingFilterId
    ? filteredByListing.filter((conversation) => messageRequests.includes(conversation.id)).length
    : messageRequests.length;

  return {
    listingFilterId,
    setListingFilterId,
    filteredListingTitle,
    searchQuery,
    setSearchQuery,
    segment,
    setSegment,
    filterExpanded,
    setFilterExpanded,
    participantNameLookup,
    visibleConversations,
    buyingUnreadCount,
    sellingUnreadCount,
    requestsCount,
    messageRequests,
  };
}
