/**
 * textEditorPreview — live text preview for TextEditorSheet.
 *
 * Extracted from TextEditorSheet.tsx (pure extraction, zero behavior change).
 * Renders the preview text with fill, shadow, optional background padding,
 * and — when stroke is enabled — the 8-direction multi-shadow stroke
 * technique behind the fill text.
 */
import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, View, type TextLayoutEvent, type TextStyle } from 'react-native';
import Svg, { Path as SvgPath } from 'react-native-svg';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { buildCaptionHighlightPath, type CaptionLineRect } from '../../../../modules/thryft-media-export/src/captionHighlightPath';
import { textColorSegments, type TextColorRange } from '../../../../modules/thryft-media-export/src/textColorRanges';
import { treatmentCopies } from '../../../../modules/thryft-media-export/src/textTreatments';
import type { CreatorColor } from '../../color';
import { colorToRgba, type TreatmentKey } from './textEditorShared';
import { useEditorStyles } from './textEditorStyles';

export interface TextEditorPreviewProps {
  previewText: string;
  colorRanges?: TextColorRange[];
  /** Base preview style (font, size, alignment, fill color). */
  previewTextBase: TextStyle;
  /** Text shadow style, or {} when shadow is disabled. */
  previewShadow: TextStyle;
  strokeEnabled: boolean;
  strokeColor: CreatorColor;
  strokeOffsets: Array<{ width: number; height: number }>;
  /** Composed glyph treatment underlay (IG text_* catalog). */
  treatment?: TreatmentKey;
  /** Fill color the treatment tints its copies from. */
  fillColor: CreatorColor;
  bgEnabled: boolean;
  bgColor: CreatorColor;
  bgRadius: number;
  bgPaddingX: number;
  bgPaddingY: number;
  bgStyle?: 'block' | 'highlight';
  colors: ThemeColors;
}

