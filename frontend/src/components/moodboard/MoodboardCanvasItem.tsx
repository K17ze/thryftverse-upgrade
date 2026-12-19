/**
 * MoodboardCanvasItem — draggable canvas item
 *
 * Pan + pinch + rotation + tap + long-press gestures on a single moodboard
 * canvas item. Shared values are created HERE (per-item, at render time) to
 * respect the Rules of Hooks. The parent passes the initial position; the
 * item owns its gesture state and commits final positions via
 * onPositionCommit.
 *
 * Gesture grammar (one honest gesture per mode):
 *   - Edit mode (editable): tap SELECTS the item (transforms, layer
 *     controls, delete hang off the selection); long-press enters
 *     multi-select. Unchanged.
 *   - Viewer mode (!editable): tap OPENS the item's source — a look item
 *     goes to LookDetail, a listing item to the product detail — because on
 *     a board a tile is a doorway, not an editor. Tiles with no source
 *     (raw media, notes) and items whose source is unavailable keep the
 *     select gesture, which is the only feedback they have.
 *
 * Look items carry their source creator's attribution and render the
 * honest unavailable state when the source is gone or invisible to this
 * viewer — never the stale add-time snapshot.
 */
import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, View, Text, StyleSheet, ImageStyle } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  runOnJS } from 'react-native-reanimated';
import { useAppTheme } from '../../theme/ThemeContext';
import { Control, Elevation, PressScale, Radius, Stroke, Space, HitSlop } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { Motion } from '../../theme/motionTokens';
import { useHaptic } from '../../hooks/useHaptic';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { MoodboardItem, MoodboardItemPosition } from '../../services/moodboardApi';
import { clampCanvasItemPosition } from './canvasGeometry';

// ── Layout constants ──
export const ITEM_BASE_SIZE = 120; // base pixel size of a canvas item at scale 1
export const MIN_SCALE = 0.4;
export const MAX_SCALE = 2.5;

// Media box aspect limits — the visible footprint preserves the item's
// aspectRatio within this band so extreme crops never break the gesture math.
const MIN_ASPECT = 0.5;
const MAX_ASPECT = 2;
// Minimum touch target for the selected-item playback control — the 44pt
// floor every glyph-only control meets (Pinterest `closeup_action_button_size`).
const PLAY_HIT_TARGET = Control.hit;

// Tile elevation. Resting tiles get the card lift (Pinterest's own
// `cardview_default_elevation` is 2dp; the board action toolbar is 4-6dp —
// `board_action_toolbar_elevation`/`board_tool_bar_elevation`). The selected
// tile deepens its shadow to `floating` but KEEPS the same Android
// `elevation` value: on Android elevation participates in sibling z-order, so
// a deeper elevation would silently lift a selected back-item above the items
// in front of it and contradict the layer-order controls until deselect.
const TILE_SHADOW = Elevation.card;
const TILE_SHADOW_SELECTED = { ...Elevation.floating, elevation: Elevation.card.elevation };

// Selected-cell grammar (Pinterest `comp_choice` grid): the selection state
// is TWO 2dp outlines — `comp_choice_border_width_selected_outline_inner` at
// 14dp rounding inside `..._outer` at 16dp rounding — a ring, a hair of
// canvas, then a second ring. The inner ring is the clip's own emphasis
// border; the halo below is the outer ring, offset by the same 2dp gap the
// rounding delta implies.
const SELECTION_HALO_GAP = Space.xxs;
// Board select-mode check badge: Pinterest ships `ic_vr_board_check_gestalt`/
// `ic_vr_board_fill_gestalt` drawables for the selected board cell and names
// `board_sorting_icon_size` = 20dp for the on-tile affordance. 20pt circle,
// top-left, filled with a check on selected items, hollow on the rest.
const SELECT_CHECK_SIZE = 20;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Clamp a pixel position so the item center stays within its unrotated bounds. */
export function clampCenter(px: number, canvasSize: number, itemHalfPx: number): number {
  const min = itemHalfPx;
  const max = canvasSize - itemHalfPx;
  return Math.max(min, Math.min(max, px));
}

