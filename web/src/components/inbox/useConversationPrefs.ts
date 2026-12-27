'use client';

/**
 * useConversationPrefs — the single read/write path for per-viewer
 * conversation preferences (mute, archive).
 *
 * Reads resolve display truth: a hydrated local override wins, then the
 * live `conversation.isMuted`/`isArchived` flag, then "not set". Writes
 * are intent: the override lands optimistically, live mode posts the
 * matching edge (POST/DELETE /mute|/archive), and a failed write reverts
 * to the prior override — or clears it so the thread follows the server
 * again — and says so in a toast. Fixture mode stays local; the
 * 'conversations' caches are re-read either way so a refetch can never
 * contradict the row.
 */

import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Conversation } from '@/lib/contracts/domain';
import { DATA_MODE } from '@/lib/api/client';
import * as chatService from '@/lib/api/services/chat';
import { liveConversationApi } from './groupAdmin';
import { useInboxPrefs } from '@/lib/store/inboxPrefs';
import { useHydrated } from '@/lib/store/useStore';
import { useToast } from '@/components/ui/Toast';

type PrefApply = (id: string, value: boolean | null) => void;
type PrefEdge = (id: string, value: boolean) => Promise<void>;

export function useConversationPrefs() {
  const qc = useQueryClient();
  const toast = useToast();
  const hydrated = useHydrated();
  const mutedMap = useInboxPrefs((s) => s.muted);
  const archivedMap = useInboxPrefs((s) => s.archived);
  const pinnedMap = useInboxPrefs((s) => s.pinned);
  const setMutedPref = useInboxPrefs((s) => s.setMuted);
  const setArchivedPref = useInboxPrefs((s) => s.setArchived);
  const setPinnedPref = useInboxPrefs((s) => s.setPinned);

  const isMuted = useCallback(
    (c: Conversation) => (hydrated ? mutedMap[c.id] : undefined) ?? c.isMuted === true,
    [hydrated, mutedMap],
  );

  const isArchived = useCallback(
    (c: Conversation) => (hydrated ? archivedMap[c.id] : undefined) ?? c.isArchived === true,
    [hydrated, archivedMap],
  );

  // A server projection wins after hydration; the persisted override is
  // only an optimistic bridge while a pin write/refetch is in flight.
  const isPinned = useCallback(
    (c: Conversation) =>
      (c as { isPinned?: boolean }).isPinned ??
      (hydrated ? pinnedMap[c.id] : undefined) ?? false,
    [hydrated, pinnedMap],
  );

  // Resolves with the outcome — true once the write landed, false after the
  // rollback + failure toast. Callers that announce the action gate their
  // success line on this boolean (§11: no success for an unconfirmed
  // outcome — round 66's discipline, applied here); callers that simply
  // float the write are unaffected, and no caller can hit an unhandled
  // rejection because failure resolves false rather than throwing.
  const writePref = useCallback(
    (
      c: Conversation,
      next: boolean,
      map: Record<string, boolean>,
      apply: PrefApply,
      edge: PrefEdge,
      label: string,
    ): Promise<boolean> => {
      // false and absent revert differently — absent restores "follow
      // server", so the prior entry is read before the write lands.
      const prev = Object.prototype.hasOwnProperty.call(map, c.id) ? map[c.id] : null;
      apply(c.id, next);
      if (DATA_MODE === 'live') {
        return edge(c.id, next)
          .then(() => qc.invalidateQueries({ queryKey: ['conversations'] }))
          .then(() => true)
          .catch(() => {
            apply(c.id, prev);
            toast.show(`Couldn't ${label} this conversation — try again`, 'error');
            return false;
          });
      }
      void qc.invalidateQueries({ queryKey: ['conversations'] });
      return Promise.resolve(true);
    },
    [qc, toast],
  );

  const setMuted = useCallback(
    (c: Conversation, muted: boolean) =>
      writePref(
        c,
        muted,
        mutedMap,
        setMutedPref,
        chatService.setConversationMuted,
        muted ? 'mute' : 'unmute',
      ),
    [mutedMap, setMutedPref, writePref],
  );

  const setArchived = useCallback(
    (c: Conversation, archived: boolean) =>
      writePref(
        c,
        archived,
        archivedMap,
        setArchivedPref,
        chatService.setConversationArchived,
        archived ? 'archive' : 'unarchive',
      ),
    [archivedMap, setArchivedPref, writePref],
  );

  // Same outcome contract as writePref — resolves true/false so a caller
  // that announces the pin gates its success line on the write's result.
  const setPinned = useCallback(
    (c: Conversation, pinned: boolean): Promise<boolean> => {
      const previous = Object.prototype.hasOwnProperty.call(pinnedMap, c.id) ? pinnedMap[c.id] : null;
      setPinnedPref(c.id, pinned);
      if (DATA_MODE !== 'live') { void qc.invalidateQueries({ queryKey: ['conversations'] }); return Promise.resolve(true); }
      return liveConversationApi.setPinned(c.id, pinned)
        .then(() => qc.invalidateQueries({ queryKey: ['conversations'] }))
        .then(() => { setPinnedPref(c.id, null); return true; })
        .catch(() => { setPinnedPref(c.id, previous); toast.show(`Couldn't ${pinned ? 'pin' : 'unpin'} this conversation — try again`, 'error'); return false; });
    },
    [pinnedMap, setPinnedPref, qc, toast],
  );

  return { hydrated, isMuted, isArchived, isPinned, setMuted, setArchived, setPinned };
}
