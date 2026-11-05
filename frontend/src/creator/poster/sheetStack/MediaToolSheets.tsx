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
import { GlassSheet } from '../../surfaces/GlassSheet';
import { TransitionPreviewRail } from '../transitions/TransitionPreviewRail';
import { TRANSITION_PRESETS } from '../transitions/TransitionPresets';
import { KeyframeEditor } from '../keyframes/KeyframeEditor';
import type { Keyframe } from '../keyframes/KeyframeTypes';
import { SpeedCurveEditor } from '../speedcurves/SpeedCurveEditor';
import type { SpeedCurve } from '../speedcurves/SpeedCurveTypes';
import { DEFAULT_SPEED_CURVE } from '../speedcurves/SpeedCurveTypes';
import { ReverseToggle, FreezeFramePicker, AudioFadeControls } from '../tools';
import { MotionEffectPicker } from '../../tools/effects/MotionEffectPicker';
import { GridLayoutPicker } from '../../tools/effects/GridLayoutPicker';
import type { MotionEffectId } from '../../../../modules/thryft-media-export/src/motionEffects';
import type { GridLayout } from '../../../../modules/thryft-media-export/src/gridLayout';
import {
  CreatorColorPicker,
  toHexString,
  fromHexString,
  type CreatorColor,
  type RecentColor,
} from '../../color';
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
  commitRecentColor }: MediaToolSheetsProps) {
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
          title="Transitions"
          onClose={closeSheet}
          doneHint="Closes the transitions panel"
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
          title="Animation"
          onClose={closeSheet}
          doneHint="Closes the keyframe editor"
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
          title="Speed Curve"
          onClose={closeSheet}
          doneHint="Closes the speed curve editor"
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
          title="Reverse Clip"
          onClose={closeSheet}
          doneHint="Closes the reverse panel"
          paddingBottom={sheetPaddingBottom}
        >
          <View style={{ padding: Space.md, alignItems: 'center' }}>
            <ReverseToggle
              reversed={selectedLayer.payload.reversed ?? false}
              onToggle={(reversed) => {
                updateLayer(selectedLayer.id, {
                  type: 'media',
                  payload: { ...selectedLayer.payload, reversed },
                }, reversed ? 'Reverse clip' : 'Unreverse clip');
                haptic.medium();
              }}
            />
            <Text
              style={[
                styles.previewNotReflectedNote,
                { color: colors.textSecondary },
              ]}
            >
              Preview plays forward. Reverse is applied when the video is exported.
            </Text>
          </View>
        </GlassSheet>
      )}
      {/* ── Freeze frame picker sheet ───────────────────────────────── */}
      {showFreezeFrame && selectedLayer && selectedLayer.type === 'media' && (
        <GlassSheet
          title="Freeze Frame"
          onClose={closeSheet}
          doneHint="Closes the freeze frame panel"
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
              }, freezeMs ? 'Set freeze frame' : 'Clear freeze frame');
              haptic.medium();
            }}
          />
          <Text
            style={[
              styles.previewNotReflectedNote,
              { color: colors.textSecondary },
            ]}
          >
            Preview does not hold the frame. The freeze is applied when the video is exported.
          </Text>
        </GlassSheet>
      )}
      {/* ── Audio fade controls sheet ───────────────────────────────── */}
      {showAudioFade && selectedLayer && selectedLayer.type === 'media' && (
        <GlassSheet
          title="Audio Fade"
          onClose={closeSheet}
          doneHint="Closes the audio fade panel"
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
              }, 'Set audio fade');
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
          title="Motion"
          onClose={closeSheet}
          doneHint="Closes the motion effect picker"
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
                }, id ? 'Apply motion effect' : 'Remove motion effect');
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
                }, 'Set motion intensity');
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
              Grid collage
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
                }, layout ? 'Apply grid collage' : 'Remove grid collage');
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
                }, 'Set grid intro');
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
                Preview tiles the video's poster frame — cells stay still. Each cell plays the video when exported.
              </Text>
            )}
            <View style={{ height: Space.md }} />
          </ScrollView>
        </GlassSheet>
      )}
      {/* ── Text color picker sheet ──────────────────────────────────── */}
      {showTextColorPicker && selectedLayer && selectedLayer.type === 'text' && (
        <GlassSheet
          title="Text Color"
          onClose={() => setShowTextColorPicker(false)}
          doneHint="Closes the color picker"
          paddingBottom={sheetPaddingBottom}
        >
          <CreatorColorPicker
            color={selectedLayer.payload.fill ?? fromHexString(selectedLayer.payload.textColor ?? '#ffffff') ?? { space: 'srgb', r: 1, g: 1, b: 1, a: 1 }}
            onChange={(c: CreatorColor) => {
              updateLayer(selectedLayer.id, {
                type: 'text',
                payload: {
                  ...selectedLayer.payload,
                  fill: c,
                  textColor: toHexString(c),
                },
              }, 'Change text color');
            }}
            onCommit={(c: CreatorColor) => {
              updateLayer(selectedLayer.id, {
                type: 'text',
                payload: {
                  ...selectedLayer.payload,
                  fill: c,
                  textColor: toHexString(c),
                },
              }, 'Change text color');
              commitRecentColor(c);
              haptic.light();
            }}
            mode="expanded"
            recents={colorRecents}
            onCommitRecent={commitRecentColor}
            accessibilityLabel="Text color picker"
            accessibilityHint="Choose the text color"
          />
        </GlassSheet>
      )}
    </>
  );
}
