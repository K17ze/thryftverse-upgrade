/**
 * useConversationCommerce — offers, commerce events, payment warnings.
 *
 * Owns:
 * - Accept/decline/counter offer handlers (optimistic + revert on API failure)
 * - Offer expired handler
 * - Commerce state navigation (order detail)
 *
 * Per spec 16: Commerce system events use quiet event cards.
 * Per AGENTS.md §11: Optimistic updates revert on API failure so UI tells the truth.
 *
 * Offer mutations follow the unknown-outcome contract (§37.7): only the
 * route's own 4xx answers are knowable refusals — a dropped response, a
 * timeout, a 5xx or an offline queue marker leaves the outcome unknown. An
 * unknown outcome is never a failure toast and never a fabricated accepted
 * state: the card enters the quiet reconciling state and resolves against
 * the server's own record (idempotent accept replay / offer-row re-fetch)
 * before anything is claimed.
 */

import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { acceptListingOfferOnApi, cancelListingOfferOnApi, declineListingOfferOnApi, fetchListingOffersFromApi } from "../../services/listingOffersApi";
import type { AcceptListingOfferResult } from "../../services/listingOffersApi";
import { queryKeys } from "../../platform/server/queryKeys";
import type { ListingDetailResult } from "../../platform/product/useListingQueries";
import { useBackendData } from "../../context/BackendDataContext";
import { namespaceT } from "../../i18n/i18n";
import { useStore } from "../../store/useStore";
import { classifyOfferMutationError } from "../../services/offerMutationOutcome";

import type { ConversationContext } from "../../domain";
import type { Message } from "./types";

const MESSAGE_OFFER_TO_CONTEXT_STATUS: Record<string, ConversationContext["offer"] extends infer T ? T extends { status: infer S } ? S : never : never> = {
  pending: "pending",
  countered: "countered",
  accepted: "accepted",
  declined: "rejected",
  expired: "expired",
  cancelled: "withdrawn",
};

// The refusal-vs-unknown classification lives in
// `services/offerMutationOutcome` — the same ladder the Offers screen
// consumes, so the two surfaces cannot drift into two dialects of the
// unknown-outcome contract (§37.7).

interface UseConversationCommerceOptions {
  messages: Message[];
  setMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  routeItemId?: string;
  conversationItemId?: string;
  /**
   * The conversation being viewed. Threaded into the offer create/counter
   * payloads so `listing_offers.conversation_id` links the negotiation to
   * this thread (drives the offer badge in ChatListingContextBar). The
   * counter endpoint also inherits the parent offer's conversation_id
   * server-side when this is absent, so callers that don't pass it degrade
   * gracefully.
   */
  conversationId?: string;
  context?: ConversationContext;
  onUpdateContext?: (context: ConversationContext) => void;
  show: (msg: string, type: "success" | "error" | "info") => void;
  haptic: { light: () => void; medium: () => void };
  navigation: {
    navigate: (screen: string, params?: Record<string, unknown>) => void;
  };
}

