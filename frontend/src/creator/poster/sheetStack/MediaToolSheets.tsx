/**
 * MediaToolSheets — the media-tool sheet branches of PosterSheetStack:
 * transitions, keyframes, speed curve, reverse, freeze frame, audio
 * fade and the text color picker. Extracted verbatim from
 * PosterSheetStack.tsx.
 */
import React from 'react';
import { View, Text } from 'react-native';
// Sheet content scrolls through the sheet's own arbitration + keyboard handling,
// so a downward drag scrolls the panel instead of dismissing it.
import { SheetScrollView as ScrollView } from '../../shared/SheetScrollView';
import { Space } from '../../../theme/designTokens';
import type { ThemeColors } from '../../../theme/ThemeContext';
import type { useHaptic } from '../../../hooks/useHaptic';
import { GlassSheet } from '../GlassSheet';
import { TransitionPreviewRail } from '../transitions/TransitionPreviewRail';
import { TRANSITION_PRESETS } from '../transitions/TransitionPresets';
import { KeyframeEditor } from '../keyframes/KeyframeEditor';
import type { Keyframe } from '../keyframes/KeyframeTypes';
import { SpeedCurveEditor } from '../speedcurves/SpeedCurveEditor';
import { DEFAULT_SPEED_CURVE } from '../speedcurves/SpeedCurvePresets';
import type { SpeedCurve } from '../../core/projectStore/composition';
import { ReverseToggle, FreezeFramePicker, AudioFadeControls } from '../tools';
import { MotionEffectPicker } from '../../tools/effects/MotionEffectPicker';
import { GridLayoutPicker } from '../../tools/effects/GridLayoutPicker';
import type { MotionEffectId } from '../../../../modules/thryft-media-export/src/motionEffects';
import type { GridLayout } from '../../../../modules/thryft-media-export/src/gridLayout';
import {
  CreatorColorPicker,
  toHexString,
  type CreatorColor,
  type RecentColor,
  type SamplingSource,
} from '../../color';
import { textFillFor } from '../../core/projectStore/composition';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import type { CreatorDocument, CreatorLayer, CreatorPage } from '../../core/projectStore/composition';
import type { PosterSheetStackStyles } from '../PosterSheetStack';

type Haptic = ReturnType<typeof useHaptic>;

interface MediaToolSheetsProps {
  styles: PosterSheetStackStyles;
  colors: ThemeColors;
  sheetPaddingBottom: number;
  haptic: Haptic;
  closeSheet: () => void;
  selectedLayer: CreatorLayer | null;
  page: CreatorPage | undefined;
  document: CreatorDocument;
  updateLayer: (id: string, updates: Partial<CreatorLayer>, label?: string) => void;
  // Transitions
  showTransitions: boolean;
  currentTransitionId: string | null;
  handleTransitionSelect: (presetId: string) => void;
  // Keyframes
  showKeyframes: boolean;
  selectedLayerKeyframes: Keyframe[];
  handleAddKeyframe: (kf: Omit<Keyframe, 'id'>) => void;
  handleUpdateKeyframe: (id: string, updates: Partial<Keyframe>) => void;
  handleRemoveKeyframe: (id: string) => void;
  // Speed curve
  showSpeedCurve: boolean;
  selectedMediaSpeedCurve: SpeedCurve | null;
  handleSpeedCurveChange: (nextCurve: SpeedCurve) => void;
  // Reverse / freeze frame / audio fade / motion
  showReverse: boolean;
  showFreezeFrame: boolean;
  showAudioFade: boolean;
  showMotion: boolean;
  // Text color picker
  showTextColorPicker: boolean;
  setShowTextColorPicker: (v: boolean) => void;
  colorRecents: RecentColor[];
  commitRecentColor: (color: CreatorColor) => void;
  /** Composition playhead (ms) — the eyedropper's video frame signal. */
  playheadMs: number;
}

/**
 * The composition media the color eyedropper samples. Preference order:
 * the selected layer when it is media, else the full-bleed media layer
 * (the canvas surface), else the first visible media layer.
 *
 * For video, `frameMs` projects the playhead onto the source with the
 * layer's own fields — trim start plus elapsed time inside the layer's
 * visible window at the layer's playback speed. It is the best frame
 * signal available at this seam; the sampler seeks the decoder to it
 * once at activation, so the sampled frame is the frame at the playhead,
 * never frame zero or a thumbnail.
 */
