import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  DocumentHistoryStack,
  HISTORY_COALESCE_WINDOW_MS,
  MAX_HISTORY_ENTRIES,
  changedFieldSignature,
} from "../lib/creator/documentHistory";

interface TestDoc {
  id: string;
  title: string;
  pages: number;
}

/** Web edit-origin context — mirrors the native HistoryContext shape with
 *  pageIndex in place of pageId (the composer owns an index, not an id). */
interface TestContext {
  pageIndex: number | null;
  selectedLayerIds: string[];
}

const doc = (title: string, pages = 1): TestDoc => ({ id: "doc_1", title, pages });
const ctx = (pageIndex: number | null, selectedLayerIds: string[] = []): TestContext =>
  ({ pageIndex, selectedLayerIds });

describe("document history (GAP-EDIT-02)", () => {
  it("keeps the native history contract: 50 steps, 600ms coalesce window", () => {
    // Two-surface parity gate — the web kernel must not drift from the
    // native editor's history semantics.
    const native = readFileSync(
      fileURLToPath(new URL("../../../frontend/src/creator/core/projectStore/history.ts", import.meta.url)),
      "utf8",
    );
    const maxHistory = /const MAX_HISTORY = (\d+);/.exec(native)?.[1];
    const window = /const COALESCE_WINDOW_MS = (\d+);/.exec(native)?.[1];
    expect(maxHistory).toBe(String(MAX_HISTORY_ENTRIES));
    expect(window).toBe(String(HISTORY_COALESCE_WINDOW_MS));
    // The restore shape must carry the popped entry's context like native —
    // undo()/redo() surface { document, context } instead of a bare document.
    expect(native).toContain("context: entry.context ?? null");
  });

  it("round-trips push → undo → redo", () => {
    const stack = new DocumentHistoryStack(doc("start"));
    expect(stack.canUndo).toBe(false);
    expect(stack.canRedo).toBe(false);
    expect(stack.push(doc("edited"))).toBe(true);
    expect(stack.canUndo).toBe(true);
    expect(stack.undo()).toEqual({ document: doc("start"), context: null });
    expect(stack.canUndo).toBe(false);
    expect(stack.canRedo).toBe(true);
    expect(stack.redo()).toEqual({ document: doc("edited"), context: null });
    expect(stack.canRedo).toBe(false);
    expect(stack.document).toEqual(doc("edited"));
  });

  it("never records no-op writes", () => {
    const stack = new DocumentHistoryStack(doc("start"));
    expect(stack.push(doc("start"))).toBe(false);
    expect(stack.push({ id: "doc_1", title: "start", pages: 1 })).toBe(false);
    expect(stack.depth).toBe(0);
    expect(stack.canUndo).toBe(false);
  });

  it("folds same-key pushes inside the window into one step back to the drag origin", () => {
    const stack = new DocumentHistoryStack(doc("start"));
    stack.push(doc("a"), { coalesceKey: "title", now: 1000 });
    stack.push(doc("ab"), { coalesceKey: "title", now: 1300 });
    stack.push(doc("abc"), { coalesceKey: "title", now: 1599 });
    expect(stack.depth).toBe(1);
    expect(stack.undo()).toEqual({ document: doc("start"), context: null });
    expect(stack.redo()).toEqual({ document: doc("abc"), context: null });
  });

  it("starts a fresh step when the window expires or the key changes", () => {
    const stack = new DocumentHistoryStack(doc("start"));
    stack.push(doc("a"), { coalesceKey: "title", now: 1000 });
    stack.push(doc("b"), { coalesceKey: "title", now: 1000 + HISTORY_COALESCE_WINDOW_MS });
    stack.push(doc("c"), { coalesceKey: "pages", now: 1700 });
    expect(stack.depth).toBe(3);
    expect(stack.undo()).toEqual({ document: doc("b"), context: null });
    expect(stack.undo()).toEqual({ document: doc("a"), context: null });
    expect(stack.undo()).toEqual({ document: doc("start"), context: null });
  });

  it("does not fold across an undo barrier", () => {
    const stack = new DocumentHistoryStack(doc("start"));
    stack.push(doc("a"), { coalesceKey: "title", now: 1000 });
    stack.undo();
    stack.push(doc("x"), { coalesceKey: "title", now: 1100 });
    expect(stack.depth).toBe(1);
    expect(stack.document).toEqual(doc("x"));
    expect(stack.undo()).toEqual({ document: doc("start"), context: null });
  });

  it("does not fold across a redo barrier", () => {
    const stack = new DocumentHistoryStack(doc("start"));
    stack.push(doc("a"), { coalesceKey: "title", now: 1000 });
    stack.push(doc("b"), { coalesceKey: "pages", now: 2000 });
    stack.undo();
    stack.redo();
    stack.push(doc("c"), { coalesceKey: "pages", now: 2100 });
    expect(stack.depth).toBe(3);
    expect(stack.undo()).toEqual({ document: doc("b"), context: null });
  });

  it("drops the redo branch when a new edit lands after undo", () => {
    const stack = new DocumentHistoryStack(doc("start"));
    stack.push(doc("a"));
    stack.push(doc("b"));
    stack.undo();
    expect(stack.canRedo).toBe(true);
    stack.push(doc("c"));
    expect(stack.canRedo).toBe(false);
    expect(stack.redo()).toBeNull();
    expect(stack.undo()).toEqual({ document: doc("a"), context: null });
  });

  it("caps the stack at the native depth, discarding the oldest step", () => {
    const stack = new DocumentHistoryStack(doc("step-0"));
    for (let i = 1; i <= MAX_HISTORY_ENTRIES + 10; i += 1) {
      stack.push(doc(`step-${i}`));
    }
    expect(stack.depth).toBe(MAX_HISTORY_ENTRIES);
    for (let i = 0; i < MAX_HISTORY_ENTRIES; i += 1) {
      expect(stack.undo()).not.toBeNull();
    }
    expect(stack.document).toEqual(doc("step-10"));
    expect(stack.undo()).toBeNull();
  });

  it("treats reset as an authoritative baseline neither stack can cross", () => {
    const stack = new DocumentHistoryStack(doc("start"));
    stack.push(doc("a"));
    stack.undo();
    stack.reset(doc("server-canonical"));
    expect(stack.canUndo).toBe(false);
    expect(stack.canRedo).toBe(false);
    expect(stack.undo()).toBeNull();
    expect(stack.redo()).toBeNull();
    expect(stack.document).toEqual(doc("server-canonical"));
    stack.push(doc("next-edit"));
    expect(stack.undo()).toEqual({ document: doc("server-canonical"), context: null });
  });

  it("ignores clock regressions instead of coalescing backwards", () => {
    const stack = new DocumentHistoryStack(doc("start"));
    stack.push(doc("a"), { coalesceKey: "title", now: 5000 });
    stack.push(doc("b"), { coalesceKey: "title", now: 4000 });
    expect(stack.depth).toBe(2);
  });
});

