'use client';

/** Query hooks — the only path from screens to data. */

import { useQuery, useInfiniteQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { data, DATA_MODE } from '@/lib/api/client';
import type { Conversation, Message, NewConversationInput, User } from '@/lib/contracts/domain';
import {
  appendFixtureMessage,
  createFixtureConversation,
  CONVERSATIONS,
  USERS,
} from '@/lib/data/fixtures';
import * as usersService from '@/lib/api/services/users';
import * as chatService from '@/lib/api/services/chat';
import { uploadImageFile } from '@/lib/api/services/uploads';
import { isLocalMediaUri } from '@/lib/utils/media';
import { useDebouncedValue } from './useDebouncedValue';
import { useSessionIdentity } from '@/lib/session/SessionProvider';
import { hasPendingOrderWrite, runOrderWrite } from '@/lib/api/orderWriteAttempt';
import type { ListingFilters, SortKey } from '@/components/filters/filterTypes';
import { useHydrated } from '@/lib/store/useStore';
import { useInboxPrefs } from '@/lib/store/inboxPrefs';
import { useNotificationCursor } from '@/lib/store/notificationCursor';
import { invalidateWalletSurfaces } from '@/lib/queryFamilies';

/**
 * Listing retrieval — `useInfiniteQuery` on the service's cursor
 * contract (`data.listings` routes browse→/listings, query→/search/
 * listings and synthesises the cursor either way). `filters`, `sort` and
 * `subcategory` are part of the query key AND the wire request, so every
 * refinement is server-side and cached under its own key. `anchorPage`
 * is the `?page=N` deep-link anchor — the first fetch of the keyed set
 * requests that page directly (both live contracts support it); each
 * anchor keeps its own cache entry so back/forward restores the exact
 * accumulated run. `select` flattens pages to `{items, total, pageCount}`
 * — `total` is the backend's catalogue-wide match count (null when the
 * surface can't know it), `pageCount` the number of pages actually held.
 */
export function useListings(
  category?: string,
  query?: string,
  opts?: {
    enabled?: boolean;
    limit?: number;
    filters?: ListingFilters;
    sort?: SortKey;
    subcategory?: string;
    /** Deep-link entry page (`?page=N`) — sent as `page` on the first
     *  fetch only; the cursor owns every page after it. */
    anchorPage?: number;
  },
) {
  const limit = opts?.limit;
  const anchor = opts?.anchorPage && opts.anchorPage > 1 ? opts.anchorPage : 1;
  // Facets join the key serialised — object identity is per-render, the
  // value is what caches.
  const facetsKey = `${opts?.sort ?? ''}|${opts?.subcategory ?? ''}|${JSON.stringify(opts?.filters ?? null)}`;
  return useInfiniteQuery({
    queryKey: ['listings', category ?? 'all', query ?? '', limit ?? 0, anchor, facetsKey],
    queryFn: ({ pageParam, signal }) =>
      data.listings({
        category,
        query,
        cursor: pageParam,
        // The anchor rides the first fetch only — pageParam is the
        // server's own cursor for every continuation. Page 1 is just a
        // bare read, so it's never sent (fixture mode treats an explicit
        // page as opt-in slicing).
        page: pageParam === undefined && anchor > 1 ? anchor : undefined,
        limit,
        signal,
        filters: opts?.filters,
        sort: opts?.sort,
        subcategory: opts?.subcategory,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: opts?.enabled ?? true,
    // Facet/sort key changes reuse the previous page set while the new
    // request lands — the grid keeps real tiles instead of flashing
    // skeletons on every refinement (Baymard: filtering must feel instant).
    placeholderData: keepPreviousData,
    select: (d) => ({
      items: d.pages.flatMap((p) => p.items),
      total: d.pages[0]?.total ?? null,
      pageCount: d.pages.length,
      // The correction is a property of the query's first page — the server
      // emits it once, alongside the fallback-leg results it corrects.
      correction: d.pages[0]?.correction ?? null,
    }),
  });
}

export function useFeed() {
  return useQuery({
    queryKey: ['feed'],
    queryFn: ({ signal }) => data.feed(undefined, signal),
  });
}

/**
 * Price-histogram facet (W29-B) — the range slider's distribution read.
 * The request carries the surface's server scope (query/category/sub)
 * plus the facet state MINUS the price bounds, so the bars always show
 * the full domain. `enabled` is the caller's opt-in: surfaces without a
 * server scope (or a histogram contract) leave it off and keep the
 * plain slider. The key is serialized scalar state — the debounce keeps
 * a facet toggle storm from minting a fetch per click; a failed or
 * empty read resolves null and the field degrades, never fabricates.
 */
export function usePriceHistogram(
  scope: { query?: string; category?: string; subcategory?: string } | undefined,
  filters: ListingFilters | undefined,
  enabled: boolean,
) {
  const key = useMemo(
    () =>
      JSON.stringify({
        q: scope?.query ?? '',
        c: scope?.category ?? '',
        s: scope?.subcategory ?? '',
        ca: filters?.categories ?? [],
        co: filters?.conditions ?? [],
        b: filters?.brands ?? [],
        si: filters?.sizes ?? [],
        so: filters?.includeSold ?? false,
      }),
    [
      scope?.query,
      scope?.category,
      scope?.subcategory,
      filters?.categories,
      filters?.conditions,
      filters?.brands,
      filters?.sizes,
      filters?.includeSold,
    ],
  );
  const debouncedKey = useDebouncedValue(key, 250);
  return useQuery({
    queryKey: ['price-histogram', debouncedKey],
    queryFn: async ({ signal }) => {
      try {
        return await data.priceHistogram(
          {
            query: scope?.query,
            category: scope?.category,
            subcategory: scope?.subcategory,
            filters,
          },
          signal,
        );
      } catch {
        // Progressive enhancement — a failed histogram read degrades to
        // the plain slider rather than erroring the facet.
        return null;
      }
    },
    enabled,
    staleTime: 30_000,
  });
}

export function useListing(id: string) {
  return useQuery({
    queryKey: ['listing', id],
    queryFn: ({ signal }) => data.listing(id, signal),
    // An empty id is a not-yet-resolved caller (checkout waiting on its
    // order, PDP waiting on params) — never fire a doomed fetch for it.
    enabled: !!id,
  });
}

export function useSellerListings(sellerId: string) {
  return useQuery({
    queryKey: ['seller-listings', sellerId],
    queryFn: ({ signal }) => data.sellerListings(sellerId, signal),
    enabled: !!sellerId,
  });
}

export function useUser(id: string) {
  return useQuery({
    queryKey: ['user', id],
    queryFn: ({ signal }) => data.user(id, signal),
    // An empty id is a not-yet-resolved caller (board owner, chat
    // participant, closet id on a non-closet collection) — never fire a
    // doomed /users//profile for it.
    enabled: Boolean(id),
  });
}

export function useUserByUsername(username: string) {
  return useQuery({
    queryKey: ['user-by-username', username],
    queryFn: ({ signal }) => data.userByUsername(username, signal),
    enabled: Boolean(username),
  });
}

export function useReviews(userId: string) {
  return useQuery({
    queryKey: ['reviews', userId],
    queryFn: ({ signal }) => data.reviews(userId, signal),
    // Same not-yet-resolved guard — '' used to reach the wire as the
    // literal path segment in /sellers//reviews.
    enabled: Boolean(userId),
    select: (d) => d.reviews,
  });
}

/**
 * The server-computed seller aggregate — same query/cache entry as
 * useReviews (one fetch), selected down to the summary block. Null in
 * fixture mode and whenever the wire omits it — consumers render the
 * row-derived fallback only then.
 */
export function useReviewSummary(userId: string) {
  return useQuery({
    queryKey: ['reviews', userId],
    queryFn: ({ signal }) => data.reviews(userId, signal),
    enabled: Boolean(userId),
    select: (d) => d.summary,
  });
}

/**
 * PDP reviews — cursor-paginated over the seller's whole set.
 *
 * The audit's PDP finding: the web PDP capped reviews at the backend's
 * default first page (20) and windowed locally, so a seller with 300
 * reviews showed 20 on every product page no matter how far the reader
 * scrolled. This hook walks the endpoint's own created_at cursor instead —
 * "show older" fetches the next page rather than re-slicing the first.
 *
 * The summary rides page 0: the server aggregate spans every eligible
 * review, so the distribution histogram never depends on how many pages
 * have loaded. Kept on its own query key — the profile surfaces keep the
 * simple first-page shape (useReviews/useReviewSummary) and the two can
 * never collide in the cache.
 */
export function usePdpReviews(userId: string) {
  return useInfiniteQuery({
    queryKey: ['pdp-reviews', userId],
    queryFn: ({ pageParam, signal }) =>
      data.reviews(userId, signal, { limit: 20, cursor: pageParam as string | undefined }),
    enabled: Boolean(userId),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/**
 * Shared observer config for the conversations list — the inbox rows,
 * the header pill and the mobile tab badge all register this ONE query
 * key, so react-query runs a single fetch + a single 45s poll no matter
 * how many subscribers mount (the second and third badges cost nothing:
 * no extra request, no extra interval).
 */
function conversationsQueryOptions(userId: string | undefined) {
  return {
    queryKey: ['conversations', userId ?? 'guest'] as const,
    queryFn: ({ signal }: { signal: AbortSignal }) => data.conversations(userId, signal),
    // /chat/conversations is member-scoped — a guest read can only 401.
    // The shared query stays parked until a session exists (every
    // consumer walls guests anyway); fixture mode is unaffected.
    enabled: DATA_MODE !== 'live' || Boolean(userId),
    // Realtime (chat.user + per-conversation topics in useInboxRealtime)
    // is the live path; this poll stays the baseline for a dead stream
    // and anything the event merges don't cover. The `as` narrows
    // `false` away from boolean so the option type stays honest.
    refetchInterval: (DATA_MODE === 'live' ? 45_000 : false) as number | false,
  };
}

/**
 * The mute overlay — display-time suppression, never a write against the
 * thread itself. Resolution order per thread: local override (inboxPrefs,
 * hydrated) → live `isMuted` → not muted. Shared by the list reader and
 * the badge count so both surfaces agree on what "unread" means.
 */
function applyMuteOverrides(
  rows: Conversation[] | undefined,
  hydrated: boolean,
  mutedOverrides: Record<string, boolean>,
): Conversation[] | undefined {
  if (!rows || !hydrated) return rows;
  return rows.map((c) => {
    const muted = mutedOverrides[c.id] ?? c.isMuted === true;
    return muted && (c.unread || (c.unreadCount ?? 0) > 0)
      ? { ...c, unread: false, unreadCount: 0 }
      : c;
  });
}

/**
 * Conversation list — the single unread-accounting source every badge path
 * reads (header pill, mobile tab badge, inbox row). Muted threads keep
 * their data but report `unread: false` here, so a mute suppresses every
 * badge at once and unmuting restores it — display-time suppression, never
 * a write against the thread itself. Resolution order per thread: local
 * override (inboxPrefs, hydrated) → live `isMuted` → not muted.
 */
export function useConversations() {
  const { user } = useSessionIdentity();
  const hydrated = useHydrated();
  const mutedOverrides = useInboxPrefs((s) => s.muted);
  const query = useQuery(conversationsQueryOptions(user?.id));
  const conversations = useMemo(
    () => applyMuteOverrides(query.data, hydrated, mutedOverrides),
    [query.data, hydrated, mutedOverrides],
  );
  return { ...query, data: conversations };
}

export function useConversation(id: string) {
  const { user } = useSessionIdentity();
  return useQuery({
    queryKey: ['conversation', id, user?.id ?? 'guest'],
    queryFn: ({ signal }) => data.conversation(id, user?.id, signal),
    // Member-scoped in live mode — a guest deep link gets the panel's
    // sign-in barrier, not a 401 thread fetch.
    enabled: Boolean(id) && (DATA_MODE !== 'live' || Boolean(user)),
    refetchInterval: 15_000,
  });
}

export function useSendMessage(conversationId: string) {
  const qc = useQueryClient();
  const { user } = useSessionIdentity();
  return useMutation({
    mutationFn: (text: string) => data.sendMessage(conversationId, { text }, user?.id),
    onSuccess: () => {
      // The inbox row previews the last message — the list re-reads too.
      void qc.invalidateQueries({ queryKey: ['conversations'] });
      return qc.invalidateQueries({ queryKey: ['conversation', conversationId] });
    },
  });
}

/**
 * Mark a conversation read — one write path for the thread surface and the
 * inbox list. Fixture mode clears the unread flag on the module dataset so
 * refetches keep it read; live mode posts the read edge the mobile chatApi
 * calls. Either way the 'conversations'/'conversation' caches are rewritten
 * so the header pill, tab badge and row badge drop on the same write.
 */
export function useMarkConversationRead() {
  const qc = useQueryClient();
  const { user } = useSessionIdentity();
  const userKey = user?.id ?? 'guest';
  return useCallback(
    (conversationId: string) => {
      const applyRead = (c: Conversation): Conversation =>
        c.unread || (c.unreadCount ?? 0) > 0
          ? { ...c, unread: false, unreadCount: 0 }
          : c;
      // Live-only rollback context — the target row's prior unread flags
      // in every cache that carries it, captured BEFORE the optimistic
      // write. Scoped to this row: a whole-list snapshot would stomp
      // realtime message merges that land mid-flight.
      const priors: {
        key: readonly unknown[];
        list: boolean;
        unread: boolean;
        unreadCount: number | undefined;
      }[] = [];
      if (DATA_MODE === 'live') {
        for (const [key, rows] of qc.getQueriesData<Conversation[]>({
          queryKey: ['conversations'],
        })) {
          const row = rows?.find((c) => c.id === conversationId);
          if (row) {
            priors.push({ key, list: true, unread: row.unread, unreadCount: row.unreadCount });
          }
        }
        for (const [key, convo] of qc.getQueriesData<Conversation | null>({
          queryKey: ['conversation', conversationId],
        })) {
          if (convo) {
            priors.push({ key, list: false, unread: convo.unread, unreadCount: convo.unreadCount });
          }
        }
      }
      // Optimistic badge write — prefix keys cover every session variant.
      qc.setQueriesData<Conversation[]>({ queryKey: ['conversations'] }, (old) =>
        old?.map((c) => (c.id === conversationId ? applyRead(c) : c)),
      );
      qc.setQueriesData<Conversation | null>(
        { queryKey: ['conversation', conversationId] },
        (old) => (old ? applyRead(old) : old),
      );
      if (DATA_MODE === 'live') {
        // Idempotent server edge — a failed post restores the row's
        // prior unread flags (scoped revert) and re-reads so the badge
        // can't keep counting a thread the server still holds unread.
        void chatService
          .markConversationRead(conversationId)
          .then(() => qc.invalidateQueries({ queryKey: ['conversations'] }))
          .catch(() => {
            for (const p of priors) {
              if (p.list) {
                qc.setQueryData<Conversation[]>(p.key, (old) =>
                  old?.map((c) =>
                    c.id === conversationId
                      ? { ...c, unread: p.unread, unreadCount: p.unreadCount }
                      : c,
                  ),
                );
              } else {
                qc.setQueryData<Conversation | null>(p.key, (old) =>
                  old ? { ...old, unread: p.unread, unreadCount: p.unreadCount } : old,
                );
              }
            }
            void qc.invalidateQueries({ queryKey: ['conversations'] });
          });
        return;
      }
      const convo = CONVERSATIONS.find((c) => c.id === conversationId);
      if (convo) {
        convo.unread = false;
        convo.unreadCount = 0;
      }
      void qc.invalidateQueries({ queryKey: ['conversations', userKey] });
    },
    [qc, userKey],
  );
}

/**
 * Header badge count — the count-only `/notifications/unread-count`
 * endpoint rather than the full event feed. The persisted read overlay
 * (`clearedIds` ∩ the feed's last-reported unread ids) still applies so
 * an optimistic clear drops the badge before the next count fetch.
 */
export function useUnreadNotificationCount() {
  const { user } = useSessionIdentity();
  const hydrated = useHydrated();
  const clearedIds = useNotificationCursor((s) => s.clearedIds);
  const sourceUnreadIds = useNotificationCursor((s) => s.sourceUnreadIds);
  const query = useQuery({
    queryKey: ['notifications', 'unread-count'],
    queryFn: ({ signal }) => data.unreadNotificationCount(signal),
    // Member-scoped endpoint — the header mounts this on every route, so
    // an ungated read was a guaranteed 401 for guests. Guests read a
    // silent 0 badge instead.
    enabled: DATA_MODE !== 'live' || Boolean(user),
    // Native re-polls the badge every ~30s on app resume; without an
    // interval the web badge only moves on remount/staleTime, so a
    // mark-read elsewhere or a new push goes invisible.
    refetchInterval: 30_000,
  });
  const count = useMemo(() => {
    if (!hydrated) return 0;
    const serverCount = query.data ?? 0;
    let pendingClears = 0;
    for (const id of sourceUnreadIds) {
      if (clearedIds.includes(id)) pendingClears += 1;
    }
    return Math.max(0, serverCount - pendingClears);
  }, [hydrated, query.data, clearedIds, sourceUnreadIds]);
  return { ...query, data: count };
}

/**
 * Inbox badge count — a `select` projection on the SHARED conversations
 * query (`['conversations', userKey]`), so every badge surface (header
 * pill, mobile tab bar) is just another observer of the one fetch/poll —
 * zero extra requests or intervals. `select` resolves to the scalar
 * count, which means react-query notifies this observer only when the
 * number actually moves: row-detail churn (preview text, timestamps,
 * realtime merges) that leaves the count identical does not re-render
 * the chrome. The chat API has no unread-count endpoint, and the mute +
 * request-resolution overlays are folded in here so the badge agrees
 * with what the inbox rows show.
 */
export function useUnreadConversationCount() {
  const { user } = useSessionIdentity();
  const hydrated = useHydrated();
  const mutedOverrides = useInboxPrefs((s) => s.muted);
  const requestResolutions = useInboxPrefs((s) => s.requests);
  return useQuery({
    ...conversationsQueryOptions(user?.id),
    select: (rows) => {
      // Message requests aren't message unread — pending requests count
      // separately (the mobile TabNavigator badge grammar): unread
      // threads that aren't requests + requests still unresolved.
      const convs = applyMuteOverrides(rows, hydrated, mutedOverrides) ?? [];
      return (
        convs.filter((c) => c.unread && !c.isRequest).length +
        convs.filter((c) => c.isRequest && !(hydrated && requestResolutions[c.id])).length
      );
    },
  });
}

export function useOrders() {
  const { user } = useSessionIdentity();
  return useQuery({
    queryKey: ['orders'],
    queryFn: ({ signal }) => data.orders(signal),
    // /orders is member-scoped — the order surfaces wall guests, so the
    // read itself stays parked until a session exists.
    enabled: DATA_MODE !== 'live' || Boolean(user),
  });
}

export function useMyListings(opts?: { enabled?: boolean }) {
  const { user } = useSessionIdentity();
  return useQuery({
    queryKey: ['my-listings'],
    queryFn: ({ signal }) => data.myListings(signal),
    // Owner inventory is member-scoped in live mode — the caller's
    // enabled opt-in stacks on the session gate.
    enabled: (opts?.enabled ?? true) && (DATA_MODE !== 'live' || Boolean(user)),
  });
}

// ============================================================================
// ORDERS — commerce-depth surface. Live mode delegates to the commerce
// service (/orders*); fixture mode writes the commerce fixture overlay and
// invalidates the 'orders' prefix — same posture as the mobile returnsApi.
// ============================================================================

import type { ReturnCase } from '@/lib/contracts/domain';
import {
  allCommerceOrders,
  applyReturnCaseTransition,
  cancelCommerceOrder,
  confirmOrderReceipt,
  markOrderDispatched,
  markOrderPaid,
  orderEnrichmentFor,
  recordOrderHandoff,
  requestReturnCase,
  requestReturnStepIn,
  respondToDispatchExtension,
  respondToOrderReview as respondToOrderReviewFixture,
  submitOrderReview,
  type ReturnCaseTransition,
} from '@/lib/data/fixtures-commerce';
import * as commerceService from '@/lib/api/services/commerce';

/** Full-vocabulary order list (purchases + sales) for the orders surfaces.
 *  Live mode pages through GET /users/:id/orders on the server's keyset
 *  cursor (`createdAt|id` — the response's `nextCursor`); the page size is
 *  the route's own ceiling (limit maxes at 50 — a larger read 400s on the
 *  Zod bound instead of returning more). Fixture mode serves its one
 *  composed page and reports no cursor. */
async function fetchCommerceOrderPage(
  cursor: string | undefined,
  signal?: AbortSignal,
): Promise<commerceService.OrderPage> {
  if (DATA_MODE === 'live') {
    return commerceService.fetchOrders({ cursor, limit: 50 }, signal);
  }
  const base = await data.orders(signal);
  return {
    items: allCommerceOrders(base),
    baseOrders: base,
    raw: [],
    nextCursor: null,
    needsActionCount: 0,
  };
}

/**
 * Shared infinite query for the commerce-order surfaces — `select`
 * flattens the loaded pages to whatever projection the caller needs, so
 * consumers keep their array contract while `hasNextPage`/`fetchNextPage`
 * walk the server's cursor past the first page (same posture as
 * useSellerListingsPaged / useExploreFeed).
 */
function useCommerceOrdersPage<T>(select: (pages: commerceService.OrderPage[]) => T) {
  const { user } = useSessionIdentity();
  return useInfiniteQuery({
    queryKey: ['orders', 'commerce'],
    queryFn: ({ pageParam, signal }) => fetchCommerceOrderPage(pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    // Member-scoped — the orders surfaces render the sign-in wall for
    // guests, so the read stays parked rather than earning a 401.
    enabled: DATA_MODE !== 'live' || Boolean(user),
    select: (d) => select(d.pages),
  });
}

export function useCommerceOrders() {
  return useCommerceOrdersPage((pages) => pages.flatMap((p) => p.items));
}

/** Raw wire rows — live only — carrying listingTitle, listingImageUrl,
 *  counterparty usernames, hasReview and hasOpenResolution. Fixture mode
 *  returns []; consumers keep the fixture enrichment path there. */
export function useCommerceOrderRows() {
  return useCommerceOrdersPage((pages) => pages.flatMap((p) => p.raw));
}

/**
 * The order's active return case. Live mode queries the real returns API
 * (404 → no case); fixture mode reads the enrichment store — the same
 * field orderEnrichmentFor exposes inline.
 */
export function useOrderReturnCase(orderId: string) {
  const { user } = useSessionIdentity();
  return useQuery<ReturnCase | null>({
    queryKey: ['order', orderId, 'return-case'],
    queryFn: ({ signal }) =>
      DATA_MODE === 'live'
        ? commerceService.fetchOrderReturnCase(orderId, signal)
        : Promise.resolve(
            orderEnrichmentReturnCase(orderId),
          ),
    enabled: Boolean(orderId) && (DATA_MODE !== 'live' || Boolean(user)),
  });
}

/** Fixture-mode return case lookup — keeps useOrderReturnCase symmetric
 *  with the live query while detail pages still read enrichment inline. */
function orderEnrichmentReturnCase(orderId: string): ReturnCase | null {
  return orderEnrichmentFor(orderId).returnCase ?? null;
}

/**
 * Order actions — live mode posts to /orders/:id/* and the returns API;
 * fixture mode mutates the overlay. Every branch is a real call — live
 * mode never simulates a transition the server hasn't confirmed, and an
 * unverifiable action throws instead of reporting success. Each returns
 * the invalidation promise so callers can await the re-read.
 */
export function useOrderActions(orderId: string) {
  const qc = useQueryClient();
  const invalidate = () => {
    // ['order', orderId] is the prefix of every detail read — the page
    // itself plus return-case/review/parcel-events/authentication/
    // instrument-refs subkeys. Keying the invalidation on the subkey
    // alone left the detail read stale after ship/confirm/cancel.
    void qc.invalidateQueries({ queryKey: ['order', orderId] });
    // The order's state feeds the seller-side surfaces too: the
    // fulfilment queue job, the hub overview + todos, and (on receipt/
    // return remedies) the earnings projection and wallet ledger.
    void qc.invalidateQueries({ queryKey: ['seller', 'fulfilment'] });
    void qc.invalidateQueries({ queryKey: ['seller', 'overview'] });
    void qc.invalidateQueries({ queryKey: ['seller', 'todos'] });
    void qc.invalidateQueries({ queryKey: ['seller', 'earnings'] });
    invalidateWalletSurfaces(qc);
    return qc.invalidateQueries({ queryKey: ['orders'] });
  };
  const submitReturn = async (input?: Parameters<typeof commerceService.requestReturn>[1]) => {
    const result = await runOrderWrite('return', orderId, input, (command, key) =>
      commerceService.requestReturn(orderId, command, key),
    );
    void invalidate();
    return result;
  };
  return {
    hasPendingReturn: () => DATA_MODE === 'live' && hasPendingOrderWrite('return', orderId),
    resumeReturn: () => submitReturn(),
    /** Buyer completed payment on a 'created' order. Fixture only — live
     *  checkout is the payment-intent flow on /checkout, so a live 'created'
     *  order has no honest web pay path and this throws if reached. */
    payOrder: () => {
      if (DATA_MODE === 'live') {
        return Promise.reject(
          new Error('Payment can only be completed through checkout'),
        );
      }
      markOrderPaid(orderId);
      return invalidate();
    },
    confirmReceipt: () => {
      if (DATA_MODE === 'live') return commerceService.confirmDelivery(orderId).then(invalidate);
      confirmOrderReceipt(orderId);
      return invalidate();
    },
    markDispatched: (trackingNumber?: string) => {
      if (DATA_MODE === 'live') {
        return commerceService
          .shipOrder(orderId, { trackingNumber })
          .then(invalidate);
      }
      markOrderDispatched(orderId, trackingNumber);
      return invalidate();
    },
    cancelOrder: () => {
      if (DATA_MODE === 'live') return commerceService.cancelOrder(orderId).then(invalidate);
      cancelCommerceOrder(orderId);
      return invalidate();
    },
    respondExtension: (accept: boolean, extensionId?: string) => {
      if (DATA_MODE === 'live') {
        return commerceService
          .respondDispatchExtension(orderId, accept, extensionId)
          .then(invalidate);
      }
      respondToDispatchExtension(orderId, accept);
      return invalidate();
    },
    leaveReview: (rating: number, text: string, photoUrls?: string[]) => {
      if (DATA_MODE === 'live') {
        return commerceService
          .reviewOrder(orderId, {
            rating,
            comment: text || undefined,
            photoUrls: photoUrls?.length ? photoUrls : undefined,
          })
          .then(() => {
            void qc.invalidateQueries({ queryKey: ['order', orderId, 'review'] });
            void qc.invalidateQueries({ queryKey: ['reviews'] });
            return invalidate();
          });
      }
      submitOrderReview(orderId, rating, text);
      void qc.invalidateQueries({ queryKey: ['reviews'] });
      return invalidate();
    },
    requestReturn: (input: {
      reasonId: string;
      reasonLabel: string;
      note: string;
      amountGbp: number | null;
      /** Buyer-attached evidence URLs — mirrors returnsApi RequestReturnInput. */
      evidenceMediaUrls?: string[];
    }): Promise<{ returnCaseId: string; status: string } | null> => {
      if (DATA_MODE === 'live') {
        return submitReturn({
            reason: input.reasonId,
            description: input.note || undefined,
            evidenceMediaUrls: input.evidenceMediaUrls?.length
              ? input.evidenceMediaUrls
              : undefined,
            requestedAmountGbp: input.amountGbp ?? undefined,
          });
      }
      requestReturnCase(orderId, input);
      void invalidate();
      return Promise.resolve(null);
    },
    /** Platform step-in is keyed by the return case, not the order —
     *  the caller passes the live case id. */
    stepIn: (returnCaseId?: string) => {
      if (DATA_MODE === 'live') {
        if (!returnCaseId) {
          return Promise.reject(new Error('No return case to escalate'));
        }
        return commerceService.requestReturnStepIn(returnCaseId).then(invalidate);
      }
      requestReturnStepIn(orderId);
      return invalidate();
    },
    /** Return-case transitions — live mode routes each transition to the
     *  verified /return-cases/:id/* endpoint; fixture mode applies the
     *  state-machine write to the enrichment store. */
    returnCaseAction: (action: ReturnCaseTransition, returnCaseId?: string) => {
      if (DATA_MODE === 'live') {
        if (!returnCaseId) {
          return Promise.reject(new Error('No return case to act on'));
        }
        let call: Promise<unknown>;
        switch (action.type) {
          case 'decision':
            call = commerceService.respondToReturnCase(returnCaseId, {
              decision: action.decision,
              reason: action.reason,
            });
            break;
          case 'evidence':
            // Buyer-side append — POST /return-cases/:id/evidence. The
            // server moves a 'requested' case to 'evidence_review' itself.
            call = commerceService.uploadReturnEvidence(returnCaseId, action.urls);
            break;
          case 'evidence_remove':
            call = commerceService.removeReturnEvidence(returnCaseId, action.evidenceId);
            break;
          case 'evidence_request':
            call = commerceService.requestMoreReturnEvidence(returnCaseId, action.note);
            break;
          case 'withdraw':
            call = commerceService.withdrawReturnCase(returnCaseId, action.reason, action.note);
            break;
          case 'reverse_shipment':
            call = commerceService.provideReturnShipment(returnCaseId, {
              carrier: action.carrier,
              trackingNumber: action.trackingNumber,
              labelUrl: action.labelUrl,
            });
            break;
          case 'receipt':
            call = commerceService.confirmReturnReceipt(returnCaseId);
            break;
          case 'inspection':
            call = commerceService.recordReturnInspection(returnCaseId, {
              notes: action.notes,
              condition: action.condition,
            });
            break;
          case 'remedy':
            call = commerceService.proposeReturnRemedy(returnCaseId, {
              remedy: action.remedy,
              // The server rejects an explicit amount on non-partial remedies.
              amountGbp: action.remedy === 'partial_refund' ? action.amountGbp : undefined,
              notes: action.notes,
            });
            break;
          case 'remedy_accept':
            call = commerceService.acceptReturnRemedy(returnCaseId);
            break;
          case 'remedy_reject':
            call = commerceService.rejectReturnRemedy(returnCaseId, action.reason);
            break;
          case 'appeal':
            call = commerceService.appealReturnCase(returnCaseId, action.reason);
            break;
          default:
            // Exhaustiveness guard — an unhandled transition rejects
            // honestly instead of resolving an unassigned promise.
            return Promise.reject(new Error('Unknown return-case action'));
        }
        return call.then(invalidate);
      }
      applyReturnCaseTransition(orderId, action);
      return invalidate();
    },
    /**
     * O3 buyer decisions on a VerificationRecord — only legal while the
     * record is 'verdict_recorded' with an open differs_* window; the
     * server enforces it (409 when closed), replays are safe.
     * Fixture mode authors no verification records, so the decision UI is
     * unreachable there — reject honestly rather than mutating nothing.
     */
    acceptVerification: () => {
      if (DATA_MODE === 'live') {
        return commerceService.acceptOrderVerification(orderId).then(invalidate);
      }
      return Promise.reject(
        new Error('Verification decisions need a live order'),
      );
    },
    requestVerificationRefund: () => {
      if (DATA_MODE === 'live') {
        return commerceService
          .requestOrderVerificationRefund(orderId)
          .then(invalidate);
      }
      return Promise.reject(
        new Error('Verification decisions need a live order'),
      );
    },
    /**
     * Seller's drop-off claim — POST /orders/:id/fulfilment/handoff-assertion.
     * Never treated as dispatch: the route only stamps a handoff_asserted
     * parcel event while the order stays 'paid', and the UI must keep
     * saying "waiting for carrier scan". The parcel-events read is where
     * the confirmed claim lands.
     */
    assertHandoff: (input?: {
      trackingNumber?: string;
      shippingProvider?: string;
      labelUrl?: string;
    }) => {
      if (DATA_MODE === 'live') {
        return commerceService.assertOrderHandoff(orderId, input ?? {}).then(() => {
          void qc.invalidateQueries({ queryKey: ['order', orderId, 'parcel-events'] });
          return invalidate();
        });
      }
      recordOrderHandoff(orderId);
      void qc.invalidateQueries({ queryKey: ['order', orderId, 'parcel-events'] });
      return invalidate();
    },
    /**
     * Seller's public response to the order's review — POST
     * /reviews/:id/response. The route edits an existing response while
     * its window is open and 409s verbatim once it has closed.
     */
    respondToReview: (reviewId: string, text: string) => {
      if (DATA_MODE === 'live') {
        return commerceService.respondToOrderReview(reviewId, text).then(() => {
          void qc.invalidateQueries({ queryKey: ['order', orderId, 'review'] });
          void qc.invalidateQueries({ queryKey: ['reviews'] });
          return invalidate();
        });
      }
      respondToOrderReviewFixture(orderId, text);
      void qc.invalidateQueries({ queryKey: ['order', orderId, 'review'] });
      void qc.invalidateQueries({ queryKey: ['reviews'] });
      return invalidate();
    },
  };
}

// ============================================================================
// MESSAGING — member directory, thread creation, media-capable sends.
// Live mode calls the chat service; fixture mode mutates the module dataset
// (same store pattern as useSupportTickets / useCollectionActions).
// ============================================================================

const tick = (ms = 80) => new Promise((r) => setTimeout(r, ms));

/** Directory of messageable members — everyone but the viewer, filtered.
 *  Live mode is gated on the backend contract (auth + q≥2): a one-char
 *  query is a guaranteed 400 and a guest query a guaranteed 401, and an
 *  errored directory reads as "no members" downstream — so the request
 *  only fires when it can succeed. Fixture mode keeps the open directory
 *  (the composer sheets list everyone with an empty query). */
export function useMemberDirectory(query: string) {
  const { user } = useSessionIdentity();
  const q = query.trim().toLowerCase();
  return useQuery({
    queryKey: ['member-directory', q],
    queryFn: async ({ signal }): Promise<User[]> => {
      if (DATA_MODE === 'live') {
        return usersService.searchUsers(q, signal);
      }
      await tick();
      return USERS.filter(
        (u) => u.id !== 'me' && (!q || u.username.toLowerCase().includes(q)),
      );
    },
    enabled: DATA_MODE !== 'live' || (q.length >= 2 && !!user),
  });
}

/**
 * Create a DM or group thread — mirrors mobile createDmConversationOnApi /
 * createGroupConversationOnApi. One member = DM (reuses an existing thread);
 * two or more members = group (title required by the caller). Returns the
 * conversation so callers can navigate to /inbox/[id].
 */
export function useCreateConversation() {
  const qc = useQueryClient();
  const { user } = useSessionIdentity();
  // Readers key on the session user ('guest' while signed out) — writes
  // must land on the same scope or the new thread never appears.
  const userKey = user?.id ?? 'guest';
  return useMutation({
    mutationFn: async (input: NewConversationInput): Promise<Conversation> => {
      if (DATA_MODE === 'live') {
        if (input.memberIds.length > 1) {
          return chatService.createGroupConversation(
            {
              title: input.title ?? 'Group',
              participantIds: input.memberIds,
              description: input.description,
              itemId: input.itemId,
            },
            user?.id,
          );
        }
        return chatService.createDmConversation(
          input.memberIds[0],
          { itemId: input.itemId },
          user?.id,
        );
      }
      await tick(140);
      return createFixtureConversation(input);
    },
    onSuccess: (conversation) => {
      // The fixture write already mutated the cached array — re-issue fresh
      // references so subscribers re-render, then let refetches confirm.
      qc.setQueryData<Conversation>(
        ['conversation', conversation.id, userKey],
        conversation,
      );
      qc.setQueryData<Conversation[]>(['conversations', userKey], (old) =>
        old ? [...old] : [conversation],
      );
      qc.invalidateQueries({ queryKey: ['conversations', userKey] });
    },
  });
}

export interface SendChatMessageInput {
  text?: string;
  mediaUri?: string;
  /** Attachment kind — 'image'/'video' render media bubbles; 'document'
   *  posts type:'document' + metadata (mirrors mobile
   *  sendConversationMessageOnApi), 'voice' posts type:'voice' with the
   *  duration/waveform metadata. */
  mediaType?: 'image' | 'video' | 'document' | 'voice';
  /** The staged File behind a blob: mediaUri — live mode uploads it
   *  (presign → PUT → finalize) before the message posts. */
  file?: File;
  documentName?: string;
  documentMimeType?: string;
  voiceDurationMs?: number;
  voiceWaveform?: number[];
  replyToMessageId?: string;
  /** Idempotency key — generated by the caller (one per send action,
   *  reused across its retries); the server dedupes on it and echoes it
   *  back on chat.message.created for optimistic reconciliation. */
  clientMessageId?: string;
}

/**
 * Send a message — text and/or media. Live mode uploads staged files to
 * media storage first so the server only ever receives canonical URIs
 * (a blob:/data: pick no other client could load), then posts the
 * discriminated {type, text, mediaUri} payload. Fixture mode appends
 * through the store grammar (row preview falls through text → Photo →
 * systemTitle → Offer) so the inbox row updates on the same write.
 */
export function useSendChatMessage(conversationId: string) {
  const qc = useQueryClient();
  const { user } = useSessionIdentity();
  const userKey = user?.id ?? 'guest';
  return useMutation({
    mutationFn: async (input: SendChatMessageInput): Promise<Message | void> => {
      if (DATA_MODE === 'live') {
        let mediaUri = input.mediaUri;
        if (input.file) {
          mediaUri = (await uploadImageFile(input.file, 'chat')).publicUrl;
        } else if (mediaUri && isLocalMediaUri(mediaUri)) {
          // A local pick without its File can't be uploaded — fail the send
          // rather than posting a URI no recipient could resolve.
          throw new Error('Attachment could not be uploaded');
        }
        return chatService.sendChatMessage(
          conversationId,
          {
            text: input.text,
            mediaUri,
            mediaType: input.mediaType,
            replyToMessageId: input.replyToMessageId,
            clientMessageId: input.clientMessageId,
            documentName: input.documentName,
            documentMimeType: input.documentMimeType,
            voiceDurationMs: input.voiceDurationMs,
            voiceWaveform: input.voiceWaveform,
          },
          user?.id,
        );
        return;
      }
      await tick(60);
      if (!user) throw new Error('Sign in to send messages');
      const isDoc = input.mediaType === 'document';
      const isVoice = input.mediaType === 'voice';
      const message: Message = {
        id: `local-${Date.now()}`,
        senderId: user.id,
        sender: 'me',
        text: input.text,
        mediaUri: !isDoc && !isVoice ? input.mediaUri : undefined,
        mediaType:
          input.mediaType === 'image' || input.mediaType === 'video'
            ? input.mediaType
            : undefined,
        replyToMessageId: input.replyToMessageId,
        // Document/voice carry their own uri fields — never mediaUri, so
        // a PDF can never leak into the photo path.
        documentUri: isDoc ? input.mediaUri : undefined,
        documentName: isDoc ? input.documentName : undefined,
        documentMimeType: isDoc ? input.documentMimeType : undefined,
        voiceUri: isVoice ? input.mediaUri : undefined,
        voiceDurationMs: isVoice ? input.voiceDurationMs : undefined,
        voiceWaveform: isVoice ? input.voiceWaveform : undefined,
        type: isDoc
          ? 'document'
          : isVoice
            ? 'voice'
            : input.mediaUri
              ? 'media'
              : 'text',
        timestamp: new Date().toISOString(),
        readStatus: 'sent',
      };
      appendFixtureMessage(conversationId, message);
    },
    onSuccess: () => {
      // Fresh references around the mutated fixture objects so the thread
      // and the inbox row re-render on the same write. Keys match the
      // session-scoped readers (['conversation', id, userKey]).
      qc.setQueryData<Conversation | null>(
        ['conversation', conversationId, userKey],
        (old) => (old ? { ...old, messages: [...old.messages] } : old),
      );
      qc.setQueryData<Conversation[]>(['conversations', userKey], (old) =>
        old ? [...old] : old,
      );
      qc.invalidateQueries({ queryKey: ['conversation', conversationId, userKey] });
      qc.invalidateQueries({ queryKey: ['conversations', userKey] });
    },
  });
}
