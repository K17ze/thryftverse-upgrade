/**
 * Document history — the web editor's undo/redo kernel.
 *
 * Mirrors the native history contract
 * (frontend/src/creator/core/projectStore/history.ts): a bounded stack of
 * full document snapshots, same-key pushes inside a 600ms window coalesce
 * into one undo step (a slider drag or a typed word is one step, not fifty),
 * and an undo/redo sets a barrier so the next edit starts a fresh step
 * instead of folding into the branch it just left.
 *
 * Pure and framework-free so the semantics are testable without a renderer;
 * useDocumentHistory binds it to React state.
 */

export const MAX_HISTORY_ENTRIES = 50;
export const HISTORY_COALESCE_WINDOW_MS = 600;

export interface HistoryEntry<T> {
  before: T;
  after: T;
  coalesceKey?: string;
  timestamp: number;
}

export interface HistoryPushOptions {
  /** Same-key pushes inside the coalesce window fold into the top entry. */
  coalesceKey?: string;
  /** Injectable clock for deterministic tests. */
  now?: number;
}

/** Paths of every leaf that differs between two document snapshots.
 *  Used as the coalesce key: consecutive writes touching the same field
 *  (a typed title, a dragged slider) fold into one undo step, exactly like
 *  the native same-label coalescing. Bounded by document size (≤10 pages). */
export function changedFieldSignature(before: unknown, after: unknown, path: string, out: string[]): void {
  if (before === after) return;
  if (
    before === null || after === null
    || typeof before !== "object" || typeof after !== "object"
  ) {
    out.push(path);
    return;
  }
  if (Array.isArray(before) || Array.isArray(after)) {
    if (!Array.isArray(before) || !Array.isArray(after) || before.length !== after.length) {
      out.push(path);
      return;
    }
    for (let i = 0; i < before.length; i += 1) {
      changedFieldSignature(before[i], after[i], `${path}[${i}]`, out);
    }
    return;
  }
  const a = before as Record<string, unknown>;
  const b = after as Record<string, unknown>;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    changedFieldSignature(a[key], b[key], path ? `${path}.${key}` : key, out);
  }
}

export class DocumentHistoryStack<T> {
  private current: T;
  private undoStack: HistoryEntry<T>[] = [];
  private redoStack: HistoryEntry<T>[] = [];
  private coalesceBarrier = false;
  private readonly serialize: (value: T) => string;

  constructor(initial: T, serialize: (value: T) => string = JSON.stringify) {
    this.current = initial;
    this.serialize = serialize;
  }

  get document(): T {
    return this.current;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get depth(): number {
    return this.undoStack.length;
  }

  /** Record a committed edit. No-op writes (identical serialisation) never
   *  create entries, so a control that re-emits its current value cannot
   *  fill the stack with junk steps. Returns true when state changed. */
  push(next: T, options: HistoryPushOptions = {}): boolean {
    if (this.serialize(next) === this.serialize(this.current)) return false;
    const now = options.now ?? Date.now();
    const top = this.undoStack[this.undoStack.length - 1];
    if (
      top
      && !this.coalesceBarrier
      && options.coalesceKey !== undefined
      && top.coalesceKey === options.coalesceKey
      && now >= top.timestamp
      && now - top.timestamp < HISTORY_COALESCE_WINDOW_MS
    ) {
      // Fold into the open step: keep its original `before` so one undo
      // returns to where the drag/typing started, refresh the window.
      top.after = next;
      top.timestamp = now;
    } else {
      this.undoStack.push({
        before: this.current,
        after: next,
        coalesceKey: options.coalesceKey,
        timestamp: now,
      });
      if (this.undoStack.length > MAX_HISTORY_ENTRIES) this.undoStack.shift();
    }
    this.current = next;
    this.redoStack = [];
    this.coalesceBarrier = false;
    return true;
  }

  /** Step back one entry; the departed state moves onto the redo stack. */
  undo(): T | null {
    const entry = this.undoStack.pop();
    if (!entry) return null;
    this.redoStack.push(entry);
    this.current = entry.before;
    this.coalesceBarrier = true;
    return this.current;
  }

  /** Re-apply the last undone entry. */
  redo(): T | null {
    const entry = this.redoStack.pop();
    if (!entry) return null;
    this.undoStack.push(entry);
    this.current = entry.after;
    this.coalesceBarrier = true;
    return this.current;
  }

  /** Authoritative replacement (server canonicalisation, conflict reload,
   *  source refresh): the document becomes the new baseline and neither
   *  undo nor redo can cross it. */
  reset(next: T): void {
    this.current = next;
    this.undoStack = [];
    this.redoStack = [];
    this.coalesceBarrier = false;
  }
}