describe("edit context (page/selection restore)", () => {
  it("returns the popped entry's context on undo and redo", () => {
    const stack = new DocumentHistoryStack<TestDoc, TestContext>(doc("start"));
    stack.push(doc("a"), { context: ctx(2, ["layer_1"]) });
    stack.push(doc("b"), { context: ctx(0) });
    // Undoing the "b" edit lands on its before-state with b's edit context.
    expect(stack.undo()).toEqual({ document: doc("a"), context: ctx(0) });
    expect(stack.undo()).toEqual({
      document: doc("start"),
      context: ctx(2, ["layer_1"]),
    });
    expect(stack.canUndo).toBe(false);
    // Redo replays each entry with the same captured context.
    expect(stack.redo()).toEqual({
      document: doc("a"),
      context: ctx(2, ["layer_1"]),
    });
    expect(stack.redo()).toEqual({ document: doc("b"), context: ctx(0) });
    expect(stack.document).toEqual(doc("b"));
  });

  it("restores null context for entries pushed without one", () => {
    const stack = new DocumentHistoryStack<TestDoc, TestContext>(doc("start"));
    stack.push(doc("a"));
    stack.push(doc("b"), {});
    expect(stack.undo()).toEqual({ document: doc("a"), context: null });
    expect(stack.undo()).toEqual({ document: doc("start"), context: null });
  });

  it("keeps the context captured when a coalesced edit began", () => {
    const stack = new DocumentHistoryStack<TestDoc, TestContext>(doc("start"));
    stack.push(doc("a"), { coalesceKey: "title", now: 1000, context: ctx(1) });
    stack.push(doc("ab"), { coalesceKey: "title", now: 1200, context: ctx(3) });
    stack.push(doc("abc"), { coalesceKey: "title", now: 1400, context: ctx(4) });
    expect(stack.depth).toBe(1);
    expect(stack.undo()).toEqual({ document: doc("start"), context: ctx(1) });
    expect(stack.redo()).toEqual({ document: doc("abc"), context: ctx(1) });
  });

  it("does not fold context across an undo barrier", () => {
    const stack = new DocumentHistoryStack<TestDoc, TestContext>(doc("start"));
    stack.push(doc("a"), { coalesceKey: "title", now: 1000, context: ctx(1) });
    stack.undo();
    stack.push(doc("x"), { coalesceKey: "title", now: 1100, context: ctx(2) });
    expect(stack.depth).toBe(1);
    expect(stack.undo()).toEqual({ document: doc("start"), context: ctx(2) });
  });

  it("clears contexts with the stacks on reset", () => {
    const stack = new DocumentHistoryStack<TestDoc, TestContext>(doc("start"));
    stack.push(doc("a"), { context: ctx(2) });
    stack.undo();
    stack.reset(doc("fresh"));
    expect(stack.canUndo).toBe(false);
    expect(stack.canRedo).toBe(false);
    stack.push(doc("b"), { context: ctx(1) });
    expect(stack.undo()).toEqual({ document: doc("fresh"), context: ctx(1) });
  });
});

