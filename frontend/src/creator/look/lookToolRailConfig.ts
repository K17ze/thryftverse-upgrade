/**
 * lookToolRailConfig — tool rail configuration for the Look composer.
 * Exports `deriveLookToolContext` and `buildLookToolGroups`.
 */

import type { ToolContext, ToolGroup, ToolDefinition } from '../core/toolRegistry';
import type { CreatorLayer } from '../core/projectStore/composition';
import { LAYER_TYPE_TO_PICKER_MODE } from '../shared/layerEditModes';
import type { useAppTranslation } from '../../i18n/useAppTranslation';

/**
 * The `t` function returned by `useAppTranslation('creator')`. Rail labels
 * and accessibility strings are resolved at build time inside the caller's
 * `useMemo`, so a locale change rebuilds the groups with fresh copy.
 */
export type LookToolRailTranslate = ReturnType<typeof useAppTranslation>['t'];

// ── Types ────────────────────────────────────────────────────────────

/**
 * All dependencies required to build the Look tool rail groups.
 * The screen passes these in from its handler callbacks and state setters.
 * Global editor tools (Layers, Preview, Drafts, Settings, Help) are owned
 * by the screen's overflow menu, not by the context rail config.
 */
export interface LookToolRailParams {
  // ── Selection state ──
  selectedLayer: CreatorLayer | null;
  cutoutSupported: boolean;

  // ── Localization ──
  /** Resolves `creator` namespace keys for rail labels and a11y strings. */
  t: LookToolRailTranslate;

  // ── Object action handlers ──
  handleAddPhoto: () => void;
  handleOpenItems: () => void;
  handleAddText: () => void;
  handleOpenLayout: () => void;
  handleCutoutAction: () => void;
  handleReplaceMedia: (layer: CreatorLayer) => void;
  handleAdjustAction: () => void;
  handleAutoAdjust: () => void;
  /** True while auto-adjust's pixel analysis runs. The rail's auto tool
   *  reports it as `busy` so the control shows work instead of swallowing
   *  the tap (AGENTS.md §13). Parity with the poster rail. */
  isAutoAdjusting?: boolean;
  handleEffectsAction: () => void;
  handleReorderLayer: (id: string, direction: 'forward' | 'backward') => void;
  handleDuplicateLayer: (id: string) => void;
  handleDeleteLayer: (id: string) => void;
  handleLinkItem: (layer: CreatorLayer) => void;
  /** Opens the layer's dedicated editor (interactive stickers, media, …). */
  handleEditLayer: (layer: CreatorLayer) => void;
  handleTextEditAction: () => void;
  handleTextFontAction: () => void;
  handleTextColorAction: () => void;
  handleTextAlignAction: () => void;

  // ── Clipboard ──
  handleCopyLayer: (layerId: string) => void;
  handlePasteLayer: () => void;
  canPaste: boolean;

  // ── Multi-select handlers ──
  handleMultiFront: () => void;
  handleMultiBack: () => void;
  handleMultiDelete: () => void;
  handleMultiAlign: (alignment: 'center' | 'middle') => void;
  /** Equal-gap distribution; offered only for 3+ selected layers. */
  handleMultiDistribute?: (axis: 'horizontal' | 'vertical') => void;
  selectedLayerIds?: string[];

  // ── State setters (for overflow / sheet tools) ──
  setCropTarget: (layer: CreatorLayer) => void;
  /** Opens the sticker browser (decorative + interactive stickers). */
  handleAddStickers: () => void;
  /** Opens the GIF picker. */
  handleAddGif: () => void;
  /** Opens the shape picker. */
  handleAddShape: () => void;
}

// ── Active context derivation ────────────────────────────────────────

/**
 * Derives the active ToolContext from selection state.
 */
