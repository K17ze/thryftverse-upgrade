/**
 * CreatorGlyph — purpose-built SVG glyph system for creator-specific concepts.
 *
 * Editorial/creative tools (trim, split, crop, keyframe, speed-curve, waveform,
 * layers, etc.) get custom SVG paths with a consistent optical system, the
 * house grammar:
 *   - 24×24 viewBox, 2.0 stroke width, round caps and joins
 *   - container nouns draw the shared 20×20 @2..22 r5 box (22×22 outer live)
 *   - open glyphs span ≥18 on the major axis inside the [1,23] live area
 *   - selected variants are solid silhouettes whose interior meaning is
 *     kept as evenodd knockouts — never a filled blob
 *   - pixel-aligned at common DPR
 *
 * Universally understood actions (close, back, play, pause, search, delete,
 * share, camera-flip, chevron, plus, check, settings) are NOT duplicated here —
 * consumers should use Ionicons from @expo/vector-icons for those.
 *
 * Glyph renderers live under ./glyphs/, split by category:
 *   - editingGlyphs.tsx      — video / timeline editing
 *   - arrangementGlyphs.tsx  — layers, z-order, composition overlays
 *   - styleGlyphs.tsx        — color / style + adjust / enhance
 *   - textGlyphs.tsx         — text tools and alignment
 *   - toolGlyphs.tsx         — creative tools, audio, history
 *
 * Design references:
 *   - 05_ICONS_BUTTONS_CONTROL_CRAFT.md §1 (Purpose-built creator glyph layer)
 *   - AGENTS.md §4 (Icon grammar: one family, one optical band, stable rule)
 *   - AGENTS.md §13 (Control quality)
 */
import React from 'react';
import { Svg, G } from 'react-native-svg';
import { IONICONS_MATCH_STROKE, type GlyphRenderProps } from './glyphs/glyphShared';
import { useAppTheme } from '../../theme/ThemeContext';
import { IconColorRoleMap, type IconColorRole } from '../../theme/iconTokens';
import {
  TrimGlyph,
  SplitGlyph,
  CropGlyph,
  RotateGlyph,
  CutoutGlyph,
  KeyframeGlyph,
  SpeedCurveGlyph,
  WaveformGlyph,
  ReverseGlyph,
  FreezeFrameGlyph,
  TimelineGlyph,
  TransitionGlyph,
  FadeInGlyph,
  FadeOutGlyph,
} from './glyphs/editingGlyphs';
import {
  LayersGlyph,
  ArrangeGlyph,
  BringForwardGlyph,
  BringBackGlyph,
  SafeZoneGlyph,
  ProductTagGlyph,
  MultiSelectGlyph,
  LinkGlyph,
  TimerGlyph,
  HashtagGlyph,
  AlignHCenterGlyph,
  AlignVCenterGlyph,
  DistributeHGlyph,
  DistributeVGlyph,
  DuplicateGlyph,
  CopyGlyph,
  PasteGlyph,
  ReplaceGlyph,
  MoreGlyph,
} from './glyphs/arrangementGlyphs';
import {
  GradientGlyph,
  EyedropperGlyph,
  OpacityGlyph,
  StrokeGlyph,
  ShadowGlyph,
  PaletteGlyph,
  EnhanceGlyph,
  AdjustGlyph,
  FilterGlyph,
} from './glyphs/styleGlyphs';
import {
  TextGlyph,
  TextBackgroundGlyph,
  CaptionGlyph,
  AlignLeftGlyph,
  AlignCenterGlyph,
  AlignRightGlyph,
  BoldGlyph,
  ItalicGlyph,
  UnderlineGlyph,
  FontGlyph,
} from './glyphs/textGlyphs';
import {
  DrawingGlyph,
  EditGlyph,
  EraserGlyph,
  StickerGlyph,
  AudioGlyph,
  AudioMutedGlyph,
  MusicGlyph,
  VoiceoverGlyph,
  UndoGlyph,
  RedoGlyph,
  PreviewGlyph,
  TemplatesGlyph,
  MoodboardGlyph,
  DraftsGlyph,
  SettingsGlyph,
  AddFrameGlyph,
  AddPhotoGlyph,
  GifGlyph,
  ShapeGlyph,
  DeleteGlyph,
} from './glyphs/toolGlyphs';

// ── Types ────────────────────────────────────────────────────────────

/**
 * All creator-specific glyph names. Universally understood actions
 * (close, back, play, etc.) are intentionally excluded — use Ionicons.
 */
