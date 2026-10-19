import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  View,
  Text,
  useWindowDimensions,
  type LayoutChangeEvent,
} from 'react-native';
import { Radius, Space } from '../../../theme/designTokens';
import { useAppTheme } from '../../../theme/ThemeContext';
import { TypographyV2 } from '../../../theme/typography.v2';
import { AlphaSlider } from '../../color/AlphaSlider';
import { HexColorField } from '../../color/HexColorField';
import { HueSlider } from '../../color/HueSlider';
import { SVPlane } from '../../color/SVPlane';
import type { CreatorColor, HSV } from '../../color/ColorTypes';
import { hsvToRgb, normalize, rgbToHsv, withAlpha } from '../../color/ColorMath';

export interface InlineTextColorControlsProps {
  color: CreatorColor;
  onChange: (color: CreatorColor) => void;
  onCommit: (color: CreatorColor) => void;
  maxHeight: number;
  scopeLabel?: string;
}

const MAX_PLANE_SIZE = 280;
const RESERVED_CONTROL_HEIGHT = 180;
const MIN_PLANE_SIZE = 120;

export function InlineTextColorControls({
  color,
  onChange,
  onCommit,
  maxHeight,
  scopeLabel,
}: InlineTextColorControlsProps) {
  const { width: windowWidth } = useWindowDimensions();
  const { colors } = useAppTheme();
  const [measuredWidth, setMeasuredWidth] = useState(0);
  const [hsv, setHsv] = useState<HSV>(() => rgbToHsv(color));
  const latestHsv = useRef(hsv);

  useEffect(() => {
    const next = rgbToHsv(color);
    // Gray has no encoded hue; black has no encoded saturation either.
    // Retain those picker coordinates so hue -> SV works from white/black.
    const resolved = { ...next, h: next.s > 0 ? next.h : latestHsv.current.h,
      s: next.v > 0 ? next.s : latestHsv.current.s };
    latestHsv.current = resolved;
    setHsv(resolved);
  }, [color]);

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    setMeasuredWidth(event.nativeEvent.layout.width);
  }, []);

  const availableWidth = Math.max(1, (measuredWidth || windowWidth) - Space.md * 2);
  const sideBySide = availableWidth >= 280;
  const heightBound = Math.max(MIN_PLANE_SIZE, maxHeight - RESERVED_CONTROL_HEIGHT);
  const planeSize = Math.max(1, sideBySide
    ? Math.min((availableWidth - Space.md) / 2, MAX_PLANE_SIZE, Math.max(MIN_PLANE_SIZE, maxHeight - Space.sm))
    : Math.min(availableWidth, MAX_PLANE_SIZE, heightBound));
  const controlsWidth = sideBySide ? availableWidth - planeSize - Space.md : planeSize;

  const emitHsv = useCallback((next: HSV, commit: boolean) => {
    latestHsv.current = next;
    setHsv(next);
    const nextColor = hsvToRgb(next, color.a);
    if (commit) onCommit(normalize(nextColor));
    else onChange(nextColor);
  }, [color.a, onChange, onCommit]);

  const handleSvChange = useCallback((next: HSV) => emitHsv(next, false), [emitHsv]);
  const handleSvCommit = useCallback((next: HSV) => emitHsv(next, true), [emitHsv]);

  const handleHueChange = useCallback((hue: number) => {
    emitHsv({ ...latestHsv.current, h: hue }, false);
  }, [emitHsv]);
  const handleHueCommit = useCallback((hue: number) => {
    emitHsv({ ...latestHsv.current, h: hue }, true);
  }, [emitHsv]);

  const handleAlphaChange = useCallback((alpha: number) => {
    onChange(withAlpha(color, alpha));
  }, [color, onChange]);
  const handleAlphaCommit = useCallback((alpha: number) => {
    onCommit(normalize(withAlpha(color, alpha)));
  }, [color, onCommit]);

  return (
    <View onLayout={handleLayout} style={[styles.root, { backgroundColor: colors.surface }]}>
      {scopeLabel ? <Text style={[styles.scopeLabel, { color: colors.textSecondary }]}>{scopeLabel}</Text> : null}
      <ScrollView
        style={[styles.scroll, { maxHeight: Math.max(0, maxHeight - (scopeLabel ? 28 : 0)) }]}
        contentContainerStyle={[styles.content, sideBySide && styles.contentColumns]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="always"
      >
        <SVPlane
          hsv={hsv}
          size={planeSize}
          onChange={handleSvChange}
          onCommit={handleSvCommit}
        />
        <View style={[styles.controls, { width: controlsWidth }]}>
          <HueSlider
            hue={hsv.h}
            width={controlsWidth}
            onChange={handleHueChange}
            onCommit={handleHueCommit}
          />
          <AlphaSlider
            alpha={color.a}
            color={color}
            width={controlsWidth}
            onChange={handleAlphaChange}
            onCommit={handleAlphaCommit}
          />
          <HexColorField
            color={color}
            onPreview={onChange}
            onCommit={(next) => onCommit(normalize(next))}
            style={{ width: controlsWidth }}
          />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    width: '100%',
    minWidth: 0,
    flexShrink: 1,
    borderTopLeftRadius: Radius.md,
    borderTopRightRadius: Radius.md,
  },
  scroll: {
    width: '100%',
    flexShrink: 1,
  },
  content: {
    alignItems: 'flex-start',
    gap: Space.sm,
    paddingVertical: Space.xs,
    paddingHorizontal: Space.md,
  },
  contentColumns: {
    flexDirection: 'row',
    gap: Space.md,
  },
  controls: {
    gap: Space.sm,
  },
  scopeLabel: {
    paddingHorizontal: Space.md,
    paddingTop: Space.xs,
    fontFamily: TypographyV2.meta.fontFamily,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    minHeight: 28,
  },
});