export function deriveLookToolContext(
  multiSelectMode: boolean,
  selectedLayerIds: string[],
  selectedLayer: CreatorLayer | null,
): ToolContext {
  if (multiSelectMode && selectedLayerIds.length > 0) return 'look-multi-select';
  if (!selectedLayer) return 'look-default';
  switch (selectedLayer.type) {
    case 'media': return 'look-media-selected';
    case 'text': return 'look-text-selected';
    case 'product': return 'look-product-selected';
    default: return 'look-sticker-selected';
  }
}

// ── Tool group builder ───────────────────────────────────────────────

function buildLookDefaultGroup(params: LookToolRailParams): ToolGroup {
  const {
    handleAddPhoto,
    handleOpenItems,
    handleAddText,
    handleOpenLayout,
    handleAddStickers,
    handleAddGif,
    handleAddShape,
    t,
  } = params;

  // ── look-default: Text, Items, Photo, Layout ──
  // Order reads off the capture-review tool column rather than being
  // invented (.flagship/oct13-snapchat/04-capture-review.xml): the shipping
  // rail leads with the caption tool (slot 1), follows with sticker-family
  // creation (slot 3), and puts media attachment near the foot (slot 9).
  // Ours maps Text → caption, Items → the product-sticker slot (the
  // commerce creation tool is the differentiator), Photo → attachment, and
  // Layout — a spatial tool with no capture-analog — closes the column.
  return {
    context: 'look-default',
    primary: [
      {
        id: 'look-text',
        label: t('look.toolRail.text'),
        icon: 'text',
        glyph: 'text',
        onPress: handleAddText,
        accessibilityLabel: t('look.toolRail.addTextA11y'),
        hapticFeedback: 'light',
        capabilityId: 'stickerText',
        weight: 'primary',
      },
      {
        id: 'look-items',
        label: t('look.toolRail.items'),
        icon: 'bag-outline',
        glyph: 'product-tag',
        onPress: handleOpenItems,
        accessibilityLabel: t('look.toolRail.addItemsA11y'),
        hapticFeedback: 'light',
        capabilityId: 'stickerProduct',
        weight: 'secondary',
      },
      {
        id: 'look-add-photo',
        label: t('look.toolRail.photo'),
        icon: 'images-outline',
        glyph: 'add-photo',
        onPress: handleAddPhoto,
        accessibilityLabel: t('look.toolRail.addPhotoA11y'),
        hapticFeedback: 'light',
        capabilityId: 'photoCapture',
        weight: 'secondary',
      },
      {
        id: 'look-layout',
        label: t('look.toolRail.layout'),
        icon: 'grid-outline',
        glyph: 'templates',
        onPress: handleOpenLayout,
        accessibilityLabel: t('look.toolRail.changeLayoutA11y'),
        hapticFeedback: 'light',
        weight: 'secondary',
      },
    ],
    overflow: [
      {
        id: 'look-stickers',
        label: t('look.toolRail.stickers'),
        icon: 'happy-outline',
        glyph: 'sticker',
        onPress: handleAddStickers,
        accessibilityLabel: t('look.toolRail.addStickersA11y'),
        accessibilityHint: t('look.toolRail.stickerPickerHint'),
        hapticFeedback: 'light',
        weight: 'secondary',
      },
      {
        id: 'look-gif',
        label: t('look.toolRail.gif'),
        icon: 'film-outline',
        glyph: 'gif',
        onPress: handleAddGif,
        accessibilityLabel: t('look.toolRail.addGifA11y'),
        accessibilityHint: t('look.toolRail.gifPickerHint'),
        hapticFeedback: 'light',
        capabilityId: 'layerGif',
        weight: 'secondary',
      },
      {
        id: 'look-shape',
        label: t('look.toolRail.shape'),
        icon: 'shapes-outline',
        glyph: 'shape',
        onPress: handleAddShape,
        accessibilityLabel: t('look.toolRail.addShapeA11y'),
        accessibilityHint: t('look.toolRail.shapePickerHint'),
        hapticFeedback: 'light',
        capabilityId: 'layerDecorative',
        weight: 'secondary',
      },
    ],
  };
}

