/**
 * Honest progress contract for the first-run multi-step walk (visual pass
 * 2026-12-15). The indicator replaced SignUpScreen's fill bar, which reached
 * 100% on the final step *before the account existed*. Two things are pinned
 * here:
 *
 *  1. The honesty invariant at the pure seam — a segment is `complete` only
 *     for steps actually passed, and the step in front of the user is never
 *     drawn as done. No step index can render the whole walk as complete.
 *  2. The render contract — one progressbar announcement with the caption as
 *     its value, the caption printed in sentence case, and the current step
 *     visually distinct from both done and upcoming.
 */
import React from 'react';
import { describe, expect, it } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import type { ThemeColors } from '../theme/ThemeContext';
import {
  StepProgressIndicator,
  segmentStateAt,
} from './StepProgressIndicator';

const COLORS = {
  brand: '#0A66C2',
  surfaceAlt: '#EFEFEF',
  textMuted: '#999999',
} as unknown as ThemeColors;

const TOTAL = 3;

/** Host elements only — findAll also walks composite RN wrappers, which
 *  would double-count every node. */
function hostNodes(renderer: TestRenderer.ReactTestRenderer) {
  return renderer.root.findAll((node) => typeof node.type === 'string');
}

describe('segmentStateAt — the honesty invariant', () => {
  it('marks exactly the passed steps complete and never the current one', () => {
    for (let step = 0; step < TOTAL; step++) {
      const states = Array.from({ length: TOTAL }, (_, i) =>
        segmentStateAt(step, i, TOTAL),
      );
      expect(states.filter((s) => s === 'complete')).toHaveLength(step);
      expect(states.filter((s) => s === 'current')).toHaveLength(1);
      expect(states[step]).toBe('current');
      // The invariant that killed the fill bar: mid-walk, the indicator can
      // never claim the whole flow is complete.
      expect(states).not.toEqual(Array(TOTAL).fill('complete'));
    }
  });

  it('treats a fully-passed prefix only at or past the end — the terminal state belongs to the flow, not the walk', () => {
    // step === total is the post-completion position (the screen has already
    // navigated away); even then the final step is not silently rewritten.
    expect(segmentStateAt(TOTAL, TOTAL - 1, TOTAL)).toBe('complete');
  });
});

describe('StepProgressIndicator render', () => {
  function renderAt(step: number) {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        React.createElement(StepProgressIndicator, {
          step,
          total: TOTAL,
          label: `Step ${step + 1} of ${TOTAL}`,
          colors: COLORS,
        }),
      );
    });
    return renderer;
  }

  it('announces one progressbar whose value is the caption, not three silent segments', () => {
    const renderer = renderAt(1);
    const bar = hostNodes(renderer).filter(
      (node) => node.props.accessibilityRole === 'progressbar',
    );
    expect(bar).toHaveLength(1);
    expect(bar[0].props.accessibilityLabel).toBe('Step 2 of 3');
    expect(bar[0].props.accessibilityValue).toEqual({
      min: 1,
      max: TOTAL,
      now: 2,
    });
    // The segments themselves are hidden from assistive tech — the caption is
    // the single announcement.
    const segmentRow = hostNodes(renderer).filter(
      (node) => node.props.importantForAccessibility === 'no-hide-descendants',
    );
    expect(segmentRow).toHaveLength(1);
    renderer.unmount();
  });

  it('prints the caption in sentence case with no uppercase transform', () => {
    const renderer = renderAt(0);
    const texts = renderer.root
      .findAll((node) => String(node.type) === 'Text')
      .map((n) => n.props.children)
      .filter((c) => typeof c === 'string');
    expect(texts).toContain('Step 1 of 3');
    renderer.unmount();
  });

  it('draws total segments with the current step distinct from done and upcoming', () => {
    const renderer = renderAt(1);
    const hosts = hostNodes(renderer);
    const row = hosts.find(
      (node) => node.props.importantForAccessibility === 'no-hide-descendants',
    )!;
    // Segments are the only painted views carrying the 3pt bar height.
    const segments = hosts.filter((node) => {
      if (!Array.isArray(node.props.style)) return false;
      return node.props.style.some(
        (s: unknown) =>
          typeof s === 'object' && s !== null && (s as { height?: unknown }).height === 3,
      );
    });
    expect(segments).toHaveLength(TOTAL);
    expect(row).toBeDefined();

    const painted = segments.map((node) => {
      const style = node.props.style as Array<Record<string, unknown>>;
      const merged: Record<string, unknown> = {};
      for (const part of style) {
        if (part && typeof part === 'object') Object.assign(merged, part);
      }
      return merged;
    });

    // Step 1 of 3: segment 0 complete (solid brand), segment 1 current
    // (brand, dimmed), segment 2 upcoming (neutral).
    expect(painted[0]).toMatchObject({ backgroundColor: COLORS.brand });
    expect(painted[0].opacity).toBeUndefined();
    expect(painted[1]).toMatchObject({ backgroundColor: COLORS.brand, opacity: 0.4 });
    expect(painted[2]).toMatchObject({ backgroundColor: COLORS.surfaceAlt });
    renderer.unmount();
  });
});