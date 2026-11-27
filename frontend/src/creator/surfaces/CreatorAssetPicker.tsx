import React, {
  useState,
  useCallback,
  useEffect,
  useMemo } from 'react';
import { createStableId } from '../../utils/createStableId';
import type { CreatorLayer } from '../core/projectStore/composition';
import type { MediaPaletteEntry } from '../color/ColorTypes';
import { extractMediaPalette } from '../color/MediaPalette';
import type { AssetPickerMode } from '../shared/assetPickerModes';

// ── Extracted sheet components (Phase 2: Asset Picker Decomposition) ──
// These replace the monolithic inline pickers with dedicated, reusable
// sheet components. Each adapter wraps the new sheet to match the
// AssetPickerContent onAddLayer interface.
import { TextEditorSheet } from '../tools/text/TextEditorSheet';
import type { TextStyleConfig as NewTextStyleConfig } from '../tools/text/textStylePresets';
import { StickerBrowserSheet } from './stickers/StickerBrowserSheet';
import type { StickerDef as NewStickerDef } from './stickers/StickerCategories';
import type { AutoStickerInput } from './stickers/AutoStickerRail';
import { DrawingWorkspaceAdapter } from '../tools/drawing/DrawingWorkspaceAdapter';
import type { DrawingScene } from '../tools/drawing/DrawingCompositionStage';
import { AudioBrowserSheet } from './audio/AudioBrowserSheet';
import type { AudioConfig as NewAudioConfig } from './audio/AudioTypes';
import { namespaceT } from '../../i18n/i18n';
import { baseLayer, TEXT_COLORS, SHAPE_COLORS } from './pickers/pickerShared';
import { MediaPicker } from './pickers/MediaPicker';
import { ProductPicker } from './pickers/ProductPicker';
import { MentionPicker } from './pickers/MentionPicker';
import { LookPicker } from './pickers/LookPicker';
import { GifPicker } from './pickers/GifPicker';
import { QuizPicker } from './pickers/QuizPicker';
import { QuestionPicker } from './pickers/QuestionPicker';
import { EmojiSliderPicker } from './pickers/EmojiSliderPicker';
import { CountdownPicker } from './pickers/CountdownPicker';
import { ShapePicker } from './pickers/ShapePicker';
import { VotePicker } from './pickers/VotePicker';
import { LinkPicker } from './pickers/LinkPicker';
import { LocationPicker } from './pickers/LocationPicker';
import { HashtagPicker } from './pickers/HashtagPicker';
import { TimePicker } from './pickers/TimePicker';
import { WeatherPicker } from './pickers/WeatherPicker';

// AssetPickerMode is declared in creator/shared/assetPickerModes.ts. This file opens the
// pickers the modes name, so it used to own the vocabulary — and four feature groups plus a
// shared layer imported a data type from a component file.

export interface CreatorAssetPickerProps {
  visible: boolean;
  mode: AssetPickerMode;
  onClose: () => void;
  onAddLayer: (layer: CreatorLayer) => void;
  editingLayer?: CreatorLayer | null;
  /** Canonical composition and playhead for the drawing tool's preview. */
  drawingScene?: DrawingScene;
}

export function CreatorAssetPicker({ visible, mode, onClose, onAddLayer, editingLayer, drawingScene }: CreatorAssetPickerProps) {
  if (!visible) return null;

  return (
    <AssetPickerContent mode={mode} onClose={onClose} onAddLayer={onAddLayer} editingLayer={editingLayer} drawingScene={drawingScene} />
  );
}

// ── Phase 2 Adapters: wrap extracted sheets to match onAddLayer interface ──

