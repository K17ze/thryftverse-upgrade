import React, { useMemo } from 'react';
import { View, Text, type LayoutChangeEvent } from 'react-native';
import Reanimated from 'react-native-reanimated';
import { Space, Stroke as StrokeToken } from '../../../theme/designTokens';
import { useAppTheme } from '../../../theme/ThemeContext';
import { CreatorSlider } from '../../controls';
import { DrawingPaletteBar } from './DrawingPaletteBar';
import { DrawingEmojiPanel } from './drawingEmojiPanel';
import { DrawingToolBar, DrawingBrushPills } from './drawingToolbar';
import { brushSpec } from './DrawingBrushes';
import type { BrushType, EmojiBrushConfig } from './DrawingTypes';
import { createDrawingWorkspaceStyles } from './drawingWorkspaceStyles';
interface DrawingToolPanelProps {
  busy: boolean;
  brushType: BrushType;
  brushColor: string;
  brushSize: number;
  brushOpacity: number;
  setBrushSize: (value: number) => void;
  setBrushOpacity: (value: number) => void;
  /** Committed brush-size changes (Snap `brushResizeCount` metric). */
  onBrushSizeCommit?: (value: number) => void;
  emojiBrush: EmojiBrushConfig;
  setEmojiBrush: React.Dispatch<React.SetStateAction<EmojiBrushConfig>>;
  showColorPicker: boolean;
  bottomInset: number;
  panelStyle: React.ComponentProps<typeof Reanimated.View>['style'];
  toolbar: React.ComponentProps<typeof DrawingToolBar>;
  palette: React.ComponentProps<typeof DrawingPaletteBar>;
  handleSelectBrush: (type: BrushType) => void;
  onLayout: (event: LayoutChangeEvent) => void;
}
export const DrawingToolPanel = React.memo(function DrawingToolPanel({
  busy,
  brushType,
  brushColor,
  brushSize,
  brushOpacity,
  setBrushSize,
  setBrushOpacity,
  onBrushSizeCommit,
  emojiBrush,
  setEmojiBrush,
  showColorPicker,
  bottomInset,
  panelStyle,
  toolbar,
  palette,
  handleSelectBrush,
  onLayout,
}: DrawingToolPanelProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createDrawingWorkspaceStyles(colors), [colors]);
  const spec = brushSpec(brushType);
  const previewBarHeight = Math.min(brushSize * spec.previewWidthFactor, 16);
  return (
    <Reanimated.View
      pointerEvents={busy ? 'none' : 'auto'}
      importantForAccessibility={busy ? 'no-hide-descendants' : 'auto'}
      style={[
        styles.panel,
        {
          backgroundColor: colors.surface,
          paddingBottom: Math.max(bottomInset, Space.sm),
          borderColor: colors.border,
        },
        panelStyle,
      ]}
      onLayout={onLayout}
    >
      {/* Tool bar — primary tools, 44pt targets, no labels */}
      <DrawingToolBar {...toolbar} />
      {/* Brush picker — horizontal scroll of 36pt pills */}
      <DrawingBrushPills brushType={brushType} onSelectBrush={handleSelectBrush} />
      {/* Color picker — DrawingPaletteBar with curated palettes + custom colors */}
      {brushType !== 'emoji' && showColorPicker && <DrawingPaletteBar {...palette} />}
      {/* ── Emoji brush panel (replaces color/size when emoji mode active) ── */}
      {brushType === 'emoji' ? (
        <DrawingEmojiPanel emojiBrush={emojiBrush} setEmojiBrush={setEmojiBrush} />
      ) : (
        <>
          {/* Size slider — label + value + live stroke preview */}
          <View style={styles.sliderRow}>
            <View style={styles.sliderHeader}>
              <Text style={styles.sliderLabel}>Size</Text>
              <Text style={styles.sliderValue}>{brushSize}pt</Text>
            </View>
            <View style={styles.sliderWithPreview}>
              <View style={styles.strokePreview}>
                <View
                  style={[
                    styles.strokePreviewBar,
                    {
                      height: previewBarHeight,
                      borderRadius: previewBarHeight / 2,
                      backgroundColor: brushType === 'eraser' ? 'transparent' : brushColor,
                      borderWidth: brushType === 'eraser' ? StrokeToken.standard : 0,
                      borderColor: colors.border,
                      opacity:
                        brushType === 'eraser' ? 1 : (brushOpacity / 100) * spec.previewAlphaFactor,
                    },
                  ]}
                />
              </View>
              <CreatorSlider
                value={brushSize}
                min={spec.minSize}
                max={spec.maxSize}
                step={1}
                onValueChange={setBrushSize}
                onCommit={(value) => {
                  setBrushSize(value);
                  onBrushSizeCommit?.(value);
                }}
                accessibilityLabel="Brush size"
                accessibilityHint="Adjusts the stroke width"
              />
            </View>
          </View>
          {/* Opacity slider — label + value */}
          <View style={styles.sliderRow}>
            <View style={styles.sliderHeader}>
              <Text style={styles.sliderLabel}>Opacity</Text>
              <Text style={styles.sliderValue}>{brushOpacity}%</Text>
            </View>
            <CreatorSlider
              value={brushOpacity}
              min={0}
              max={100}
              step={1}
              onValueChange={setBrushOpacity}
              onCommit={setBrushOpacity}
              accessibilityLabel="Brush opacity"
              accessibilityHint="Adjusts the stroke opacity"
            />
          </View>
        </>
      )}
    </Reanimated.View>
  );
});
