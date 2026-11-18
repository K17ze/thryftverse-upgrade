/**
 * CanvasAccessibilityLabels — comprehensive accessibility label generators
 * for the Thryftverse creator canvas.
 *
 * Provides descriptive, screen-reader-friendly labels for:
 *   - Layers (type, position, size, state)
 *   - Tools (name + active state)
 *   - Timeline (current time, duration, clip count)
 *   - Color picker (hex, hue, saturation, lightness)
 *   - Sliders (name + current value + range)
 *
 * Labels are designed to be useful for VoiceOver / TalkBack users:
 *   - They describe the *what* (object type), *where* (position/size),
 *     and *state* (selected, locked, hidden).
 *   - They avoid redundant information that the accessibilityRole already
 *     communicates.
 *
 * Per AGENTS.md §18: accessibility is a first-class requirement, not a
 * post-hoc addition.
 */

import type { CreatorLayer } from '../projectStore/composition';
import { getLayerCategoryLabel } from '../projectStore/composition/layerCategories';
import type { CreatorColor } from '../../color/ColorTypes';
import { rgbToHsl, toHexString } from '../../color/ColorMath';
import { formatTimecode } from '../playback/timecode';
import { namespaceT } from '../../../i18n/i18n';

// ── Layer labels ───────────────────────────────────────────────────────

/**
 * Generate a descriptive accessibility label for a creator layer.
 *
 * Format: "{Type} layer, {width}×{height} percent, at {x}%, {y}%, {state}"
 *
 * Example: "Text layer, 40×20 percent, at 50%, 50%, selected, locked"
 */
export function getLayerLabel(layer: CreatorLayer): string {
  const t = namespaceT('creator');
  const typeLabel = getLayerCategoryLabel(layer.type);
  const parts: string[] = [t('a11yCanvas.layerOfType', { type: typeLabel })];

  // Size as percentage of canvas
  const widthPct = Math.round(layer.width * 100);
  const heightPct = Math.round(layer.height * 100);
  parts.push(t('a11yCanvas.sizePercent', { width: widthPct, height: heightPct }));

  // Position as percentage (center-based, 0-100%)
  const xPct = Math.round(layer.x * 100);
  const yPct = Math.round(layer.y * 100);
  parts.push(t('a11yCanvas.atPosition', { x: xPct, y: yPct }));

  // Scale (only mention if non-default)
  if (Math.abs(layer.scale - 1) > 0.01) {
    parts.push(t('a11yCanvas.scalePercent', { percent: Math.round(layer.scale * 100) }));
  }

  // Rotation (only mention if non-zero)
  if (Math.abs(layer.rotation) > 0.5) {
    parts.push(t('a11yCanvas.rotationDegrees', { degrees: Math.round(layer.rotation) }));
  }

  // State flags
  if (layer.locked) parts.push(t('a11yCanvas.locked'));
  if (layer.hidden) parts.push(t('a11yCanvas.hidden'));

  return parts.join(', ');
}

/**
 * Generate a label for a selected layer that includes its z-order position.
 *
 * @param layer The layer to label.
 * @param zIndex The layer's z-index in the stack.
 * @param totalLayers Total number of layers in the stack.
 */
export function getLayerLabelWithZOrder(
  layer: CreatorLayer,
  zIndex: number,
  totalLayers: number,
): string {
  const t = namespaceT('creator');
  const base = getLayerLabel(layer);
  return `${base}, ${t('a11yCanvas.layerPosition', { index: zIndex + 1, total: totalLayers })}`;
}

// ── Tool labels ────────────────────────────────────────────────────────

/**
 * Creator tool identifiers. These match the tool registry IDs.
 */