export function useConversationCommerce({
  messages,
  setMessages,
  routeItemId,
  conversationItemId,
  conversationId,
  context,
  onUpdateContext,
  show,
  haptic,
  navigation,
}: UseConversationCommerceOptions) {
  const queryClient = useQueryClient();
  const { refreshListings } = useBackendData();
  const currentUserId = useStore((s) => s.currentUser?.id);

  const handleAcceptOffer = useCallback(
    async (msgId: string) => {
      const msg = messages.find((m) => m.id === msgId);
      const offerId = msg?.offer?.offerId;
      if (!offerId) {
        show(namespaceT('messaging')('outcomes.offerMissingReference'), "error");
        return;
      }

      haptic.medium();

      const prevStatus = msg?.offer?.status;
      const linkedItemId = routeItemId || conversationItemId;

      // The optimistic flip is the tap's immediate feedback, not a claim:
      // it survives only while the server has not answered otherwise.
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId && m.offer
            ? { ...m, offer: { ...m.offer, status: "accepted" as const } }
            : m,
        ),
      );

      if (context?.offer && onUpdateContext) {
        onUpdateContext({ ...context, offer: { ...context.offer, status: "accepted" } });
      }

      const revert = () => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId && m.offer
              ? { ...m, offer: { ...m.offer, status: prevStatus ?? "pending" } }
              : m,
          ),
        );
        if (context?.offer && onUpdateContext) {
          const revertedStatus = prevStatus ? MESSAGE_OFFER_TO_CONTEXT_STATUS[prevStatus] ?? "pending" : "pending";
          onUpdateContext({ ...context, offer: { ...context.offer, status: revertedStatus } });
        }
      };

      // The server confirmed the accept — fresh or idempotent replay. This
      // is the only path allowed to keep the accepted state.
      const confirm = (result: AcceptListingOfferResult) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId && m.offer
              ? { ...m, offer: { ...m.offer, status: "accepted" as const }, status: "sent" as const }
              : m,
          ),
        );
        if (context?.offer && onUpdateContext) {
          onUpdateContext({ ...context, offer: { ...context.offer, status: "accepted" } });
        }
        if (linkedItemId) {
          // Accepting creates an order and commits the listing server-side —
          // same propagation as checkout settlement: the cached listing
          // detail, the seller's listings pages, and the discovery feed.
          void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(linkedItemId) });
          const cached = queryClient.getQueryData<ListingDetailResult>(
            queryKeys.listing.detail(linkedItemId),
          );
          // The accepter is the seller — the cached detail's sellerId is
          // authoritative, with the current user as fallback.
          const sellerId = cached?.listing?.sellerId ?? currentUserId;
          if (sellerId) {
            void queryClient.invalidateQueries({ queryKey: queryKeys.user.listingsAll(sellerId) });
          }
          void refreshListings();
        }
        // The actor here is the SELLER. Accept creates a real order +
        // reservation and returns a checkout payload — navigate to the
        // order that was just created, never to a fresh listing checkout.
        // Seam: CheckoutScreen cannot consume an orderId yet (parallel
        // refactor); OrderDetail's capability resolver renders the
        // "Complete payment" action for the buyer once checkout accepts
        // order-scoped entry.
        const orderId = result.checkout?.orderId;
        if (orderId) {
          navigation.navigate("OrderDetail", { orderId });
        } else {
          show(namespaceT('messaging')('outcomes.offerAcceptedOrderUnavailable'), "info");
        }
      };

      try {
        confirm(await acceptListingOfferOnApi(offerId));
        return;
      } catch (error) {
        const outcome = classifyOfferMutationError(error);
        if (outcome.kind === "refused") {
          // The route answered: a knowable refusal. Revert the guess and
          // surface the server's own wording — never a generic failure.
          revert();
          show(outcome.message, "error");
          return;
        }
        // Unknown outcome (§37.7): the request may have committed. The card
        // must not claim an acceptance it has no evidence for, and the drop
        // is not a failure either — quiet checking state, then resolve by
        // replaying the idempotent accept. The backend returns
        // idempotentReplay with the bound checkout payload when the dropped
        // request committed, so convergence names the SAME order — never a
        // duplicate — and a request that never landed is accepted now,
        // which is what the tap asked for.
        revert();
        setMessages((prev) =>
          prev.map((m) => (m.id === msgId ? { ...m, status: "reconciling" as const } : m)),
        );
        try {
          confirm(await acceptListingOfferOnApi(offerId));
        } catch (retryError) {
          const retry = classifyOfferMutationError(retryError);
          if (retry.kind === "refused") {
            // The replay reached the route — the outcome is known again.
            revert();
            setMessages((prev) =>
              prev.map((m) =>
                m.id === msgId && m.status === "reconciling"
                  ? { ...m, status: "sent" as const }
                  : m,
              ),
            );
            show(retry.message, "error");
            return;
          }
          // Still unknown — the bubble stays 'reconciling' and the next
          // thread sync or realtime offer event converges the card. No
          // toast: an unanswered request is not a failure the user caused.
        }
      }
    },
    [messages, setMessages, routeItemId, conversationItemId, context, onUpdateContext, show, haptic, navigation, queryClient, refreshListings, currentUserId],
  );

  const handleDeclineOffer = useCallback(
    async (msgId: string) => {
      const msg = messages.find((m) => m.id === msgId);
      const offerId = msg?.offer?.offerId;
      if (!offerId) {
        show(namespaceT('messaging')('outcomes.offerDeclineMissingReference'), "error");
        return;
      }

      haptic.light();

      const prevStatus = msg?.offer?.status;
      const linkedItemId = routeItemId || conversationItemId;

      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId && m.offer
            ? { ...m, offer: { ...m.offer, status: "declined" as const } }
            : m,
        ),
      );

      if (context?.offer && onUpdateContext) {
        onUpdateContext({ ...context, offer: { ...context.offer, status: "rejected" } });
      }

      const revert = () => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId && m.offer
              ? { ...m, offer: { ...m.offer, status: prevStatus ?? "pending" } }
              : m,
          ),
        );
        if (context?.offer && onUpdateContext) {
          const revertedStatus = prevStatus ? MESSAGE_OFFER_TO_CONTEXT_STATUS[prevStatus] ?? "pending" : "pending";
          onUpdateContext({ ...context, offer: { ...context.offer, status: revertedStatus } });
        }
      };

      const confirmDeclined = () => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId && m.offer
              ? { ...m, offer: { ...m.offer, status: "declined" as const }, status: "sent" as const }
              : m,
          ),
        );
        if (context?.offer && onUpdateContext) {
          onUpdateContext({ ...context, offer: { ...context.offer, status: "rejected" } });
        }
        // The listing's active-offer count dropped — invalidate its cached
        // detail so the social-proof line doesn't serve a stale count.
        if (linkedItemId) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(linkedItemId) });
        }
      };

      try {
        await declineListingOfferOnApi(offerId);
        confirmDeclined();
        return;
      } catch (error) {
        const outcome = classifyOfferMutationError(error);
        if (outcome.kind === "refused") {
          revert();
          show(outcome.message, "error");
          return;
        }
        // Unknown outcome — quiet checking, then resolve by re-fetching the
        // offer row. Its status is the server's truth: the dropped decline
        // committed, or the negotiation reached something else. A still-
        // pending or absent row leaves the bubble reconciling for the next
        // sync — never a failure toast, never a fabricated state.
        revert();
        setMessages((prev) =>
          prev.map((m) => (m.id === msgId ? { ...m, status: "reconciling" as const } : m)),
        );
        const listingId = msg?.offer?.listingId ?? linkedItemId;
        if (!listingId) return;
        try {
          const page = await fetchListingOffersFromApi(listingId);
          const row = page.offers.find((offer) => offer.id === offerId);
          if (row && row.status !== "pending") {
            // Server truth wins over the optimistic guess — whatever the
            // negotiation actually reached.
            setMessages((prev) =>
              prev.map((m) =>
                m.id === msgId && m.offer
                  ? { ...m, offer: { ...m.offer, status: row.status }, status: "sent" as const }
                  : m,
              ),
            );
            if (context?.offer && onUpdateContext) {
              onUpdateContext({
                ...context,
                offer: { ...context.offer, status: MESSAGE_OFFER_TO_CONTEXT_STATUS[row.status] ?? "pending" },
              });
            }
            if (linkedItemId) {
              void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(linkedItemId) });
            }
          }
        } catch {
          // The resolution read failed too — the bubble stays reconciling;
          // the next thread sync or realtime event converges the card.
        }
      }
    },
    [messages, setMessages, routeItemId, conversationItemId, context, onUpdateContext, show, haptic, queryClient],
  );

  // The buyer's exit on a seller-authored offer is cancel, not decline —
  // decline is seller-only server-side. Same lifecycle as handleDeclineOffer.
  const handleCancelOffer = useCallback(
    async (msgId: string) => {
      const msg = messages.find((m) => m.id === msgId);
      const offerId = msg?.offer?.offerId;
      if (!offerId) {
        show(namespaceT('messaging')('outcomes.offerCancelMissingReference'), "error");
        return;
      }

      haptic.light();

      const prevStatus = msg?.offer?.status;
      const linkedItemId = routeItemId || conversationItemId;

      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId && m.offer
            ? { ...m, offer: { ...m.offer, status: "cancelled" as const } }
            : m,
        ),
      );

      if (context?.offer && onUpdateContext) {
        onUpdateContext({ ...context, offer: { ...context.offer, status: "withdrawn" } });
      }

      const revert = () => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId && m.offer
              ? { ...m, offer: { ...m.offer, status: prevStatus ?? "pending" } }
              : m,
          ),
        );
        if (context?.offer && onUpdateContext) {
          const revertedStatus = prevStatus ? MESSAGE_OFFER_TO_CONTEXT_STATUS[prevStatus] ?? "pending" : "pending";
          onUpdateContext({ ...context, offer: { ...context.offer, status: revertedStatus } });
        }
      };

      const confirmCancelled = () => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId && m.offer
              ? { ...m, offer: { ...m.offer, status: "cancelled" as const }, status: "sent" as const }
              : m,
          ),
        );
        if (context?.offer && onUpdateContext) {
          onUpdateContext({ ...context, offer: { ...context.offer, status: "withdrawn" } });
        }
        if (linkedItemId) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(linkedItemId) });
        }
      };

      try {
        await cancelListingOfferOnApi(offerId);
        confirmCancelled();
        return;
      } catch (error) {
        const outcome = classifyOfferMutationError(error);
        if (outcome.kind === "refused") {
          revert();
          show(outcome.message, "error");
          return;
        }
        // Unknown outcome — same contract as decline: quiet checking, then
        // re-fetch the offer row and converge on the server's status.
        revert();
        setMessages((prev) =>
          prev.map((m) => (m.id === msgId ? { ...m, status: "reconciling" as const } : m)),
        );
        const listingId = msg?.offer?.listingId ?? linkedItemId;
        if (!listingId) return;
        try {
          const page = await fetchListingOffersFromApi(listingId);
          const row = page.offers.find((offer) => offer.id === offerId);
          if (row && row.status !== "pending") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === msgId && m.offer
                  ? { ...m, offer: { ...m.offer, status: row.status }, status: "sent" as const }
                  : m,
              ),
            );
            if (context?.offer && onUpdateContext) {
              onUpdateContext({
                ...context,
                offer: { ...context.offer, status: MESSAGE_OFFER_TO_CONTEXT_STATUS[row.status] ?? "pending" },
              });
            }
            if (linkedItemId) {
              void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(linkedItemId) });
            }
          }
        } catch {
          // Resolution unavailable — the bubble stays reconciling for the
          // next sync. No failure toast on an unanswered request.
        }
      }
    },
    [messages, setMessages, routeItemId, conversationItemId, context, onUpdateContext, show, haptic, queryClient],
  );

  const handleCounterOffer = useCallback(
    (msgId: string, offerPrice?: number, originalPrice?: number) => {
      haptic.medium();
      const linkedItemId = routeItemId || conversationItemId;
      if (!linkedItemId) {
        show(namespaceT('messaging')('outcomes.offerCounterNoListing'), "info");
        return;
      }
      const currentMsg = messages.find((m) => m.id === msgId);
      const currentRound = currentMsg?.offer?.counterRound ?? 0;
      // The counter must carry the linked listing's real facts. The card's
      // own snapshot comes first (the server offer row joins the listing
      // title and the asking price), then the thread's transaction context.
      // A hardcoded "Item" / 0 would hand MakeOffer a fabricated anchor
      // (§11); when no fact exists the title stays empty rather than
      // invented, and MakeOffer's live listing fetch owns the price.
      const listingTitle =
        currentMsg?.offer?.listingTitle ?? context?.listing?.title ?? "";
      const listingPrice =
        originalPrice ?? currentMsg?.offer?.originalPrice ?? context?.listing?.price ?? 0;
      navigation.navigate("MakeOffer", {
        itemId: linkedItemId,
        price: listingPrice,
        title: listingTitle,
        counterOffer: true,
        previousOffer: offerPrice ?? 0,
        counterRound: currentRound + 1,
        parentOfferId: currentMsg?.offer?.offerId,
        // Links the counter-offer row to this conversation so the chat
        // context bar can render the live offer badge. The backend counter
        // endpoint also inherits the parent's conversation_id when this is
        // absent — this is belt-and-suspenders, not a correctness fix.
        conversationId,
      });
    },
    [messages, routeItemId, conversationItemId, conversationId, context, show, haptic, navigation],
  );

  const handleOfferExpired = useCallback(
    (msgId: string) => {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId && m.offer && m.offer.status === "pending"
            ? { ...m, offer: { ...m.offer, status: "expired" as const } }
            : m,
        ),
      );
      // The store row is what hydration and the inbox render from — a
      // local-only flip would let the card disagree with the store on the
      // next hydration reset. Patch the server row when one exists; the
      // store patch matches by id and is a no-op when the row is absent
      // (never fabricates one).
      if (conversationId) {
        useStore.getState().patchConversationMessage(
          conversationId,
          { id: msgId },
          { offerStatus: "expired" },
        );
      }
    },
    [setMessages, conversationId],
  );

  return {
    handleAcceptOffer,
    handleDeclineOffer,
    handleCancelOffer,
    handleCounterOffer,
    handleOfferExpired,
  };
}