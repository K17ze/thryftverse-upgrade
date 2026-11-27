import { describe, expect, it } from 'vitest';
import { fitEditorCanvasViewport, normalizedPointInsideCanvas } from './canvasGeometry';

describe('editor workspace fit', () => {
  it.each([
    [360, 640, 9 / 16],
    [430, 930, 9 / 16],
    [360, 640, 4 / 5],
    [820, 760, 4 / 5],
  ])('keeps the authored frame between the controls on a %d by %d viewport', (width, height, ratio) => {
    const top = 84;
    const bottom = 112;
    const inset = 8;
    const frame = fitEditorCanvasViewport(width, height, ratio, top, bottom, inset)!;
    expect(frame.width / frame.height).toBeCloseTo(ratio);
    expect(frame.top).toBeGreaterThanOrEqual(top - 0.001);
    expect(frame.top + frame.height).toBeLessThanOrEqual(height - bottom + 0.001);
    expect(frame.left).toBeGreaterThanOrEqual(inset);
    expect(frame.left + frame.width).toBeLessThanOrEqual(width - inset);
    expect(frame.left + frame.width / 2).toBeCloseTo(width / 2);
  });

  it('waits for a usable layout instead of returning invalid dimensions', () => {
    expect(fitEditorCanvasViewport(320, 150, 0.8, 84, 112, 8)).toBeNull();
    expect(fitEditorCanvasViewport(320, 640, 0.8, Number.NaN, 112, 8)).toBeNull();
  });
});

describe('canvas drop coordinates', () => {
  const frame = { x: 24, y: 96, width: 312, height: 390 };

  it('normalizes the gesture from the current window-space origin', () => {
    expect(normalizedPointInsideCanvas({ x: 102, y: 291 }, frame)).toEqual({ x: 0.25, y: 0.5 });
  });

  it('rejects the header, margins, dock and unavailable canvas geometry', () => {
    expect(normalizedPointInsideCanvas({ x: 102, y: 50 }, frame)).toBeNull();
    expect(normalizedPointInsideCanvas({ x: 16, y: 291 }, frame)).toBeNull();
    expect(normalizedPointInsideCanvas({ x: 350, y: 291 }, frame)).toBeNull();
    expect(normalizedPointInsideCanvas({ x: 102, y: 515 }, frame)).toBeNull();
    expect(normalizedPointInsideCanvas({ x: 102, y: 291 }, { ...frame, height: 0 })).toBeNull();
  });
});
