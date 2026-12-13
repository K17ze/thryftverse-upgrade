// ── Layer manipulation gestures ────────────────────────────────────
// All gesture construction + commit handlers for a single canvas layer.
// Overlapping recognizers share one manipulation and one document commit.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Gesture } from 'react-native-gesture-handler';
import {
  runOnJS,
  runOnUI,
  useSharedValue,
  type SharedValue } from 'react-native-reanimated';
import type { CreatorLayer } from '../../core/projectStore/composition';
import type { useHaptic } from '../../../hooks/useHaptic';
import type { MultiDragCommit, MultiDragOwnerTransform, MultiDragPosition } from '../../shared/useMultiSelect';
import { beginLayerManipulation, finishLayerManipulation, settleLayerManipulation, settleGroupPositions, PAN_PART, PINCH_PART, ROTATION_PART, HANDLE_PARTS, TRANSFORM_PARTS, type LayerManipulation, type LayerTransformValues } from './layerManipulation';
import { applyRotationDetent, applyScaleConstraint, snapWithHysteresis } from './layerTransformSnap';
import {
  RAD_TO_DEG,
  getLayerTrashBounds,
  isOverLayerTrash,
  normaliseDegrees,
  type LayerTrashTarget,
} from './layerGeometry';

export type MultiDragChannel = {
  dx: SharedValue<number>;
  dy: SharedValue<number>;
  active: SharedValue<number>;
  owner: SharedValue<string>;
  epoch: SharedValue<number>;
  registry?: SharedValue<LayerPositionRegistry>;
};

/** Registry of each multi-selected layer's position shared values. */
export type LayerPositionRegistry = Record<string, { x: SharedValue<number>; y: SharedValue<number>;
  width?: number; height?: number; scale?: number; rotation?: number; pending?: SharedValue<LayerTransformValues | null> }>;

// Commit a multi-drag entirely on the UI thread: snap every peer's
// position SVs to start+delta and release the shared channel in ONE
// evaluation — atomic, so peers never paint at their pre-drag position or
// at 2× the offset. The epoch guard drops stale commits if a newer drag
// claimed the channel before this one landed.
function commitPeersOnUI(
  registry: LayerPositionRegistry,
  channel: MultiDragChannel,
  dxPx: number,
  dyPx: number,
  epoch: number,
  positions: MultiDragPosition[] | undefined,
  canvasWidth: number,
  canvasHeight: number,
  pending: SharedValue<LayerTransformValues | null>,
  expectedOwner: string,
) {
  'worklet';
  if (channel.epoch.value !== epoch || channel.owner.value !== expectedOwner) return;
  const ownerId = channel.owner.value;
  const ownerPosition = positions?.find((item) => item.id === ownerId);
  if (ownerPosition && pending.value) pending.value = {
    ...pending.value, x: ownerPosition.x * canvasWidth, y: ownerPosition.y * canvasHeight,
  };
  for (const id of Object.keys(registry)) {
    const position = positions?.find((item) => item.id === id);
    if (position) {
      const target = { x: position.x * canvasWidth, y: position.y * canvasHeight,
        scale: (id === ownerId ? pending.value?.scale : registry[id].pending?.value?.scale) ?? registry[id].scale ?? 1,
        rotation: (id === ownerId ? pending.value?.rotation : registry[id].pending?.value?.rotation) ?? registry[id].rotation ?? 0 };
      const peerPending = registry[id].pending;
      if (peerPending) peerPending.value = target;
      registry[id].x.value = position.x * canvasWidth;
      registry[id].y.value = position.y * canvasHeight;
    } else if (!positions && id !== ownerId) {
      registry[id].x.value = registry[id].x.value + dxPx;
      registry[id].y.value = registry[id].y.value + dyPx;
    }
  }
  channel.active.value = 0;
  channel.dx.value = 0;
  channel.dy.value = 0;
  channel.owner.value = '';
}

function releaseMultiDragOnUI(channel: MultiDragChannel, owner: string, epoch: number) {
  'worklet';
  if (channel.owner.value !== owner || channel.epoch.value !== epoch) return;
  channel.active.value = 0;
  channel.dx.value = 0;
  channel.dy.value = 0;
  channel.owner.value = '';
}

/** Axis-aligned (post-rotation) hit box for pin-target picking — the
 *  dragged sticker's centre is tested against each sibling's rotated
 *  rect on the UI thread. Siblings arrive z-ordered ascending; the scan
 *  runs topmost-first so the top layer under the finger wins. */
