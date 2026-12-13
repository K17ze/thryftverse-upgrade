/**
 * useLookToolGroups — context-sensitive tool rail for the Look composer.
 *
 * Extracted from LookComposerScreen — pure relocation, no changes.
 * The rail adapts its visible tool set based on the current selection
 * state. Tool group definitions and accessibility labels live in
 * lookToolRailConfig.ts; this hook passes the handlers and state
 * setters to buildLookToolGroups, and derives the active context via
 * deriveLookToolContext.
 */

import { useMemo } from 'react';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import type { CreatorLayer } from '../../core/projectStore/composition';
import {
  type ToolContext,
  type ToolDefinition,
  type ToolGroup,
} from '../../core/toolRegistry';
import { deriveLookToolContext, buildLookToolGroups } from '../lookToolRailConfig';
import type { CreatorContextValue } from '../../core/session/CreatorContext';
import type { LookComposerStateResult } from './useLookComposerState';
import type { useLookObjectActions } from './useLookObjectActions';
import type { useLookSurfaceActions } from './useLookSurfaceActions';
import type { useLookTextActions } from './useLookTextActions';
import { useContextToolRailModel } from '../../controls/ContextToolRail';
import type { useLookMultiSelectActions } from './useLookMultiSelectActions';
import type { useMultiSelect } from '../../shared/useMultiSelect';
import type { useLookEffects } from '../useLookEffects';

export function useLookToolGroups({
  cs,
  creator,
  selectedLayer,
  objectActions,
  surfaceActions,
  textActions,
  multi,
  multiActions,
  effects,
}: {
  cs: LookComposerStateResult;
  creator: CreatorContextValue;
  selectedLayer: CreatorLayer | null;
  objectActions: ReturnType<typeof useLookObjectActions>;
  surfaceActions: ReturnType<typeof useLookSurfaceActions>;
  textActions: ReturnType<typeof useLookTextActions>;
  multi: ReturnType<typeof useMultiSelect>;
  multiActions: ReturnType<typeof useLookMultiSelectActions>;
  effects: ReturnType<typeof useLookEffects>;
}) {
  const { multiSelectMode, cutoutSupported, setCropTarget, setPickerMode } = cs;
  const { selectedLayerIds, copyLayer, pasteLayer, clipboard } = creator;
  const {
    handleEditLayer,
    handleReplaceMedia,
    handleLinkItem,
    handleDeleteLayer,
    handleDuplicateLayer,
    handleReorderLayer,
  } = objectActions;
  const {
    handleOpenItems,
    handleOpenLayout,
    handleAddPhoto,
    handleAddText,
    handleCutoutAction,
    handleAdjustAction,
    handleEffectsAction,
  } = surfaceActions;
  const {
    handleTextEditAction,
    handleTextFontAction,
    handleTextColorAction,
    handleTextAlignAction,
  } = textActions;
  const { handleMultiFront, handleMultiBack, handleMultiAlign, handleMultiDistribute } = multi;
  const { handleMultiDelete } = multiActions;
  const { handleAutoAdjust, isAutoAdjusting } = effects;
  const { t } = useAppTranslation('creator');

  const activeToolContext: ToolContext = useMemo(
    () => deriveLookToolContext(multiSelectMode, selectedLayerIds, selectedLayer),
    [multiSelectMode, selectedLayerIds, selectedLayer],
  );

  const toolGroups: ToolGroup[] = useMemo(
    () =>
      buildLookToolGroups({
        selectedLayer,
        cutoutSupported,
        t,
        handleAddPhoto,
        handleOpenItems,
        handleAddText,
        handleOpenLayout,
        handleCutoutAction,
        handleReplaceMedia,
        handleAdjustAction,
        handleAutoAdjust,
        isAutoAdjusting,
        handleEffectsAction,
        handleReorderLayer,
        handleDuplicateLayer,
        handleDeleteLayer,
        handleLinkItem,
        handleEditLayer,
        handleTextEditAction,
        handleTextFontAction,
        handleTextColorAction,
        handleTextAlignAction,
        handleCopyLayer: copyLayer,
        handlePasteLayer: pasteLayer,
        canPaste: clipboard !== null,
        handleMultiFront,
        handleMultiBack,
        handleMultiDelete,
        handleMultiAlign,
        handleMultiDistribute,
        selectedLayerIds,
        setCropTarget,
        handleAddStickers: () => setPickerMode('stickers'),
        handleAddGif: () => setPickerMode('gif'),
        handleAddShape: () => setPickerMode('shape') }),
    [
      t,
      selectedLayer,
      cutoutSupported,
      handleAddPhoto,
      handleOpenItems,
      handleAddText,
      handleOpenLayout,
      handleCutoutAction,
      handleReplaceMedia,
      handleAdjustAction,
      handleAutoAdjust,
      isAutoAdjusting,
      handleEffectsAction,
      handleReorderLayer,
      handleDuplicateLayer,
      handleDeleteLayer,
      handleLinkItem,
      handleEditLayer,
      handleTextEditAction,
      handleTextFontAction,
      handleTextColorAction,
      handleTextAlignAction,
      copyLayer,
      pasteLayer,
      clipboard,
      handleMultiFront,
      handleMultiBack,
      handleMultiDelete,
      handleMultiAlign,
      handleMultiDistribute,
      selectedLayerIds,
      setCropTarget,
      setPickerMode,
    ],
  );

  // ── Look Layers action (moved from LookBottomSurfaces) ───────────────
  const { setShowLayers } = cs;

  // ── Inject Layers into look-default group at index 3 ─────────────────
  const injectedToolGroups = useMemo(() => {
    return toolGroups.map((group): ToolGroup => {
      if (group.context !== 'look-default') return group;
      const layersLabel = t('look.overflow.layers', { defaultValue: 'Layers' });
      const layersAction: ToolDefinition = {
        id: 'look-layers',
        label: layersLabel,
        accessibilityLabel: layersLabel,
        icon: 'layers-outline',
        glyph: 'layers',
        weight: 'secondary',
        onPress: () => setShowLayers(true),
      };
      return {
        ...group,
        primary: [
          ...group.primary.slice(0, 3),
          layersAction,
          ...group.primary.slice(3),
        ],
      };
    });
  }, [t, toolGroups, setShowLayers]);

  // ── Shared context tool rail model ───────────────────────────────────
  const railModel = useContextToolRailModel({
    context: activeToolContext,
    groups: injectedToolGroups,
    primaryLimit: cs.bottomSurface === 'tools' ? undefined : 0,
  });

  return { railModel };
}
