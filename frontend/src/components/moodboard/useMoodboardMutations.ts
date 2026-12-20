/**
 * useMoodboardMutations — mutation handlers for the moodboard editor.
 *
 * Every item edit flows through the canonical operation endpoint
 * (`submitBoardOps`: idempotent, op-logged, realtime-emitting, offline
 * outbox as the no-network path). The legacy per-item REST routes
 * (POST/DELETE/PATCH /moodboards/:id/items…) wrote no op-log row and
 * emitted no realtime event, so collaborators never saw editor edits and
 * the conflict-catch-up primitives missed them — add/delete/reorder now
 * carry the same op vocabulary the undo/redo and conflict-resolution
 * paths already use (item.add / item.remove / item.reorder).
 *
 * The optimistic mirror follows the position/theme grammar: the canvas
 * updates immediately, the sync status machine reports the outcome, and a
 * non-persisted outcome reconciles the optimistic state against server
 * truth so the canvas never claims an edit the server did not accept.
 */
import { useCallback, useRef, useState } from 'react';

import { useHaptic } from '../../hooks/useHaptic';
import { useToast } from '../../context/ToastContext';
import { isDbAvailable } from '../../storage/db';
import { clearMoodboardOutboxForBoard } from '../../storage/moodboardOutbox';
import { createStableId } from '../../utils/createStableId';
import { namespaceT } from '../../i18n/i18n';
import {
  deleteMoodboard,
  publishMoodboardAsPoster,
  type Moodboard,
  type MoodboardItem,
  type MoodboardItemPosition,
  type MoodboardOperationType } from '../../services/moodboardApi';
import type {
  MoodboardImportCommitResult,
  MoodboardMediaCommitInput } from '../../services/moodboardImportService';
import type { LookApiItem } from '../../services/looksApi';
import { itemAddPayload, type MoodboardQueuedOp } from './moodboardHistory';
import type { SubmitBoardOpsOutcome, useMoodboardBoard } from './useMoodboardBoard';
import type { useMoodboardSelection } from './useMoodboardSelection';

interface UseMoodboardMutationsArgs {
  board: ReturnType<typeof useMoodboardBoard>;
  selection: ReturnType<typeof useMoodboardSelection>;
}

/** The editable board metadata a settings draft carries. Seeded from the
 *  board's server state when the sheet opens — `isPublic` mirrors the
 *  board's real `visibility` ('public' ⇄ true), never a local default. */
export interface BoardSettingsDraft {
  title: string;
  description: string;
  isPublic: boolean;
}