/** Convert a normalised (0–1) position to a center-origin pixel position. */
export function normToPx(norm: number, canvasSize: number): number {
  return norm * canvasSize;
}

/** Convert a center-origin pixel position to a normalised (0–1) value. */
export function pxToNorm(px: number, canvasSize: number): number {
  return canvasSize > 0 ? px / canvasSize : 0;
}

// ---------------------------------------------------------------------------
// Draggable canvas item — pan + pinch + rotation + tap + long-press
// ---------------------------------------------------------------------------
export interface CanvasItemProps {
  item: MoodboardItem;
  canvasWidth: number;
  canvasHeight: number;
  isSelected: boolean;
  multiSelectMode: boolean;
  editable?: boolean;
  reducedMotion: boolean;
  onSelect: (id: string) => void;
  onPositionCommit: (id: string, position: MoodboardItemPosition) => void;
  onLongPress: (id: string) => void;
  /**
   * Viewer-mode tap-through: opens the item's source (look → LookDetail,
   * listing → product detail). Owned by the screen — the item decides WHEN
   * the gesture fires, the screen decides WHERE it goes. Omitted in edit
   * mode, where tap is selection.
   */
  onOpenSource?: (item: MoodboardItem) => void;
  /** The board curator's id — a look item's attribution renders only when
   *  its source creator differs from the curator (their own looks need no
   *  label naming themselves). */
  curatorId?: string;
}

