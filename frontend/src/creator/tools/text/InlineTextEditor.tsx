import { authorTextTypography, resolveTextTypography, TEXT_BOX_DEFAULTS } from '../../../../modules/thryft-media-export/src/textTypography';
import { applyTextColorRange, textColorSegments, trimTextColorRanges } from '../../../../modules/thryft-media-export/src/textColorRanges';
/**
 * InlineTextEditor — in-place text content editing on the canvas
 * (Snapchat/Instagram flagship story pattern).
 *
 * When a user double-taps a text layer, this TextInput appears AT the
 * layer's position on the canvas. The user types in place and the canvas
 * stays visible behind it. Right above the keyboard, a floating font preset
 * rail lets the creator swipe through typography styles (Clean, Headline,
 * Editorial, Signature, Bubble, Deco, etc.) and toggle text alignment and
 * background highlights with instant visual feedback and haptic cues.
 *
 * On blur or Done, the text and selected styling attributes commit cleanly.
 */
import React, { useRef, useEffect, useCallback, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  type NativeSyntheticEvent,
  type TextInputContentSizeChangeEventData,
  type TextLayoutEvent,
  type ViewStyle,
  type TextStyle,
} from 'react-native';
import { TextInput } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Reanimated, {
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { useReanimatedKeyboardAnimation, useKeyboardState } from 'react-native-keyboard-controller';
import { Control, Radius, Space, Stroke, Typography } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { useHaptic } from '../../../hooks/useHaptic';
import { CreatorGlyph } from '../../controls/CreatorGlyph';
import { TEXT_STYLE_PRESETS, getPresetById } from './textStylePresets';
import { normalize, toRgbaString, WHITE } from '../../color/ColorMath';
import { parseHexToColor } from '../../color/ColorParser';
import type { CreatorColor } from '../../color/ColorTypes';
import { InlineTextColorControls, type InlineTextColorTarget } from './InlineTextColorControls';
import { resolveInlineTextAppearance } from './inlineTextAppearance';
import { useInlineTextSession, textMeasurementKey } from './useInlineTextSession';
import {
  fitTextLayerBox,
  TEXT_BOX_MAX_WIDTH,
  textLayerPaddingPx,
  type TextLayerMeasurement,
} from '../../studio/layers/textLayerFit';
import type { CreatorLayer } from '../../core/projectStore/composition';

type TextLayer = Extract<CreatorLayer, { type: 'text' }>;

export type TextStylePresetId = NonNullable<TextLayer['payload']['textStyle']>;

/** Color-action surfaces offered when a caption box exists (Snap parity:
    the color carousel paints whichever surface the caption style exposes).
    Labels come from the catalog at render time — a module-level constant
    would freeze whichever language was active at import. */
function colorTargets(t: (key: string) => string): readonly InlineTextColorTarget[] {
  return [
    { key: 'text', label: t('text.colorTargetText') },
    { key: 'box', label: t('text.colorTargetBox') },
  ];
}

export interface InlineTextEditorProps {
  layer: TextLayer;
  canvasWidth: number;
  canvasHeight: number;
  /** Pixel offset of the canvas top from the screen top (canvasVerticalOffset). */
  canvasTopOffset: number;
  canvasLeftOffset?: number;
  screenWidth: number;
  screenHeight: number;
  /** Called on Done / blur. Receives the trimmed text verbatim — an empty
      string means the user wants no caption — plus authored typography
      updates to merge into the payload and the layer box fitted to the
      measured rendered text, when measurement succeeded. */
  onCommit: (
    text: string,
    styleUpdates?: {
      textStyle?: TextStylePresetId;
      alignment?: 'left' | 'center' | 'right';
      background?: TextLayer['payload']['background'];
      backgroundColor?: TextLayer['payload']['backgroundColor'];
      fill?: TextLayer['payload']['fill'];
      colorRanges?: TextLayer['payload']['colorRanges'];
      textColor?: string;
      fontReferenceWidth?: number;
      fontFamilyId?: string;
      fontSize?: number;
      lineHeight?: number;
      letterSpacing?: number;
    },
    fit?: { width: number; height: number } | null,
  ) => void;
  onDismiss: () => void;
}

export function InlineTextEditor({
  layer,
  canvasWidth,
  canvasHeight,
  canvasTopOffset,
  canvasLeftOffset = 0,
  screenWidth: _screenWidth,
  screenHeight,
  onCommit,
  onDismiss,
}: InlineTextEditorProps) {
  const { payload } = layer;
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const haptic = useHaptic();
  const inputRef = useRef<TextInput>(null);
  const [colorMode, setColorMode] = useState(false);
  const colorModeRef = useRef(false);
  /** Which surface the color panel paints — Snap keeps the color action
      orthogonal to style/text, so a picked color can target the caption box
      instead of the glyphs when a box exists. */
  const [colorScope, setColorScope] = useState<'text' | 'box'>('text');
  const selectionRef = useRef({ start: 0, end: 0 });
  const [selection, setSelection] = useState(selectionRef.current);
  /** Whether the caption input owns focus. While the color controls are
      open, selection events that arrive after the input blurred are
      focus-handoff artifacts (the HEX field stealing focus, native blur
      resets) — honoring them would silently re-target the range the user
      is coloring. Events while the input still owns focus are genuine
      re-selections and must keep updating selectionRef. */
  const inputFocusedRef = useRef(false);
  const keyboardHeight = useKeyboardState(state => state.height);

  const { draft, update, finish } = useInlineTextSession(layer);
  const { value, preset: activePresetId, alignment, highlight: highlightMode } = draft;
  // Rendered glyph-block measurement (canvas px at layer scale 1) — the
  // offscreen ghost Text reports it via onTextLayout; the input's
  // contentSize is the fallback when that event never fires.
  const measuredRef = useRef<{ key: string; box: TextLayerMeasurement } | null>(null);
  const inputSizeRef = useRef<{ key: string; box: TextLayerMeasurement } | null>(null);

  const { height: keyboardHeightSV } = useReanimatedKeyboardAnimation();
  const toolbarHeightSV = useSharedValue<number>(Control.row);

  // Auto-focus on mount
  useEffect(() => {
    const t = setTimeout(() => inputRef.current?.focus(), 60);
    return () => clearTimeout(t);
  }, []);

  const preset = getPresetById(activePresetId);
  const metrics = resolveTextTypography({ ...payload, textStyle: activePresetId, fontFamilyId: preset?.fontFamily }, canvasWidth);
  const appearance = resolveInlineTextAppearance(payload, highlightMode, colors.scrimTextPrimary, draft.fill, draft.boxColor);
  // The box scope only exists while a caption box does — losing the box
  // (highlight cycled to none) returns the color action to the text.
  const effectiveColorScope = highlightMode === 'none' ? 'text' : colorScope;
  const selectedFill = selection.end > selection.start
    ? draft.colorRanges?.find(range => range.start <= selection.start && range.end > selection.start)?.fill
    : undefined;
  const currentFill = effectiveColorScope === 'box'
    ? draft.boxColor ?? appearance.background?.color ?? parseHexToColor(appearance.backgroundColor ?? '') ?? WHITE
    : selectedFill ?? appearance.fill ?? parseHexToColor(appearance.textColor ?? '') ?? WHITE;
  const colorPanelMaxHeight = Math.max(Control.row, Math.min(320,
    screenHeight - Math.max(0, keyboardHeight) - Math.max(insets.top, 12) - Control.row - Space.xxl));
  const previewUnitScale = metrics.unitScale * layer.scale;
  const measurementKey = textMeasurementKey(draft, canvasWidth, canvasHeight,
    [metrics.fontId, metrics.fontSize, metrics.lineHeight, metrics.letterSpacing, metrics.uppercase]);

  // The ghost measure wraps at the widest box the fit allows, so a long
  // caption reports the multi-line block it will actually render as.
  const measurePadX = textLayerPaddingPx(appearance.background, metrics.unitScale).x;
  const measureWrapWidth = Math.max(1, TEXT_BOX_MAX_WIDTH * canvasWidth - measurePadX * 2);

  const commit = useCallback((nativeText?: string) => {
    const snapshot = finish(nativeText);
    if (!snapshot) return;
    const { value, preset: activePresetId, alignment, highlight: highlightMode } = snapshot;
    // The trimmed text goes to the caller verbatim — an empty string is a
    // meaningful signal (discard a draft / remove an emptied caption), so
    // it must not fall back to the previous payload text.
    const trimmed = value.trim();

    const committedAppearance = resolveInlineTextAppearance(payload, highlightMode, colors.scrimTextPrimary, snapshot.fill, snapshot.boxColor);
    const styleUpdates = authorTextTypography({ ...payload,
      text: trimmed,
      textStyle: activePresetId,
      alignment,
      ...committedAppearance,
      colorRanges: trimTextColorRanges(value, snapshot.colorRanges),
    });
    const commitMetrics = resolveTextTypography({ ...payload, textStyle: activePresetId,
      fontFamilyId: getPresetById(activePresetId)?.fontFamily }, canvasWidth);
    const key = textMeasurementKey(snapshot, canvasWidth, canvasHeight,
      [commitMetrics.fontId, commitMetrics.fontSize, commitMetrics.lineHeight, commitMetrics.letterSpacing, commitMetrics.uppercase]);
    const measurement = measuredRef.current?.key === key ? measuredRef.current.box
      : inputSizeRef.current?.key === key ? inputSizeRef.current.box : null;
    const fit = fitTextLayerBox(
      measurement,
      { width: canvasWidth, height: canvasHeight },
      textLayerPaddingPx(committedAppearance.background, commitMetrics.unitScale),
    );
    onCommit(trimmed, styleUpdates, fit);
    haptic.light();
    onDismiss();
  }, [
    finish,
    payload,
    colors.scrimTextPrimary,
    canvasWidth,
    canvasHeight,
    onCommit,
    onDismiss,
    haptic,
  ]);

  const cancel = useCallback(() => {
    if (!finish()) return;
    inputRef.current?.blur();
    onDismiss();
  }, [finish, onDismiss]);

  const handleToggleAlignment = useCallback(() => {
    haptic.selection();
    update(current => ({ alignment: current.alignment === 'center' ? 'left' : current.alignment === 'left' ? 'right' : 'center' }));
  }, [haptic, update]);

  const handleToggleHighlight = useCallback(() => {
    haptic.selection();
    update(current => ({ highlight: current.highlight === 'none' ? 'semi' : current.highlight === 'semi' ? 'solid' : 'none' }));
  }, [haptic, update]);

  const handleSelectPreset = useCallback((presetId: TextStylePresetId) => {
    haptic.selection();
    update({ preset: presetId });
  }, [haptic, update]);

  const showColorControls = useCallback(() => {
    colorModeRef.current = true;
    setColorScope('text');
    setColorMode(true);
    haptic.selection();
  }, [haptic]);

  const returnToText = useCallback(() => {
    colorModeRef.current = false;
    setColorMode(false);
    inputRef.current?.focus();
  }, []);

  const changeFill = useCallback((color: CreatorColor) => {
    const fill = normalize(color);
    if (highlightMode !== 'none' && colorScope === 'box') {
      update({ boxColor: fill });
      return;
    }
    const selected = selectionRef.current;
    update(current => selected.end > selected.start
      ? { colorRanges: applyTextColorRange(current.value, current.colorRanges, selected, fill) }
      : { fill, colorRanges: [] });
  }, [update, highlightMode, colorScope]);

  // Geometry
  const baseWidth = layer.width * canvasWidth;
  const baseHeight = layer.height * canvasHeight;
  const w = baseWidth * layer.scale;
  const h = baseHeight * layer.scale;
  const left = canvasLeftOffset + layer.x * canvasWidth - w / 2;
  const top = canvasTopOffset + layer.y * canvasHeight - h / 2;

  const handleGhostLayout = useCallback((e: TextLayoutEvent) => {
    const lines = e.nativeEvent.lines;
    if (lines.length === 0) return;
    measuredRef.current = {
      key: measurementKey,
      box: { width: Math.max(...lines.map((line) => line.width)),
        height: lines.reduce((sum, line) => sum + line.height, 0) },
    };
  }, [measurementKey]);

  const handleInputContentSize = useCallback(
    (e: NativeSyntheticEvent<TextInputContentSizeChangeEventData>) => {
      inputSizeRef.current = { key: measurementKey, box: {
        width: e.nativeEvent.contentSize.width / layer.scale,
        height: e.nativeEvent.contentSize.height / layer.scale,
      } };
    },
    [measurementKey, layer.scale],
  );

  const calculatedColor = appearance.fill ? toRgbaString(appearance.fill) : appearance.textColor;

  const textAlign: TextStyle['textAlign'] = alignment;

  // Keyboard-aware shift for the active text box
  const keyboardShiftStyle = useAnimatedStyle(() => {
    // Keyboard Controller exposes a negative translation, not a positive
    // occlusion height. Follow its animated value without a second animation.
    const keyboardHeight = Math.max(0, -keyboardHeightSV.value);
    if (keyboardHeight === 0) return { transform: [{ translateY: 0 }] };
    const editorBottom = top + h;
    const toolbarBottom = Math.max(12, insets.bottom + 8, keyboardHeight + 8);
    const availableBottom = screenHeight - toolbarBottom - toolbarHeightSV.value - Space.sm;
    const overlap = editorBottom - availableBottom;
    if (overlap <= 0) return { transform: [{ translateY: 0 }] };
    const controlsBottom = Math.max(insets.top, 12) + 6 + Control.row + Space.sm;
    const shift = Math.min(overlap, Math.max(0, top - controlsBottom));
    return { transform: [{ translateY: -shift }] };
  });

  // Floating toolbar animated position right above the keyboard
  const toolbarAnimatedStyle = useAnimatedStyle(() => {
    return {
      bottom: Math.max(12, insets.bottom + 8, -keyboardHeightSV.value + 8),
    };
  });

  const alignGlyph =
    alignment === 'left' ? 'align-left'
    : alignment === 'right' ? 'align-right'
    : 'align-center';

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {/* Offscreen glyph measurement — same typography as the input so the
          commit can fit the layer box to what TextLayerContent renders. */}
      <Text
        allowFontScaling={false}
        pointerEvents="none"
        style={[
          styles.measureGhost,
          {
            fontFamily: metrics.fontId,
            fontSize: metrics.fontSize,
            lineHeight: metrics.fontSize * metrics.lineHeight,
            letterSpacing: metrics.letterSpacing,
            textTransform: metrics.uppercase ? 'uppercase' : 'none',
            textAlign,
            width: measureWrapWidth,
            includeFontPadding: false,
          },
        ]}
        onTextLayout={handleGhostLayout}
      >
        {value.length > 0 ? value : ' '}
      </Text>

      {/* ── Top Bar Controls: Alignment, Highlight Pill, and Done ── */}
      <View
        style={[
          styles.topControlsContainer,
          { top: Math.max(insets.top, 12) + 6 },
        ]}
        pointerEvents="box-none"
      >
        <View style={styles.topControlsRow}>
          <Pressable onPress={cancel}
            style={({ pressed }) => [styles.cancelButton, pressed && styles.pillPressed]}
            accessibilityRole="button" accessibilityLabel="Cancel editing text" accessibilityHint="Discards these text changes">
            <Text style={styles.cancelButtonText}>Cancel</Text>
          </Pressable>
          {/* Alignment toggle */}
          <Pressable onPress={colorMode ? returnToText : showColorControls}
            style={({ pressed }) => [styles.headerPillButton, pressed && styles.pillPressed]}
            accessibilityRole="button" accessibilityLabel={colorMode ? 'Return to text' : 'Text color'}
            accessibilityHint={colorMode ? 'Returns to the caption and font styles' : 'Opens text color and opacity controls'}
            accessibilityState={{ expanded: colorMode }}>
            {colorMode ? <CreatorGlyph name="text" size={22} color={colors.scrimTextPrimary} />
              : <View style={[styles.colorWell, { backgroundColor: toRgbaString(currentFill) }]} />}
          </Pressable>
          <Pressable
            onPress={handleToggleAlignment}
            style={({ pressed }) => [
              styles.headerPillButton,
              pressed && styles.pillPressed,
            ]}
            accessibilityLabel={`Text alignment: ${alignment}. Tap to toggle.`}
            accessibilityHint="Cycles the text alignment"
            accessibilityRole="button"
          >
            <CreatorGlyph name={alignGlyph} size={18} color="#FFFFFF" />
          </Pressable>

          {/* Highlight toggle */}
          <Pressable
            onPress={handleToggleHighlight}
            style={({ pressed }) => [
              styles.headerPillButton,
              pressed && styles.pillPressed,
            ]}
            accessibilityLabel={`Text highlight: ${highlightMode}. Tap to cycle.`}
            accessibilityHint="Cycles the highlight mode"
            accessibilityRole="button"
            accessibilityState={{ selected: highlightMode !== 'none' }}
          >
            <View
              style={[
                styles.highlightIconBadge,
                highlightMode === 'semi' && styles.highlightSemiBadge,
                highlightMode === 'solid' && styles.highlightSolidBadge,
              ]}
            >
              <Text
                style={[
                  styles.highlightIconText,
                  highlightMode === 'solid' && { color: '#000000' },
                ]}
              >
                A
              </Text>
            </View>
          </Pressable>

          {/* Spacer */}
          <View style={styles.flexSpacer} />

          {/* Done action button */}
          <Pressable
            onPress={() => commit()}
            style={({ pressed }) => [
              styles.doneButton,
              pressed && styles.doneButtonPressed,
            ]}
            accessibilityLabel="Done editing text"
            accessibilityHint="Applies the text changes"
            accessibilityRole="button"
          >
            <Text style={styles.doneButtonText}>Done</Text>
          </Pressable>
        </View>
      </View>

      {/* ── The Text Input Canvas Overlay ── */}
      <View
        style={[
          styles.textInputWrapper,
          {
            left,
            top,
            width: w,
            height: h,
            transform: [{ rotate: `${layer.rotation}deg` }],
          },
        ]}
        pointerEvents="box-none"
      >
        <Reanimated.View testID="inline-text-input-position" style={[StyleSheet.absoluteFill, keyboardShiftStyle]} pointerEvents="box-none">
          <View
            style={[
              styles.inputBackgroundContainer,
              { backgroundColor: appearance.background?.style === 'highlight' ? 'transparent'
                  : appearance.background ? toRgbaString(appearance.background.color) : appearance.backgroundColor,
                borderRadius: (appearance.background?.radius ?? TEXT_BOX_DEFAULTS.radius) * previewUnitScale,
                paddingHorizontal: (appearance.background?.style === 'highlight' ? TEXT_BOX_DEFAULTS.paddingX
                  : appearance.background?.paddingX ?? TEXT_BOX_DEFAULTS.paddingX) * previewUnitScale,
                paddingVertical: (appearance.background?.style === 'highlight' ? TEXT_BOX_DEFAULTS.paddingY
                  : appearance.background?.paddingY ?? TEXT_BOX_DEFAULTS.paddingY) * previewUnitScale,
                opacity: (payload.opacity ?? 1) * layer.opacity },
            ]}
          >
            <TextInput
              testID="inline-text-input"
              ref={inputRef}
              value={draft.colorRanges?.length ? undefined : value}
              onFocus={() => { inputFocusedRef.current = true; }}
              onBlur={() => { inputFocusedRef.current = false; }}
              onSelectionChange={event => {
                // In color mode, only trust selection changes while the
                // input is focused — blurred-input events are artifacts.
                if (colorModeRef.current && !inputFocusedRef.current) return;
                selectionRef.current = event.nativeEvent.selection;
                setSelection(event.nativeEvent.selection);
              }}
              onChangeText={text => update({ value: text })}
              onEndEditing={event => {
                // Focusing the HEX field belongs to this same edit session.
                if (colorMode || colorModeRef.current) update({ value: event.nativeEvent.text });
                else commit(event.nativeEvent.text);
              }}
              onSubmitEditing={event => commit(event.nativeEvent.text)}
              onContentSizeChange={handleInputContentSize}
              allowFontScaling={false}
              multiline
              maxLength={500}
              autoFocus
              returnKeyType="done"
              blurOnSubmit
              selectTextOnFocus={!draft.colorRanges?.length}
              underlineColorAndroid="transparent"
              style={[
                styles.input,
                {
                  color: calculatedColor,
                  fontFamily: metrics.fontId,
                  fontSize: metrics.fontSize * layer.scale,
                  lineHeight: metrics.fontSize * metrics.lineHeight * layer.scale,
                  letterSpacing: metrics.letterSpacing * layer.scale,
                  textTransform: metrics.uppercase ? 'uppercase' : 'none',
                  textDecorationLine: payload.underline ? 'underline' : 'none',
                  textAlign,
                },
              ]}
              accessibilityLabel="Edit text content"
              accessibilityHint="Type to edit the text. Done to save."
              accessibilityRole="text"
            >
              {draft.colorRanges?.length ? <Text>{textColorSegments(value, draft.colorRanges).map((segment, index) => (
                <Text key={index} style={segment.fill ? { color: toRgbaString(segment.fill) } : undefined}>{segment.text}</Text>
              ))}</Text> : undefined}
            </TextInput>
          </View>
        </Reanimated.View>
      </View>

      {/* ── Floating Typography Toolbar (Docked Above Keyboard) ── */}
      <Reanimated.View
        testID="inline-text-toolbar"
        style={[styles.floatingToolbarContainer, toolbarAnimatedStyle]}
        pointerEvents="box-none"
        onLayout={event => { toolbarHeightSV.value = event.nativeEvent.layout.height; }}
      >
        {colorMode ? (
          <InlineTextColorControls color={currentFill} onChange={changeFill} onCommit={changeFill} maxHeight={colorPanelMaxHeight}
            scopeLabel={effectiveColorScope === 'box' ? t('text.colorScopeCaptionBox') : selection.end > selection.start ? 'Selected text' : 'All text'}
            targets={highlightMode !== 'none' ? colorTargets(t) : undefined}
            target={effectiveColorScope}
            onSelectTarget={(key) => { haptic.selection(); setColorScope(key as 'text' | 'box'); }} />
        ) : <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.fontPresetsContent}
          keyboardShouldPersistTaps="handled"
        >
          {TEXT_STYLE_PRESETS.map((item) => {
            const isSelected = item.id === activePresetId;
            return (
              <Pressable
                key={item.id}
                onPress={() => handleSelectPreset(item.id as TextStylePresetId)}
                style={({ pressed }) => [
                  styles.fontPresetTarget,
                  pressed && styles.pillPressed,
                ]}
                accessibilityLabel={`Font style ${item.name}`}
                accessibilityHint="Applies this font style"
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
              >
                <View style={[styles.fontPresetPill, isSelected && styles.fontPresetPillActive]}>
                  <Text
                    style={[
                      styles.fontPresetText,
                      { fontFamily: item.fontFamily },
                      isSelected && styles.fontPresetTextActive,
                    ]}
                    numberOfLines={1}
                  >
                    {item.name}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </ScrollView>}
      </Reanimated.View>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  measureGhost: {
    position: 'absolute',
    top: -10000,
    left: 0,
    opacity: 0,
  },
  topControlsContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 200,
    paddingHorizontal: Space.md,
  },
  topControlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
  },
  headerPillButton: {
    width: 44,
    height: 44,
    borderRadius: Radius.full,
    backgroundColor: colors.mediaOverlayScrim,
    justifyContent: 'center',
    alignItems: 'center',
  },
  colorWell: {
    width: 22,
    height: 22,
    borderRadius: Radius.full,
    borderWidth: Stroke.standard,
    borderColor: colors.scrimTextPrimary,
  },
  pillPressed: {
    opacity: 0.7,
  },
  highlightIconBadge: {
    width: 22,
    height: 22,
    borderRadius: Radius.sm,
    borderWidth: Stroke.standard,
    borderColor: colors.scrimTextPrimary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  highlightSemiBadge: {
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
  },
  highlightSolidBadge: {
    backgroundColor: colors.scrimTextPrimary,
  },
  highlightIconText: {
    fontFamily: Typography.family.bold,
    fontSize: TypographyV2.meta.size,
    color: colors.scrimTextPrimary,
    lineHeight: TypographyV2.meta.lineHeight,
  },
  flexSpacer: {
    flex: 1,
  },
  cancelButton: {
    minHeight: Control.row,
    minWidth: 44,
    justifyContent: 'center',
  },
  cancelButtonText: {
    color: colors.scrimTextPrimary,
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.body.size,
  },
  doneButton: {
    minHeight: Control.row,
    minWidth: 64,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs,
    borderRadius: Radius.full,
    backgroundColor: colors.scrimTextPrimary,
  },
  doneButtonPressed: {
    opacity: 0.85,
  },
  doneButtonText: {
    fontFamily: Typography.family.bold,
    fontSize: TypographyV2.body.size,
    color: '#000000',
  },
  textInputWrapper: {
    position: 'absolute',
    justifyContent: 'center',
    alignItems: 'center',
  } as ViewStyle,
  inputBackgroundContainer: {
    flex: 1,
    width: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },
  input: {
    flex: 1,
    width: '100%',
    padding: 0,
    margin: 0,
    backgroundColor: 'transparent',
    borderWidth: 0,
    flexWrap: 'wrap',
  } as TextStyle,
  floatingToolbarContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 190,
  },
  fontPresetsContent: {
    paddingHorizontal: Space.md,
    gap: Space.xs,
    alignItems: 'center',
  },
  fontPresetTarget: {
    minHeight: Control.hit,
    minWidth: 44,
    justifyContent: 'center',
  },
  fontPresetPill: {
    // Published step (Space.md = 16), not 14: a value stranded between two
    // rungs of the published scale is the kind of number that drifts when the
    // pill is rebuilt next to a sibling that used the rung.
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderRadius: Radius.lg,
    backgroundColor: colors.mediaOverlayScrim,
  },
  fontPresetPillActive: {
    backgroundColor: colors.scrimTextPrimary,
  },
  fontPresetText: {
    // Font preset pill copy: captionElevated (13) is the pill-copy rung.
    fontSize: TypographyV2.captionElevated.size,
    color: '#E0E0E0',
  },
  fontPresetTextActive: {
    color: '#000000',
    fontWeight: 'bold',
  },
  });
}
