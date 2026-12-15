/**
 * usePosterEffects — Effects system hook for the Poster composer.
 *
 * Extracted from PosterComposerScreen to separate the effects subsystem
 * (filter selection, manual adjustments, auto-adjust, live filter preview
 * revert, and the swipe-to-filter HUD animation) from the screen's
 * rendering orchestration.
 *
 * The hook is self-contained: it accepts the selected layer, the current
 * page (for the swipe-to-filter media fallback), the active bottom surface
 * (to drive the live-preview revert effect), the `updateLayer` mutation
 * (history-pushing) and `updateLayerLive` mutation (no-history, for live
 * previews) from CreatorContext, and the haptic engine. It returns all
 * derived effect state plus handlers. The screen consumes these values
 * to render the effects bottom sheet and the filter HUD pill.
 *
 * Pattern follows useLookEffects.ts.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { Motion } from '../../theme/motionTokens';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import type { CreatorDocument, CreatorLayer, CreatorPage, EffectNode } from '../core/projectStore/composition';
import type { AdjustNode, AdjustParameterId } from '../tools/effects';
import { applyEffectsStackToAllMediaLayers } from '../tools/effects/effectBatchOps';
import {
  ADJUST_PARAM_MAP,
  FILTER_PRESETS,
  computeAutoAdjust,
  isAutoAdjustNode,
  isFallbackPreset,
} from '../tools/effects';
import {
  buildFilterEffectNode,
  resolveFilterSelection,
  getPresetFilter,
  withPresetAmount,
  withPresetFilter,
} from '../tools/effects/filterNode';
import {
  isIdentityFilterId,
} from '../../../modules/thryft-media-export/src/namedFilters';
import { cubeLutTextToRecipeNode } from '../tools/effects/lutCube';
import { pickCubeLutFile } from '../tools/effects/lutFileImport';
import {
  getAppliedLut,
  lutImportErrorText,
  withLutNode,
} from '../tools/effects/lutRecipeNodes';
import type { LutRecipeNode } from '../tools/effects/lutCube';
import { useToast } from '../../context/ToastContext';
import type { useHaptic } from '../../hooks/useHaptic';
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
 * Used for live filter previews that must not spam the undo stack.
 */
type UpdateLayerLiveFn = (
  id: string,
  updates: Partial<CreatorLayer>,
) => void;

/**
 * The haptic engine returned by useHaptic.
 */
type Haptic = ReturnType<typeof useHaptic>;

/**
 * The active bottom surface. The hook only acts on the 'effects' state
 * (sheet open/close) to drive the live-preview revert effect.
 */
type BottomSurface = 'tools' | 'timeline' | 'effects' | null;

// ── Hook ─────────────────────────────────────────────────────────────

