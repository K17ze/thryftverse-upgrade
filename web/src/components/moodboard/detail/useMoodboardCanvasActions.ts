import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import * as social from '@/lib/api/services/social';
import type { MoodboardItemPosition } from '@/lib/data/fixtures-content';
import type { MoodboardCanvasObject } from '../moodboardCanvasModel';
import { sessionEpoch } from '@/lib/session/identityEpoch';

interface CanvasOperation {
  scope: string;
  label: string;
  write: () => Promise<void>;
  confirm: (board: social.MoodboardDetailApi) => boolean;
  onConfirmed?: () => void;
  onPartial?: (board: social.MoodboardDetailApi) => { label: string; retry: () => void } | void;
}

export function useMoodboardCanvasActions({ boardId, viewerId, objects, show }: {
  boardId: string;
  viewerId?: string;
  objects: MoodboardCanvasObject[];
  show: (message: string, tone?: 'info' | 'success' | 'error',
    action?: { label: string; onPress: () => void }) => void;
}) {
  const queryClient = useQueryClient();
  const epoch = sessionEpoch();
  const scope = `${boardId}:${viewerId ?? ''}:${epoch}`;
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const isCurrent = (operationScope: string) => currentScope.current === operationScope && sessionEpoch() === epoch;
  const assertCurrent = () => {
    if (!isCurrent(scope)) throw new DOMException('The account or board changed', 'AbortError');
  };
  const inFlight = useRef(false);
  const [pendingScope, setPendingScope] = useState<string | null>(null);
  const [unconfirmed, setUnconfirmed] = useState<CanvasOperation | null>(null);
  const [failure, setFailure] = useState<{ scope: string; label: string; retry?: () => void } | null>(null);
  const outcome = unconfirmed?.scope === scope ? unconfirmed : null;
  const pending = pendingScope === scope;

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['moodboard', boardId] }, { throwOnError: true }),
      queryClient.invalidateQueries({ queryKey: ['moodboards'] }),
      queryClient.invalidateQueries({ queryKey: ['moodboard-membership'] }),
      queryClient.invalidateQueries({ queryKey: ['moodboard-versions', boardId] }),
      queryClient.invalidateQueries({ queryKey: ['home', 'member-edits'] }),
      queryClient.invalidateQueries({ queryKey: ['explore', 'moodboards', 'band'] }),
      queryClient.invalidateQueries({ queryKey: ['related-moodboards'] }),
    ]);
  };

  const check = async (operation: CanvasOperation) => {
    try {
      const board = await social.fetchMoodboard(boardId);
      if (!isCurrent(operation.scope)) return;
      if (!board) throw new Error('Board unavailable');
      await refresh();
      if (!isCurrent(operation.scope)) return;
      setUnconfirmed(null);
      if (operation.confirm(board)) {
        setFailure(null);
        operation.onConfirmed?.();
      } else {
        const partial = operation.onPartial?.(board);
        setFailure({ scope, label: `${operation.label} was not confirmed. The board has been refreshed.`, ...(partial || {}) });
      }
    } catch {
      if (isCurrent(operation.scope)) setUnconfirmed(operation);
    }
  };

  const run = async (operation: CanvasOperation) => {
    if (inFlight.current || outcome || !isCurrent(operation.scope)) return;
    inFlight.current = true;
    setPendingScope(scope);
    setFailure(null);
    try {
      await operation.write();
      if (!isCurrent(operation.scope)) return;
      await refresh();
      if (!isCurrent(operation.scope)) return;
      operation.onConfirmed?.();
    } catch {
      // A missing acknowledgement may follow a committed write. Read the
      // exact row before allowing another mutation or claiming an outcome.
      if (isCurrent(operation.scope)) {
        setUnconfirmed(operation);
        await check(operation);
      }
    } finally {
      inFlight.current = false;
      if (isCurrent(operation.scope)) setPendingScope(null);
    }
  };

  const resolveRows = (ids: string[]) => [...new Set(ids.filter((id) => objects.some((object) => object.id === id)))];

  const restore = (rowIds: string[]) => run({
    scope, label: 'Restoration',
    write: async () => {
      for (const rowId of rowIds) { assertCurrent(); await social.restoreMoodboardItem(boardId, rowId); }
    },
    confirm: (board) => rowIds.every((id) => board.items.some((item) => item.id === id)),
    onConfirmed: () => show(rowIds.length === 1 ? 'Item restored' : 'Items restored', 'success'),
    onPartial: (board) => {
      const missing = rowIds.filter((id) => !board.items.some((item) => item.id === id));
      return {
        label: `Restored ${rowIds.length - missing.length} of ${rowIds.length} items. Retry to restore the remaining items.`,
        retry: () => { void restore(missing); },
      };
    },
  });

  const remove = (ids: string[]) => {
    const rowIds = resolveRows(ids);
    if (!rowIds.length) return;
    void run({
      scope, label: 'Removal',
      write: async () => {
        for (const rowId of rowIds) { assertCurrent(); await social.removeMoodboardItem(boardId, rowId); }
      },
      confirm: (board) => rowIds.every((id) => !board.items.some((item) => item.id === id)),
      onConfirmed: () => show(`Removed ${rowIds.length} ${rowIds.length === 1 ? 'item' : 'items'}`, 'info', {
        label: 'Undo', onPress: () => { void restore(rowIds); },
      }),
      onPartial: (board) => {
        const removed = rowIds.filter((id) => !board.items.some((item) => item.id === id));
        if (removed.length) show(`Removed ${removed.length} of ${rowIds.length} items. The others remain on the board.`, 'info', {
          label: 'Undo', onPress: () => { void restore(removed); },
        });
      },
    });
  };

  const position = (id: string, value: MoodboardItemPosition) => {
    if (!objects.some((object) => object.id === id)) return;
    void run({
      scope, label: 'Placement',
      write: () => social.setMoodboardItemPosition(boardId, id, {
        positionX: value.x, positionY: value.y, scale: value.scale, rotation: value.rotation,
      }),
      confirm: (board) => {
        const saved = board.items.find((item) => item.id === id)?.position;
        return Boolean(saved && (['x', 'y', 'scale', 'rotation'] as const)
          .every((key) => Math.abs(saved[key] - value[key]) < 0.0001));
      },
    });
  };

  const layer = (id: string, direction: 'front' | 'back') => {
    if (!objects.some((object) => object.id === id)) return;
    void run({
      scope, label: 'Layer change',
      write: () => social.reorderMoodboardItem(boardId, id, direction),
      confirm: (board) => (direction === 'front' ? board.items.at(-1) : board.items[0])?.id === id,
    });
  };

  return {
    remove, position, layer,
    disabled: pending || Boolean(outcome),
    pending,
    unconfirmed: Boolean(outcome),
    status: pending ? 'Saving board…' : outcome ? 'This edit could not be confirmed. Check the result before editing again.'
      : failure?.scope === scope ? failure.label : '',
    retryFailure: failure?.scope === scope ? failure.retry : undefined,
    checkResult: async () => {
      if (!outcome || inFlight.current) return;
      inFlight.current = true;
      setPendingScope(scope);
      try { await check(outcome); }
      finally {
        inFlight.current = false;
        if (currentScope.current === outcome.scope) setPendingScope(null);
      }
    },
  };
}
