import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  View,
  Text,
  useWindowDimensions,
  type LayoutChangeEvent,
} from 'react-native';
import { Control, Radius, Space } from '../../../theme/designTokens';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { TypographyV2 } from '../../../theme/typography.v2';
import { AlphaSlider } from '../../color/AlphaSlider';
import { HexColorField } from '../../color/HexColorField';
import { HueSlider } from '../../color/HueSlider';
import { SVPlane } from '../../color/SVPlane';
import type { CreatorColor, HSV } from '../../color/ColorTypes';
import { hsvToRgb, normalize, rgbToHsv, withAlpha } from '../../color/ColorMath';
import { AnimatedPressable } from '../../../components/AnimatedPressable';

export interface InlineTextColorTarget {
  key: string;
  label: string;
}

export interface InlineTextColorControlsProps {
  color: CreatorColor;
  onChange: (color: CreatorColor) => void;
  onCommit: (color: CreatorColor) => void;
  maxHeight: number;
  scopeLabel?: string;
  /** Orthogonal color targets (Snap's color action paints the caption's
      active surface — the text, or the caption box when one is present).
      Rendered as a pill row when more than one target exists. */
  targets?: readonly InlineTextColorTarget[];
  target?: string;
  onSelectTarget?: (key: string) => void;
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
  targets,
  target,
  onSelectTarget,
}: InlineTextColorControlsProps) {
  const { width: windowWidth } = useWindowDimensions();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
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

  const availableWidth = Math.max(1, (measuredWidth || windowWidth) - Space.xl);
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

  const showTargets = (targets?.length ?? 0) > 1;

  return (
    <View onLayout={handleLayout} style={[styles.root, { backgroundColor: colors.surface }]}>
      {showTargets ? (
        <View style={styles.targetRow}>
          {(targets ?? []).map((option) => {
            const selected = option.key === target;
            return (
              <AnimatedPressable
                key={option.key}
                onPress={() => onSelectTarget?.(option.key)}
                style={[styles.targetPill, { backgroundColor: selected ? colors.brand : colors.surfaceAlt }]}
                accessibilityRole="button"
                accessibilityLabel={t('text.colorTargetA11y', { target: option.label.toLowerCase() })}
                accessibilityHint={t('text.colorTargetHint', { target: option.label.toLowerCase() })}
                accessibilityState={{ selected }}
              >
                <Text style={[styles.targetPillText, { color: selected ? colors.textInverse : colors.textSecondary }]}>
                  {option.label}
                </Text>
              </AnimatedPressable>
            );
          })}
        </View>
      ) : null}
      {scopeLabel ? <Text style={[styles.scopeLabel, { color: colors.textSecondary }]}>{scopeLabel}</Text> : null}
      <ScrollView
        style={[styles.scroll, { maxHeight: Math.max(0, maxHeight - (scopeLabel ? 28 : 0) - (showTargets ? 36 : 0)) }]}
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
  },
  targetRow: {
    flexDirection: 'row',
    gap: Space.xs,
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
  },
  targetPill: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs,
    borderRadius: Radius.full,
    minHeight: Control.hit,
    justifyContent: 'center',
  },
  targetPillText: {
    fontFamily: TypographyV2.meta.fontFamily,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
  },
});
