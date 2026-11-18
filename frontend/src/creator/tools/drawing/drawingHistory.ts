/**
 * drawingHistory — the drawing tool's own undo/redo stack.
 *
 * Snap parity (§A.4 `DrawingUndoUtils`): undo is per-tool — the drawing
 * workspace owns a bounded reversible-edit log independent of the document
 * history. The reducer is pure: `DrawingHistory` in, `DrawingHistory` out,
 * so undo semantics are unit-testable without mounting the workspace.
 *
 * Extracted from useDrawingStrokes (pure extraction, zero behavior change).
 */
import type { Stroke } from '../../core/projectStore/composition/drawingTypes';

export const MAX_UNDO_LEVELS = 50;

export type DrawingEdit = { type: 'append'; stroke: Stroke } | { type: 'clear'; strokes: Stroke[] };
export interface DrawingHistory { strokes: Stroke[]; past: DrawingEdit[]; future: DrawingEdit[] }
export type HistoryAction = { type: 'restore'; strokes: Stroke[] } | { type: 'append'; stroke: Stroke }
  | { type: 'clear' } | { type: 'undo' } | { type: 'redo' };

export function restoredHistory(strokes: Stroke[]): DrawingHistory {
  return { strokes, past: strokes.slice(-MAX_UNDO_LEVELS).map(stroke => ({ type: 'append', stroke })), future: [] };
}

/** Bound reversible operations, never authored content. A clear retains the
 * complete stroke array by reference and is undone as one operation. */
export function drawingHistory(state: DrawingHistory, action: HistoryAction): DrawingHistory {
  if (action.type === 'restore') return restoredHistory(action.strokes);
  if (action.type === 'append') return { strokes: [...state.strokes, action.stroke],
    past: [...state.past, action].slice(-MAX_UNDO_LEVELS), future: [] };
  if (action.type === 'clear') {
    if (!state.strokes.length) return state;
    return { strokes: [], past: [...state.past, { type: 'clear' as const, strokes: state.strokes }]
      .slice(-MAX_UNDO_LEVELS), future: [] };
  }
  if (action.type === 'undo') {
    const edit = state.past[state.past.length - 1];
    if (!edit) return state;
    return { strokes: edit.type === 'clear' ? edit.strokes : state.strokes.slice(0, -1),
      past: state.past.slice(0, -1), future: [...state.future, edit] };
  }
  const edit = state.future[state.future.length - 1];
  if (!edit) return state;
  return { strokes: edit.type === 'clear' ? [] : [...state.strokes, edit.stroke],
    past: [...state.past, edit].slice(-MAX_UNDO_LEVELS), future: state.future.slice(0, -1) };
}
