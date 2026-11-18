/**
 * useLayerPinning — composer-level state for Snap-style object pinning.
 *
 * Grammar (mirrors Snapchat's press-and-hold-to-pin):
 *   1. Select a sticker/overlay → floating menu → "Pin to object".
 *   2. The layer becomes the armed pin source (pinArmedLayerId) and a
 *      hint pill appears on the canvas.
 *   3. The user drags it; sibling layers outline on hover (UI thread).
 *   4. Releasing over a target writes `layer.pin = { layerId, anchor }`
 *      plus the resolved transform in ONE commit — the anchor is the
 *      drop point mapped into the target's local box, so the sticker
 *      lands exactly where it was dropped and then follows the target.
 *   5. Dragging a pinned layer normally unpins it (gesture layer); the
 *      menu's "Unpin" freezes it at its current resolved pose.
 *
 * All math delegates to engine/pinResolver — the same module
 * evaluateScene, the canvas playback hook, and the exporters share, so
 * edit, preview, viewer, thumbnail, and export can never disagree.
 */
import { useCallback, useMemo, useState } from 'react';

import type { CreatorLayer, CreatorPage } from '../core/projectStore/composition';
import {
  anchorFromCanvasPoint,
  resolveAnimatedTransform,
  type PinResolveContext,
} from '../engine/pinResolver';
import type { LayerFloatingMenuAction } from '../controls/LayerFloatingMenu';
import type { useHaptic } from '../../hooks/useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';

type Haptic = ReturnType<typeof useHaptic>;

export interface UseLayerPinningOptions {
  /** The authored page — pin target lookup + commit writes. */
  page: CreatorPage | undefined;
  canvasWidth: number;
  canvasHeight: number;
  /** Clip-relative playhead ms — undefined in static composers (Look
   *  without a playback clock resolves the authored pose). */
  clipTimeMs?: number;
  /** The page's authored duration — progress-keyed target motion. */
  pageDurationMs?: number;
  /** Document update — (layerId, partial updates, commit label). */
  updateLayer: (id: string, updates: Partial<CreatorLayer>, label?: string) => void;
  /** Optional haptic engine for pin/unpin feedback. */
  haptic?: Haptic;
}

export interface UseLayerPinningResult {
  /** The armed pin-source layer id, or null when no pin drag is pending. */
  pinArmedLayerId: string | null;
  /** Arm a layer for pinning (floating-menu "Pin to object"). */
  armPin: (layerId: string) => void;
  /** Clear the armed state (canvas background press, successful pin). */
  disarmPin: () => void;
  /** Pin-drag release over a target — resolves anchor + transform and
   *  commits in one update. Called by CreatorCanvas's onPinCommit. */
  handlePinCommit: (layerId: string, targetLayerId: string, dropX: number, dropY: number) => void;
  /** Freeze a pinned layer at its current resolved pose (menu "Unpin"). */
  unpinLayer: (layerId: string) => void;
  /** Floating-menu actions for the selected layer — "Pin to object" /
   *  "Unpin". Caller appends these to its existing action list. */
  pinMenuActions: (selectedLayer: CreatorLayer | null) => LayerFloatingMenuAction[];
}