function buildLookMediaGroup(params: LookToolRailParams): ToolGroup {
  const {
    selectedLayer,
    cutoutSupported,
    handleReplaceMedia,
    handleAdjustAction,
    handleAutoAdjust,
    isAutoAdjusting = false,
    handleEffectsAction,
    handleReorderLayer,
    handleDuplicateLayer,
    handleDeleteLayer,
    handleCutoutAction,
    handleCopyLayer,
    handlePasteLayer,
    canPaste,
    setCropTarget,
    t,
  } = params;

  // ── look-media-selected: Effects, Adjust, Replace, Crop ──
  // Order matches the media-editing band of the capture-review column
  // (04-capture-review.xml): look/feel tools lead — lenses(6) → Effects,
  // retouch-enhance(7) → Adjust — then structural utilities — attachment(9)
  // → Replace, crop(10) → Crop. The overflow continues that order with
  // Auto (enhance) and Cutout (magic-eraser, slot 8).
  // Crop/cutout are still-image tools — gated off for video media.
  const isVideoMedia = selectedLayer?.type === 'media' && selectedLayer.payload.mediaType === 'video';
  return {
    context: 'look-media-selected',
    primary: [
      {
        id: 'look-media-effects',
        label: t('look.toolRail.effects'),
        icon: 'color-filter-outline',
        glyph: 'filter',
        onPress: handleEffectsAction,
        accessibilityLabel: t('look.toolRail.effects'),
        hapticFeedback: 'medium',
        capabilityId: 'imageFilter',
        weight: 'primary',
      },
      {
        id: 'look-media-adjust',
        label: t('look.toolRail.adjust'),
        icon: 'contrast-outline',
        glyph: 'adjust',
        onPress: handleAdjustAction,
        accessibilityLabel: t('look.toolRail.adjust'),
        hapticFeedback: 'medium',
        weight: 'secondary',
      },
      {
        id: 'look-media-replace',
        label: t('look.toolRail.replace'),
        icon: 'swap-horizontal-outline',
        glyph: 'replace',
        onPress: () => selectedLayer && handleReplaceMedia(selectedLayer),
        accessibilityLabel: t('look.toolRail.replaceMediaA11y'),
        hapticFeedback: 'light',
        weight: 'secondary',
      },
      // Crop is still-image only — CreatorCropSheet runs the URI through
      // manipulateAsync, which cannot process video. Hidden on video.
      ...((isVideoMedia ? [] : [{
        id: 'look-media-crop',
        label: t('look.toolRail.crop'),
        icon: 'crop-outline',
        glyph: 'crop',
        onPress: () => selectedLayer && setCropTarget(selectedLayer),
        accessibilityLabel: t('look.toolRail.crop'),
        hapticFeedback: 'medium',
        weight: 'secondary',
      }]) as ToolDefinition[]),
    ],
    overflow: [
      {
        id: 'look-media-auto',
        label: t('look.toolRail.auto'),
        icon: 'bulb-outline',
        glyph: 'enhance',
        onPress: handleAutoAdjust,
        // Awaits real pixel analysis — the rail must show that work rather
        // than render an idle button whose tap the hook then swallows.
        busy: isAutoAdjusting,
        accessibilityLabel: t('look.toolRail.auto'),
        accessibilityHint: t('look.toolRail.autoHint'),
        hapticFeedback: 'medium',
      },
      // Cutout/mask is still-image only (brush mask rasterizes to PNG via
      // image manipulation) — hidden on video layers.
      ...((isVideoMedia ? [] : [{
        id: 'look-media-cutout',
        label: cutoutSupported ? t('look.toolRail.cutout') : t('look.toolRail.crop'),
        icon: cutoutSupported ? 'cut-outline' : 'crop-outline',
        glyph: cutoutSupported ? 'cutout' : 'crop',
        onPress: handleCutoutAction,
        accessibilityLabel: cutoutSupported ? t('look.toolRail.cutout') : t('look.toolRail.crop'),
        accessibilityHint: cutoutSupported
          ? t('look.toolRail.cutoutHint')
          : t('look.toolRail.cropMediaHint'),
        hapticFeedback: 'medium',
      }]) as ToolDefinition[]),
      {
        id: 'look-media-front',
        label: t('look.toolRail.front'),
        icon: 'arrow-up',
        glyph: 'bring-forward',
        onPress: () => selectedLayer && handleReorderLayer(selectedLayer.id, 'forward'),
        accessibilityLabel: t('look.toolRail.bringForwardA11y'),
        hapticFeedback: 'light',
      },
      {
        id: 'look-media-back',
        label: t('look.toolRail.back'),
        icon: 'arrow-down',
        glyph: 'bring-back',
        onPress: () => selectedLayer && handleReorderLayer(selectedLayer.id, 'backward'),
        accessibilityLabel: t('look.toolRail.sendBackwardA11y'),
        hapticFeedback: 'light',
      },
      {
        id: 'look-media-copy',
        label: t('look.toolRail.copy'),
        icon: 'copy-outline',
        glyph: 'copy',
        onPress: () => selectedLayer && handleCopyLayer(selectedLayer.id),
        accessibilityLabel: t('look.toolRail.copy'),
        accessibilityHint: t('look.toolRail.copyHint'),
        hapticFeedback: 'light',
      },
      {
        id: 'look-media-paste',
        label: t('look.toolRail.paste'),
        icon: 'clipboard-outline',
        glyph: 'paste',
        onPress: handlePasteLayer,
        accessibilityLabel: t('look.toolRail.paste'),
        accessibilityHint: t('look.toolRail.pasteHint'),
        hapticFeedback: 'light',
        disabled: !canPaste,
      },
      {
        id: 'look-media-duplicate',
        label: t('look.toolRail.duplicate'),
        icon: 'duplicate-outline',
        glyph: 'duplicate',
        onPress: () => selectedLayer && handleDuplicateLayer(selectedLayer.id),
        accessibilityLabel: t('look.toolRail.duplicate'),
        hapticFeedback: 'light',
      },
      {
        id: 'look-media-delete',
        label: t('look.toolRail.delete'),
        icon: 'trash-outline',
        glyph: 'delete',
        onPress: () => selectedLayer && handleDeleteLayer(selectedLayer.id),
        accessibilityLabel: t('look.toolRail.delete'),
        hapticFeedback: 'medium',
      },
    ],
  };
}

