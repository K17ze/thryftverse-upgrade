'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { parseApiError } from '@/lib/api/http';
import * as liveService from '@/lib/api/services/live';
import { useToast } from '@/components/ui/Toast';
import { useChatRealtime } from '@/lib/hooks/chat-realtime';
import { useHydrated } from '@/lib/store/useStore';
import type { LiveSession } from '@/lib/data/fixtures-media';
import type { LiveChatMessage } from './useLiveChat';
import {
  CHAT_RESYNC_MS,
  type LivePlaybackState,
  type LiveRoomEndSummary,
  type RealtimeEnvelope,
} from './liveRoomTypes';

export interface UseLiveRealtimeChannelParams {
  live: boolean;
  session: LiveSession | null;
  sessionId: string | null;
  isLiveNow: boolean;
  isGuest: boolean;
  myId: string | null;
  attempt: number;
  playback: LivePlaybackState;
  setPlayback: React.Dispatch<React.SetStateAction<LivePlaybackState>>;
}

export function useLiveRealtimeChannel({
  live,
  session,
  sessionId,
  isLiveNow,
  isGuest,
  myId,
  attempt,
  playback,
  setPlayback,
}: UseLiveRealtimeChannelParams) {
  const { show } = useToast();
  const qc = useQueryClient();

  const [viewerCount, setViewerCount] = useState<number | null>(null);
  /** Aggregate heart count — seeded from the session row, converged by
   *  `live.like` on the session topic (the sender's own confirmed total
   *  is applied through setLikeCount so the tap doesn't wait on the
   *  echo). Monotonic server-side; never a simulated bump. */
  const [likeCount, setLikeCount] = useState<number | null>(
    session?.likeCount ?? null,
  );
  const [messages, setMessages] = useState<LiveChatMessage[]>([]);
  const [pinnedMessage, setPinnedMessage] = useState<LiveChatMessage | null>(null);
  const [muted, setMuted] = useState(false);
  const [endSummary, setEndSummary] = useState<LiveRoomEndSummary | null>(null);
  /** The last `live.bid.placed` that displaced THIS viewer — the dock's
   *  quiet "You've been outbid" state. Cleared when the viewer leads
   *  again or the table rotates to a new lot. */
  const [outbid, setOutbid] = useState<{ lotId: string | null; at: number } | null>(null);

  const seenIds = useRef(new Set<string>());

  const mapMessage = useCallback(
    (m: liveService.StreamChatMessage): LiveChatMessage => ({
      id: m.id,
      user: m.userName,
      text: m.message,
      kind: m.type === 'message' ? 'chat' : 'system',
      seller: m.isSeller,
      mine: myId != null && m.userId === myId,
      held: m.moderationState === 'quarantined',
      moderationState: m.moderationState,
    }),
    [myId],
  );

  const appendMessage = useCallback(
    (m: liveService.StreamChatMessage) => {
      if (seenIds.current.has(m.id)) return;
      seenIds.current.add(m.id);
      setMessages((prev) => [...prev.slice(-120), mapMessage(m)]);
    },
    [mapMessage],
  );

  const appendSystemLine = useCallback((id: string, text: string) => {
    setMessages((prev) => {
      if (prev.some((m) => m.id === id)) return prev;
      return [...prev, { id, user: '', text, kind: 'system' as const }];
    });
  }, []);

  // ── Chat snapshot — initial history + a slow reconciliation poll. ──
  useEffect(() => {
    if (!live || !sessionId) {
      setMessages([]);
      return;
    }
    seenIds.current = new Set();
    let cancelled = false;

    const sellerName = session?.sellerName || 'the host';
    const load = async () => {
      try {
        const snapshot = await liveService.fetchStreamChatSnapshot(sessionId);
        const rows = snapshot.messages;
        if (cancelled) return;
        setPinnedMessage(snapshot.pinnedMessage ? mapMessage(snapshot.pinnedMessage) : null);
        seenIds.current = new Set(rows.map((r) => r.id));
        setMessages([
          {
            id: `${sessionId}-join`,
            user: '',
            text:
              session?.status === 'ended'
                ? 'Chat from the live show'
                : `You joined @${sellerName}’s show`,
            kind: 'system',
          },
          ...rows.map(mapMessage),
        ]);
      } catch {
        // History is best-effort — SSE keeps appending over an empty base.
      }
    };

    void load();
    const poll = window.setInterval(load, CHAT_RESYNC_MS);
    return () => {
      cancelled = true;
      window.clearInterval(poll);
    };
  }, [live, sessionId, session?.sellerName, session?.status, mapMessage]);

  // ── SSE session channel — `live.session:{id}` rides the shared
  //    multiplexed stream useChatRealtime owns (the same grammar
  //    useAuctionRealtime established): ONE app connection instead of a
  //    dedicated fetch-stream, per-topic seq watermarks, and a
  //    gap-or-reconnect resync through onResync. A late-arriving
  //    resnapshot for a session the viewer already left must not land —
  //    the sessionIdRef guard replaces the pump's `disposed` flag. ──
  const hydrated = useHydrated();
  const sessionIdRef = useRef(sessionId);
  sessionIdRef.current = sessionId;

  const resnapshot = useCallback(() => {
    const sid = sessionIdRef.current;
    if (!sid) return;
    void liveService
      .fetchStreamChatSnapshot(sid)
      .then((snapshot) => {
        if (sessionIdRef.current !== sid) return;
        const rows = snapshot.messages;
        setPinnedMessage(snapshot.pinnedMessage ? mapMessage(snapshot.pinnedMessage) : null);
        seenIds.current = new Set(rows.map((r) => r.id));
        setMessages((prev) => [
          ...prev.filter((m) => m.kind === 'system'),
          ...rows.map(mapMessage),
        ]);
      })
      .catch(() => {});
    void qc.invalidateQueries({ queryKey: ['live-current-lot', sid] });
    void qc.invalidateQueries({ queryKey: ['live-lots', sid] });
    void qc.invalidateQueries({ queryKey: ['live-sessions'] });
  }, [qc, mapMessage]);

  const channelEnabled =
    hydrated && live && Boolean(sessionId) && isLiveNow && !isGuest;

  const handleEvent = (event: RealtimeEnvelope) => {
    const payload = event.payload ?? {};
    switch (event.type) {
      case 'live.chat.message': {
        const message = payload.message as
          | liveService.StreamChatMessage
          | undefined;
        if (message?.id) appendMessage(message);
        return;
      }
      case 'live.chat.pinned': {
        const message = payload.message as liveService.StreamChatMessage | undefined;
        if (message) setPinnedMessage(mapMessage(message));
        return;
      }
      case 'live.chat.unpinned': {
        setPinnedMessage(null);
        return;
      }
      case 'live.viewer_count.update': {
        if (typeof payload.count === 'number') setViewerCount(payload.count);
        return;
      }
      case 'live.like': {
        // The server total is monotonic — a stale frame never drags it
        // back below the count the viewer already saw.
        if (typeof payload.totalLikes === 'number') {
          const total = payload.totalLikes;
          setLikeCount((prev) => Math.max(prev ?? 0, total));
        }
        return;
      }
      case 'live.session.ended': {
        setPlayback('ended');
        setEndSummary({
          totalViewers:
            typeof payload.totalViewers === 'number' ? payload.totalViewers : 0,
          lotsSold: typeof payload.lotsSold === 'number' ? payload.lotsSold : 0,
          totalSales:
            typeof payload.totalSales === 'number' ? payload.totalSales : 0,
        });
        void qc.invalidateQueries({ queryKey: ['live-sessions'] });
        return;
      }
      case 'live.viewer.kicked': {
        if (myId && payload.userId === myId) {
          setPlayback('removed');
          appendSystemLine(
            `${sessionId}-kicked`,
            'The host removed you from this stream',
          );
        }
        return;
      }
      case 'live.viewer.muted': {
        if (myId && payload.userId === myId) {
          setMuted(true);
          appendSystemLine(
            `${sessionId}-muted`,
            'The host muted you — you can watch but not chat',
          );
        }
        return;
      }
      case 'live.viewer.unmuted': {
        if (myId && payload.userId === myId) setMuted(false);
        return;
      }
      case 'live.bid.placed': {
        // The `lot` payload is the post-resolution current-lot
        // projection — merge it so the dock's leader, price, bid count
        // and countdown update this frame instead of on the next poll.
        // The leader here is the proxy engine's verdict (leadingBidderId
        // is already folded into lot.highBidderId), so an instantly-
        // outbid ceiling never flashes "You're winning" off its own echo.
        const lot = payload.lot as liveService.BackendCurrentLot | undefined;
        const lotId = typeof payload.lotId === 'string' ? payload.lotId : null;
        if (lot && sessionId) {
          qc.setQueryData<liveService.LiveLot | null>(
            ['live-current-lot', sessionId],
            (prev) => {
              // A bid event racing in for a just-closed lot after the
              // table rotated must not corrupt the new lot's state —
              // same guard the mobile dock applies.
              if (prev && lotId && prev.id !== lotId && prev.listingId !== lot.listingId) {
                return prev;
              }
              // The post-resolution frame carries no live_lots join —
              // same-lot carry-over keeps title/postage/lot identity.
              return liveService.mapCurrentLotWire(lot, prev);
            },
          );
        }
        if (myId) {
          if (payload.outbidUserId === myId) {
            setOutbid({ lotId, at: Date.now() });
          } else if (payload.leadingBidderId === myId) {
            setOutbid((prev) => (prev && prev.lotId === lotId ? null : prev));
          }
        }
        // The queue rows carry bid counts the merge can't supply.
        void qc.invalidateQueries({ queryKey: ['live-lots', sessionId] });
        return;
      }
      case 'live.current_lot.update': {
        // The pin moved — the payload's lot is the full projection, so
        // the dock swaps lots this frame (title/image/postage included).
        const lot = payload.lot as liveService.BackendCurrentLot | undefined;
        if (lot && sessionId) {
          qc.setQueryData<liveService.LiveLot | null>(
            ['live-current-lot', sessionId],
            (prev) => liveService.mapCurrentLotWire(lot, prev),
          );
        }
        setOutbid(null); // outbid notices never carry across lots
        void qc.invalidateQueries({ queryKey: ['live-lots', sessionId] });
        return;
      }
      default: {
        if (event.type === 'lot.extension' && sessionId) {
          // Anti-snipe — the extension frame carries the new deadline, so
          // every viewer's countdown re-syncs now rather than on a poll.
          const closesAt =
            typeof payload.closesAt === 'string' ? payload.closesAt : null;
          const extensionCount =
            typeof payload.extensionCount === 'number' ? payload.extensionCount : null;
          if (closesAt != null || extensionCount != null) {
            qc.setQueryData<liveService.LiveLot | null>(
              ['live-current-lot', sessionId],
              (prev) =>
                prev
                  ? {
                      ...prev,
                      closesAt: closesAt ?? prev.closesAt,
                      extensionCount: extensionCount ?? prev.extensionCount,
                    }
                  : prev,
            );
          }
        }
        if (event.type?.startsWith('lot.') ?? false) {
          void qc.invalidateQueries({
            queryKey: ['live-current-lot', sessionId],
          });
          void qc.invalidateQueries({ queryKey: ['live-lots', sessionId] });
        }
      }
    }
  };

  useChatRealtime({
    topics: [sessionId ? `live.session:${sessionId}` : null],
    enabled: channelEnabled,
    onEvent: handleEvent,
    onResync: resnapshot,
  });

  // Like-count seed — a fresh session re-seeds from its own row; a later
  // poll landing a newer total merges upward only (the aggregate is
  // monotonic, so a stale row must never drag the count backwards).
  const likeSeed = session?.likeCount;
  useEffect(() => {
    setLikeCount(likeSeed ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.id]);
  useEffect(() => {
    if (likeSeed == null) return;
    setLikeCount((prev) => Math.max(prev ?? 0, likeSeed));
  }, [likeSeed]);

  // Retry + identity transitions owe the caches a resnapshot. The shared
  // stream treats a same-topic re-subscribe as a no-op, so the `attempt`
  // bump (which force-reconnects the LiveKit join) maps to a resync here
  // — the old pump's effect-dep behaviour, kept honest. The mount pass is
  // skipped: the snapshot effect above already loads history.
  const resyncKey = `${attempt}:${myId ?? ''}`;
  const resyncArmed = useRef(false);
  useEffect(() => {
    if (!resyncArmed.current) {
      resyncArmed.current = true;
      return;
    }
    if (channelEnabled) resnapshot();
  }, [resyncKey, channelEnabled, resnapshot]);

  const send =
    live && isLiveNow && playback !== 'removed' && playback !== 'ended' && !muted
      ? (text: string) => {
          void liveService
            .sendStreamChatMessage(sessionId as string, text)
            .then((m) => appendMessage(m))
            .catch((error: unknown) => {
              show(parseApiError(error, 'Message was not sent').message, 'error');
            });
        }
      : null;

  return {
    viewerCount,
    /** SSE-converged heart aggregate — null until the session row or a
     *  `live.like` frame supplies the server total. */
    likeCount,
    /** Applies the sender's own confirmed total — same write native
     *  makes from useLiveReactions so the tap doesn't wait on the echo. */
    setLikeCount,
    messages,
    pinnedMessage,
    muted,
    endSummary,
    /** Set when the session topic reported this viewer displaced —
     *  `{ lotId, at }`; null once they lead again or the table moves. */
    outbid,
    send,
  };
}
