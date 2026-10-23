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
import type { CreatorColor } from '../../color';
import { colorToRgba } from './textEditorShared';
import { useEditorStyles } from './textEditorStyles';

export interface TextEditorPreviewProps {
  previewText: string;
  /** Base preview style (font, size, alignment, fill color). */
  previewTextBase: TextStyle;
  /** Text shadow style, or {} when shadow is disabled. */
  previewShadow: TextStyle;
  strokeEnabled: boolean;
  strokeColor: CreatorColor;
  strokeOffsets: Array<{ width: number; height: number }>;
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
  previewTextBase,
  previewShadow,
  strokeEnabled,
  strokeColor,
  strokeOffsets,
  bgEnabled,
  bgColor,
  bgRadius,
  bgPaddingX,
  bgPaddingY,
  bgStyle,
  colors }: TextEditorPreviewProps) {
  const styles = useEditorStyles(colors);
  const highlightBg = bgEnabled && bgStyle === 'highlight';

  // Same joined-highlight geometry as the canvas layer and the exporter:
  // measure the preview text's typographic lines and trace one silhouette.
  const [rawLines, setRawLines] = useState<Array<{ x: number; y: number; width: number; height: number }> | null>(null);
  const onTextLayout = useCallback((event: TextLayoutEvent) => {
    setRawLines(event.nativeEvent.lines);
  }, []);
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
        alignment: 'center',
        snapUnit: fontSize * 0.2,
      }),
      minX: Math.min(...lines.map((l) => l.left)),
      minY: Math.min(...lines.map((l) => l.top)),
      maxX: Math.max(...lines.map((l) => l.right)),
      maxY: Math.max(...lines.map((l) => l.bottom)),
    };
  }, [highlightBg, rawLines, bgPaddingX, bgPaddingY, bgRadius, previewTextBase.fontSize]);

  const textNode = strokeEnabled && strokeOffsets.length > 0 ? (
        <View style={styles.strokePreviewWrap}>
          {strokeOffsets.map((offset, i) => (
            <Text
              key={`stroke-${i}`}
              style={[
                previewTextBase,
                {
                  position: 'absolute',
                  color: 'transparent',
                  textShadowColor: colorToRgba(strokeColor),
                  textShadowOffset: offset,
                  textShadowRadius: 0 },
              ]}
              numberOfLines={3}
            >
              {previewText}
            </Text>
          ))}
          <Text
            style={[previewTextBase, previewShadow, { position: 'absolute' }]}
            numberOfLines={3}
            onTextLayout={onTextLayout}
          >
            {previewText}
          </Text>
        </View>
      ) : (
        <Text
          style={[previewTextBase, previewShadow]}
          numberOfLines={3}
          onTextLayout={onTextLayout}
        >
          {previewText}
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
      {highlight ? (
        <View style={previewStyles.highlightWrap}>
          <Svg
            style={[previewStyles.highlightSvg, { left: highlight.minX, top: highlight.minY,
              width: Math.max(1, highlight.maxX - highlight.minX),
              height: Math.max(1, highlight.maxY - highlight.minY) }]}
            viewBox={`${highlight.minX} ${highlight.minY} ${Math.max(1, highlight.maxX - highlight.minX)} ${Math.max(1, highlight.maxY - highlight.minY)}`}
          >
            <SvgPath d={highlight.d} fill={colorToRgba(bgColor)} />
          </Svg>
          {textNode}
        </View>
      ) : textNode}
    </View>
  );
}

const previewStyles = StyleSheet.create({
  highlightWrap: {
    overflow: 'visible',
  },
  highlightSvg: {
    position: 'absolute',
  },
});
