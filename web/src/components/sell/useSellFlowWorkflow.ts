'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import type { Listing } from '@/lib/contracts/domain';
import { CURRENT_USER } from '@/lib/data/fixtures';
import { removeSellerDraft, upsertSellerDraft } from '@/lib/data/fixtures-seller';
import { DATA_MODE } from '@/lib/api/client';
import { useTaxonomy } from '@/lib/hooks/sell/useTaxonomy';
import { useHydrated } from '@/lib/store/useStore';
import { useSession } from '@/lib/session/SessionProvider';
import { useSignupWall } from '@/components/auth/SignupWall';
import {
  draftRecordToListing,
  useSellDraftPersistence,
  type PersistedSellDraft,
} from '@/lib/hooks/sell/useSellDraftPersistence';
import { useImportDraftActions } from '@/components/catalogimport/useImportDrafts';
import {
  draftFromListing,
  draftFromOwnSimilarListing,
  draftFromSimilarListing,
  EMPTY_DRAFT,
  type SellDraft,
  type SellErrors,
} from './constants';
import { computeSellSteps } from './SellProgress';
import { isCameraCaptureSupported } from '@/lib/media/cameraSupport';
import { useSellMediaUpload } from '@/lib/hooks/sell/useSellMediaUpload';
import { useListingAutoFill } from '@/lib/hooks/sell/useListingAutoFill';
import { aiFeatureOn, useAIPrefs } from '@/lib/store/aiPrefs';
import { useSellPublish } from '@/lib/hooks/sell/useSellPublish';
import { useSellHydration } from '@/lib/hooks/sell/useSellHydration';
import { useSellEffects } from '@/lib/hooks/sell/useSellEffects';

