/**
 * useLookEffects — Effects system hook for the Look composer.
 *
 * Extracted from LookComposerScreen to separate the effects subsystem
 * (effect node management, auto-adjust computation, effect
 * application/removal handlers) from the screen's rendering orchestration.
 *
 * The hook is self-contained: it accepts the selected layer, the
 * `updateLayer` mutation (history-pushing) and `updateLayerLive` mutation
 * (no-history, for live drag previews) from CreatorContext, and returns
 * all derived effect state plus handlers. The screen consumes these
 * values to render the effects bottom surface and wire the AIEffectBrowserSheet.
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import type { CreatorLayer, EffectNode } from '../core/projectStore/composition';
import type { AdjustNode, AdjustParameterId } from '../tools/effects';
import { ADJUST_PARAM_MAP, computeAutoAdjust, isAutoAdjustNode, isFallbackPreset } from '../tools/effects';
import {
  buildFilterEffectNode,
  resolveFilterSelection,
  getPresetFilter,
  withPresetAmount,
  withPresetFilter,
} from '../tools/effects/filterNode';
import { cubeLutTextToRecipeNode } from '../tools/effects/lutCube';
import { pickCubeLutFile } from '../tools/effects/lutFileImport';
import {
  getAppliedLut,
  lutImportErrorText,
  withLutNode,
} from '../tools/effects/lutRecipeNodes';
import type { LutRecipeNode } from '../tools/effects/lutCube';
import { useToast } from '../../context/ToastContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// ── Types ────────────────────────────────────────────────────────────

/**
 * The media layer extracted from the selected layer, or null when the
 * selection is not a media layer.
 */
type MediaLayer = Extract<CreatorLayer, { type: 'media' }>;

/**
 * The mutation signature from CreatorContext.updateLayer (history-pushing).
 */
type UpdateLayerFn = (
  id: string,
  updates: Partial<CreatorLayer>,
  label?: string,
) => void;

/**
 * The mutation signature from CreatorContext.updateLayerLive (no-history).
 * Used for live drag previews that must not spam the undo stack.
 */
type UpdateLayerLiveFn = (
  id: string,
  updates: Partial<CreatorLayer>,
) => void;

// ── Hook ─────────────────────────────────────────────────────────────

