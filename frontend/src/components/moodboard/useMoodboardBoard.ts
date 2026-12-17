/**
 * useMoodboardBoard — board-state orchestration for the moodboard editor.
 *
 * Owns the canonical board state (moodboard / themes / picker items), the
 * per-operation sync status machine, the board revision ref used by the
 * idempotent operation endpoint, the realtime collaboration subscription,
 * and the presence indicator.
 *
 * Truthful UI (AGENTS.md §11): every operation flows through the real
 * moodboards API — an unknown outcome is never presented as success.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useHaptic } from '../../hooks/useHaptic';
import { namespaceT } from '../../i18n/i18n';
import { useConnectivity } from '../../hooks/useConnectivity';
import { useRealtimeEvent } from '../../platform/realtime/useRealtimeEvent';
import { useStore } from '../../store/useStore';
import { track } from '../../analytics';
import { isDbAvailable } from '../../storage/db';
import {
  drainMoodboardOutbox,
  enqueueMoodboardOperationBatch,
  getMoodboardOutboxPendingCount } from '../../storage/moodboardOutbox';
import { createStableId } from '../../utils/createStableId';
import {
  fetchMoodboardDetail,
  fetchMoodboardThemes,
  fetchPickerItems,
  createMoodboard,
  fetchMoodboardByCreationKey,
  getThemeById,
  submitMoodboardOperation,
  type Moodboard,
  type MoodboardItem,
  type MoodboardTheme,
  type MoodboardOperationResponse } from '../../services/moodboardApi';
import {
  beginMoodboardCreation,
  markMoodboardCreationResolved } from '../../services/moodboardCreationSession';
import type { MoodboardQueuedOp } from './moodboardHistory';

export const DEFAULT_THEME_ID = 'theme-linen';

// ---------------------------------------------------------------------------
// Sync status state machine
// ---------------------------------------------------------------------------
// Replaces the global `saving` boolean with an honest per-operation status.
// Position commits and theme changes flow through the operation endpoint and
// report their outcome via this state. The status appears only on transition
// (Saving → Synced → recedes; or Saving → Conflict → needs review).
export type SyncStatus =
  | 'idle'
  | 'syncing'
  | 'synced'
  | 'conflict'
  | 'error'
  | 'unknown';

export interface ConflictDetail {
  currentRevision: number;
  message: string;
}

/**
 * Discriminated outcome of a `submitBoardOps` batch — the history layer
 * only advances undo/redo stacks on 'applied' or 'queued' (durable intent).
 * 'conflict'/'forbidden'/'failed' mean the batch did not fully persist and
 * the caller must reconcile the optimistic update against server truth.
 * 'unreconciled' means the ops persisted/drained but the canonical re-fetch
 * afterwards FAILED — local state is unverified optimistic, never to be
 * presented as confirmed truth (S21-04).
 */
export type SubmitBoardOpsOutcome =
  | 'applied'
  | 'queued'
  | 'unreconciled'
  | 'conflict'
  | 'forbidden'
  | 'failed';