function samplingSourceFor(
  document: CreatorDocument,
  selectedLayer: CreatorLayer | null,
  playheadMs: number,
): SamplingSource | undefined {
  const mediaLayers: Extract<CreatorLayer, { type: 'media' }>[] = [];
  for (const page of document.pages) {
    for (const layer of page.layers) {
      if (layer.type === 'media' && !layer.hidden) mediaLayers.push(layer);
    }
  }
  if (mediaLayers.length === 0) return undefined;
  const selected = selectedLayer?.type === 'media' ? selectedLayer : null;
  const fullBleed = mediaLayers.find((layer) => layer.width >= 1 && layer.height >= 1);
  const layer = selected ?? fullBleed ?? mediaLayers[0]!;
  const payload = layer.payload;
  if (payload.mediaType !== 'video') {
    return { uri: payload.mediaUri, kind: 'image' };
  }
  const windowStart = (layer as { timeRange?: { startMs?: number } }).timeRange?.startMs ?? 0;
  const elapsed = Math.max(0, playheadMs - windowStart);
  const speed = payload.speed ?? 1;
  return {
    uri: payload.mediaUri,
    kind: 'video',
    frameMs: (payload.trimStartMs ?? 0) + elapsed * speed,
  };
}

/** Every visible media URI — feeds the palette-swatch extraction path. */
function mediaUrisFor(document: CreatorDocument): string[] {
  const uris: string[] = [];
  for (const page of document.pages) {
    for (const layer of page.layers) {
      if (layer.type === 'media' && !layer.hidden) uris.push(layer.payload.mediaUri);
    }
  }
  return uris;
}

/** A page's media thumbnail for the rail's frame-pair preview: the video
 *  poster frame, else the image itself. */
function pageThumbnailUri(p: CreatorPage | undefined): string | undefined {
  const m = p?.layers.find((l) => l.type === 'media' && !l.hidden);
  if (m?.type !== 'media') return undefined;
  return m.payload.thumbnailUri ?? (m.payload.mediaType === 'image' ? m.payload.mediaUri : undefined);
}

