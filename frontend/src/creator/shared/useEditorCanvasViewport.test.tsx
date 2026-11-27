import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import type { LayoutChangeEvent } from 'react-native';
import { describe, expect, it } from 'vitest';
import { editorDockHeightLimit, useEditorCanvasViewport } from './useEditorCanvasViewport';

function layout(height: number): LayoutChangeEvent {
  return { nativeEvent: { layout: { x: 0, y: 0, width: 360, height } } } as LayoutChangeEvent;
}

function renderViewport() {
  let viewport!: ReturnType<typeof useEditorCanvasViewport>;
  const aspectRatio = 9 / 16;
  function Probe({ surface, height }: { surface: string; height: number }) {
    viewport = useEditorCanvasViewport({
      width: 360, height, aspectRatio, topClearance: 76, bottomInset: 24,
      bottomSurface: surface, estimatedDockHeight: surface === 'timeline' ? 220 : 72,
    });
    return null;
  }
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => { tree = TestRenderer.create(<Probe surface="tools" height={640} />); });
  return {
    viewport: () => viewport,
    update: (surface: string, height = 640) => act(() => tree.update(<Probe surface={surface} height={height} />)),
    close: () => act(() => tree.unmount()),
  };
}

describe('editor dock measurement', () => {
  it('fits the document above the measured timeline while keeping its authored ratio', () => {
    const screen = renderViewport();
    const frameBefore = screen.viewport().frame!;
    screen.update('timeline');
    act(() => screen.viewport().onDockLayout(layout(228)));

    const frame = screen.viewport().frame!;
    expect(frame.width / frame.height).toBeCloseTo(9 / 16);
    expect(frame.height).toBeLessThan(frameBefore.height);
    expect(frame.top + frame.height).toBeLessThan(640 - 24 - 228);
    screen.close();
  });

  it('reuses each surface measurement and ignores a late event from a previous viewport', () => {
    const screen = renderViewport();
    const reportToolsLayout = screen.viewport().onDockLayout;
    act(() => reportToolsLayout(layout(60)));
    const recordedTools = screen.viewport().bottomClearance;
    screen.update('timeline');
    act(() => screen.viewport().onDockLayout(layout(228)));
    expect(screen.viewport().bottomClearance).toBeGreaterThan(recordedTools);

    screen.update('tools');
    expect(screen.viewport().bottomClearance).toBe(recordedTools);
    screen.update('tools', 760);
    act(() => reportToolsLayout(layout(400)));
    expect(screen.viewport().bottomClearance).toBeGreaterThan(recordedTools);
    expect(screen.viewport().bottomClearance).toBeLessThan(120);
    screen.close();
  });

  it('caps an expanded surface on a short viewport', () => {
    expect(editorDockHeightLimit(320, 76, 24)).toBe(160);
    expect(editorDockHeightLimit(844, 76, 24)).toBeLessThan(844 - 76 - 24 - 100);
  });
});
