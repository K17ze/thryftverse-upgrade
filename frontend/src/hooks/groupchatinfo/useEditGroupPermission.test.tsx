import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ fetchSettings: vi.fn() }));
vi.mock('../../services/chatApi', () => ({ fetchGroupSettingsFromApi: api.fetchSettings }));

import { useEditGroupPermission } from './useEditGroupPermission';

describe('useEditGroupPermission', () => {
  beforeEach(() => api.fetchSettings.mockReset());

  it('separates a permission lookup failure from a server restriction and retries', async () => {
    api.fetchSettings.mockRejectedValueOnce(new Error('offline'));
    const result = { current: undefined as ReturnType<typeof useEditGroupPermission> | undefined };
    function Probe() {
      result.current = useEditGroupPermission(undefined, 'group-1', 'member-1');
      return null;
    }

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<Probe />);
      await Promise.resolve();
    });
    expect(result.current?.editPermission).toBe('error');
    expect(result.current?.canEditGroup).toBe(false);

    api.fetchSettings.mockResolvedValueOnce({ capabilities: { canEditGroupInfo: true } });
    await act(async () => {
      result.current?.retryPermissionCheck();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(api.fetchSettings).toHaveBeenCalledTimes(2);
    expect(result.current?.editPermission).toBe('allowed');
    expect(result.current?.canEditGroup).toBe(true);
    act(() => renderer.unmount());
  });

  it('keeps an actual server restriction distinct from a failed lookup', async () => {
    api.fetchSettings.mockResolvedValueOnce({ capabilities: { canEditGroupInfo: false } });
    const result = { current: undefined as ReturnType<typeof useEditGroupPermission> | undefined };
    function Probe() {
      result.current = useEditGroupPermission(undefined, 'group-2', 'member-2');
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<Probe />);
      await Promise.resolve();
    });
    expect(result.current?.editPermission).toBe('restricted');
    act(() => renderer.unmount());
  });
});