export function useSellFlowWorkflow() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const editId = searchParams.get('edit');
  const draftParam = searchParams.get('draft');
  const fromId = searchParams.get('from');
  // ?similar=<listingId> — the native "Sell similar" deep link: seeds the
  // composer from a source listing (full prefill when it's the seller's
  // own, taxonomy-only when it's anyone else's — the ?relist= ownership
  // gate applied to seed depth).
  const similarId = searchParams.get('similar');
  const { user, sessionLoading } = useSession();
  const seller = user ?? CURRENT_USER;
  const { requireAuth, wall } = useSignupWall();
  const { taxonomy } = useTaxonomy();
  const { updateDraft: updateImportDraft, removeDraft: removeImportDraft } =
    useImportDraftActions();

  const {
    editing,
    editLoading,
    editNotFound,
    draftListing,
    draftIsServerRow,
    draftLoading,
    draftNotFound,
    ownListings,
    importDrafts,
    fromListing,
    similarListing,
    similarNotFound,
  } = useSellHydration({
    editId,
    draftParam,
    fromId,
    similarId,
    user,
    sessionLoading,
  });

  const [draft, setDraft] = useState<SellDraft>(() =>
    editing ? draftFromListing(editing) : EMPTY_DRAFT,
  );
  const [errors, setErrors] = useState<SellErrors>({});
  const [dirty, setDirty] = useState(false);
  const [draftSourceId, setDraftSourceId] = useState<string | null>(null);
  const [lostPhotos, setLostPhotos] = useState(0);

  const update = useCallback((patch: Partial<SellDraft>) => {
    setDirty(true);
    setDraft((d) => ({ ...d, ...patch }));
  }, []);

  const clearError = useCallback((key: keyof SellErrors) => {
    setErrors((e) => (e[key] ? { ...e, [key]: undefined } : e));
  }, []);

  // Media upload orchestration
  const {
    mediaByUrl,
    mediaRef,
    committedRef,
    mediaOf,
    updateMedia,
    ensureMediaUpload,
    addPhotos,
    removePhoto,
    retryPhotoUpload,
    reorderPhotos,
    applyEditedPhoto,
    editIndex,
    setEditIndex,
    cameraOpen,
    setCameraOpen,
    revokeAllUncommitted,
  } = useSellMediaUpload({
    photos: draft.photos,
    onPhotosChange: (photos) => update({ photos }),
    onClearPhotoError: () => clearError('photos'),
    onResetAutoFill: () => resetAutoFill(),
  });

  // Assisted AI autofill — per-field suggestion review, nothing auto-applies
  const {
    autoFill,
    runAutoFill,
    resetAutoFill,
    acceptSuggestion,
    dismissSuggestion,
    acceptAllSuggestions,
  } = useListingAutoFill({
    draft,
    editing,
    taxonomy,
    mediaRef,
    requireAuth,
    updateDraft: update,
    clearError,
  });

  // Draft shelf persistence
  const syncDraftShelf = useCallback(
    (record: PersistedSellDraft | null, recordDraftId: string | null) => {
      if (!recordDraftId) return;
      if (!user) return;
      if (!record) {
        removeSellerDraft(recordDraftId);
        removeImportDraft(recordDraftId);
        return;
      }
      const listing = draftRecordToListing(record, seller);
      if ((importDrafts.data ?? []).some((d) => d.id === recordDraftId)) {
        const patch: Partial<Listing> = { ...listing };
        if (!record.condition) delete patch.condition;
        updateImportDraft(recordDraftId, patch);
      } else {
        upsertSellerDraft(listing);
      }
    },
    [user, seller, importDrafts.data, updateImportDraft, removeImportDraft],
  );

  // Server-draft recovery linkage — the listings row id the publish
  // pipeline created as status 'draft'. Shared by publish (which writes
  // it) and persistence (which snapshots and restores it), so an
  // interrupted publish resumes against the same row, never a twin.
  const serverListingIdRef = useRef<string | null>(null);

  const {
    pendingDraft,
    draftSavedVisible,
    resumeDraft,
    discardDraft,
    flushDraft,
    clearPersistedDraft,
  } = useSellDraftPersistence({
    draft,
    editId: editing?.id ?? null,
    draftId: draftSourceId,
    dirty,
    onWriteRecord: syncDraftShelf,
    serverListingIdRef,
  });

  // Publish & Preview orchestration
  const {
    previewOpen,
    setPreviewOpen,
    openPreview,
    publishing,
    publishError,
    publishedListing,
    publish,
    resetPublishState,
  } = useSellPublish({
    draft,
    editing,
    user,
    seller,
    requireAuth,
    ensureMediaUpload,
    committedRef,
    clearPersistedDraft,
    // Server-draft linkage — publish writes the row id here and flushes
    // the local record so an interrupted publish stays resumable.
    serverListingIdRef,
    persistDraftNow: flushDraft,
    errors,
    setErrors,
  });

  const { bannerDraft, handleResume } = useSellEffects({
    editing,
    draftListing,
    draftIsServerRow,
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
  });

  // Last persisted-write time — the lib hook owns the write itself and
  // only exposes the saved flash, so the timestamp latches on each flash.
  // Between debounced writes it still reads the true last-saved time.
  const [draftSavedAt, setDraftSavedAt] = useState<Date | null>(null);
  useEffect(() => {
    if (draftSavedVisible) setDraftSavedAt(new Date());
  }, [draftSavedVisible]);

  // ?similar=<id> / ?from=<id> — the sell-similar seeds. A seed lands
  // ONLY while the draft is pristine: a resolved edit (?edit), a draft
  // target (?draft), and anything the seller already typed (dirty) all
  // outrank it — prefill is a starting point, never an overwrite. When
  // both ride the URL ?similar wins; a ?similar that's still resolving
  // holds the ?from seed too so precedence is deterministic rather than
  // first-arrival. setDraft directly so seeding isn't itself "dirty" —
  // and the persistence hook's dirty gate keeps a mere page view from
  // ever writing a shelf draft.
  //
  // Depth is ownership-gated (the ?relist= rule): the seller's OWN
  // listing lends its full field set — title, description, price as a
  // starting hint, taxonomy, tags, sustainability claims, shipping, offer
  // prefs, and media staged for RE-VERIFICATION (no existingRemote mark —
  // the source's attachment rows can't transfer; publish re-fetches each
  // URI through the verified upload pipeline). A foreign listing degrades
  // to the honest ?from seed — taxonomy and shipping only, never someone
  // else's title, price or photos.
  useEffect(() => {
    if (editing || draftParam || dirty) return;
    // A live seed waits for the session so ownership isn't misjudged
    // mid-load — prefill depth depends on who the seller is.
    if (DATA_MODE === 'live' && sessionLoading) return;
    if (similarId) {
      // Resolving in flight — hold until the id settles (found seeds
      // here; not-found falls through to the ?from seed, then the
      // settle effect below strips the dead param).
      if (!similarListing && !similarNotFound) return;
      if (similarListing) {
        const own = similarListing.sellerId === seller.id;
        const seeded = own
          ? draftFromOwnSimilarListing(similarListing)
          : draftFromSimilarListing(similarListing);
        setDraft(seeded);
        if (own) {
          // Stage the source's media as unverified remote seeds — kind
          // and poster carried for tile/preview truth, never
          // existingRemote (that would mark it already-attached to a
          // listing it doesn't belong to and skip the upload pipeline).
          const mediaByUri = new Map(
            (similarListing.media ?? []).map((m) => [m.uri, m]),
          );
          seeded.photos.forEach((uri) => {
            const m = mediaByUri.get(uri);
            updateMedia(uri, {
              kind: m?.kind === 'video' ? 'video' : 'image',
              poster: m?.poster ?? null,
            });
          });
        }
        return;
      }
    }
    if (fromListing) setDraft(draftFromSimilarListing(fromListing));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [similarId, similarListing, similarNotFound, fromListing, editing, draftParam, sessionLoading]);

  // ?similar settle — one-shot, the relist grammar: an id that resolves
  // to nothing strips itself so the URL never advertises a seed that
  // didn't land. A resolved id keeps its param — the seed is idempotent
  // (pristine re-mount re-seeds, a touched one doesn't). Edit/draft
  // routes own the URL while they resolve — never strip their params.
  const similarHandledRef = useRef(false);
  useEffect(() => {
    if (!similarId || editId || draftParam || similarHandledRef.current) return;
    if (similarListing || !similarNotFound) return;
    similarHandledRef.current = true;
    router.replace('/sell');
  }, [similarId, editId, draftParam, similarListing, similarNotFound, router]);

  const saveAndExit = () => {
    flushDraft();
    router.push('/seller-hub/listings');
  };

  const hydrated = useHydrated();
  const cameraSupported = hydrated && isCameraCaptureSupported();
  const listingSuggestionsOn = useAIPrefs((s) =>
    aiFeatureOn(s, 'listingSuggestions'),
  );

  const handleListAnother = () => {
    revokeAllUncommitted();
    setDraft(EMPTY_DRAFT);
    setErrors({});
    setDirty(false);
    setDraftSourceId(null);
    resetAutoFill();
    resetPublishState();
    window.scrollTo({ top: 0 });
    // Any route param that seeded this compose goes too — a kept
    // ?similar/?from would re-seed the fresh draft on the next identity
    // change of the resolved listing.
    if (editing || draftParam || fromId || similarId) router.push('/sell');
  };

  const steps = computeSellSteps(draft);

  const autoFillProp =
    DATA_MODE === 'live' && hydrated && listingSuggestionsOn
      ? {
          ...autoFill,
          onRun: () => void runAutoFill(),
          onDismiss: () => resetAutoFill(),
          onAccept: acceptSuggestion,
          onDismissField: dismissSuggestion,
          onAcceptAll: acceptAllSuggestions,
        }
      : undefined;

  return {
    router,
    user,
    seller,
    wall,
    editing,
    editLoading,
    editNotFound,
    draftLoading,
    draftNotFound,
    publishedListing,
    handleListAnother,
    previewOpen,
    setPreviewOpen,
    openPreview,
    publishing,
    publishError,
    publish,
    ownListings,
    draft,
    update,
    errors,
    clearError,
    draftSavedVisible,
    draftSavedAt,
    saveAndExit,
    bannerDraft,
    handleResume,
    discardDraft,
    lostPhotos,
    setLostPhotos,
    steps,
    cameraSupported,
    cameraOpen,
    setCameraOpen,
    mediaByUrl,
    mediaOf,
    addPhotos,
    removePhoto,
    reorderPhotos,
    retryPhotoUpload,
    applyEditedPhoto,
    editIndex,
    setEditIndex,
    autoFillProp,
  };
}
