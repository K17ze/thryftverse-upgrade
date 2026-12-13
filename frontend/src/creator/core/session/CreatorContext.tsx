/**
 * CreatorContext — the editing session. The document handle every creator surface works against,
 * plus selection, the undo/redo stack, autosave, draft loading and the layer / page / clipboard /
 * multi-select operations that mutate the document through history.
 *
 * This module was `creator/studio/CreatorContext.tsx`, inside the studio feature, while the surfaces
 * that consume it — look, poster, publish, surfaces, tools, camera, the draft list and the
 * department barrel — were elsewhere. A session that every one of those imports is not part of any
 * one of them: it is the capability they compose. It lives in the editor capability layer now so
 * the dependency runs one way — surfaces depend on the session, the session depends on the record,
 * playback and analytics layers beneath it — and this file imports nothing upward. The hook family
 * it composes (`useSelection`, `useAutosave`, `useDocumentOps`, `useLayerOps`, `usePageOps`, …) moved
 * beside it, and so did its render-fan-out test.
 */

import React, { createContext, useContext, useState, useCallback, useEffect, useRef, useMemo, useSyncExternalStore } from 'react';
import type { CreatorDocument, CreatorLayer, CreatorPage } from '../projectStore/composition';
import { buildClipComposition, createEmptyDocument } from '../projectStore/composition';
import { useHistoryStack } from '../projectStore/useHistoryStack';
import type { HistoryContext, HistoryCoalescing, HistoryRestore } from '../projectStore/history';
import { CreatorAnalytics } from '../../shared/creatorAnalytics';
import { haptics } from '../../../utils/haptics';
import type { CreatorInitialMedia } from '../../../navigation/types';
import type { ProjectStore, AssetRegistry } from '../projectStore';
import { useSelection } from './useSelection';
import { useEntryMediaSeeding } from './useEntryMediaSeeding';
import { useProjectStore } from './useProjectStore';
import { useUploadReconcile } from './useUploadReconcile';
import { useDocumentBootstrap } from './useDocumentBootstrap';
import { useAutosave } from './useAutosave';
import { DrawingEditSession, type DrawingLayer } from '../projectStore/DrawingEditSession';
import { useDocumentOps } from './useDocumentOps';
import { useLayerOps, type UseLayerOps } from './useLayerOps';
import { usePageOps } from './usePageOps';
import { useClipboard } from './useClipboard';
import { useMultiSelectOps } from './useMultiSelectOps';
import { usePosterFrames } from './usePosterFrames';
import { useLookIntents } from './useLookIntents';
import { getAccountScope, subscribeAccountScope } from '../../../lib/accountScope';
import { advanceCreatorAccountBinding, canPublishForCreatorBinding, type CreatorAccountBinding } from './creatorAccountBinding';
import { createCreatorDraftStorage, type CreatorDraftStorageOrigin } from '../projectStore/draftStorage';

export interface CreatorContextValue {
  /** Owner captured by this editor document; invalidated after an account switch. */
  accountBinding: CreatorAccountBinding;
  /** The editor cannot write to its original local draft scope. */
  draftSessionUnavailable: boolean;
  /** Synchronous fail-closed check used at publish boundaries. */
  isPublishingAccountCurrent: () => boolean;
  document: CreatorDocument;
  activePageIndex: number;
  selectedLayerId: string | null;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  isDirty: boolean;
  autosaveStatus: 'idle' | 'saving' | 'saved' | 'failed';
  isLoadingDraft: boolean;
  /** True while a route-param media seed is still localizing + landing —
   *  entry overlays must treat the doc as having content during the hop. */
  entryMediaSeeding: boolean;
  /** Number of imported assets still using a temporary picker URI. */
  entryMediaLocalizationFailedCount: number;
  entryMediaLocalizationRetrying: boolean;
  /** Retries copying failed imports and patches successful copies into history. */
  retryEntryMediaLocalization: () => Promise<void>;
  /** Set when a draft load failed on mount (corrupt/missing). null otherwise. */
  draftError: string | null;
  /** Clear the draft error and retry loading the given draft id. */
  retryDraftLoad: (id: string) => void;

