/**
 * usePosterToolRail — tool rail + overflow cluster for the Poster
 * composer.
 *
 * Extracted from PosterComposerScreen (pure extraction — no behavioral
 * change). Owns the toolGroups memo (buildPosterToolRail), the active
 * ToolContext resolution, the dynamic overflow tool list, the draft
 * export wiring (usePosterDraftExport), and the overflow sections memo.
 */
import { useMemo } from 'react';

import { useAppTranslation } from '../../../i18n/useAppTranslation';
import type { CreatorDocument, CreatorPage } from '../../core/projectStore/composition';
import type { ToolContext, ToolGroup } from '../../core/toolRegistry';
import type { ToolSessionState } from '../../core/toolLifecycle';
import { useToolLifecycle } from '../../core/useToolLifecycle';
import { useContextToolRailModel } from '../../controls/ContextToolRail';
import { buildPosterToolRail } from '../posterToolRailConfig';
import type { BuildPosterToolRailInput } from '../posterToolRailConfig';
import { derivePosterToolContext } from './posterDerived';
import { usePosterDraftExport } from '../usePosterDraftExport';
import { buildPosterOverflowSections, assemblePosterOverflowSections } from './PosterOverflowSurface';
import type { PosterOverflowSection } from './PosterOverflowSurface';
import { CreatorToolRegistry } from '../plugins/CreatorToolRegistry';
import { createSafeZoneToolPlugin, type SafeZoneToolHost } from '../tools/safeZoneToolPlugin';

export interface UsePosterToolRailInput extends Omit<BuildPosterToolRailInput, 't'> {
  /** Whether multi-select mode is active. */
  multiSelectMode: boolean;
  /**
   * D2 — explicit tool-session lifecycle states keyed by tool id. The
   * screen owns one `useToolLifecycle` session per tool that has a real
   * manipulation surface (draw, crop, cutout) and passes the map here; the
   * rail reads it as the single source of truth for selection + press veto
   * instead of inferring state from booleans. Optional: hosts without
   * sessions keep the legacy derivation.
   */
  toolSessions?: Readonly<Record<string, ToolSessionState>>;
  /** Selected layer ids (from CreatorContext). */
  selectedLayerIds: string[];
  /** Whether any page carries video media. */
  hasVideoContent: boolean;
  /** Whether the document has more than one page. */
  hasMultipleFrames: boolean;
  /** Opens the frame organizer tray. */
  setShowFrameTray: (visible: boolean) => void;
  /** The composition document (draft export target). */
  document: CreatorDocument;
  /** The active page (draft export target). */
  page: CreatorPage | undefined;
  /**
   * Deterministic pause at export start — the playback clock's pause,
   * wired at the screen so a draft export never renders a moving frame.
   */
  pausePlayback?: () => void;
}

