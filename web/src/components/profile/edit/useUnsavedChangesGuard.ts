'use client';

/**
 * useUnsavedChangesGuard — the /profile/edit dirty guard: intercepts
 * every in-page exit while the form has unsaved edits, warns instead of
 * confirming while a save or upload is in flight (mobile parity), and
 * arms the browser's own beforeunload confirm for hard navigation. A
 * confirmed discard rolls back the staged media and runs the pending
 * navigation.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useToast } from '@/components/ui/Toast';

interface UnsavedChangesGuard {
  /** Wraps an exit — confirms first when the form is dirty. */
  attemptLeave: (go: () => void) => void;
  /** Straight onto UnsavedChangesSheet. */
  sheetProps: {
    open: boolean;
    onStay: () => void;
    onDiscard: () => void;
  };
}

export function useUnsavedChangesGuard({
  saving,
  uploading,
  hasChanges,
  onDiscard,
}: {
  /** Save in flight — exits warn instead of confirming. */
  saving: boolean;
  /** Media upload in flight — exits warn instead of confirming. */
  uploading: boolean;
  /** Unsaved edits exist — exits confirm before leaving. */
  hasChanges: boolean;
  /** Staged edits to roll back on a confirmed discard. */
  onDiscard: () => void;
}): UnsavedChangesGuard {
  const toast = useToast();
  const [discardOpen, setDiscardOpen] = useState(false);
  const pendingNavRef = useRef<(() => void) | null>(null);

  const attemptLeave = useCallback(
    (go: () => void) => {
      if (saving || uploading) {
        toast.show('Wait for your profile to finish saving.', 'info');
        return;
      }
      if (hasChanges) {
        pendingNavRef.current = go;
        setDiscardOpen(true);
        return;
      }
      go();
    },
    [saving, uploading, hasChanges, toast],
  );

  // Hard navigation (tab close / reload) — the browser's own confirm.
  const dirty = hasChanges || saving;
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  return {
    attemptLeave,
    sheetProps: {
      open: discardOpen,
      onStay: () => {
        setDiscardOpen(false);
        pendingNavRef.current = null;
      },
      onDiscard: () => {
        setDiscardOpen(false);
        onDiscard();
        const go = pendingNavRef.current;
        pendingNavRef.current = null;
        go?.();
      },
    },
  };
}
