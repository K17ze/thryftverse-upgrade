'use client';

/**
 * useSellEffects — handles re-hydration side-effects when edit or draft route targets
 * change, and handles restoring pending drafts via the resume banner.
 */

import { useEffect, useRef } from 'react';
import type { AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import type { Listing, ListingMediaRecord } from '@/lib/contracts/domain';
import {
  draftFromListing,
  EMPTY_DRAFT,
  type SellDraft,
  type SellErrors,
} from '@/components/sell/constants';
import {
  livePhotosOnly,
  type PersistedSellDraft,
} from '@/lib/hooks/sell/useSellDraftPersistence';
import type { PhotoMediaEntry } from './useSellMediaUpload';

interface UseSellEffectsOptions {
  editing: Listing | null;
  draftListing: Listing | null;
  /** True when draftListing resolved to a real server listings row (live
   *  mode) — its id is the publish-over target, relinked below. */
  draftIsServerRow?: boolean;
  pendingDraft: PersistedSellDraft | null;
  editId: string | null;
  draftParam: string | null;
  router: AppRouterInstance;
  /** Shared server-draft linkage (publish + persistence) — hydration
   *  writes the resolved server row id so resume PATCHes it. */
  serverListingIdRef?: React.MutableRefObject<string | null>;
  revokeAllUncommitted: () => void;
  updateMedia: (url: string, patch: Partial<PhotoMediaEntry> | null) => void;
  resetAutoFill: () => void;
  resetPublishState: () => void;
  resumeDraft: () => SellDraft | null;
  setDraft: React.Dispatch<React.SetStateAction<SellDraft>>;
  setErrors: React.Dispatch<React.SetStateAction<SellErrors>>;
  setDirty: React.Dispatch<React.SetStateAction<boolean>>;
  setDraftSourceId: React.Dispatch<React.SetStateAction<string | null>>;
  setLostPhotos: React.Dispatch<React.SetStateAction<number>>;
}

export function useSellEffects({
  editing,
  draftListing,
  draftIsServerRow = false,
  pendingDraft,
  editId,
  draftParam,
  router,
  serverListingIdRef,
  revokeAllUncommitted,
  updateMedia,
  resetAutoFill,
  resetPublishState,
  resumeDraft,
  setDraft,
  setErrors,
  setDirty,
  setDraftSourceId,
  setLostPhotos,
}: UseSellEffectsOptions) {
  // Re-hydrate on edit target change
  const hydratedEditIdRef = useRef<string | null>(editing?.id ?? null);
  useEffect(() => {
    const current = editing?.id ?? null;
    if (hydratedEditIdRef.current === current) return;
    hydratedEditIdRef.current = current;
    revokeAllUncommitted();
    setDraft(editing ? draftFromListing(editing) : EMPTY_DRAFT);
    // Edit mode publishes over editing.id — the create-path server-draft
    // linkage doesn't apply.
    if (serverListingIdRef) serverListingIdRef.current = null;
    editing?.media?.forEach((m: ListingMediaRecord) => {
      if (m.uri) {
        updateMedia(m.uri, {
          kind: m.kind === 'video' ? 'video' : 'image',
          poster: m.poster ?? null,
          existingRemote: true,
        });
      }
    });
    setErrors({});
    setDirty(false);
    resetAutoFill();
    resetPublishState();
    window.scrollTo({ top: 0 });
  }, [editing, updateMedia, revokeAllUncommitted, resetAutoFill, resetPublishState, serverListingIdRef, setDraft, setErrors, setDirty]);

  // Hydrate on draft param change
  const hydratedDraftIdRef = useRef<string | null>(null);
  useEffect(() => {
    const current = draftListing?.id ?? null;
    if (hydratedDraftIdRef.current === current) return;
    hydratedDraftIdRef.current = current;
    if (!current || !draftListing) return;
    revokeAllUncommitted();
    setDraft(draftFromListing(draftListing));
    // Server-draft media is already attached — mark it existing-remote so
    // publish reuses the rows instead of re-running the upload pipeline.
    draftListing.media?.forEach((m: ListingMediaRecord) => {
      if (m.uri) {
        updateMedia(m.uri, {
          kind: m.kind === 'video' ? 'video' : 'image',
          poster: m.poster ?? null,
          existingRemote: true,
        });
      }
    });
    setDraftSourceId(current);
    // A server draft row hydrates with its own id as the publish-over
    // target; a local shelf/import draft carries no server row yet.
    if (serverListingIdRef) {
      serverListingIdRef.current = draftIsServerRow ? draftListing.id : null;
    }
    setErrors({});
    setDirty(false);
    resetAutoFill();
    resetPublishState();
    window.scrollTo({ top: 0 });
  }, [draftListing, draftIsServerRow, serverListingIdRef, revokeAllUncommitted, updateMedia, resetAutoFill, resetPublishState, setDraft, setDraftSourceId, setErrors, setDirty]);

  const bannerDraft =
    pendingDraft &&
    (editId
      ? pendingDraft.editId === editId
      : draftParam
        ? pendingDraft.draftId === draftParam
        : !pendingDraft.editId)
      ? pendingDraft
      : null;

  const handleResume = () => {
    const record = pendingDraft;
    const restored = resumeDraft();
    if (!restored) return;
    const targetEditId = record?.editId ?? null;
    const targetDraftId = record?.draftId ?? null;
    if (targetEditId && targetEditId !== editId) {
      hydratedEditIdRef.current = targetEditId;
      router.replace(`/sell?edit=${targetEditId}`);
    } else if (targetDraftId) {
      setDraftSourceId(targetDraftId);
      hydratedDraftIdRef.current = targetDraftId;
      if (draftParam !== targetDraftId) router.replace(`/sell?draft=${targetDraftId}`);
    }
    revokeAllUncommitted();
    setErrors({});
    setDirty(true);
    resetAutoFill();
    void (async () => {
      const { kept, dropped } = await livePhotosOnly(restored.photos);
      setDraft({ ...restored, photos: kept });
      if (dropped > 0) setLostPhotos(dropped);
    })();
  };

  return {
    bannerDraft,
    handleResume,
  };
}