function buildLookTextGroup(params: LookToolRailParams): ToolGroup {
  const {
    selectedLayer,
    handleReorderLayer,
    handleDuplicateLayer,
    handleDeleteLayer,
    handleTextEditAction,
    handleTextFontAction,
    handleTextColorAction,
    handleTextAlignAction,
    handleCopyLayer,
    handlePasteLayer,
    canPaste,
    t,
  } = params;

  // ── look-text-selected: Edit, Font, Color, Align, More ──
  const lookCurrentAlignment = selectedLayer?.type === 'text'
    ? (selectedLayer.payload.alignment ?? 'center')
    : 'center';
  const lookAlignGlyph: ToolDefinition['glyph'] =
    lookCurrentAlignment === 'left' ? 'align-left'
    : lookCurrentAlignment === 'right' ? 'align-right'
    : 'align-center';
  return {
    context: 'look-text-selected',
    primary: [
      {
        id: 'look-text-edit',
        label: t('look.toolRail.edit'),
        icon: 'create-outline',
        glyph: 'edit',
        onPress: handleTextEditAction,
        accessibilityLabel: t('look.toolRail.editTextA11y'),
        hapticFeedback: 'light',
        weight: 'primary',
      },
      {
        id: 'look-text-font',
        label: t('look.toolRail.font'),
        icon: 'text-outline',
        glyph: 'text',
        onPress: handleTextFontAction,
        accessibilityLabel: t('look.toolRail.font'),
        hapticFeedback: 'light',
        weight: 'secondary',
      },
      {
        id: 'look-text-color',
        label: t('look.toolRail.color'),
        icon: 'color-palette-outline',
        glyph: 'palette',
        onPress: handleTextColorAction,
        accessibilityLabel: t('look.toolRail.color'),
        hapticFeedback: 'light',
        weight: 'secondary',
      },
      {
        id: 'look-text-align',
        label: t('look.toolRail.align'),
        icon: 'list-outline',
        glyph: lookAlignGlyph,
        onPress: handleTextAlignAction,
        accessibilityLabel: t('look.toolRail.align'),
        hapticFeedback: 'light',
        weight: 'secondary',
      },
    ],
    overflow: [
      {
        id: 'look-text-front',
        label: t('look.toolRail.front'),
        icon: 'arrow-up',
        glyph: 'bring-forward',
        onPress: () => selectedLayer && handleReorderLayer(selectedLayer.id, 'forward'),
        accessibilityLabel: t('look.toolRail.bringForwardA11y'),
        hapticFeedback: 'light',
      },
      {
        id: 'look-text-back',
        label: t('look.toolRail.back'),
        icon: 'arrow-down',
        glyph: 'bring-back',
        onPress: () => selectedLayer && handleReorderLayer(selectedLayer.id, 'backward'),
        accessibilityLabel: t('look.toolRail.sendBackwardA11y'),
        hapticFeedback: 'light',
      },
      {
        id: 'look-text-copy',
        label: t('look.toolRail.copy'),
        icon: 'copy-outline',
        glyph: 'copy',
        onPress: () => selectedLayer && handleCopyLayer(selectedLayer.id),
        accessibilityLabel: t('look.toolRail.copy'),
        accessibilityHint: t('look.toolRail.copyHint'),
        hapticFeedback: 'light',
      },
      {
        id: 'look-text-paste',
        label: t('look.toolRail.paste'),
        icon: 'clipboard-outline',
        glyph: 'paste',
        onPress: handlePasteLayer,
        accessibilityLabel: t('look.toolRail.paste'),
        accessibilityHint: t('look.toolRail.pasteHint'),
        hapticFeedback: 'light',
        disabled: !canPaste,
      },
      {
        id: 'look-text-duplicate',
        label: t('look.toolRail.duplicate'),
        icon: 'duplicate-outline',
        glyph: 'duplicate',
        onPress: () => selectedLayer && handleDuplicateLayer(selectedLayer.id),
        accessibilityLabel: t('look.toolRail.duplicate'),
        hapticFeedback: 'light',
      },
      {
        id: 'look-text-delete',
        label: t('look.toolRail.delete'),
        icon: 'trash-outline',
        glyph: 'delete',
        onPress: () => selectedLayer && handleDeleteLayer(selectedLayer.id),
        accessibilityLabel: t('look.toolRail.delete'),
        hapticFeedback: 'medium',
      },
    ],
  };
}

