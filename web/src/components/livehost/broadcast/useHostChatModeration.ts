'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import { parseApiError } from '@/lib/api/http';
import * as liveService from '@/lib/api/services/live';
import { useChatRealtime } from '@/lib/hooks/chat-realtime';
import { useHydrated } from '@/lib/store/useStore';
import type { LiveChatMessage } from '@/components/live/useLiveChat';
import type { LiveRoomEndSummary } from '@/components/live/useLiveRoom';
import {
  CHAT_RESYNC_MS,
  type HostBroadcastPhase,
  type HostChatter,
  type RealtimeEnvelope,
} from './broadcastTypes';

export interface UseHostChatModerationParams {
  active: boolean;
  sessionId: string | null;
  phase: HostBroadcastPhase;
  isGuest: boolean;
  myId: string | null;
  attempt: number;
  initialViewers?: number | null;
  onSessionEnded: (summary: LiveRoomEndSummary) => void;
  show: (message: string, tone?: 'info' | 'success' | 'error') => void;
  qc: QueryClient;
}

export function useHostChatModeration({
  active,
  sessionId,
  phase,
  isGuest,
  myId,
  attempt,
  initialViewers,
  onSessionEnded,
  show,
  qc,
}: UseHostChatModerationParams) {
  const [viewerCount, setViewerCount] = useState<number | null>(
    initialViewers ?? null,
  );
  const [messages, setMessages] = useState<LiveChatMessage[]>([]);
  const [pinnedMessageId, setPinnedMessageId] = useState<string | null>(null);
  const [chatters, setChatters] = useState<HostChatter[]>([]);
  const [mutedViewers, setMutedViewers] = useState<
    liveService.MutedStreamViewer[]
  >([]);

  const seenIds = useRef(new Set<string>());
  const chatterMapRef = useRef(new Map<string, string>());
  const phaseRef = useRef(phase);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const mapMessage = useCallback(
    (m: liveService.StreamChatMessage): LiveChatMessage => ({
      id: m.id,
      user: m.userName,
      text: m.message,
      kind: m.type === 'message' ? 'chat' : 'system',
      seller: m.isSeller,
      mine: myId != null && m.userId === myId,
      userId: m.userId,
      held: m.moderationState === 'quarantined',
      moderationState: m.moderationState,
    }),
    [myId],
  );

  const trackChatter = useCallback((m: liveService.StreamChatMessage) => {
    if (m.isSeller || !m.userId) return;
    const map = chatterMapRef.current;
    if (map.has(m.userId)) return;
    map.set(m.userId, m.userName);
    setChatters(
      [...map.entries()].map(([userId, userName]) => ({ userId, userName })),
    );
  }, []);

  const appendMessage = useCallback(
    (m: liveService.StreamChatMessage) => {
      trackChatter(m);
      if (seenIds.current.has(m.id)) return;
      seenIds.current.add(m.id);
      setMessages((prev) => [...prev.slice(-150), mapMessage(m)]);
    },
    [mapMessage, trackChatter],
  );

  const appendSystemLine = useCallback((id: string, text: string) => {
    setMessages((prev) => {
      if (prev.some((m) => m.id === id)) return prev;
      return [...prev, { id, user: '', text, kind: 'system' as const }];
    });
  }, []);

  // ── Chat snapshot ──
  useEffect(() => {
    if (!active || !sessionId || phase !== 'live') return;
    let cancelled = false;

    const load = async () => {
      try {
        const snapshot = await liveService.fetchStreamChatSnapshot(sessionId);
        const rows = snapshot.messages;
        if (cancelled) return;
        setPinnedMessageId(snapshot.pinnedMessage?.id ?? null);
        seenIds.current = new Set(rows.map((r) => r.id));
        const map = chatterMapRef.current;
        for (const r of rows) {
          if (!r.isSeller && r.userId) map.set(r.userId, r.userName);
        }
        setChatters(
          [...map.entries()].map(([userId, userName]) => ({
            userId,
            userName,
          })),
        );
        setMessages((prev) => [
          ...prev.filter((m) => m.kind === 'system'),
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
  }, [active, sessionId, phase, mapMessage]);

  // ── Muted-viewer baseline ──
  useEffect(() => {
    if (!active || !sessionId || isGuest) return;
    let cancelled = false;
    const load = () =>
      liveService
        .fetchMutedStreamViewers(sessionId)
        .then((rows) => {
          if (!cancelled) setMutedViewers(rows);
        })
        .catch(() => {});
    void load();
    return () => {
      cancelled = true;
    };
  }, [active, sessionId, isGuest, attempt]);

  // ── SSE session channel — `live.session:{id}` rides the shared
  //    multiplexed stream useChatRealtime owns (the same grammar the
  //    viewer's useLiveRealtimeChannel follows): ONE app connection, the
  //    topic admitted pre-live for the host, per-topic seq watermarks,
  //    gap-or-reconnect resync through onResync. The sessionIdRef guard
  //    replaces the pump's `disposed` flag — a resnapshot resolving after
  //    a session switch must not land on the new console's state. ──
  const hydrated = useHydrated();
  const sessionIdRef = useRef(sessionId);
  sessionIdRef.current = sessionId;
  const currentSession = () => sessionIdRef.current;

  const resnapshot = useCallback(() => {
    const sid = currentSession();
    if (!sid) return;
    if (phaseRef.current === 'live') {
      void liveService
        .fetchStreamChatSnapshot(sid)
        .then((snapshot) => {
          if (sessionIdRef.current !== sid) return;
          const rows = snapshot.messages;
          setPinnedMessageId(snapshot.pinnedMessage?.id ?? null);
          seenIds.current = new Set(rows.map((r) => r.id));
          const map = chatterMapRef.current;
          for (const r of rows) {
            if (!r.isSeller && r.userId) map.set(r.userId, r.userName);
          }
          setChatters(
            [...map.entries()].map(([userId, userName]) => ({
              userId,
              userName,
            })),
          );
          setMessages((prev) => [
            ...prev.filter((m) => m.kind === 'system'),
            ...rows.map(mapMessage),
          ]);
        })
        .catch(() => {});
    }
    void liveService
      .fetchMutedStreamViewers(sid)
      .then((rows) => {
        if (sessionIdRef.current === sid) setMutedViewers(rows);
      })
      .catch(() => {});
    void qc.invalidateQueries({ queryKey: ['live-current-lot', sid] });
    void qc.invalidateQueries({ queryKey: ['live-lots', sid] });
    void qc.invalidateQueries({ queryKey: ['live-sessions'] });
  }, [qc, mapMessage]);

  const handleEvent = (event: RealtimeEnvelope) => {
    const sid = currentSession();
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
        if (message) setPinnedMessageId(message.id);
        return;
      }
      case 'live.chat.unpinned': {
        setPinnedMessageId(null);
        return;
      }
      case 'live.viewer_count.update': {
        if (typeof payload.count === 'number') setViewerCount(payload.count);
        return;
      }
      case 'live.session.ended': {
        onSessionEnded({
          totalViewers:
            typeof payload.totalViewers === 'number' ? payload.totalViewers : 0,
          lotsSold: typeof payload.lotsSold === 'number' ? payload.lotsSold : 0,
          totalSales:
            typeof payload.totalSales === 'number' ? payload.totalSales : 0,
        });
        void qc.invalidateQueries({ queryKey: ['live-sessions'] });
        return;
      }
      case 'live.viewer.muted':
      case 'live.viewer.unmuted': {
        if (!sid) return;
        void liveService
          .fetchMutedStreamViewers(sid)
          .then((rows) => {
            if (sessionIdRef.current === sid) setMutedViewers(rows);
          })
          .catch(() => {});
        return;
      }
      case 'live.viewer.kicked': {
        return;
      }
      case 'live.bid.placed':
      case 'live.current_lot.update': {
        // The `lot` payload is the post-resolution current-lot
        // projection — merge it so the host lot board's price, leader
        // and countdown move this frame instead of on the next poll.
        const lot = payload.lot as liveService.BackendCurrentLot | undefined;
        if (lot && sessionId) {
          qc.setQueryData<liveService.LiveLot | null>(
            ['live-current-lot', sessionId],
            (prev) => {
              const lotId =
                typeof payload.lotId === 'string' ? payload.lotId : null;
              if (prev && lotId && prev.id !== lotId && prev.listingId !== lot.listingId) {
                return prev;
              }
              // Sparse post-resolution frames (no live_lots join) keep
              // the previous row's settled fields via same-lot carry-over.
              return liveService.mapCurrentLotWire(lot, prev);
            },
          );
        }
        void qc.invalidateQueries({ queryKey: ['live-lots', sessionId] });
        return;
      }
      default: {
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
    enabled:
      hydrated && active && Boolean(sessionId) && !isGuest && phase !== 'ended',
    onEvent: handleEvent,
    onResync: resnapshot,
  });

  const send =
    active && phase === 'live' && sessionId
      ? (text: string) => {
          void liveService
            .sendStreamChatMessage(sessionId, text)
            .then(appendMessage)
            .catch((error: unknown) => {
              show(
                parseApiError(error, 'Message was not sent').message,
                'error',
              );
            });
        }
      : null;

  const muteViewer = useCallback(
    async (userId: string) => {
      if (!sessionId) return;
      await liveService.setStreamViewerMuted(sessionId, userId, true);
      setMutedViewers((prev) =>
        prev.some((v) => v.userId === userId)
          ? prev
          : [
              ...prev,
              { userId, mutedAt: new Date().toISOString(), mutedBy: myId },
            ],
      );
    },
    [sessionId, myId],
  );

  const unmuteViewer = useCallback(
    async (userId: string) => {
      if (!sessionId) return;
      await liveService.setStreamViewerMuted(sessionId, userId, false);
      setMutedViewers((prev) => prev.filter((v) => v.userId !== userId));
    },
    [sessionId],
  );

  const kickViewer = useCallback(
    async (userId: string) => {
      if (!sessionId) return;
      const count = await liveService.kickStreamViewer(sessionId, userId);
      setViewerCount(count);
    },
    [sessionId],
  );

  const pinMessage = useCallback(async (messageId: string | null) => {
    if (!sessionId) return;
    await liveService.setPinnedStreamChatMessage(sessionId, messageId);
    setPinnedMessageId(messageId);
  }, [sessionId]);

  return {
    viewerCount,
    messages,
    pinnedMessageId,
    chatters,
    mutedViewers,
    send,
    muteViewer,
    unmuteViewer,
    kickViewer,
    pinMessage,
    appendSystemLine,
  };
}