export function MediaToolSheets({
  styles,
  colors,
  sheetPaddingBottom,
  haptic,
  closeSheet,
  selectedLayer,
  page,
  document,
  updateLayer,
  showTransitions,
  currentTransitionId,
  handleTransitionSelect,
  showKeyframes,
  selectedLayerKeyframes,
  handleAddKeyframe,
  handleUpdateKeyframe,
  handleRemoveKeyframe,
  showSpeedCurve,
  selectedMediaSpeedCurve,
  handleSpeedCurveChange,
  showReverse,
  showFreezeFrame,
  showAudioFade,
  showMotion,
  showTextColorPicker,
  setShowTextColorPicker,
  colorRecents,
  commitRecentColor,
  playheadMs }: MediaToolSheetsProps) {
  const { t } = useAppTranslation('creator');
  // Frame-pair thumbnails for the transition rail's live previews — the
  // tile animates the user's own outgoing/incoming frames when both exist.
  const pageIndex = document.pages.findIndex((p) => p.id === page?.id);
  const fromThumbnailUri = pageThumbnailUri(page);
  const toThumbnailUri = pageThumbnailUri(
    pageIndex >= 0 ? document.pages[pageIndex + 1] : undefined,
  );
  return (
    <>
      {/* ── Transitions sheet (Phase 9) ─────────────────────────────── */}
      {/* Shows the TransitionPreviewRail for the current page. Selecting
          a preset stores the transitionId on the page, which the renderer
          uses to animate the transition to the next page. */}
      {showTransitions && (
        <GlassSheet
          title={t('poster.tools.sheetTransitions')}
          onClose={closeSheet}
          doneHint={t('poster.tools.doneTransitions')}
          paddingBottom={sheetPaddingBottom}
        >
          <ScrollView
            showsVerticalScrollIndicator={false}
            style={styles.effectsSheetScroll}
          >
            <TransitionPreviewRail
              presets={TRANSITION_PRESETS}
              selectedId={currentTransitionId}
              onSelect={handleTransitionSelect}
              fromThumbnailUri={fromThumbnailUri}
              toThumbnailUri={toThumbnailUri}
            />
            <View style={{ height: Space.md }} />
          </ScrollView>
        </GlassSheet>
      )}

      {/* ── Keyframe editor sheet (Phase 9) ─────────────────────────── */}
      {/* Shows the KeyframeEditor for the selected layer. Keyframes are
          stored on the layer's `keyframes` array and interpolated by the
          renderer over the layer's timeline. */}
      {showKeyframes && selectedLayer && (
        <GlassSheet
          title={t('poster.tools.sheetAnimation')}
          onClose={closeSheet}
          doneHint={t('poster.tools.doneAnimation')}
          paddingBottom={sheetPaddingBottom}
        >
          <KeyframeEditor
            layerId={selectedLayer.id}
            // Video pages leave durationMs unset — the wall-clock clip
            // length comes from the projection ((trimEnd-trimStart)/speed).
            // Without it keyframes couldn't be placed past the 5s default.
            totalDurationMs={
              selectedLayer.type === 'media'
                ? Math.max(100,
                    ((selectedLayer.payload.trimEndMs ?? selectedLayer.payload.videoDurationMs ?? 5000)
                      - (selectedLayer.payload.trimStartMs ?? 0))
                    / ((selectedLayer.payload.speed ?? 1) > 0 ? (selectedLayer.payload.speed ?? 1) : 1))
                : (page?.durationMs ?? 5000)
            }
            keyframes={selectedLayerKeyframes}
            layerDefaults={{ x: selectedLayer.x, y: selectedLayer.y, rotation: selectedLayer.rotation }}
            onAddKeyframe={handleAddKeyframe}
            onUpdateKeyframe={handleUpdateKeyframe}
            onRemoveKeyframe={handleRemoveKeyframe}
          />
        </GlassSheet>
      )}

      {/* ── Speed curve editor sheet ─────────────────────────────────── */}
      {/* Shows the SpeedCurveEditor for the selected media layer. The
          curve maps timeline position (0-1) to speed multiplier (0.25x-4x),
          enabling precise, dynamic speed ramping along a customizable curve
          (Instagram Edits parity, August 2026). */}
      {showSpeedCurve && selectedLayer && selectedLayer.type === 'media' && (
        <GlassSheet
          title={t('poster.tools.sheetSpeedCurve')}
          onClose={closeSheet}
          doneHint={t('poster.tools.doneSpeedCurve')}
          paddingBottom={sheetPaddingBottom}
        >
          <ScrollView
            showsVerticalScrollIndicator={false}
            style={styles.effectsSheetScroll}
          >
            <SpeedCurveEditor
              curve={selectedMediaSpeedCurve ?? DEFAULT_SPEED_CURVE}
              onChange={handleSpeedCurveChange}
            />
            <View style={{ height: Space.md }} />
          </ScrollView>
        </GlassSheet>
      )}
      {/* ── Reverse toggle sheet ────────────────────────────────────── */}
      {showReverse && selectedLayer && selectedLayer.type === 'media' && (
        <GlassSheet
          title={t('poster.tools.sheetReverse')}
          onClose={closeSheet}
          doneHint={t('poster.tools.doneReverse')}
          paddingBottom={sheetPaddingBottom}
        >
          <View style={{ padding: Space.md, alignItems: 'center' }}>
            <ReverseToggle
              reversed={selectedLayer.payload.reversed ?? false}
              onToggle={(reversed) => {
                updateLayer(selectedLayer.id, {
                  type: 'media',
                  payload: { ...selectedLayer.payload, reversed },
                }, reversed ? t('history.reverseClip') : t('history.unreverseClip'));
                haptic.medium();
              }}
            />
            <Text
              style={[
                styles.previewNotReflectedNote,
                { color: colors.textSecondary },
              ]}
            >
              {t('poster.tools.reversePreviewNote')}
            </Text>
          </View>
        </GlassSheet>
      )}
      {/* ── Freeze frame picker sheet ───────────────────────────────── */}
      {showFreezeFrame && selectedLayer && selectedLayer.type === 'media' && (
        <GlassSheet
          title={t('poster.tools.sheetFreezeFrame')}
          onClose={closeSheet}
          doneHint={t('poster.tools.doneFreezeFrame')}
          paddingBottom={sheetPaddingBottom}
        >
          <FreezeFramePicker
            // Bound by the TRIM window in source ms — freezeFrameMs is a
            // source offset from the trim start (computeSourceTime maps
            // it as sourceStartMs + freezeFrameMs), so picking past the
            // window would author a freeze that can never trigger.
            clipDurationMs={Math.max(100,
              (selectedLayer.payload.trimEndMs ?? selectedLayer.payload.videoDurationMs ?? 5000)
              - (selectedLayer.payload.trimStartMs ?? 0))}
            freezeFrameMs={selectedLayer.payload.freezeFrameMs}
            freezeDurationMs={selectedLayer.payload.freezeDurationMs}
            onSetFreezeFrame={(freezeMs, freezeDurMs) => {
              updateLayer(selectedLayer.id, {
                type: 'media',
                payload: {
                  ...selectedLayer.payload,
                  freezeFrameMs: freezeMs,
                  freezeDurationMs: freezeDurMs,
                },
              }, freezeMs ? t('history.setFreezeFrame') : t('history.clearFreezeFrame'));
              haptic.medium();
            }}
          />
          <Text
            style={[
              styles.previewNotReflectedNote,
              { color: colors.textSecondary },
            ]}
          >
            {t('poster.tools.freezePreviewNote')}
          </Text>
        </GlassSheet>
      )}
      {/* ── Audio fade controls sheet ───────────────────────────────── */}
      {showAudioFade && selectedLayer && selectedLayer.type === 'media' && (
        <GlassSheet
          title={t('poster.tools.sheetAudioFade')}
          onClose={closeSheet}
          doneHint={t('poster.tools.doneAudioFade')}
          paddingBottom={sheetPaddingBottom}
        >
          <AudioFadeControls
            fadeInMs={selectedLayer.payload.fadeInMs ?? 0}
            fadeOutMs={selectedLayer.payload.fadeOutMs ?? 0}
            onChange={(fadeInMs, fadeOutMs) => {
              updateLayer(selectedLayer.id, {
                type: 'media',
                payload: {
                  ...selectedLayer.payload,
                  volume: selectedLayer.payload.volume ?? 1,
                  fadeInMs,
                  fadeOutMs,
                },
              }, t('history.setAudioFade'));
              haptic.medium();
            }}
          />
        </GlassSheet>
      )}
      {/* ── Motion effect picker sheet ──────────────────────────────── */}
      {/* The "Motion" family — animated transform overlays (handheld,
          ken-burns, zoom bursts, sway, settle) on the media layer. The
          swatches play the layer's own thumbnail through the shared
          evaluator; the same evaluator drives the canvas preview and the
          backend FFmpeg staircase. */}
      {showMotion && selectedLayer && selectedLayer.type === 'media' && (
        <GlassSheet
          title={t('poster.tools.sheetMotion')}
          onClose={closeSheet}
          doneHint={t('poster.tools.doneMotion')}
          paddingBottom={sheetPaddingBottom}
        >
          <ScrollView
            showsVerticalScrollIndicator={false}
            style={styles.effectsSheetScroll}
          >
            <MotionEffectPicker
              sourceUri={
                selectedLayer.payload.thumbnailUri
                ?? (selectedLayer.payload.mediaType === 'image' ? selectedLayer.payload.mediaUri : '')
              }
              selectedId={selectedLayer.payload.motionEffect?.id ?? null}
              intensity={selectedLayer.payload.motionEffect?.intensity ?? 1}
              onSelect={(id: MotionEffectId | null) => {
                updateLayer(selectedLayer.id, {
                  type: 'media',
                  payload: {
                    ...selectedLayer.payload,
                    motionEffect: id ? { id, intensity: selectedLayer.payload.motionEffect?.intensity ?? 1 } : undefined,
                    // grid-zoom IS a grid — picking it retires any
                    // authored collage so the two tilings never stack
                    // (the evaluator also prefers an authored gridLayout).
                    gridLayout: id === 'grid-zoom' ? undefined : selectedLayer.payload.gridLayout,
                  },
                }, id ? t('history.applyMotionEffect') : t('history.removeMotionEffect'));
                haptic.medium();
              }}
              onIntensityChange={(value) => {
                if (!selectedLayer.payload.motionEffect) return;
                updateLayer(selectedLayer.id, {
                  type: 'media',
                  payload: {
                    ...selectedLayer.payload,
                    motionEffect: { id: selectedLayer.payload.motionEffect.id, intensity: value },
                  },
                }, t('history.setMotionIntensity'));
              }}
            />
            {/* ── Grid collage — the tiled layout family (IG
                video_grid_collage / static_grid). Same tool surface as
                motion: the layer tiles into N×N cells, every cell showing
                the whole media, with the manifest's linear zoom-out
                intro. Rendered by the shared gridLayout evaluator on the
                Skia preview, the still exporters, and the FFmpeg xstack
                stage — never a fake. */}
            <View style={{ height: Space.md }} />
            <Text style={{ color: colors.textMuted, paddingHorizontal: Space.md, marginBottom: Space.xs }}>
              {t('poster.tools.gridCollageLabel')}
            </Text>
            <GridLayoutPicker
              sourceUri={
                selectedLayer.payload.thumbnailUri
                ?? (selectedLayer.payload.mediaType === 'image' ? selectedLayer.payload.mediaUri : '')
              }
              value={selectedLayer.payload.gridLayout ?? null}
              onSelect={(layout: GridLayout | null) => {
                updateLayer(selectedLayer.id, {
                  type: 'media',
                  payload: {
                    ...selectedLayer.payload,
                    gridLayout: layout ?? undefined,
                    // An authored collage wins over the grid-zoom motion
                    // preset — clear it so the layer never stacks both.
                    motionEffect: layout && selectedLayer.payload.motionEffect?.id === 'grid-zoom'
                      ? undefined
                      : selectedLayer.payload.motionEffect,
                  },
                }, layout ? t('history.applyGridCollage') : t('history.removeGridCollage'));
                haptic.medium();
              }}
              onIntroCommit={(introMs) => {
                if (!selectedLayer.payload.gridLayout) return;
                updateLayer(selectedLayer.id, {
                  type: 'media',
                  payload: {
                    ...selectedLayer.payload,
                    gridLayout: { ...selectedLayer.payload.gridLayout, introMs },
                  },
                }, t('history.setGridIntro'));
              }}
            />
            {/* Honest-degrade note — the same grammar the reverse/freeze
                sheets use. The native VideoView cannot be sampled
                per-pixel (skiaVideoFrames is a hidden capability), so a
                grid on a VIDEO layer — authored collage or the grid-zoom
                preset — previews as the poster-frame grid; FFmpeg's
                split→scale→xstack export tiles the real moving video.
                The layout is real; only the cell motion waits for
                export. */}
            {selectedLayer.payload.mediaType === 'video'
              && (selectedLayer.payload.gridLayout
                || selectedLayer.payload.motionEffect?.id === 'grid-zoom') && (
              <Text
                style={[
                  styles.previewNotReflectedNote,
                  { color: colors.textSecondary },
                ]}
              >
                {t('poster.tools.gridPreviewNote')}
              </Text>
            )}
            <View style={{ height: Space.md }} />
          </ScrollView>
        </GlassSheet>
      )}
      {/* ── Text color picker sheet ──────────────────────────────────── */}
      {showTextColorPicker && selectedLayer && selectedLayer.type === 'text' && (
        <GlassSheet
          title={t('poster.tools.sheetTextColor')}
          onClose={() => setShowTextColorPicker(false)}
          doneHint={t('poster.tools.doneTextColor')}
          paddingBottom={sheetPaddingBottom}
        >
          <CreatorColorPicker
            color={textFillFor(selectedLayer.payload)}
            onChange={(c: CreatorColor) => {
              updateLayer(selectedLayer.id, {
                type: 'text',
                payload: {
                  ...selectedLayer.payload,
                  fill: c,
                  textColor: toHexString(c),
                },
              }, t('history.changeTextColor'));
            }}
            onCommit={(c: CreatorColor) => {
              updateLayer(selectedLayer.id, {
                type: 'text',
                payload: {
                  ...selectedLayer.payload,
                  fill: c,
                  textColor: toHexString(c),
                },
              }, t('history.changeTextColor'));
              commitRecentColor(c);
              haptic.light();
            }}
            mode="expanded"
            recents={colorRecents}
            onCommitRecent={commitRecentColor}
            mediaUris={mediaUrisFor(document)}
            samplingSource={samplingSourceFor(document, selectedLayer, playheadMs)}
            accessibilityLabel={t('poster.tools.textColorA11y')}
            accessibilityHint={t('poster.tools.textColorHint')}
          />
        </GlassSheet>
      )}
    </>
  );
}