export function useLookEffects(
  selectedLayer: CreatorLayer | null,
  updateLayer: UpdateLayerFn,
  updateLayerLive: UpdateLayerLiveFn,
) {
  const { t } = useAppTranslation('creator');
  const { show } = useToast();
  // ── Derived media layer & effect state ────────────────────────────
  const selectedMediaLayer: MediaLayer | null =
    selectedLayer?.type === 'media' ? selectedLayer : null;
  const effectsSourceUri = selectedMediaLayer?.payload.mediaUri ?? '';
  // Memoized so `?? []` doesn't mint a fresh array each render — the 14
  // downstream memos/callbacks key on this reference.
  const currentEffects: EffectNode[] = useMemo(
    () => selectedMediaLayer?.payload.effects ?? [],
    [selectedMediaLayer],
  );

  // ── Selected filter ID (from the effect stack) ────────────────────
  // Read through the same bridge that writes filter nodes, so the id the rail is asked to
  // highlight is expressed in the rail's own vocabulary: an unfiltered layer, and a layer whose
  // node names "no change" under the older alias, both resolve to the catalog's identity preset.
  const selectedFilterId = useMemo(
    () => resolveFilterSelection(currentEffects),
    [currentEffects],
  );

  // ── Active AI effect ID (filter nodes prefixed `ai:`) ─────────────
  const activeAIEffectId = useMemo(() => {
    const aiNode = currentEffects.find(
      (n) => n.type === 'filter' && n.id.startsWith('ai:'),
    );
    return aiNode?.type === 'filter' ? aiNode.id.slice(3) : null;
  }, [currentEffects]);

  // ── Current filter intensity (from the effect stack) ──────────────
  // Derived from the filter node's `amount`. A local `liveFilterAmount`
  // overrides this during slider drag for immediate UI response; it
  // resets to null on commit so the derived value re-syncs.
  const currentFilterAmount = useMemo(() => {
    const filterNode = getPresetFilter(currentEffects);
    return filterNode?.type === 'filter' ? filterNode.amount : 1;
  }, [currentEffects]);

  const [liveFilterAmount, setLiveFilterAmount] = useState<number | null>(null);
  const filterAmount = liveFilterAmount ?? currentFilterAmount;

  // ── Current manual adjustments ────────────────────────────────────
  const currentAdjustments = useMemo<Partial<Omit<AdjustNode, 'type'>>>(() => {
    const adjustNode = currentEffects.find((n) => n.type === 'adjust');
    if (adjustNode?.type !== 'adjust') return {};
    const { type: _t, ...rest } = adjustNode;
    return rest;
  }, [currentEffects]);

  // ── Filter select handler ─────────────────────────────────────────
  const handleEffectFilterSelect = useCallback(
    (presetId: string) => {
      if (!selectedMediaLayer) return;
      setLiveFilterAmount(null);
      const newEffects = withPresetFilter(currentEffects, buildFilterEffectNode(presetId));
      updateLayer(
        selectedMediaLayer.id,
        {
          type: 'media',
          payload: { ...selectedMediaLayer.payload, effects: newEffects },
        },
        t('composer.history.applyFilter'),
      );
    },
    [selectedMediaLayer, currentEffects, updateLayer, t],
  );

  // ── Filter intensity handlers ─────────────────────────────────────
  // Live: updates the filter node's `amount` without pushing to history
  // so the slider drag doesn't spam the undo stack. Commit: pushes one
  // history entry on finger-up.
  const handleEffectIntensityChange = useCallback(
    (value: number) => {
      if (!selectedMediaLayer) return;
      setLiveFilterAmount(value);
      const newEffects = withPresetAmount(currentEffects, value);
      updateLayerLive(selectedMediaLayer.id, {
        type: 'media',
        payload: { ...selectedMediaLayer.payload, effects: newEffects },
      });
    },
    [selectedMediaLayer, currentEffects, updateLayerLive],
  );

  const handleEffectIntensityCommit = useCallback(
    (value: number) => {
      if (!selectedMediaLayer) return;
      setLiveFilterAmount(null);
      const newEffects = withPresetAmount(currentEffects, value);
      updateLayer(
        selectedMediaLayer.id,
        {
          type: 'media',
          payload: { ...selectedMediaLayer.payload, effects: newEffects },
        },
        t('composer.history.adjustFilterIntensity'),
      );
    },
    [selectedMediaLayer, currentEffects, updateLayer, t],
  );

  // ── Adjust change handler (live, no history) ──────────────────────
  // Builds a typed AdjustNode explicitly — no Record<string, unknown>
  // cast. The parameter is validated against the known adjust parameter
  // map before mutation. Uses updateLayerLive so slider drags don't
  // create per-frame history entries.
  const handleEffectAdjustChange = useCallback(
    (parameter: string, value: number) => {
      if (!selectedMediaLayer) return;
      if (!(parameter in ADJUST_PARAM_MAP)) return;
      const existingAdjust = currentEffects.find((n) => n.type === 'adjust');
      const base: AdjustNode = existingAdjust?.type === 'adjust'
        ? { ...existingAdjust }
        : { type: 'adjust' };
      const newAdjust: AdjustNode = {
        ...base,
        [parameter as AdjustParameterId]: value,
      };
      const newEffects: EffectNode[] = [
        ...currentEffects.filter((n) => n.type !== 'adjust'),
        newAdjust,
      ];
      updateLayerLive(selectedMediaLayer.id, {
        type: 'media',
        payload: { ...selectedMediaLayer.payload, effects: newEffects },
      });
    },
    [selectedMediaLayer, currentEffects, updateLayerLive],
  );

  // ── Adjust commit handler (one history entry on finger-up) ────────
  // Batches a live adjustment drag into a single undo step. Re-reads
  // the current effect stack (which already reflects the live updates)
  // and pushes one labelled history entry.
  const handleEffectAdjustCommit = useCallback(
    (parameter: string, value: number) => {
      if (!selectedMediaLayer) return;
      if (!(parameter in ADJUST_PARAM_MAP)) return;
      const existingAdjust = currentEffects.find((n) => n.type === 'adjust');
      const base: AdjustNode = existingAdjust?.type === 'adjust'
        ? { ...existingAdjust }
        : { type: 'adjust' };
      const newAdjust: AdjustNode = {
        ...base,
        [parameter as AdjustParameterId]: value,
      };
      const newEffects: EffectNode[] = [
        ...currentEffects.filter((n) => n.type !== 'adjust'),
        newAdjust,
      ];
      updateLayer(
        selectedMediaLayer.id,
        {
          type: 'media',
          payload: { ...selectedMediaLayer.payload, effects: newEffects },
        },
        t('composer.history.adjustPhoto'),
      );
    },
    [selectedMediaLayer, currentEffects, updateLayer, t],
  );

  // ── Reset adjustments handler ─────────────────────────────────────
  const handleEffectReset = useCallback(() => {
    if (!selectedMediaLayer) return;
    const newEffects = currentEffects.filter((n) => n.type !== 'adjust');
    updateLayer(
      selectedMediaLayer.id,
      {
        type: 'media',
        payload: { ...selectedMediaLayer.payload, effects: newEffects },
      },
      t('composer.history.resetAdjustments'),
    );
  }, [selectedMediaLayer, currentEffects, updateLayer, t]);

  // ── Imported .cube LUT — same persisted recipe-carrier contract as
  // the poster surface (lutRecipeNodes.ts). One history entry per
  // successful import; failures toast the honest reason, write nothing.
  const currentLut = useMemo<LutRecipeNode | null>(
    () => getAppliedLut(currentEffects),
    [currentEffects],
  );

  const handleLutImport = useCallback(async () => {
    if (!selectedMediaLayer) return;
    const picked = await pickCubeLutFile();
    if (picked.kind === 'cancelled') return;
    if (picked.kind === 'too-large') {
      show(t('effects.lut.errors.tooLarge'), 'error');
      return;
    }
    if (picked.kind !== 'ok') {
      show(t('effects.lut.errors.generic'), 'error');
      return;
    }
    let lutNode: LutRecipeNode | null;
    try {
      lutNode = cubeLutTextToRecipeNode(picked.text);
    } catch (error) {
      show(lutImportErrorText(t, error), 'error');
      return;
    }
    if (!lutNode) {
      show(t('effects.lut.errors.identity'), 'info');
      return;
    }
    updateLayer(selectedMediaLayer.id, {
      type: 'media',
      payload: {
        ...selectedMediaLayer.payload,
        effects: withLutNode(currentEffects, lutNode),
      },
    }, t('composer.history.importLut'));
  }, [selectedMediaLayer, currentEffects, updateLayer, show, t]);

  const handleLutRemove = useCallback(() => {
    if (!selectedMediaLayer) return;
    updateLayer(selectedMediaLayer.id, {
      type: 'media',
      payload: {
        ...selectedMediaLayer.payload,
        effects: withLutNode(currentEffects, null),
      },
    }, t('composer.history.removeLut'));
  }, [selectedMediaLayer, currentEffects, updateLayer, t]);

  // ── Auto-adjust (one-tap color correction) ────────────────────────
  // Toggles the conservative auto-adjust preset on the selected media
  // layer. If the existing adjust node was produced by computeAutoAdjust,
  // tapping removes it; otherwise the auto preset replaces any manual
  // adjust node.
  const autoAdjustActive = useMemo(() => {
    const adjust = currentEffects.find((n) => n.type === 'adjust');
    return adjust ? isAutoAdjustNode(adjust) : false;
  }, [currentEffects]);

  // Auto-adjust runs real pixel analysis (`computeAutoAdjust`) — genuine
  // async work. The busy flag feeds the button's loading state and the ref
  // guards re-entry synchronously (a fast double-tap before the re-render
  // would otherwise start two analyses whose results race). Parity with
  // usePosterEffects.
  const autoAdjustBusyRef = useRef(false);
  const [isAutoAdjusting, setIsAutoAdjusting] = useState(false);
  // Whether the last applied auto-adjust came from real pixel analysis.
  // `null` = no auto-adjust has run in this session yet. Parity with
  // usePosterEffects.
  const [autoAdjustWasReal, setAutoAdjustWasReal] = useState<boolean | null>(null);

  // Whether the applied auto-adjust was measured or preset — read from the
  // DOCUMENT, not from call memory, so a draft reopened after a relaunch is
  // still labelled honestly. Parity with usePosterEffects.
  const autoAdjustIsReal = useMemo(() => {
    const adjust = currentEffects.find((n) => n.type === 'adjust');
    if (!adjust || !isAutoAdjustNode(adjust)) return autoAdjustWasReal ?? true;
    return !isFallbackPreset(adjust);
  }, [currentEffects, autoAdjustWasReal]);

  const handleAutoAdjust = useCallback(async () => {
    if (!selectedMediaLayer || autoAdjustBusyRef.current) return;
    const existing = currentEffects.find((n) => n.type === 'adjust');
    if (existing && isAutoAdjustNode(existing)) {
      // Toggle-off is synchronous — no analysis, no busy state.
      const newEffects = currentEffects.filter((n) => n.type !== 'adjust');
      updateLayer(
        selectedMediaLayer.id,
        {
          type: 'media',
          payload: { ...selectedMediaLayer.payload, effects: newEffects },
        },
        t('composer.history.removeAutoAdjust'),
      );
      return;
    }
    autoAdjustBusyRef.current = true;
    setIsAutoAdjusting(true);
    try {
      const { node: autoNode, realAnalysis } = await computeAutoAdjust(effectsSourceUri);
      setAutoAdjustWasReal(realAnalysis);
      const newEffects: EffectNode[] = [
        ...currentEffects.filter((n) => n.type !== 'adjust'),
        autoNode,
      ];
      updateLayer(
        selectedMediaLayer.id,
        {
          type: 'media',
          payload: { ...selectedMediaLayer.payload, effects: newEffects },
        },
        t('composer.history.applyAutoAdjust'),
      );
    } finally {
      autoAdjustBusyRef.current = false;
      setIsAutoAdjusting(false);
    }
  }, [selectedMediaLayer, currentEffects, updateLayer, effectsSourceUri, t]);

  // ── AI effect apply / remove ──────────────────────────────────────
  // AI effects are stored as composition-schema filter nodes with a
  // namespaced ID (`ai:<effectId>`) so the renderer can resolve them
  // via the AIEffectRegistry at draw time.
  const handleAIEffectApply = useCallback(
    (effectId: string, intensity: number) => {
      if (!selectedMediaLayer) return;
      setLiveFilterAmount(null);
      const newEffects: EffectNode[] = [
        ...currentEffects.filter(
          (n) => n.type !== 'filter' || !n.id.startsWith('ai:'),
        ),
        buildFilterEffectNode(`ai:${effectId}`, intensity),
      ];
      updateLayer(
        selectedMediaLayer.id,
        {
          type: 'media',
          payload: { ...selectedMediaLayer.payload, effects: newEffects },
        },
        t('composer.history.applyAiEffect'),
      );
    },
    [selectedMediaLayer, currentEffects, updateLayer, t],
  );

  const handleAIEffectRemove = useCallback(
    (effectId: string) => {
      if (!selectedMediaLayer) return;
      const newEffects = currentEffects.filter(
        (n) => !(n.type === 'filter' && n.id === `ai:${effectId}`),
      );
      updateLayer(
        selectedMediaLayer.id,
        {
          type: 'media',
          payload: { ...selectedMediaLayer.payload, effects: newEffects },
        },
        t('composer.history.removeAiEffect'),
      );
    },
    [selectedMediaLayer, currentEffects, updateLayer, t],
  );

  return {
    selectedMediaLayer,
    effectsSourceUri,
    currentEffects,
    selectedFilterId,
    activeAIEffectId,
    currentAdjustments,
    filterAmount,
    handleEffectFilterSelect,
    handleEffectIntensityChange,
    handleEffectIntensityCommit,
    handleEffectAdjustChange,
    handleEffectAdjustCommit,
    handleEffectReset,
    currentLut,
    handleLutImport,
    handleLutRemove,
    autoAdjustActive,
    handleAutoAdjust,
    isAutoAdjusting,
    /** Whether the applied auto-adjust came from real pixel analysis.
     *  Derived from the document, so it stays truthful across a relaunch. */
    autoAdjustWasReal: autoAdjustIsReal,
    handleAIEffectApply,
    handleAIEffectRemove,
  };
}
