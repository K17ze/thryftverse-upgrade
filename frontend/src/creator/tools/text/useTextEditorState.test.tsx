import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { useTextEditorState } from './useTextEditorState';
import type { TextStyleConfig } from './textStylePresets';

vi.mock('react-native', () => ({
  Animated: { Value: class { setValue() {} } },
  TextInput: 'TextInput',
}));
vi.mock('../../../hooks/useHaptic', () => ({ useHaptic: () => ({ selection: vi.fn(), light: vi.fn() }) }));
vi.mock('../../../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('./FontRegistry', () => ({ getFontById: () => ({ weights: [400, 700], italicAvailable: true }) }));
vi.mock('../../color', () => ({
  useCreatorColorHistory: () => ({ recents: [], commitColor: vi.fn() }),
  toHexString: () => '#ffffff', BLACK: { r: 0, g: 0, b: 0, a: 1 }, WHITE: { r: 1, g: 1, b: 1, a: 1 },
  toRgbaString: () => 'rgba(255, 255, 255, 1)',
}));

describe('useTextEditorState open-session draft', () => {
  it('preserves edits when a parent supplies a new style object during the same open session', () => {
    const onConfirm = vi.fn();
    let state!: ReturnType<typeof useTextEditorState>;
    function Harness({ style }: { style: Partial<TextStyleConfig> }) {
      state = useTextEditorState({ visible: true, initialText: 'Original', initialStyle: style, onConfirm });
      return null;
    }

    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<Harness style={{ alignment: 'left' }} />); });
    act(() => state.setText('Unsaved caption'));
    act(() => tree.update(<Harness style={{ alignment: 'center' }} />));
    act(() => state.handleConfirm());

    expect(onConfirm).toHaveBeenCalledOnce();
    expect(onConfirm.mock.calls[0][0]).toBe('Unsaved caption');
    act(() => tree.unmount());
  });
});
