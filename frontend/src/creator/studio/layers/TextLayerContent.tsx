import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, Pressable, StyleSheet, I18nManager, type TextLayoutEvent, type TextStyle } from 'react-native';
import Svg, { Path as SvgPath } from 'react-native-svg';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  useAnimatedReaction,
  runOnJS,
  withTiming,
  withSpring,
  Easing } from 'react-native-reanimated';
import { Space, Radius } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { useMotionConfig } from '../../../hooks/useMotionConfig';
import { Motion } from '../../../theme/motionTokens';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { resolveTextTypography } from '../../../../modules/thryft-media-export/src/textTypography';
import { buildCaptionHighlightPath, type CaptionLineRect } from '../../../../modules/thryft-media-export/src/captionHighlightPath';
import { textColorSegments } from '../../../../modules/thryft-media-export/src/textColorRanges';
import { toRgbaString } from '../../color/ColorMath';
import { useCreatorFont } from '../../tools/text/useCreatorFont';
import { TEXT_LAYER_PAD_X, TEXT_LAYER_PAD_Y } from './textLayerFit';

export function TextLayerContent({ layer, canvasWidth }: { layer: Extract<CreatorLayer, { type: 'text' }>; canvasWidth: number }) {
  const { payload } = layer;
  const { colors } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const { spring } = useMotionConfig();

  // Text entrance animation: typewriter, bounce, fade, slide
  const animProgress = useSharedValue(0);
  const animOpacity = useSharedValue(0);
  const animTranslateY = useSharedValue(0);
  const [typewriterText, setTypewriterText] = useState(payload.text);

  useEffect(() => {
    const animation = payload.textAnimation ?? 'none';
    animProgress.value = 0;
    animOpacity.value = 0;
    animTranslateY.value = 0;
    if (animation === 'none' || reducedMotion) {
      // Show text immediately with no animation when Reduce Motion is on
      animOpacity.value = 1;
      animProgress.value = 1;
      animTranslateY.value = 0;
      setTypewriterText(payload.text);
      return;
    }
    if (animation === 'fade') {
      animOpacity.value = withTiming(1, { duration: Motion.duration.crawl, easing: Motion.easing.entrance });
      setTypewriterText(payload.text);
    } else if (animation === 'slide') {
      animTranslateY.value = 24;
      animOpacity.value = 0;
      animOpacity.value = withTiming(1, { duration: Motion.duration.slower, easing: Motion.easing.entrance });
      animTranslateY.value = withTiming(0, { duration: Motion.duration.slower, easing: Motion.easing.entrance });
      setTypewriterText(payload.text);
    } else if (animation === 'bounce') {
      animOpacity.value = 1;
      animTranslateY.value = -16;
      animTranslateY.value = withSpring(0, spring.success);
      setTypewriterText(payload.text);
    } else if (animation === 'typewriter') {
      animOpacity.value = 1;
      setTypewriterText('');
      animProgress.value = withTiming(1, { duration: Math.max(800, (payload.text?.length ?? 0) * 60), easing: Easing.linear });
    }
  }, [payload.textAnimation, payload.text, animProgress, animOpacity, animTranslateY, reducedMotion, spring]);

  // Typewriter: react to progress shared value and update visible substring on JS thread
  useAnimatedReaction(
    () => animProgress.value,
    (progress) => {
      const full = payload.text ?? '';
      runOnJS(setTypewriterText)(full.substring(0, Math.ceil(progress * full.length)));
    },
    [payload.text],
  );

  const animStyle = useAnimatedStyle(() => ({
    opacity: animOpacity.value,
    transform: [{ translateY: animTranslateY.value }] }));

  const typography = resolveTextTypography(payload, canvasWidth);
  const unitScale = typography.unitScale;
  const authored = payload.fontReferenceWidth !== undefined;
  const font = useCreatorFont(typography.fontId);
  // Text effect styles — prefer the canonical structured fields (fill /
  // stroke / shadow / background) and fall back to the legacy
  // textColor / backgroundColor / textEffect mirrors so older documents
  // still render.
  const textColor = payload.fill ? toRgbaString(payload.fill) : payload.textColor;

  const legacyShadow = !authored && !payload.textEffect
    ? ({ headline: 4, editorial: 3, clean: 2 } as Record<string, number>)[payload.textStyle] : undefined;
  const effectStyle: TextStyle = legacyShadow ? { textShadowColor: colors.mediaOverlayScrim,
    textShadowOffset: { width: 0, height: 1 }, textShadowRadius: legacyShadow } : {};
  if (payload.shadow) {
    effectStyle.textShadowColor = toRgbaString(payload.shadow.color);
    effectStyle.textShadowOffset = { width: payload.shadow.offsetX * unitScale, height: payload.shadow.offsetY * unitScale };
    effectStyle.textShadowRadius = payload.shadow.blur * unitScale;
  } else if (payload.textEffect === 'shadow') {
    effectStyle.textShadowColor = colors.mediaOverlayScrim;
    effectStyle.textShadowOffset = { width: 2, height: 2 };
    effectStyle.textShadowRadius = 4;
  } else if (payload.textEffect === 'neon') {
    effectStyle.textShadowColor = payload.textColor;
    effectStyle.textShadowOffset = { width: 0, height: 0 };
    effectStyle.textShadowRadius = 8;
  } else if (payload.textEffect === 'glow') {
    effectStyle.textShadowColor = payload.textColor;
    effectStyle.textShadowOffset = { width: 0, height: 0 };
    effectStyle.textShadowRadius = 12;
  }

  // Stroke: RN has no text stroke — approximate with 8-directional shadow
  // copies behind the fill text (same technique as TextEditorSheet's
  // preview and the export renderer's paint-order stroke).
  const strokeWidth = (payload.stroke?.width ?? 0) * unitScale;
  const strokeOffsets = useMemo(() => {
    if (!payload.stroke || strokeWidth <= 0) return null;
    const w = strokeWidth;
    return [
      { width: -w, height: 0 }, { width: w, height: 0 },
      { width: 0, height: -w }, { width: 0, height: w },
      { width: -w, height: -w }, { width: w, height: -w },
      { width: -w, height: w }, { width: w, height: w },
    ];
  }, [payload.stroke, strokeWidth]);
  const legacyOutline =
    !payload.stroke && (payload.textEffect === 'outline' || payload.textEffect === 'glow')
      ? { color: 'transparent' as const, textShadowColor: colors.textPrimary, textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 1 }
      : null;

  const textBase: TextStyle[] = [
    textStyles.text,
    { color: textColor },
    { fontFamily: typography.fontId, fontSize: typography.fontSize,
      lineHeight: typography.fontSize * typography.lineHeight, letterSpacing: typography.letterSpacing,
      textTransform: typography.uppercase ? 'uppercase' : 'none',
      // Underline is a property of the text, not of how it was authored: the
      // edit surface (`InlineTextEditor`) and the server renderer
      // (`creatorTextRenderer`) both paint it from the payload alone, so a
      // layer that never went through the authoring flow used to lose its
      // underline on the canvas while the sheet next to it showed one.
      textDecorationLine: payload.underline ? 'underline' : 'none', includeFontPadding: false },
    payload.alignment ? { textAlign: payload.alignment } : null,
  ].filter(Boolean) as TextStyle[];

  const coloredText = useMemo(() => payload.colorRanges?.length
    ? textColorSegments(typewriterText, payload.colorRanges).map((segment, index) => (
      <Text key={index} style={segment.fill ? { color: toRgbaString(segment.fill) } : undefined}>{segment.text}</Text>
    )) : typewriterText, [payload.colorRanges, typewriterText]);

  /* Joined per-line highlight (Snap caption grammar): the text is measured
   * through `onTextLayout` — RN reports each typographic line's origin and
   * advance, the same geometry the Skia exporter reads from
   * `paragraph.getLineMetrics()`. The authored padding pads every line
   * rectangle; the path builder joins them into one silhouette. While the
   * layout is unknown the shape is simply not drawn — the text itself is
   * always visible. */
  const highlightBg = payload.background?.style === 'highlight';
  // Raw typographic lines (unpadded) — the padding lives in the memo so a
  // padding edit redraws the shape even when the text layout does not refire.
  const [rawLines, setRawLines] = useState<Array<{ x: number; y: number; width: number; height: number }> | null>(null);
  const onTextLayout = useCallback((event: TextLayoutEvent) => {
    setRawLines(event.nativeEvent.lines);
  }, []);
  const highlightPath = useMemo(() => {
    if (!highlightBg || !payload.background || !rawLines || rawLines.length === 0) return null;
    const padX = payload.background.paddingX * unitScale;
    const padY = payload.background.paddingY * unitScale;
    const highlightLines: CaptionLineRect[] = rawLines.map((line) => ({
      left: line.x - padX,
      top: line.y - padY,
      right: line.x + line.width + padX,
      bottom: line.y + line.height + padY,
    }));
    return {
      d: buildCaptionHighlightPath(highlightLines, {
        cornerRadius: Math.max(1, payload.background.radius * unitScale),
        alignment: payload.alignment === 'justify' ? 'left' : payload.alignment,
        rtl: I18nManager.isRTL,
        snapUnit: typography.fontSize * 0.2,
      }),
      fill: toRgbaString(payload.background.color),
      minX: Math.min(...highlightLines.map((l) => l.left)),
      minY: Math.min(...highlightLines.map((l) => l.top)),
      maxX: Math.max(...highlightLines.map((l) => l.right)),
      maxY: Math.max(...highlightLines.map((l) => l.bottom)),
    };
  }, [highlightBg, rawLines, payload.background, payload.alignment, unitScale, typography.fontSize]);

  const textBody = strokeOffsets ? (
    <View>
      {strokeOffsets.map((offset, i) => (
        <Text
          allowFontScaling={false}
          key={`stroke-${i}`}
          style={[
            ...textBase,
            {
              position: 'absolute',
              color: 'transparent',
              textShadowColor: toRgbaString(payload.stroke!.color),
              textShadowOffset: offset,
              textShadowRadius: 0,
            },
          ]}
        >
          {typewriterText}
        </Text>
      ))}
      <Text allowFontScaling={false} onTextLayout={onTextLayout} style={[...textBase, effectStyle]}>
        {coloredText}
      </Text>
    </View>
  ) : (
    <Text allowFontScaling={false} onTextLayout={onTextLayout} style={[...textBase, effectStyle, legacyOutline]}>
      {coloredText}
    </Text>
  );

  const textWithHighlight = highlightPath ? (
    <View style={textStyles.highlightWrap}>
      <Svg
        style={[
          textStyles.highlightSvg,
          { left: highlightPath.minX, top: highlightPath.minY,
            width: Math.max(1, highlightPath.maxX - highlightPath.minX),
            height: Math.max(1, highlightPath.maxY - highlightPath.minY) },
        ]}
        viewBox={`${highlightPath.minX} ${highlightPath.minY} ${Math.max(1, highlightPath.maxX - highlightPath.minX)} ${Math.max(1, highlightPath.maxY - highlightPath.minY)}`}
      >
        <SvgPath d={highlightPath.d} fill={highlightPath.fill} />
      </Svg>
      {textBody}
    </View>
  ) : textBody;

  return (
    <View
      style={[
        textStyles.container, { paddingHorizontal: TEXT_LAYER_PAD_X * unitScale, paddingVertical: TEXT_LAYER_PAD_Y * unitScale },
        { opacity: payload.opacity ?? 1 },
        payload.background && !highlightBg
          ? {
              backgroundColor: toRgbaString(payload.background.color),
              borderRadius: payload.background.radius * unitScale,
              paddingHorizontal: payload.background.paddingX * unitScale,
              paddingVertical: payload.background.paddingY * unitScale }
          : payload.backgroundColor
            ? { backgroundColor: payload.backgroundColor }
            : null,
        payload.alignment === 'left' && { alignItems: 'flex-start' },
        payload.alignment === 'right' && { alignItems: 'flex-end' },
      ]}
      accessibilityLabel={`Text, ${payload.text}`}
      accessibilityHint="Displays this text on the canvas"
      accessibilityRole="text"
      accessibilityState={{ busy: !font.ready && !font.failed }}
    >
      {font.failed ? (
        <Pressable onPress={font.retry} style={({ pressed }) => ({ minWidth: 44, minHeight: 44,
          justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}
          accessibilityRole="button" accessibilityLabel="Retry loading this text font"
          accessibilityHint="Loads the selected font without changing your text">
          <Text style={{ color: colors.scrimTextPrimary }}>Retry font</Text>
        </Pressable>
      ) : font.ready ? <Reanimated.View style={animStyle}>{textWithHighlight}</Reanimated.View>
        : <View style={{ width: '50%', height: typography.fontSize, backgroundColor: colors.mediaOverlayScrim }} />}
    </View>
  );
}

const textStyles = StyleSheet.create({
  highlightWrap: {
    overflow: 'visible',
  },
  highlightSvg: {
    position: 'absolute',
  },
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Space.sm + 2,
    paddingVertical: Space.xs + 2,
    borderRadius: Radius.sm },
  text: {
    fontFamily: TypographyV2.body.fontFamily,
    fontSize: TypographyV2.body.size + 1,
    textAlign: 'center',
    flexWrap: 'wrap' } });