function buildLookProductGroup(params: LookToolRailParams): ToolGroup {
  const {
    selectedLayer,
    handleReorderLayer,
    handleDuplicateLayer,
    handleDeleteLayer,
    handleLinkItem,
    t,
  } = params;

  // ── look-product-selected: Item, Duplicate ──
  return {
    context: 'look-product-selected',
    primary: [
      {
        id: 'look-product-item',
        label: t('look.toolRail.item'),
        icon: 'bag-handle-outline',
        glyph: 'product-tag',
        onPress: () => selectedLayer && handleLinkItem(selectedLayer),
        accessibilityLabel: t('look.toolRail.changeItemA11y'),
        hapticFeedback: 'light',
        capabilityId: 'stickerProduct',
      },
      {
        id: 'look-product-duplicate',
        label: t('look.toolRail.duplicate'),
        icon: 'duplicate-outline',
        glyph: 'duplicate',
        onPress: () => selectedLayer && handleDuplicateLayer(selectedLayer.id),
        accessibilityLabel: t('look.toolRail.duplicate'),
        hapticFeedback: 'light',
      },
    ],
    overflow: [
      {
        id: 'look-product-front',
        label: t('look.toolRail.front'),
        icon: 'arrow-up',
        glyph: 'bring-forward',
        onPress: () => selectedLayer && handleReorderLayer(selectedLayer.id, 'forward'),
        accessibilityLabel: t('look.toolRail.bringForwardA11y'),
        hapticFeedback: 'light',
      },
      {
        id: 'look-product-back',
        label: t('look.toolRail.back'),
        icon: 'arrow-down',
        glyph: 'bring-back',
        onPress: () => selectedLayer && handleReorderLayer(selectedLayer.id, 'backward'),
        accessibilityLabel: t('look.toolRail.sendBackwardA11y'),
        hapticFeedback: 'light',
      },
      {
        id: 'look-product-delete',
        label: t('look.toolRail.delete'),
        icon: 'trash-outline',
        glyph: 'delete',
        onPress: () => selectedLayer && handleDeleteLayer(selectedLayer.id),
        accessibilityLabel: t('look.toolRail.delete'),
        hapticFeedback: 'medium',
      },
    ],
  };
}