export interface PinTargetBox {
  id: string;
  cx: number;
  cy: number;
  halfW: number;
  halfH: number;
  rotationDeg: number;
}

function pinTargetAtPoint(px: number, py: number, targets: readonly PinTargetBox[]): string {
  'worklet';
  for (let i = targets.length - 1; i >= 0; i--) {
    const t = targets[i];
    const dx = px - t.cx;
    const dy = py - t.cy;
    // Inverse of the clockwise rotate(θ) used for rendering — map the
    // point into the target's local (unrotated) frame.
    const rad = (-t.rotationDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const lx = dx * cos - dy * sin;
    const ly = dx * sin + dy * cos;
    if (Math.abs(lx) <= t.halfW && Math.abs(ly) <= t.halfH) return t.id;
  }
  return '';
}

export interface LayerGestureParams {
  layer: CreatorLayer;
  siblingLayers: CreatorLayer[];
  mode: 'edit' | 'preview' | 'view';
  canvasWidth: number;
  canvasHeight: number;
  isMultiSelectActive?: boolean;
  /** When true the layer is the page's full-bleed base media — the canvas
   *  surface itself, not a movable sticker. Direct manipulation
   *  (pan/pinch/rotate/trash) is stripped; the layer keeps only tap and a
   *  hold-style long-press so the host can treat it like canvas chrome
   *  (deselect on tap, compare-to-original on hold). */
  baseMedia?: boolean;
  onPress?: (layerId: string) => void;
  onTransformChange?: (layerId: string, updates: Partial<CreatorLayer>) => void;
  onDoubleTap?: (layerId: string) => void;
  onLongPress?: (layerId: string) => void;
  /** Fires when the base-media hold ends (finger up or gesture cancel) so
   *  the host can release compare-to-original. Used only with baseMedia. */
  onLongPressEnd?: () => void;
  onContextMenu?: (layer: CreatorLayer) => void;
  onDelete?: (layerId: string) => void;
  onMultiDragStart?: () => void;
  onMultiDragCommit?: MultiDragCommit;
  multiDrag?: MultiDragChannel;
  layerPosSVs?: React.MutableRefObject<LayerPositionRegistry>;
  manipulationActiveSV?: SharedValue<number>;
  onManipulationChange?: (active: boolean) => void;
  onGuidesChange?: (guides: { vertical: number[]; horizontal: number[]; center: boolean } | null) => void;
  trashTargetSV?: SharedValue<LayerTrashTarget | null>;
  /** Object pinning — when true this layer's next pan is a pin-drag:
   *  the sticker tracks pin candidates and releasing over one calls
   *  onPinCommit instead of a plain transform commit. */
  pinArmed?: boolean;
  /** Canvas-level shared value holding the hovered pin-target layer id
   *  ('' = none) — written on the UI thread during an armed drag, read
   *  by every layer's pinHoverStyle for the outline. */
  pinHoverSV?: SharedValue<string>;
  /** Static pin-candidate boxes (px) for the UI-thread hit test —
   *  supplied by LayerRenderer, only while pinArmed. */
  pinTargets?: readonly PinTargetBox[];
  /** Fired on pin-drag release over a target: (layerId, targetLayerId,
   *  dropX, dropY) with drop coords normalized to canvas size. */
  onPinCommit?: (layerId: string, targetLayerId: string, dropX: number, dropY: number) => void;
  translateX: SharedValue<number>;
  translateY: SharedValue<number>;
  scaleSV: SharedValue<number>;
  rotationSV: SharedValue<number>;
  startX: SharedValue<number>;
  startY: SharedValue<number>;
  startScale: SharedValue<number>;
  startRotation: SharedValue<number>;
  liftSV: SharedValue<number>;
  didSnap: SharedValue<number>;
  lastBadgeSV: SharedValue<number>;
  setShowGuides: (show: boolean) => void;
  haptic: ReturnType<typeof useHaptic>;
}

function siblingSnapTargets(layer: CreatorLayer, siblings: CreatorLayer[], canvasWidth: number, canvasHeight: number) {
  const x = [canvasWidth / 2], y = [canvasHeight / 2];
  const halfW = layer.width * layer.scale * canvasWidth / 2;
  const halfH = layer.height * layer.scale * canvasHeight / 2;
  for (const sibling of siblings) {
    const cx = sibling.x * canvasWidth, cy = sibling.y * canvasHeight;
    const sw = sibling.width * sibling.scale * canvasWidth / 2;
    const sh = sibling.height * sibling.scale * canvasHeight / 2;
    x.push(cx - sw + halfW, cx + sw + halfW, cx - sw - halfW, cx + sw - halfW, cx);
    y.push(cy - sh + halfH, cy + sh + halfH, cy - sh - halfH, cy + sh - halfH, cy);
  }
  return { x, y };
}

export function useLayerGestures({
  layer,
  siblingLayers,
  mode,
  canvasWidth,
  canvasHeight,
  isMultiSelectActive,
  baseMedia = false,
  onPress,
  onTransformChange,
  onDoubleTap,
  onLongPress,
  onLongPressEnd,
  onContextMenu,
  onDelete,
  onMultiDragStart,
  onMultiDragCommit,
  multiDrag,
  layerPosSVs,
  manipulationActiveSV,
  onManipulationChange,
  onGuidesChange,
  trashTargetSV,
  pinArmed = false,
  pinHoverSV,
  pinTargets,
  onPinCommit,
  translateX,
  translateY,
  scaleSV,
  rotationSV,
  startX,
  startY,
  startScale,
  startRotation,
  liftSV,
  didSnap,
  lastBadgeSV,
  setShowGuides,
  haptic }: LayerGestureParams) {
  // Gesture feedback badges (scale % and rotation angle)
  const [gestureBadge, setGestureBadge] = useState<string | null>(null);
  const live = useRef(true);
  const notifiedActive = useRef(false);
  // Initialize session.origin from the canonical layer transform values
  // (layer.x/y/scale/rotation) instead of reading other SharedValues' `.value`
  // during render. Reading another shared value inside render triggers
  // Reanimated strict-mode warnings; the UI-thread worklets will keep the
  // session in sync during gestures.
  const session = useSharedValue<LayerManipulation>({ revision: 0, active: 0, participants: 0, cancelled: false,
    origin: { x: layer.x * canvasWidth, y: layer.y * canvasHeight, scale: layer.scale, rotation: layer.rotation } });
  const multiEpoch = useSharedValue(0);
  const pendingTransform = useSharedValue<LayerTransformValues | null>(null);
  const scaleSnapAllowedSV = useSharedValue(1);
  // Captured rotation detent angle — NaN while the twist is free.
  const rotationDetentSV = useSharedValue(Number.NaN);
  // Index of the guide currently holding each drag axis — -1 while free.
  const snapIndexXSV = useSharedValue(-1);
  const snapIndexYSV = useSharedValue(-1);
  const notifyManipulation = useCallback((active: boolean) => {
    if (!active || live.current) {
      notifiedActive.current = active;
      onManipulationChange?.(active);
    }
  }, [onManipulationChange]);
  const notifyCompletion = useCallback((revision: number) => {
    if (live.current && session.value.revision === revision && session.value.active === 0) notifyManipulation(false);
  }, [session, notifyManipulation]);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      if (session.value.active !== 0 || notifiedActive.current) {
        notifiedActive.current = false;
        onManipulationChange?.(false);
        setShowGuides(false);
        onGuidesChange?.(null);
        runOnUI(() => {
          'worklet';
          const state = session.value;
          if (state.active === 0) return;
          translateX.value = state.origin.x; translateY.value = state.origin.y;
          scaleSV.value = state.origin.scale; rotationSV.value = state.origin.rotation;
          session.value = { ...state, active: 0, cancelled: true };
          if (manipulationActiveSV) manipulationActiveSV.value = 0;
          liftSV.value = 0;
          if (trashTargetSV?.value?.layerId === layer.id) trashTargetSV.value = null;
        })();
      }
      if (multiDrag) runOnUI(releaseMultiDragOnUI)(multiDrag, layer.id, multiEpoch.value);
    };
  }, [layer.id, multiDrag, multiEpoch, session, onManipulationChange, setShowGuides, onGuidesChange,
    translateX, translateY, scaleSV, rotationSV, manipulationActiveSV, liftSV, trashTargetSV]);
  const beginManipulation = useCallback((part: number) => {
    'worklet';
    const previous = session.value;
    const wasIdle = previous.active === 0;
    const next = beginLayerManipulation(previous, part, {
      x: translateX.value, y: translateY.value, scale: scaleSV.value, rotation: rotationSV.value,
    });
    if (next === previous) return false;
    if ((part & HANDLE_PARTS) !== 0) scaleSnapAllowedSV.value = 1;
    session.value = next;
    if (next.participants !== PAN_PART && trashTargetSV?.value?.layerId === layer.id) {
      trashTargetSV.value = null;
    }
    if (wasIdle) {
      if (manipulationActiveSV) manipulationActiveSV.value = 1;
      runOnJS(notifyManipulation)(true);
      liftSV.value = 1;
    }
    return !session.value.cancelled;
  }, [session, translateX, translateY, scaleSV, rotationSV, manipulationActiveSV, notifyManipulation, liftSV, scaleSnapAllowedSV, trashTargetSV, layer.id]);


  const handlePress = useCallback(() => {
    if (mode === 'edit' && onPress) {
      onPress(layer.id);
    }
  }, [mode, onPress, layer.id]);

  // Commit a multi-select drag. The peer snap + channel release runs as a
  // single UI-thread evaluation (commitPeersOnUI) — atomic, no in-between
  // frame — and is epoch-guarded so a newer drag's claim can't be clobbered
  // by this stale commit. The parent then writes committed positions into
  // document state as a single history entry.
  const commitMultiDrag = useCallback((dxPx: number, dyPx: number, epoch: number, owner?: MultiDragOwnerTransform, frozenPositions?: MultiDragPosition[]) => {
    if (!live.current) return;
    const positions = onMultiDragCommit?.(dxPx / canvasWidth, dyPx / canvasHeight, owner, frozenPositions);
    if (!frozenPositions && multiDrag && layerPosSVs) {
      runOnUI(commitPeersOnUI)(layerPosSVs.current, multiDrag, dxPx, dyPx, epoch, positions || undefined, canvasWidth, canvasHeight, pendingTransform, layer.id);
    }
  }, [onMultiDragCommit, canvasWidth, canvasHeight, multiDrag, layerPosSVs, pendingTransform, layer.id]);

  const handleDoubleTap = useCallback(() => {
    if (mode === 'edit' && onDoubleTap) {
      onDoubleTap(layer.id);
    }
  }, [mode, onDoubleTap, layer.id]);

  const handleLongPress = useCallback(() => {
    if (mode === 'edit') {
      // When onLongPress is provided, long-press enters multi-select mode
      // (the parent's onLongPress handler) and the context menu is suppressed
      // to avoid a conflicting double-sheet. When onLongPress is absent,
      // long-press falls back to the context menu.
      if (onLongPress) {
        onLongPress(layer.id);
      } else if (onContextMenu) {
        onContextMenu(layer);
      }
    }
  }, [mode, onLongPress, onContextMenu, layer]);

  const { x: snapTargetX, y: snapTargetY } = useMemo(
    () => siblingSnapTargets(layer, siblingLayers, canvasWidth, canvasHeight),
    [layer, siblingLayers, canvasWidth, canvasHeight],
  );

  const commitManipulation = useCallback((values: LayerTransformValues, origin: LayerTransformValues, parts: number, epoch: number, snapped: boolean, scaleSnapped: boolean, revision: number, positions?: MultiDragPosition[]) => {
    if (!live.current) return;
    try {
      if (isMultiSelectActive && multiDrag && onMultiDragCommit && (parts & PAN_PART) !== 0) {
        commitMultiDrag(values.x - origin.x, values.y - origin.y, epoch,
          (parts & TRANSFORM_PARTS) !== 0 ? { id: layer.id, scale: values.scale, rotation: values.rotation } : undefined, positions);
        return;
      }
      const updates: Partial<CreatorLayer> = {};
      if ((parts & PAN_PART) !== 0) { updates.x = values.x / canvasWidth; updates.y = values.y / canvasHeight; }
      if ((parts & TRANSFORM_PARTS) !== 0) { updates.scale = values.scale; updates.rotation = values.rotation; }
      // Object pin: an armed drag that released over a target commits a
      // pin (the parent resolves the anchor + writes the transform) —
      // it never becomes a plain move. Any OTHER pan on a pinned layer
      // tears the pin off: dragging a glued sticker is a deliberate
      // unpin, and leaving `pin` set would snap it straight back.
      if (pinArmed && !isMultiSelectActive && onPinCommit && pinHoverSV) {
        const targetId = pinHoverSV.value;
        pinHoverSV.value = '';
        if (targetId) {
          onPinCommit(layer.id, targetId, values.x / canvasWidth, values.y / canvasHeight);
          return;
        }
      }
      if (layer.pin && (parts & PAN_PART) !== 0) updates.pin = undefined;
      if (scaleSnapped) haptic.selection();
      else if (snapped || (parts & HANDLE_PARTS) !== 0) haptic.light();
      onTransformChange?.(layer.id, updates);
    } finally {
      notifyCompletion(revision);
    }
  }, [isMultiSelectActive, multiDrag, onMultiDragCommit, commitMultiDrag, layer.id, layer.pin, canvasWidth, canvasHeight, haptic, onTransformChange, notifyCompletion, pinArmed, pinHoverSV, onPinCommit]);

  const deleteManipulation = useCallback((revision: number) => {
    if (!live.current) return;
    try { haptic.heavy(); onDelete?.(layer.id); }
    finally { notifyCompletion(revision); }
  }, [haptic, onDelete, layer.id, notifyCompletion]);

  const finishManipulation = useCallback((part: number, success: boolean, allowScaleSnap = true, deleteLayer = false) => {
    'worklet';
    const previous = session.value;
    if ((previous.active & part) === 0) return;
    if (!allowScaleSnap) scaleSnapAllowedSV.value = 0;
    const next = finishLayerManipulation(previous, part, success);
    session.value = next;
    if (part === PAN_PART && trashTargetSV?.value?.layerId === layer.id) trashTargetSV.value = null;
    if (next.cancelled) {
      translateX.value = next.origin.x; translateY.value = next.origin.y;
      scaleSV.value = next.origin.scale; rotationSV.value = next.origin.rotation;
      if (pinHoverSV) pinHoverSV.value = '';
      if (multiDrag && multiDrag.owner.value === layer.id && multiDrag.epoch.value === multiEpoch.value) {
        multiDrag.active.value = 0; multiDrag.dx.value = 0; multiDrag.dy.value = 0; multiDrag.owner.value = '';
      }
    }
    if (next.active !== 0) return;
    if (manipulationActiveSV) manipulationActiveSV.value = 0;
    liftSV.value = 0;
    runOnJS(setShowGuides)(false);
    runOnJS(setGestureBadge)(null);
    if (onGuidesChange) runOnJS(onGuidesChange)(null);
    if (next.cancelled) { runOnJS(notifyCompletion)(next.revision); return; }
    const values = { x: translateX.value, y: translateY.value, scale: scaleSV.value, rotation: rotationSV.value };
    if (canvasWidth <= 0 || canvasHeight <= 0 || !Number.isFinite(values.x) || !Number.isFinite(values.y)
      || !Number.isFinite(values.scale) || !Number.isFinite(values.rotation)) {
      translateX.value = next.origin.x; translateY.value = next.origin.y;
      scaleSV.value = next.origin.scale; rotationSV.value = next.origin.rotation;
      if (multiDrag && multiDrag.owner.value === layer.id && multiDrag.epoch.value === multiEpoch.value) {
        multiDrag.active.value = 0; multiDrag.dx.value = 0; multiDrag.dy.value = 0; multiDrag.owner.value = '';
      }
      runOnJS(notifyCompletion)(next.revision);
      return;
    }
    if (deleteLayer) {
      runOnJS(deleteManipulation)(next.revision);
      return;
    }
    const groupDrag = isMultiSelectActive && multiDrag && onMultiDragCommit && (next.participants & PAN_PART) !== 0;
    const settled = settleLayerManipulation(values, groupDrag ? next.participants & ~PAN_PART : next.participants,
      layer.width, layer.height, canvasWidth, canvasHeight, next.origin.scale, scaleSnapAllowedSV.value === 1);
    const moved = (next.participants & PAN_PART) !== 0
      && (settled.values.x !== next.origin.x || settled.values.y !== next.origin.y);
    const transformed = (next.participants & TRANSFORM_PARTS) !== 0
      && (settled.values.scale !== next.origin.scale || settled.values.rotation !== next.origin.rotation);
    if (!moved && !transformed) {
      if (pinHoverSV) pinHoverSV.value = '';
      if (groupDrag && multiDrag) releaseMultiDragOnUI(multiDrag, layer.id, multiEpoch.value);
      runOnJS(notifyCompletion)(next.revision);
      return;
    }
    pendingTransform.value = settled.values;
    if (!groupDrag && (next.participants & PAN_PART) !== 0) {
      translateX.value = settled.values.x;
      translateY.value = settled.values.y;
    }
    if ((next.participants & TRANSFORM_PARTS) !== 0) {
      scaleSV.value = settled.values.scale;
      rotationSV.value = settled.values.rotation;
    }
    let positions: MultiDragPosition[] | undefined;
    if (groupDrag && multiDrag?.registry) {
      const registry = multiDrag.registry.value;
      positions = settleGroupPositions(registry, layer.id, values.x - next.origin.x, values.y - next.origin.y,
        canvasWidth, canvasHeight, settled.values.scale) ?? undefined;
      if (positions) commitPeersOnUI(registry, multiDrag, values.x - next.origin.x, values.y - next.origin.y,
        multiEpoch.value, positions, canvasWidth, canvasHeight, pendingTransform, layer.id);
    }
    runOnJS(commitManipulation)(settled.values, next.origin, next.participants, multiEpoch.value, settled.snapped, settled.scaleSnapped, next.revision, positions);
  }, [session, translateX, translateY, scaleSV, rotationSV, trashTargetSV, multiDrag, multiEpoch,
    layer.id, layer.width, layer.height, manipulationActiveSV, notifyCompletion, liftSV, setShowGuides, onGuidesChange,
    canvasWidth, canvasHeight, isMultiSelectActive, deleteManipulation, onMultiDragCommit, commitManipulation, pendingTransform, scaleSnapAllowedSV, pinHoverSV]);

  const trashBounds = useMemo(() => getLayerTrashBounds(canvasWidth, canvasHeight), [canvasWidth, canvasHeight]);
  const canDeleteByDragging = !!onDelete && !isMultiSelectActive && !pinArmed;

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(mode === 'edit' && !layer.locked)
        .minDistance(5)
        .onStart(() => {
          if (!beginManipulation(PAN_PART)) return;
          startX.value = translateX.value;
          startY.value = translateY.value;
          if (canDeleteByDragging && session.value.participants === PAN_PART && trashTargetSV && !trashTargetSV.value) {
            trashTargetSV.value = { layerId: layer.id, armed: false };
          }
          didSnap.value = 0;
          snapIndexXSV.value = -1;
          snapIndexYSV.value = -1;
          if (pinHoverSV) pinHoverSV.value = '';
          // Claim the shared multi-drag channel before the JS round-trip —
          // peers start following on the very next UI frame. The epoch bump
          // invalidates any still-in-flight commit from a previous drag.
          if (isMultiSelectActive && multiDrag && onMultiDragCommit) {
            multiDrag.epoch.value = multiDrag.epoch.value + 1;
            multiEpoch.value = multiDrag.epoch.value;
            multiDrag.owner.value = layer.id;
            multiDrag.dx.value = 0;
            multiDrag.dy.value = 0;
            multiDrag.active.value = 1;
          }
          // When this layer is part of an active multi-selection, do NOT
          // fire the press — the parent's press handler toggles/selects,
          // which would eject the dragged layer from the selection set
          // mid-gesture while the multi-drag channel is already claimed.
          // Tap-to-toggle still works: tapGesture owns non-drag presses.
          if (!isMultiSelectActive) {
            runOnJS(handlePress)();
          }
          runOnJS(setShowGuides)(true);
          if (isMultiSelectActive && onMultiDragStart) {
            runOnJS(onMultiDragStart)();
          }
        })
        .onUpdate((e) => {
          if (session.value.cancelled || (session.value.active & PAN_PART) === 0) return;
          let newX = startX.value + e.translationX;
          let newY = startY.value + e.translationY;
          let overTrash = false;
          if (trashTargetSV?.value?.layerId === layer.id) {
            if (!canDeleteByDragging || (e.numberOfPointers ?? 0) > 1) {
              trashTargetSV.value = null;
            } else {
              overTrash = isOverLayerTrash(newX, newY, trashBounds);
              if (overTrash !== trashTargetSV.value.armed) {
                trashTargetSV.value = { layerId: layer.id, armed: overTrash };
                if (overTrash) runOnJS(haptic.medium)();
              }
            }
          }
          if (overTrash) {
            snapIndexXSV.value = -1;
            snapIndexYSV.value = -1;
            didSnap.value = 0;
          } else if (!isMultiSelectActive) {
            // Hysteresis: a captured guide holds until the finger strays
            // past the exit band, so the snap + its haptic can't flicker
            // at the capture edge.
            const snapX = snapWithHysteresis(newX, snapTargetX, snapIndexXSV.value);
            snapIndexXSV.value = snapX.capturedIndex;
            newX = snapX.position;
            const snapY = snapWithHysteresis(newY, snapTargetY, snapIndexYSV.value);
            snapIndexYSV.value = snapY.capturedIndex;
            newY = snapY.position;
            const snapped = snapX.capturedIndex >= 0 || snapY.capturedIndex >= 0;
            if (snapped && didSnap.value === 0) {
              didSnap.value = 1;
              runOnJS(haptic.selection)();
            } else if (!snapped && didSnap.value === 1) {
              didSnap.value = 0;
            }
          }
          translateX.value = newX;
          translateY.value = newY;
          // Armed pin drag — hit-test the dragged centre against sibling
          // boxes on the UI thread and publish the hovered target so its
          // outline renders without a JS round-trip per frame.
          if (pinArmed && pinHoverSV && pinTargets) {
            pinHoverSV.value = pinTargetAtPoint(newX, newY, pinTargets);
          }
          if (isMultiSelectActive && multiDrag && onMultiDragCommit) {
            // Peer layers follow these shared values on the UI thread —
            // no runOnJS, no React re-render per frame.
            multiDrag.dx.value = e.translationX;
            multiDrag.dy.value = e.translationY;
          }
        })
        .onFinalize((event, success) => {
          let deleteLayer = false;
          const target = trashTargetSV?.value;
          if (success && canDeleteByDragging && target?.layerId === layer.id && target.armed
            && session.value.participants === PAN_PART && (event.numberOfPointers ?? 0) <= 1) {
            const releaseX = startX.value + event.translationX;
            const releaseY = startY.value + event.translationY;
            deleteLayer = isOverLayerTrash(releaseX, releaseY, trashBounds);
            // The last move may have highlighted the target before a quick
            // flick away. Settle at the actual release point in that case.
            if (!deleteLayer && Number.isFinite(releaseX) && Number.isFinite(releaseY)) {
              translateX.value = releaseX;
              translateY.value = releaseY;
            }
          }
          finishManipulation(PAN_PART, success, true, deleteLayer);
        }),
    [mode, layer.locked, layer.id, translateX, translateY, startX, startY, beginManipulation, finishManipulation,
      session, multiEpoch, isMultiSelectActive, onMultiDragStart, onMultiDragCommit, canDeleteByDragging, trashBounds,
      trashTargetSV, pinArmed, pinHoverSV, pinTargets, haptic, snapTargetX, snapTargetY, didSnap, snapIndexXSV,
      snapIndexYSV, multiDrag, handlePress, setShowGuides]
  );

  const pinchGesture = useMemo(
    () =>
      Gesture.Pinch()
        .enabled(mode === 'edit' && !layer.locked)
        .onStart(() => {
          if (!beginManipulation(PINCH_PART)) return;
          scaleSnapAllowedSV.value = 1;
          startScale.value = scaleSV.value;
          lastBadgeSV.value = -1;
        })
        .onUpdate((e) => {
          if (session.value.cancelled || (session.value.active & PINCH_PART) === 0) return;
          // Elastic bound: the layer trails the pinch past SCALE_MIN/MAX,
          // then the commit clamp springs it back (rubber-band return).
          scaleSV.value = applyScaleConstraint(startScale.value * e.scale);
          // Dedupe: the badge only crosses the bridge when the displayed
          // integer changes — not on every move event.
          const pct = Math.round(scaleSV.value * 100);
          if (pct !== lastBadgeSV.value) {
            lastBadgeSV.value = pct;
            runOnJS(setGestureBadge)(`${pct}%`);
          }
        })
        .onFinalize((event, success) => finishManipulation(PINCH_PART, success, (event.numberOfPointers ?? 0) <= 1)),
    [mode, layer.locked, scaleSV, startScale, beginManipulation, finishManipulation, session, lastBadgeSV, scaleSnapAllowedSV]
  );

  const rotationGesture = useMemo(
    () =>
      Gesture.Rotation()
        .enabled(mode === 'edit' && !layer.locked)
        .onStart(() => {
          if (!beginManipulation(ROTATION_PART)) return;
          startRotation.value = rotationSV.value;
          lastBadgeSV.value = -1;
          rotationDetentSV.value = Number.NaN;
        })
        .onUpdate((e) => {
          if (session.value.cancelled || (session.value.active & ROTATION_PART) === 0) return;
          const live = applyRotationDetent(startRotation.value + e.rotation * RAD_TO_DEG, rotationDetentSV.value);
          rotationSV.value = live.rotation;
          // One tick on entering a detent (or hopping to a new stop on a
          // fast flick), none while held or on leaving.
          if (!Number.isNaN(live.captured) && live.captured !== rotationDetentSV.value) {
            runOnJS(haptic.selection)();
          }
          rotationDetentSV.value = live.captured;
          const deg = Math.round(normaliseDegrees(rotationSV.value));
          if (deg !== lastBadgeSV.value) {
            lastBadgeSV.value = deg;
            runOnJS(setGestureBadge)(`${deg}°`);
          }
        })
        .onFinalize((_event, success) => finishManipulation(ROTATION_PART, success)),
    [mode, layer.locked, rotationSV, startRotation, beginManipulation, finishManipulation, session, lastBadgeSV, rotationDetentSV, haptic]
  );

  const tapGesture = useMemo(
    () =>
      Gesture.Tap()
        .enabled(mode === 'edit')
        .onEnd((_event, success) => {
          if (success) runOnJS(handlePress)();
        }),
    [mode, handlePress]
  );

  const doubleTapGesture = useMemo(
    () =>
      Gesture.Tap()
        .enabled(mode === 'edit' && !layer.locked)
        .numberOfTaps(2)
        .maxDelay(240)
        .onEnd((_event, success) => {
          if (success) runOnJS(handleDoubleTap)();
        }),
    [mode, layer.locked, handleDoubleTap]
  );

  const longPressGesture = useMemo(
    () =>
      Gesture.LongPress()
        .enabled(mode === 'edit')
        .minDuration(400)
        .onEnd((_event, success) => {
          if (success) runOnJS(handleLongPress)();
        }),
    [mode, handleLongPress]
  );

  // ── Base-media hold (full-bleed canvas media) ──────────────────────
  // The base media IS the canvas surface. It keeps no transform gestures:
  // a hold fires the parent's compare-to-original on activation and its
  // release end on finalize (finger up, cancel or fail — end is always
  // safe to fire because compare restore is idempotent).
  const baseMediaLongPressGesture = useMemo(
    () =>
      Gesture.LongPress()
        .enabled(mode === 'edit')
        .minDuration(300)
        .onEnd((_event, success) => {
          if (success) runOnJS(handleLongPress)();
        })
        .onFinalize(() => {
          if (onLongPressEnd) runOnJS(onLongPressEnd)();
        }),
    [mode, handleLongPress, onLongPressEnd]
  );

  // ── Simultaneous gestures ──
  // Pan, pinch, and rotation all work together simultaneously so the user
  // can drag + resize + rotate a layer in one fluid motion. Tap,
  // double-tap, and long-press race with the transform gestures so they
  // don't fire mid-drag.
  //
  // NOTE — tap latency: `Gesture.Exclusive(doubleTap, tap)` intentionally
  // delays single taps by up to the double-tap window (maxDelay 240ms) so
  // a tap is never misread as the first half of a double-tap-to-edit.
  // That is standard IG/Snap grammar: selection commits ~240ms after
  // finger-up. Deliberate, not a bug — do not "fix" it by racing tap
  // immediately unless double-tap-to-edit is removed.
  const composedGesture = useMemo(
    () => baseMedia
      ? Gesture.Race(
        baseMediaLongPressGesture,
        Gesture.Exclusive(doubleTapGesture, tapGesture),
      )
      : Gesture.Race(
        Gesture.Simultaneous(panGesture, pinchGesture, rotationGesture),
        longPressGesture,
        Gesture.Exclusive(doubleTapGesture, tapGesture),
      ),
    [baseMedia, baseMediaLongPressGesture, panGesture, pinchGesture, rotationGesture, tapGesture, doubleTapGesture, longPressGesture]
  );

  return { composedGesture, panGesture, gestureBadge, beginManipulation, finishManipulation, session, pendingTransform };
}
