import { describe, expect, it } from 'vitest';
import {
  drawingHistory,
  restoredHistory,
  MAX_UNDO_LEVELS,
  type DrawingHistory,
} from './drawingHistory';
import type { Stroke } from '../../core/projectStore/composition/drawingTypes';

function stroke(id: string): Stroke {
  return { id, brushType: 'pen', color: '#ffffff', size: 8, points: [{ x: 0.1, y: 0.1 }] };
}

const empty: DrawingHistory = { strokes: [], past: [], future: [] };

describe('drawingHistory — per-tool undo stack', () => {
  it('appends a stroke and records it as a reversible edit', () => {
    const next = drawingHistory(empty, { type: 'append', stroke: stroke('a') });
    expect(next.strokes.map((s) => s.id)).toEqual(['a']);
    expect(next.past).toHaveLength(1);
    expect(next.future).toHaveLength(0);
  });

  it('undo removes the last stroke and redo re-applies it', () => {
    let state = drawingHistory(empty, { type: 'append', stroke: stroke('a') });
    state = drawingHistory(state, { type: 'append', stroke: stroke('b') });
    state = drawingHistory(state, { type: 'undo' });
    expect(state.strokes.map((s) => s.id)).toEqual(['a']);
    expect(state.future).toHaveLength(1);
    state = drawingHistory(state, { type: 'redo' });
    expect(state.strokes.map((s) => s.id)).toEqual(['a', 'b']);
    expect(state.future).toHaveLength(0);
  });

  it('a clear is one undoable operation that restores the whole drawing', () => {
    let state = drawingHistory(empty, { type: 'append', stroke: stroke('a') });
    state = drawingHistory(state, { type: 'append', stroke: stroke('b') });
    const before = state.strokes;
    state = drawingHistory(state, { type: 'clear' });
    expect(state.strokes).toEqual([]);
    expect(state.past).toHaveLength(3); // append, append, clear — not 75 edits
    state = drawingHistory(state, { type: 'undo' });
    // Restores the exact same array — no reshaping, no reordering.
    expect(state.strokes).toBe(before);
    state = drawingHistory(state, { type: 'redo' });
    expect(state.strokes).toEqual([]);
  });

  it('undo and redo are no-ops on empty stacks', () => {
    expect(drawingHistory(empty, { type: 'undo' })).toBe(empty);
    expect(drawingHistory(empty, { type: 'redo' })).toBe(empty);
  });

  it('clearing an empty canvas records nothing and preserves the redo branch', () => {
    let state = drawingHistory(empty, { type: 'append', stroke: stroke('a') });
    state = drawingHistory(state, { type: 'undo' });
    const cleared = drawingHistory(state, { type: 'clear' });
    expect(cleared).toBe(state); // no strokes → no edit, redo branch survives
    expect(cleared.future).toHaveLength(1);
  });

  it('a new edit drops the abandoned redo branch', () => {
    let state = drawingHistory(empty, { type: 'append', stroke: stroke('a') });
    state = drawingHistory(state, { type: 'undo' });
    expect(state.future).toHaveLength(1);
    state = drawingHistory(state, { type: 'append', stroke: stroke('b') });
    expect(state.future).toHaveLength(0);
    expect(drawingHistory(state, { type: 'redo' })).toBe(state);
  });

  it('bounds the past at MAX_UNDO_LEVELS but never drops authored strokes', () => {
    let state = empty;
    for (let i = 0; i < MAX_UNDO_LEVELS + 10; i++) {
      state = drawingHistory(state, { type: 'append', stroke: stroke(`s${i}`) });
    }
    expect(state.past).toHaveLength(MAX_UNDO_LEVELS);
    expect(state.strokes).toHaveLength(MAX_UNDO_LEVELS + 10);
    // After the budget is exhausted the oldest strokes stay on canvas.
    for (let i = 0; i < MAX_UNDO_LEVELS; i++) state = drawingHistory(state, { type: 'undo' });
    expect(state.strokes).toHaveLength(10);
    expect(state.strokes[0]!.id).toBe('s0');
    expect(drawingHistory(state, { type: 'undo' })).toBe(state);
  });

  it('a restored document seeds undo depth from its strokes, bounded', () => {
    const strokes = Array.from({ length: MAX_UNDO_LEVELS + 5 }, (_, i) => stroke(`r${i}`));
    const restored = restoredHistory(strokes);
    expect(restored.strokes).toHaveLength(strokes.length);
    expect(restored.past).toHaveLength(MAX_UNDO_LEVELS);
    expect(restored.future).toHaveLength(0);
    // Undo peels the most recent restored stroke first.
    const undone = drawingHistory(restored, { type: 'undo' });
    expect(undone.strokes).toHaveLength(strokes.length - 1);
    expect(undone.strokes[undone.strokes.length - 1]!.id).toBe(`r${strokes.length - 2}`);
  });

  it('the restore action replaces the document and clears the redo branch', () => {
    let state = drawingHistory(empty, { type: 'append', stroke: stroke('a') });
    state = drawingHistory(state, { type: 'undo' });
    state = drawingHistory(state, { type: 'restore', strokes: [stroke('x'), stroke('y')] });
    expect(state.strokes.map((s) => s.id)).toEqual(['x', 'y']);
    expect(state.future).toHaveLength(0);
    expect(state.past).toHaveLength(2);
  });
});