export function TextEditorPreview({
  previewText,
  colorRanges,
  previewTextBase,
  previewShadow,
  strokeEnabled,
  strokeColor,
  strokeOffsets,
  treatment,
  fillColor,
  bgEnabled,
  bgColor,
  bgRadius,
  bgPaddingX,
  bgPaddingY,
  bgStyle,
  colors }: TextEditorPreviewProps) {
  const styles = useEditorStyles(colors);
  const highlightBg = bgEnabled && bgStyle === 'highlight';
  const coloredText = useMemo(() => colorRanges?.length
    ? textColorSegments(previewText, colorRanges).map((segment, index) => (
      <Text key={index} style={segment.fill ? { color: colorToRgba(segment.fill) } : undefined}>{segment.text}</Text>
    )) : previewText, [previewText, colorRanges]);

  // Same joined-highlight geometry as the canvas layer and the exporter:
  // measure the preview text's typographic lines and trace one silhouette.
  const measurementKey = JSON.stringify([previewText, previewTextBase.fontFamily, previewTextBase.fontSize,
    previewTextBase.lineHeight, previewTextBase.letterSpacing, previewTextBase.textAlign, previewTextBase.textTransform]);
  const [measurement, setMeasurement] = useState<{ key: string; lines: Array<{ x: number; y: number; width: number; height: number }> } | null>(null);
  const rawLines = measurement?.key === measurementKey ? measurement.lines : null;
  const onTextLayout = useCallback((event: TextLayoutEvent) => {
    setMeasurement({ key: measurementKey, lines: event.nativeEvent.lines });
  }, [measurementKey]);
  const highlight = useMemo(() => {
    if (!highlightBg || !rawLines || rawLines.length === 0) return null;
    const fontSize = typeof previewTextBase.fontSize === 'number' ? previewTextBase.fontSize : 16;
    const lines: CaptionLineRect[] = rawLines.map((line) => ({
      left: line.x - bgPaddingX,
      top: line.y - bgPaddingY,
      right: line.x + line.width + bgPaddingX,
      bottom: line.y + line.height + bgPaddingY,
    }));
    return {
      d: buildCaptionHighlightPath(lines, {
        cornerRadius: Math.max(1, bgRadius),
        alignment: previewTextBase.textAlign === 'left' || previewTextBase.textAlign === 'right'
          ? previewTextBase.textAlign : 'center',
        snapUnit: fontSize * 0.2,
      }),
      minX: Math.min(...lines.map((l) => l.left)),
      minY: Math.min(...lines.map((l) => l.top)),
      maxX: Math.max(...lines.map((l) => l.right)),
      maxY: Math.max(...lines.map((l) => l.bottom)),
    };
  }, [highlightBg, rawLines, bgPaddingX, bgPaddingY, bgRadius, previewTextBase.fontSize, previewTextBase.textAlign]);

  /* Treatment underlay + stroke ring, one stack — the same shadowed-copy
   * technique the canvas' TextLayerContent uses, evaluated by the shared
   * module so the sheet preview, the canvas and both exporters draw the
   * same silhouette copies at the same offsets. */
  const previewFontPx = typeof previewTextBase.fontSize === 'number' ? previewTextBase.fontSize : 16;
  const underlayCopies = useMemo(() => {
    const copies: Array<{ key: string; offset: { width: number; height: number }; color: string; blur: number }> = [];
    if (treatment && treatment !== 'none') {
      for (const copy of treatmentCopies(treatment, fillColor, previewFontPx)) {
        copies.push({
          key: `fx-${copies.length}`,
          offset: { width: copy.dx, height: copy.dy },
          color: colorToRgba(copy.color),
          blur: copy.blur });
      }
    }
    if (strokeEnabled && strokeOffsets.length > 0) {
      const color = colorToRgba(strokeColor);
      strokeOffsets.forEach((offset, i) => copies.push({
        key: `stroke-${i}`, offset, color, blur: 0 }));
    }
    return copies;
  }, [treatment, fillColor, previewFontPx, strokeEnabled, strokeOffsets, strokeColor]);

  const textNode = underlayCopies.length > 0 ? (
        <View style={styles.strokePreviewWrap}>
          {underlayCopies.map((copy) => (
            <Text
              key={copy.key}
              style={[
                previewTextBase,
                {
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  top: 0,
                  color: 'transparent',
                  textShadowColor: copy.color,
                  textShadowOffset: copy.offset,
                  textShadowRadius: copy.blur },
              ]}
              accessible={false}
              importantForAccessibility="no-hide-descendants"
            >
              {previewText}
            </Text>
          ))}
          <Text
            style={[previewTextBase, previewShadow, { alignSelf: 'stretch' }]}
            onTextLayout={onTextLayout}
          >
            {coloredText}
          </Text>
        </View>
      ) : (
        <Text
          style={[previewTextBase, previewShadow, { alignSelf: 'stretch' }]}
          onTextLayout={onTextLayout}
        >
          {coloredText}
        </Text>
      );

  return (
    <View
      style={[
        styles.preview,
        bgEnabled && !highlightBg && {
          backgroundColor: colorToRgba(bgColor),
          borderRadius: bgRadius,
          paddingHorizontal: bgPaddingX,
          paddingVertical: bgPaddingY },
      ]}
    >
        <View style={previewStyles.highlightWrap}>
          {highlight ? (
          <Svg
            accessible={false}
            style={[previewStyles.highlightSvg, { left: highlight.minX, top: highlight.minY,
              width: Math.max(1, highlight.maxX - highlight.minX),
              height: Math.max(1, highlight.maxY - highlight.minY) }]}
            viewBox={`${highlight.minX} ${highlight.minY} ${Math.max(1, highlight.maxX - highlight.minX)} ${Math.max(1, highlight.maxY - highlight.minY)}`}
          >
            <SvgPath d={highlight.d} fill={colorToRgba(bgColor)} />
          </Svg>
          ) : null}
          {textNode}
        </View>
    </View>
  );
}

const previewStyles = StyleSheet.create({
  highlightWrap: {
    alignSelf: 'stretch',
    overflow: 'visible',
  },
  highlightSvg: {
    position: 'absolute',
  },
});