export const CanvasItem = React.memo(function CanvasItem({
  item,
  canvasWidth,
  canvasHeight,
  isSelected,
  multiSelectMode,
  editable = true,
  reducedMotion,
  onSelect,
  onPositionCommit,
  onLongPress,
  onOpenSource,
  curatorId }: CanvasItemProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('moodboard');
  const haptic = useHaptic();
  const { formatFromFiat } = useFormattedPrice();

  // Aspect-aware footprint — √ keeps the media box's area ≈ ITEM_BASE_SIZE²
  // so a tall 9:16 look or a wide clip doesn't dominate the canvas.
  const clampedAspect = Math.min(MAX_ASPECT, Math.max(MIN_ASPECT, item.aspectRatio > 0 ? item.aspectRatio : 1));
  const aspectRoot = Math.sqrt(clampedAspect);
  const mediaWidth = ITEM_BASE_SIZE * aspectRoot;
  const mediaHeight = ITEM_BASE_SIZE / aspectRoot;
  const mediaBoxStyle = useMemo(() => ({ width: mediaWidth, height: mediaHeight }), [mediaWidth, mediaHeight]);

  const isVideo = item.mediaType === 'video' && item.videoUri.length > 0;
  // Playback control only exists on the selected item in single-select mode —
  // the first tap selects, then the corner control toggles play/pause.
  const playControlVisible = isVideo && isSelected && !multiSelectMode;

  // Viewer-mode tap-through: a tile with a real destination opens it. Look
  // items whose source is gone/invisible have no destination (they render
  // the unavailable state); raw media and notes have none either — those
  // keep the select gesture, the only feedback they have.
  const unavailable = item.sourceUnavailable === true;
  const openableSource =
    !editable &&
    !multiSelectMode &&
    Boolean(onOpenSource) &&
    !unavailable &&
    (item.sourceType === 'look'
      ? Boolean(item.sourceLookId)
      : item.sourceType === 'listing' && Boolean(item.listingId));
  // Attribution renders only when the source creator is someone other than
  // the board's curator — the curator's own looks name themselves nowhere.
  const showAttribution =
    Boolean(item.sourceCreator) && item.sourceCreator!.id !== (curatorId ?? '');

  const [isPlaying, setIsPlaying] = useState(false);

  // Muted, looped, paused — the poster frame (imageUri) is the resting state.
  const player = useVideoPlayer(isVideo ? item.videoUri : null, (instance) => {
    try {
      instance.muted = true;
      instance.loop = true;
    } catch {
      /* no-op */
    }
  });

  // Mirror expo-video's playing state so the control glyph stays truthful.
  React.useEffect(() => {
    if (!player) return;
    const sub = player.addListener?.('playingChange', ({ isPlaying: playing }: { isPlaying: boolean }) => {
      setIsPlaying(playing);
    });
    return () => sub?.remove?.();
  }, [player]);

  // Pause when the control goes away (deselected or multi-select entered).
  React.useEffect(() => {
    if (!player || playControlVisible) return;
    try {
      player.pause();
    } catch {
      /* no-op */
    }
  }, [player, playControlVisible]);

  const handleTogglePlayback = useCallback(() => {
    if (!player) return;
    haptic.light();
    try {
      if (isPlaying) {
        player.pause();
      } else {
        player.play();
      }
    } catch {
      /* no-op */
    }
  }, [player, isPlaying, haptic]);

  // Shared values — initialised from the service position (normalised → px)
  const translateX = useSharedValue(normToPx(item.position.x, canvasWidth));
  const translateY = useSharedValue(normToPx(item.position.y, canvasHeight));
  const scale = useSharedValue(item.position.scale);
  const rotation = useSharedValue(item.position.rotation);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const startScale = useSharedValue(1);
  const startRotation = useSharedValue(0);

  // Sync shared values when the service position changes externally (e.g. after
  // a reorder or theme change that re-fetches the moodboard). We compare against
  // the incoming item position and update if it differs from the current SV.
  React.useEffect(() => {
    const expectedX = normToPx(item.position.x, canvasWidth);
    const expectedY = normToPx(item.position.y, canvasHeight);
    if (Math.abs(translateX.value - expectedX) > 1) {
      translateX.value = reducedMotion ? expectedX : withSpring(expectedX, Motion.spring.sharedElement);
    }
    if (Math.abs(translateY.value - expectedY) > 1) {
      translateY.value = reducedMotion ? expectedY : withSpring(expectedY, Motion.spring.sharedElement);
    }
    if (Math.abs(scale.value - item.position.scale) > 0.01) {
      scale.value = reducedMotion ? item.position.scale : withSpring(item.position.scale, Motion.spring.sharedElement);
    }
    if (Math.abs(rotation.value - item.position.rotation) > 0.5) {
      rotation.value = reducedMotion ? item.position.rotation : withSpring(item.position.rotation, Motion.spring.sharedElement);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.position.x, item.position.y, item.position.scale, item.position.rotation, canvasWidth, canvasHeight, reducedMotion]);

  // Commit the current transform to the service (on gesture end).
  const commitPosition = useCallback(
    (finalX: number, finalY: number, finalScale: number, finalRotation: number) => {
      // Clamp per-axis against the real media-box half extents so a
      // non-square item's center stays inside the canvas bounds.
      const clamped = clampCanvasItemPosition(
        finalX,
        finalY,
        canvasWidth,
        canvasHeight,
        mediaWidth,
        mediaHeight,
        finalScale,
        finalRotation,
      );
      const clampedX = clamped.x;
      const clampedY = clamped.y;
      translateX.value = reducedMotion ? clampedX : withSpring(clampedX, Motion.spring.sharedElement);
      translateY.value = reducedMotion ? clampedY : withSpring(clampedY, Motion.spring.sharedElement);
      const position: MoodboardItemPosition = {
        x: pxToNorm(clampedX, canvasWidth),
        y: pxToNorm(clampedY, canvasHeight),
        scale: finalScale,
        rotation: finalRotation };
      onPositionCommit(item.id, position);
    },
    [canvasWidth, canvasHeight, mediaWidth, mediaHeight, item.id, onPositionCommit, reducedMotion, translateX, translateY],
  );

  // Pan — keep the visible footprint on the board throughout the gesture.
  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .minDistance(4)
        .onStart(() => {
          'worklet';
          startX.value = translateX.value;
          startY.value = translateY.value;
        })
        .onUpdate((e) => {
          'worklet';
          const clamped = clampCanvasItemPosition(
            startX.value + e.translationX,
            startY.value + e.translationY,
            canvasWidth,
            canvasHeight,
            mediaWidth,
            mediaHeight,
            scale.value,
            rotation.value,
          );
          translateX.value = clamped.x;
          translateY.value = clamped.y;
        })
        .onEnd(() => {
          'worklet';
          // Other simultaneous gestures may have corrected the shared center
          // during this pan. Commit that latest center instead of rebuilding it
          // from the pan's older start snapshot.
          runOnJS(commitPosition)(translateX.value, translateY.value, scale.value, rotation.value);
        }),
    [commitPosition, canvasWidth, canvasHeight, mediaWidth, mediaHeight, scale, rotation, startX, startY, translateX, translateY],
  );

  // Pinch — scale the item, clamped to [MIN_SCALE, MAX_SCALE].
  const pinchGesture = useMemo(
    () =>
      Gesture.Pinch()
        .onStart(() => {
          'worklet';
          startScale.value = scale.value;
        })
        .onUpdate((e) => {
          'worklet';
          const next = startScale.value * e.scale;
          scale.value = Math.max(MIN_SCALE, Math.min(MAX_SCALE, next));
          const clamped = clampCanvasItemPosition(
            translateX.value,
            translateY.value,
            canvasWidth,
            canvasHeight,
            mediaWidth,
            mediaHeight,
            scale.value,
            rotation.value,
          );
          translateX.value = clamped.x;
          translateY.value = clamped.y;
        })
        .onEnd(() => {
          'worklet';
          runOnJS(commitPosition)(translateX.value, translateY.value, scale.value, rotation.value);
        }),
    [commitPosition, canvasWidth, canvasHeight, mediaWidth, mediaHeight, scale, rotation, startScale, translateX, translateY],
  );

  // Rotation — two-finger rotation in degrees.
  const rotationGesture = useMemo(
    () =>
      Gesture.Rotation()
        .onStart(() => {
          'worklet';
          startRotation.value = rotation.value;
        })
        .onUpdate((e) => {
          'worklet';
          rotation.value = startRotation.value + (e.rotation * 180) / Math.PI;
          const clamped = clampCanvasItemPosition(
            translateX.value,
            translateY.value,
            canvasWidth,
            canvasHeight,
            mediaWidth,
            mediaHeight,
            scale.value,
            rotation.value,
          );
          translateX.value = clamped.x;
          translateY.value = clamped.y;
        })
        .onEnd(() => {
          'worklet';
          runOnJS(commitPosition)(translateX.value, translateY.value, scale.value, rotation.value);
        }),
    [commitPosition, canvasWidth, canvasHeight, mediaWidth, mediaHeight, rotation, scale, startRotation, translateX, translateY],
  );

  // Tap — one honest gesture per mode. Edit mode selects (the selection
  // powers transforms, layer order and delete). Viewer mode opens the
  // item's source when it has one; tiles without a destination keep the
  // select gesture. The playback control owns the bottom-right corner of a
  // selected video item, so taps landing there are left to the control (a
  // second tap must not toggle selection off).
  const tapGesture = useMemo(
    () =>
      Gesture.Tap().onEnd((e) => {
        'worklet';
        if (playControlVisible && e.x > mediaWidth - PLAY_HIT_TARGET && e.y > mediaHeight - PLAY_HIT_TARGET) {
          return;
        }
        if (openableSource && onOpenSource) {
          runOnJS(onOpenSource)(item);
        } else {
          runOnJS(onSelect)(item.id);
        }
      }),
    [item, mediaHeight, mediaWidth, onSelect, onOpenSource, openableSource, playControlVisible],
  );

  // Long-press — reveal layer order controls.
  const longPressGesture = useMemo(
    () =>
      Gesture.LongPress()
        .minDuration(450)
        .onEnd(() => {
          'worklet';
          runOnJS(onLongPress)(item.id);
        }),
    [item.id, onLongPress],
  );

  // Compose: simultaneous pan+pinch+rotate, racing with tap and long-press.
  // In multi-select mode items are static — only tap (toggle selection) is active.
  const composedGesture = useMemo(
    () =>
      multiSelectMode || !editable
        ? tapGesture
        : Gesture.Race(
            Gesture.Simultaneous(panGesture, pinchGesture, rotationGesture),
            tapGesture,
            longPressGesture,
          ),
    [editable, multiSelectMode, longPressGesture, panGesture, pinchGesture, rotationGesture, tapGesture],
  );

  const animatedStyle = useAnimatedStyle(() => {
    'worklet';
    return {
      transform: [
        { translateX: translateX.value - mediaWidth / 2 },
        { translateY: translateY.value - mediaHeight / 2 },
        { scale: scale.value },
        { rotate: `${rotation.value}deg` },
      ] };
  });

  // GBP at add-time per the MoodboardItem contract — formatted via the
  // shared fiat path so the announced price matches the visible one.
  const a11yPrice = formatFromFiat(item.price, 'GBP');
  // The visual attribution chip is decorative (accessible={false}) — the
  // announcement carries it instead, so a screen reader hears whose look
  // the tile is exactly where the sighted reader sees it.
  const a11yCreator =
    showAttribution && item.sourceCreator?.name ? `, by ${item.sourceCreator.name}` : '';
  // Every announcement fragment resolves from the moodboard catalogue —
  // state and gesture words come from the keys written for them (canvas.
  // selectedState / tapToSelectState / videoItem / kindItem / dragHint /
  // toggleSelection / multiSelectModeState), so the announcement follows the
  // app's language instead of freezing English into every board.
  // The announced gesture follows the wired one: viewer-mode tiles with a
  // destination say "open", selected tiles say so, the rest say what a tap
  // does. An unavailable tile names its state in the subject — in every
  // mode, because the state is what the tile is.
  const a11yState = isSelected ? t('canvas.selectedState') : t('canvas.tapToSelectState');
  const a11yGesture = openableSource
    ? t('canvas.openA11y')
    : isSelected
      ? t('canvas.selectedState')
      : isVideo
        ? t('canvas.tapToSelectAndPlayState')
        : t('canvas.tapToSelectState');
  const a11ySubject = `Canvas ${isVideo ? t('canvas.videoItem') : t('canvas.kindItem')}: ${item.title}${a11yCreator}, ${a11yPrice}${unavailable ? `. ${t('canvas.unavailableA11y')}` : ''}`;
  const a11yLabel = multiSelectMode
    ? `${a11ySubject}. ${a11yState} ${t('canvas.multiSelectModeState')}`
    : editable
      ? `${a11ySubject}. ${a11yState} ${t('canvas.dragHint')}`
      : `${a11ySubject}. ${a11yGesture}`;

  // Glyph legibility on arbitrary media — semantic media-overlay tokens, no chrome.
  const glyphShadow = {
    textShadowColor: colors.mediaOverlayShadow,
    textShadowRadius: 6,
    textShadowOffset: { width: 0, height: 1 } };

  return (
    <GestureDetector gesture={composedGesture}>
      {/* The Reanimated view doubles as the shadow plate: shadow lives on the
          unclipped outer view (overflow:'hidden' on the inner clip would bury
          the iOS shadow), follows the gesture transform, and reads as the
          tile's own rounded silhouette via the matching Radius.xl. */}
      <Reanimated.View
        style={[
          styles.canvasItem,
          styles.canvasItemPlate,
          { backgroundColor: colors.surfaceAlt },
          isSelected ? TILE_SHADOW_SELECTED : TILE_SHADOW,
          animatedStyle,
        ]}
        accessibilityLabel={a11yLabel}
        accessibilityRole="button"
        accessibilityHint={
          multiSelectMode
            ? t('canvas.toggleSelection')
            : editable
              ? t('canvas.dragHint')
              : unavailable
                ? t('canvas.unavailableHint')
                : openableSource
                  ? t('canvas.openHint')
                  : isVideo
                    ? t('canvas.tapToSelectAndPlayState')
                    : t('canvas.tapToSelectState')
        }
        accessible
      >
        {/* Outer selection ring — the `comp_choice` outer 2dp outline. Single
            select only: in board select mode Pinterest swaps the second ring
            for the check badge below. pointerEvents stays off so gestures
            pass through to the item. */}
        {isSelected && !multiSelectMode && (
          <View
            pointerEvents="none"
            style={[styles.selectionHalo, { borderColor: colors.textPrimary }]}
            accessible={false}
          />
        )}
        {/* Board select-mode check badge — selected cells get the filled
            check, unselected get the hollow circle affordance. */}
        {multiSelectMode && (
          <View
            pointerEvents="none"
            style={[
              styles.selectCheck,
              isSelected
                ? { backgroundColor: colors.brand, borderColor: colors.brand }
                : { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
            accessible={false}
          >
            {isSelected && (
              <AppIcon concept="check" size={IconSize.micro} color={colors.textInverse} accessible={false} />
            )}
          </View>
        )}
        <View
          style={[
            styles.canvasItemInner,
            mediaBoxStyle,
            { backgroundColor: colors.surfaceAlt, borderColor: colors.borderSubtle },
            isSelected && [
              styles.canvasItemInnerSelected,
              { borderColor: colors.textPrimary },
            ],
          ]}
        >
          {unavailable ? (
            /* The honest unavailable state — the source look is gone or no
               longer visible to this viewer. The tile keeps its footprint
               (the curator's composition is preserved and the item stays
               selectable so an editor can remove it) and says so, instead
               of rendering stale media or a dead tap. */
            <View style={styles.unavailableInner}>
              <AppIcon
                name="eyeOff"
                size={IconSize.md}
                color={colors.textMuted}
                accessible={false}
              />
              <Text
                style={[styles.unavailableLabel, { color: colors.textMuted }]}
                numberOfLines={1}
              >
                {t('canvas.itemUnavailable')}
              </Text>
            </View>
          ) : (
            <>
              {isVideo ? (
                <>
                  {/* Poster under the player surface — the resting frame users see
                      while the paused player holds no rendered frame yet. */}
                  <CachedImage
                    uri={item.imageUri}
                    style={styles.mediaFill as ImageStyle}
                    contentFit="cover"
                    blurhash={item.blurhash ?? undefined}
                    previewUri={item.lqip ?? undefined}
                    focalPoint={item.focalPoint ?? undefined}
                    downscaleWidth={Math.round(ITEM_BASE_SIZE * MAX_SCALE)}
                    accessible={false}
                  />
                  {player ? (
                    <VideoView
                      player={player}
                      style={styles.mediaSurface}
                      contentFit="cover"
                      nativeControls={false}
                      pointerEvents="none"
                    />
                  ) : null}
                  {playControlVisible ? (
                    <Pressable
                      style={({ pressed }) => [
                        styles.playToggle,
                        pressed && { transform: [{ scale: PressScale.icon }] },
                      ]}
                      onPress={handleTogglePlayback}
                      accessibilityRole="button"
                      accessibilityLabel={isPlaying ? t('canvas.pauseVideo') : t('canvas.playVideo')}
                      accessibilityHint={isPlaying ? t('canvas.pauseVideoHint') : t('canvas.playVideoHint')}

                      hitSlop={HitSlop.around(Control.iconCompact)}>
                      <AppIcon
                        name={isPlaying ? 'pause' : 'play'}
                        size={IconSize.md}
                        color={colors.mediaOverlayText}
                        glyphStyle={glyphShadow}
                        accessible={false}
                      />
                    </Pressable>
                  ) : (
                    // Persistent quiet play glyph so unselected tiles read as video.
                    <View
                      pointerEvents="none"
                      style={styles.videoIndicator}
                      accessible={false}
                    >
                      <AppIcon
                        name="play"
                        size={IconSize.sm}
                        color={colors.mediaOverlayText}
                        glyphStyle={glyphShadow}
                        accessible={false}
                      />
                    </View>
                  )}
                </>
              ) : (
                <CachedImage
                  uri={item.imageUri}
                  style={styles.mediaFill as ImageStyle}
                  contentFit="cover"
                  blurhash={item.blurhash ?? undefined}
                  previewUri={item.lqip ?? undefined}
                  focalPoint={item.focalPoint ?? undefined}
                  downscaleWidth={Math.round(ITEM_BASE_SIZE * MAX_SCALE)}
                  accessible={false}
                />
              )}
              {/* Source-creator attribution — whose look this tile is.
                  Bottom-leading over the media, the same shadow grammar the
                  play glyphs use for legibility; no scrim panel, no chip. */}
              {showAttribution && (
                <View style={styles.attribution} pointerEvents="none" accessible={false}>
                  {item.sourceCreator!.avatar ? (
                    <CachedImage
                      uri={item.sourceCreator!.avatar as string}
                      style={styles.attributionAvatar}
                      contentFit="cover"
                      accessible={false}
                    />
                  ) : null}
                  {item.sourceCreator!.name ? (
                    <Text
                      style={[styles.attributionName, { color: colors.mediaOverlayText }, glyphShadow]}
                      numberOfLines={1}
                    >
                      {item.sourceCreator!.name as string}
                    </Text>
                  ) : null}
                </View>
              )}
            </>
          )}
        </View>
      </Reanimated.View>
    </GestureDetector>
  );
});

// ---------------------------------------------------------------------------
// Static styles (no theme dependency — themed colors are applied inline)
// ---------------------------------------------------------------------------
const styles = StyleSheet.create({
  canvasItem: {
    position: 'absolute',
    top: 0,
    left: 0 },
  // Shadow plate — same rounded silhouette the clip draws, so the drop shadow
  // is the tile's real shape rather than a rectangle behind a rounded image.
  canvasItemPlate: {
    borderRadius: Radius.xl },
  canvasItemInner: {
    // 16pt — Pinterest's board tile radius (board_selection_image_corner_radius
    // = 16dp, board_rep_pin_preview_corner_radius → sema_rounding_400 = 16dp).
    borderRadius: Radius.xl,
    // Hairline keeps the tile legible against a same-tone canvas background.
    borderWidth: Stroke.hairline,
    overflow: 'hidden' },
  canvasItemInnerSelected: {
    borderWidth: Stroke.emphasis },
  // Outer ring of the comp_choice double-outline — offset out by the 2dp gap
  // between the reference's inner (14dp) and outer (16dp) rounding, so the
  // canvas shows a hair of itself between the two rings.
  selectionHalo: {
    ...StyleSheet.absoluteFill,
    top: -SELECTION_HALO_GAP,
    left: -SELECTION_HALO_GAP,
    right: -SELECTION_HALO_GAP,
    bottom: -SELECTION_HALO_GAP,
    borderWidth: Stroke.emphasis,
    borderRadius: Radius.xl + SELECTION_HALO_GAP },
  // 20dp board_sorting_icon badge at the tile's leading corner.
  selectCheck: {
    position: 'absolute',
    top: Space.xs,
    left: Space.xs,
    width: SELECT_CHECK_SIZE,
    height: SELECT_CHECK_SIZE,
    borderRadius: Radius.full,
    borderWidth: Stroke.standard,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1 },
  // Media fills the padding box so the hairline/emphasis border stays visible
  // as a real ring instead of being painted over by a full-bleed edge.
  mediaFill: {
    width: '100%',
    height: '100%' } as ImageStyle,
  // Player surface fills the media box, layered over the poster frame.
  mediaSurface: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0 },
  // Transparent 44pt target anchoring the glyph to the corner — no badge.
  playToggle: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: PLAY_HIT_TARGET,
    height: PLAY_HIT_TARGET,
    alignItems: 'flex-end',
    justifyContent: 'flex-end',
    paddingRight: Space.sm,
    paddingBottom: Space.sm },
  videoIndicator: {
    position: 'absolute',
    right: Space.smMd,
    bottom: Space.smMd,
    opacity: 0.7 },
  // Source-creator attribution — bottom-leading over the media. The avatar
  // sits in the 16pt metadata band (IconSize.sm); the name rides the same
  // shadow grammar as the play glyphs instead of a scrim panel.
  attribution: {
    position: 'absolute',
    left: Space.sm,
    bottom: Space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs,
    maxWidth: '88%' },
  attributionAvatar: {
    width: IconSize.sm,
    height: IconSize.sm,
    borderRadius: Radius.full },
  attributionName: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    flexShrink: 1 },
  // Unavailable state — the tile keeps its footprint and says so quietly:
  // muted surface, one small glyph, one word. No chrome, no dead tap.
  unavailableInner: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xxs },
  unavailableLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily } });
