'use client';

import { useEffect, useMemo, useState } from 'react';
import { DATA_MODE } from '@/lib/api/client';
import type { Conversation } from '@/lib/contracts/domain';
import {
  mergeSharedMedia,
  remoteMediaItemFor,
  sharedMediaItemsFor,
  type RemoteMediaRow,
  type SharedMediaItem,
} from './sharedMediaModel';

export function useSharedMedia(
  conversation: Conversation | null | undefined,
  viewerId?: string,
) {
  // The feed is kept as the rows the server returned. Mapping them here would
  // need the conversation object, and a conversation from the query cache is
  // not the same object on every render: keying the fetch on it re-fires the
  // request forever. The rows are the durable part; the mapping belongs to the
  // render that has both sources in scope.
  const [remoteRows, setRemoteRows] = useState<RemoteMediaRow[]>([]);
  const conversationId = conversation?.id;

  // Live mode fetches the server media feed once — the local store only
  // retains recently scrolled messages. Fixture mode is already complete.
  useEffect(() => {
    if (!conversationId || DATA_MODE !== 'live') return;
    let active = true;
    import('@/lib/api/http')
      .then(({ fetchJson }) =>
        fetchJson<{ items?: unknown[] }>(
          `/chat/conversations/${conversationId}/media?limit=60`,
        ),
      )
      .then((payload) => {
        if (!active || !payload?.items) return;
        setRemoteRows(payload.items as RemoteMediaRow[]);
      })
      .catch(() => {
        // Media absence is honest — the grid renders what the thread knows.
      });
    return () => {
      active = false;
    };
  }, [conversationId]);

  // The grid and the thread are one conversation's media read two ways, so
  // ordering and attribution are settled in the model rather than here.
  return useMemo(() => {
    if (!conversation) return [];
    const remote = remoteRows
      .map((row) => remoteMediaItemFor(conversation, row, viewerId))
      .filter((item): item is SharedMediaItem => item !== null);
    return mergeSharedMedia(sharedMediaItemsFor(conversation, viewerId), remote);
  }, [conversation, remoteRows, viewerId]);
}
