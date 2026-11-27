import { useCallback, useRef, useState } from 'react';
import type { LayoutChangeEvent } from 'react-native';
import { Space } from '../../theme/designTokens';
import { fitEditorCanvasViewport } from '../engine/canvasGeometry';

interface DockMeasurement {
  viewportWidth: number;
  viewportHeight: number;
  height: number;
}

interface EditorViewportOptions {
  width: number;
  height: number;
  aspectRatio: number;
  topClearance: number;
  bottomInset: number;
  bottomSurface: string | null;
  estimatedDockHeight: number;
}

export function useEditorCanvasViewport({
  width, height, aspectRatio, topClearance, bottomInset, bottomSurface, estimatedDockHeight,
}: EditorViewportOptions) {
  const [measurements, setMeasurements] = useState<Record<string, DockMeasurement>>({});
  const activeLayout = useRef({ surface: bottomSurface, width, height });
  activeLayout.current = { surface: bottomSurface, width, height };
  const onDockLayout = useCallback(({ nativeEvent }: LayoutChangeEvent) => {
    const active = activeLayout.current;
    if (!bottomSurface || active.surface !== bottomSurface || active.width !== width || active.height !== height) return;
    const measuredHeight = Math.ceil(nativeEvent.layout.height);
    if (!Number.isFinite(measuredHeight) || measuredHeight <= 0) return;
    setMeasurements((previous) => {
      const measurement = previous[bottomSurface];
      if (measurement?.viewportWidth === width && measurement.viewportHeight === height
        && measurement.height === measuredHeight) {
        return previous;
      }
      return { ...previous, [bottomSurface]: { viewportWidth: width, viewportHeight: height, height: measuredHeight } };
    });
  }, [bottomSurface, width, height]);

  const dock = bottomSurface ? measurements[bottomSurface] : undefined;
  const dockHeight = dock && dock.viewportWidth === width && dock.viewportHeight === height
    ? dock.height : estimatedDockHeight;
  const bottomClearance = bottomInset + (bottomSurface ? dockHeight + Space.xs : 0);
  return {
    frame: fitEditorCanvasViewport(width, height, aspectRatio, topClearance, bottomClearance, Space.sm),
    onDockLayout,
    bottomClearance,
  };
}

/** Leave a visible preview while scrollable tools are expanded. */
export function editorDockHeightLimit(viewportHeight: number, topClearance: number, bottomInset: number): number {
  const available = Math.max(0, viewportHeight - topClearance - bottomInset);
  return Math.min(available, Math.max(160, Math.min(viewportHeight * 0.54, available - 100)));
}
