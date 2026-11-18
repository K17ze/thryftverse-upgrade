/**
 * CameraReviewOverlay — the quick-review handoff.
 *
 * What this guards: a confirm tap hands the capture to the host, so the
 * preview verbs must go inert the moment the handoff fires — a second
 * tap during the navigation transition used to re-deliver the same
 * capture (double onCaptureBatch). Retake stays live as the only way
 * back, and a new capture must re-arm the verbs.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

// Extend the shared RN surface with Image rather than replacing it.
vi.mock('react-native', async () => {
  const React = await import('react');
  const surface = await import('../../../__tests__/reactNativeTestSurface');
  const createMock = (name: string) =>
    React.forwardRef<unknown, Record<string, unknown>>((props, ref) =>
      React.createElement(name, { ref, ...props }));
  return { ...surface, Image: createMock('Image') };
});

const colors = {
  textPrimary: '#111111', textSecondary: '#666666', textMuted: '#999999',
  brand: '#2D68FF', danger: '#FF3B30',
  background: '#FFFFFF', surface: '#FFFFFF', border: '#E5E5E5',
  scrimTextPrimary: '#FFFFFF', scrimTextSecondary: 'rgba(255,255,255,0.72)',
  scrimTextTertiary: 'rgba(255,255,255,0.5)',
  mediaOverlayScrim: 'rgba(0,0,0,0.45)', shadow: '#000000',
};
// The overlay's verbs are AnimatedPressable controls, whose press primitive reads the app
// accessibility preferences through `useReducedMotion`. This file measures the handoff — which
// press delivers which intent — so the motion preference is stubbed to the reduced branch, the
// treatment `creator/shared/sheetBehaviour.test.tsx:83` and `creator/tools/text/InlineTextEditor.test.tsx:41`
// give their own surfaces.
vi.mock('../../../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('../../../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors, isDark: false }),
}));
vi.mock('../../../context/ToastContext', () => ({
  useToast: () => ({ show: vi.fn() }),
}));
vi.mock('../../../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: vi.fn(), medium: vi.fn(), selection: vi.fn(),
  }),
}));
vi.mock('../../../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));
vi.mock('expo-media-library/legacy', () => ({
  requestPermissionsAsync: vi.fn(async () => ({ granted: true })),
  saveToLibraryAsync: vi.fn(async () => undefined),
}));
vi.mock('../../../components/compat/Video', () => ({
  Video: () => null,
  ResizeMode: { COVER: 'cover', CONTAIN: 'contain' },
}));
// The graded-capture overlay pulls @shopify/react-native-skia into the
// module graph — outside this suite's overlay-behaviour scope.
vi.mock('../camera/GradedReviewImage', () => ({ GradedReviewImage: () => null }));

// Real i18n — the assertions below pin the real 'creator.capture.*'
// strings ('Send', 'Use', 'Retake photo'), so a missing key fails here.
import '../../../i18n/i18n';
import { CameraReviewOverlay } from './CameraReviewOverlay';

const insets = { top: 44, bottom: 34, left: 0, right: 0 };

const isControl = (n: TestRenderer.ReactTestInstance) =>
  typeof n.props?.accessibilityLabel === 'string' && typeof n.props?.onPress === 'function';
const cells = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findAll(isControl).filter((n) => {
    let p = n.parent;
    while (p) { if (isControl(p)) return false; p = p.parent; }
    return true;
  });
const byLabel = (tree: TestRenderer.ReactTestRenderer, label: string) =>
  cells(tree).filter((n) => n.props.accessibilityLabel === label);
const press = (tree: TestRenderer.ReactTestRenderer, label: string) => {
  const [control] = byLabel(tree, label);
  expect(control, label).toBeTruthy();
  act(() => control.props.onPress());
};

function renderOverlay(props: Partial<Parameters<typeof CameraReviewOverlay>[0]> = {}) {
  const onRetake = vi.fn();
  const onConfirm = vi.fn();
  let tree: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <CameraReviewOverlay
        uri="file:///shot.jpg"
        kind="image"
        animatedStyle={{}}
        insets={insets}
        isVisualSearch={false}
        composerActions
        onRetake={onRetake}
        onConfirm={onConfirm}
        {...props}
      />,
    );
  });
  return { tree: tree!, onRetake, onConfirm };
}

describe('CameraReviewOverlay handoff', () => {
  it('delivers the confirm intent once, then the preview verbs go inert while Retake stays live', () => {
    const { tree, onRetake, onConfirm } = renderOverlay();
    press(tree, 'Send');
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith('send');

    // The handed-off verbs are disabled — the capture was delivered.
    for (const label of ['Send', 'Use', 'Tap to add a caption']) {
      const [control] = byLabel(tree, label);
      expect(control.props.disabled, label).toBe(true);
      expect(control.props.accessibilityState).toMatchObject({ disabled: true });
    }
    // Even a direct second invocation cannot re-deliver the handoff.
    act(() => byLabel(tree, 'Send')[0].props.onPress());
    expect(onConfirm).toHaveBeenCalledTimes(1);

    press(tree, 'Retake photo');
    expect(onRetake).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
  });

  it('a new capture re-arms the verbs', () => {
    const { tree, onConfirm } = renderOverlay();
    press(tree, 'Send');
    expect(onConfirm).toHaveBeenCalledTimes(1);
    act(() => {
      tree.update(
        <CameraReviewOverlay
          uri="file:///next.jpg"
          kind="image"
          animatedStyle={{}}
          insets={insets}
          isVisualSearch={false}
          composerActions
          onRetake={vi.fn()}
          onConfirm={onConfirm}
        />,
      );
    });
    const [useBtn] = byLabel(tree, 'Use');
    expect(useBtn.props.disabled).toBeFalsy();
    press(tree, 'Use');
    expect(onConfirm).toHaveBeenCalledTimes(2);
    expect(onConfirm).toHaveBeenLastCalledWith('edit');
    act(() => tree.unmount());
  });

  it('the minimal chrome delivers a single Use handoff when no composer verbs are offered', () => {
    const { tree, onConfirm } = renderOverlay({ composerActions: false });
    expect(byLabel(tree, 'Send')).toHaveLength(0);
    press(tree, 'Use');
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith('edit');
    act(() => tree.unmount());
  });
});
