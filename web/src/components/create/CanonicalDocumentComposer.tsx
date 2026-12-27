"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useSession } from "@/lib/session/SessionProvider";
import type { CreatorDocument } from "@/lib/api/services/creator";
import * as creator from "@/lib/api/services/creator";
import { uploadMediaFile } from "@/lib/api/services/uploads";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { SellField, INPUT_CLASS } from "@/components/sell/SellField";
import { useToast } from "@/components/ui/Toast";
import { parseApiError } from "@/lib/api/http";
import { dropDraftReceipt } from "@/lib/creator/draftReceipts";
import type { MediaLayerPayload } from "@/lib/creator/document";
import {
  clearCreatorLocalDraftRecoveryIfMatches,
  discardCreatorLocalDraftRecoveryRevision,
  readCreatorLocalDraftRecovery,
  writeCreatorLocalDraftRecovery,
  type CreatorLocalDraftRecovery,
} from "@/lib/creator/localDraftRecovery";
import { CanonicalLayerEditor } from "./CanonicalLayerEditor";
import { CanonicalAudioTracksEditor } from "./CanonicalAudioTracksEditor";
import { CanonicalCollaborationPanel } from "./CanonicalCollaborationPanel";
import { CanonicalCredentialAsset } from "./CanonicalCredentialAsset";
import { CanonicalHistoryPanel } from "./CanonicalHistoryPanel";
import { CanonicalTimeline } from "./CanonicalTimeline";
import { IconButton } from "@/components/ui/IconButton";
import { useDocumentHistory } from "@/lib/creator/useDocumentHistory";
import type {
  HistoryContext,
  HistoryRestore,
} from "@/lib/creator/documentHistory";

/** Browser editor for documents authored on either client. It changes the
 * common title/caption/page controls and preserves every unrecognised layer
 * field by editing the fetched document object in place. */
