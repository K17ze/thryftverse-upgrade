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
import {
  deriveToolActiveState,
  type CompositionContext,
  type ToolGroup,
  type ToolDefinition,
  type ToolContext,
} from '../core/toolRegistry';
import type { ToolSessionState } from '../core/toolLifecycle';
import type { CreatorToolRailLane } from './plugins/CreatorToolPlugin';
import { TEXT_STYLE_PRESETS } from '../tools/text/textStylePresets';
import { listingPriceText } from '../../../modules/thryft-media-export/src/stickerCardGeometry';
import type { ActiveSheet } from './useActiveSheet';
import type { AssetPickerMode } from '../shared/assetPickerModes';
import type { useAppTranslation } from '../../i18n/useAppTranslation';

/**
 * The `t` function returned by `useAppTranslation('creator')`. Rail labels,
 * accessibility strings and toast copy are resolved at build time inside
 * the caller's `useMemo`, so a locale change rebuilds the groups fresh.
 */
export type PosterToolRailTranslate = ReturnType<typeof useAppTranslation>['t'];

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
  /** Resolves `creator` namespace keys for rail labels, a11y and toasts. */
  t: PosterToolRailTranslate;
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
  /**
   * Optional composition snapshot consumed by `deriveToolActiveState`.
   * When provided, any tool whose id maps to a live mode — draw workspace
   * (`drawMode`), crop editor (`cropMode`), cutout preview
   * (`cutoutPreview`), applied effects (`hasEffects`), attached mask
   * (`hasMask`) — renders its selected state on the rail and in the
   * overflow sheet. The screen wires pickerMode/crop/cutout state through
   * `usePosterToolRail` into this field.
   */
  compositionContext?: CompositionContext;
  /**
   * D2 — explicit tool-session lifecycle states keyed by tool id. When a
   * tool's session is present it rides on the ToolDefinition as
   * `sessionState`; the rail contract reads it as the single source of
   * truth for selection + press veto instead of inferring from booleans.
   */
  toolSessions?: Readonly<Record<string, ToolSessionState>>;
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
  /** True while auto-adjust's pixel analysis runs. The rail's `auto` tool
   *  reports it as `busy` so the control shows work instead of swallowing
   *  the tap (AGENTS.md §13). */
  isAutoAdjusting?: boolean;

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
  t,
  openSheet,
  selectedLayer,
  updateLayer,
  show,
  navigation,
  pageCount,
  cutoutSupported,
  bottomSurface,
  compositionContext,
  toolSessions,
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
  isAutoAdjusting = false,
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
    sessionState?: ToolSessionState,
  ): ToolDefinition => ({
    id,
    label,
    icon,
    glyph,
    onPress,
    accessibilityLabel,
    accessibilityHint,
    // Explicit per-tool state (e.g. timeline open) ORs with the derived
    // mode state — a tool stays truthful in both lanes.
    active: active === true
      || (compositionContext !== undefined && deriveToolActiveState(id, compositionContext)),
    // D2: when the host supplies an explicit tool-session lifecycle state
    // for this tool it rides on the definition; the rail contract reads it
    // as the single source of truth for selection + press veto.
    sessionState: sessionState ?? toolSessions?.[id],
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
    mk('transitions', t('poster.toolRail.transitions'), 'swap-horizontal-outline', () => { haptic.light(); openSheet('transitions'); }, t('poster.toolRail.transitions'), t('poster.toolRail.transitionsHint'), 'transition'),
    mk('layers', t('poster.toolRail.layers'), 'layers-outline', () => { openSheet('layers'); }, t('poster.toolRail.layers'), t('poster.toolRail.layersHint'), 'layers'),
    mk('captions', t('poster.toolRail.captions'), 'chatbox-ellipses-outline', () => { haptic.light(); openSheet('captions'); }, t('poster.toolRail.captions'), t('poster.toolRail.captionsHint'), 'caption'),
    mk('preview', t('poster.toolRail.preview'), 'eye-outline', () => { setShowPreview(true); }, t('poster.toolRail.preview'), t('poster.toolRail.previewHint'), 'preview'),
    ...pluginItems(context, 'overflow'),
    mk('templates', t('poster.toolRail.templates'), 'grid-outline', () => { setShowTemplates(true); }, t('poster.toolRail.templates'), t('poster.toolRail.templatesHint'), 'templates'),
    mk('moodboard', t('poster.toolRail.moodboard'), 'albums-outline', () => { onEntryTypeChange('moodboard'); }, t('poster.toolRail.moodboardStudioA11y'), t('poster.toolRail.moodboardHint'), 'moodboard'),
    mk('drafts', t('poster.toolRail.drafts'), 'document-text-outline', () => { navigation.navigate('CreatorDraftList'); }, t('poster.toolRail.drafts'), t('poster.toolRail.draftsHint'), 'drafts'),
    mk('settings', t('poster.toolRail.settings'), 'settings-outline', () => { openSheet('settings'); }, t('poster.toolRail.settings'), t('poster.toolRail.settingsHint'), 'settings'),
  ];

  const addFrameOverflow: ToolDefinition[] = pageCount < 10
    ? [mk('add-frame', t('poster.toolRail.addFrame'), 'add-circle-outline', handleAddFrame, t('poster.toolRail.addFrameA11y'), t('poster.toolRail.addFrameHint'), 'add-frame')]
    : [];

  const productOverflow: ToolDefinition[] = [
    mk('product', t('poster.toolRail.listing'), 'pricetag-outline', handleAddProduct, t('poster.toolRail.addListingA11y'), t('poster.toolRail.listingHint'), 'product-tag', undefined, 'stickerProduct'),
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
      mk('text', t('poster.toolRail.text'), 'text', handleAddText, t('poster.toolRail.addTextA11y'), t('poster.toolRail.textPickerHint'), 'text', undefined, 'stickerText'),
      mk('stickers', t('poster.toolRail.stickers'), 'happy-outline', handleAddStickers, t('poster.toolRail.addStickersA11y'), t('poster.toolRail.stickerPickerHint'), 'sticker'),
      mk('layers', t('poster.toolRail.layers'), 'layers-outline', () => { openSheet('layers'); }, t('poster.toolRail.layers'), t('poster.toolRail.layersHint'), 'layers'),
      mk('draw', t('poster.toolRail.draw'), 'brush-outline', handleDraw, t('poster.toolRail.draw'), t('poster.toolRail.drawHint'), 'drawing', undefined, 'layerDraw'),
      ...productOverflow,
    ],
    overflow: [
      mk('effects', t('poster.toolRail.effects'), 'color-filter-outline', handleAddEffects, t('poster.toolRail.effects'), t('poster.toolRail.effectsPhotoHint'), 'filter', bottomSurface === 'effects', 'imageFilter'),
      mk('gif', t('poster.toolRail.gif'), 'film-outline', () => setPickerMode('gif'), t('poster.toolRail.addGifA11y'), t('poster.toolRail.gifPickerHint'), 'gif', undefined, 'layerGif'),
      mk('music', t('poster.toolRail.music'), 'musical-notes-outline', () => setPickerMode('music'), t('poster.toolRail.addMusicA11y'), t('poster.toolRail.musicPickerHint'), 'music', undefined, 'stickerMusic'),
      mk('shape', t('poster.toolRail.shape'), 'shapes-outline', () => setPickerMode('shape'), t('poster.toolRail.addShapeA11y'), t('poster.toolRail.shapePickerHint'), 'shape', undefined, 'layerDecorative'),
      mk('timeline', t('poster.toolRail.timeline'), 'film-outline', handleTimelineToggle, t('poster.toolRail.timeline'), t('poster.toolRail.timelineExpandHint'), 'timeline', bottomSurface === 'timeline'),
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
      mk('text', t('poster.toolRail.text'), 'text', handleAddText, t('poster.toolRail.addTextA11y'), t('poster.toolRail.textPickerHint'), 'text', undefined, 'stickerText'),
      mk('stickers', t('poster.toolRail.stickers'), 'happy-outline', handleAddStickers, t('poster.toolRail.addStickersA11y'), t('poster.toolRail.stickerPickerHint'), 'sticker'),
      mk('timeline', t('poster.toolRail.timeline'), 'film-outline', handleTimelineToggle, t('poster.toolRail.timeline'), t('poster.toolRail.timelineToggleHint'), 'timeline', bottomSurface === 'timeline'),
      ...productOverflow,
    ],
    overflow: [
      mk('draw', t('poster.toolRail.draw'), 'brush-outline', handleDraw, t('poster.toolRail.draw'), t('poster.toolRail.drawHint'), 'drawing', undefined, 'layerDraw'),
      mk('gif', t('poster.toolRail.gif'), 'film-outline', () => setPickerMode('gif'), t('poster.toolRail.addGifA11y'), t('poster.toolRail.gifPickerHint'), 'gif', undefined, 'layerGif'),
      mk('music', t('poster.toolRail.music'), 'musical-notes-outline', () => setPickerMode('music'), t('poster.toolRail.addMusicA11y'), t('poster.toolRail.musicPickerHint'), 'music', undefined, 'stickerMusic'),
      mk('shape', t('poster.toolRail.shape'), 'shapes-outline', () => setPickerMode('shape'), t('poster.toolRail.addShapeA11y'), t('poster.toolRail.shapePickerHint'), 'shape', undefined, 'layerDecorative'),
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
      mk('multi-front', t('poster.toolRail.front'), 'arrow-up', handleMultiFront, t('poster.toolRail.bringToFrontA11y'), t('poster.toolRail.bringToFrontHint'), 'bring-forward'),
      mk('multi-back', t('poster.toolRail.back'), 'arrow-down', handleMultiBack, t('poster.toolRail.sendToBackA11y'), t('poster.toolRail.sendToBackHint'), 'bring-back'),
      mk('multi-delete', t('poster.toolRail.delete'), 'trash-outline', handleMultiDelete, t('poster.toolRail.delete'), t('poster.toolRail.deleteSelectedHint'), 'delete'),
    ],
    overflow: [
      mk('multi-align-center', t('poster.toolRail.centerHorizontally'), 'swap-horizontal-outline', () => handleMultiAlign('center'), t('poster.toolRail.centerHorizontally'), t('poster.toolRail.centerHorizontallyHint'), 'align-h-center'),
      mk('multi-align-middle', t('poster.toolRail.centerVertically'), 'swap-vertical-outline', () => handleMultiAlign('middle'), t('poster.toolRail.centerVertically'), t('poster.toolRail.centerVerticallyHint'), 'align-v-center'),
      // Distribution needs three layers; with two it would be a silent no-op.
      ...(handleMultiDistribute && selectedLayerIds.length >= 3 ? [
        mk('multi-distribute-h', t('poster.toolRail.spaceEvenlyAcross'), 'reorder-four-outline', () => handleMultiDistribute('horizontal'), t('poster.toolRail.spaceEvenlyAcross'), t('poster.toolRail.spaceEvenlyAcrossHint'), 'distribute-h'),
        mk('multi-distribute-v', t('poster.toolRail.spaceEvenlyDown'), 'reorder-three-outline', () => handleMultiDistribute('vertical'), t('poster.toolRail.spaceEvenlyDown'), t('poster.toolRail.spaceEvenlyDownHint'), 'distribute-v'),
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
  const editClipTool = mk('edit-clip', t('poster.toolRail.editClip'), 'film-outline', () => {
    if (!selectedLayer) return;
    haptic.light();
    setSelectedClipId(selectedLayer.id);
    setUserRequestedTimeline(true);
    setBottomSurface('timeline');
  }, t('poster.toolRail.editClipA11y'), t('poster.toolRail.editClipHint'), 'timeline');
  const mediaSelected: ToolGroup = {
    context: 'poster-media-selected',
    primary: isVideoMedia
      ? [
          mk('replace', t('poster.toolRail.replace'), 'swap-horizontal-outline', () => { if (selectedLayer) handleEditLayer(selectedLayer); }, t('poster.toolRail.replaceVideoA11y'), t('poster.toolRail.replaceVideoHint'), 'replace'),
          editClipTool,
          mk('duplicate', t('poster.toolRail.duplicate'), 'duplicate-outline', () => { if (selectedLayer) handleDuplicateLayer(selectedLayer.id); }, t('poster.toolRail.duplicateClipA11y'), t('poster.toolRail.duplicateClipHint'), 'duplicate'),
          mk('delete', t('poster.toolRail.delete'), 'trash-outline', () => { if (selectedLayer) handleDeleteLayer(selectedLayer.id); }, t('poster.toolRail.deleteClipA11y'), t('poster.toolRail.deleteClipHint'), 'delete'),
        ]
      : [
          mk('replace', t('poster.toolRail.replace'), 'swap-horizontal-outline', () => { if (selectedLayer) handleEditLayer(selectedLayer); }, t('poster.toolRail.replacePhotoA11y'), t('poster.toolRail.replacePhotoHint'), 'replace'),
          mk('crop', t('poster.toolRail.crop'), 'crop-outline', handleCropAction, t('poster.toolRail.crop'), t('poster.toolRail.cropHint'), 'crop'),
          mk('adjust', t('poster.toolRail.adjust'), 'options-outline', handleAdjustAction, t('poster.toolRail.adjust'), t('poster.toolRail.adjustHint'), 'adjust', bottomSurface === 'effects'),
          mk('effects', t('poster.toolRail.effects'), 'color-filter-outline', handleAddEffects, t('poster.toolRail.effects'), t('poster.toolRail.effectsFilterHint'), 'filter', bottomSurface === 'effects'),
        ],
    overflow: [
      // Motion — the animated transform overlay (handheld / ken-burns /
      // zoom bursts…) shared by photos and clips: it previews on the
      // canvas through the same evaluator the exporter samples.
      mk('motion', t('poster.toolRail.motion'), 'pulse-outline', () => { haptic.light(); openSheet('motion'); }, t('poster.toolRail.motion'), t('poster.toolRail.motionHint'), 'keyframe'),
      ...(!isVideoMedia ? [
        // Auto-adjust awaits real pixel analysis — the only rail tool here
        // that does. Report it busy so the button shows the work rather than
        // looking idle while its own re-entrancy guard eats the tap.
        { ...mk('auto', t('poster.toolRail.auto'), 'bulb-outline', handleAutoAdjust, t('poster.toolRail.auto'), t('poster.toolRail.autoHint'), 'enhance'), busy: isAutoAdjusting },
        ...(cutoutSupported ? [mk('cutout', t('poster.toolRail.cutout'), 'cut-outline', handleCutoutAction, t('poster.toolRail.cutout'), t('poster.toolRail.cutoutHint'), 'cutout')] : []),
        mk('animation', t('poster.toolRail.animation'), 'analytics-outline', () => { haptic.light(); openSheet('keyframes'); }, t('poster.toolRail.animation'), t('poster.toolRail.animationHint'), 'keyframe'),
      ] : [
        // ── Video-specific advanced tools (time context) ──
        // Per report §7.4: Split, Trim, Speed, Volume appear only when
        // a video clip is selected (via Edit Clip → timeline toolbar).
        // These advanced tools extend that set — they are grouped under
        // Edit in the overflow, not flat-dumped.
        mk('speed-curve', t('poster.toolRail.speedCurve'), 'analytics-outline', () => { haptic.light(); openSheet('speedCurve'); }, t('poster.toolRail.speedCurve'), t('poster.toolRail.speedCurveHint'), 'speed-curve'),
        mk('reverse', t('poster.toolRail.reverse'), 'play-skip-back-outline', () => { haptic.light(); openSheet('reverse'); }, t('poster.toolRail.reverse'), t('poster.toolRail.reverseHint'), 'reverse'),
        mk('freeze-frame', t('poster.toolRail.freezeFrame'), 'pause-outline', () => { haptic.light(); openSheet('freezeFrame'); }, t('poster.toolRail.freezeFrame'), t('poster.toolRail.freezeFrameHint'), 'freeze-frame'),
        mk('audio-fade', t('poster.toolRail.audioFade'), 'volume-mute-outline', () => { haptic.light(); openSheet('audioFade'); }, t('poster.toolRail.audioFade'), t('poster.toolRail.audioFadeHint'), 'waveform'),
      ]),
      mk('front', t('poster.toolRail.front'), 'arrow-up', () => { if (selectedLayer) handleReorderLayer(selectedLayer.id, 'forward'); }, t('poster.toolRail.bringForwardA11y'), t('poster.toolRail.bringForwardHint'), 'bring-forward'),
      mk('back', t('poster.toolRail.back'), 'arrow-down', () => { if (selectedLayer) handleReorderLayer(selectedLayer.id, 'backward'); }, t('poster.toolRail.sendBackwardA11y'), t('poster.toolRail.sendBackwardHint'), 'bring-back'),
      ...(!isVideoMedia ? [
        mk('duplicate', t('poster.toolRail.duplicate'), 'duplicate-outline', () => { if (selectedLayer) handleDuplicateLayer(selectedLayer.id); }, t('poster.toolRail.duplicate'), t('poster.toolRail.duplicateHint'), 'duplicate'),
        mk('delete', t('poster.toolRail.delete'), 'trash-outline', () => { if (selectedLayer) handleDeleteLayer(selectedLayer.id); }, t('poster.toolRail.delete'), t('poster.toolRail.deleteHint'), 'delete'),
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
      mk('edit', t('poster.toolRail.edit'), 'create-outline', () => { if (selectedLayer) handleEditLayer(selectedLayer); }, t('poster.toolRail.editTextA11y'), t('poster.toolRail.editTextHint'), 'edit'),
      mk('font', t('poster.toolRail.font'), 'text-outline', () => {
        if (!selectedLayer || selectedLayer.type !== 'text') return;
        haptic.light();
        // Cycle through font presets (matches InlineTextToolbar behavior)
        const currentIdx = TEXT_STYLE_PRESETS.findIndex(p => p.id === (selectedLayer.payload.textStyle ?? 'clean'));
        const nextPreset = TEXT_STYLE_PRESETS[(currentIdx + 1) % TEXT_STYLE_PRESETS.length];
        updateLayer(selectedLayer.id, {
          type: 'text',
          payload: { ...selectedLayer.payload, textStyle: nextPreset.id as typeof selectedLayer.payload.textStyle },
        }, t('composer.history.changeFontStyle'));
      }, t('poster.toolRail.font'), t('poster.toolRail.fontHint'), 'text'),
      mk('color', t('poster.toolRail.color'), 'color-palette-outline', () => {
        if (!selectedLayer || selectedLayer.type !== 'text') return;
        haptic.light();
        setShowTextColorPicker(true);
      }, t('poster.toolRail.color'), t('poster.toolRail.colorHint'), 'palette'),
      mk('align', t('poster.toolRail.align'), 'text', () => {
        if (!selectedLayer || selectedLayer.type !== 'text') return;
        haptic.light();
        const current = selectedLayer.payload.alignment ?? 'center';
        const next = current === 'left' ? 'center' : current === 'center' ? 'right' : 'left';
        updateLayer(selectedLayer.id, {
          type: 'text',
          payload: { ...selectedLayer.payload, alignment: next },
        }, t('composer.history.changeAlignment'));
      }, t('poster.toolRail.align'), t('poster.toolRail.alignHint'), alignGlyph),
    ],
    overflow: [
      mk('front', t('poster.toolRail.front'), 'arrow-up', () => { if (selectedLayer) handleReorderLayer(selectedLayer.id, 'forward'); }, t('poster.toolRail.bringForwardA11y'), t('poster.toolRail.bringForwardHint'), 'bring-forward'),
      mk('back', t('poster.toolRail.back'), 'arrow-down', () => { if (selectedLayer) handleReorderLayer(selectedLayer.id, 'backward'); }, t('poster.toolRail.sendBackwardA11y'), t('poster.toolRail.sendBackwardHint'), 'bring-back'),
      mk('duplicate', t('poster.toolRail.duplicate'), 'duplicate-outline', () => { if (selectedLayer) handleDuplicateLayer(selectedLayer.id); }, t('poster.toolRail.duplicate'), t('poster.toolRail.duplicateHint'), 'duplicate'),
      mk('delete', t('poster.toolRail.delete'), 'trash-outline', () => { if (selectedLayer) handleDeleteLayer(selectedLayer.id); }, t('poster.toolRail.delete'), t('poster.toolRail.deleteHint'), 'delete'),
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
        ? [mk('edit', t('poster.toolRail.edit'), 'create-outline', () => { handleEditLayer(selectedLayer); }, t('poster.toolRail.editStickerA11y'), t('poster.toolRail.editStickerHint'), 'edit')]
        : []),
      // Replace must mark the selected layer as the picker's edit target
      // (the same editingLayer path handleEditLayer uses) — picker mode
      // alone leaves editingLayer null, so the picked sticker would
      // append a second layer instead of swapping onto this one.
      mk('replace', t('poster.toolRail.replace'), 'swap-horizontal-outline', () => {
        if (!selectedLayer) return;
        setEditingLayer(selectedLayer);
        setPickerMode('stickers');
      }, t('poster.toolRail.replaceStickerA11y'), t('poster.toolRail.replaceStickerHint'), 'replace'),
    ],
    overflow: [
      mk('front', t('poster.toolRail.front'), 'arrow-up', () => { if (selectedLayer) handleReorderLayer(selectedLayer.id, 'forward'); }, t('poster.toolRail.bringForwardA11y'), t('poster.toolRail.bringForwardHint'), 'bring-forward'),
      mk('back', t('poster.toolRail.back'), 'arrow-down', () => { if (selectedLayer) handleReorderLayer(selectedLayer.id, 'backward'); }, t('poster.toolRail.sendBackwardA11y'), t('poster.toolRail.sendBackwardHint'), 'bring-back'),
      mk('duplicate', t('poster.toolRail.duplicate'), 'duplicate-outline', () => { if (selectedLayer) handleDuplicateLayer(selectedLayer.id); }, t('poster.toolRail.duplicate'), t('poster.toolRail.duplicateHint'), 'duplicate'),
      mk('delete', t('poster.toolRail.delete'), 'trash-outline', () => { if (selectedLayer) handleDeleteLayer(selectedLayer.id); }, t('poster.toolRail.delete'), t('poster.toolRail.deleteHint'), 'delete'),
      ...sharedOverflow('poster-sticker-selected'),
    ],
  };

  // ── poster-product-selected: Item, Price, More ──
  const productSelected: ToolGroup = {
    context: 'poster-product-selected',
    primary: [
      mk('item', t('poster.toolRail.item'), 'bag-handle-outline', () => { if (selectedLayer) handleEditLayer(selectedLayer); }, t('poster.toolRail.editItemA11y'), t('poster.toolRail.editItemHint'), 'product-tag'),
      // The price this action reads out is the price the sticker the author just placed shows, so it
      // goes through the one rule money has in this product (`stickerCardGeometry.ts`'s
      // `listingPriceText`): the currency the amount is stored in, pence only when the amount carries
      // them, the whole part grouped the way that currency groups it. Written as a template literal with
      // the amount fixed to two decimals, this action said `£85.00` and `£1234.75` while the sticker
      // beside it said `£85` and `£1,234.75`. The glyph is a price tag rather than a dollar sign for the
      // same reason: the action has no authority to name a currency the document does not.
      mk('price', t('poster.toolRail.price'), 'pricetag-outline', () => {
        if (!selectedLayer || selectedLayer.type !== 'product') return;
        haptic.light();
        const amount = selectedLayer.payload.snapshotPriceGbp;
        const priceText = amount === undefined || amount === null ? '' : listingPriceText(amount);
        if (priceText !== '') {
          show(priceText);
        } else {
          show(t('poster.toolRail.noPriceSet'));
        }
      }, t('poster.toolRail.price'), t('poster.toolRail.priceHint')),
    ],
    overflow: [
      mk('front', t('poster.toolRail.front'), 'arrow-up', () => { if (selectedLayer) handleReorderLayer(selectedLayer.id, 'forward'); }, t('poster.toolRail.bringForwardA11y'), t('poster.toolRail.bringForwardHint'), 'bring-forward'),
      mk('back', t('poster.toolRail.back'), 'arrow-down', () => { if (selectedLayer) handleReorderLayer(selectedLayer.id, 'backward'); }, t('poster.toolRail.sendBackwardA11y'), t('poster.toolRail.sendBackwardHint'), 'bring-back'),
      mk('duplicate', t('poster.toolRail.duplicate'), 'duplicate-outline', () => { if (selectedLayer) handleDuplicateLayer(selectedLayer.id); }, t('poster.toolRail.duplicate'), t('poster.toolRail.duplicateHint'), 'duplicate'),
      mk('delete', t('poster.toolRail.delete'), 'trash-outline', () => { if (selectedLayer) handleDeleteLayer(selectedLayer.id); }, t('poster.toolRail.delete'), t('poster.toolRail.deleteHint'), 'delete'),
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