describe("changedFieldSignature (coalesce key derivation)", () => {
  const signature = (before: unknown, after: unknown): string[] => {
    const out: string[] = [];
    changedFieldSignature(before, after, "", out);
    return out.sort();
  };

  it("reports only the leaves that actually changed", () => {
    expect(signature({ title: "a", pages: 1 }, { title: "b", pages: 1 })).toEqual(["title"]);
    expect(signature({ title: "a" }, { title: "a" })).toEqual([]);
  });

  it("walks nested objects and array elements by index", () => {
    expect(
      signature(
        { pages: [{ durationMs: 1000 }, { durationMs: 2000 }] },
        { pages: [{ durationMs: 1000 }, { durationMs: 2500 }] },
      ),
    ).toEqual(["pages[1].durationMs"]);
  });

  it("treats a length change as one whole-array edit, not per-element noise", () => {
    expect(signature({ pages: [1, 2] }, { pages: [1, 2, 3] })).toEqual(["pages"]);
    expect(signature({ pages: [1, 2] }, { pages: [1] })).toEqual(["pages"]);
  });

  it("flags type swaps and null transitions as a single leaf", () => {
    expect(signature({ a: null }, { a: { x: 1 } })).toEqual(["a"]);
    expect(signature({ a: 1 }, { a: "1" })).toEqual(["a"]);
    expect(signature({ a: { x: 1 } }, { a: null })).toEqual(["a"]);
  });

  it("produces a stable key regardless of object key order", () => {
    const before = { title: "a", pages: 1 };
    const afterA = { title: "b", pages: 2 };
    const afterB = { pages: 2, title: "b" };
    expect(signature(before, afterA)).toEqual(signature(before, afterB));
  });
});