export function useMoodboardMutations({ board, selection }: UseMoodboardMutationsArgs) {
  const haptic = useHaptic();
  const { show } = useToast();

  const {
    moodboard,
    canEdit,
    isOwner,
    setMoodboard,
    setSyncStatus,
    setConflictDetail,
    setActiveThemeId,
    boardRevisionRef,
    submitBoardOps,
    loadAll,
    reconcileBoard } = board;
  const {
    selectedItemIds,
    setSelectedItemIds,
    setSelectedItemId,
    setMultiSelectMode } = selection;

  // ── Publication state ──
  const [publishing, setPublishing] = useState(false);

  const handlePositionCommit = useCallback(
    async (id: string, position: MoodboardItemPosition): Promise<SubmitBoardOpsOutcome> => {
      if (!moodboard) return 'failed';
      if (!canEdit) return 'forbidden';
      // Optimistic local update — the user sees the item move immediately.
      setMoodboard((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((it) =>
                it.id === id ? { ...it, position } : it,
              ),
              updatedAt: new Date().toISOString() }
          : prev,
      );
      // Submit through the canonical op path — the durable outbox + drain
      // when a local DB exists (offline-safe), sequential online submit
      // otherwise. The discriminated outcome lets the history layer record
      // the inverse ONLY on applied/queued: a transform that never
      // persisted no longer lands on the undo stack claiming an applied
      // edit (P2). A non-applied outcome already surfaced honestly through
      // the sync status machine inside submitBoardOps.
      return submitBoardOps([{
        operationId: createStableId('pos'),
        operation: 'item.transform',
        payload: {
          itemId: id,
          positionX: position.x,
          positionY: position.y,
          rotation: position.rotation,
          scale: position.scale } }]);
    },
    [moodboard, canEdit, setMoodboard, submitBoardOps],
  );

  // ── Canvas-write outcome rule (shared by add/delete/reorder) ──
  // 'applied'/'queued' keep the optimistic mirror — the op carried exactly
  // what the mirror shows, or the intent is durable in the outbox and will
  // land. 'conflict' and 'unreconciled' were already reconciled inside
  // submitBoardOps (the conflict compare sheet owns a conflict; the sync
  // overlay flags an unreconciled drain). 'forbidden'/'failed' left the
  // mirror unverified — the canonical board is re-fetched so the canvas
  // never keeps claiming an edit the server did not accept.
  const resolveCanvasWrite = useCallback(
    async (outcome: SubmitBoardOpsOutcome): Promise<SubmitBoardOpsOutcome> => {
      if (outcome === 'forbidden' || outcome === 'failed') {
        await reconcileBoard();
      }
      return outcome;
    },
    [reconcileBoard],
  );

  /** Place an item optimistically and submit its `item.add` op. Shared by
   *  the listing-picker and look-pin adds: the optimistic item carries the
   *  client-minted id the op payload also carries, so the server inserts
   *  the row under that id and the canvas, the op log and the undo inverse
   *  all name the same item. The op's server-side source resolution
   *  (resolveItemSource) re-verifies the listing/look — the payload's
   *  display fields are hints, never trusted values. */
  const placeItem = useCallback(
    async (item: MoodboardItem): Promise<MoodboardItem | null> => {
      if (!moodboard || !canEdit) return null;
      // Optimistic mirror — the item appears on the canvas immediately.
      setMoodboard((prev) =>
        prev
          ? { ...prev, items: [...prev.items, item], updatedAt: new Date().toISOString() }
          : prev,
      );
      const outcome = await submitBoardOps([{
        operationId: createStableId('add'),
        operation: 'item.add',
        payload: itemAddPayload(item),
      }]);
      const resolved = await resolveCanvasWrite(outcome);
      if (resolved === 'applied' || resolved === 'queued') {
        setSelectedItemId(item.id);
        // Returned so the history layer can record the inverse (remove).
        return item;
      }
      return null;
    },
    [moodboard, canEdit, setMoodboard, submitBoardOps, resolveCanvasWrite, setSelectedItemId],
  );

  const handleAddItem = useCallback(
    async (source: MoodboardItem): Promise<MoodboardItem | null> => {
      if (!moodboard || !canEdit) return null;
      haptic.light();
      // The picker item is server-resolved display data; the board item is
      // the same data under a fresh id, placed at the canvas centre — the
      // position the REST add's schema default used.
      const item: MoodboardItem = {
        ...source,
        id: createStableId('item'),
        position: { x: 0.5, y: 0.5, scale: 1, rotation: 0 },
        addedAt: new Date().toISOString(),
        revision: 0,
      };
      return placeItem(item);
    },
    [moodboard, canEdit, haptic, placeItem],
  );

  /** Add a published look (picker Looks tab) as a board item. The look's
   *  display fields seed the optimistic tile; the server re-resolves the
   *  source through the same verified path as every item.add. */
  const handleAddLookItem = useCallback(
    async (look: LookApiItem): Promise<MoodboardItem | null> => {
      if (!moodboard || !canEdit) return null;
      haptic.light();
      const aspectRatio = look.coverAspectRatio
        ?? (look.mediaWidth && look.mediaHeight && look.mediaHeight > 0
          ? look.mediaWidth / look.mediaHeight
          : 1);
      const item: MoodboardItem = {
        id: createStableId('item'),
        sourceType: 'look',
        listingId: '',
        sourceLookId: look.id,
        mediaAssetId: null,
        // Video looks serve m3u8 in mediaUrl — the poster frame is the tile.
        imageUri: look.posterUrl ?? look.mediaUrl,
        videoUri: look.mediaType === 'video' ? look.mediaUrl : '',
        mediaType: look.mediaType ?? 'image',
        title: look.title,
        caption: '',
        price: 0,
        aspectRatio,
        position: { x: 0.5, y: 0.5, scale: 1, rotation: 0 },
        addedAt: new Date().toISOString(),
        isDemo: false,
        revision: 0,
      };
      return placeItem(item);
    },
    [moodboard, canEdit, haptic, placeItem],
  );

  /** Commit one finalized device-media upload as an `item.add` op — the
   *  import pipeline's add step (wave 95). Before this the Photos tab added
   *  through the legacy REST route: no op-log row, no realtime event, no
   *  offline queue. The op carries the finalized receipt id as its verified
   *  source key (the endpoint re-verifies it through the same resolveItemSource
   *  trust boundary the REST route used, and auto-sets a coverless board's
   *  cover exactly like POST /items did); the display fields are hints, never
   *  trusted values. Returns the placed item with its applied/queued outcome
   *  so the tray can state queued intent honestly, or null when the add did
   *  not persist (resolveCanvasWrite already reconciled the mirror). */
  const handleAddImportedMedia = useCallback(
    async (
      input: MoodboardMediaCommitInput,
    ): Promise<MoodboardImportCommitResult | null> => {
      if (!moodboard || !canEdit) return null;
      // Mint the item id HERE — the op payload and the optimistic tile carry
      // the same id, so the canvas, the op log and the undo inverse all name
      // the same item (the placeItem rule).
      const id = createStableId('item');
      const item: MoodboardItem = {
        id,
        sourceType: 'media',
        listingId: '',
        sourceLookId: null,
        mediaAssetId: null,
        // The finalized public URL — the same URL the server resolves from
        // the receipt, so the optimistic tile and the reconciled row match.
        imageUri: input.publicUrl,
        videoUri: input.mediaType === 'video' ? input.publicUrl : '',
        mediaType: input.mediaType,
        title: input.title ?? '',
        caption: '',
        price: 0,
        aspectRatio: input.aspectRatio ?? 1,
        position: { x: 0.5, y: 0.5, scale: 1, rotation: 0 },
        addedAt: new Date().toISOString(),
        isDemo: false,
        revision: 0,
      };
      setMoodboard((prev) =>
        prev
          ? { ...prev, items: [...prev.items, item], updatedAt: new Date().toISOString() }
          : prev,
      );
      const outcome = await submitBoardOps([{
        operationId: createStableId('add'),
        operation: 'item.add',
        payload: {
          itemId: id,
          mediaFinalizationId: input.finalizationId,
          mediaUrl: input.publicUrl,
          mediaType: input.mediaType,
          title: input.title ?? '',
          caption: '',
          priceGbp: 0,
          ...(input.aspectRatio != null ? { aspectRatio: input.aspectRatio } : {}),
          positionX: 0.5,
          positionY: 0.5,
          rotation: 0,
          scale: 1 } }]);
      const resolved = await resolveCanvasWrite(outcome);
      if (resolved === 'applied' || resolved === 'queued') {
        return { item, outcome: resolved };
      }
      return null;
    },
    [moodboard, canEdit, setMoodboard, submitBoardOps, resolveCanvasWrite],
  );

  const handleDeleteItem = useCallback(
    async (id: string): Promise<SubmitBoardOpsOutcome> => {
      if (!moodboard) return 'failed';
      if (!canEdit) return 'forbidden';
      haptic.warning();
      setSelectedItemId(null);
      // Optimistic mirror — the item leaves the canvas immediately.
      setMoodboard((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.filter((it) => it.id !== id),
              updatedAt: new Date().toISOString(),
            }
          : prev,
      );
      const outcome = await submitBoardOps([{
        operationId: createStableId('remove'),
        operation: 'item.remove',
        payload: { itemId: id },
      }]);
      return resolveCanvasWrite(outcome);
    },
    [moodboard, canEdit, haptic, setSelectedItemId, setMoodboard, submitBoardOps, resolveCanvasWrite],
  );

  const handleReorder = useCallback(
    async (id: string, direction: 'front' | 'back'): Promise<SubmitBoardOpsOutcome> => {
      if (!moodboard) return 'failed';
      if (!canEdit) return 'forbidden';
      haptic.selection();
      // Optimistic mirror — front moves the item to the top of the layer
      // stack (end of the back→front array), back to the bottom, mirroring
      // the server's sort_order arithmetic.
      setMoodboard((prev) => {
        if (!prev) return prev;
        const moved = prev.items.filter((it) => it.id === id);
        if (!moved.length) return prev;
        const others = prev.items.filter((it) => it.id !== id);
        const items = direction === 'front' ? [...others, ...moved] : [...moved, ...others];
        return { ...prev, items, updatedAt: new Date().toISOString() };
      });
      const outcome = await submitBoardOps([{
        operationId: createStableId('reorder'),
        operation: 'item.reorder',
        payload: { itemId: id, direction },
      }]);
      return resolveCanvasWrite(outcome);
    },
    [moodboard, canEdit, haptic, setMoodboard, submitBoardOps, resolveCanvasWrite],
  );

  const handleDeleteSelected = useCallback(
    async (): Promise<SubmitBoardOpsOutcome> => {
      if (!moodboard) return 'failed';
      if (!canEdit) return 'forbidden';
      if (selectedItemIds.size === 0) return 'applied';
      haptic.warning();
      const ids = Array.from(selectedItemIds);
      setMultiSelectMode(false);
      setSelectedItemIds(new Set());
      // Optimistic mirror — the selection leaves the canvas as one batch.
      setMoodboard((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.filter((it) => !selectedItemIds.has(it.id)),
              updatedAt: new Date().toISOString(),
            }
          : prev,
      );
      // ONE batch: the outbox enqueues every remove in a single SQLite
      // transaction; the online path submits sequentially and stops at the
      // first conflict, which reconciles against server truth — a partially
      // applied batch can no longer leave the canvas claiming items the
      // server no longer has.
      const outcome = await submitBoardOps(
        ids.map((id): MoodboardQueuedOp => ({
          operationId: createStableId('remove'),
          operation: 'item.remove',
          payload: { itemId: id },
        })),
      );
      return resolveCanvasWrite(outcome);
    },
    [moodboard, canEdit, haptic, selectedItemIds, setMultiSelectMode, setSelectedItemIds, setMoodboard, submitBoardOps, resolveCanvasWrite],
  );

  const handleBringAllToFront = useCallback(
    async (): Promise<SubmitBoardOpsOutcome> => {
      if (!moodboard) return 'failed';
      if (!canEdit) return 'forbidden';
      if (selectedItemIds.size === 0) return 'applied';
      haptic.selection();
      // Preserve relative layer order: bring to front in back→front (array)
      // order, so the batch of front-moves lands the selection at the top
      // in its original internal order.
      const ids = moodboard.items
        .map((it) => it.id)
        .filter((id) => selectedItemIds.has(id));
      setMoodboard((prev) => {
        if (!prev) return prev;
        const selected = prev.items.filter((it) => selectedItemIds.has(it.id));
        const rest = prev.items.filter((it) => !selectedItemIds.has(it.id));
        return { ...prev, items: [...rest, ...selected], updatedAt: new Date().toISOString() };
      });
      const outcome = await submitBoardOps(
        ids.map((id): MoodboardQueuedOp => ({
          operationId: createStableId('reorder'),
          operation: 'item.reorder',
          payload: { itemId: id, direction: 'front' },
        })),
      );
      return resolveCanvasWrite(outcome);
    },
    [moodboard, canEdit, haptic, selectedItemIds, setMoodboard, submitBoardOps, resolveCanvasWrite],
  );

  const handleThemeChange = useCallback(
    async (themeId: string): Promise<SubmitBoardOpsOutcome> => {
      if (!moodboard) return 'failed';
      if (!isOwner) return 'forbidden';
      haptic.selection();
      setActiveThemeId(themeId);
      // Optimistic local update — the user sees the theme change immediately.
      setMoodboard((prev) =>
        prev ? { ...prev, theme: themeId, updatedAt: new Date().toISOString() } : prev,
      );
      // Same canonical op path as position commits — the outcome is awaited
      // so the history layer only records an undoable inverse when the
      // theme change actually persisted or is durably queued (P2).
      return submitBoardOps([{
        operationId: createStableId('theme'),
        operation: 'board.theme',
        payload: { theme: themeId } }]);
    },
    [haptic, moodboard, isOwner, setActiveThemeId, setMoodboard, submitBoardOps],
  );

  // ── "Keep my version" — re-apply the preserved local snapshot via ops ──
  // Honest resolution: the snapshot is diffed against the current (server)
  // board and the difference is pushed through the same operation endpoint —
  // via the durable outbox when available so it also survives offline. The
  // canonical board is then re-fetched and the outcome is reported through
  // the sync status machine. Nothing here fabricates persistence.
  const handleKeepLocalVersion = useCallback(
    async (snapshot: Moodboard | null) => {
      if (!moodboard || !snapshot || !canEdit) {
        setSyncStatus('idle');
        setConflictDetail(null);
        return;
      }
      // The re-application supersedes anything still queued for this board.
      if (isDbAvailable()) {
        try {
          await clearMoodboardOutboxForBoard(moodboard.id);
        } catch {
          // Proceed — stale rows would re-conflict, but the ops below are
          // the user's explicit resolution and should still be attempted.
        }
      }

      const serverItems = new Map(moodboard.items.map((it) => [it.id, it]));
      const snapshotIds = new Set(snapshot.items.map((it) => it.id));
      const baseRev = boardRevisionRef.current;
      const ops: {
        operationId: string;
        operation: MoodboardOperationType;
        payload: Record<string, unknown> }[] = [];

      // Items the server has that the local version does not → remove.
      for (const it of moodboard.items) {
        if (!snapshotIds.has(it.id)) {
          ops.push({
            operationId: createStableId('keep-remove'),
            operation: 'item.remove',
            payload: { itemId: it.id } });
        }
      }
      // Local items missing on the server → re-add at the same id; items
      // present on both but moved → transform to the local position.
      for (const it of snapshot.items) {
        const serverItem = serverItems.get(it.id);
        if (!serverItem) {
          ops.push({
            operationId: createStableId('keep-add'),
            operation: 'item.add',
            payload: {
              itemId: it.id,
              ...(it.listingId ? { listingId: it.listingId } : {}),
              ...(it.sourceLookId ? { lookId: it.sourceLookId } : {}),
              ...(it.mediaAssetId ? { mediaAssetId: it.mediaAssetId } : {}),
              ...(it.imageUri ? { mediaUrl: it.imageUri } : {}),
              mediaType: it.mediaType,
              title: it.title,
              caption: it.caption,
              priceGbp: it.price,
              aspectRatio: it.aspectRatio,
              positionX: it.position.x,
              positionY: it.position.y,
              rotation: it.position.rotation,
              scale: it.position.scale } });
        } else if (
          serverItem.position.x !== it.position.x ||
          serverItem.position.y !== it.position.y ||
          serverItem.position.rotation !== it.position.rotation ||
          serverItem.position.scale !== it.position.scale
        ) {
          ops.push({
            operationId: createStableId('keep-transform'),
            operation: 'item.transform',
            payload: {
              itemId: it.id,
              positionX: it.position.x,
              positionY: it.position.y,
              rotation: it.position.rotation,
              scale: it.position.scale } });
        }
      }
      if (snapshot.theme !== moodboard.theme) {
        ops.push({
          operationId: createStableId('keep-theme'),
          operation: 'board.theme',
          payload: { theme: snapshot.theme } });
      }

      // Optimistic: show the local version while the ops persist.
      setMoodboard(snapshot);
      setActiveThemeId(snapshot.theme);
      setConflictDetail(null);

      // Push through the shared op-submission path — outbox + drain when a
      // local DB exists (offline-safe), sequential online submit otherwise.
      // `baseRev` is passed explicitly because the optimistic setMoodboard
      // above can regress boardRevisionRef.
      await submitBoardOps(ops, baseRev);
    },
    [moodboard, canEdit, haptic, submitBoardOps, setMoodboard, setActiveThemeId, setSyncStatus, setConflictDetail, boardRevisionRef],
  );

  // ── "Keep server version" — discard queued local intent, re-fetch ──
  const handleKeepServerVersion = useCallback(
    async () => {
      if (!canEdit) return;
      setSyncStatus('idle');
      setConflictDetail(null);
      // Drop not-yet-applied ops for this board — the user chose the server
      // version, so queued local edits must not re-apply on the next drain.
      if (moodboard && isDbAvailable()) {
        try {
          await clearMoodboardOutboxForBoard(moodboard.id);
        } catch {
          // Still re-fetch — the board below is already the server version.
        }
      }
      await loadAll();
    },
    [canEdit, moodboard, loadAll, setSyncStatus, setConflictDetail],
  );

  // ── Board settings — name, description, visibility ──
  // One atomic `board.update` op carrying ONLY the fields the user changed:
  // the endpoint applies a subset in a single revision bump and rejects an
  // empty payload, so an unchanged save submits nothing and claims nothing.
  // The sheet's draft is seeded from the board's server truth, so the diff
  // against it IS the user's edit — never a fabricated default. The
  // optimistic update mirrors the edit until the op response lands; a
  // conflict reconcile replaces it with canonical server state. Offline,
  // the op queues through the same durable outbox as every other edit.
  const handleBoardSettingsSave = useCallback(
    async (draft: BoardSettingsDraft): Promise<SubmitBoardOpsOutcome> => {
      if (!moodboard) return 'failed';
      if (!canEdit) return 'forbidden';
      const payload: Record<string, unknown> = {};
      const nextTitle = draft.title.trim();
      if (nextTitle && nextTitle !== moodboard.title) payload.title = nextTitle;
      const nextDescription = draft.description.trim();
      if (nextDescription !== (moodboard.description ?? '').trim()) {
        payload.description = nextDescription;
      }
      const nextVisibility = draft.isPublic ? 'public' : 'private';
      if (nextVisibility !== (moodboard.isPublic ? 'public' : 'private')) {
        payload.visibility = nextVisibility;
      }
      if (Object.keys(payload).length === 0) return 'applied';
      haptic.medium();
      setMoodboard((prev) =>
        prev
          ? {
              ...prev,
              title: typeof payload.title === 'string' ? payload.title : prev.title,
              description:
                typeof payload.description === 'string' ? payload.description : prev.description,
              isPublic:
                typeof payload.visibility === 'string'
                  ? payload.visibility === 'public'
                  : prev.isPublic,
              updatedAt: new Date().toISOString(),
            }
          : prev,
      );
      return submitBoardOps([{
        operationId: createStableId('settings'),
        operation: 'board.update',
        payload,
      }]);
    },
    [moodboard, canEdit, haptic, setMoodboard, submitBoardOps],
  );

  // ── Publish the moodboard as a poster to the user's feed ──
  // Idempotent creation (wave 87). The publish intent carries a client-minted
  // key from the moment the user confirms until a definitive outcome: a retry
  // after a dropped response reuses the key, so the server replays the
  // original publish instead of minting a duplicate poster. The key is held
  // through an unresolved outcome — network ambiguity, or the offline
  // hand-off where the queue owns the intent — and cleared on a definitive
  // one (success, or a rejection the server answered before rolling back).
  // A later publish is a new intent with a new key.
  const publishIntentKeyRef = useRef<string | null>(null);
  const handlePublishAsPoster = useCallback(async () => {
    // Publish feedback comes from the `moodboard` namespace — the same catalogue
    // the editor surfaces use. Resolved per use, so it follows the active language.
    const t = namespaceT('moodboard');
    if (!moodboard || !canEdit) return;
    haptic.medium();
    setPublishing(true);
    if (!publishIntentKeyRef.current) {
      publishIntentKeyRef.current = createStableId('pub');
    }
    const publishKey = publishIntentKeyRef.current;
    try {
      await publishMoodboardAsPoster(moodboard.id, { publishKey });
      // Definitive success — the intent is done; a future publish is new.
      publishIntentKeyRef.current = null;
      haptic.success();
      show(t('hooks.published'), 'success');
    } catch (error) {
      haptic.error();
      const details = (error as { details?: { status?: string; error?: string } } | null)?.details;
      const status = (error as { status?: number } | null)?.status;
      if (details?.status === 'queued') {
        // Offline hand-off: the intent is durably queued WITH this key and
        // submits on reconnect — not a failure, not yet a success. The key
        // stays held so a re-tap cannot queue a second, competing publish.
        show(t('hooks.publishQueued'), 'info');
      } else if (status === undefined) {
        // Unresolved outcome — the request may have committed before the
        // response was lost. Keep the key; the next tap retries safely
        // instead of duplicating the poster (§37.7: unknown is not success).
        show(t('hooks.publishUnconfirmed'), 'error');
      } else {
        // Definitive rejection — the server answered (and this route rolls
        // back before answering an error), so the intent failed. Clear the
        // key; surface the server's own reason when it carries one.
        publishIntentKeyRef.current = null;
        const serverMessage = details?.error;
        show(
          typeof serverMessage === 'string' && serverMessage.trim()
            ? serverMessage
            : t('hooks.publishFailed'),
          'error',
        );
      }
    } finally {
      setPublishing(false);
    }
  }, [moodboard, canEdit, haptic, show]);

  // ── Delete (trash) the board ──
  // Owner-only soft delete: the board leaves every list and becomes
  // restorable from the trash — it is never hard-deleted here. The backend
  // retires the board's published story in the same transaction (a story
  // backed by a trashed board renders an error frame for every viewer);
  // restoring the board does not resurrect that story — republishing is the
  // path back. Returns whether the trash move landed so the caller can
  // navigate; the failure is stated here, honestly.
  const handleDeleteBoard = useCallback(async (): Promise<boolean> => {
    if (!moodboard || !isOwner) return false;
    haptic.warning();
    try {
      await deleteMoodboard(moodboard.id);
      return true;
    } catch {
      haptic.error();
      show(namespaceT('moodboard')('hooks.deleteBoardFailed'), 'error');
      return false;
    }
  }, [moodboard, isOwner, haptic, show]);

  return {
    publishing,
    handlePositionCommit,
    handleAddItem,
    handleAddLookItem,
    handleAddImportedMedia,
    handleDeleteItem,
    handleReorder,
    handleDeleteSelected,
    handleBringAllToFront,
    handleThemeChange,
    handleBoardSettingsSave,
    handleKeepLocalVersion,
    handleKeepServerVersion,
    handlePublishAsPoster,
    handleDeleteBoard };
}