function buildLookMultiSelectGroup(params: LookToolRailParams): ToolGroup {
  const {
    handleMultiFront,
    handleMultiBack,
    handleMultiDelete,
    handleMultiAlign,
    handleMultiDistribute,
    selectedLayerIds = [],
    t,
  } = params;

  // ── look-multi-select: Front, Back, Delete + align overflow ──
  return {
    context: 'look-multi-select',
    primary: [
      {
        id: 'look-multi-front',
        label: t('look.toolRail.front'),
        icon: 'arrow-up',
        glyph: 'bring-forward',
        onPress: handleMultiFront,
        accessibilityLabel: t('look.toolRail.bringToFrontA11y'),
        hapticFeedback: 'light',
        weight: 'primary',
      },
      {
        id: 'look-multi-back',
        label: t('look.toolRail.back'),
        icon: 'arrow-down',
        glyph: 'bring-back',
        onPress: handleMultiBack,
        accessibilityLabel: t('look.toolRail.sendToBackA11y'),
        hapticFeedback: 'light',
      },
      {
        id: 'look-multi-delete',
        label: t('look.toolRail.delete'),
        icon: 'trash-outline',
        glyph: 'delete',
        onPress: handleMultiDelete,
        accessibilityLabel: t('look.toolRail.delete'),
        hapticFeedback: 'medium',
      },
    ],
    overflow: [
      {
        id: 'look-multi-align-center',
        label: t('look.toolRail.centerHorizontally'),
        icon: 'swap-horizontal-outline',
        glyph: 'align-h-center',
        onPress: () => handleMultiAlign('center'),
        accessibilityLabel: t('look.toolRail.centerHorizontally'),
        accessibilityHint: t('look.toolRail.centerHorizontallyHint'),
        hapticFeedback: 'light',
      },
      {
        id: 'look-multi-align-middle',
        label: t('look.toolRail.centerVertically'),
        icon: 'swap-vertical-outline',
        glyph: 'align-v-center',
        onPress: () => handleMultiAlign('middle'),
        accessibilityLabel: t('look.toolRail.centerVertically'),
        accessibilityHint: t('look.toolRail.centerVerticallyHint'),
        hapticFeedback: 'light',
      },
      // Distribution needs three layers; with two it would be a silent no-op.
      ...(handleMultiDistribute && selectedLayerIds.length >= 3
        ? [
            {
              id: 'look-multi-distribute-h',
              label: t('look.toolRail.spaceEvenlyAcross'),
              icon: 'reorder-four-outline' as const,
              glyph: 'distribute-h' as const,
              onPress: () => handleMultiDistribute('horizontal'),
              accessibilityLabel: t('look.toolRail.spaceEvenlyAcross'),
              accessibilityHint: t('look.toolRail.spaceEvenlyAcrossHint'),
              hapticFeedback: 'light' as const,
            },
            {
              id: 'look-multi-distribute-v',
              label: t('look.toolRail.spaceEvenlyDown'),
              icon: 'reorder-three-outline' as const,
              glyph: 'distribute-v' as const,
              onPress: () => handleMultiDistribute('vertical'),
              accessibilityLabel: t('look.toolRail.spaceEvenlyDown'),
              accessibilityHint: t('look.toolRail.spaceEvenlyDownHint'),
              hapticFeedback: 'light' as const,
            },
          ]
        : []),
    ],
  };
}