export type CreatorToolName =
  | 'media'
  | 'text'
  | 'product'
  | 'sticker'
  | 'draw'
  | 'music'
  | 'effects'
  | 'filters'
  | 'adjust'
  | 'trim'
  | 'speed'
  | 'volume'
  | 'transitions'
  | 'captions'
  | 'voiceover'
  | 'audio'
  | 'color'
  | 'undo'
  | 'redo'
  | 'delete'
  | 'duplicate'
  | 'split'
  | 'replace'
  | 'play'
  | 'pause'
  | 'expand'
  | 'collapse'
  | 'eyedropper'
  | 'layers'
  | 'layout'
  | 'safeZone'
  | 'export';

/**
 * Generate an accessibility label for a creator tool button.
 *
 * @param tool The tool identifier.
 * @param isActive Whether the tool is currently active/selected.
 */
export function getToolLabel(tool: CreatorToolName, isActive: boolean = false): string {
  const t = namespaceT('creator');
  const labels: Record<CreatorToolName, string> = {
    media: t('a11yCanvas.tool.media'),
    text: t('a11yCanvas.tool.text'),
    product: t('a11yCanvas.tool.product'),
    sticker: t('a11yCanvas.tool.sticker'),
    draw: t('a11yCanvas.tool.draw'),
    music: t('a11yCanvas.tool.music'),
    effects: t('a11yCanvas.tool.effects'),
    filters: t('a11yCanvas.tool.filters'),
    adjust: t('a11yCanvas.tool.adjust'),
    trim: t('a11yCanvas.tool.trim'),
    speed: t('a11yCanvas.tool.speed'),
    volume: t('a11yCanvas.tool.volume'),
    transitions: t('a11yCanvas.tool.transitions'),
    captions: t('a11yCanvas.tool.captions'),
    voiceover: t('a11yCanvas.tool.voiceover'),
    audio: t('a11yCanvas.tool.audio'),
    color: t('a11yCanvas.tool.color'),
    undo: t('a11yCanvas.tool.undo'),
    redo: t('a11yCanvas.tool.redo'),
    delete: t('a11yCanvas.tool.delete'),
    duplicate: t('a11yCanvas.tool.duplicate'),
    split: t('a11yCanvas.tool.split'),
    replace: t('a11yCanvas.tool.replace'),
    play: t('a11yCanvas.tool.play'),
    pause: t('a11yCanvas.tool.pause'),
    expand: t('a11yCanvas.tool.expand'),
    collapse: t('a11yCanvas.tool.collapse'),
    eyedropper: t('a11yCanvas.tool.eyedropper'),
    layers: t('a11yCanvas.tool.layers'),
    layout: t('a11yCanvas.tool.layout'),
    safeZone: t('a11yCanvas.tool.safeZone'),
    export: t('a11yCanvas.tool.export'),
  };

  const base = labels[tool] ?? tool;
  return isActive ? t('a11yCanvas.toolActive', { name: base }) : base;
}

// ── Timeline labels ────────────────────────────────────────────────────

/**
 * Timeline state for label generation.
 */
export interface TimelineLabelState {
  /** Current playhead position in milliseconds. */
  currentTimeMs: number;
  /** Total timeline duration in milliseconds. */
  durationMs: number;
  /** Number of clips in the timeline. */
  clipCount: number;
  /** Whether playback is active. */
  isPlaying: boolean;
}

/**
 * Generate an accessibility label for the timeline as a whole.
 *
 * Example: "Timeline, 2 of 10 seconds, 3 clips, playing"
 */
export function getTimelineLabel(state: TimelineLabelState): string {
  const t = namespaceT('creator');
  const parts: string[] = [t('a11yCanvas.timeline')];

  const currentSec = (state.currentTimeMs / 1000).toFixed(1);
  const totalSec = (state.durationMs / 1000).toFixed(1);
  parts.push(t('a11yCanvas.timelinePosition', { current: currentSec, total: totalSec }));

  parts.push(t('a11yCanvas.clipCount', { count: state.clipCount }));

  if (state.isPlaying) parts.push(t('a11yCanvas.playing'));

  return parts.join(', ');
}

// ── Color labels ───────────────────────────────────────────────────────