export function usePosterEffects(
  selectedLayer: CreatorLayer | null,
  page: CreatorPage | null,
  bottomSurface: BottomSurface,
  updateLayer: UpdateLayerFn,
  updateLayerLive: UpdateLayerLiveFn,
  haptic: Haptic,
  /** Whole-document state + history commit — the batch "apply to all"
   *  ops transform every media layer at once, so they cannot go through
   *  the per-layer updateLayer path. */
  document: CreatorDocument,
  commitDocument: (doc: CreatorDocument, label: string) => void,
  /** Canvas manipulation flag — a stray frame swipe arriving while a
   *  layer gesture is live must never write a filter onto the media
   *  layer (defence-in-depth behind the swipe's UI-thread veto). */
  manipulationActiveSV?: SharedValue<number>,
) {
  const { t } = useAppTranslation('creator');
  const { show } = useToast();
  const reducedMotion = useReducedMotion();
  // ── Derived media layer & effect state ────────────────────────────
  const selectedMediaLayer: MediaLayer | null =
    selectedLayer?.type === 'media' ? selectedLayer : null;
  const effectsSourceUri = selectedMediaLayer?.payload.mediaUri ?? '';
  const currentEffects = useMemo<EffectNode[]>(
    () => selectedMediaLayer?.payload.effects ?? [],
    [selectedMediaLayer],
  );

  // ── Selected filter ID (from the effect stack) ────────────────────
  // Read through the same bridge that writes filter nodes, so the id the rail is asked to
  // highlight is expressed in the rail's own vocabulary — including a layer whose node names
  // "no change" under the older alias.
  const selectedFilterId = useMemo(
    () => resolveFilterSelection(currentEffects),
    [currentEffects],
  );

  // AI/style effects are stored as filter nodes with a namespaced id
  // (`ai:<effectId>`) resolved via AIEffectRegistry at draw time.
  const activeAIEffectId = useMemo(() => {
    const aiNode = currentEffects.find(
      (n) => n.type === 'filter' && n.id.startsWith('ai:'),
    );
    return aiNode?.type === 'filter' ? aiNode.id.slice(3) : null;
  }, [currentEffects]);

  // ── Current filter intensity (from the effect stack) ──────────────
  // A local `liveFilterAmount` overrides the committed amount during
  // slider drag for immediate UI response; it resets to null on commit.
  const currentFilterAmount = useMemo(() => {
    const filterNode = getPresetFilter(currentEffects);
    return filterNode?.type === 'filter' ? filterNode.amount : 1;
  }, [currentEffects]);

  const [liveFilterAmount, setLiveFilterAmount] = useState<number | null>(null);
  const filterAmount = liveFilterAmount ?? currentFilterAmount;

  // ── Live filter preview (Snapchat/Instagram pattern) ─────────────────
  // While the user scrolls the effect rail, the centred filter is applied to
  // the full canvas as a TRANSIENT preview (no history entry) via
  // updateLayerLive. Tapping a thumbnail commits via handleEffectFilterSelect
  // (history entry) and clears the preview. When the effects sheet closes
  // without a commit, the preview is reverted to the last committed filter.
  // `committedFilterNodeRef` captures the whole committed filter node —
  // including its baked `recipe` — the moment the sheet opens, so a
  // revert restores the exact authored node instead of rebuilding a
  // recipe-less stub that would silently drop registry effects.
  const committedFilterNodeRef = useRef<{ layerId: string; node: EffectNode | undefined } | null>(null);

  // Capture the committed filter node when the effects sheet opens;
  // revert any uncommitted preview when it closes.
  useEffect(() => {
    if (bottomSurface === 'effects') {
      // No preview has mutated the layer yet, so the stack's filter node
      // is the committed (history) value.
      const committed = getPresetFilter(currentEffects);
      committedFilterNodeRef.current = selectedMediaLayer ? { layerId: selectedMediaLayer.id, node: committed } : null;
    } else {
      // Sheet closed — restore the committed filter on the layer (no history
      // entry) if a different filter was applied during the session.
      const committed = committedFilterNodeRef.current;
      const committedNode = committed?.node;
      // Both sides read through the same bridge. The committed node and the live stack are
      // compared as rail selections, so a committed node that names "no change" under the older
      // alias is not treated as a change the sheet has to undo.
      const committedSelection = resolveFilterSelection(committedNode ? [committedNode] : []);
      if (selectedMediaLayer && committed?.layerId === selectedMediaLayer.id && committedSelection !== selectedFilterId) {
        const revertedEffects = withPresetFilter(currentEffects, committedNode);
        updateLayerLive(selectedMediaLayer.id, {
          type: 'media',
          payload: { ...selectedMediaLayer.payload, effects: revertedEffects },
        });
      }
      committedFilterNodeRef.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bottomSurface]);

  // ── Current manual adjustments ────────────────────────────────────
  const currentAdjustments = useMemo<Partial<Omit<AdjustNode, 'type'>>>(() => {
    const adjustNode = currentEffects.find((n) => n.type === 'adjust');
    if (adjustNode?.type !== 'adjust') return {};
    const { type: _t, ...rest } = adjustNode;
    return rest;
  }, [currentEffects]);

  // ── Filter select handler ─────────────────────────────────────────
  const handleEffectFilterSelect = useCallback((presetId: string) => {
    if (!selectedMediaLayer) return;
    const filterNode = buildFilterEffectNode(presetId);
    const newEffects = withPresetFilter(currentEffects, filterNode);
    updateLayer(selectedMediaLayer.id, {
      type: 'media',
      payload: { ...selectedMediaLayer.payload, effects: newEffects },
    }, t('composer.history.applyFilter'));
    // Record the new committed filter so a subsequent panel close does not
    // revert it.
    committedFilterNodeRef.current = { layerId: selectedMediaLayer.id, node: filterNode };
  }, [selectedMediaLayer, currentEffects, updateLayer, t]);

  // ── Filter intensity handlers ─────────────────────────────────────
  // Live: updates the filter node's `amount` without pushing to history
  // so the slider drag doesn't spam the undo stack. Commit: pushes one
  // history entry on finger-up. (Parity with useLookEffects.)
  const handleEffectIntensityChange = useCallback(
    (value: number) => {
      if (!selectedMediaLayer) return;
      setLiveFilterAmount(value);
      const newEffects: EffectNode[] = withPresetAmount(currentEffects, value);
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
      const newEffects: EffectNode[] = withPresetAmount(currentEffects, value);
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

  // ── AI/style effect apply / remove ────────────────────────────────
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

  // ── Adjust change handler (live, no history) ──────────────────────
  // Slider drags must not push a history entry per bucket — they go
  // through updateLayerLive; the single undo step is pushed on finger-up
  // by handleEffectAdjustCommit. (Parity with useLookEffects.)
  const handleEffectAdjustChange = useCallback((parameter: string, value: number) => {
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
  }, [selectedMediaLayer, currentEffects, updateLayerLive]);

  // ── Adjust commit handler (one history entry on finger-up) ────────
  const handleEffectAdjustCommit = useCallback((parameter: string, value: number) => {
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
    updateLayer(selectedMediaLayer.id, {
      type: 'media',
      payload: { ...selectedMediaLayer.payload, effects: newEffects },
    }, t('composer.history.adjustPhoto'));
  }, [selectedMediaLayer, currentEffects, updateLayer, t]);

  // ── Reset adjustments handler ─────────────────────────────────────
  const handleEffectReset = useCallback(() => {
    if (!selectedMediaLayer) return;
    const newEffects = currentEffects.filter((n) => n.type !== 'adjust');
    updateLayer(selectedMediaLayer.id, {
      type: 'media',
      payload: { ...selectedMediaLayer.payload, effects: newEffects },
    }, t('composer.history.resetAdjustments'));
  }, [selectedMediaLayer, currentEffects, updateLayer, t]);

  // ── Imported .cube LUT ───────────────────────────────────────────
  // Persisted as a `lut` recipe node inside a dedicated filter carrier
  // (lutRecipeNodes.ts) — the same sibling-of-preset contract as curves,
  // so it renders identically in preview, Skia export and backend. One
  // history entry per successful import; a failed parse/read toasts the
  // honest reason and writes nothing.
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
      // The file parsed but grades nothing — say so instead of claiming
      // an applied look that would render as the untouched frame.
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
  // adjust node (Instagram Edits August 2026 parity).
  const autoAdjustActive = useMemo(() => {
    const adjust = currentEffects.find((n) => n.type === 'adjust');
    return adjust ? isAutoAdjustNode(adjust) : false;
  }, [currentEffects]);

  // Auto-adjust runs real pixel analysis (`computeAutoAdjust`) — genuine
  // async work. The busy flag feeds the button's loading state and the ref
  // guards re-entry synchronously (a fast double-tap before the re-render
  // would otherwise start two analyses whose results race).
  const autoAdjustBusyRef = useRef(false);
  const [isAutoAdjusting, setIsAutoAdjusting] = useState(false);
  // Whether the last applied auto-adjust came from real pixel analysis.
  // `null` = no auto-adjust has run in this session yet, so the label falls
  // back to the honest default rather than claiming analysis that has not
  // happened. Set from the computeAutoAdjust result — never from a global.
  const [autoAdjustWasReal, setAutoAdjustWasReal] = useState<boolean | null>(null);

  // Whether the applied auto-adjust was measured or preset — read from the
  // DOCUMENT, not from call memory. `autoAdjustWasReal` is volatile: it
  // resets to null on relaunch, so a draft reopened with a curated preset
  // still on the layer would otherwise be labelled "Auto", claiming an
  // analysis that ran in a previous session. The node itself is durable and
  // says which it is (AGENTS.md §11). Call state only decides the label for
  // a layer that has no auto-adjust node yet.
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
      updateLayer(selectedMediaLayer.id, {
        type: 'media',
        payload: { ...selectedMediaLayer.payload, effects: newEffects },
      }, t('composer.history.removeAutoAdjust'));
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
      updateLayer(selectedMediaLayer.id, {
        type: 'media',
        payload: { ...selectedMediaLayer.payload, effects: newEffects },
      }, t('composer.history.applyAutoAdjust'));
    } finally {
      autoAdjustBusyRef.current = false;
      setIsAutoAdjusting(false);
    }
  }, [selectedMediaLayer, currentEffects, updateLayer, effectsSourceUri, t]);

  // ── Filter HUD (swipe-to-filter indicator) ─────────────────────────
  // Animated pill shown when the user swipes horizontally on a single-frame
  // poster to cycle live Skia filters (Instagram/Snapchat parity).
  const [filterHudName, setFilterHudName] = useState<string | null>(null);
  const filterHudOpacitySV = useSharedValue(0);
  const filterHudScaleSV = useSharedValue(0.85);
  const filterHudTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // §37.8: the 900ms HUD fade must not fire after unmount.
  useEffect(() => () => {
    if (filterHudTimeoutRef.current) clearTimeout(filterHudTimeoutRef.current);
  }, []);
  const filterHudAnimatedStyle = useAnimatedStyle(() => ({
    opacity: filterHudOpacitySV.value,
    transform: [{ scale: filterHudScaleSV.value }],
  }));

  // ── Swipe-to-filter (single-frame story/poster) ───────────────────
  // Cycles through FILTER_PRESETS on horizontal swipe when there is only one
  // frame. Applies the filter to the selected media layer (or the first media
  // layer on the page when nothing is selected) and animates the HUD pill.
  const cycleFilter = useCallback((direction: 'next' | 'prev') => {
    // A layer manipulation owns this touch — never treat it as a
    // swipe-to-filter (e.g. a stray pan finalizing on release).
    if (manipulationActiveSV && manipulationActiveSV.value === 1) return;
    const targetMedia = (selectedLayer?.type === 'media' ? selectedLayer : page?.layers?.find((l) => l.type === 'media')) ?? null;
    if (!targetMedia || targetMedia.type !== 'media') return;
    const layerEffects: EffectNode[] = targetMedia.payload.effects ?? [];
    // An unfiltered layer, and a layer whose node names "no change" under either spelling, both
    // resolve to the catalog's identity preset: the next stop on the cycle is the first real look.
    const currentSelection = resolveFilterSelection(layerEffects);
    let idx = FILTER_PRESETS.findIndex((p) => p.id === currentSelection);
    if (idx < 0) idx = 0;
    const nextIdx = direction === 'next'
      ? (idx + 1) % FILTER_PRESETS.length
      : (idx - 1 + FILTER_PRESETS.length) % FILTER_PRESETS.length;
    const nextPreset = FILTER_PRESETS[nextIdx];
    const newEffects = withPresetFilter(layerEffects,
      isIdentityFilterId(nextPreset.id) ? undefined : buildFilterEffectNode(nextPreset.id));
    updateLayer(targetMedia.id, {
      type: 'media',
      payload: { ...targetMedia.payload, effects: newEffects },
    }, t('composer.history.applyFilter'));
    haptic.selection();
    setFilterHudName(nextPreset.name.toUpperCase());
    // Reduced motion: the HUD swaps instantly — no fade/scale travel.
    filterHudOpacitySV.value = withTiming(1, { duration: reducedMotion ? 0 : Motion.duration.deleteDismiss });
    filterHudScaleSV.value = withTiming(1, { duration: reducedMotion ? 0 : Motion.duration.normal });
    if (filterHudTimeoutRef.current) clearTimeout(filterHudTimeoutRef.current);
    filterHudTimeoutRef.current = setTimeout(() => {
      filterHudOpacitySV.value = withTiming(0, { duration: reducedMotion ? 0 : Motion.duration.slow });
      filterHudScaleSV.value = withTiming(0.9, { duration: reducedMotion ? 0 : Motion.duration.slow });
    }, 900);
  }, [selectedLayer, page, updateLayer, haptic, filterHudOpacitySV, filterHudScaleSV, manipulationActiveSV, reducedMotion, t]);

  // ── Apply to all (batch) ──────────────────────────────────────────
  // Copies the selected media layer's whole effect stack onto every media
  // layer in the document — the reference editors' "Apply all". One
  // history entry via commitDocument; the pure transform lives in
  // tools/effects/effectBatchOps (unit-tested, surface-agnostic).
  const mediaLayerCount = useMemo(
    () =>
      document.pages.reduce(
        (n, p) => n + p.layers.filter((l) => l.type === 'media').length,
        0,
      ),
    [document],
  );
  const canApplyEffectsToAll =
    selectedMediaLayer != null && mediaLayerCount >= 2;
  const handleApplyEffectsToAll = useCallback(() => {
    if (!selectedMediaLayer || !canApplyEffectsToAll) return;
    const next = applyEffectsStackToAllMediaLayers(document, selectedMediaLayer.id);
    if (next === document) return;
    haptic.light();
    commitDocument(next, t('composer.history.applyToAll'));
  }, [document, selectedMediaLayer, canApplyEffectsToAll, commitDocument, haptic, t]);

  return {
    selectedMediaLayer,
    effectsSourceUri,
    currentEffects,
    selectedFilterId,
    currentAdjustments,
    autoAdjustActive,
    activeAIEffectId,
    filterAmount,
    canApplyEffectsToAll,
    handleApplyEffectsToAll,
    handleEffectFilterSelect,
    handleEffectIntensityChange,
    handleEffectIntensityCommit,
    handleEffectAdjustChange,
    handleEffectAdjustCommit,
    handleEffectReset,
    currentLut,
    handleLutImport,
    handleLutRemove,
    handleAIEffectApply,
    handleAIEffectRemove,
    handleAutoAdjust,
    isAutoAdjusting,
    /** Whether the applied auto-adjust came from real pixel analysis.
     *  Derived from the document, so it stays truthful across a relaunch. */
    autoAdjustWasReal: autoAdjustIsReal,
    filterHudName,
    filterHudAnimatedStyle,
    cycleFilter,
  };
}
