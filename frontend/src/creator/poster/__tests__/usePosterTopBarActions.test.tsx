import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));

import { usePosterTopBarActions } from '../usePosterTopBarActions';

function renderHook(saveDraft: () => Promise<void>) {
  const actions = { current: null as ReturnType<typeof usePosterTopBarActions> | null };
  function Probe() {
    actions.current = usePosterTopBarActions({
      isDirty: true,
      navigation: { goBack: vi.fn() } as never,
      saveDraft,
      canUndo: false,
      canRedo: false,
      undo: vi.fn(),
      redo: vi.fn(),
      haptic: { medium: vi.fn(), light: vi.fn(), selection: vi.fn() } as never,
      show: vi.fn(),
      videoPlayerRef: { current: null },
      setSelectedClipId: vi.fn(),
      setSelectedOverlayId: vi.fn(),
    });
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<Probe />); });
  return { actions, unmount: () => act(() => renderer.unmount()) };
}

describe('usePosterTopBarActions quick save', () => {
  it('blocks same-turn duplicate saves and releases the guard after failure', async () => {
    let rejectSave!: (reason: Error) => void;
    const saveDraft = vi.fn(() => new Promise<void>((_resolve, reject) => { rejectSave = reject; }));
    const hook = renderHook(saveDraft);
    let first!: Promise<void>;
    let second!: Promise<void>;

    act(() => {
      first = hook.actions.current!.handleQuickSaveDraft();
      second = hook.actions.current!.handleQuickSaveDraft();
    });
    expect(saveDraft).toHaveBeenCalledTimes(1);

    await act(async () => {
      rejectSave(new Error('storage failed'));
      await Promise.all([first, second]);
    });
    expect(hook.actions.current!.isQuickSaving).toBe(false);

    saveDraft.mockResolvedValueOnce();
    await act(async () => { await hook.actions.current!.handleQuickSaveDraft(); });
    expect(saveDraft).toHaveBeenCalledTimes(2);
    hook.unmount();
  });
});