  setDocument: (doc: CreatorDocument) => void;
  /** Commit a document update through the history stack (undo/redo).
   *  `coalesce` scopes a continuous adjustment (slider drag) into one undo
   *  step; omitted means a discrete action. */
  commitDocument: (doc: CreatorDocument, label: string, coalesce?: HistoryCoalescing) => void;
  /** Replace the whole document with a freshly-built one (a template) as an
   *  UNDOABLE edit. Unlike `setDocument` — a draft load that resets history and
   *  marks the doc clean — this pushes a history entry, keeps the change dirty so
   *  autosave persists it, and clears the selection/page that pointed into the
   *  replaced document. Undo restores the prior composition. */
  applyTemplateDocument: (doc: CreatorDocument, label: string) => void;
  setActivePageIndex: (index: number) => void;
  selectLayer: (id: string | null) => void;

  /** Adds a layer. Returns false when the add was rejected (e.g. a second
   *  media layer on a poster page) so callers can offer a fallback. */
  addLayer: (layer: CreatorLayer) => boolean;
  updateLayer: UseLayerOps['updateLayer'];
  /** Live (no-history) layer update — mutates document state without pushing
   *  to the undo/redo stack. Used for transient previews (e.g. live filter
   *  preview while scrolling the effect rail) that must not create history
   *  entries. Callers are responsible for committing via updateLayer or
   *  reverting when the preview ends. */
  updateLayerLive: (id: string, updates: Partial<CreatorLayer>) => void;
  commitLayerTransform: UseLayerOps['commitLayerTransform'];
  applyLayerLayout: UseLayerOps['applyLayerLayout'];
  removeLayer: UseLayerOps['removeLayer'];
  duplicateLayer: (id: string) => void;
  reorderLayer: (id: string, direction: 'front' | 'forward' | 'backward' | 'back') => void;
  moveLayerInStack: UseLayerOps['moveLayerInStack'];
  toggleLayerLock: (id: string) => void;
  toggleLayerVisibility: (id: string) => void;

  updateMetadata: (updates: Partial<CreatorDocument['metadata']>) => void;
  /** No-history metadata write for session state that should persist into
      drafts but must not pollute undo (e.g. playheadMs). */
  updateMetadataLive: (updates: Partial<CreatorDocument['metadata']> | ((current: CreatorDocument['metadata']) => Partial<CreatorDocument['metadata']> | null)) => void;
  updateCanvas: (updates: Partial<CreatorDocument['canvas']>) => void;
  /** Change the canvas format. Re-fits every layer on every page to the new frame — a format
      change is a composition operation, not a canvas field write. */
  resizeCanvasAspect: (aspectRatio: number) => void;
  addPage: () => void;
  duplicatePage: (index: number) => void;
  removePage: (index: number) => void;
  reorderPages: (fromIndex: number, toIndex: number) => void;
  updatePageDuration: (index: number, durationMs: number) => void;
  /** Insert a pre-built page at a specific index. Used by split to create
      a new page for the second half of a split clip. */
  insertPage: (page: CreatorPage, index: number) => void;
  /** Update a layer on a specific page, bypassing activePageIndex. Used by
      timeline operations that target clips on non-active pages. */
  updateLayerOnPage: (pageIndex: number, layerId: string, updates: Partial<CreatorLayer>, label?: string) => void;

  undo: () => void;
  redo: () => void;
  retryAutosave: () => Promise<void>;
  /** Preserve a snapshot in the unassigned device-local draft library. */
  saveDeviceRecoveryCopy: () => Promise<void>;

  saveDraft: () => Promise<void>;
  saveDraftSnapshot: (reviewedDocument?: CreatorDocument) => Promise<CreatorDocument>;
  beginDrawingEdit: (pageId: string, layer: DrawingLayer, editingExisting: boolean) => DrawingEditSession;
  loadDraft: (id: string) => Promise<boolean>;

  clipboard: CreatorLayer | null;
  copyLayer: (layerId: string) => void;
  pasteLayer: () => void;

  selectedLayerIds: string[];
  toggleMultiSelect: (layerId: string) => void;
  clearMultiSelect: () => void;
  deleteMultiSelected: () => void;
  /** Replace the entire multi-select set. null/empty clears selection. */
  selectLayers: (ids: string[] | null) => void;
  /** Add/remove a single layer from the multi-select set. */
  toggleLayerInSelection: (id: string) => void;
  /** Commit transforms to multiple layers in a single history entry. */
  commitMultiLayerTransform: (updates: Array<{ id: string; updates: Partial<CreatorLayer> }>, label: string) => void;
  /** Live (no-history) position update for multiple layers — used during drag. */
  updateLayersLive: (updates: Array<{ id: string; x?: number; y?: number }>) => void;
  /** Reorder all selected layers to the front (top of z-stack) in one entry. */
  bringSelectedToFront: () => void;
  /** Reorder all selected layers to the back (bottom of z-stack) in one entry. */
  sendSelectedToBack: () => void;