export function CanonicalDocumentComposer({
  document: source,
  onBack,
  onSaved,
  initialFile,
}: {
  document: CreatorDocument;
  onBack: () => void;
  onSaved: () => void;
  initialFile?: File;
}) {
  // Edit-origin context for the history stack: the page the user was viewing
  // when each commit landed. The ref is rewritten every render so setDocument
  // — shared by every child editor — captures it at push time with no prop
  // drilling. selectedLayerIds stays empty: CanonicalLayerEditor keeps no
  // layer-selection state (its panels are uncontrolled <details>), so the
  // field rides along for native contract parity and restores as a no-op.
  const historyContextRef = useRef<HistoryContext>({
    pageIndex: 0,
    selectedLayerIds: [],
  });
  const {
    document,
    setDocument,
    replaceDocument,
    undo,
    redo,
    canUndo,
    canRedo,
  } = useDocumentHistory<CreatorDocument, HistoryContext>(
    source,
    historyContextRef,
  );
  const [activePageIndex, setActivePageIndex] = useState(0);
  historyContextRef.current = {
    pageIndex: activePageIndex,
    selectedLayerIds: [],
  };
  const [saving, setSaving] = useState(false);
  const [dueAt, setDueAt] = useState("");
  const { show } = useToast();
  const qc = useQueryClient();
  const router = useRouter();
  const { user } = useSession();
  const [conflict, setConflict] = useState(false);
  const [recoveryCandidate, setRecoveryCandidate] = useState<CreatorLocalDraftRecovery | null>(null);
  const [recoveryReady, setRecoveryReady] = useState(false);
  const cleanDocumentRef = useRef(JSON.stringify(source));
  const sourceDocumentRef = useRef(source);
  const currentDocumentRef = useRef(document);
  currentDocumentRef.current = document;
  const [renderedPreview, setRenderedPreview] = useState<string | null>(null);
  const [renderedVideo, setRenderedVideo] = useState<string | null>(null);
  const [renderedVideoFingerprint, setRenderedVideoFingerprint] = useState("");
  const [renderingPage, setRenderingPage] = useState<number | null>(null);
  const [renderingVideo, setRenderingVideo] = useState(false);
  const [videoExportError, setVideoExportError] = useState<string | null>(null);
  const [uploadingFrame, setUploadingFrame] = useState(false);
  const [frameUploadProgress, setFrameUploadProgress] = useState<number | null>(
    null,
  );
  const frameUploadController = useRef<AbortController | null>(null);
  const stagedInitialFile = useRef(false);
  useEffect(
    () => () => {
      if (renderedPreview) URL.revokeObjectURL(renderedPreview);
      if (renderedVideo) URL.revokeObjectURL(renderedVideo);
    },
    [renderedPreview, renderedVideo],
  );
  const socketId = useMemo(
    () => `web_${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}`}`,
    [],
  );
  useEffect(() => {
    if (sourceDocumentRef.current !== source) {
      const previousSource = sourceDocumentRef.current;
      const editorWasClean = JSON.stringify(currentDocumentRef.current) === JSON.stringify(previousSource);
      sourceDocumentRef.current = source;
      if (editorWasClean) {
        cleanDocumentRef.current = JSON.stringify(source);
        replaceDocument(source);
      }
    }
    setRecoveryReady(false);
    setRecoveryCandidate(null);
    if (!user?.id) {
      setRecoveryReady(true);
      return;
    }
    try {
      const stored = readCreatorLocalDraftRecovery(window.localStorage, user.id, source.id);
      if (stored && JSON.stringify(stored.document) !== JSON.stringify(source)) {
        setRecoveryCandidate(stored);
      } else if (stored) {
        clearCreatorLocalDraftRecoveryIfMatches(window.localStorage, user.id, source.id, stored.document);
      }
    } catch {
      // Browser storage can be disabled; keep the editor usable without local recovery.
    }
    setRecoveryReady(true);
  }, [source, user?.id]);
  useEffect(() => {
    if (!recoveryReady || recoveryCandidate || !user?.id) return;
    const serialized = JSON.stringify(document);
    if (serialized === cleanDocumentRef.current) return;
    let timer = 0;
    const persist = () => {
      try {
        writeCreatorLocalDraftRecovery(window.localStorage, user.id, document);
      } catch {
        // Quota or browser policy failures must never interrupt editing.
      }
    };
    timer = window.setTimeout(persist, 500);
    const flush = () => persist();
    window.addEventListener("pagehide", flush);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", flush);
      if (serialized !== cleanDocumentRef.current) flush();
    };
  }, [document, recoveryCandidate, recoveryReady, user?.id]);
  // Undo/redo hand back the popped entry's edit context; re-apply its page
  // half clamped into the restored document's bounds — a redo can land on
  // fewer pages than the edit saw. The selection half has no web state yet
  // (see historyContextRef above), so only the page is restored.
  const applyHistoryContext = useCallback(
    (restored: HistoryRestore<CreatorDocument, HistoryContext> | null) => {
      const context = restored?.context;
      if (!restored || !context || context.pageIndex === null) return;
      const lastPageIndex = Math.max(0, restored.document.pages.length - 1);
      setActivePageIndex(
        Math.min(Math.max(0, context.pageIndex), lastPageIndex),
      );
    },
    [],
  );
  const undoEdit = useCallback(() => {
    applyHistoryContext(undo());
  }, [applyHistoryContext, undo]);
  const redoEdit = useCallback(() => {
    applyHistoryContext(redo());
  }, [applyHistoryContext, redo]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      const target = event.target as HTMLElement | null;
      // Fields keep native text undo — the document stack owns page edits.
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      )
        return;
      if (key === "y" || event.shiftKey) {
        if (!canRedo) return;
        event.preventDefault();
        redoEdit();
      } else {
        if (!canUndo) return;
        event.preventDefault();
        undoEdit();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canUndo, canRedo, undoEdit, redoEdit]);
  const scheduleQuery = useQuery({
    queryKey: ["creator-schedule", document.id],
    queryFn: ({ signal }) =>
      creator.fetchCreatorDocumentSchedule(document.id, signal),
  });
  const credentialsAssets = useMemo(
    () => [
      ...new Set(
        document.pages.flatMap((page) =>
          page.layers.flatMap((layer) => [
            ...(layer.type === "media" &&
            typeof layer.payload?.mediaAssetId === "string"
              ? [layer.payload.mediaAssetId]
              : []),
            ...(typeof layer.maskMediaAssetId === "string"
              ? [layer.maskMediaAssetId]
              : []),
          ]),
        ),
      ),
    ],
    [document.pages],
  );
  const markServerSaved = (submitted: CreatorDocument, canonical: CreatorDocument) => {
    cleanDocumentRef.current = JSON.stringify(canonical);
    if (user?.id) {
      try {
        clearCreatorLocalDraftRecoveryIfMatches(
          window.localStorage,
          user.id,
          submitted.id,
          submitted,
        );
      } catch {
        // A failed cleanup leaves a recoverable copy; it cannot undo the server save.
      }
    }
    // Server canonicalisation is a new baseline, not an undoable edit —
    // undoing it would restore a stale serverVersion/documentHash pair.
    replaceDocument(JSON.stringify(currentDocumentRef.current) === JSON.stringify(submitted)
      ? canonical
      : { ...currentDocumentRef.current, serverVersion: canonical.serverVersion, documentHash: canonical.documentHash });
  };
  useEffect(() => {
    void creator
      .heartbeatCreatorPresence(document.id, socketId)
      .catch(() => {});
    const heartbeat = window.setInterval(
      () =>
        void creator
          .heartbeatCreatorPresence(document.id, socketId)
          .catch(() => {}),
      30000,
    );
    return () => {
      window.clearInterval(heartbeat);
      void creator.clearCreatorPresence(document.id, socketId).catch(() => {});
    };
  }, [document.id, socketId]);
  const frameCount = document.pages.length;
  const layers = useMemo(
    () =>
      document.pages.flatMap((page, pageIndex) =>
        page.layers.map((layer) => ({ pageIndex, layer })),
      ),
    [document.pages],
  );
  const setMetadata = (key: string, value: string) =>
    setDocument((doc) => ({
      ...doc,
      metadata: { ...doc.metadata, [key]: value },
    }));
  const updateMediaPayload = (
    pageIndex: number,
    layerId: string,
    patch: Partial<MediaLayerPayload>,
  ) =>
    setDocument((doc) => ({
      ...doc,
      pages: doc.pages.map((page, index) =>
        index !== pageIndex
          ? page
          : {
              ...page,
              layers: page.layers.map((layer) =>
                layer.id !== layerId || layer.type !== "media"
                  ? layer
                  : { ...layer, payload: { ...layer.payload, ...patch } },
              ),
            },
      ),
    }));
  const reorder = (index: number, delta: number) =>
    setDocument((doc) => {
      const target = index + delta;
      if (target < 0 || target >= doc.pages.length) return doc;
      const pages = [...doc.pages];
      [pages[index], pages[target]] = [pages[target], pages[index]];
      return { ...doc, pages };
    });
  const removeFrame = (index: number) => {
    if (frameCount <= 1) return;
    setDocument((doc) => ({
      ...doc,
      pages: doc.pages.filter((_, i) => i !== index),
    }));
  };
  const addMediaFrame = async (file: File) => {
    if (document.pages.length >= 10) return;
    const controller = new AbortController();
    frameUploadController.current = controller;
    setUploadingFrame(true);
    setFrameUploadProgress(0);
    try {
      const receipt = await uploadMediaFile(file, "poster", (ratio) =>
        setFrameUploadProgress(ratio),
        controller.signal,
      );
      const pageId = `page_${globalThis.crypto?.randomUUID?.() ?? Date.now()}`;
      const layerId = `media_${pageId}`;
      const mediaType = receipt.contentType.startsWith("video/")
        ? "video"
        : "image";
      setDocument((doc) => ({
        ...doc,
        pages: [
          ...doc.pages,
          {
            id: pageId,
            durationMs: 5000,
            layers: [
              {
                id: layerId,
                type: "media",
                x: 0.5,
                y: 0.5,
                width: 1,
                height: 1,
                scale: 1,
                rotation: 0,
                zIndex: 0,
                opacity: 1,
                payload: {
                  mediaUri: receipt.publicUrl,
                  mediaFinalizationId: receipt.finalizationId,
                  ...(receipt.mediaAssetId
                    ? { mediaAssetId: receipt.mediaAssetId }
                    : {}),
                  mediaType,
                  contentFit: "cover",
                },
              },
            ],
          },
        ],
      }));
      show("Frame uploaded and added", "success");
    } catch (error) {
      if (controller.signal.aborted) {
        show("Upload cancelled. Select the file again to start a new upload.", "info");
        return;
      }
      show(
        parseApiError(
          error,
          "Couldn’t upload frame. Re-select the same file to resume an interrupted upload.",
        ).message,
        "error",
      );
    } finally {
      if (frameUploadController.current === controller)
        frameUploadController.current = null;
      setUploadingFrame(false);
      setFrameUploadProgress(null);
    }
  };
  const replaceLegacyMedia = async (
    file: File,
    pageIndex: number,
    layerId: string,
  ) => {
    const controller = new AbortController();
    frameUploadController.current = controller;
    setUploadingFrame(true);
    setFrameUploadProgress(0);
    try {
      const receipt = await uploadMediaFile(file, "poster", (ratio) =>
        setFrameUploadProgress(ratio),
        controller.signal,
      );
      updateMediaPayload(pageIndex, layerId, {
        mediaUri: receipt.publicUrl,
        mediaFinalizationId: receipt.finalizationId,
        ...(receipt.mediaAssetId ? { mediaAssetId: receipt.mediaAssetId } : {}),
        mediaType: receipt.contentType.startsWith("video/") ? "video" : "image",
        legacyDraftNeedsReupload: false,
      });
      show("Legacy draft media recovered and finalized", "success");
    } catch (error) {
      if (controller.signal.aborted) {
        show("Upload cancelled. Select the file again to start a new upload.", "info");
        return;
      }
      show(
        parseApiError(
          error,
          "Couldn’t recover this draft media. Re-select the same file to resume an interrupted upload.",
        ).message,
        "error",
      );
    } finally {
      if (frameUploadController.current === controller)
        frameUploadController.current = null;
      setUploadingFrame(false);
      setFrameUploadProgress(null);
    }
  };
  useEffect(() => {
    if (!initialFile || stagedInitialFile.current) return;
    stagedInitialFile.current = true;
    const location = document.pages
      .flatMap((page, pageIndex) =>
        page.layers.map((layer) => ({ pageIndex, layer })),
      )
      .find(
        ({ layer }) =>
          layer.type === "media" &&
          layer.payload?.legacyDraftNeedsReupload === true,
      );
    if (location)
      void replaceLegacyMedia(
        initialFile,
        location.pageIndex,
        location.layer.id,
      );
    else void addMediaFrame(initialFile);
    // The file is an ephemeral camera/chooser result. It is consumed once per
    // composer mount; editing state and callbacks intentionally stay current.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFile]);
  const save = async () => {
    setSaving(true);
    try {
      if (!user?.id) throw new Error("Sign in before saving this document.");
      const recovered = await creator.recoverCreatorDocumentPublication(
        window.localStorage,
        user.id,
        document.id,
      );
      if (recovered) {
        show(
          `Recovered publication revision ${recovered.revisionNumber}`,
          "success",
        );
        onSaved();
        await retireMigratedLegacyDraft();
        router.push(
          `/${recovered.destination}/${encodeURIComponent(recovered.targetId)}`,
        );
        return;
      }
      creator.assertNoPendingCreatorSchedule(window.localStorage, user.id, document.id);
      const submitted = document;
      const result = await creator.saveCreatorDocumentRecoverably(submitted, submitted.serverVersion);
      markServerSaved(submitted, { ...submitted, serverVersion: result.serverVersion, documentHash: result.documentHash });
      show("Creator document saved", "success");
      onSaved();
    } catch (error) {
      setConflict((error as { status?: number })?.status === 409);
      show(
        parseApiError(
          error,
          "Couldn’t save this document. Reload to resolve a concurrent edit.",
        ).message,
        "error",
      );
    } finally {
      setSaving(false);
    }
  };
  const schedule = async () => {
    if (!dueAt) return;
    setSaving(true);
    try {
      if (!user?.id)
        throw new Error("Sign in before scheduling this document.");
      const recoveredPublication =
        await creator.recoverCreatorDocumentPublication(
          window.localStorage,
          user.id,
          document.id,
        );
      if (recoveredPublication) {
        show(
          `Recovered publication revision ${recoveredPublication.revisionNumber}`,
          "success",
        );
        onSaved();
        await retireMigratedLegacyDraft();
        router.push(
          `/${recoveredPublication.destination}/${encodeURIComponent(recoveredPublication.targetId)}`,
        );
        return;
      }
      const recoveredSchedule = await creator.recoverCreatorDocumentSchedule(
        window.localStorage,
        user.id,
        document.id,
      );
      if (recoveredSchedule) {
        await qc.invalidateQueries({
          queryKey: ["creator-schedule", document.id],
        });
        show("Recovered scheduled publication", "success");
        return;
      }
      const submitted = document;
      const result = await creator.prepareCreatorDocumentForPublication(submitted);
      markServerSaved(submitted, result);
      await creator.scheduleCreatorDocumentRecoverably(
        window.localStorage,
        user.id,
        result,
        new Date(dueAt).toISOString(),
      );
      await qc.invalidateQueries({
        queryKey: ["creator-schedule", document.id],
      });
      show("Publication scheduled", "success");
      onSaved();
    } catch (error) {
      setConflict((error as { status?: number })?.status === 409);
      show(
        parseApiError(error, "Couldn’t schedule publication").message,
        "error",
      );
    } finally {
      setSaving(false);
    }
  };
  const publish = async () => {
    setSaving(true);
    try {
      if (!user?.id)
        throw new Error("Sign in before publishing this document.");
      const recovered = await creator.recoverCreatorDocumentPublication(
        window.localStorage,
        user.id,
        document.id,
      );
      if (recovered) {
        show(
          `Recovered publication revision ${recovered.revisionNumber}`,
          "success",
        );
        onSaved();
        await retireMigratedLegacyDraft();
        router.push(
          `/${recovered.destination}/${encodeURIComponent(recovered.targetId)}`,
        );
        return;
      }
      creator.assertNoPendingCreatorSchedule(window.localStorage, user.id, document.id);
      const submitted = document;
      const current = await creator.prepareCreatorDocumentForPublication(submitted);
      markServerSaved(submitted, current);
      const result = await creator.publishCreatorDocumentRecoverably(
        window.localStorage,
        user.id,
        current,
        current.documentHash,
      );
      show(`Published revision ${result.revisionNumber}`, "success");
      onSaved();
      await retireMigratedLegacyDraft();
      router.push(
        `/${result.destination}/${encodeURIComponent(result.targetId)}`,
      );
    } catch (error) {
      setConflict((error as { status?: number })?.status === 409);
      show(
        parseApiError(
          error,
          "Couldn’t publish this document. Reload if another device changed it.",
        ).message,
        "error",
      );
    } finally {
      setSaving(false);
    }
  };
  const recoverLatest = async () => {
    try {
      const latest = await creator.fetchCreatorDocument(document.id);
      replaceDocument(latest);
      setConflict(false);
      show("Latest server revision loaded.", "info");
    } catch (error) {
      show(
        parseApiError(error, "Couldn’t load the latest server version").message,
        "error",
      );
    }
  };
  const retireMigratedLegacyDraft = async () => {
    const legacy = document.legacyDraft as
      { kind?: unknown; id?: unknown } | undefined;
    if (
      typeof legacy?.id !== "string" ||
      (legacy.kind !== "look" && legacy.kind !== "poster")
    )
      return;
    try {
      // Canonical look publication promotes/updates the original row in
      // place (the legacy draft id is also the stable look id). Deleting
      // that row after success would delete the public look itself.
      if (legacy.kind === "look") return;
      await creator.deletePoster(legacy.id);
      dropDraftReceipt(legacy.id);
      await qc.invalidateQueries({ queryKey: ["creator-drafts"] });
    } catch {
      show(
        "Published successfully. The older legacy draft is still listed and can be discarded separately.",
        "info",
      );
    }
  };
  const downloadLocalRecovery = () => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(document, null, 2)], {
        type: "application/json",
      }),
    );
    const anchor = window.document.createElement("a");
    anchor.href = url;
    anchor.download = `creator-${document.id}-recovery.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };
  const downloadRecoveryCandidate = () => {
    if (!recoveryCandidate) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(recoveryCandidate.document, null, 2)], { type: "application/json" }));
    const anchor = window.document.createElement("a");
    anchor.href = url;
    anchor.download = `creator-${document.id}-local-recovery.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };
  const restoreRecoveryCandidate = () => {
    if (!recoveryCandidate) return;
    cleanDocumentRef.current = JSON.stringify(source);
    setDocument(recoveryCandidate.document);
    setConflict(recoveryCandidate.baseServerVersion !== source.serverVersion);
    setRecoveryCandidate(null);
  };
  const discardRecoveryCandidate = () => {
    if (!recoveryCandidate || !user?.id) return;
    try {
      discardCreatorLocalDraftRecoveryRevision(
        window.localStorage,
        user.id,
        document.id,
        recoveryCandidate.revision,
      );
    } catch {
      // The prompt can still be dismissed if storage is unavailable.
    }
    setRecoveryCandidate(null);
    cleanDocumentRef.current = JSON.stringify(source);
  };
  const renderFrame = async (pageIndex: number) => {
    setRenderingPage(pageIndex);
    try {
      if (user?.id) {
        creator.assertNoPendingCreatorSchedule(window.localStorage, user.id, document.id);
        creator.assertNoPendingCreatorPublication(window.localStorage, user.id, document.id);
      }
      const submitted = document;
      const saved = await creator.saveCreatorDocumentRecoverably(
        submitted,
        submitted.serverVersion,
      );
      markServerSaved(submitted, { ...submitted, serverVersion: saved.serverVersion, documentHash: saved.documentHash });
      const response = await creator.renderCreatorDocumentFrame(
        document.id,
        pageIndex,
      );
      setRenderedPreview(URL.createObjectURL(await response.blob()));
    } catch (error) {
      setConflict((error as { status?: number })?.status === 409);
      show(
        parseApiError(
          error,
          "Couldn’t render this frame. Resolve any revision conflict and check that its media is ready.",
        ).message,
        "error",
      );
    } finally {
      setRenderingPage(null);
    }
  };
  const renderVideo = async () => {
    setVideoExportError(null);
    setRenderingVideo(true);
    try {
      if (user?.id) {
        creator.assertNoPendingCreatorSchedule(window.localStorage, user.id, document.id);
        creator.assertNoPendingCreatorPublication(window.localStorage, user.id, document.id);
      }
      const submitted = document;
      const saved = await creator.saveCreatorDocumentRecoverably(submitted, submitted.serverVersion);
      const current = {
        ...submitted,
        serverVersion: saved.serverVersion,
        documentHash: saved.documentHash,
      };
      markServerSaved(submitted, current);
      const response = await creator.renderCreatorDocumentVideoExport(
        document.id,
      );
      if (
        !response.headers
          .get("content-type")
          ?.toLowerCase()
          .includes("video/mp4")
      ) {
        throw new Error("The export service did not return an MP4 video.");
      }
      const nextUrl = URL.createObjectURL(await response.blob());
      setRenderedVideo(nextUrl);
      setRenderedVideoFingerprint(JSON.stringify(current));
    } catch (error) {
      setConflict((error as { status?: number })?.status === 409);
      const message = parseApiError(
        error,
        "Couldn’t render this video. Check that every clip and audio track is ready, then try again.",
      ).message;
      setVideoExportError(message);
      show(message, "error");
    } finally {
      setRenderingVideo(false);
    }
  };
  return (
    <div className="mx-auto w-full max-w-compact px-4 pb-24 pt-6 sm:px-6 lg:max-w-measure">
      <header className="flex items-center gap-2">
        <IconButton
          name="back"
          aria-label="Back to drafts"
          title="Back to drafts"
          onClick={onBack}
          className="-ml-2"
        />
        <h1 className="text-section-title font-semibold">
          Edit {document.type}
        </h1>
        {/* Undo/redo are one history pair — grouped beside the document
            they act on, on the poster composer's header grammar. */}
        <div className="ml-auto flex items-center gap-1">
          <IconButton
            name="undo"
            quiet
            aria-label="Undo last edit"
            title="Undo last edit"
            disabled={!canUndo}
            onClick={undoEdit}
          />
          <IconButton
            name="redo"
            quiet
            aria-label="Redo last edit"
            title="Redo last edit"
            disabled={!canRedo}
            onClick={redoEdit}
          />
        </div>
      </header>
      <p className="mt-2 text-caption text-text-secondary">
        Revision {document.serverVersion} · {document.collaboratorRole}
      </p>
      {conflict ? (
        <section
          role="alert"
          className="mt-4 rounded-md border border-danger-text/40 p-3"
        >
          <p className="flex items-start gap-1.5 text-caption">
            <Icon name="alert" size={14} className="mt-0.5 shrink-0" />
            <span>
              Another editor changed this document. Download your current edits,
              then load the latest revision before reapplying them.
            </span>
          </p>
          <div className="mt-2 flex gap-3">
            <button
              type="button"
              className="text-caption font-semibold underline"
              onClick={downloadLocalRecovery}
            >
              Download recovery copy
            </button>
            <button
              type="button"
              className="text-caption font-semibold underline"
              onClick={() => void recoverLatest()}
            >
              Load latest revision
            </button>
          </div>
        </section>
      ) : null}
      {recoveryCandidate ? (
        <section role="status" className="mt-4 rounded-md border border-warning-text/40 p-3">
          <p className="flex items-start gap-1.5 text-caption font-semibold">
            <Icon name="warning" size={14} className="mt-0.5 shrink-0" />
            Unsaved browser edits were recovered.
          </p>
          <p className="mt-1 text-meta text-text-secondary">
            {recoveryCandidate.baseServerVersion === source.serverVersion
              ? "Restore these local edits or discard this recovery copy."
              : "This copy is based on an older server revision. Restoring will not publish it, and saving may require resolving a revision conflict."}
          </p>
          <div className="mt-2 flex flex-wrap gap-3">
            <button type="button" className="text-caption font-semibold underline" onClick={restoreRecoveryCandidate}>Restore local edits</button>
            <button type="button" className="text-caption underline" onClick={downloadRecoveryCandidate}>Download recovery copy</button>
            <button type="button" className="text-caption underline" onClick={discardRecoveryCandidate}>Discard recovery copy</button>
          </div>
        </section>
      ) : null}
      {/* Document details stay above the workspace so the compact
          single-column order — details → document → actions — is
          unchanged below lg. */}
      <div className="mt-6 space-y-5">
        <SellField id="canonical-doc-title" label="Title">
          <input
            id="canonical-doc-title"
            value={document.metadata.title ?? ""}
            maxLength={120}
            onChange={(e) => setMetadata("title", e.target.value)}
            className={INPUT_CLASS}
          />
        </SellField>
        <SellField id="canonical-doc-caption" label="Caption" optional>
          <textarea
            id="canonical-doc-caption"
            value={document.metadata.caption ?? ""}
            maxLength={2200}
            rows={4}
            onChange={(e) => setMetadata("caption", e.target.value)}
            className="w-full rounded-md border border-border bg-input px-3.5 py-3 text-body text-input-text placeholder:text-text-muted transition-colors focus:border-text-muted"
          />
        </SellField>
      </div>

      {/* Workspace grid — the document canvas column owns the wide primary
          track from lg while the publication controls form a compact rail
          (the poster composer's editing-rail grammar). Below lg the wrapper
          is layout-invisible and the original order is preserved. */}
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-x-10">
        <div className="min-w-0">
          <section className="mt-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-body font-semibold">Frames ({frameCount})</h2>
              <div className="flex flex-wrap items-center gap-2">
                <label
                  className={`inline-flex h-11 items-center gap-2 rounded-md border border-border bg-input px-3.5 text-caption font-medium transition-colors ${
                    uploadingFrame || frameCount >= 10
                      ? "opacity-40"
                      : "cursor-pointer hover:bg-surface-raised"
                  }`}
                >
                  <Icon name="image" size={16} />
                  {uploadingFrame
                    ? `Uploading${frameUploadProgress == null ? "…" : ` ${Math.round(frameUploadProgress * 100)}%`}`
                    : "Add photo or video frame"}
                  <input
                    className="sr-only"
                    aria-label="Add photo or video frame"
                    data-testid="creator-add-frame"
                    type="file"
                    accept="image/*,video/*"
                    disabled={uploadingFrame || frameCount >= 10}
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      event.currentTarget.value = "";
                      if (file) void addMediaFrame(file);
                    }}
                  />
                </label>
                {uploadingFrame ? (
                  <button
                    type="button"
                    className="text-caption underline"
                    data-testid="creator-cancel-frame-upload"
                    onClick={() => frameUploadController.current?.abort()}
                  >
                    Cancel upload
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={frameCount >= 10}
                  className="inline-flex h-11 items-center gap-2 rounded-md border border-border bg-input px-3.5 text-caption font-medium transition-colors hover:bg-surface-raised disabled:pointer-events-none disabled:opacity-40"
                  onClick={() => {
                    const id = `page_${globalThis.crypto?.randomUUID?.() ?? Date.now()}`;
                    setDocument((doc) => ({
                      ...doc,
                      pages: [
                        ...doc.pages,
                        {
                          id,
                          durationMs: 5000,
                          layers: [
                            {
                              id: `text_${id}`,
                              type: "text",
                              x: 0.5,
                              y: 0.5,
                              width: 0.8,
                              height: 0.2,
                              scale: 1,
                              rotation: 0,
                              zIndex: 1,
                              opacity: 1,
                              payload: {
                                text: "Your story",
                                textStyle: "clean",
                                alignment: "center",
                                opacity: 1,
                              },
                            },
                          ],
                        },
                      ],
                    }));
                  }}
                >
                  <Icon name="document" size={16} />
                  Add text frame
                </button>
              </div>
            </div>
            <p className="mt-1 text-meta text-text-muted">
              If the page reloads during a large upload, select the same file again to resume it.
            </p>
            {layers.some(
              ({ layer }) => layer.payload?.legacyDraftNeedsReupload === true,
            ) ? (
              <div
                role="status"
                className="mt-3 rounded-md border border-warning/40 bg-warning/5 p-3 text-caption"
              >
                <p className="flex items-start gap-1.5">
                  <Icon name="warning" size={14} className="mt-0.5 shrink-0" />
                  <span>
                    This older draft’s upload receipt is not available here. Re-select
                    its original file to attach a verifiable upload before publishing.
                  </span>
                </p>
                <label className="mt-2 inline-block cursor-pointer font-semibold underline">
                  Re-select original media
                  <input
                    className="sr-only"
                    type="file"
                    accept="image/*,video/*"
                    disabled={uploadingFrame}
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      event.currentTarget.value = "";
                      const entry = layers.find(
                        ({ layer }) =>
                          layer.payload?.legacyDraftNeedsReupload === true,
                      );
                      if (file && entry)
                        void replaceLegacyMedia(
                          file,
                          entry.pageIndex,
                          entry.layer.id,
                        );
                    }}
                  />
                </label>
              </div>
            ) : null}
            <ol className="mt-2 divide-y divide-border-subtle border-y border-border-subtle">
              {document.pages.map((page, index) => (
                <li key={page.id} className="flex flex-wrap items-center gap-2 py-3 sm:gap-3">
                  <span className="text-caption font-medium">Frame {index + 1}</span>
                  <label className="ml-auto text-meta">
                    Duration (seconds)
                    <input
                      aria-label={`Frame ${index + 1} duration in seconds`}
                      type="number"
                      min={0.5}
                      max={60}
                      step={0.1}
                      value={(page.durationMs ?? 5000) / 1000}
                      onChange={(e) =>
                        setDocument((doc) => ({
                          ...doc,
                          pages: doc.pages.map((p, i) =>
                            i === index
                              ? {
                                  ...p,
                                  durationMs: Math.round(
                                    Number(e.target.value) * 1000,
                                  ),
                                }
                              : p,
                          ),
                        }))
                      }
                      className="ml-2 w-24 rounded border border-border bg-input px-2 py-1"
                    />
                  </label>
                  {/* Reorder and remove act on this frame — one control
                      group on the design system's icon primitives. */}
                  <div className="flex items-center gap-1">
                    <IconButton
                      name="chevronUp"
                      quiet
                      size={18}
                      aria-label={`Move frame ${index + 1} earlier`}
                      title={`Move frame ${index + 1} earlier`}
                      disabled={index === 0}
                      onClick={() => reorder(index, -1)}
                    />
                    <IconButton
                      name="chevronDown"
                      quiet
                      size={18}
                      aria-label={`Move frame ${index + 1} later`}
                      title={`Move frame ${index + 1} later`}
                      disabled={index === frameCount - 1}
                      onClick={() => reorder(index, 1)}
                    />
                    <IconButton
                      name="trash"
                      danger
                      size={18}
                      aria-label={`Remove frame ${index + 1}`}
                      title={`Remove frame ${index + 1}`}
                      disabled={frameCount <= 1}
                      onClick={() => removeFrame(index)}
                    />
                  </div>
                </li>
              ))}
            </ol>
          </section>
          <CanonicalTimeline document={document} setDocument={setDocument} onPageChange={setActivePageIndex} />
          <CanonicalLayerEditor document={document} setDocument={setDocument} targetPageIndex={activePageIndex} onTargetPageIndexChange={setActivePageIndex} />
          <section className="mt-8 border-t border-border-subtle pt-5">
            <h2 className="text-body font-semibold">
              Timeline audio and transitions
            </h2>
            {document.pages.map((page, index) =>
              index < document.pages.length - 1 ? (
                <label key={page.id} className="mt-3 block text-label">
                  Transition after frame {index + 1}
                  <select
                    value={
                      typeof page.transitionId === "string"
                        ? page.transitionId
                        : "cut"
                    }
                    onChange={(event) =>
                      setDocument((doc) => ({
                        ...doc,
                        pages: doc.pages.map((entry, pageIndex) =>
                          pageIndex === index
                            ? {
                                ...entry,
                                transitionId: event.target.value,
                                transitionDurationMs:
                                  event.target.value === "cut"
                                    ? 0
                                    : (entry.transitionDurationMs ?? 300),
                              }
                            : entry,
                        ),
                      }))
                    }
                    className="mt-1 w-full rounded-md border border-border bg-input px-3 py-2 text-body"
                  >
                    <option value="cut">Cut</option>
                    <option value="fade">Fade</option>
                    <option value="dissolve">Dissolve</option>
                    <option value="slide">Slide</option>
                    <option value="wipe">Wipe</option>
                  </select>
                </label>
              ) : null,
            )}
          </section>
          <CanonicalAudioTracksEditor
            document={document}
            setDocument={setDocument}
          />
          <CanonicalCollaborationPanel
            documentId={document.id}
            role={document.collaboratorRole}
          />
          {videoExportError ? <p role="alert" data-testid="creator-video-export-error" className="mt-4 rounded border border-border-subtle p-3 text-caption text-text-secondary">{videoExportError}</p> : null}
          <CanonicalHistoryPanel
            documentId={document.id}
            pages={document.pages}
            previewUrl={renderedPreview}
            renderingPage={renderingPage}
            onRender={(pageIndex) => void renderFrame(pageIndex)}
            videoUrl={
              renderedVideoFingerprint === JSON.stringify(document)
                ? renderedVideo
                : null
            }
            exportingVideo={renderingVideo}
            onExportVideo={() => void renderVideo()}
          />
          <section className="mt-8 border-t border-border-subtle pt-5">
            <h2 className="text-body font-semibold">Media provenance</h2>
            <p className="mt-1 text-caption text-text-secondary">
              Attach or inspect the provenance records for finalized media in this
              project.
            </p>
            {credentialsAssets.map((assetId) => (
              <CanonicalCredentialAsset key={assetId} assetId={assetId} />
            ))}
          </section>
        </div>

        {/* Publication rail — the document's next action first, with save
            and the schedule cluster grouped beside the workspace they
            publish. Below lg this stays at the end of the column. */}
        <aside className="mt-8 lg:mt-0">
          <div className="flex flex-col gap-2">
            <Button
              variant="primary"
              size="lg"
              fullWidth
              disabled={saving || document.collaboratorRole === "viewer"}
              onClick={() => void publish()}
            >
              {saving ? "Working…" : "Publish now"}
            </Button>
            <Button
              variant="quiet"
              size="md"
              fullWidth
              disabled={saving || document.collaboratorRole === "viewer"}
              onClick={() => void save()}
            >
              {saving ? "Saving…" : "Save document"}
            </Button>
          </div>
          {/* Schedule is one target — input, action and status in a group. */}
          <div className="mt-4 rounded-lg border border-border-subtle p-4">
            <label className="block text-label">
              Schedule publication
              <input
                type="datetime-local"
                value={dueAt}
                onChange={(e) => setDueAt(e.target.value)}
                className="mt-1 w-full rounded-md border border-border bg-input px-3 py-2 text-body"
              />
            </label>
            <div className="mt-3">
              <Button
                variant="quiet"
                size="md"
                fullWidth
                disabled={saving || !dueAt || document.collaboratorRole === "viewer"}
                onClick={() => void schedule()}
              >
                {saving ? "Working…" : "Save and schedule"}
              </Button>
            </div>
            {scheduleQuery.data ? (
              <div className="mt-3 text-caption">
                <p>
                  Schedule: {String(scheduleQuery.data.state)} ·{" "}
                  {String(scheduleQuery.data.dueAt)}
                </p>
                {["pending", "claimed"].includes(
                  String(scheduleQuery.data.state),
                ) ? (
                  <button
                    type="button"
                    disabled={saving}
                    className="mt-2 text-danger-text underline"
                    onClick={() => {
                      try {
                        if (user?.id) creator.assertNoPendingCreatorSchedule(window.localStorage, user.id, document.id);
                      } catch (error) {
                        show(parseApiError(error, "Couldn’t cancel schedule").message, "error");
                        return;
                      }
                      setSaving(true);
                      void creator
                        .cancelCreatorDocumentSchedule(document.id)
                        .then(() =>
                          qc.invalidateQueries({
                            queryKey: ["creator-schedule", document.id],
                          }),
                        )
                        .then(() => show("Schedule cancelled", "info"))
                        .catch((error: unknown) =>
                          show(
                            parseApiError(error, "Couldn’t cancel schedule")
                              .message,
                            "error",
                          ),
                        )
                        .finally(() => setSaving(false));
                    }}
                  >
                    Cancel schedule
                  </button>
                ) : scheduleQuery.data.failureReason ? (
                  <p className="mt-1 text-danger-text">
                    {String(scheduleQuery.data.failureReason)}
                  </p>
                ) : null}
              </div>
            ) : null}
            {scheduleQuery.isError ? (
              <p role="alert" className="mt-3 text-caption text-danger-text">
                Schedule status could not be loaded.
              </p>
            ) : null}
          </div>
        </aside>
      </div>
    </div>
  );
}
