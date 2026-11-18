/**
 * ErrorStateView contract: the actions offered are the FSM's own verdict.
 * `canRetry`/`canSaveDraft` come from the error state itself — a
 * draft-save failure offers neither publish-retry nor another doomed
 * save, only the way back to review. Rendering a fixed pair of buttons
 * would offer actions the state machine says are meaningless.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));

// AnimatedPressable is the creator-surface press primitive; capture its props
// instead of rendering — the assertions are about which actions exist
// and what they announce, not pixels.
const animatedProps: Array<Record<string, unknown>> = [];
vi.mock('../../../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) => {
    animatedProps.push(props);
    return null;
  },
}));

vi.mock('../../../components/common/AppIcon', () => ({
  AppIcon: () => null,
}));

import { ErrorStateView } from '../CreatorPublishStates';
import type { ThemeColors } from '../../../theme/ThemeContext';

const colors = {
  textPrimary: '#111',
  textSecondary: '#555',
  textMuted: '#999',
  brand: '#00f',
  danger: '#f00',
  dangerText: '#f00',
  border: '#ddd',
} as unknown as ThemeColors;

function render(over: Partial<Parameters<typeof ErrorStateView>[0]> = {}) {
  animatedProps.length = 0;
  const onRetry = vi.fn();
  const onSaveDraft = vi.fn();
  const onBack = vi.fn();
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <ErrorStateView
        colors={colors}
        reduceMotion
        errorMessage="boom"
        canRetry={false}
        canSaveDraft={false}
        onRetry={onRetry}
        onSaveDraft={onSaveDraft}
        onBack={onBack}
        {...over}
      />,
    );
  });
  return { renderer, onRetry, onSaveDraft, onBack };
}

const labelsOf = (props: Array<Record<string, unknown>>) =>
  props.map((p) => p.accessibilityLabel);

describe('ErrorStateView — capability-honest actions', () => {
  it('offers retry and save-draft when the FSM allows both', () => {
    const { renderer } = render({ canRetry: true, canSaveDraft: true });
    expect(labelsOf(animatedProps)).toEqual(
      expect.arrayContaining(['publish.retryPublish', 'publish.saveAsDraft']),
    );
    expect(labelsOf(animatedProps)).not.toContain('publish.backToReview');
    act(() => renderer.unmount());
  });

  it('offers ONLY back-to-review when neither action is valid', () => {
    // The draft_save failure shape: retry would re-run the wrong
    // pipeline and save-draft just failed — the honest recovery is
    // returning to review.
    const { renderer, onBack } = render({ canRetry: false, canSaveDraft: false });
    expect(labelsOf(animatedProps)).toEqual(['publish.backToReview']);
    const back = animatedProps[0];
    expect(back.accessibilityHint).toBe('publish.backToReviewHint');
    (back.onPress as () => void)();
    expect(onBack).toHaveBeenCalledTimes(1);
    act(() => renderer.unmount());
  });

  it('offers retry alone when only retry is valid', () => {
    const { renderer } = render({ canRetry: true, canSaveDraft: false });
    expect(labelsOf(animatedProps)).toEqual(['publish.retryPublish']);
    act(() => renderer.unmount());
  });

  it('announces the error region politely for screen readers', () => {
    const { renderer } = render();
    const region = renderer.root.find(
      (node) => node.props?.accessibilityLiveRegion === 'polite',
    );
    expect(region).toBeTruthy();
    act(() => renderer.unmount());
  });
});