/**
 * Generate an accessibility label for a color value.
 *
 * Includes hex, hue, saturation, and lightness — the information a
 * screen-reader user needs to understand and compare colors.
 *
 * Example: "Red, hex R-R-G-G-B-B, hue 0 degrees, full saturation, 50 percent lightness"
 */
export function getColorLabel(color: CreatorColor): string {
  const t = namespaceT('creator');
  const hex = toHexString(color).toUpperCase().replace('#', '');
  const hsl = rgbToHsl(color);
  const hueDeg = Math.round(hsl.h);
  const satPct = Math.round(hsl.s * 100);
  const lightPct = Math.round(hsl.l * 100);

  // Color name from hue (approximate)
  const colorName = t(`a11yCanvas.colorName.${hueToName(hsl.h, hsl.s, hsl.l)}`);

  // Saturation descriptor
  const satDesc = satPct === 0 ? t('a11yCanvas.noSaturation')
    : satPct === 100 ? t('a11yCanvas.fullSaturation')
    : t('a11yCanvas.saturationPercent', { percent: satPct });

  // Lightness descriptor
  const lightDesc = lightPct === 0 ? t('a11yCanvas.black')
    : lightPct === 100 ? t('a11yCanvas.white')
    : t('a11yCanvas.lightnessPercent', { percent: lightPct });

  // Alpha descriptor (only mention if not fully opaque)
  const alphaPart = color.a < 1
    ? `, ${t('a11yCanvas.opacityPercent', { percent: Math.round(color.a * 100) })}`
    : '';

  return `${colorName}, ${t('a11yCanvas.hexValue', { hex: hex.split('').join('-') })}, ${t('a11yCanvas.hueDegrees', { degrees: hueDeg })}, ${satDesc}, ${lightDesc}${alphaPart}`;
}

/**
 * Approximate color name key from HSL values — a stable id resolved through
 * `a11yCanvas.colorName.*` so the spoken word follows the active locale.
 */
function hueToName(hue: number, saturation: number, lightness: number): string {
  if (saturation < 0.1) {
    if (lightness < 0.15) return 'black';
    if (lightness > 0.85) return 'white';
    return 'gray';
  }

  const h = ((hue % 360) + 360) % 360;
  if (h < 15 || h >= 345) return 'red';
  if (h < 45) return 'orange';
  if (h < 75) return 'yellow';
  if (h < 105) return 'yellowGreen';
  if (h < 165) return 'green';
  if (h < 195) return 'cyan';
  if (h < 255) return 'blue';
  if (h < 285) return 'purple';
  return 'magenta';
}

// ── Slider labels ──────────────────────────────────────────────────────

/**
 * Generate an accessibility label for a slider control.
 *
 * @param name Human-readable slider name (e.g. "Speed", "Volume").
 * @param value Current value.
 * @param min Minimum value.
 * @param max Maximum value.
 * @param formatValue Optional formatter for the value display.
 */
export function getSliderLabel(
  name: string,
  value: number,
  min: number,
  max: number,
  formatValue?: (v: number) => string,
): string {
  const formatted = formatValue ? formatValue(value) : String(Math.round(value));
  const formattedMin = formatValue ? formatValue(min) : String(Math.round(min));
  const formattedMax = formatValue ? formatValue(max) : String(Math.round(max));
  return namespaceT('creator')('a11yCanvas.sliderValue', {
    name,
    value: formatted,
    min: formattedMin,
    max: formattedMax,
  });
}

// ── Canvas container label ─────────────────────────────────────────────

/**
 * Generate an accessibility label for the canvas container itself.
 *
 * @param layerCount Number of visible layers on the canvas.
 * @param mode The canvas mode (edit, preview, view).
 */
export function getCanvasLabel(layerCount: number, mode: 'edit' | 'preview' | 'view'): string {
  const t = namespaceT('creator');
  const modeLabel = mode === 'edit' ? t('a11yCanvas.canvasEdit')
    : mode === 'preview' ? t('a11yCanvas.canvasPreview')
    : t('a11yCanvas.canvasView');

  if (layerCount === 0) {
    return t('a11yCanvas.canvasEmpty', { mode: modeLabel });
  }

  return t('a11yCanvas.canvasLayers', { mode: modeLabel, count: layerCount });
}