/** Adapter for TextEditorSheet — converts (text, style) → text layer. */
function TextEditorAdapter({ onClose, onAddLayer, editingLayer }: { onClose: () => void; onAddLayer: (layer: CreatorLayer) => void; editingLayer?: CreatorLayer | null }) {
  const isEditing = editingLayer?.type === 'text';
  const existingPayload = editingLayer?.type === 'text' ? editingLayer.payload : null;
  const handleConfirm = useCallback((text: string, style: NewTextStyleConfig) => {
    // The TextStyleConfig fields mirror the text layer payload, but
    // `textStyle` is typed as `string` in TextStyleConfig while the
    // composition schema expects a specific union. Cast through unknown
    // to satisfy the schema — the values are always valid preset IDs.
    const payload = style as unknown as Record<string, unknown>;
    if (isEditing && editingLayer) {
      onAddLayer({
        ...editingLayer,
        payload: { ...editingLayer.payload, ...payload } as typeof editingLayer.payload } as CreatorLayer);
    } else {
      onAddLayer({
        ...baseLayer(createStableId('text'), 10),
        type: 'text' as const,
        width: 0.6,
        height: 0.1,
        payload: payload as never });
    }
    onClose();
  }, [isEditing, editingLayer, onAddLayer, onClose]);

  return (
    <TextEditorSheet
      visible={true}
      onClose={onClose}
      initialText={existingPayload?.text ?? ''}
      key={editingLayer?.id ?? "new-text"}
      initialStyle={existingPayload ?? undefined}
      onConfirm={handleConfirm}
    />
  );
}

/**
 * URI the auto-sticker rail can extract a palette from — the first visible
 * media layer on the current page (falling back to the first page). Videos
 * can't be decoded as images, so their thumbnail is the palette source;
 * when a video has no thumbnail there is honestly no palette to derive.
 */
function stickerPaletteSourceUri(scene?: DrawingScene): string | undefined {
  const page = scene?.page ?? scene?.document.pages[0];
  const media = page?.layers.find(
    (l): l is Extract<CreatorLayer, { type: 'media' }> =>
      l.type === 'media' && !l.hidden,
  );
  if (!media) return undefined;
  const { mediaType, mediaUri, thumbnailUri } = media.payload;
  return mediaType === 'video' ? thumbnailUri : mediaUri;
}

/** Adapter for StickerBrowserSheet — converts sticker selection → layer. */
function StickerBrowserAdapter({ onClose, onAddLayer, scene }: { onClose: () => void; onAddLayer: (layer: CreatorLayer) => void; scene?: DrawingScene }) {
  const [subMode, setSubMode] = useState<AssetPickerMode | null>(null);

  // Real palette for the Auto suggestions rail — extracted from the
  // current media via MediaPalette (document + season/product signals
  // come from the document itself; an empty palette still yields honest
  // seasonal suggestions).
  const [palette, setPalette] = useState<MediaPaletteEntry[]>([]);
  const paletteUri = useMemo(() => stickerPaletteSourceUri(scene), [scene]);
  useEffect(() => {
    if (!paletteUri) {
      setPalette([]);
      return;
    }
    let alive = true;
    extractMediaPalette(paletteUri).then((entries) => {
      if (alive) setPalette(entries);
    });
    return () => { alive = false; };
  }, [paletteUri]);

  const autoStickerInput = useMemo<AutoStickerInput>(
    () => ({ palette, document: scene?.document }),
    [palette, scene],
  );

  const handleStickerSelect = useCallback((sticker: NewStickerDef) => {
    if (sticker.interactive && sticker.pickerMode) {
      // Route to the interactive sticker's configuration picker
      setSubMode(sticker.pickerMode);
      return;
    }
    // Non-interactive sticker: create a layer directly
    if (sticker.emoji) {
      // Emoji sticker → text layer with emoji as content. The
      // `isEmojiSticker` flag marks it as a sticker, not authored prose,
      // so the tool rail routes it to the sticker tools rather than the
      // font/alignment controls.
      onAddLayer({
        ...baseLayer(createStableId('text'), 10),
        type: 'text',
        width: 0.15,
        height: 0.15,
        payload: {
          text: sticker.emoji,
          textStyle: 'clean',
          fill: { space: 'srgb', r: 1, g: 1, b: 1, a: 1 },
          textColor: TEXT_COLORS[0],
          alignment: 'center',
          opacity: 1,
          textEffect: 'none',
          textAnimation: 'none',
          isEmojiSticker: true } });
    } else if (sticker.iconRef) {
      // Icon-based sticker → decorative layer. Persist the picked glyph
      // (`icon`) so arrows keep their direction and symbols/decorative
      // icons render as themselves — previously every icon sticker was
      // silently stored as a star. `shape` keeps a sensible base for
      // editors that operate on the primitive (ShapePicker).
      const VALID_SHAPES = ['circle', 'square', 'line', 'arrow', 'star', 'heart', 'triangle', 'hexagon'] as const;
      const derived = sticker.id.startsWith('shape-')
        ? sticker.id.slice('shape-'.length)
        : sticker.category === 'arrows' ? 'arrow' : 'star';
      const shape = (VALID_SHAPES as readonly string[]).includes(derived)
        ? (derived as (typeof VALID_SHAPES)[number])
        : 'star';
      onAddLayer({
        ...baseLayer(createStableId('shape'), 5),
        type: 'decorative',
        width: 0.15,
        height: 0.15,
        payload: {
          shape,
          icon: sticker.iconRef,
          color: SHAPE_COLORS[0],
          opacity: 1 } });
    }
    onClose();
  }, [onAddLayer, onClose]);

  // If an interactive sticker was selected, route to its configuration picker.
  if (subMode) {
    return (
      <AssetPickerContent
        mode={subMode}
        onClose={() => setSubMode(null)}
        onAddLayer={onAddLayer}
        editingLayer={null}
        drawingScene={scene}
      />
    );
  }

  return (
    <StickerBrowserSheet
      visible={true}
      onClose={onClose}
      onStickerSelect={handleStickerSelect}
      autoStickerInput={autoStickerInput}
    />
  );
}