function buildLookStickerGroup(params: LookToolRailParams): ToolGroup {
  const {
    selectedLayer,
    handleReorderLayer,
    handleDuplicateLayer,
    handleDeleteLayer,
    handleEditLayer,
    t,
  } = params;

  // ── look-sticker-selected: Edit (interactive only), Duplicate, Delete, Front/Back ──
  const lookStickerEdit: ToolDefinition[] = selectedLayer && LAYER_TYPE_TO_PICKER_MODE[selectedLayer.type]
    ? [{
        id: 'look-sticker-edit',
        label: t('look.toolRail.edit'),
        icon: 'create-outline',
        glyph: 'edit',
        onPress: () => handleEditLayer(selectedLayer),
        accessibilityLabel: t('look.toolRail.editStickerA11y'),
        accessibilityHint: t('look.toolRail.editStickerHint'),
        hapticFeedback: 'light',
        weight: 'secondary',
      }]
    : [];
  return {
    context: 'look-sticker-selected',
    primary: [
      ...lookStickerEdit,
      {
        id: 'look-sticker-duplicate',
        label: t('look.toolRail.duplicate'),
        icon: 'duplicate-outline',
        glyph: 'duplicate',
        onPress: () => selectedLayer && handleDuplicateLayer(selectedLayer.id),
        accessibilityLabel: t('look.toolRail.duplicate'),
        hapticFeedback: 'light',
      },
      {
        id: 'look-sticker-delete',
        label: t('look.toolRail.delete'),
        icon: 'trash-outline',
        glyph: 'delete',
        onPress: () => selectedLayer && handleDeleteLayer(selectedLayer.id),
        accessibilityLabel: t('look.toolRail.delete'),
        hapticFeedback: 'medium',
      },
    ],
    overflow: [
      {
        id: 'look-sticker-front',
        label: t('look.toolRail.front'),
        icon: 'arrow-up',
        glyph: 'bring-forward',
        onPress: () => selectedLayer && handleReorderLayer(selectedLayer.id, 'forward'),
        accessibilityLabel: t('look.toolRail.bringForwardA11y'),
        hapticFeedback: 'light',
      },
      {
        id: 'look-sticker-back',
        label: t('look.toolRail.back'),
        icon: 'arrow-down',
        glyph: 'bring-back',
        onPress: () => selectedLayer && handleReorderLayer(selectedLayer.id, 'backward'),
        accessibilityLabel: t('look.toolRail.sendBackwardA11y'),
        hapticFeedback: 'light',
      },
    ],
  };
}

/**
 * Builds the full ToolGroup[] for the Look composer's context tool rail.
 */
export function buildLookToolGroups(params: LookToolRailParams): ToolGroup[] {
  return [
    buildLookDefaultGroup(params),
    buildLookMediaGroup(params),
    buildLookTextGroup(params),
    buildLookProductGroup(params),
    buildLookMultiSelectGroup(params),
    buildLookStickerGroup(params),
  ];
}