  alignLayerToCenter: (layerId: string) => void;
  alignLayerToHorizontalCenter: (layerId: string) => void;
  alignLayerToVerticalCenter: (layerId: string) => void;

  // ── Poster-specific frame methods ──────────────────────────────────
  // Poster is a sequence of frames (pages). Each frame normally has one
  // primary media layer. These methods encode the Story mental model
  // (add frames, replace frame media, reorder frames) without leaking
  // the generic layer/page abstraction to callers. They are no-ops for
  // Look documents (Look is a single-page collage).
  addPosterFrame: (media?: CreatorInitialMedia) => void;
  addPosterFrames: (media: CreatorInitialMedia[]) => void;
  replacePosterFrameMedia: (pageId: string, media: CreatorInitialMedia) => void;
  reorderPosterFrames: (from: number, to: number) => void;

  // ── Look-specific intent methods ──────────────────────────────────
  // Look is a collage on a single 4:5 canvas. These methods encode the
  // collage mental model (cutouts, product tags, asset swap, auto
  // arrangement) without leaking the generic layer/page abstraction to
  // callers. They are no-ops for Poster documents.
  addLookCutout: (params: {
    mediaUri: string;
    sourceLayerId?: string;
    contentFit?: 'cover' | 'contain' | 'fill';
  }) => void;
  /** Adds a media layer after localizing its picker URI — the add path
   *  for transient-grant URIs (content://, ph://). */
  addLookMedia: (layer: CreatorLayer) => void;
  addLookProduct: (params: {
    listingId: string;
    snapshotTitle: string;
    snapshotImageUrl?: string;
    snapshotPriceGbp?: number;
    x?: number;
    y?: number;
  }) => void;
  swapLookAsset: (layerId: string, replacement: {
    mediaUri: string;
    mediaType?: 'image' | 'video';
    contentFit?: 'cover' | 'contain' | 'fill';
    videoDurationMs?: number | null;
  }) => void;

  // ── Multi-clip capture → poster composition ────────────────────────
  // Creates a new poster composition from a set of captured clips. Each
  // clip becomes a sequential timeline media layer on a single page,
  // with the page duration set to the sum of all clip durations. The
  // returned document can be used to navigate to the poster composer.
  createCompositionFromClips: (clips: CreatorInitialMedia[]) => CreatorDocument;

  // ── Durable project store integration ──────────────────────────────
  // The ProjectStore persists project packages (document + copied media)
  // to the file system so drafts survive gallery media deletion.
  // These are ADDITIVE to the existing AsyncStorage draft system.
  projectStore: ProjectStore | null;
  assetRegistry: AssetRegistry | null;
  hasPendingRecovery: boolean;
  /** Recover the crashed project by loading the last journal checkpoint. */
  recoverCrashedProject: () => Promise<void>;
  /** Dismiss the recovery prompt without recovering. */
  dismissRecovery: () => void;
  importAsset: (sourceUri: string, mediaType: 'image' | 'video') => Promise<string | null>;
}

const CreatorContext = createContext<CreatorContextValue | null>(null);

// ── Selector subscription channel ────────────────────────────────────
// `useCreator()` re-renders a consumer whenever ANY field of the single
// context value changes — a text edit re-renders publish chrome, a
// selection tap re-renders document-only readers. `useCreatorSelector`
// subscribes to the same committed value through an external store and
// re-renders only when the selected slice changes identity (per `isEqual`).
// The store is notified from an effect after each committed value, so
// selector readers observe exactly the same revisions context readers do.
interface CreatorStore {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => CreatorContextValue;
}

const CreatorStoreContext = createContext<CreatorStore | null>(null);

export interface CreatorProviderProps {
  children: React.ReactNode;
  initialType: 'look' | 'poster';
  draftId?: string;
  draftOrigin?: CreatorDraftStorageOrigin;
  templateId?: string;
  sourceDocumentId?: string;
  /**
   * Backward-compatible single-asset entry point. The asset is seeded as a
   * single image media layer. Prefer `initialMedia` for multi-asset or
   * video-aware acquisition.
   */
  initialMediaUri?: string;
  /**
   * Typed multi-asset acquisition payload. Every asset is seeded as a media
   * layer in deterministic order, preserving kind, dimensions and video
   * duration (in ms). When both `initialMedia` and `initialMediaUri` are
   * provided, `initialMedia` takes precedence.
   */
  initialMedia?: CreatorInitialMedia[];
}

