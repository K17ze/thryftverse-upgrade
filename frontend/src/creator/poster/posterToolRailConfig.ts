/**
 * posterToolRailConfig — Pure tool rail configuration builder for the
 * Poster composer.
 *
 * Extracted from PosterComposerScreen to separate the tool rail
 * configuration (the context-sensitive ToolGroup[] that drives the
 * ContextToolRail) from the screen's rendering orchestration.
 *
 * This module exports a single pure function `buildPosterToolRail` that
 * accepts all the handlers and state the tool rail depends on and
 * returns the ToolGroup[] array. No React hooks — just a config builder.
 *
 * Each context maps to a ToolGroup with up to 4 primary tools + overflow.
 * All onPress handlers wire to EXISTING handlers — no new actions.
 *
 * Pattern follows the extracted hooks (usePosterSession.ts, etc.) but
 * is a pure function, not a hook, since the tool rail config has no
 * state or effects of its own.
 */

import type { NativeStackNavigationProp, RootStackParamList } from '../../navigation/types';
import type { CreatorLayer } from '../core/projectStore/composition';
import type { useHaptic } from '../../hooks/useHaptic';
import type { ToastType } from '../../context/ToastContext';
import type {
  ToolGroup,
  ToolDefinition,
  ToolContext,
} from '../core/toolRegistry';
import type { CreatorToolRailLane } from '../plugins/CreatorToolPlugin';
import { TEXT_STYLE_PRESETS } from '../tools/text/textStylePresets';
import { listingPriceText } from '../../../modules/thryft-media-export/src/stickerCardGeometry';
import type { ActiveSheet } from './useActiveSheet';
import type { AssetPickerMode } from '../surfaces/CreatorAssetPicker';

// ── Types ────────────────────────────────────────────────────────────

type Navigation = NativeStackNavigationProp<RootStackParamList, 'CreatorStudio'>;

export { LAYER_TYPE_TO_PICKER_MODE } from '../shared/layerEditModes';
import { LAYER_TYPE_TO_PICKER_MODE } from '../shared/layerEditModes';

/**
 * The haptic engine returned by useHaptic.
 */
type Haptic = ReturnType<typeof useHaptic>;

/**
 * The toast `show` function signature from ToastContext.
 */
type ShowToast = (message: string, type?: ToastType) => void;

/**
 * The mutation signature from CreatorContext.updateLayer (history-pushing).
 */
type UpdateLayerFn = (
  id: string,
  updates: Partial<CreatorLayer>,
  label?: string,
) => void;

/**
 * The active bottom surface. The tool rail is rendered when 'tools';
 * the timeline replaces it when 'timeline'; effects when 'effects'.
 */
type BottomSurface = 'tools' | 'timeline' | 'effects' | null;

export interface BuildPosterToolRailInput {
  /** Haptic engine. */
  haptic: Haptic;
  /** Opens a sheet (from useActiveSheet). */
  openSheet: (sheet: Exclude<ActiveSheet, null>) => void;
  /** The currently selected layer (drives context-specific tools). */
  selectedLayer: CreatorLayer | null;
  /** Updates a layer (history-pushing). From CreatorContext. */
  updateLayer: UpdateLayerFn;
  /** Toast show function. */
  show: ShowToast;
  /** Stack navigation prop. */
  navigation: Navigation;
  /** Total number of pages in the document. */
  pageCount: number;
  /** Whether the brush-mask cutout sheet is available on this device. */
  cutoutSupported: boolean;
  /** Whether the safe zone overlay is currently visible. */
  showSafeZone: boolean;
  /** The active bottom surface ('tools' | 'timeline' | 'effects' | null). */
  bottomSurface: BottomSurface;
  /** Callback when the user switches to moodboard. */
  onEntryTypeChange: (type: 'look' | 'poster' | 'moodboard') => void;

  // ── State setters (stable references — not in the dep array) ──
  /** Setter for showPreview state. */
  setShowPreview: (value: boolean) => void;
  /** Setter for showSafeZone state. */
  setShowSafeZone: (value: boolean | ((prev: boolean) => boolean)) => void;
  /** Setter for showTemplates state. */
  setShowTemplates: (value: boolean) => void;
  /** Setter for the transient selected clip id. */
  setSelectedClipId: (id: string | null) => void;
  /** Setter for userRequestedTimeline state. */
  setUserRequestedTimeline: (value: boolean) => void;
  /** Setter for bottomSurface state. */
  setBottomSurface: (surface: BottomSurface) => void;
  /** Setter for the asset picker mode. */
  setPickerMode: (mode: AssetPickerMode | null) => void;
  /**
   * Setter for the layer the asset picker is editing/replacing. When
   * set, handlePickerAddLayer swaps the picked layer onto it (keeping
   * placement) instead of appending a new layer.
   */
  setEditingLayer: (layer: CreatorLayer | null) => void;
  /** Setter for the text color picker visibility. */
  setShowTextColorPicker: (value: boolean) => void;