// ── Accessibility actions for layer selection ──────────────────────────

import type { AccessibilityActionEvent } from 'react-native';

interface CanvasActionDef {
  name: string;
  /** Key inside `a11yCanvas.*`, resolved at call time via namespaceT. */
  labelKey: string;
}

const CANVAS_ACTION_DEFS: readonly CanvasActionDef[] = [
  { name: 'selectNextLayer', labelKey: 'a11yCanvas.actionSelectNext' },
  { name: 'selectPreviousLayer', labelKey: 'a11yCanvas.actionSelectPrevious' },
  { name: 'selectTopLayer', labelKey: 'a11yCanvas.actionSelectTop' },
  { name: 'selectBottomLayer', labelKey: 'a11yCanvas.actionSelectBottom' },
];

const SELECTED_CANVAS_ACTION_DEFS: readonly CanvasActionDef[] = [
  { name: 'selectNextLayer', labelKey: 'a11yCanvas.actionSelectNextSelected' },
  { name: 'selectPreviousLayer', labelKey: 'a11yCanvas.actionSelectPreviousSelected' },
  { name: 'selectTopLayer', labelKey: 'a11yCanvas.actionSelectTopSelected' },
  { name: 'selectBottomLayer', labelKey: 'a11yCanvas.actionSelectBottomSelected' },
];

/**
 * Accessibility actions for navigating between layers on the canvas.
 * Resolved at call time so labels follow the active locale — callers must
 * invoke this inside render, not capture the result at module scope.
 */
export function getCanvasAccessibilityActions(multiSelect = false): { name: string; label: string }[] {
  const t = namespaceT('creator');
  const defs = multiSelect ? SELECTED_CANVAS_ACTION_DEFS : CANVAS_ACTION_DEFS;
  return defs.map((def) => ({ name: def.name, label: t(def.labelKey) }));
}

/** Resolve canvas layer navigation in painter order (bottom to top). */
export function getCanvasLayerForAction(
  layers: readonly CreatorLayer[],
  selectedLayerId: string | null | undefined,
  action: string,
): CreatorLayer | null {
  if (layers.length === 0) return null;

  if (action === 'selectTopLayer') return layers[layers.length - 1];
  if (action === 'selectBottomLayer') return layers[0];

  const currentIndex = layers.findIndex((layer) => layer.id === selectedLayerId);
  if (currentIndex < 0) {
    if (action === 'selectNextLayer') return layers[0];
    if (action === 'selectPreviousLayer') return layers[layers.length - 1];
    return null;
  }
  if (action === 'selectNextLayer') {
    return layers[(currentIndex + 1 + layers.length) % layers.length];
  }
  if (action === 'selectPreviousLayer') {
    return layers[(currentIndex - 1 + layers.length) % layers.length];
  }
  return null;
}

/** Promote the navigated member without changing a multi-selection's membership. */
export function promoteCanvasLayerSelection(selectedLayerIds: readonly string[], layerId: string): string[] {
  if (!selectedLayerIds.includes(layerId)) return [layerId];
  return [layerId, ...selectedLayerIds.filter((id) => id !== layerId)];
}

/**
 * Type for canvas accessibility action events.
 */
export type CanvasAccessibilityActionName =
  (typeof CANVAS_ACTION_DEFS)[number]['name'];

/**
 * Handle a canvas accessibility action event.
 * Returns the name of the action to perform, or null if unrecognized.
 */
export function handleCanvasAccessibilityAction(
  event: AccessibilityActionEvent,
): CanvasAccessibilityActionName | null {
  const actionName = event.nativeEvent.actionName as CanvasAccessibilityActionName;
  if (CANVAS_ACTION_DEFS.some((a) => a.name === actionName)) {
    return actionName;
  }
  return null;
}