export type CreatorGlyphName =
  // Video / timeline editing
  | 'trim'
  | 'split'
  | 'crop'
  | 'rotate'
  | 'cutout'
  | 'keyframe'
  | 'speed-curve'
  | 'waveform'
  | 'reverse'
  | 'freeze-frame'
  | 'timeline'
  | 'transition'
  | 'fade-in'
  | 'fade-out'
  // Layer / arrangement
  | 'layers'
  | 'arrange'
  | 'bring-forward'
  | 'bring-back'
  | 'align-h-center'
  | 'align-v-center'
  | 'distribute-h'
  | 'distribute-v'
  | 'duplicate'
  | 'copy'
  | 'paste'
  | 'replace'
  | 'more'
  // Color / style
  | 'gradient'
  | 'eyedropper'
  | 'opacity'
  | 'stroke'
  | 'shadow'
  | 'palette'
  // Text
  | 'text'
  | 'text-background'
  | 'caption'
  | 'font'
  | 'align-left'
  | 'align-center'
  | 'align-right'
  | 'bold'
  | 'italic'
  | 'underline'
  // Composition
  | 'safe-zone'
  | 'product-tag'
  | 'multi-select'
  | 'link'
  | 'timer'
  | 'hashtag'
  // Adjust / enhance
  | 'enhance'
  | 'adjust'
  | 'filter'
  // Creative tools
  | 'drawing'
  | 'edit'
  | 'eraser'
  | 'sticker'
  // Rail glyphs — one family across the tool rails
  | 'preview'
  | 'templates'
  | 'moodboard'
  | 'drafts'
  | 'settings'
  | 'add-frame'
  | 'add-photo'
  | 'gif'
  | 'shape'
  | 'delete'
  // Audio
  | 'audio'
  | 'audio-muted'
  | 'music'
  | 'voiceover'
  // History
  | 'undo'
  | 'redo';

export interface CreatorGlyphProps {
  /** Which glyph to render. */
  name: CreatorGlyphName;
  /** Glyph size in points (default 24). */
  size?: number;
  /** Stroke / fill color. */
  color?: string;
  /** Semantic color role used when no explicit color escape hatch is supplied. */
  colorRole?: IconColorRole;
  /** When true, renders the filled/selected variant where meaningful. */
  selected?: boolean;
  /**
   * Stroke weight in 24-grid units (default 2.0 — the house weight).
   * Only plugin tools that still fall back to an AppIcon pass
   * `IONICONS_MATCH_STROKE` to keep the mixed row at one weight.
   */
  strokeWidth?: number;
  /**
   * Optional accessibility label for screen readers. When omitted the glyph
   * is treated as decorative and hidden from accessibility services — the
   * control it sits inside owns the accessible name.
   */
  accessibilityLabel?: string;
  /** Optional accessibility hint describing what the glyph conveys. */
  accessibilityHint?: string;
  /** Test ID for testing. */
  testID?: string;
}

// ── Constants ────────────────────────────────────────────────────────

const VIEWBOX = 24;

/** Re-exported so surfaces can match Ionicons optical weight without
 *  reaching into the glyph grammar internals. See glyphShared.ts. */
export { IONICONS_MATCH_STROKE };

// ── Glyph registry ───────────────────────────────────────────────────

