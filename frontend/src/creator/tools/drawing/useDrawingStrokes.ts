/**
 * useDrawingStrokes — stroke lifecycle, live preview and undo/redo history
 * for the drawing workspace.
 *
 * PERFORMANCE ARCHITECTURE (Snap/IG drawing grammar)
 *   Non-emoji brushes run entirely on the UI thread during a stroke:
 *   points accumulate in `livePointsSV`, and `livePathSV` rebuilds the
 *   smoothed Skia path inside a derived value — no per-point runOnJS
 *   crossings and no React re-renders mid-stroke. The JS thread is touched
 *   exactly twice per stroke: once at begin (mount the live renderer with
 *   the fixed brush meta) and once at end (commit the full point array).
 *   The emoji brush keeps the legacy JS accumulation because its stamp
 *   layout is computed in JS and rendered through the same Skia canvas.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { runOnUIAsync } from 'react-native-worklets';
import { Gesture } from 'react-native-gesture-handler';
import {
  useAnimatedReaction,
  useDerivedValue,
  useSharedValue,
  runOnJS } from 'react-native-reanimated';
import { Skia } from '@shopify/react-native-skia';
import type { BrushType, EmojiBrushConfig, Stroke } from './DrawingTypes';
import { skiaAvailable, smoothPathToSkia, type SkPath } from './drawingSkia';
import { DRAWING_EMOJI_ARTWORK_ID } from '../../../../modules/thryft-media-export/src/drawingEmojiArtwork';
import { drawingPointFromViewport, drawingPointIsInside, type DrawingInputTransform } from './drawingViewport';

export const MAX_UNDO_LEVELS = 50;
let strokeIdCounter = 0;

type DrawingEdit = { type: 'append'; stroke: Stroke } | { type: 'clear'; strokes: Stroke[] };
interface DrawingHistory { strokes: Stroke[]; past: DrawingEdit[]; future: DrawingEdit[] }
type HistoryAction = { type: 'restore'; strokes: Stroke[] } | { type: 'append'; stroke: Stroke }
  | { type: 'clear' } | { type: 'undo' } | { type: 'redo' };

function restoredHistory(strokes: Stroke[]): DrawingHistory {
  return { strokes, past: strokes.slice(-MAX_UNDO_LEVELS).map(stroke => ({ type: 'append', stroke })), future: [] };
}

/** Bound reversible operations, never authored content. A clear retains the
 * complete stroke array by reference and is undone as one operation. */
