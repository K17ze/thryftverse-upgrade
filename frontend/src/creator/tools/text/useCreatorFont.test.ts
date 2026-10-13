import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCreatorFont } from './useCreatorFont';

const fonts = vi.hoisted(() => ({ loaded: new Set<string>(), load: vi.fn() }));
vi.mock('expo-font', () => ({ isLoaded: (id: string) => fonts.loaded.has(id), loadAsync: fonts.load }));
vi.mock('../../../../modules/thryft-media-export/src/textFonts', () => ({ TEXT_FONT_MODULES: {
  first: () => 1, second: () => 2,
} }));
function mount(id: string) {
  const result = { current: null as ReturnType<typeof useCreatorFont> | null };
  function Harness({ font }: { font: string }) { result.current = useCreatorFont(font); return null; }
  let view: TestRenderer.ReactTestRenderer;
  act(() => { view = TestRenderer.create(React.createElement(Harness, { font: id })); });
  return { result, select: (font: string) => act(() => view.update(React.createElement(Harness, { font }))),
    unmount: () => act(() => view.unmount()) };
}

describe('font readiness', () => {
  beforeEach(() => { fonts.loaded.clear(); fonts.load.mockReset(); });
  it('does not render a newly selected face when an older load completes', async () => {
    let first: () => void = () => {}, second: () => void = () => {};
    fonts.load.mockImplementationOnce(() => new Promise<void>(r => { first = r; }))
      .mockImplementationOnce(() => new Promise<void>(r => { second = r; }));
    const hook = mount('first'); hook.select('second');
    await act(async () => { first(); await Promise.resolve(); });
    expect(hook.result.current!.ready).toBe(false);
    await act(async () => { second(); await Promise.resolve(); });
    expect(hook.result.current!.ready).toBe(true);
    hook.unmount();
  });
  it('reports load failure and retries without changing the selected face', async () => {
    fonts.load.mockRejectedValueOnce(new Error('Asset unavailable')).mockResolvedValueOnce(undefined);
    const hook = mount('first');
    await act(async () => { await Promise.resolve(); });
    expect(hook.result.current).toMatchObject({ ready: false, failed: true });
    await act(async () => { hook.result.current!.retry(); });
    expect(fonts.load.mock.calls.map(([request]) => request)).toEqual([{ first: 1 }, { first: 1 }]);
    expect(hook.result.current).toMatchObject({ ready: true, failed: false });
    hook.unmount();
  });
});