  // ── Action handlers ──
  /** Adds a text layer directly on the canvas. */
  handleAddText: () => void;
  /** Opens the sticker picker. */
  handleAddStickers: () => void;
  /** Opens the product/listing picker. */
  handleAddProduct: () => void;
  /** Opens the effects bottom sheet. */
  handleAddEffects: () => void;
  /** Opens the drawing tool. */
  handleDraw: () => void;
  /** Adds a new frame/page. */
  handleAddFrame: () => void;
  /** Toggles the timeline bottom surface. */
  handleTimelineToggle: () => void;
  /** Opens the inline editor or picker for the selected layer. */
  handleEditLayer: (layer: CreatorLayer) => void;
  /** Reorders a layer forward or backward. */
  handleReorderLayer: (id: string, direction: 'forward' | 'backward') => void;
  /** Duplicates a layer. */
  handleDuplicateLayer: (id: string) => void;
  /** Deletes a layer. */
  handleDeleteLayer: (id: string) => void;
  /** Opens the crop editor for the selected media. */
  handleCropAction: () => void;
  /** Opens the cutout (brush mask) sheet for the selected media. */
  handleCutoutAction: () => void;
  /** Opens the adjust panel for the selected media. */
  handleAdjustAction: () => void;
  /** Toggles auto-adjust on the selected media. */
  handleAutoAdjust: () => void;

  // ── Multi-select handlers (poster-multi-select context) ──
  /** Brings all selected layers to the front of the z-order. */
  handleMultiFront: () => void;
  /** Sends all selected layers to the back of the z-order. */
  handleMultiBack: () => void;
  /** Deletes all selected layers and exits multi-select. */
  handleMultiDelete: () => void;
  /** Aligns all selected layers to the selection bounding box. */
  handleMultiAlign: (alignment: 'center' | 'middle') => void;
  /** Equal-gap distribution; offered only for 3+ selected layers. */
  handleMultiDistribute?: (axis: 'horizontal' | 'vertical') => void;
  /** Current multi-selection — gates distribution (needs 3+). */
  selectedLayerIds?: string[];

  /**
   * D1 — resolves tool-plugin slot contributions for a context + lane.
   * Supplied by usePosterToolRail, backed by the CreatorToolRegistry.
   * Optional: when absent the builder produces the authored tool set
   * with no plugin items (tests, non-poster hosts).
   */
  resolveSlotItems?: (context: ToolContext, lane: CreatorToolRailLane) => ToolDefinition[];
}

// ── Config builder ───────────────────────────────────────────────────

/**
 * Builds the context-sensitive tool rail configuration for the Poster
 * composer. Pure function — no React hooks, no side effects beyond the
 * closures captured in the returned onPress handlers.
 *
 * Returns a ToolGroup[] array (one group per ToolContext) that the
 * ContextToolRail consumes to render the appropriate tool set.
 */