export function useMoodboardBoard({ moodboardId }: { moodboardId?: string }) {
  const haptic = useHaptic();
  const { isOffline } = useConnectivity();

  // ── State ──
  const [moodboard, setMoodboard] = useState<Moodboard | null>(null);
  const [themes, setThemes] = useState<MoodboardTheme[]>([]);
  const [pickerItems, setPickerItems] = useState<MoodboardItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadedScope, setLoadedScope] = useState<{ boardId: string; userId: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [conflictDetail, setConflictDetail] = useState<ConflictDetail | null>(null);
  // The local board version captured just before a server reconcile replaced
  // it — shown as "your version" in the conflict compare sheet.
  const [conflictLocalSnapshot, setConflictLocalSnapshot] = useState<Moodboard | null>(null);
  const [activeThemeId, setActiveThemeId] = useState<string>(DEFAULT_THEME_ID);

  // ── Presence indicator ──
  const [collaboratorsOnline, setCollaboratorsOnline] = useState(false);

  // ── Current user (for filtering out our own realtime events) ──
  const currentUserId = useStore((state) => state.currentUser?.id ?? '');

  // A public board can be opened by a different account without unmounting
  // this screen. Keep permission state tied to both the fetched board and the
  // identity used for that fetch; stale roles never authorize the next render.
  const currentUserIdRef = useRef(currentUserId);
  const requestedMoodboardIdRef = useRef(moodboardId);
  const loadGenerationRef = useRef(0);
  currentUserIdRef.current = currentUserId;
  requestedMoodboardIdRef.current = moodboardId;

  // Whether the current user may perform owner-level actions — the DTO now
  // carries creatorId and the viewer's membership role from the backend.
  const permissionsReady = Boolean(
    !loading && moodboard && loadedScope &&
    loadedScope.boardId === moodboard.id &&
    loadedScope.userId === currentUserId &&
    (!moodboardId || moodboard.id === moodboardId),
  );
  const viewerRole = permissionsReady ? moodboard?.viewerRole : null;
  const isOwner = Boolean(permissionsReady && moodboard && (
    moodboard.creatorId === currentUserId || viewerRole === 'owner'
  ));
  const canEdit = Boolean(isOwner || (permissionsReady && viewerRole === 'editor'));
  const canComment = Boolean(canEdit || (permissionsReady && viewerRole === 'commenter'));
  const isMember = Boolean(permissionsReady && (isOwner ||
    viewerRole === 'editor' || viewerRole === 'commenter' || viewerRole === 'viewer'));

  const activeTheme = useMemo(
    () => themes.find((t) => t.id === activeThemeId) ?? getThemeById(activeThemeId),
    [themes, activeThemeId],
  );

  // Track the current board revision for operation submissions. Updated
  // whenever moodboard state changes, so operation handlers always read the
  // latest revision without stale closure issues.
  const boardRevisionRef = useRef(0);
  useEffect(() => {
    if (moodboard) {
      boardRevisionRef.current = moodboard.revision;
    }
  }, [moodboard]);

  // The board this mount created while the route still has no moodboardId.
  // Once set, re-runs of loadAll (identity change, remote-op refetch) must
  // refresh THAT board — never mint a second "Untitled" through the create
  // branch.
  const createdMoodboardIdRef = useRef<string | null>(null);

  // ── Data loading ──
  const loadAll = useCallback(async () => {
    // Every word this hook shows belongs to the maintained `moodboard` namespace —
    // the same catalogue the moodboard components read through useAppTranslation.
    // Resolved where the copy is used, not at module scope, so it follows the
    // active language rather than the order modules happened to be imported in.
    const t = namespaceT('moodboard');
    const requestId = ++loadGenerationRef.current;
    const userIdAtStart = currentUserId;
    const isCurrentRequest = () =>
      requestId === loadGenerationRef.current &&
      currentUserIdRef.current === userIdAtStart &&
      requestedMoodboardIdRef.current === moodboardId;
    setLoadedScope(null);
    setLoading(true);
    setError(null);
    try {
      const themeList = await fetchMoodboardThemes();
      if (!isCurrentRequest()) return;
      setThemes(themeList);

      if (moodboardId) {
        const mb = await fetchMoodboardDetail(moodboardId);
        if (!isCurrentRequest()) return;
        if (!mb) {
          setError(t('hooks.notFound'));
          return;
        }
        const mayEdit = mb.creatorId === currentUserId || mb.viewerRole === 'owner' || mb.viewerRole === 'editor';
        const picker = mayEdit ? await fetchPickerItems() : [];
        if (!isCurrentRequest()) return;
        setPickerItems(picker);
        setMoodboard(mb);
        setActiveThemeId(mb.theme);
        setLoadedScope({ boardId: mb.id, userId: currentUserId });
      } else {
        // New moodboard — create immediately so the editor has a real
        // entity. Authoring-session identity (R4): the persisted creation
        // key survives retries and relaunches, and the backend dedupes on
        // (creator, key) replaying the original board — so a dropped
        // response can never mint a duplicate "Untitled" board. The key is
        // marked resolved only once a board is confirmed; an unresolved
        // outcome keeps it so the next attempt lands in the same dedupe
        // slot.
        if (createdMoodboardIdRef.current) {
          // A board was already created this mount — refresh it instead of
          // creating. If it is no longer reachable under the current
          // identity (sign-in/out mid-session), surface not-found honestly
          // rather than silently minting a second board.
          const existing = await fetchMoodboardDetail(createdMoodboardIdRef.current);
          if (!isCurrentRequest()) return;
          if (!existing) {
            setError(t('hooks.notFound'));
            return;
          }
          const picker = await fetchPickerItems();
          if (!isCurrentRequest()) return;
          setPickerItems(picker);
          setMoodboard(existing);
          setActiveThemeId(existing.theme);
          setLoadedScope({ boardId: existing.id, userId: currentUserId });
          return;
        }
        const creationKey = await beginMoodboardCreation(currentUserId || undefined);
        let mb: Moodboard | null = null;
        try {
          mb = await createMoodboard(
            t('hooks.untitled'),
            DEFAULT_THEME_ID,
            { creationKey },
          );
        } catch {
          // The create may have committed while its response was lost —
          // resolve the orphan through the creation-key lookup before
          // reporting failure.
          mb = await fetchMoodboardByCreationKey(creationKey).catch(() => null);
        }
        if (!isCurrentRequest()) return;
        if (!mb) {
          throw new Error('moodboard creation unresolved');
        }
        await markMoodboardCreationResolved(currentUserId || undefined, creationKey, mb.id);
        if (!isCurrentRequest()) return;
        const picker = await fetchPickerItems();
        if (!isCurrentRequest()) return;
        setPickerItems(picker);
        createdMoodboardIdRef.current = mb.id;
        setMoodboard(mb);
        setActiveThemeId(mb.theme);
        setLoadedScope({ boardId: mb.id, userId: currentUserId });
        track('moodboard_created', { moodboard_id: mb.id });
      }
    } catch {
      if (isCurrentRequest()) setError(t('hooks.loadError'));
    } finally {
      if (isCurrentRequest()) setLoading(false);
    }
  }, [moodboardId, currentUserId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // ── Realtime subscription — live collaboration updates ──
  const realtimeOperation = useRealtimeEvent<{
    boardId: string;
    revision: number;
    operationType: string;
    operationId: string;
    actorId: string;
  }>(moodboard ? `moodboard:${moodboard.id}` : '', 'moodboard.operation.applied');

  // Re-fetch the board when a remote operation is applied.
  useEffect(() => {
    if (!realtimeOperation || !moodboard) return;
    // Don't re-fetch for our own operations — we already applied them locally.
    if (realtimeOperation.payload.actorId === currentUserId) return;
    void loadAll();
  }, [realtimeOperation, moodboard, currentUserId, loadAll]);

  // Presence indicator — show a live dot briefly when a remote collaborator is active.
  useEffect(() => {
    if (!realtimeOperation) return;
    if (realtimeOperation.payload.actorId === currentUserId) return;
    setCollaboratorsOnline(true);
    const timer = setTimeout(() => setCollaboratorsOnline(false), 5000);
    return () => clearTimeout(timer);
  }, [realtimeOperation, currentUserId]);

  // ── Reconciliation: re-fetch the board after a conflict or unknown outcome ──
  // The server is the source of truth. When a conflict or unknown outcome
  // occurs, we re-fetch the canonical board state and update local state to
  // match. The user's unsynced work is preserved in the optimistic update
  // until the re-fetch replaces it with the server's version.
  // Returns whether the canonical re-fetch succeeded and replaced local
  // state. A failed reconcile is NOT a silent rollback: the optimistic
  // board stays on screen but is flagged 'error' (with a retry surface via
  // the sync overlay) so unverified local state is never presented as
  // applied truth (S21-04). Callers use the boolean to keep command
  // outcomes honest — e.g. flushOutbox reports 'unreconciled' instead of
  // 'applied' when the post-drain fetch fails.
  const reconcileBoard = useCallback(async (): Promise<boolean> => {
    const t = namespaceT('moodboard');
    if (!moodboard) return false;
    // Preserve the pre-reconcile local version so the compare sheet can show
    // "your version" truthfully after the server state replaces it.
    setConflictLocalSnapshot(moodboard);
    try {
      const mb = await fetchMoodboardDetail(moodboard.id);
      if (mb) {
        setMoodboard(mb);
        setActiveThemeId(mb.theme);
        boardRevisionRef.current = mb.revision;
      }
      // A null detail means the board is gone — still not reconciled.
      return mb != null;
    } catch {
      // Re-fetch failed (offline / server error) — leave the user's local
      // state intact but mark it unverified. The next successful load,
      // drain, or the sync overlay's Retry re-runs the reconcile.
      setSyncStatus('error');
      setConflictDetail({
        currentRevision: boardRevisionRef.current,
        message: t('hooks.verifyFailed') });
      return false;
    }
  }, [moodboard]);

  // ── Outbox drain — flush queued offline operations ──
  // Operations enqueued while offline sit in `mutation_outbox` until this
  // runs. After each drain the canonical board is re-fetched so the server
  // remains the source of truth; conflicts, permission failures and leftover
  // pending rows are surfaced honestly through the sync status machine —
  // 'synced' is only reported when the queue is fully drained.
  const drainingRef = useRef(false);
  const flushOutbox = useCallback(async (): Promise<SubmitBoardOpsOutcome> => {
    const t = namespaceT('moodboard');
    if (!canEdit || !moodboard) return 'forbidden';
    if (!isDbAvailable()) return 'failed';
    // Rows already enqueued are durable intent — whether we are offline or
    // another drain owns the queue right now, they will be retried.
    if (isOffline || drainingRef.current) return 'queued';
    drainingRef.current = true;
    try {
      // True when a drain reported per-row errors; whether that is terminal
      // depends on what is still pending afterwards (checked below).
      let sawErrors = false;
      // Whether the most recent post-drain canonical re-fetch succeeded. A
      // failed reconcile means pushed ops can't be verified against server
      // truth — the final outcome must not claim 'applied' (S21-04).
      let lastReconcileOk = true;
      // Whether this call actually pushed any rows. An empty-queue flush
      // (mount/reconnect effect, or a racing drain that already emptied the
      // queue) must NOT claim 'synced' — nothing was verified by this call
      // and writing 'synced' would mask a real 'error'/'conflict' flag set
      // moments earlier by a failed reconcile (S21-04).
      let pushedAny = false;
      for (;;) {
        const pending = await getMoodboardOutboxPendingCount();
        if (pending === 0) break;
        setSyncStatus('syncing');
        const result = await drainMoodboardOutbox();
        if (result.pushed > 0) pushedAny = true;
        // Re-fetch the canonical board so server state reconciles.
        lastReconcileOk = await reconcileBoard();
        if (result.conflicts > 0) {
          setSyncStatus('conflict');
          setConflictDetail({
            currentRevision: boardRevisionRef.current,
            message: t('hooks.conflictUpdated') });
          haptic.warning();
          return 'conflict';
        }
        if (result.forbidden > 0) {
          setSyncStatus('error');
          setConflictDetail({
            currentRevision: boardRevisionRef.current,
            message: t('hooks.forbidden') });
          haptic.error();
          return 'forbidden';
        }
        if (result.errors > 0) {
          sawErrors = true;
          break;
        }
        // A drain that applied nothing and failed nothing made no progress —
        // stop looping and let the pending check below report honestly.
        if (result.pushed === 0) break;
      }
      const remaining = await getMoodboardOutboxPendingCount();
      if (remaining > 0) {
        // Ops are still queued — do not claim success. They are durable and
        // will flush on the next drain, so 'queued' is the honest outcome.
        setSyncStatus('error');
        haptic.error();
        return 'queued';
      }
      if (sawErrors) {
        // Nothing left pending — every queued row was terminally rejected.
        setSyncStatus('error');
        haptic.error();
        return 'failed';
      }
      if (!lastReconcileOk) {
        // Every queued row drained, but the canonical re-fetch failed — the
        // canvas still shows unverified optimistic state. reconcileBoard
        // already flagged 'error'; report 'unreconciled' so consumers keep
        // the command recoverable rather than recording it as applied.
        haptic.error();
        return 'unreconciled';
      }
      if (!pushedAny) {
        // The queue was already empty — this call verified nothing. Leave
        // the existing sync status untouched rather than masking it.
        return 'applied';
      }
      setSyncStatus('synced');
      setTimeout(() => setSyncStatus('idle'), 1500);
      return 'applied';
    } finally {
      drainingRef.current = false;
    }
  }, [canEdit, moodboard, isOffline, reconcileBoard, haptic]);

  // Drain once a board load settles — pending rows from a previous session
  // flush without user action.
  useEffect(() => {
    if (!loading && canEdit) {
      void flushOutbox();
    }
  }, [loading, canEdit, flushOutbox]);

  // Drain again when connectivity is restored after being offline.
  const wasOfflineRef = useRef(isOffline);
  useEffect(() => {
    if (wasOfflineRef.current && !isOffline && canEdit) {
      void flushOutbox();
    }
    wasOfflineRef.current = isOffline;
  }, [isOffline, canEdit, flushOutbox]);

  // ── Handle an operation response from the server ──
  // Centralised handling for all operation outcomes. Updates the board
  // revision on success, surfaces conflicts, and never fabricates success
  // on unknown outcomes.
  const handleOperationResponse = useCallback(
    (response: MoodboardOperationResponse) => {
      const t = namespaceT('moodboard');
      if (response.outcome === 'applied' || response.outcome === 'duplicate') {
        boardRevisionRef.current = response.revision;
        setSyncStatus('synced');
        // Recede the "synced" indicator after a brief moment.
        setTimeout(() => setSyncStatus('idle'), 1500);
      } else if (response.outcome === 'conflict') {
        setSyncStatus('conflict');
        setConflictDetail({
          currentRevision: response.currentRevision,
          message: t('hooks.conflictUpdated') });
        haptic.warning();
        // Re-fetch the canonical board state.
        void reconcileBoard();
      } else if (response.outcome === 'forbidden') {
        setSyncStatus('error');
        setConflictDetail({
          currentRevision: boardRevisionRef.current,
          message: t('hooks.forbidden') });
        haptic.error();
      }
    },
    [haptic, reconcileBoard],
  );

  // ── Submit a batch of operations through the canonical write path ──
  // Single submission route for multi-op changes (conflict resolution,
  // undo/redo): when the durable outbox is available the ops are enqueued
  // with the current base revision (the drain rebases the tail after each
  // applied op) and flushed immediately — no-oping while offline so queued
  // rows flush on reconnect. Without a local DB the ops are submitted
  // online in order, advancing the base revision from each applied
  // response and stopping on conflict/forbidden.
  //
  // Returns a SubmitBoardOpsOutcome describing how far the batch got —
  // 'applied' when every op persisted AND the canonical re-fetch verified
  // it, 'queued' when the intent is durable in the outbox, 'unreconciled'
  // when the ops drained but the post-drain fetch failed (local state is
  // unverified), and 'conflict'/'forbidden'/'failed' when it did not fully
  // persist (the caller must reconcile rather than trust the optimistic
  // update). Ordering policy:
  // submissions serialize on the server board revision — a concurrent edit
  // that lands first surfaces as 'conflict' and reconciles, instead of a
  // client-side lock that could deadlock the editor.
  const submitBoardOps = useCallback(
    async (ops: MoodboardQueuedOp[], baseRev?: number): Promise<SubmitBoardOpsOutcome> => {
      if (!moodboard) return 'failed';
      if (!canEdit) return 'forbidden';
      if (ops.length === 0) {
        setSyncStatus('idle');
        return 'applied';
      }
      setSyncStatus('syncing');
      setConflictDetail(null);
      const base = baseRev ?? boardRevisionRef.current;

      if (isDbAvailable()) {
        try {
          // ONE storage transaction for the whole command (S21-04): if any
          // insert fails the batch rolls back, so a 'failed' outcome means
          // nothing is durable — no orphaned prefix can drain on reconnect
          // after history already reported the command as failed.
          await enqueueMoodboardOperationBatch(ops.map((op) => ({
            operationId: op.operationId ?? createStableId('op'),
            boardId: moodboard.id,
            operation: op.operation,
            payload: op.payload,
            baseRev: base })));
        } catch {
          // The intent never reached durable storage — report failure so
          // callers reconcile instead of trusting the optimistic update.
          setSyncStatus('error');
          haptic.error();
          return 'failed';
        }
        return flushOutbox();
      }

      let nextBaseRev = base;
      for (const op of ops) {
        try {
          const response = await submitMoodboardOperation(moodboard.id, {
            clientOperationId: op.operationId ?? createStableId('op'),
            baseRevision: nextBaseRev,
            type: op.operation,
            itemId: typeof op.payload.itemId === 'string' ? op.payload.itemId : undefined,
            payload: op.payload });
          if (response.outcome === 'applied' || response.outcome === 'duplicate') {
            nextBaseRev = response.revision;
            boardRevisionRef.current = response.revision;
          }
          handleOperationResponse(response);
          if (response.outcome === 'conflict') return 'conflict';
          if (response.outcome === 'forbidden') return 'forbidden';
        } catch {
          setSyncStatus('error');
          haptic.error();
          return 'failed';
        }
      }
      return 'applied';
    },
    [moodboard, canEdit, haptic, flushOutbox, handleOperationResponse],
  );

  return {
    moodboard,
    setMoodboard,
    themes,
    pickerItems,
    loading,
    // The identity every permission flag above was derived from. Surfaced so a
    // consumer can gate an affordance on "signed in and not the author" without
    // reading the store a second time with a possibly different value.
    currentUserId,
    permissionsReady,
    error,
    saving,
    setSaving,
    syncStatus,
    setSyncStatus,
    conflictDetail,
    setConflictDetail,
    conflictLocalSnapshot,
    activeThemeId,
    setActiveThemeId,
    activeTheme,
    collaboratorsOnline,
    isOwner,
    canEdit,
    canComment,
    isMember,
    boardRevisionRef,
    loadAll,
    reconcileBoard,
    handleOperationResponse,
    /** Push a batch of LWW ops via the outbox (or sequentially online). */
    submitBoardOps,
    /** Re-run the outbox drain + reconcile. Wired to the sync-error retry. */
    retrySync: flushOutbox };
}