/** Whether the current page carries original audio to mix — a video
    media layer. Audio the composition does not have is not offered. */
function pageHasOriginalAudio(scene?: DrawingScene): boolean {
  return (scene?.page?.layers ?? []).some(
    (l) => l.type === 'media' && l.payload.mediaType === 'video' && !l.hidden,
  );
}

/** Adapter for AudioBrowserSheet — converts audio config → music layer. */
function AudioBrowserAdapter({ onClose, onAddLayer, editingLayer, scene }: { onClose: () => void; onAddLayer: (layer: CreatorLayer) => void; editingLayer?: CreatorLayer | null; scene?: DrawingScene }) {
  const isEditing = editingLayer?.type === 'music';
  const hasOriginalAudio = useMemo(() => pageHasOriginalAudio(scene), [scene]);

  // Seed the sheet with the authored mix when re-opening it for an
  // existing music layer.
  const initialConfig = useMemo((): NewAudioConfig | undefined => {
    if (editingLayer?.type !== 'music') return undefined;
    const p = editingLayer.payload;
    return {
      trackId: p.trackId ?? null,
      volume: p.volume ?? 1,
      startOffsetMs: p.startOffsetMs ?? 0,
      originalVolume: p.originalVolume ?? 1,
      fadeInMs: p.fadeInMs ?? 0,
      fadeOutMs: p.fadeOutMs ?? 0,
      trimStartMs: p.trimStartMs,
      trimEndMs: p.trimEndMs,
      duckingEnabled: p.duckingEnabled,
      duckingLevel: p.duckingLevel,
      trackName: p.trackName,
      artistName: p.artistName,
      previewUrl: p.previewUrl,
      durationMs: p.durationMs,
    };
  }, [editingLayer]);

  const handleConfirm = useCallback((config: NewAudioConfig) => {
    // Nothing was authored: no track picked and the original audio is
    // either muted or absent. A music layer would carry no signal, so
    // skip creating one.
    if (!isEditing && !config.trackId && (config.originalVolume <= 0 || !hasOriginalAudio)) {
      onClose();
      return;
    }
    // Pass the real AudioConfig through to the music payload — every
    // mix setting the user authored persists.
    const payload = {
      trackName: config.trackName ?? (config.trackId ? namespaceT('creator')('audio.selectedTrack') : namespaceT('creator')('audio.originalAudio')),
      artistName: config.artistName ?? '',
      previewUrl: config.previewUrl,
      trackId: config.trackId ?? undefined,
      startOffsetMs: config.startOffsetMs,
      // durationMs has a schema floor of 1000ms — a shorter source
      // reports no duration rather than failing document validation on
      // reload.
      durationMs: config.durationMs !== undefined && config.durationMs >= 1000 ? config.durationMs : undefined,
      opacity: 1,
      volume: config.volume,
      originalVolume: config.originalVolume,
      fadeInMs: config.fadeInMs,
      fadeOutMs: config.fadeOutMs,
      trimStartMs: config.trimStartMs,
      trimEndMs: config.trimEndMs,
      duckingEnabled: config.duckingEnabled,
      duckingLevel: config.duckingLevel,
    };
    if (isEditing && editingLayer?.type === 'music') {
      onAddLayer({
        ...editingLayer,
        payload: { ...editingLayer.payload, ...payload } } as CreatorLayer);
    } else {
      onAddLayer({
        ...baseLayer(createStableId('music'), 10),
        type: 'music',
        width: 0.3,
        height: 0.08,
        payload });
    }
    onClose();
  }, [hasOriginalAudio, isEditing, editingLayer, onAddLayer, onClose]);

  return (
    <AudioBrowserSheet
      key={editingLayer?.id ?? 'new-music'}
      visible={true}
      onClose={onClose}
      onConfirm={handleConfirm}
      initialConfig={initialConfig}
      hasOriginalAudio={hasOriginalAudio}
    />
  );
}

