import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAccountScope } from '../../../lib/accountScope';
import { useUploadReconcile } from './useUploadReconcile';

const mocks = vi.hoisted(() => ({
  reconcile: vi.fn(),
  show: vi.fn(),
}));

vi.mock('../upload/useUploadManager', () => ({
  getSharedManager: () => ({ reconcileOnStartup: mocks.reconcile }),
}));
vi.mock('../../../context/ToastContext', () => ({
  useToast: () => ({ show: mocks.show }),
}));
vi.mock('../../../i18n/i18n', () => ({
  namespaceT: () => () => 'Uploads resumed',
}));

function Probe() {
  useUploadReconcile();
  return null;
}

describe('creator upload recovery notice', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setAccountScope('owner-a');
  });
  afterEach(() => setAccountScope(null));

  it('does not show an earlier account’s recovery after an account switch', async () => {
    let finish!: (result: { resumedCount: number }) => void;
    mocks.reconcile.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<Probe />); });
    act(() => setAccountScope('owner-b'));
    await act(async () => { finish({ resumedCount: 2 }); });
    expect(mocks.show).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  it('reports recovered uploads while the original account is active', async () => {
    mocks.reconcile.mockResolvedValue({ resumedCount: 1 });
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<Probe />); });
    expect(mocks.show).toHaveBeenCalledWith('Uploads resumed', 'info');
    act(() => tree.unmount());
  });
});