export function usePosterToolRail(input: UsePosterToolRailInput) {
  const {
    haptic,
    openSheet,
    selectedLayer,
    updateLayer,
    show,
    navigation,
    pageCount,
    cutoutSupported,
    showSafeZone,
    bottomSurface,
    compositionContext,
    onEntryTypeChange,
    setShowPreview,
    setShowSafeZone,
    setShowTemplates,
    setSelectedClipId,
    setUserRequestedTimeline,
    setBottomSurface,
    setPickerMode,
    setEditingLayer,
    setShowTextColorPicker,
    handleAddText,
    handleAddStickers,
    handleAddProduct,
    handleAddEffects,
    handleDraw,
    handleAddFrame,
    handleTimelineToggle,
    handleEditLayer,
    handleReorderLayer,
    handleDuplicateLayer,
    handleDeleteLayer,
    handleCropAction,
    handleCutoutAction,
    handleAdjustAction,
    handleAutoAdjust,
    isAutoAdjusting,
    handleMultiFront,
    handleMultiBack,
    handleMultiDelete,
    handleMultiAlign,
    handleMultiDistribute,
    multiSelectMode,
    toolSessions,
    selectedLayerIds,
    hasVideoContent,
    hasMultipleFrames,
    setShowFrameTray,
    document,
    page,
    pausePlayback,
    resolveSlotItems,
  } = input;

  const { t } = useAppTranslation('creator');

  const toolRegistry = useMemo(() => {
    const registry = new CreatorToolRegistry<SafeZoneToolHost>();
    registry.register(createSafeZoneToolPlugin());
    return registry;
  }, []);

  // ── Tool groups for ContextToolRail (posterToolRailConfig) ─────────
  // Pure config builder — no React hooks. All onPress handlers wire to
  // EXISTING handlers — no new actions.
  const toolGroups = useMemo<ToolGroup[]>(() => buildPosterToolRail({
    haptic,
    t,
    openSheet,
    toolSessions,
    selectedLayer,
    updateLayer,
    show,
    navigation,
    pageCount,
    cutoutSupported,
    showSafeZone,
    bottomSurface,
    compositionContext,
    onEntryTypeChange,
    setShowPreview,
    setShowSafeZone,
    setShowTemplates,
    setSelectedClipId,
    setUserRequestedTimeline,
    setBottomSurface,
    setPickerMode,
    setEditingLayer,
    setShowTextColorPicker,
    handleAddText,
    handleAddStickers,
    handleAddProduct,
    handleAddEffects,
    handleDraw,
    handleAddFrame,
    handleTimelineToggle,
    handleEditLayer,
    handleReorderLayer,
    handleDuplicateLayer,
    handleDeleteLayer,
    handleCropAction,
    handleCutoutAction,
    handleAdjustAction,
    handleAutoAdjust,
    isAutoAdjusting,
    handleMultiFront,
    handleMultiBack,
    handleMultiDelete,
    handleMultiAlign,
    handleMultiDistribute,
    selectedLayerIds,
    resolveSlotItems: (context, lane) => resolveSlotItems?.(context, lane)
      ?? toolRegistry.railItems(context, lane, { showSafeZone, setShowSafeZone, t }),
  }), [
    t,
    toolSessions,
    handleAddText, handleAddStickers, handleAddProduct, handleAddEffects, handleDraw,
    handleAddFrame, handleTimelineToggle, handleEditLayer, handleReorderLayer, handleDuplicateLayer,
    handleDeleteLayer, handleCropAction, handleCutoutAction, handleAdjustAction, handleAutoAdjust,
    isAutoAdjusting,
    handleMultiFront, handleMultiBack, handleMultiDelete, handleMultiAlign, handleMultiDistribute, selectedLayerIds,
    selectedLayer, updateLayer, haptic, show, navigation,
    pageCount, cutoutSupported, showSafeZone, bottomSurface, compositionContext, openSheet, onEntryTypeChange,
    setShowPreview, setShowSafeZone, setShowTemplates, setSelectedClipId,
    setUserRequestedTimeline, setBottomSurface, setPickerMode, setEditingLayer, setShowTextColorPicker,
    resolveSlotItems, toolRegistry,
  ]);

  // ── Active context resolution ──────────────────────────────────────
  // Determine which tool context is active based on selection state and
  // whether the document contains video content.
  const activeToolContext: ToolContext = useMemo(
    () =>
      derivePosterToolContext({
        multiSelectMode,
        selectedLayerIds,
        selectedLayer,
        hasVideoContent,
      }),
    [multiSelectMode, selectedLayerIds, selectedLayer, hasVideoContent],
  );

  // ── Dynamic overflow tools for the active context ──────────────────
  // The overflow menu renders the actual overflow tools from the active
  // context's ToolGroup (not a hardcoded list). This ensures tools moved
  // to overflow (Draw, Timeline, Stickers, Effects, Cutout, Animation, etc.)
  // are actually accessible. Context-only items that aren't in the tool
  // groups (Accessibility, Help) are appended as persistent overflow items.
  const railModel = useContextToolRailModel({
    context: activeToolContext,
    groups: toolGroups,
    compositionContext,
    toolSessions,
    primaryLimit: bottomSurface === 'tools' ? undefined : 0,
  });

  const activeOverflowTools = railModel.contract.overflow;

  const overflowDestructive = useMemo(
    () => activeOverflowTools.filter((tool) => tool.id === 'delete'),
    [activeOverflowTools],
  );

  // Rail-visible primary ids — the sheet builder drops any overflow row
  // that repeats one, so "More" only ever lists what didn't fit.
  const railPrimaryToolIds = useMemo(
    () => railModel.contract.cells.map((cell) => cell.tool.id),
    [railModel],
  );

  const visibleToolIds = useMemo(
    () => new Set(railPrimaryToolIds),
    [railPrimaryToolIds],
  );

  // ── Draft export (Edits parity: export without posting) ────────────
  const { canExportDraft, handleExportDraftImage, isExporting, exportQuality, setExportQuality } = usePosterDraftExport({
    document,
    page,
    haptic,
    show,
    pausePlayback,
  });

  const overflowSections = useMemo<PosterOverflowSection[]>(() => {
    return buildPosterOverflowSections({
      activeOverflowTools,
      primaryToolIds: railPrimaryToolIds,
      hasMultipleFrames,
      canExportDraft,
      handleExportDraftImage,
      setShowFrameTray,
      t,
    });
  }, [activeOverflowTools, railPrimaryToolIds, hasMultipleFrames, canExportDraft, handleExportDraftImage, setShowFrameTray, t]);

  const moreSummary = useMemo(() => {
    const assembled = assemblePosterOverflowSections(overflowSections, {
      destructive: overflowDestructive,
      excludeToolIds: visibleToolIds,
    });

    const activeContextIds = new Set(activeOverflowTools.map((tool) => tool.id));

    const flatTools = assembled.flatMap((section) => section.tools);
    const firstId = flatTools.find((tool) => activeContextIds.has(tool.id))?.id;

    const count = activeOverflowTools.length;
    const firstLabel = firstId ? activeOverflowTools.find((t) => t.id === firstId)?.label : undefined;

    return {
      count,
      firstLabel,
    };
  }, [overflowSections, overflowDestructive, visibleToolIds, activeOverflowTools]);

  return {
    toolGroups,
    activeToolContext,
    compositionContext,
    railModel,
    visibleToolIds,
    moreSummary,
    activeOverflowTools,
    overflowDestructive,
    canExportDraft,
    handleExportDraftImage,
    isExportingDraft: isExporting,
    exportQuality,
    setExportQuality,
    overflowSections,
  };
}

export type PosterToolRail = ReturnType<typeof usePosterToolRail>;