function drawingHistory(state: DrawingHistory, action: HistoryAction): DrawingHistory {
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

interface UseDrawingStrokesParams {
  brushType: BrushType;
  brushColor: string;
  brushSize: number;
  brushOpacity: number;
  emojiBrush: EmojiBrushConfig;
  initialStrokes?: Stroke[];
  visible?: boolean;
  inputTransform?: DrawingInputTransform;
  enabled?: boolean;
}

export function useDrawingStrokes({
  brushType,
  brushColor,
  brushSize,
  brushOpacity,
  emojiBrush,
  initialStrokes,
  visible = true,
  inputTransform,
  enabled = true,
}: UseDrawingStrokesParams) {
  const [history, setHistory] = useState(() => restoredHistory(initialStrokes ?? []));
  const historyRef = useRef(history);
  const dispatch = useCallback((action: HistoryAction) => {
    const next = drawingHistory(historyRef.current, action);
    historyRef.current = next;
    setHistory(next);
  }, []);
  const mountedRef = useRef(true);
  const visibleRef = useRef(visible); visibleRef.current = visible;
  const restoreVersion = useRef(0);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);
  const { strokes } = history;
  useEffect(() => {
    if (visible) {
      restoreVersion.current += 1;
      dispatch({ type: 'restore', strokes: initialStrokes ?? [] });
    }
  }, [visible, initialStrokes, dispatch]);
  const appendStroke = useCallback((stroke: Stroke) => {
    if (!mountedRef.current || !visibleRef.current) return;
    dispatch({ type: 'append', stroke });
  }, [dispatch]);

  // ── UI-thread live stroke (non-emoji brushes) ──
  const livePointsSV = useSharedValue<{ x: number; y: number }[]>([]);
  const gestureActiveSV = useSharedValue(false);
  const sentCommitsSV = useSharedValue(0);
  const receivedCommitsSV = useSharedValue(0);
  const receivedCommitsRef = useRef(0);
  const acknowledgeCommit = useCallback(() => {
    receivedCommitsRef.current += 1;
    receivedCommitsSV.value = receivedCommitsRef.current;
  }, [receivedCommitsSV]);
  // Empty-path fallback keeps the derived value non-nullable — an empty
  // Skia path draws nothing, and AnimatedProp<PathDef> rejects null. The
  // !skiaAvailable branch is unreachable in practice: the live renderer
  // only mounts via the Skia-gated gesture canvas — but Skia.Path.Make
  // must not run if the module probe failed.
  const livePathSV = useDerivedValue(() => {
    'worklet';
    if (!skiaAvailable) return null as unknown as SkPath;
    return smoothPathToSkia(livePointsSV.value) ?? Skia.Path.Make();
  });
  // Fixed brush meta for the in-progress stroke — set once at gesture begin
  // so the live renderer mounts the right per-brush paint structure.
  const liveMetaRef = useRef<Stroke | null>(null);
  const [liveMeta, setLiveMeta] = useState<Stroke | null>(null);

  // ── Emoji live stroke (JS accumulation — stamps lay out in JS) ──
  const currentPointsRef = useRef<{ x: number; y: number }[]>([]);
  const currentMetaRef = useRef<Stroke | null>(null);
  const renderTickSV = useSharedValue(0);
  const lastRenderRef = useRef(0);
  const [liveStroke, setLiveStroke] = useState<Stroke | null>(null);

  const throttledRender = useCallback((tick: number) => {
    const now = Date.now();
    if (now - lastRenderRef.current > 16 || tick === -1) {
      lastRenderRef.current = now;
      if (tick === -1) {
        setLiveStroke(null);
      } else if (currentMetaRef.current && currentPointsRef.current.length > 0) {
        setLiveStroke({
          ...currentMetaRef.current,
          points: currentPointsRef.current });
      }
    }
  }, []);

  useAnimatedReaction(
    () => renderTickSV.value,
    (tick) => {
      runOnJS(throttledRender)(tick);
    },
  );

  // ── Stroke lifecycle — JS side, called via runOnJS ──
  // Emoji path: per-point accumulation for the stamp overlay.
  const startStroke = useCallback(
    (x: number, y: number) => {
      currentPointsRef.current = [{ x, y }];
      currentMetaRef.current = {
        id: `stroke_${Date.now()}_${++strokeIdCounter}`,
        brushType,
        color: brushType === 'eraser' ? '#000000' : brushColor,
        size: brushSize,
        opacity: brushOpacity / 100,
        points: [],
        emojiConfig: brushType === 'emoji' ? { ...emojiBrush, artworkId: emojiBrush.artworkId ?? DRAWING_EMOJI_ARTWORK_ID } : undefined };
      renderTickSV.value = renderTickSV.value + 1;
    },
    [brushType, brushColor, brushSize, brushOpacity, emojiBrush, renderTickSV],
  );

  const addPoint = useCallback(
    (x: number, y: number) => {
      if (!currentMetaRef.current) return;
      const pts = currentPointsRef.current;
      const last = pts[pts.length - 1];
      const dx = x - last.x;
      const dy = y - last.y;
      if (dx * dx + dy * dy > 4) {
        pts.push({ x, y });
        renderTickSV.value = renderTickSV.value + 1;
      }
    },
    [renderTickSV],
  );

  const commitStroke = useCallback(() => {
    if (!currentMetaRef.current) { acknowledgeCommit(); return; }
    const stroke: Stroke = {
      ...currentMetaRef.current,
      points: currentPointsRef.current };
    if (stroke.points.length > 0) {
      appendStroke(stroke);
    }
    currentPointsRef.current = [];
    currentMetaRef.current = null;
    renderTickSV.value = -1;
    acknowledgeCommit();
  }, [renderTickSV, appendStroke, acknowledgeCommit]);

  // Non-emoji path: one JS crossing at begin to mount the live renderer,
  // one at end to commit the UI-thread-accumulated points.
  const beginLiveStroke = useCallback(() => {
    if (!mountedRef.current || !visibleRef.current) return;
    const meta: Stroke = {
      id: `stroke_${Date.now()}_${++strokeIdCounter}`,
      brushType,
      color: brushType === 'eraser' ? '#000000' : brushColor,
      size: brushSize,
      opacity: brushOpacity / 100,
      points: [] };
    liveMetaRef.current = meta;
    setLiveMeta(meta);
  }, [brushType, brushColor, brushSize, brushOpacity]);

  const commitLiveStroke = useCallback(
    (points: { x: number; y: number }[]) => {
      const meta = liveMetaRef.current;
      liveMetaRef.current = null;
      setLiveMeta(null);
      if (meta && points.length > 0) appendStroke({ ...meta, points });
      acknowledgeCommit();
    },
    [appendStroke, acknowledgeCommit],
  );

  // ── Pan gesture — UI thread; emoji detours to the JS path above ──
  const isEmoji = brushType === 'emoji';
  const discardStroke = useCallback(() => {
    currentPointsRef.current = []; currentMetaRef.current = null;
    liveMetaRef.current = null; setLiveMeta(null); setLiveStroke(null);
    renderTickSV.value = -1;
  }, [renderTickSV]);
  const drawGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(enabled)
        .maxPointers(1)
        .activateAfterLongPress(0)
        .onBegin((e) => {
          'worklet';
          const point = inputTransform ? drawingPointFromViewport(e.x, e.y, inputTransform) : { x: e.x, y: e.y };
          if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
          if (inputTransform && !drawingPointIsInside(point, inputTransform)) return;
          gestureActiveSV.value = true;
          if (isEmoji) {
            runOnJS(startStroke)(point.x, point.y);
            return;
          }
          livePointsSV.value = [point];
          runOnJS(beginLiveStroke)();
        })
        .onChange((e) => {
          'worklet';
          const point = inputTransform ? drawingPointFromViewport(e.x, e.y, inputTransform) : { x: e.x, y: e.y };
          if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
          if (isEmoji) {
            runOnJS(addPoint)(point.x, point.y);
            return;
          }
          const pts = livePointsSV.value;
          const last = pts[pts.length - 1];
          if (!last) return;
          const dx = point.x - last.x;
          const dy = point.y - last.y;
          if (dx * dx + dy * dy > 4) {
            livePointsSV.value = [...pts, point];
          }
        })
        .onEnd((_event, success) => {
          'worklet';
          gestureActiveSV.value = false;
          if (!success) {
            livePointsSV.value = [];
            runOnJS(discardStroke)();
            return;
          }
          if (isEmoji) {
            sentCommitsSV.value += 1;
            runOnJS(commitStroke)();
            return;
          }
          const pts = livePointsSV.value;
          livePointsSV.value = [];
          sentCommitsSV.value += 1;
          runOnJS(commitLiveStroke)(pts);
        })
        .onFinalize((_event, success) => {
          'worklet';
          gestureActiveSV.value = false;
          if (!success) {
            livePointsSV.value = [];
            runOnJS(discardStroke)();
          }
        }),
    [
      isEmoji,
      enabled,
      inputTransform,
      discardStroke,
      startStroke,
      addPoint,
      commitStroke,
      beginLiveStroke,
      commitLiveStroke,
      livePointsSV,
      gestureActiveSV,
      sentCommitsSV,
    ],
  );

  // ── History ──
  const handleUndo = useCallback(() => {
    dispatch({ type: 'undo' });
  }, [dispatch]);

  const handleRedo = useCallback(() => {
    dispatch({ type: 'redo' });
  }, [dispatch]);
  const handleClear = useCallback(() => { dispatch({ type: 'clear' }); }, [dispatch]);

  /** Clears all stroke state — used when the workspace is hidden. */
  const resetStrokes = useCallback(() => {
    restoreVersion.current += 1;
    dispatch({ type: 'restore', strokes: [] });
    setLiveStroke(null);
    setLiveMeta(null);
    liveMetaRef.current = null;
    livePointsSV.value = [];
    currentPointsRef.current = [];
    currentMetaRef.current = null;
  }, [livePointsSV, dispatch]);

  /** A UI/RN acknowledgement fence, followed by the synchronous history owner.
   * Never export a React-render closure while an end callback is still queued. */
  const getSnapshot = useCallback(async () => {
    const version = restoreVersion.current;
    const deadline = Date.now() + 5000;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        (async () => {
          while (true) {
            const state = await runOnUIAsync(() => {
              'worklet';
              return { active: gestureActiveSV.value, pending: sentCommitsSV.value > receivedCommitsSV.value };
            });
            if (!mountedRef.current || !visibleRef.current || version !== restoreVersion.current) throw new Error('Drawing session changed');
            if (state.active) return { active: true, strokes: historyRef.current.strokes };
            if (!state.pending) return { active: !!(liveMetaRef.current || currentMetaRef.current), strokes: historyRef.current.strokes };
            if (Date.now() >= deadline) throw new Error('Drawing snapshot timed out');
            await new Promise<void>(resolve => setTimeout(resolve, 16));
          }
        })(),
        new Promise<never>((_resolve, reject) => { timeout = setTimeout(() => reject(new Error('Drawing snapshot timed out')), 5000); }),
      ]);
    } finally { if (timeout) clearTimeout(timeout); }
  }, [gestureActiveSV, sentCommitsSV, receivedCommitsSV]);

  return {
    strokes,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    liveStroke,
    liveMeta,
    livePathSV,
    drawGesture,
    handleUndo,
    handleRedo,
    handleClear,
    resetStrokes,
    getSnapshot,
  };
}