export function buildPosterToolRail({
  haptic,
  openSheet,
  selectedLayer,
  updateLayer,
  show,
  navigation,
  pageCount,
  cutoutSupported,
  bottomSurface,
  onEntryTypeChange,
  setShowPreview,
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
  handleMultiFront,
  handleMultiBack,
  handleMultiDelete,
  handleMultiAlign,
  handleMultiDistribute,
  selectedLayerIds = [],
  resolveSlotItems,
}: BuildPosterToolRailInput): ToolGroup[] {
  const mk = (
    id: string,
    label: string,
    icon: ToolDefinition['icon'],
    onPress: () => void,
    accessibilityLabel: string,
    accessibilityHint?: string,
    glyph?: ToolDefinition['glyph'],
    active?: boolean,
    capabilityId?: string,
  ): ToolDefinition => ({
    id,
    label,
    icon,
    glyph,
    onPress,
    accessibilityLabel,
    accessibilityHint,
    active,
    capabilityId,
  });

  // Plugin slot contributions resolved through the registry (D1). When
  // no resolver is supplied the groups are the authored set only.
  const pluginItems = (context: ToolContext, lane: CreatorToolRailLane): ToolDefinition[] =>
    resolveSlotItems?.(context, lane) ?? [];

  // Overflow tools shared across contexts (Layers, Preview, Safe Zone,
  // Templates, Moodboard, Drafts, Settings, Add Frame)
  //
  // D1: safe-zone is no longer an inline mk(...) — it is contributed by
  // safeZoneToolPlugin through the registry. Plugin overflow items are
  // spliced at safe-zone's original position (between Preview and
  // Templates) so the "More" menu order is unchanged by the migration.
  // The function is per-context because availability is resolved
  // against the group's own context.
  const sharedOverflow = (context: ToolContext): ToolDefinition[] => [
    mk('transitions', 'Transitions', 'swap-horizontal-outline', () => { haptic.light(); openSheet('transitions'); }, 'Transitions', 'Opens the transition picker for the current frame', 'transition'),
    mk('layers', 'Layers', 'layers-outline', () => { openSheet('layers'); }, 'Layers', 'Opens the layers panel', 'layers'),
    mk('preview', 'Preview', 'eye-outline', () => { setShowPreview(true); }, 'Preview', 'Previews the story', 'preview'),
    ...pluginItems(context, 'overflow'),
    mk('templates', 'Templates', 'grid-outline', () => { setShowTemplates(true); }, 'Templates', 'Opens the template browser', 'templates'),
    mk('moodboard', 'Moodboard', 'albums-outline', () => { onEntryTypeChange('moodboard'); }, 'Moodboard Studio', 'Switch to Moodboard Studio', 'moodboard'),
    mk('drafts', 'Drafts', 'document-text-outline', () => { navigation.navigate('CreatorDraftList'); }, 'Drafts', 'Opens saved drafts', 'drafts'),
    mk('settings', 'Settings', 'settings-outline', () => { openSheet('settings'); }, 'Settings', 'Opens composer settings', 'settings'),
  ];

  const addFrameOverflow: ToolDefinition[] = pageCount < 10
    ? [mk('add-frame', 'Add Frame', 'add-circle-outline', handleAddFrame, 'Add frame', 'Adds a new frame', 'add-frame')]
    : [];

  const productOverflow: ToolDefinition[] = [
    mk('product', 'Listing', 'pricetag-outline', handleAddProduct, 'Add listing', 'Opens the listing picker', 'product-tag', undefined, 'stickerProduct'),
  ];

  // ── poster-photo-default: Text, Stickers, Draw, Product ──
  // 2026 flagship creator UX: ≤4 primary actions (Meta Edits / Instagram /
  // CapCut pattern). Order follows the reference composer grammar —
  // content tools first (Snap's capture-review column opens caption →
  // draw → sticker), commerce last (meta slot). Timeline stays in
  // overflow — it is canvas-dominant for a single photo (auto-hidden).
  // The primary layer is ruthlessly guarded against feature creep; the
  // 4 most common creative actions are immediately visible, everything
  // else is one tap away under "More".
  //
  // Icons: purpose-built CreatorGlyph SVGs (not generic Ionicons) for
  // creative tools — this is the designed icon family for the creator
  // department. Universally understood actions (close, delete, etc.) still
  // use Ionicons.
  //
  // capabilityId gates each creation tool against the capability registry
  // (acceptance gate 6: tools generated from capability truth).
  const photoDefault: ToolGroup = {
    context: 'poster-photo-default',
    primary: [
      mk('text', 'Text', 'text', handleAddText, 'Add text', 'Opens the text picker', 'text', undefined, 'stickerText'),
      mk('stickers', 'Stickers', 'happy-outline', handleAddStickers, 'Add stickers', 'Opens the sticker picker', 'sticker'),
      mk('draw', 'Draw', 'brush-outline', handleDraw, 'Draw', 'Opens the drawing tool', 'drawing', undefined, 'layerDraw'),
      ...productOverflow,
    ],
    overflow: [
      mk('effects', 'Effects', 'color-filter-outline', handleAddEffects, 'Effects', 'Opens effects for the background photo', 'filter', undefined, 'imageFilter'),
      mk('gif', 'GIF', 'film-outline', () => setPickerMode('gif'), 'Add GIF', 'Opens the GIF picker', 'gif', undefined, 'layerGif'),
      mk('music', 'Music', 'musical-notes-outline', () => setPickerMode('music'), 'Add music', 'Opens the music picker', 'music', undefined, 'stickerMusic'),
      mk('shape', 'Shape', 'shapes-outline', () => setPickerMode('shape'), 'Add shape', 'Opens the shape picker', 'shape', undefined, 'layerDecorative'),
      mk('timeline', 'Timeline', 'film-outline', handleTimelineToggle, 'Timeline', 'Expands the timeline for editing clip timing and overlays', 'timeline', bottomSurface === 'timeline'),
      ...addFrameOverflow,
      ...sharedOverflow('poster-photo-default'),
    ],
  };

  // ── poster-video-default: Text, Stickers, Timeline, Product ──
  // Same reference grammar as the photo rail — content tools lead
  // (caption/sticker slots open the column), the media tool (Timeline,
  // the job-to-be-done for video editing) follows, commerce closes.
  const videoDefault: ToolGroup = {
    context: 'poster-video-default',
    primary: [
      mk('text', 'Text', 'text', handleAddText, 'Add text', 'Opens the text picker', 'text', undefined, 'stickerText'),
      mk('stickers', 'Stickers', 'happy-outline', handleAddStickers, 'Add stickers', 'Opens the sticker picker', 'sticker'),
      mk('timeline', 'Timeline', 'film-outline', handleTimelineToggle, 'Timeline', 'Toggles the video timeline', 'timeline', bottomSurface === 'timeline'),
      ...productOverflow,
    ],
    overflow: [
      mk('draw', 'Draw', 'brush-outline', handleDraw, 'Draw', 'Opens the drawing tool', 'drawing', undefined, 'layerDraw'),
      mk('gif', 'GIF', 'film-outline', () => setPickerMode('gif'), 'Add GIF', 'Opens the GIF picker', 'gif', undefined, 'layerGif'),
      mk('music', 'Music', 'musical-notes-outline', () => setPickerMode('music'), 'Add music', 'Opens the music picker', 'music', undefined, 'stickerMusic'),
      mk('shape', 'Shape', 'shapes-outline', () => setPickerMode('shape'), 'Add shape', 'Opens the shape picker', 'shape', undefined, 'layerDecorative'),
      ...addFrameOverflow,
      ...sharedOverflow('poster-video-default'),
    ],
  };

  // ── poster-multi-select: Front, Back, Delete + align overflow ──
  // Mirrors the Look composer's look-multi-select group — same bulk
  // actions (z-order, delete, bounding-box align) so both composers
  // speak one selection grammar.
  const multiSelect: ToolGroup = {
    context: 'poster-multi-select',
    primary: [
      mk('multi-front', 'Front', 'arrow-up', handleMultiFront, 'Bring to front', 'Brings all selected layers to the front', 'bring-forward'),
      mk('multi-back', 'Back', 'arrow-down', handleMultiBack, 'Send to back', 'Sends all selected layers to the back', 'bring-back'),
      mk('multi-delete', 'Delete', 'trash-outline', handleMultiDelete, 'Delete', 'Deletes all selected layers', 'delete'),
    ],
    overflow: [
      mk('multi-align-center', 'Center horizontally', 'swap-horizontal-outline', () => handleMultiAlign('center'), 'Center horizontally', 'Aligns selected layers to the horizontal center of the selection', 'align-h-center'),
      mk('multi-align-middle', 'Center vertically', 'swap-vertical-outline', () => handleMultiAlign('middle'), 'Center vertically', 'Aligns selected layers to the vertical center of the selection', 'align-v-center'),
      // Distribution needs three layers; with two it would be a silent no-op.
      ...(handleMultiDistribute && selectedLayerIds.length >= 3 ? [
        mk('multi-distribute-h', 'Space evenly across', 'reorder-four-outline', () => handleMultiDistribute('horizontal'), 'Space evenly across', 'Gives the selected layers equal horizontal gaps', 'distribute-h'),
        mk('multi-distribute-v', 'Space evenly down', 'reorder-three-outline', () => handleMultiDistribute('vertical'), 'Space evenly down', 'Gives the selected layers equal vertical gaps', 'distribute-v'),
      ] : []),
    ],
  };

  // ── poster-media-selected: Replace, Crop, Adjust, Effects ──
  // Per report §7.4: the 4 most relevant media-editing actions are
  // Replace, Crop, Adjust, Effects. Auto-enhance moves to overflow —
  // it's a one-tap convenience, not a primary editing mode. Advanced
  // tools (cutout, animation, speed curve, reverse, freeze frame,
  // audio fade) remain in overflow grouped under Edit.
  const isVideoMedia = selectedLayer?.type === 'media' && selectedLayer.payload.mediaType === 'video';
  const editClipTool = mk('edit-clip', 'Edit Clip', 'film-outline', () => {
    if (!selectedLayer) return;
    haptic.light();
    setSelectedClipId(selectedLayer.id);
    setUserRequestedTimeline(true);
    setBottomSurface('timeline');
  }, 'Edit clip', 'Expands the timeline to trim and adjust the video clip', 'timeline');
  const mediaSelected: ToolGroup = {
    context: 'poster-media-selected',
    primary: isVideoMedia
      ? [
          mk('replace', 'Replace', 'swap-horizontal-outline', () => { if (selectedLayer) handleEditLayer(selectedLayer); }, 'Replace video', 'Replaces the selected video', 'replace'),
          editClipTool,
          mk('duplicate', 'Duplicate', 'duplicate-outline', () => { if (selectedLayer) handleDuplicateLayer(selectedLayer.id); }, 'Duplicate clip', 'Duplicates the selected video clip', 'duplicate'),
          mk('delete', 'Delete', 'trash-outline', () => { if (selectedLayer) handleDeleteLayer(selectedLayer.id); }, 'Delete clip', 'Deletes the selected video clip', 'delete'),
        ]
      : [
          mk('replace', 'Replace', 'swap-horizontal-outline', () => { if (selectedLayer) handleEditLayer(selectedLayer); }, 'Replace photo', 'Replaces the selected photo', 'replace'),
          mk('crop', 'Crop', 'crop-outline', handleCropAction, 'Crop', 'Opens the pixel crop editor', 'crop'),
          mk('adjust', 'Adjust', 'options-outline', handleAdjustAction, 'Adjust', 'Opens exposure and color controls', 'adjust'),
          mk('effects', 'Effects', 'color-filter-outline', handleAddEffects, 'Effects', 'Opens photo effects and filters', 'filter'),
        ],
    overflow: [
      // Motion — the animated transform overlay (handheld / ken-burns /
      // zoom bursts…) shared by photos and clips: it previews on the
      // canvas through the same evaluator the exporter samples.
      mk('motion', 'Motion', 'pulse-outline', () => { haptic.light(); openSheet('motion'); }, 'Motion', 'Opens the motion effect picker for this media', 'keyframe'),
      ...(!isVideoMedia ? [
        mk('auto', 'Auto', 'bulb-outline', handleAutoAdjust, 'Auto', 'Applies one-tap color correction', 'enhance'),
        ...(cutoutSupported ? [mk('cutout', 'Cutout', 'cut-outline', handleCutoutAction, 'Cutout', 'Paint a mask to keep or remove parts of the photo', 'cutout')] : []),
        mk('animation', 'Animation', 'analytics-outline', () => { haptic.light(); openSheet('keyframes'); }, 'Animation', 'Opens the keyframe editor for the selected layer', 'keyframe'),
      ] : [
        // ── Video-specific advanced tools (time context) ──
        // Per report §7.4: Split, Trim, Speed, Volume appear only when
        // a video clip is selected (via Edit Clip → timeline toolbar).
        // These advanced tools extend that set — they are grouped under
        // Edit in the overflow, not flat-dumped.
        mk('speed-curve', 'Speed Curve', 'analytics-outline', () => { haptic.light(); openSheet('speedCurve'); }, 'Speed curve', 'Opens the variable speed ramping editor', 'speed-curve'),
        mk('reverse', 'Reverse', 'play-skip-back-outline', () => { haptic.light(); openSheet('reverse'); }, 'Reverse', 'Reverses the video clip playback', 'reverse'),
        mk('freeze-frame', 'Freeze Frame', 'pause-outline', () => { haptic.light(); openSheet('freezeFrame'); }, 'Freeze frame', 'Adds a freeze frame at a specific point', 'freeze-frame'),
        mk('audio-fade', 'Audio Fade', 'volume-mute-outline', () => { haptic.light(); openSheet('audioFade'); }, 'Audio fade', 'Sets audio fade in and out durations', 'waveform'),
      ]),
      mk('front', 'Front', 'arrow-up', () => { if (selectedLayer) handleReorderLayer(selectedLayer.id, 'forward'); }, 'Bring forward', 'Brings the layer forward', 'bring-forward'),
      mk('back', 'Back', 'arrow-down', () => { if (selectedLayer) handleReorderLayer(selectedLayer.id, 'backward'); }, 'Send backward', 'Sends the layer backward', 'bring-back'),
      ...(!isVideoMedia ? [
        mk('duplicate', 'Duplicate', 'duplicate-outline', () => { if (selectedLayer) handleDuplicateLayer(selectedLayer.id); }, 'Duplicate', 'Duplicates the layer', 'duplicate'),
        mk('delete', 'Delete', 'trash-outline', () => { if (selectedLayer) handleDeleteLayer(selectedLayer.id); }, 'Delete', 'Deletes the layer', 'delete'),
      ] : []),
      ...sharedOverflow('poster-media-selected'),
    ],
  };

  // ── poster-text-selected: Edit, Font, Color, Align, More ──
  // The Align tool's glyph is dynamic — it reflects the current alignment
  // state of the selected text layer. This is the Snapchat/Instagram pattern:
  // the icon shows the current state, not a generic "align" symbol.
  const currentAlignment = selectedLayer?.type === 'text'
    ? (selectedLayer.payload.alignment ?? 'center')
    : 'center';
  const alignGlyph: ToolDefinition['glyph'] =
    currentAlignment === 'left' ? 'align-left'
    : currentAlignment === 'right' ? 'align-right'
    : 'align-center';
  const textSelected: ToolGroup = {
    context: 'poster-text-selected',
    primary: [
      mk('edit', 'Edit', 'create-outline', () => { if (selectedLayer) handleEditLayer(selectedLayer); }, 'Edit text', 'Opens the inline text editor', 'edit'),
      mk('font', 'Font', 'text-outline', () => {
        if (!selectedLayer || selectedLayer.type !== 'text') return;
        haptic.light();
        // Cycle through font presets (matches InlineTextToolbar behavior)
        const currentIdx = TEXT_STYLE_PRESETS.findIndex(p => p.id === (selectedLayer.payload.textStyle ?? 'clean'));
        const nextPreset = TEXT_STYLE_PRESETS[(currentIdx + 1) % TEXT_STYLE_PRESETS.length];
        updateLayer(selectedLayer.id, {
          type: 'text',
          payload: { ...selectedLayer.payload, textStyle: nextPreset.id as typeof selectedLayer.payload.textStyle },
        }, 'Change font style');
      }, 'Font', 'Cycles through font styles', 'text'),
      mk('color', 'Color', 'color-palette-outline', () => {
        if (!selectedLayer || selectedLayer.type !== 'text') return;
        haptic.light();
        setShowTextColorPicker(true);
      }, 'Color', 'Opens the color picker', 'palette'),
      mk('align', 'Align', 'text', () => {
        if (!selectedLayer || selectedLayer.type !== 'text') return;
        haptic.light();
        const current = selectedLayer.payload.alignment ?? 'center';
        const next = current === 'left' ? 'center' : current === 'center' ? 'right' : 'left';
        updateLayer(selectedLayer.id, {
          type: 'text',
          payload: { ...selectedLayer.payload, alignment: next },
        }, 'Change alignment');
      }, 'Align', 'Cycles text alignment', alignGlyph),
    ],
    overflow: [
      mk('front', 'Front', 'arrow-up', () => { if (selectedLayer) handleReorderLayer(selectedLayer.id, 'forward'); }, 'Bring forward', 'Brings the layer forward', 'bring-forward'),
      mk('back', 'Back', 'arrow-down', () => { if (selectedLayer) handleReorderLayer(selectedLayer.id, 'backward'); }, 'Send backward', 'Sends the layer backward', 'bring-back'),
      mk('duplicate', 'Duplicate', 'duplicate-outline', () => { if (selectedLayer) handleDuplicateLayer(selectedLayer.id); }, 'Duplicate', 'Duplicates the layer', 'duplicate'),
      mk('delete', 'Delete', 'trash-outline', () => { if (selectedLayer) handleDeleteLayer(selectedLayer.id); }, 'Delete', 'Deletes the layer', 'delete'),
      ...sharedOverflow('poster-text-selected'),
    ],
  };

  // ── poster-sticker-selected: Edit, Replace, More ──
  const stickerSelected: ToolGroup = {
    context: 'poster-sticker-selected',
    primary: [
      // Edit only exists when the layer type has a dedicated editor —
      // decorative/gif/music/adjustment layers get Replace + ordering only.
      ...(selectedLayer && LAYER_TYPE_TO_PICKER_MODE[selectedLayer.type]
        ? [mk('edit', 'Edit', 'create-outline', () => { handleEditLayer(selectedLayer); }, 'Edit sticker', 'Edits the selected sticker', 'edit')]
        : []),
      // Replace must mark the selected layer as the picker's edit target
      // (the same editingLayer path handleEditLayer uses) — picker mode
      // alone leaves editingLayer null, so the picked sticker would
      // append a second layer instead of swapping onto this one.
      mk('replace', 'Replace', 'swap-horizontal-outline', () => {
        if (!selectedLayer) return;
        setEditingLayer(selectedLayer);
        setPickerMode('stickers');
      }, 'Replace sticker', 'Replaces the selected sticker', 'replace'),
    ],
    overflow: [
      mk('front', 'Front', 'arrow-up', () => { if (selectedLayer) handleReorderLayer(selectedLayer.id, 'forward'); }, 'Bring forward', 'Brings the layer forward', 'bring-forward'),
      mk('back', 'Back', 'arrow-down', () => { if (selectedLayer) handleReorderLayer(selectedLayer.id, 'backward'); }, 'Send backward', 'Sends the layer backward', 'bring-back'),
      mk('duplicate', 'Duplicate', 'duplicate-outline', () => { if (selectedLayer) handleDuplicateLayer(selectedLayer.id); }, 'Duplicate', 'Duplicates the layer', 'duplicate'),
      mk('delete', 'Delete', 'trash-outline', () => { if (selectedLayer) handleDeleteLayer(selectedLayer.id); }, 'Delete', 'Deletes the layer', 'delete'),
      ...sharedOverflow('poster-sticker-selected'),
    ],
  };

  // ── poster-product-selected: Item, Price, More ──
  const productSelected: ToolGroup = {
    context: 'poster-product-selected',
    primary: [
      mk('item', 'Item', 'bag-handle-outline', () => { if (selectedLayer) handleEditLayer(selectedLayer); }, 'Edit item', 'Links a different listing', 'product-tag'),
      // The price this action reads out is the price the sticker the author just placed shows, so it
      // goes through the one rule money has in this product (`stickerCardGeometry.ts`'s
      // `listingPriceText`): the currency the amount is stored in, pence only when the amount carries
      // them, the whole part grouped the way that currency groups it. Written as a template literal with
      // the amount fixed to two decimals, this action said `£85.00` and `£1234.75` while the sticker
      // beside it said `£85` and `£1,234.75`. The glyph is a price tag rather than a dollar sign for the
      // same reason: the action has no authority to name a currency the document does not.
      mk('price', 'Price', 'pricetag-outline', () => {
        if (!selectedLayer || selectedLayer.type !== 'product') return;
        haptic.light();
        const amount = selectedLayer.payload.snapshotPriceGbp;
        const priceText = amount === undefined || amount === null ? '' : listingPriceText(amount);
        if (priceText !== '') {
          show(priceText);
        } else {
          show('No price set');
        }
      }, 'Price', 'Shows the linked listing price'),
    ],
    overflow: [
      mk('front', 'Front', 'arrow-up', () => { if (selectedLayer) handleReorderLayer(selectedLayer.id, 'forward'); }, 'Bring forward', 'Brings the layer forward', 'bring-forward'),
      mk('back', 'Back', 'arrow-down', () => { if (selectedLayer) handleReorderLayer(selectedLayer.id, 'backward'); }, 'Send backward', 'Sends the layer backward', 'bring-back'),
      mk('duplicate', 'Duplicate', 'duplicate-outline', () => { if (selectedLayer) handleDuplicateLayer(selectedLayer.id); }, 'Duplicate', 'Duplicates the layer', 'duplicate'),
      mk('delete', 'Delete', 'trash-outline', () => { if (selectedLayer) handleDeleteLayer(selectedLayer.id); }, 'Delete', 'Deletes the layer', 'delete'),
      ...sharedOverflow('poster-product-selected'),
    ],
  };

  return [
    photoDefault,
    videoDefault,
    multiSelect,
    mediaSelected,
    textSelected,
    stickerSelected,
    productSelected,
  ];
}
