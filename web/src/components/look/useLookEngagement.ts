'use client';

import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { DATA_MODE } from '@/lib/api/client';
import * as socialService from '@/lib/api/services/social';
import type { LookWithCounts } from '@/lib/api/services/social';
import { useStore, useHydrated } from '@/lib/store/useStore';
import { sessionEpoch, sessionIdentityIsCurrent } from '@/lib/session/identityEpoch';
import { useToast } from '@/components/ui/Toast';
import type { SignupAction } from '@/components/auth/SignupWall';

export const lookQueryKey = (id: string, viewerId: string | null) =>
  ['look', id, DATA_MODE, viewerId] as const;

interface UnconfirmedEngagement {
  id: string;
  viewerId: string;
  epoch: number;
  kind: 'like' | 'save';
  target: boolean;
}

/** Live intent comes from the current viewer's row; fixtures persist locally.
 *  Acknowledged viewer edges may update the account-scoped cache, while the
 *  aggregate count always comes from the next server read. */
export function useLookEngagement(
  id: string,
  look: LookWithCounts | null | undefined,
  viewerId: string | null,
  requireAuth: (action: SignupAction) => boolean,
) {
  const queryClient = useQueryClient();
  const { show } = useToast();
  const hydrated = useHydrated();
  const likedLook = useStore((s) => s.likedLooks.includes(id));
  const savedLook = useStore((s) => s.savedLooks.includes(id));
  const toggleLikedLook = useStore((s) => s.toggleLikedLook);
  const toggleSavedLook = useStore((s) => s.toggleSavedLook);
  const liked = DATA_MODE === 'live' ? look?.likedByViewer ?? null : hydrated && likedLook;
  const saved = DATA_MODE === 'live' ? look?.savedByViewer ?? null : hydrated && savedLook;
  const [liking, setLiking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState<UnconfirmedEngagement | null>(null);
  const unconfirmedRequest = useRef<UnconfirmedEngagement | null>(null);
  const pending = useRef({ like: false, save: false, check: false });
  const outcome = unconfirmed?.id === id && unconfirmed.viewerId === viewerId &&
    sessionIdentityIsCurrent(unconfirmed.viewerId, unconfirmed.epoch) ? unconfirmed : null;
  const requestUnconfirmed = () => {
    const change = unconfirmedRequest.current;
    return change?.id === id && change.viewerId === viewerId && sessionIdentityIsCurrent(change.viewerId, change.epoch);
  };

  const invalidateSurfaces = () => {
    for (const queryKey of [lookQueryKey(id, viewerId), ['home', 'looks-rail'], ['related-looks'], ['saved-looks'], ['home-feed'], ['explore-feed'], ['feed']]) {
      void queryClient.invalidateQueries({ queryKey });
    }
  };

  const checkOutcome = async (change: UnconfirmedEngagement) => {
    if (pending.current.check || !sessionIdentityIsCurrent(change.viewerId, change.epoch)) return;
    pending.current.check = true;
    setChecking(true);
    try {
      const row = await queryClient.fetchQuery({
        queryKey: lookQueryKey(change.id, change.viewerId),
        staleTime: 0,
        queryFn: async ({ signal }) => {
          const result = await socialService.fetchLook(change.id, signal);
          if (!sessionIdentityIsCurrent(change.viewerId, change.epoch)) throw new Error('Session changed');
          return result;
        },
      });
      if (!sessionIdentityIsCurrent(change.viewerId, change.epoch)) return;
      const value = change.kind === 'like' ? row?.likedByViewer : row?.savedByViewer;
      if (row?.id !== change.id || typeof value !== 'boolean') return;
      unconfirmedRequest.current = null;
      setUnconfirmed(null);
      invalidateSurfaces();
      if (value === change.target) {
        show(change.kind === 'save' ? (value ? 'Look saved' : 'Removed from saved') : (value ? 'Like confirmed' : 'Like removed'), 'info');
      } else {
        show(`${change.kind === 'save' ? 'Save' : 'Like'} is unchanged. You can try again.`, 'info');
      }
    } catch {
      // Keep the outcome unconfirmed until an authenticated read succeeds.
    } finally {
      pending.current.check = false;
      setChecking(false);
    }
  };

  const handleLike = async () => {
    if (pending.current.like || pending.current.save || pending.current.check || requestUnconfirmed() || (DATA_MODE === 'live' && liked == null)) return;
    if (!requireAuth('save_item')) return;
    pending.current.like = true;
    setLiking(true);
    const epoch = sessionEpoch();
    const nextLiked = !liked;
    try {
      const ok = DATA_MODE === 'live'
        ? await socialService.setLookLiked(id, nextLiked).then(() => true)
        : await toggleLikedLook(id);
      if (DATA_MODE === 'live' && (!viewerId || !sessionIdentityIsCurrent(viewerId, epoch))) return;
      if (!ok) {
        show("Couldn't update the like — try again", 'error');
      } else if (DATA_MODE === 'live') {
        queryClient.setQueryData<LookWithCounts | null>(lookQueryKey(id, viewerId), current =>
          current ? { ...current, likedByViewer: nextLiked } : current);
        invalidateSurfaces();
      }
    } catch {
      if (DATA_MODE === 'live' && viewerId && sessionIdentityIsCurrent(viewerId, epoch)) {
        const change: UnconfirmedEngagement = { id, viewerId, epoch, kind: 'like', target: nextLiked };
        unconfirmedRequest.current = change;
        setUnconfirmed(change);
        await checkOutcome(change);
      } else if (DATA_MODE !== 'live') {
        show("Couldn't update the like — try again", 'error');
      }
    } finally {
      pending.current.like = false;
      setLiking(false);
    }
  };

  const handleSave = async () => {
    if (pending.current.like || pending.current.save || pending.current.check || requestUnconfirmed() || (DATA_MODE === 'live' && saved == null)) return;
    if (!requireAuth('save_item')) return;
    const removing = saved;
    pending.current.save = true;
    setSaving(true);
    const epoch = sessionEpoch();
    try {
      const ok = DATA_MODE === 'live'
        ? await socialService.setLookSaved(id, !removing).then(() => true)
        : await toggleSavedLook(id);
      if (DATA_MODE === 'live' && (!viewerId || !sessionIdentityIsCurrent(viewerId, epoch))) return;
      if (ok && DATA_MODE === 'live') {
        queryClient.setQueryData<LookWithCounts | null>(lookQueryKey(id, viewerId), current =>
          current ? { ...current, savedByViewer: !removing } : current);
        invalidateSurfaces();
      }
      show(
        ok ? (removing ? 'Removed from saved' : 'Look saved') : "Couldn't update the save — try again",
        ok ? 'info' : 'error',
      );
    } catch {
      if (DATA_MODE === 'live' && viewerId && sessionIdentityIsCurrent(viewerId, epoch)) {
        const change: UnconfirmedEngagement = { id, viewerId, epoch, kind: 'save', target: !removing };
        unconfirmedRequest.current = change;
        setUnconfirmed(change);
        await checkOutcome(change);
      } else if (DATA_MODE !== 'live') {
        show("Couldn't update the save — try again", 'error');
      }
    } finally {
      pending.current.save = false;
      setSaving(false);
    }
  };

  return {
    liked, saved, liking, saving, handleLike, handleSave,
    engagementBlocked: liking || saving || checking || Boolean(outcome),
    unconfirmedKind: outcome?.kind,
    checking,
    checkResult: () => { if (outcome) void checkOutcome(outcome); },
  };
}