export function useLayerPinning({
  page,
  canvasWidth,
  canvasHeight,
  clipTimeMs,
  pageDurationMs,
  updateLayer,
  haptic,
}: UseLayerPinningOptions): UseLayerPinningResult {
  const { t } = useAppTranslation('creator');
  const [pinArmedLayerId, setPinArmedLayerId] = useState<string | null>(null);

  const layersById = useMemo(() => {
    if (!page) return undefined;
    return new Map(page.layers.map((l) => [l.id, l]));
  }, [page]);

  const pinContext = useCallback((): PinResolveContext => ({
    clipTimeMs,
    pageDurationMs,
    viewport: { width: canvasWidth, height: canvasHeight },
    layersById,
  }), [clipTimeMs, pageDurationMs, canvasWidth, canvasHeight, layersById]);

  const armPin = useCallback((layerId: string) => {
    setPinArmedLayerId(layerId);
    haptic?.light();
  }, [haptic]);

  const disarmPin = useCallback(() => {
    setPinArmedLayerId((current) => (current === null ? current : null));
  }, []);

  const handlePinCommit = useCallback(
    (layerId: string, targetLayerId: string, dropX: number, dropY: number) => {
      setPinArmedLayerId(null);
      if (!page || !layersById) return;
      const layer = layersById.get(layerId);
      const target = layersById.get(targetLayerId);
      // Self-pin and missing targets are no-ops — the drag falls back to
      // a normal move only when the gesture layer didn't intercept it;
      // here we simply refuse to write a meaningless pin.
      if (!layer || !target || layer.id === target.id) return;
      const ctx = pinContext();
      const anchor = anchorFromCanvasPoint(target, { x: dropX, y: dropY }, ctx);
      // Bake the CURRENT resolved pose into x/y as the authored fallback —
      // if the target is ever deleted the sticker stays exactly where the
      // pin left it instead of jumping to a stale position. scale/
      // rotation stay authored: they are the pin-relative offsets the
      // resolver composes, not absolute values.
      const placed = resolveAnimatedTransform(
        { ...layer, pin: { layerId: target.id, anchor } },
        ctx,
      );
      updateLayer(
        layerId,
        {
          pin: { layerId: target.id, anchor },
          x: placed.x,
          y: placed.y,
          manuallyPositioned: true,
        },
        t('pinning.commitLabel'),
      );
      haptic?.light();
    },
    [page, layersById, pinContext, updateLayer, haptic, t],
  );

  const unpinLayer = useCallback(
    (layerId: string) => {
      if (!layersById) return;
      const layer = layersById.get(layerId);
      if (!layer?.pin) return;
      // Resolve WITH the pin still set → the transform the sticker is
      // glued at right now; write it as the authored pose, then drop the
      // pin. Remove the transform tracks that were dormant while pinned,
      // otherwise the next playback tick would reactivate their old pose
      // and jump away from this frozen transform. Opacity remains an
      // independent animation and keeps running.
      const placed = resolveAnimatedTransform(layer, pinContext());
      const remainingKeyframes = layer.keyframes?.filter(
        (keyframe) => !['position', 'positionX', 'positionY', 'scale', 'rotation'].includes(keyframe.property),
      );
      // Transform motion is part of `placed`; leaving it enabled would
      // apply that transform again after the pin is removed. Keep the
      // rest of the media payload intact. grid-zoom is a layout effect,
      // so it is independent of the transform being frozen here.
      const payload = layer.type === 'media'
        && layer.payload.motionEffect
        && layer.payload.motionEffect.intensity > 0
        && layer.payload.motionEffect.id !== 'grid-zoom'
        ? { ...layer.payload, motionEffect: undefined }
        : undefined;
      updateLayer(
        layerId,
        {
          pin: undefined,
          x: placed.x,
          y: placed.y,
          scale: placed.scale,
          rotation: placed.rotationDeg,
          keyframes: remainingKeyframes?.length ? remainingKeyframes : undefined,
          ...(payload ? { payload } : {}),
          manuallyPositioned: true,
        },
        t('pinning.unpinCommitLabel'),
      );
      haptic?.light();
    },
    [layersById, pinContext, updateLayer, haptic, t],
  );

  const pinMenuActions = useCallback(
    (selectedLayer: CreatorLayer | null): LayerFloatingMenuAction[] => {
      if (!selectedLayer || selectedLayer.locked) return [];
      if (selectedLayer.pin) {
        return [
          {
            id: 'unpin',
            icon: 'pin-outline',
            label: t('pinning.unpin'),
            onPress: () => unpinLayer(selectedLayer.id),
          },
        ];
      }
      return [
        {
          id: 'pin',
          icon: 'pin',
          label: t('pinning.pinToObject'),
          disabled: pinArmedLayerId === selectedLayer.id,
          onPress: () => armPin(selectedLayer.id),
        },
      ];
    },
    [pinArmedLayerId, armPin, unpinLayer, t],
  );

  return {
    pinArmedLayerId,
    armPin,
    disarmPin,
    handlePinCommit,
    unpinLayer,
    pinMenuActions,
  };
}