export function AssetPickerContent({ mode, onClose, onAddLayer, editingLayer, drawingScene }: { mode: AssetPickerMode; onClose: () => void; onAddLayer: (layer: CreatorLayer) => void; editingLayer?: CreatorLayer | null; drawingScene?: DrawingScene }) {
  switch (mode) {
    case 'media':
      return <MediaPicker onClose={onClose} onAddLayer={onAddLayer} />;
    case 'photoOverlay':
      // IG "photo sticker" grammar — a picked photo lands as a
      // sub-frame media layer the author repositions, not a new frame.
      return (
        <MediaPicker
          onClose={onClose}
          onAddLayer={onAddLayer}
          placement="overlay"
          canvasAspect={drawingScene?.document.canvas.aspectRatio}
        />
      );
    case 'product':
      return <ProductPicker onClose={onClose} onAddLayer={onAddLayer} />;
    case 'mention':
      return <MentionPicker onClose={onClose} onAddLayer={onAddLayer} />;
    case 'look':
      return <LookPicker onClose={onClose} onAddLayer={onAddLayer} />;
    case 'text':
      return <TextEditorAdapter onClose={onClose} onAddLayer={onAddLayer} editingLayer={editingLayer} />;
    case 'shape':
      return <ShapePicker onClose={onClose} onAddLayer={onAddLayer} />;
    case 'vote':
      return <VotePicker onClose={onClose} onAddLayer={onAddLayer} />;
    case 'draw':
      return <DrawingWorkspaceAdapter onClose={onClose} editingLayer={editingLayer} scene={drawingScene} />;
    case 'gif':
      return <GifPicker onClose={onClose} onAddLayer={onAddLayer} />;
    case 'music':
      return <AudioBrowserAdapter onClose={onClose} onAddLayer={onAddLayer} editingLayer={editingLayer} scene={drawingScene} />;
    case 'quiz':
      return <QuizPicker onClose={onClose} onAddLayer={onAddLayer} editingLayer={editingLayer} />;
    case 'question':
      return <QuestionPicker onClose={onClose} onAddLayer={onAddLayer} editingLayer={editingLayer} />;
    case 'emojiSlider':
      return <EmojiSliderPicker onClose={onClose} onAddLayer={onAddLayer} editingLayer={editingLayer} />;
    case 'countdown':
      return <CountdownPicker onClose={onClose} onAddLayer={onAddLayer} editingLayer={editingLayer} />;
    case 'stickers':
      return <StickerBrowserAdapter onClose={onClose} onAddLayer={onAddLayer} scene={drawingScene} />;
    case 'link':
      return <LinkPicker onClose={onClose} onAddLayer={onAddLayer} editingLayer={editingLayer} />;
    case 'location':
      return <LocationPicker onClose={onClose} onAddLayer={onAddLayer} editingLayer={editingLayer} />;
    case 'hashtag':
      return <HashtagPicker onClose={onClose} onAddLayer={onAddLayer} editingLayer={editingLayer} />;
    case 'time':
      return <TimePicker onClose={onClose} onAddLayer={onAddLayer} editingLayer={editingLayer} />;
    case 'weather':
      return <WeatherPicker onClose={onClose} onAddLayer={onAddLayer} editingLayer={editingLayer} />;
    default:
      return null;
  }
}