const GLYPH_REGISTRY: Record<CreatorGlyphName, (props: GlyphRenderProps) => React.ReactElement> = {
  trim: TrimGlyph,
  split: SplitGlyph,
  crop: CropGlyph,
  rotate: RotateGlyph,
  cutout: CutoutGlyph,
  keyframe: KeyframeGlyph,
  'speed-curve': SpeedCurveGlyph,
  waveform: WaveformGlyph,
  reverse: ReverseGlyph,
  'freeze-frame': FreezeFrameGlyph,
  timeline: TimelineGlyph,
  transition: TransitionGlyph,
  'fade-in': FadeInGlyph,
  'fade-out': FadeOutGlyph,
  layers: LayersGlyph,
  arrange: ArrangeGlyph,
  'bring-forward': BringForwardGlyph,
  'bring-back': BringBackGlyph,
  'align-h-center': AlignHCenterGlyph,
  'align-v-center': AlignVCenterGlyph,
  'distribute-h': DistributeHGlyph,
  'distribute-v': DistributeVGlyph,
  duplicate: DuplicateGlyph,
  copy: CopyGlyph,
  paste: PasteGlyph,
  replace: ReplaceGlyph,
  more: MoreGlyph,
  gradient: GradientGlyph,
  eyedropper: EyedropperGlyph,
  opacity: OpacityGlyph,
  stroke: StrokeGlyph,
  shadow: ShadowGlyph,
  palette: PaletteGlyph,
  text: TextGlyph,
  'text-background': TextBackgroundGlyph,
  caption: CaptionGlyph,
  font: FontGlyph,
  'align-left': AlignLeftGlyph,
  'align-center': AlignCenterGlyph,
  'align-right': AlignRightGlyph,
  bold: BoldGlyph,
  italic: ItalicGlyph,
  underline: UnderlineGlyph,
  'safe-zone': SafeZoneGlyph,
  'product-tag': ProductTagGlyph,
  'multi-select': MultiSelectGlyph,
  link: LinkGlyph,
  timer: TimerGlyph,
  hashtag: HashtagGlyph,
  enhance: EnhanceGlyph,
  adjust: AdjustGlyph,
  filter: FilterGlyph,
  drawing: DrawingGlyph,
  edit: EditGlyph,
  eraser: EraserGlyph,
  sticker: StickerGlyph,
  audio: AudioGlyph,
  'audio-muted': AudioMutedGlyph,
  music: MusicGlyph,
  voiceover: VoiceoverGlyph,
  undo: UndoGlyph,
  redo: RedoGlyph,
  preview: PreviewGlyph,
  templates: TemplatesGlyph,
  moodboard: MoodboardGlyph,
  drafts: DraftsGlyph,
  settings: SettingsGlyph,
  'add-frame': AddFrameGlyph,
  'add-photo': AddPhotoGlyph,
  gif: GifGlyph,
  shape: ShapeGlyph,
  delete: DeleteGlyph,
};

// ── Component ────────────────────────────────────────────────────────

/**
 * Renders a purpose-built creator glyph at the given size and color.
 *
 * All custom glyphs use a 24×24 viewBox with the house 2.0 stroke weight,
 * round caps and joins, and matched optical weight. When `selected` is true,
 * glyphs render a solid silhouette with interior detail kept as knockouts.
 *
 * For universally understood actions (close, back, play, pause, search,
 * delete, share, camera-flip, chevron, plus, check, settings), use Ionicons
 * from @expo/vector-icons instead.
 */
export function CreatorGlyph({
  name,
  size = 24,
  color,
  colorRole = 'default',
  selected = false,
  strokeWidth,
  accessibilityLabel,
  accessibilityHint,
  testID,
}: CreatorGlyphProps): React.ReactElement {
  if (color !== undefined) {
    return (
      <CreatorGlyphSvg
        name={name}
        size={size}
        color={color}
        selected={selected}
        strokeWidth={strokeWidth}
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        testID={testID}
      />
    );
  }

  return (
    <ThemedCreatorGlyph
      name={name}
      size={size}
      colorRole={colorRole}
      selected={selected}
      strokeWidth={strokeWidth}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      testID={testID}
    />
  );
}

function ThemedCreatorGlyph(props: CreatorGlyphProps): React.ReactElement {
  const { colors } = useAppTheme();
  const color = colors[IconColorRoleMap[props.colorRole ?? 'default']];
  return <CreatorGlyphSvg {...props} color={color} />;
}

function CreatorGlyphSvg({
  name,
  size = 24,
  color = 'currentColor',
  selected = false,
  strokeWidth,
  accessibilityLabel,
  accessibilityHint,
  testID,
}: CreatorGlyphProps): React.ReactElement {
  const GlyphRenderer = GLYPH_REGISTRY[name];
  if (!GlyphRenderer) {
    if (__DEV__) {
      console.warn(`CreatorGlyph: unknown glyph name "${name}"`);
    }
    return <Svg width={size} height={size} viewBox={`0 0 ${VIEWBOX} ${VIEWBOX}`} />;
  }

  // A glyph without a label is decorative — the control it sits inside owns
  // the accessible name. `accessible={false}` alone still leaves the node
  // reachable to Android's accessibility tree, so the pair is spelled out
  // (same discipline as AppIcon's decorative path).
  const isAccessible = Boolean(accessibilityLabel);

  return (
    <Svg
      width={size}
      height={size}
      viewBox={`0 0 ${VIEWBOX} ${VIEWBOX}`}
      fill="none"
      accessible={isAccessible}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityRole={isAccessible ? 'image' : undefined}
      accessibilityElementsHidden={!isAccessible}
      importantForAccessibility={isAccessible ? 'yes' : 'no-hide-descendants'}
      testID={testID}
    >
      <G color={color}>
        <GlyphRenderer selected={selected} strokeWidth={strokeWidth} />
      </G>
    </Svg>
  );
}