export function CreatorProvider({ children, initialType, draftId, draftOrigin, templateId, sourceDocumentId, initialMediaUri, initialMedia }: CreatorProviderProps) {
  const [storageScope, setStorageScope] = useState(() => getAccountScope());
  // Older routes without an origin always refer to the original device store.
  const storageOriginRef = useRef<CreatorDraftStorageOrigin | undefined>(
    draftOrigin ?? (draftId ? { kind: 'legacy-device' } : undefined),
  );
  const [accountBinding, setAccountBinding] = useState<CreatorAccountBinding>(() => ({
    ownerId: getAccountScope().ownerId,
    invalidated: false,
  }));
  const accountBindingRef = useRef(accountBinding);
  accountBindingRef.current = accountBinding;
  useEffect(() => {
    const reconcile = (scope: ReturnType<typeof getAccountScope>) => {
      setStorageScope(scope);
      const previous = accountBindingRef.current;
      const next = advanceCreatorAccountBinding(previous, scope);
      if (next !== previous) {
        accountBindingRef.current = next;
        setAccountBinding(next);
      }
    };
    const unsubscribe = subscribeAccountScope(reconcile);
    // Close the render→effect subscription gap. The identity may have
    // changed after this provider's initializer captured its owner.
    reconcile(getAccountScope());
    return unsubscribe;
  }, []);
  const draftStorage = useMemo(() => {
    if (accountBinding.invalidated) return null;
    try {
      return createCreatorDraftStorage(storageScope, storageOriginRef.current);
    } catch {
      return null;
    }
  }, [accountBinding.invalidated, storageScope]);
  const draftStorageRef = useRef(draftStorage);
  draftStorageRef.current = draftStorage;
  const isDraftSessionCurrent = useCallback(() => {
    const binding = accountBindingRef.current;
    if (binding.invalidated || binding.ownerId !== getAccountScope().ownerId || !draftStorageRef.current) return false;
    try { draftStorageRef.current.assertCurrent(); return true; } catch { return false; }
  }, []);
  const isPublishingAccountCurrent = useCallback(() =>
    canPublishForCreatorBinding(accountBindingRef.current, getAccountScope()) && isDraftSessionCurrent(), [isDraftSessionCurrent]);

  const initialDoc = useMemo(() => createEmptyDocument(initialType), [initialType]);
  const [document, setDocumentState] = useState<CreatorDocument>(initialDoc);
  // Live document mirror for save paths. No-history writes (updateMetadataLive,
  // updateLayerLive) advance `document` without touching the history stack, so
  // the history top is stale for save purposes — always persist the live doc.
  const documentRef = useRef(document);
  documentRef.current = document;

  const [activePageIndex, setActivePageIndex] = useState(0);
  const {
    selectedLayerId,
    selectedLayerIds,
    setSelectedLayerId,
    setSelectedLayerIds,
    selectLayer,
    selectLayers,
    toggleLayerInSelection,
    toggleMultiSelect,
    clearMultiSelect,
  } = useSelection();

  // Mirrors read at history-push time so each entry records where the edit
  // happened without re-creating callbacks on every selection change.
  const activePageIndexRef = useRef(activePageIndex);
  activePageIndexRef.current = activePageIndex;
  const selectedLayerIdRef = useRef(selectedLayerId);
  selectedLayerIdRef.current = selectedLayerId;
  const selectedLayerIdsRef = useRef(selectedLayerIds);
  selectedLayerIdsRef.current = selectedLayerIds;

  const getHistoryContext = useCallback((): HistoryContext => ({
    pageId: documentRef.current.pages[activePageIndexRef.current]?.id ?? null,
    selectedLayerIds: selectedLayerIdsRef.current.length
      ? [...selectedLayerIdsRef.current]
      : (selectedLayerIdRef.current ? [selectedLayerIdRef.current] : []),
  }), []);

  const {
    canUndo,
    canRedo,
    undoLabel,
    redoLabel,
    undo: undoHistory,
    redo: redoHistory,
    push: pushHistory,
    notePreview,
    reset: resetHistory,
  } = useHistoryStack(initialDoc, getHistoryContext);
  const [isDirty, setIsDirty] = useState(false);
  const lastSavedDocRef = useRef(JSON.stringify(initialDoc));

  const commit = useCallback((doc: CreatorDocument, label: string, coalesce?: HistoryCoalescing) => {
    // `coalesce` scopes continuous adjustments (a slider drag) into ONE undo
    // step — the same grammar canvas gestures already use. Omitted = false =
    // a discrete action.
    pushHistory(doc, label, coalesce ?? false);
    setDocumentState(doc);
    setIsDirty(true);
  }, [pushHistory]);

  const documentReplacementRevisionRef = useRef(0);
  const getDocumentRevision = useCallback(() => documentReplacementRevisionRef.current, []);
  const setDocument = useCallback((doc: CreatorDocument) => {
    documentReplacementRevisionRef.current++;
    resetHistory(doc);
    setDocumentState(doc);
    setSelectedLayerId(null);
    setSelectedLayerIds([]);
    // A draft resumes on the page it saved; anything else opens at page 1.
    const savedPage = doc.metadata?.activePageIndex ?? 0;
    setActivePageIndex(Math.min(Math.max(savedPage, 0), Math.max(doc.pages.length - 1, 0)));
    setIsDirty(false);
    lastSavedDocRef.current = JSON.stringify(doc);
  }, [resetHistory, setSelectedLayerId, setSelectedLayerIds]);

  // A template is a user edit, not a draft load: it must be undoable and must
  // reach the server. `setDocument` would reset the undo stack and mark the doc
  // clean (autosave is gated on isDirty, so the template would never persist),
  // so this commits through history, keeps the change dirty, and clears the
  // transient selection/page that pointed into the document being replaced.
  const applyTemplateDocument = useCallback((doc: CreatorDocument, label: string) => {
    pushHistory(doc, label, false);
    setDocumentState(doc);
    setSelectedLayerId(null);
    setSelectedLayerIds([]);
    const savedPage = doc.metadata?.activePageIndex ?? 0;
    setActivePageIndex(Math.min(Math.max(savedPage, 0), Math.max(doc.pages.length - 1, 0)));
    setIsDirty(true);
  }, [pushHistory, setSelectedLayerId, setSelectedLayerIds]);

  // Restores the page and selection captured when the undone/redone action
  // happened. A null context means an uncommitted preview was discarded —
  // the current page and selection are kept.
  const applyHistoryContext = useCallback((restore: HistoryRestore) => {
    const context = restore.context;
    if (!context) return;
    const pageIndex = context.pageId != null
      ? restore.document.pages.findIndex((page) => page.id === context.pageId)
      : -1;
    if (pageIndex >= 0) setActivePageIndex(pageIndex);
    const page = pageIndex >= 0
      ? restore.document.pages[pageIndex]
      : restore.document.pages[activePageIndexRef.current];
    const surviving = context.selectedLayerIds.filter((id) =>
      page?.layers.some((layer) => layer.id === id));
    if (surviving.length > 1) {
      setSelectedLayerIds(surviving);
      setSelectedLayerId(surviving[0]);
    } else {
      setSelectedLayerId(surviving[0] ?? null);
      setSelectedLayerIds([]);
    }
  }, [setSelectedLayerId, setSelectedLayerIds]);

  const undo = useCallback(() => {
    const restore = undoHistory();
    if (restore) {
      setDocumentState(restore.document);
      setIsDirty(JSON.stringify(restore.document) !== lastSavedDocRef.current);
      applyHistoryContext(restore);
      CreatorAnalytics.undo(document.type);
    }
  }, [undoHistory, applyHistoryContext, document.type]);

  const redo = useCallback(() => {
    const restore = redoHistory();
    if (restore) {
      setDocumentState(restore.document);
      setIsDirty(JSON.stringify(restore.document) !== lastSavedDocRef.current);
      applyHistoryContext(restore);
      CreatorAnalytics.redo(document.type);
    }
  }, [redoHistory, applyHistoryContext, document.type]);

  const entryMediaSeedState = useEntryMediaSeeding({
    initialType,
    initialMediaUri,
    initialMedia,
    entryDocument: initialDoc,
    currentDocument: document,
    setDocumentState,
    resetHistory,
    setIsDirty,
    commitDocument: commit,
    getDocumentRevision,
  });
  const entryMediaSeeding = entryMediaSeedState.pending;

  const {
    projectStoreRef,
    assetRegistryRef,
    hasPendingRecovery,
    recoverCrashedProject,
    dismissRecovery,
    importAsset,
  } = useProjectStore({ initialType, setDocument, setIsDirty, draftId, initialMedia, initialMediaUri, draftStorage });

  useUploadReconcile();

  const {
    isLoadingDraft,
    draftError,
    retryDraftLoad,
    loadDraft,
  } = useDocumentBootstrap({
    initialType,
    draftId,
    draftOrigin,
    templateId,
    sourceDocumentId,
    setDocument,
  });

  const { autosaveStatus, saveDraft, saveDraftSnapshot, retryAutosave, saveDeviceRecoveryCopy } = useAutosave({
    document,
    documentRef,
    isDirty,
    setIsDirty,
    lastSavedDocRef,
    isDraftSessionCurrent,
    getDocumentRevision,
    draftStorage,
  });

  const beginDrawingEdit = useCallback((pageId: string, layer: DrawingLayer, editingExisting: boolean) =>
    new DrawingEditSession({
      read: () => documentRef.current,
      preview: (next) => {
        documentRef.current = next;
        setDocumentState(next);
        setIsDirty(true);
      },
      persist: saveDraft,
      commit: (next, label) => {
        pushHistory(next, label, false);
        setSelectedLayerId(layer.id);
        if (editingExisting) CreatorAnalytics.layerTransform(next.type, 'draw');
        else CreatorAnalytics.layerAdd(next.type, 'draw');
      },
    }, pageId, layer, editingExisting), [saveDraft, pushHistory, setSelectedLayerId]);

  const {
    updateMetadata,
    updateMetadataLive,
    updateCanvas,
    resizeCanvasAspect,
  } = useDocumentOps({ setDocumentState, pushHistory, setIsDirty });

  // Persist the focused page into draft metadata — session state like
  // playheadMs, so a reopened draft resumes on the page the user left.
  // No-history write, and skipped when it matches what was restored so a
  // draft open doesn't dirty itself.
  useEffect(() => {
    if (documentRef.current.metadata?.activePageIndex === activePageIndex) return;
    updateMetadataLive({ activePageIndex });
  }, [activePageIndex, updateMetadataLive]);

  const {
    addLayer,
    updateLayer,
    updateLayerLive,
    commitLayerTransform,
    applyLayerLayout,
    removeLayer,
    duplicateLayer,
    reorderLayer,
    moveLayerInStack,
    toggleLayerLock,
    toggleLayerVisibility,
    alignLayerToCenter,
    alignLayerToHorizontalCenter,
    alignLayerToVerticalCenter,
  } = useLayerOps({
    document,
    activePageIndex,
    setDocumentState,
    pushHistory,
    notePreview,
    setIsDirty,
    setSelectedLayerId,
  });

  const {
    addPage,
    duplicatePage,
    removePage,
    reorderPages,
    updatePageDuration,
    insertPage,
    updateLayerOnPage,
  } = usePageOps({
    document,
    setDocumentState,
    pushHistory,
    setIsDirty,
    setActivePageIndex,
    setSelectedLayerId,
  });

  const {
    clipboard,
    copyLayer,
    pasteLayer,
  } = useClipboard({ document, activePageIndex, addLayer });

  const {
    deleteMultiSelected,
    commitMultiLayerTransform,
    updateLayersLive,
    bringSelectedToFront,
    sendSelectedToBack,
  } = useMultiSelectOps({
    document,
    selectedLayerIds,
    activePageIndex,
    setDocumentState,
    pushHistory,
    notePreview,
    setIsDirty,
    setSelectedLayerId,
    setSelectedLayerIds,
  });

  const {
    addPosterFrame,
    addPosterFrames,
    replacePosterFrameMedia,
    reorderPosterFrames,
  } = usePosterFrames({
    document,
    documentRef,
    setDocumentState,
    pushHistory,
    setIsDirty,
    setActivePageIndex,
    setSelectedLayerId,
    reorderPages,
  });

  const {
    addLookCutout,
    addLookMedia,
    addLookProduct,
    swapLookAsset,
  } = useLookIntents({
    document,
    documentRef,
    addLayer,
    updateLayer,
  });

  // ── Multi-clip capture → poster composition ────────────────────────
  // Creates a new poster composition from a set of captured clips. Each
  // clip becomes a sequential timeline media layer on a single page.
  // The page duration is set to the sum of all clip durations. The
  // composition is set as the current document and returned so the
  // caller can navigate to the poster composer (e.g. via a draft ID or
  // by passing the document through route params).
  //
  // Per the task spec:
  //   - Creates a new composition with a single page
  //   - Adds each clip as a sequential timeline clip (media layer with
  //     timeRange)
  //   - Sets the composition duration to the sum of clip durations
  //   - The caller opens the poster composer with the new composition
  //
  // The timeRange on each media layer enables the timeline renderer to
  // play clips sequentially: clip 0 plays from 0 to its duration, clip 1
  // from clip 0's end to clip 0's end + clip 1's duration, etc.
  const createCompositionFromClips = useCallback(
    (clips: CreatorInitialMedia[]): CreatorDocument => {
      const doc = buildClipComposition(clips);
      // Set the new document as the current composition
      setDocument(doc);
      haptics.selection();
      return doc;
    },
    [setDocument],
  );

  const value = useMemo<CreatorContextValue>(
    () => ({
      accountBinding,
      draftSessionUnavailable: draftStorage === null,
      isPublishingAccountCurrent,
      document,
      activePageIndex,
      selectedLayerId,
      canUndo,
      canRedo,
      undoLabel,
      redoLabel,
      isDirty,
      autosaveStatus,
      isLoadingDraft,
      entryMediaSeeding,
      entryMediaLocalizationFailedCount: entryMediaSeedState.failedMediaCount,
      entryMediaLocalizationRetrying: entryMediaSeedState.retryingLocalization,
      retryEntryMediaLocalization: entryMediaSeedState.retryLocalization,
      draftError,
      retryDraftLoad,
      setDocument,
      commitDocument: commit,
      applyTemplateDocument,
      setActivePageIndex,
      selectLayer,
      addLayer,
      updateLayer,
      commitLayerTransform,
      applyLayerLayout,
      removeLayer,
      duplicateLayer,
      reorderLayer,
      moveLayerInStack,
      toggleLayerLock,
      toggleLayerVisibility,
      updateMetadata,
      updateMetadataLive,
      updateCanvas,
      resizeCanvasAspect,
      addPage,
      duplicatePage,
      removePage,
      reorderPages,
      updatePageDuration,
      insertPage,
      updateLayerOnPage,
      undo,
      redo,
      retryAutosave,
      saveDeviceRecoveryCopy,
      saveDraft,
      saveDraftSnapshot,
      beginDrawingEdit,
      loadDraft,
      clipboard,
      copyLayer,
      pasteLayer,
      selectedLayerIds,
      toggleMultiSelect,
      clearMultiSelect,
      deleteMultiSelected,
      selectLayers,
      toggleLayerInSelection,
      commitMultiLayerTransform,
      updateLayersLive,
      updateLayerLive,
      bringSelectedToFront,
      sendSelectedToBack,
      alignLayerToCenter,
      alignLayerToHorizontalCenter,
      alignLayerToVerticalCenter,
      addPosterFrame,
      addPosterFrames,
      replacePosterFrameMedia,
      reorderPosterFrames,
      addLookCutout,
      addLookMedia,
      addLookProduct,
      swapLookAsset,
      createCompositionFromClips,
      // ── Durable project store integration ──
      projectStore: projectStoreRef.current,
      assetRegistry: assetRegistryRef.current,
      hasPendingRecovery,
      recoverCrashedProject,
      dismissRecovery,
      importAsset,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ref.current reads are stable value captures
    [
      accountBinding,
      draftStorage,
      isPublishingAccountCurrent,
      document,
      activePageIndex,
      selectedLayerId,
      canUndo,
      canRedo,
      undoLabel,
      redoLabel,
      isDirty,
      autosaveStatus,
      isLoadingDraft,
      entryMediaSeeding,
      entryMediaSeedState.failedMediaCount,
      entryMediaSeedState.retryingLocalization,
      entryMediaSeedState.retryLocalization,
      draftError,
      retryDraftLoad,
      setDocument,
      commit,
      setActivePageIndex,
      selectLayer,
      addLayer,
      updateLayer,
      commitLayerTransform,
      applyLayerLayout,
      removeLayer,
      duplicateLayer,
      reorderLayer,
      moveLayerInStack,
      toggleLayerLock,
      toggleLayerVisibility,
      updateMetadata,
      updateMetadataLive,
      updateCanvas,
      resizeCanvasAspect,
      addPage,
      duplicatePage,
      removePage,
      reorderPages,
      updatePageDuration,
      insertPage,
      updateLayerOnPage,
      undo,
      redo,
      retryAutosave,
      saveDeviceRecoveryCopy,
      saveDraft,
      saveDraftSnapshot,
      beginDrawingEdit,
      loadDraft,
      clipboard,
      copyLayer,
      pasteLayer,
      selectedLayerIds,
      toggleMultiSelect,
      clearMultiSelect,
      deleteMultiSelected,
      selectLayers,
      toggleLayerInSelection,
      commitMultiLayerTransform,
      updateLayersLive,
      updateLayerLive,
      bringSelectedToFront,
      sendSelectedToBack,
      alignLayerToCenter,
      alignLayerToHorizontalCenter,
      alignLayerToVerticalCenter,
      addPosterFrame,
      addPosterFrames,
      replacePosterFrameMedia,
      reorderPosterFrames,
      addLookCutout,
      addLookMedia,
      addLookProduct,
      swapLookAsset,
      createCompositionFromClips,
      projectStoreRef.current,
      assetRegistryRef.current,
      hasPendingRecovery,
      recoverCrashedProject,
      dismissRecovery,
      importAsset,
    ],
  );

  // Latest committed context value for selector subscribers. Assigned
  // during render (same pattern as documentRef) so a selector's
  // getSnapshot always reads the value its own commit produced.
  const contextValueRef = useRef<CreatorContextValue | null>(null);
  contextValueRef.current = value;

  const storeListenersRef = useRef(new Set<() => void>());
  const storeRef = useRef<CreatorStore | null>(null);
  if (storeRef.current === null) {
    storeRef.current = {
      subscribe: (listener) => {
        storeListenersRef.current.add(listener);
        return () => {
          storeListenersRef.current.delete(listener);
        };
      },
      getSnapshot: () => {
        const snapshot = contextValueRef.current;
        if (snapshot === null) {
          throw new Error('useCreatorSelector read before CreatorProvider produced a value');
        }
        return snapshot;
      },
    };
  }

  // Fan the committed value out to selector subscribers. Listeners
  // re-check their slice through useSyncExternalStore and bail when it is
  // unchanged, so this notify is cheap for narrow readers.
  useEffect(() => {
    for (const listener of storeListenersRef.current) listener();
  }, [value]);

  return (
    <CreatorStoreContext.Provider value={storeRef.current}>
      <CreatorContext.Provider value={value}>{children}</CreatorContext.Provider>
    </CreatorStoreContext.Provider>
  );
}

export function useCreator(): CreatorContextValue {
  const ctx = useContext(CreatorContext);
  if (!ctx) throw new Error('useCreator must be used within CreatorProvider');
  return ctx;
}

/**
 * Subscribe to a slice of the creator context. The consumer re-renders
 * only when `selector(value)` produces a value that fails `isEqual`
 * against the previous selection — a document edit does not re-render a
 * `canUndo` reader, and a selection tap does not re-render a
 * `document` reader.
 *
 * `selector` may be an inline closure: the selection is memoized on the
 * (snapshot, selector) pair and compared with `isEqual`, so a fresh
 * closure per render does not by itself cause re-renders. `isEqual`
 * defaults to `Object.is`; pass a shallow comparator when selecting a
 * freshly-allocated object.
 */
export function useCreatorSelector<T>(
  selector: (value: CreatorContextValue) => T,
  isEqual: (previous: T, next: T) => boolean = Object.is,
): T {
  const store = useContext(CreatorStoreContext);
  if (!store) throw new Error('useCreatorSelector must be used within CreatorProvider');

  // Per-hook memo of the last selection, mirroring
  // useSyncExternalStoreWithSelector: getSnapshot returns the previous
  // selection identity whenever the new selection compares equal, so
  // React sees an unchanged snapshot and skips the render.
  const instRef = useRef<{
    hasValue: boolean;
    snapshot: CreatorContextValue | null;
    selector: ((value: CreatorContextValue) => T) | null;
    value: T;
  }>({ hasValue: false, snapshot: null, selector: null, value: undefined as T });

  const getSnapshot = () => {
    const snapshot = store.getSnapshot();
    const inst = instRef.current;
    if (inst.hasValue && inst.snapshot === snapshot && inst.selector === selector) {
      return inst.value;
    }
    const next = selector(snapshot);
    if (inst.hasValue && isEqual(inst.value, next)) {
      inst.snapshot = snapshot;
      inst.selector = selector;
      return inst.value;
    }
    inst.snapshot = snapshot;
    inst.selector = selector;
    inst.value = next;
    inst.hasValue = true;
    return next;
  };

  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}
