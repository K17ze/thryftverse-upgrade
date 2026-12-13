import { describe, expect, it } from 'vitest';
import { createEmptyDocument, type CreatorDocument } from './composition';
import { HistoryStack, type HistoryContext } from './history';

function docWith(base: CreatorDocument, caption: string): CreatorDocument {
  return { ...base, metadata: { ...base.metadata, caption } };
}

const ctx = (pageId: string | null, selectedLayerIds: string[] = []): HistoryContext =>
  ({ pageId, selectedLayerIds });

describe('HistoryStack live previews and edit context', () => {
  it('discards a pending preview on undo without popping the committed entry', () => {
    const base = createEmptyDocument('look');
    const stack = new HistoryStack(base);
    const committed = docWith(base, 'committed');
    stack.push(committed, 'Edit caption', false, { context: ctx(base.pages[0].id, ['a']) });
    stack.notePreview(docWith(committed, 'preview'), 'fx');
    expect(stack.canUndo()).toBe(true);
    expect(stack.getUndoLabel()).toBe('Adjust');
    const restore = stack.undo();
    expect(restore).toEqual({ document: committed, context: null });
    expect(stack.hasPendingPreview()).toBe(false);
    // The committed entry is still on the stack and still undoable.
    expect(stack.canUndo()).toBe(true);
    expect(stack.getUndoLabel()).toBe('Edit caption');
    const second = stack.undo();
    expect(second?.document).toBe(base);
    expect(second?.context).toEqual(ctx(base.pages[0].id, ['a']));
  });

  it('bakes a live preview into its own entry when a commit follows it', () => {
    const base = createEmptyDocument('look');
    const stack = new HistoryStack(base);
    const preview = docWith(base, 'preview');
    stack.notePreview(preview, 'fx');
    const committed = docWith(preview, 'committed');
    stack.push(committed, 'Set filter', false, { context: ctx('p1') });
    // Stack: baseline → Adjust(preview) → Set filter(committed).
    expect(stack.getUndoLabel()).toBe('Set filter');
    expect(stack.undo()?.document).toBe(preview);
    expect(stack.getUndoLabel()).toBe('Adjust');
    expect(stack.undo()?.document).toBe(base);
    expect(stack.canUndo()).toBe(false);
  });

  it('restores redo when an uncommitted preview is undone', () => {
    const base = createEmptyDocument('look');
    const stack = new HistoryStack(base);
    stack.push(docWith(base, 'a'), 'A', false);
    stack.undo();
    expect(stack.canRedo()).toBe(true);
    stack.notePreview(docWith(base, 'preview'), 'fx');
    expect(stack.canRedo()).toBe(false);
    expect(stack.redo()).toBeNull();
    expect(stack.undo()?.document).toBe(base);
    expect(stack.getRedoLabel()).toBe('A');
    expect(stack.redo()?.document.metadata.caption).toBe('a');
  });

  it('returns the popped entry context on undo and the applied entry context on redo', () => {
    const base = createEmptyDocument('look');
    const stack = new HistoryStack(base);
    const a = docWith(base, 'a');
    const b = docWith(a, 'b');
    stack.push(a, 'First', false, { context: ctx('page-1', ['a']) });
    stack.push(b, 'Second', false, { context: ctx('page-2', ['b', 'c']) });
    const undone = stack.undo();
    expect(undone?.document).toBe(a);
    expect(undone?.context).toEqual(ctx('page-2', ['b', 'c']));
    const redone = stack.redo();
    expect(redone?.document).toBe(b);
    expect(redone?.context).toEqual(ctx('page-2', ['b', 'c']));
  });

  it('keeps the original context when a continuous edit coalesces', () => {
    const base = createEmptyDocument('look');
    const stack = new HistoryStack(base);
    stack.push(docWith(base, 'a'), 'Slide', 'slider', { context: ctx('page-1', ['a']) });
    stack.push(docWith(base, 'b'), 'Slide', 'slider', { context: ctx('page-2', ['b']) });
    expect(stack.undo()?.context).toEqual(ctx('page-1', ['a']));
  });

  it('does not double-record a preview equal to the committed top', () => {
    const base = createEmptyDocument('look');
    const stack = new HistoryStack(base);
    stack.notePreview(base, 'fx');
    stack.push(docWith(base, 'committed'), 'Set filter', false);
    expect(stack.undo()?.document).toBe(base);
    expect(stack.canUndo()).toBe(false);
  });

  it('makes a lone preview undoable back to the baseline', () => {
    const base = createEmptyDocument('look');
    const stack = new HistoryStack(base);
    stack.notePreview(docWith(base, 'preview'), 'fx');
    expect(stack.canUndo()).toBe(true);
    expect(stack.undo()).toEqual({ document: base, context: null });
    expect(stack.canUndo()).toBe(false);
  });

  it('finalizes a pending preview when the commit carries its key', () => {
    const base = createEmptyDocument('look');
    const stack = new HistoryStack(base);
    stack.notePreview(docWith(base, 'preview'), 'slider');
    const committed = docWith(base, 'committed');
    stack.push(committed, 'Set filter', false, { previewKey: 'slider' });
    // One entry baseline → committed — no phantom 'Adjust' step.
    expect(stack.getUndoLabel()).toBe('Set filter');
    expect(stack.undo()?.document).toBe(base);
    expect(stack.canUndo()).toBe(false);
  });

  it('keeps the preview as its own step when the commit carries a different key', () => {
    const base = createEmptyDocument('look');
    const stack = new HistoryStack(base);
    const preview = docWith(base, 'preview');
    stack.notePreview(preview, 'slider');
    stack.push(docWith(preview, 'committed'), 'Move object', false, { previewKey: 'move' });
    expect(stack.undo()?.document).toBe(preview);
    expect(stack.undo()?.document).toBe(base);
  });
});
