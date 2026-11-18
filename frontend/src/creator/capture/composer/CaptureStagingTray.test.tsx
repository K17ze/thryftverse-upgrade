/**
 * CaptureStagingTray — the multi-snap staging tray.
 *
 * What this guards: Snap's timeline grammar keeps segment selection and
 * segment removal as separate actions (TimelineActionHandling splits
 * onRemoveSegment from the segment tap). The tray must never delete on a
 * thumb tap — the × badge on the armed thumb is the only remove path —
 * and a selection must not outlive its capture.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

// The shared RN surface has no Image — extend it rather than replacing it
// so Pressable/ScrollView behave identically to every other suite.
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
  surface: '#FFFFFF', border: '#E5E5E5',
  scrimTextPrimary: '#FFFFFF', scrimTextSecondary: 'rgba(255,255,255,0.72)',
  scrimTextTertiary: 'rgba(255,255,255,0.5)',
  mediaOverlayScrim: 'rgba(0,0,0,0.45)', shadow: '#000000',
};
// The tray's thumbs are AnimatedPressable controls, whose press primitive reads the app
// accessibility preferences through `useReducedMotion`. This file measures selection and
// removal, not motion, so the preference is stubbed to the reduced branch — the treatment
// `creator/shared/sheetBehaviour.test.tsx:83` gives its sheet.
vi.mock('../../../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('../../../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors, isDark: false }),
}));

// Real i18n — the assertions below pin the real 'creator.capture.*'
// strings ('Frame 1 of 3', 'Remove frame 2'), so a missing key fails here.
import '../../../i18n/i18n';
import { CaptureStagingTray, nextTraySelection, resolveTraySelection } from './CaptureStagingTray';
import type { CreatorInitialMedia } from '../../../navigation/types';

const cap = (id: string, kind: 'image' | 'video' = 'image'): CreatorInitialMedia => ({
  id, uri: `file:///${id}.jpg`, kind });

/** Outermost pressable controls — composite + host match the predicate
 *  twice, so keep only the topmost handle per ancestor chain. */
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

function renderTray(captures = [cap('c1'), cap('c2'), cap('c3')]) {
  const onRemoveCapture = vi.fn();
  const onDone = vi.fn();
  let tree: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <CaptureStagingTray captures={captures} top={100} onRemoveCapture={onRemoveCapture} onDone={onDone} />,
    );
  });
  return { tree: tree!, onRemoveCapture, onDone };
}

describe('tray selection grammar', () => {
  it('nextTraySelection arms a tapped thumb, disarms on repeat, moves between thumbs', () => {
    expect(nextTraySelection(null, 'c1')).toBe('c1');
    expect(nextTraySelection('c1', 'c1')).toBeNull();
    expect(nextTraySelection('c1', 'c2')).toBe('c2');
  });

  it('resolveTraySelection drops a selection whose capture is gone', () => {
    const captures = [cap('c1'), cap('c2')];
    expect(resolveTraySelection(captures, 'c2')).toBe('c2');
    expect(resolveTraySelection(captures, 'c3')).toBeNull();
    expect(resolveTraySelection(captures, null)).toBeNull();
    expect(resolveTraySelection([], 'c1')).toBeNull();
  });
});

describe('CaptureStagingTray', () => {
  it('a thumb tap selects — it never deletes — and only the × badge removes', () => {
    const { tree, onRemoveCapture } = renderTray();
    // Order badges + Done are visible; no remove control exists until armed.
    for (const label of ['Frame 1 of 3', 'Frame 2 of 3', 'Frame 3 of 3', 'Done, 3 captures selected']) {
      expect(byLabel(tree, label).length, label).toBe(1);
    }
    expect(byLabel(tree, 'Remove frame 2')).toHaveLength(0);

    press(tree, 'Frame 2 of 3');
    expect(onRemoveCapture).not.toHaveBeenCalled();
    const [remove2] = byLabel(tree, 'Remove frame 2');
    expect(remove2).toBeTruthy();
    expect(remove2.props.accessibilityHint).toBe('Removes this capture from the batch');
    expect(byLabel(tree, 'Frame 2 of 3')[0].props.accessibilityState).toMatchObject({ selected: true });

    act(() => remove2.props.onPress());
    expect(onRemoveCapture).toHaveBeenCalledTimes(1);
    expect(onRemoveCapture).toHaveBeenCalledWith('c2');
    act(() => tree.unmount());
  });

  it('selection moves between thumbs and disarms on a second tap', () => {
    const { tree, onRemoveCapture } = renderTray();
    press(tree, 'Frame 1 of 3');
    press(tree, 'Frame 3 of 3');
    expect(byLabel(tree, 'Remove frame 1')).toHaveLength(0);
    expect(byLabel(tree, 'Remove frame 3')).toHaveLength(1);

    press(tree, 'Frame 3 of 3');
    expect(byLabel(tree, 'Remove frame 3')).toHaveLength(0);
    expect(onRemoveCapture).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  it('drops the armed state when its capture leaves the tray', () => {
    const captures = [cap('c1'), cap('c2', 'video'), cap('c3')];
    const onRemoveCapture = vi.fn();
    let tree: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(
        <CaptureStagingTray captures={captures} top={100} onRemoveCapture={onRemoveCapture} onDone={vi.fn()} />,
      );
    });
    press(tree!, 'Frame 2 of 3');
    expect(byLabel(tree!, 'Remove frame 2')).toHaveLength(1);
    // Parent applies the removal — the armed badge must not linger on a
    // different frame that slid into the slot.
    act(() => {
      tree!.update(
        <CaptureStagingTray captures={[cap('c1'), cap('c3')]} top={100} onRemoveCapture={onRemoveCapture} onDone={vi.fn()} />,
      );
    });
    expect(byLabel(tree!, 'Remove frame 1')).toHaveLength(0);
    expect(byLabel(tree!, 'Remove frame 2')).toHaveLength(0);
    act(() => tree!.unmount());
  });
});
