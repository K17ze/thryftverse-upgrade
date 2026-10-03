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
  const [messages, setMessages] = useState<LiveChatMessage[]>([]);
  const [muted, setMuted] = useState(false);
  const [endSummary, setEndSummary] = useState<LiveRoomEndSummary | null>(null);

  const seenIds = useRef(new Set<string>());

  const mapMessage = useCallback(
    (m: liveService.StreamChatMessage): LiveChatMessage => ({
      id: m.id,
      user: m.userName,
      text: m.message,
      kind: m.type === 'message' ? 'chat' : 'system',
      seller: m.isSeller,
      mine: myId != null && m.userId === myId,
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
        const rows = await liveService.fetchStreamChatMessages(sessionId);
        if (cancelled) return;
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
      .fetchStreamChatMessages(sid)
      .then((rows) => {
        if (sessionIdRef.current !== sid) return;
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
      case 'live.viewer_count.update': {
        if (typeof payload.count === 'number') setViewerCount(payload.count);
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
      default: {
        if (
          event.type === 'live.bid.placed' ||
          event.type === 'live.current_lot.update' ||
          (event.type?.startsWith('lot.') ?? false)
        ) {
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
    messages,
    muted,
    endSummary,
    send,
  };
}
