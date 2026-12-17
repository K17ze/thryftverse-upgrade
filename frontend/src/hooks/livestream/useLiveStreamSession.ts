/**
 * useLiveStreamSession — connection lifecycle and realtime subscriptions for
 * the live stream viewer.
 *
 * Owns:
 * - Connection state machine (connecting → live | error | ended)
 * - Stream, current lot, viewer count, chat history + live messages
 * - Seller identity resolution (contract name, else public profile fetch)
 * - Realtime subscriptions: chat, viewer count, bids, lot changes, stream end
 * - Scheduled→live transition: a viewer parked on the scheduled screen
 *   subscribes to live.session.started before parking and transitions to the
 *   live stage through the one recovery path (full reset + effect re-run) —
 *   no re-entry, no orphaned subscription
 * - Entitled identity re-read: the shared lot lifecycle events carry no
 *   winner identity, so one bounded re-read of the per-user current-lot
 *   projection settles "did I win?" when a lot sells
 * - Checkout-hold currency: a lot's stated reservation deadline is carried from
 *   lot.order_created, and one bounded wake at the instant that answer stops
 *   being evidence re-reads the authoritative current lot
 * - Transport recovery: `reconnecting` flag from client state, canonical
 *   snapshot refetch when the transport emits a resnapshot signal for the
 *   session topic (gap too large to replay)
 * - Retry / reconnect
 *
 * Truthful UI (AGENTS §11): every value here comes from the realtime
 * contract only — nothing is fabricated for the viewer surface.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchPublicProfile } from '../../services/profileApi';
import {
  LiveStream,
  LiveLot,
  LiveStreamChatMessage,
  StreamEndEventPayload,
  connectToStream,
  disconnectFromStream,
  subscribeToStreamEvents,
  subscribeToChat,
  subscribeToViewerCount,
  subscribeToBids,
  subscribeToLotChanges,
  subscribeToLikes,
  subscribeToPinnedMessage,
  fetchStreamChatSnapshot,
  liveSessionTopic,
  fetchCurrentLot,
  type ViewerModerationEventPayload } from '../../services/liveShoppingApi';
import { useRealtimeSafe } from '../../platform/realtime';
import { track } from '../../analytics';
// The hold deadline is read through the same guard the offers and live-lot
// services use — a deadline parsed differently in two places is two deadlines.
import { readHoldDeadline } from '../../services/listingOffersApi';
import { useStatedHoldReread } from './useStatedHoldReread';
import type { ConnectionState, SellerIdentity } from './types';

export function useLiveStreamSession(sessionId: string, viewerUserId?: string) {
  const [connectionState, setConnectionState] = useState<ConnectionState>('connecting');
  const [stream, setStream] = useState<LiveStream | null>(null);
  const [messages, setMessages] = useState<LiveStreamChatMessage[]>([]);
  // Host-pinned chat message — session metadata resolved through the
  // visible-only predicate; null when nothing is pinned.
  const [pinnedMessage, setPinnedMessage] = useState<LiveStreamChatMessage | null>(null);
  // null until a real count is observed — the session DTO and
  // live.viewer_count.update events both carry one, so the pre-connect
  // state is the only unknown and must not render as a fabricated zero.
  const [viewerCount, setViewerCount] = useState<number | null>(null);
  // Aggregate like counter — seeded from the session DTO, then owned by
  // the live.like broadcast (monotonic server-side).
  const [likeCount, setLikeCount] = useState(0);
  // Host moderation (R48): true while the server reports this viewer muted —
  // the composer disables and sends are server-rejected anyway.
  const [viewerMuted, setViewerMuted] = useState(false);
  const [sellerIdentity, setSellerIdentity] = useState<SellerIdentity | null>(null);
  const [streamEndSummary, setStreamEndSummary] = useState<StreamEndEventPayload | null>(null);
  const [currentLot, setCurrentLot] = useState<LiveLot | null>(null);
  const [reconnectCount, setReconnectCount] = useState(0);
  // True while the realtime transport is recovering (reconnect backoff or a
  // resnapshot refetch in flight). Mirrored from the shared client — the
  // same pattern useCoOwnOrderBookStream uses for isStreaming/hasGap.
  const [reconnecting, setReconnecting] = useState(false);
  const realtimeClient = useRealtimeSafe()?.client ?? null;
  // Epoch guard for resnapshot refetches — a superseded fetch (overlapping
  // resnapshot signals, or a retry/session switch mid-flight) must never
  // overwrite newer state.
  const resnapshotEpochRef = useRef(0);

  /** The one session-recovery path: full state reset + effect re-run. The
   *  error screen's retry and the scheduled→live transition (live.session
   *  .started arriving while the viewer is parked) both converge here — the
   *  effect cleanup unsubscribes every subscription atomically before the
   *  re-run, so no listener survives the transition and the fresh connect
   *  re-establishes the whole set. Defined above the effect because the
   *  scheduled branch's go-live handler calls it. */
  const retry = useCallback(() => {
    // Invalidate any in-flight resnapshot — its writes belong to the
    // session state this retry is about to discard.
    resnapshotEpochRef.current += 1;
    setReconnecting(false);
    setConnectionState('connecting');
    setStream(null);
    setMessages([]);
    setPinnedMessage(null);
    setViewerCount(null);
    setLikeCount(0);
    setStreamEndSummary(null);
    setCurrentLot(null);
    setSellerIdentity(null);
    setReconnectCount((n) => n + 1);
  }, []);

  // ── Connect to stream on mount ──
  useEffect(() => {
    let cancelled = false;
    let unsubChat: (() => void) | null = null;
    let unsubPinned: (() => void) | null = null;
    let unsubLikes: (() => void) | null = null;
    let unsubViewer: (() => void) | null = null;
    let unsubBids: (() => void) | null = null;
    let unsubLotChanges: (() => void) | null = null;
    let unsubLotLifecycle: (() => void) | null = null;
    let unsubStreamEnd: (() => void) | null = null;
    let unsubStreamStart: (() => void) | null = null;
    let unsubModeration: (() => void) | null = null;
    let unsubTransportState: (() => void) | null = null;
    let unsubResnapshot: (() => void) | null = null;

    (async () => {
      try {
        const connected = await connectToStream(sessionId);
        if (cancelled) return;
        if (!connected) {
          setConnectionState('error');
          return;
        }

        setStream(connected);
        setViewerCount(connected.viewerCount);
        setLikeCount(connected.likeCount);

        // Non-live sessions render their own states — an ended session gets
        // the ended screen (no summary: stats only exist for a stream the
        // viewer actually watched), a scheduled one the scheduled state.
        if (connected.status === 'ended') {
          setConnectionState('ended');
          return;
        }
        if (connected.status === 'scheduled') {
          setConnectionState('scheduled');
          // Go-live signal: the host's /start publishes live.session.started
          // on the session topic (streaming.ts mirrors live.session.ended's
          // grammar — the session's facts, no identity). Subscribing BEFORE
          // parking is what makes this screen a waiting room instead of a
          // dead end: the parked viewer transitions to the live stage
          // through the same full-reset reconnect path the error screen
          // uses — the effect cleanup unsubscribes this listener
          // atomically before the re-run, and the fresh connect re-fetches
          // the (now live) session, requests the viewer token this branch
          // skipped, and re-establishes the whole subscription set. A
          // duplicate event, or one landing after unmount, hits the
          // cancelled guard and the torn-down subscription.
          unsubStreamStart = subscribeToStreamEvents(sessionId, (event) => {
            if (cancelled || event.type !== 'stream_start') return;
            retry();
          });
          // A gap too large to replay on this topic surfaces as a resnapshot
          // signal — the parked viewer re-reads the session rather than
          // trusting that a started event they may have missed never came.
          // Still-scheduled re-parks: the re-run re-arms both subscriptions.
          unsubResnapshot = realtimeClient?.onResnapshot((topic) => {
            if (cancelled || topic !== liveSessionTopic(sessionId)) return;
            retry();
          }) ?? null;
          return;
        }

        const lot = connected.lots[connected.currentLotIndex] ?? null;
        setCurrentLot(lot);
        setConnectionState('live');
        track('live_stream_viewed', { stream_id: sessionId });

        // Resolve seller identity: the stream contract carries a name on
        // demo sessions; real sessions only carry hostUserId, so fetch the
        // public profile to fill identity honestly.
        if (!connected.sellerName && connected.sellerId) {
          try {
            const profile = await fetchPublicProfile(connected.sellerId);
            if (!cancelled && profile) {
              setSellerIdentity({
                name: profile.displayName ?? profile.username,
                avatar: profile.avatar,
                verified: profile.sellerVerified ?? profile.identityVerified ?? false,
              });
            }
          } catch {
            // Identity is best-effort — the header simply stays minimal.
          }
        } else if (connected.sellerName) {
          setSellerIdentity({
            name: connected.sellerName,
            avatar: connected.sellerAvatar ?? null,
            verified: connected.sellerVerified ?? false,
          });
        }

        // A failed chat snapshot must not fail the whole connect — the
        // stream is already live; chat simply starts empty and fills via
        // the subscription.
        const chatSnapshot = await fetchStreamChatSnapshot(sessionId)
          .catch(() => ({ messages: [], pinnedMessage: null }));
        if (cancelled) return;
        setMessages(chatSnapshot.messages);
        setPinnedMessage(chatSnapshot.pinnedMessage);

        unsubChat = subscribeToChat(sessionId, (payload) => {
          setMessages((prev) => [...prev.slice(-80), payload.message]);
        });

        unsubPinned = subscribeToPinnedMessage(sessionId, setPinnedMessage);

        unsubLikes = subscribeToLikes(sessionId, (payload) => {
          setLikeCount(payload.totalLikes);
        });

        unsubViewer = subscribeToViewerCount(sessionId, (payload) => {
          setViewerCount(payload.count);
        });

        unsubBids = subscribeToBids(sessionId, (payload) => {
          setCurrentLot((prev) => {
            if (!prev) return prev;
            // Ignore bid events that race in for a just-closed lot after a
            // lot-change — otherwise they corrupt the new lot's price.
            if (payload.lotId && prev.id !== payload.lotId && prev.listingId !== payload.lotId) {
              return prev;
            }
            return {
              ...prev,
              currentPrice: payload.newCurrentPrice ?? prev.currentPrice,
              bidCount: payload.newBidCount ?? prev.bidCount,
              // A snipe bid may have extended the deadline — keep the
              // countdown anchored to the latest server value.
              closesAt: payload.closesAt !== undefined ? payload.closesAt : prev.closesAt,
              extensionCount: payload.extensionCount ?? prev.extensionCount };
          });
        });

        unsubLotChanges = subscribeToLotChanges(sessionId, (payload) => {
          setCurrentLot({ ...payload.lot });
          setStream((prev) => prev ? { ...prev, currentLotIndex: payload.newLotIndex } : prev);
        });

        // Authoritative lot-engine events: open/close/sold/passed/cancelled
        // carry the lot aggregate; lot.extension (anti-snipe) carries the new
        // deadline at the top level. Both merge into the current lot so the
        // dock countdown and terminal states follow the server.
        //
        // Identity privacy: the shared session topic carries NO winner or
        // high-bidder id (routes/liveLotEngine.ts strips them — a public
        // topic cannot know its subscriber), so this merge reads the lot's
        // facts only. The viewer-state question — "did I win?" — is answered
        // by rereadEntitledLotState below, against the per-user projection.
        const soldRereadArmed = new Set<string>();
        const rereadEntitledLotState = async (lotId: string) => {
          if (soldRereadArmed.has(lotId)) return;
          soldRereadArmed.add(lotId);
          try {
            const latest = await fetchCurrentLot(sessionId);
            if (cancelled || !latest) return;
            setCurrentLot((prev) => {
              if (!prev) return prev;
              // Same-lot guard — the bid subscription's identity rule: a
              // rotated table's projection must never adopt onto the lot on
              // screen.
              const sameLot =
                (latest.lotId != null &&
                  (latest.lotId === prev.lotId ||
                    latest.lotId === prev.id ||
                    latest.lotId === prev.listingId)) ||
                latest.listingId === prev.listingId;
              if (!sameLot) return prev;
              // The entitled fields only: the projection states winnerId and
              // the order link to the winner themself and null to everyone
              // else. Hold facts keep their existing owners (the
              // order_created merge and the stated-hold wake).
              return {
                ...prev,
                winnerId: latest.winnerId ?? null,
                orderId: latest.orderId ?? prev.orderId,
              };
            });
          } catch {
            // The read failed — the lot keeps the facts the events stated;
            // the next read (resnapshot, reconnect, hold wake) answers again.
          }
        };
        unsubLotLifecycle = subscribeToStreamEvents(sessionId, (event) => {
          if (event.type !== 'lot_update') return;
          const raw = event.payload as Record<string, unknown>;
          const dto = (raw.lot ?? null) as {
            id?: string;
            listingId?: string;
            status?: string;
            closesAt?: string | null;
            extensionCount?: number;
            highBidMinor?: number;
            orderId?: string | null;
            buyNowPriceMinor?: number | null;
          } | null;
          // lot.opened carries the immutable listing snapshot (title/image).
          const snapshot = (raw.snapshot ?? null) as {
            title?: string;
            imageUrl?: string | null;
          } | null;
          // A lot that just sold: one bounded re-read of the entitled
          // per-user projection settles who won — the shared frames state
          // the sale, never the identity.
          if (dto?.status === 'sold') {
            const soldLotId = dto.id ?? (raw.lotId as string | undefined);
            if (soldLotId) void rereadEntitledLotState(soldLotId);
          }
          setCurrentLot((prev) => {
            if (!prev) return prev;
            const lotId = dto?.id ?? (raw.lotId as string | undefined);
            const listingId = dto?.listingId ?? (raw.listingId as string | undefined);
            if (listingId !== prev.listingId && lotId !== prev.id && lotId !== prev.lotId) return prev;
            const next = { ...prev };
            if (dto) {
              if (dto.id) next.lotId = dto.id;
              if (dto.closesAt !== undefined) next.closesAt = dto.closesAt;
              if (typeof dto.extensionCount === 'number') {
                next.extensionCount = dto.extensionCount;
              }
              // high_bid_minor is monotonic server-side — never let an
              // out-of-order event regress the displayed price.
              if (typeof dto.highBidMinor === 'number' && dto.highBidMinor > 0) {
                next.currentPrice = Math.max(prev.currentPrice, dto.highBidMinor / 100);
              }
              // The buy-now price is immutable after schedule — keep the
              // dock affordance in step with the authoritative aggregate.
              if (dto.buyNowPriceMinor !== undefined) {
                next.buyNowPrice = dto.buyNowPriceMinor != null
                  ? dto.buyNowPriceMinor / 100
                  : undefined;
              }
              if (dto.status === 'open' || dto.status === 'closing') {
                next.status = 'active';
              } else if (dto.status === 'sold') {
                next.status = 'sold';
              } else if (dto.status === 'passed' || dto.status === 'cancelled') {
                next.status = 'passed';
              }
            }
            // The order link arrives on lot.order_created (the shared frame
            // keeps the reference — it is the lot's commerce fact, not an
            // identity); the winner identity does not arrive here at all.
            const orderId = dto?.orderId ?? (raw.orderId as string | null | undefined);
            if (orderId) next.orderId = orderId;
            // The order link and the hold arrive together: routes/liveLotEngine.ts
            // emits lot.order_created with payload { lotId, orderId, reservationId,
            // expiresAt }, so a payload carrying a reservation id is the signature
            // of that event. The event states a deadline and nothing else — not
            // the reservation's status, not whether it has lapsed — so this merge
            // keeps the deadline and invents no state around it. A payload naming
            // no deadline clears the value instead of leaving the previous lot's
            // window on screen; the status question is answered by the projection
            // read armed below, which this surface arranges for itself.
            if (typeof raw.reservationId === 'string' && raw.reservationId) {
              next.reservationExpiresAt = readHoldDeadline(raw.expiresAt);
            }
            if (snapshot?.title) next.title = snapshot.title;
            if (snapshot?.imageUrl) next.imageUri = snapshot.imageUrl;
            if (typeof raw.closesAt === 'string' || raw.closesAt === null) {
              next.closesAt = raw.closesAt as string | null;
            }
            if (typeof raw.extensionCount === 'number') {
              next.extensionCount = raw.extensionCount;
            }
            return next;
          });
        });

        unsubStreamEnd = subscribeToStreamEvents(sessionId, (event) => {
          if (event.type === 'stream_end') {
            const summary = event.payload as StreamEndEventPayload;
            setStreamEndSummary(summary);
            setConnectionState('ended');
          }
        });

        // Host viewer moderation (R48): the kick event is how a connected
        // viewer learns they were ejected — the server can't revoke an
        // already-issued token mid-session. Only act when the event targets
        // this viewer; moderation events about other users are ignored.
        unsubModeration = subscribeToStreamEvents(sessionId, (event) => {
          if (!viewerUserId) return;
          if (
            event.type !== 'viewer_kicked' &&
            event.type !== 'viewer_muted' &&
            event.type !== 'viewer_unmuted'
          ) return;
          const payload = event.payload as ViewerModerationEventPayload;
          if (payload.userId !== viewerUserId) return;
          if (event.type === 'viewer_kicked') {
            setConnectionState('removed');
          } else {
            setViewerMuted(event.type === 'viewer_muted');
          }
        });

        // Canonical resnapshot — when the transport drops too many events
        // on this session's topic to replay (gap overflow), refetch the
        // session + chat snapshot rather than trusting accumulated deltas.
        // Epoch-guarded: an older fetch resolving late never overwrites a
        // newer snapshot.
        const resnapshot = async () => {
          const epoch = ++resnapshotEpochRef.current;
          try {
            const snapshot = await connectToStream(sessionId);
            if (cancelled || epoch !== resnapshotEpochRef.current) return;
            if (!snapshot) {
              setConnectionState('error');
              return;
            }
            setStream(snapshot);
            setViewerCount(snapshot.viewerCount);
            setLikeCount(snapshot.likeCount);
            if (snapshot.status === 'ended') {
              setConnectionState('ended');
              return;
            }
            if (snapshot.status === 'scheduled') {
              setConnectionState('scheduled');
              return;
            }
            setCurrentLot(snapshot.lots[snapshot.currentLotIndex] ?? null);
            setConnectionState('live');
            // Chat refetch is its own attempt — a failure keeps the
            // last-known messages rather than wiping the list, while the
            // fresher session snapshot above still applies.
            try {
              const chatSnapshot = await fetchStreamChatSnapshot(sessionId);
              if (cancelled || epoch !== resnapshotEpochRef.current) return;
              setMessages(chatSnapshot.messages);
              setPinnedMessage(chatSnapshot.pinnedMessage);
            } catch {
              // Keep last-known chat — subscriptions stay live.
            }
          } catch {
            // Keep the last-known state — the subscriptions stay live and
            // the next resnapshot signal or a manual retry recovers.
          } finally {
            if (!cancelled && epoch === resnapshotEpochRef.current) {
              setReconnecting(false);
            }
          }
        };

        // Transport recovery → the feed is stale until replay or a
        // resnapshot lands. 'disconnected' is terminal for the client's
        // backoff, so the flag clears rather than promising a recovery
        // that is no longer running.
        unsubTransportState = realtimeClient?.onStateChange((state) => {
          if (cancelled) return;
          if (state === 'reconnecting') {
            setReconnecting(true);
          } else if (state === 'connected' || state === 'disconnected') {
            setReconnecting(false);
          }
        }) ?? null;

        unsubResnapshot = realtimeClient?.onResnapshot((topic) => {
          if (cancelled || topic !== liveSessionTopic(sessionId)) return;
          setReconnecting(true);
          void resnapshot();
        }) ?? null;
      } catch {
        if (!cancelled) {
          setConnectionState('error');
        }
      }
    })();

    return () => {
      cancelled = true;
      unsubChat?.();
      unsubPinned?.();
      unsubLikes?.();
      unsubViewer?.();
      unsubBids?.();
      unsubLotChanges?.();
      unsubLotLifecycle?.();
      unsubStreamEnd?.();
      unsubStreamStart?.();
      unsubModeration?.();
      unsubTransportState?.();
      unsubResnapshot?.();
      disconnectFromStream(sessionId);
    };
    // retry is a stable useCallback — listed because the scheduled branch's
    // go-live handler calls it; its identity never changes, so it never
    // triggers a re-run.
  }, [sessionId, viewerUserId, reconnectCount, realtimeClient, retry]);

  /** The one bounded wake for a stated hold answer lives in useStatedHoldReread,
   *  which the host's lot panel calls too — one rule, one implementation, both
   *  sides of the same transaction (§7), and the reference shape behind it
   *  (itemcard/MyEbayItemCardEndDateUpdaterKt.java:84 keyed on the server's own
   *  value, CountdownTimerConfig.java:35-46 refusing to tick at all past a bound)
   *  is documented there. What is specific to this surface is the pair of
   *  arguments: `fetchCurrentLot` is the authoritative projection read — it
   *  restates the hold's status, its deadline and the database's own lapsed
   *  judgement — and the adoption guard, which is that a wake may not overwrite
   *  an answer newer than the one it was armed for. */
  useStatedHoldReread({
    hold: currentLot,
    reread: () => fetchCurrentLot(sessionId),
    adopt: (latest) => {
      const armedFor = currentLot?.reservationExpiresAt;
      setCurrentLot((prev) => (prev?.reservationExpiresAt === armedFor ? latest : prev));
    },
  });

  /** Adopt a row the server confirmed for this viewer but deliberately did
   *  not broadcast: a live-chat message held for review reaches its author
   *  through the send response, never through the room subscription. It is a
   *  stored row with a real id, not an optimistic guess. */
  const adoptHeldMessage = useCallback((message: LiveStreamChatMessage) => {
    setMessages((prev) =>
      prev.some((m) => m.id === message.id) ? prev : [...prev.slice(-80), message]);
  }, []);

  return {
    connectionState,
    stream,
    messages,
    pinnedMessage,
    adoptHeldMessage,
    viewerCount,
    likeCount,
    /** Applies the server's confirmed like total — the live.like
     *  broadcast is authoritative; this exists so the liker's own POST
     *  response updates the count without waiting for the echo. */
    setLikeCount,
    sellerIdentity,
    streamEndSummary,
    currentLot,
    setCurrentLot,
    viewerMuted,
    reconnecting,
    retry };
}
