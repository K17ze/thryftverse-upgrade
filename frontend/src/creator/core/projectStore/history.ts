import type { CreatorDocument, CreatorLayer } from './composition';
import { namespaceT } from '../../../i18n/i18n';

/** false commits a discrete action; a string scopes continuous adjustment. */
export type HistoryCoalescing = boolean | string;

export function layerEditHistoryKey(pageId: string, layerId: string, updates: Partial<CreatorLayer>): string {
  return JSON.stringify([pageId, layerId, Object.keys(updates).sort(),
    updates.payload ? Object.keys(updates.payload).sort() : []]);
}

/** Where an edit happened — restored alongside the document on undo/redo. */
export interface HistoryContext {
  pageId: string | null;
  selectedLayerIds: string[];
}

export interface HistoryRestore {
  document: CreatorDocument;
  context: HistoryContext | null;
}

export interface HistoryEntry {
  document: CreatorDocument;
  label: string;
  timestamp: number;
  coalesceKey?: string;
  context?: HistoryContext;
}

/** Per-push options: explicit edit context plus the key that identifies the
    live preview this commit finalizes. */
export interface HistoryPushOptions {
  context?: HistoryContext;
  previewKey?: string;
}

const MAX_HISTORY = 50;
// Rapid same-label pushes within this window coalesce into a single undo step.
const COALESCE_WINDOW_MS = 600;

export class HistoryStack {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private coalesceBarrier = false;
  private pendingPreview: { doc: CreatorDocument; key: string } | null = null;

  constructor(initialDoc: CreatorDocument) {
    this.undoStack = [{ document: initialDoc, label: namespaceT('creator')('a11yCanvas.historyInitial'), timestamp: Date.now() }];
  }

  push(doc: CreatorDocument, label: string, coalesce: HistoryCoalescing = true, options?: HistoryPushOptions): void {
    const now = Date.now();
    // A committed action made while a live preview is on screen keeps the
    // preview as its own undoable step — undoing the commit restores the
    // preview state instead of silently reverting it too. When the commit
    // carries the same previewKey it finalizes the preview: one entry,
    // baseline → committed.
    const previousTop = this.undoStack[this.undoStack.length - 1];
    if (this.pendingPreview) {
      const preview = this.pendingPreview;
      this.pendingPreview = null;
      if (options?.previewKey !== preview.key) {
        const anchor = this.undoStack[this.undoStack.length - 1];
        if (preview.doc !== anchor.document) {
          this.undoStack.push({ document: preview.doc, label: namespaceT('creator')('a11yCanvas.historyAdjust'), timestamp: now, context: options?.context });
          if (this.undoStack.length > MAX_HISTORY) {
            this.undoStack.shift();
          }
        }
      }
      this.coalesceBarrier = true;
    }
    const top = this.undoStack[this.undoStack.length - 1];
    if (doc === top.document) {
      if (top !== previousTop) this.redoStack = [];
      return;
    }
    const coalesceKey = coalesce === false ? undefined : typeof coalesce === 'string' ? coalesce : label;
    if (coalesceKey !== undefined && !this.coalesceBarrier && top.coalesceKey === coalesceKey
      && top.label === label && top.document.id === doc.id
      && now >= top.timestamp && now - top.timestamp < COALESCE_WINDOW_MS) {
      // Coalescing updates the document in place — the entry keeps the
      // context captured when the continuous edit began.
      top.document = doc;
      top.timestamp = now;
    } else {
      this.undoStack.push({ document: doc, label, timestamp: now, coalesceKey, context: options?.context });
      if (this.undoStack.length > MAX_HISTORY) {
        this.undoStack.shift();
      }
    }
    this.redoStack = [];
    this.coalesceBarrier = false;
  }

  /** Records an uncommitted live preview so the next undo discards it
      instead of popping the last committed entry. `previewKey` identifies
      which commit finalizes this preview (e.g. the slider's property key).
      Redo is suspended until the preview is committed or discarded. */
  notePreview(doc: CreatorDocument, previewKey: string): void {
    this.pendingPreview = { doc, key: previewKey };
  }

  hasPendingPreview(): boolean {
    return this.pendingPreview !== null;
  }

  canUndo(): boolean {
    return this.undoStack.length > 1 || this.pendingPreview !== null;
  }

  canRedo(): boolean {
    return this.pendingPreview === null && this.redoStack.length > 0;
  }

  undo(): HistoryRestore | null {
    if (this.pendingPreview) {
      this.pendingPreview = null;
      this.coalesceBarrier = true;
      return { document: this.undoStack[this.undoStack.length - 1].document, context: null };
    }
    if (this.undoStack.length <= 1) return null;
    const entry = this.undoStack.pop()!;
    this.coalesceBarrier = true;
    this.redoStack.push(entry);
    return {
      document: this.undoStack[this.undoStack.length - 1].document,
      context: entry.context ?? null,
    };
  }

  redo(): HistoryRestore | null {
    if (!this.canRedo()) return null;
    const entry = this.redoStack.pop()!;
    this.coalesceBarrier = true;
    this.undoStack.push(entry);
    return { document: entry.document, context: entry.context ?? null };
  }

  current(): CreatorDocument {
    return this.undoStack[this.undoStack.length - 1].document;
  }

  reset(doc: CreatorDocument): void {
    this.undoStack = [{ document: doc, label: namespaceT('creator')('a11yCanvas.historyInitial'), timestamp: Date.now() }];
    this.redoStack = [];
    this.coalesceBarrier = false;
    this.pendingPreview = null;
  }

  getUndoLabel(): string | null {
    if (this.pendingPreview) return namespaceT('creator')('a11yCanvas.historyAdjust');
    if (this.undoStack.length <= 1) return null;
    return this.undoStack[this.undoStack.length - 1].label;
  }

  getRedoLabel(): string | null {
    if (!this.canRedo()) return null;
    return this.redoStack[this.redoStack.length - 1].label;
  }
}
