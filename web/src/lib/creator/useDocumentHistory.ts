"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { DocumentHistoryStack, changedFieldSignature } from "./documentHistory";

export interface DocumentHistoryState<T> {
  document: T;
  /** Drop-in replacement for the useState setter — every existing call
   *  site (including child editors) records an undo step automatically. */
  setDocument: Dispatch<SetStateAction<T>>;
  /** Authoritative baseline swap (server save canonicalisation, conflict
   *  reload, source refresh) — clears both stacks; never undoable. */
  replaceDocument: (next: T) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
}

export function useDocumentHistory<T>(initial: T): DocumentHistoryState<T> {
  const stackRef = useRef<DocumentHistoryStack<T> | null>(null);
  if (stackRef.current === null) {
    stackRef.current = new DocumentHistoryStack<T>(initial);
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
    if (stack.push(next, { coalesceKey })) {
      setDocumentState(stack.document);
    }
  }, [stack]);

  const replaceDocument = useCallback((next: T) => {
    stack.reset(next);
    setDocumentState(next);
  }, [stack]);

  const undo = useCallback(() => {
    const restored = stack.undo();
    if (restored !== null) setDocumentState(restored);
  }, [stack]);

  const redo = useCallback(() => {
    const restored = stack.redo();
    if (restored !== null) setDocumentState(restored);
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