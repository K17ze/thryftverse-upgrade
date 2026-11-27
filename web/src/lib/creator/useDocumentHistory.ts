"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import type { Dispatch, RefObject, SetStateAction } from "react";
import {
  DocumentHistoryStack,
  changedFieldSignature,
  type HistoryRestore,
} from "./documentHistory";

export interface DocumentHistoryState<T, C = undefined> {
  document: T;
  /** Drop-in replacement for the useState setter — every existing call
   *  site (including child editors) records an undo step automatically. */
  setDocument: Dispatch<SetStateAction<T>>;
  /** Authoritative baseline swap (server save canonicalisation, conflict
   *  reload, source refresh) — clears both stacks; never undoable. */
  replaceDocument: (next: T) => void;
  /** Steps back/forward one entry. The document lands in state and the
   *  return carries the restored entry's edit context (null when it had
   *  none) so the owner can put the user back on the page/layer the edit
   *  happened on — the native HistoryRestore contract. */
  undo: () => HistoryRestore<T, C> | null;
  redo: () => HistoryRestore<T, C> | null;
  canUndo: boolean;
  canRedo: boolean;
}

export function useDocumentHistory<T, C = undefined>(
  initial: T,
  contextRef?: RefObject<C>,
): DocumentHistoryState<T, C> {
  const stackRef = useRef<DocumentHistoryStack<T, C> | null>(null);
  if (stackRef.current === null) {
    stackRef.current = new DocumentHistoryStack<T, C>(initial);
  }
  const stack = stackRef.current;
  const [document, setDocumentState] = useState<T>(initial);

  const setDocument = useCallback<Dispatch<SetStateAction<T>>>((action) => {
    const current = stack.document;
    const next = typeof action === "function"
      ? (action as (prev: T) => T)(current)
      : action;
    const paths: string[] = [];
    changedFieldSignature(current, next, "", paths);
    const coalesceKey = paths.length > 0 && paths.length <= 4
      ? paths.sort().join("|")
      : undefined;
    // The context ref is read at commit time, so every call site — including
    // child editors that only receive setDocument — records where the edit
    // happened without threading context through props.
    if (stack.push(next, { coalesceKey, context: contextRef?.current })) {
      setDocumentState(stack.document);
    }
  }, [stack, contextRef]);

  const replaceDocument = useCallback((next: T) => {
    stack.reset(next);
    setDocumentState(next);
  }, [stack]);

  const undo = useCallback(() => {
    const restored = stack.undo();
    if (restored !== null) setDocumentState(restored.document);
    return restored;
  }, [stack]);

  const redo = useCallback(() => {
    const restored = stack.redo();
    if (restored !== null) setDocumentState(restored.document);
    return restored;
  }, [stack]);

  // canUndo/canRedo must track every mutation; the document state change
  // re-renders the owner on each push/undo/redo, so reading the live stack
  // here is current by construction.
  return useMemo(() => ({
    document,
    setDocument,
    replaceDocument,
    undo,
    redo,
    canUndo: stack.canUndo,
    canRedo: stack.canRedo,
  }), [document, setDocument, replaceDocument, undo, redo, stack]);
}
