'use client';

/**
 * useComposerStateSync — cross-device draft sync, the web port of
 * mobile useConversationComposer's composer-state hydration block
 * (fetchComposerStateFromApi / upsertComposerStateOnApi /
 * clearComposerStateOnApi).
 *
 * Live mode only; fixture/offline keeps the localStorage draft path.
 * Semantics, matching mobile:
 *  - Load: the server state wins when the composer is still untouched.
 *    A draftText the server holds lands in the composer + the draft
 *    store; a server state that was explicitly written with an empty
 *    draft (updatedAt set, draftText '') clears the stale local draft.
 *    Text the user already typed while the read was in flight is never
 *    clobbered — that text is the newer intent and will upsert.
 *  - Change: the draft upserts 1.5s after the last keystroke, once the
 *    thread's hydration has resolved (so the restored local draft can't
 *    race ahead of the server's answer), and an echo of the text the
 *    server just handed us is not written back.
 *  - Send: clearComposerState deletes the row (exposed as
 *    clearServerDraft — the composer calls it on submit).
 *  - Unmount: the latest non-empty draft flushes like mobile.
 */

import { useCallback, useEffect, useRef } from 'react';
import { DATA_MODE } from '@/lib/api/client';
import {
  clearComposerState,
  fetchComposerState,
  upsertComposerState,
} from '@/lib/api/services/chat';
import { useChatDrafts } from '../useChatDrafts';

const UPSERT_DEBOUNCE_MS = 1500;

interface UseComposerStateSyncOptions {
  threadId: string | undefined;
  value: string;
  setValue: (value: string) => void;
  grow: () => void;
}

export function useComposerStateSync({
  threadId,
  value,
  setValue,
  grow,
}: UseComposerStateSyncOptions) {
  const live = DATA_MODE === 'live';
  const valueRef = useRef(value);
  valueRef.current = value;
  /** The thread whose server state has resolved (success or failure) —
   *  upserts wait on it so the server's answer can't be stomped by the
   *  restored local draft. */
  const hydratedFor = useRef<string | null>(null);
  /** Text last reconciled with the server — an upsert that would write
   *  back the server's own answer is skipped. */
  const lastSynced = useRef<{ id: string; text: string } | null>(null);

  // Hydrate on thread switch — the draft-store effect already restored
  // the local draft by the time this resolves, so "untouched" means the
  // composer still holds exactly that local draft.
  useEffect(() => {
    if (!live || !threadId) return;
    const id = threadId;
    let cancelled = false;
    fetchComposerState(id)
      .then((state) => {
        if (cancelled) return;
        hydratedFor.current = id;
        const local = useChatDrafts.getState().drafts[id] ?? '';
        const untouched = valueRef.current === local;
        const serverText = state.draftText ?? '';
        if (!untouched) return; // user already typed — local intent wins
        if (serverText) {
          if (serverText !== local) {
            useChatDrafts.getState().setDraft(id, serverText);
            setValue(serverText);
            requestAnimationFrame(grow);
          }
          lastSynced.current = { id, text: serverText };
        } else if (state.updatedAt != null && local) {
          // The row exists and carries no draft — another device cleared
          // it, so the local copy is stale.
          useChatDrafts.getState().setDraft(id, '');
          setValue('');
          lastSynced.current = { id, text: '' };
        }
      })
      .catch(() => {
        // Best-effort hydration — the local draft stays the truth and
        // upserts continue so it still reaches the server.
        if (!cancelled) hydratedFor.current = id;
      });
    return () => {
      cancelled = true;
    };
  }, [live, threadId, setValue, grow]);

  // Debounced upsert — every composer change lands on the server ~1.5s
  // after typing stops. Whitespace-only drafts upsert the empty string;
  // the row only disappears on send (DELETE).
  useEffect(() => {
    if (!live || !threadId) return;
    const id = threadId;
    const t = setTimeout(() => {
      if (hydratedFor.current !== id) return;
      const text = valueRef.current;
      if (
        lastSynced.current?.id === id &&
        lastSynced.current.text === text
      ) {
        return;
      }
      lastSynced.current = { id, text };
      upsertComposerState(id, { draftText: text }).catch(() => undefined);
    }, UPSERT_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [live, threadId, value]);

  // Unmount flush — mirrors mobile: the latest non-empty draft writes
  // without waiting out the debounce.
  useEffect(() => {
    if (!live) return;
    const id = threadId;
    return () => {
      if (id && valueRef.current) {
        upsertComposerState(id, { draftText: valueRef.current }).catch(
          () => undefined,
        );
      }
    };
  }, [live, threadId]);

  /** Send-path clear — the composer calls this after dispatching a send;
   *  the server row goes away and the echo guard resets so the next
   *  draft starts from a clean slate. */
  const clearServerDraft = useCallback(() => {
    if (!live || !threadId) return;
    lastSynced.current = { id: threadId, text: '' };
    clearComposerState(threadId).catch(() => undefined);
  }, [live, threadId]);

  return { clearServerDraft };
}
