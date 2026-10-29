/**
 * lookToolRailConfig — tool rail configuration for the Look composer.
 * Exports `deriveLookToolContext` and `buildLookToolGroups`.
 */

import type { ToolContext, ToolGroup, ToolDefinition } from '../core/toolRegistry';
import type { CreatorLayer } from '../core/projectStore/composition';
import { LAYER_TYPE_TO_PICKER_MODE } from '../shared/layerEditModes';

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

  // ── Object action handlers ──
  handleAddPhoto: () => void;
  handleOpenItems: () => void;
  handleAddText: () => void;
  handleOpenLayout: () => void;
  handleCutoutAction: () => void;
  handleReplaceMedia: (layer: CreatorLayer) => void;
  handleAdjustAction: () => void;
  handleAutoAdjust: () => void;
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
        label: 'Text',
        icon: 'text',
        glyph: 'text',
        onPress: handleAddText,
        accessibilityLabel: 'Add text',
        hapticFeedback: 'light',
        capabilityId: 'stickerText',
        weight: 'primary',
      },
      {
        id: 'look-items',
        label: 'Items',
        icon: 'bag-outline',
        glyph: 'product-tag',
        onPress: handleOpenItems,
        accessibilityLabel: 'Add items',
        hapticFeedback: 'light',
        capabilityId: 'stickerProduct',
        weight: 'secondary',
      },
      {
        id: 'look-add-photo',
        label: 'Photo',
        icon: 'images-outline',
        glyph: 'add-photo',
        onPress: handleAddPhoto,
        accessibilityLabel: 'Add photo',
        hapticFeedback: 'light',
        capabilityId: 'photoCapture',
        weight: 'secondary',
      },
      {
        id: 'look-layout',
        label: 'Layout',
        icon: 'grid-outline',
        glyph: 'templates',
        onPress: handleOpenLayout,
        accessibilityLabel: 'Change layout',
        hapticFeedback: 'light',
        weight: 'secondary',
      },
    ],
    overflow: [
      {
        id: 'look-stickers',
        label: 'Stickers',
        icon: 'happy-outline',
        glyph: 'sticker',
        onPress: handleAddStickers,
        accessibilityLabel: 'Add stickers',
        accessibilityHint: 'Opens the sticker picker',
        hapticFeedback: 'light',
        weight: 'secondary',
      },
      {
        id: 'look-gif',
        label: 'GIF',
        icon: 'film-outline',
        glyph: 'gif',
        onPress: handleAddGif,
        accessibilityLabel: 'Add GIF',
        accessibilityHint: 'Opens the GIF picker',
        hapticFeedback: 'light',
        capabilityId: 'layerGif',
        weight: 'secondary',
      },
      {
        id: 'look-shape',
        label: 'Shape',
        icon: 'shapes-outline',
        glyph: 'shape',
        onPress: handleAddShape,
        accessibilityLabel: 'Add shape',
        accessibilityHint: 'Opens the shape picker',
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
    handleEffectsAction,
    handleReorderLayer,
    handleDuplicateLayer,
    handleDeleteLayer,
    handleCutoutAction,
    handleCopyLayer,
    handlePasteLayer,
    canPaste,
    setCropTarget,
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
        label: 'Effects',
        icon: 'color-filter-outline',
        glyph: 'filter',
        onPress: handleEffectsAction,
        accessibilityLabel: 'Effects',
        hapticFeedback: 'medium',
        capabilityId: 'imageFilter',
        weight: 'primary',
      },
      {
        id: 'look-media-adjust',
        label: 'Adjust',
        icon: 'contrast-outline',
        glyph: 'adjust',
        onPress: handleAdjustAction,
        accessibilityLabel: 'Adjust',
        hapticFeedback: 'medium',
        weight: 'secondary',
      },
      {
        id: 'look-media-replace',
        label: 'Replace',
        icon: 'swap-horizontal-outline',
        glyph: 'replace',
        onPress: () => selectedLayer && handleReplaceMedia(selectedLayer),
        accessibilityLabel: 'Replace media',
        hapticFeedback: 'light',
        weight: 'secondary',
      },
      // Crop is still-image only — CreatorCropSheet runs the URI through
      // manipulateAsync, which cannot process video. Hidden on video.
      ...((isVideoMedia ? [] : [{
        id: 'look-media-crop',
        label: 'Crop',
        icon: 'crop-outline',
        glyph: 'crop',
        onPress: () => selectedLayer && setCropTarget(selectedLayer),
        accessibilityLabel: 'Crop',
        hapticFeedback: 'medium',
        weight: 'secondary',
      }]) as ToolDefinition[]),
    ],
    overflow: [
      {
        id: 'look-media-auto',
        label: 'Auto',
        icon: 'bulb-outline',
        glyph: 'enhance',
        onPress: handleAutoAdjust,
        accessibilityLabel: 'Auto',
        accessibilityHint: 'Apply one-tap color correction',
        hapticFeedback: 'medium',
      },
      // Cutout/mask is still-image only (brush mask rasterizes to PNG via
      // image manipulation) — hidden on video layers.
      ...((isVideoMedia ? [] : [{
        id: 'look-media-cutout',
        label: cutoutSupported ? 'Cutout' : 'Crop',
        icon: cutoutSupported ? 'cut-outline' : 'crop-outline',
        glyph: cutoutSupported ? 'cutout' : 'crop',
        onPress: handleCutoutAction,
        accessibilityLabel: cutoutSupported ? 'Cutout' : 'Crop',
        accessibilityHint: cutoutSupported
          ? 'Paint a mask to keep or remove parts of the photo'
          : 'Crop media to a rectangle',
        hapticFeedback: 'medium',
      }]) as ToolDefinition[]),
      {
        id: 'look-media-front',
        label: 'Front',
        icon: 'arrow-up',
        glyph: 'bring-forward',
        onPress: () => selectedLayer && handleReorderLayer(selectedLayer.id, 'forward'),
        accessibilityLabel: 'Bring forward',
        hapticFeedback: 'light',
      },
      {
        id: 'look-media-back',
        label: 'Back',
        icon: 'arrow-down',
        glyph: 'bring-back',
        onPress: () => selectedLayer && handleReorderLayer(selectedLayer.id, 'backward'),
        accessibilityLabel: 'Send backward',
        hapticFeedback: 'light',
      },
      {
        id: 'look-media-copy',
        label: 'Copy',
        icon: 'copy-outline',
        glyph: 'copy',
        onPress: () => selectedLayer && handleCopyLayer(selectedLayer.id),
        accessibilityLabel: 'Copy',
        accessibilityHint: 'Copy the selected layer to the clipboard',
        hapticFeedback: 'light',
      },
      {
        id: 'look-media-paste',
        label: 'Paste',
        icon: 'clipboard-outline',
        glyph: 'paste',
        onPress: handlePasteLayer,
        accessibilityLabel: 'Paste',
        accessibilityHint: 'Place the copied layer on the canvas',
        hapticFeedback: 'light',
        disabled: !canPaste,
      },
      {
        id: 'look-media-duplicate',
        label: 'Duplicate',
        icon: 'duplicate-outline',
        glyph: 'duplicate',
        onPress: () => selectedLayer && handleDuplicateLayer(selectedLayer.id),
        accessibilityLabel: 'Duplicate',
        hapticFeedback: 'light',
      },
      {
        id: 'look-media-delete',
        label: 'Delete',
        icon: 'trash-outline',
        glyph: 'delete',
        onPress: () => selectedLayer && handleDeleteLayer(selectedLayer.id),
        accessibilityLabel: 'Delete',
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
        label: 'Edit',
        icon: 'create-outline',
        glyph: 'edit',
        onPress: handleTextEditAction,
        accessibilityLabel: 'Edit text',
        hapticFeedback: 'light',
        weight: 'primary',
      },
      {
        id: 'look-text-font',
        label: 'Font',
        icon: 'text-outline',
        glyph: 'text',
        onPress: handleTextFontAction,
        accessibilityLabel: 'Font',
        hapticFeedback: 'light',
        weight: 'secondary',
      },
      {
        id: 'look-text-color',
        label: 'Color',
        icon: 'color-palette-outline',
        glyph: 'palette',
        onPress: handleTextColorAction,
        accessibilityLabel: 'Color',
        hapticFeedback: 'light',
        weight: 'secondary',
      },
      {
        id: 'look-text-align',
        label: 'Align',
        icon: 'list-outline',
        glyph: lookAlignGlyph,
        onPress: handleTextAlignAction,
        accessibilityLabel: 'Align',
        hapticFeedback: 'light',
        weight: 'secondary',
      },
    ],
    overflow: [
      {
        id: 'look-text-front',
        label: 'Front',
        icon: 'arrow-up',
        glyph: 'bring-forward',
        onPress: () => selectedLayer && handleReorderLayer(selectedLayer.id, 'forward'),
        accessibilityLabel: 'Bring forward',
        hapticFeedback: 'light',
      },
      {
        id: 'look-text-back',
        label: 'Back',
        icon: 'arrow-down',
        glyph: 'bring-back',
        onPress: () => selectedLayer && handleReorderLayer(selectedLayer.id, 'backward'),
        accessibilityLabel: 'Send backward',
        hapticFeedback: 'light',
      },
      {
        id: 'look-text-copy',
        label: 'Copy',
        icon: 'copy-outline',
        glyph: 'copy',
        onPress: () => selectedLayer && handleCopyLayer(selectedLayer.id),
        accessibilityLabel: 'Copy',
        accessibilityHint: 'Copy the selected layer to the clipboard',
        hapticFeedback: 'light',
      },
      {
        id: 'look-text-paste',
        label: 'Paste',
        icon: 'clipboard-outline',
        glyph: 'paste',
        onPress: handlePasteLayer,
        accessibilityLabel: 'Paste',
        accessibilityHint: 'Place the copied layer on the canvas',
        hapticFeedback: 'light',
        disabled: !canPaste,
      },
      {
        id: 'look-text-duplicate',
        label: 'Duplicate',
        icon: 'duplicate-outline',
        glyph: 'duplicate',
        onPress: () => selectedLayer && handleDuplicateLayer(selectedLayer.id),
        accessibilityLabel: 'Duplicate',
        hapticFeedback: 'light',
      },
      {
        id: 'look-text-delete',
        label: 'Delete',
        icon: 'trash-outline',
        glyph: 'delete',
        onPress: () => selectedLayer && handleDeleteLayer(selectedLayer.id),
        accessibilityLabel: 'Delete',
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
  } = params;

  // ── look-product-selected: Item, Duplicate ──
  return {
    context: 'look-product-selected',
    primary: [
      {
        id: 'look-product-item',
        label: 'Item',
        icon: 'bag-handle-outline',
        glyph: 'product-tag',
        onPress: () => selectedLayer && handleLinkItem(selectedLayer),
        accessibilityLabel: 'Change item',
        hapticFeedback: 'light',
        capabilityId: 'stickerProduct',
      },
      {
        id: 'look-product-duplicate',
        label: 'Duplicate',
        icon: 'duplicate-outline',
        glyph: 'duplicate',
        onPress: () => selectedLayer && handleDuplicateLayer(selectedLayer.id),
        accessibilityLabel: 'Duplicate',
        hapticFeedback: 'light',
      },
    ],
    overflow: [
      {
        id: 'look-product-front',
        label: 'Front',
        icon: 'arrow-up',
        glyph: 'bring-forward',
        onPress: () => selectedLayer && handleReorderLayer(selectedLayer.id, 'forward'),
        accessibilityLabel: 'Bring forward',
        hapticFeedback: 'light',
      },
      {
        id: 'look-product-back',
        label: 'Back',
        icon: 'arrow-down',
        glyph: 'bring-back',
        onPress: () => selectedLayer && handleReorderLayer(selectedLayer.id, 'backward'),
        accessibilityLabel: 'Send backward',
        hapticFeedback: 'light',
      },
      {
        id: 'look-product-delete',
        label: 'Delete',
        icon: 'trash-outline',
        glyph: 'delete',
        onPress: () => selectedLayer && handleDeleteLayer(selectedLayer.id),
        accessibilityLabel: 'Delete',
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
  } = params;

  // ── look-multi-select: Front, Back, Delete + align overflow ──
  return {
    context: 'look-multi-select',
    primary: [
      {
        id: 'look-multi-front',
        label: 'Front',
        icon: 'arrow-up',
        glyph: 'bring-forward',
        onPress: handleMultiFront,
        accessibilityLabel: 'Bring to front',
        hapticFeedback: 'light',
        weight: 'primary',
      },
      {
        id: 'look-multi-back',
        label: 'Back',
        icon: 'arrow-down',
        glyph: 'bring-back',
        onPress: handleMultiBack,
        accessibilityLabel: 'Send to back',
        hapticFeedback: 'light',
      },
      {
        id: 'look-multi-delete',
        label: 'Delete',
        icon: 'trash-outline',
        glyph: 'delete',
        onPress: handleMultiDelete,
        accessibilityLabel: 'Delete',
        hapticFeedback: 'medium',
      },
    ],
    overflow: [
      {
        id: 'look-multi-align-center',
        label: 'Center horizontally',
        icon: 'swap-horizontal-outline',
        glyph: 'align-h-center',
        onPress: () => handleMultiAlign('center'),
        accessibilityLabel: 'Center horizontally',
        accessibilityHint: 'Align selected layers to the horizontal center of the selection',
        hapticFeedback: 'light',
      },
      {
        id: 'look-multi-align-middle',
        label: 'Center vertically',
        icon: 'swap-vertical-outline',
        glyph: 'align-v-center',
        onPress: () => handleMultiAlign('middle'),
        accessibilityLabel: 'Center vertically',
        accessibilityHint: 'Align selected layers to the vertical center of the selection',
        hapticFeedback: 'light',
      },
      // Distribution needs three layers; with two it would be a silent no-op.
      ...(handleMultiDistribute && selectedLayerIds.length >= 3
        ? [
            {
              id: 'look-multi-distribute-h',
              label: 'Space evenly across',
              icon: 'reorder-four-outline' as const,
              glyph: 'distribute-h' as const,
              onPress: () => handleMultiDistribute('horizontal'),
              accessibilityLabel: 'Space evenly across',
              accessibilityHint: 'Gives the selected layers equal horizontal gaps',
              hapticFeedback: 'light' as const,
            },
            {
              id: 'look-multi-distribute-v',
              label: 'Space evenly down',
              icon: 'reorder-three-outline' as const,
              glyph: 'distribute-v' as const,
              onPress: () => handleMultiDistribute('vertical'),
              accessibilityLabel: 'Space evenly down',
              accessibilityHint: 'Gives the selected layers equal vertical gaps',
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
  } = params;

  // ── look-sticker-selected: Edit (interactive only), Duplicate, Delete, Front/Back ──
  const lookStickerEdit: ToolDefinition[] = selectedLayer && LAYER_TYPE_TO_PICKER_MODE[selectedLayer.type]
    ? [{
        id: 'look-sticker-edit',
        label: 'Edit',
        icon: 'create-outline',
        glyph: 'edit',
        onPress: () => handleEditLayer(selectedLayer),
        accessibilityLabel: 'Edit sticker',
        accessibilityHint: 'Reopens this sticker in its editor',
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
        label: 'Duplicate',
        icon: 'duplicate-outline',
        glyph: 'duplicate',
        onPress: () => selectedLayer && handleDuplicateLayer(selectedLayer.id),
        accessibilityLabel: 'Duplicate',
        hapticFeedback: 'light',
      },
      {
        id: 'look-sticker-delete',
        label: 'Delete',
        icon: 'trash-outline',
        glyph: 'delete',
        onPress: () => selectedLayer && handleDeleteLayer(selectedLayer.id),
        accessibilityLabel: 'Delete',
        hapticFeedback: 'medium',
      },
    ],
    overflow: [
      {
        id: 'look-sticker-front',
        label: 'Front',
        icon: 'arrow-up',
        glyph: 'bring-forward',
        onPress: () => selectedLayer && handleReorderLayer(selectedLayer.id, 'forward'),
        accessibilityLabel: 'Bring forward',
        hapticFeedback: 'light',
      },
      {
        id: 'look-sticker-back',
        label: 'Back',
        icon: 'arrow-down',
        glyph: 'bring-back',
        onPress: () => selectedLayer && handleReorderLayer(selectedLayer.id, 'backward'),
        accessibilityLabel: 'Send backward',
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
