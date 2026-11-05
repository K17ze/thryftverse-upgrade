import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  generation: 1,
  storeGeneration: 1,
  session: { accessToken: 'access-old', refreshToken: 'refresh-old' } as Record<string, string> | null,
  fetchJson: vi.fn(),
  deactivatePush: vi.fn(async () => undefined),
  logout: vi.fn(),
}));

vi.mock('../lib/apiClient', () => ({
  ApiRequestError: class ApiRequestError extends Error {
    constructor(message: string, public status?: number) { super(message); }
  },
  clearAuthSession: vi.fn(async () => { state.generation += 1; state.session = null; }),
  fetchJson: state.fetchJson,
  getAuthSession: vi.fn(async () => state.session),
  getAuthSessionGeneration: vi.fn(() => state.generation),
  setAuthSession: vi.fn(async (session) => { state.generation += 1; state.session = session; }),
  setAuthSessionForGeneration: vi.fn(async (generation, session) => {
    if (generation !== state.generation) return false;
    state.session = session;
    return true;
  }),
}));
vi.mock('../lib/pushDevice', () => ({ deactivateCurrentPushDevice: state.deactivatePush }));
vi.mock('../store/useStore', () => ({
  getAuthStoreGeneration: () => state.storeGeneration,
  useStore: { getState: () => ({ isAuthenticated: true, logout: state.logout }) },
}));

import { logoutFromSession, restoreAuthSession } from '../services/authApi';
import { ApiRequestError } from '../lib/apiClient';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

describe('auth restore generation boundary', () => {
  beforeEach(() => {
    state.fetchJson.mockReset();
    state.deactivatePush.mockReset();
    state.logout.mockReset();
  });

  it('does not adopt or persist a restore response after a newer login', async () => {
    const response = deferred<{
      ok: true;
      user: { id: string; username: string; email: string | null; role: 'user'; emailVerified: boolean; twoFactorEnabled: boolean };
      accessToken: string;
      refreshToken: string;
      accessTokenExpiresInSeconds: number;
      refreshTokenExpiresAt: string;
    }>();
    state.generation = 1;
    state.session = { accessToken: 'access-old', refreshToken: 'refresh-old' };
    state.fetchJson.mockReturnValue(response.promise);

    const restoring = restoreAuthSession();
    await vi.waitFor(() => expect(state.fetchJson).toHaveBeenCalledOnce());

    state.generation = 2;
    state.session = { accessToken: 'access-new', refreshToken: 'refresh-new' };
    response.resolve({
      ok: true,
      user: { id: 'old-user', username: 'old-user', email: null, role: 'user', emailVerified: true, twoFactorEnabled: false },
      accessToken: 'access-old-refreshed',
      refreshToken: 'refresh-old-refreshed',
      accessTokenExpiresInSeconds: 3600,
      refreshTokenExpiresAt: '2027-01-01T00:00:00.000Z',
    });

    await expect(restoring).resolves.toBeNull();
    expect(state.session).toEqual({ accessToken: 'access-new', refreshToken: 'refresh-new' });
  });

  it('does not clear a newer login when an old logout request finishes late', async () => {
    const response = deferred<{ ok: true }>();
    state.generation = 1;
    state.session = { accessToken: 'access-old', refreshToken: 'refresh-old' };
    state.fetchJson.mockReturnValue(response.promise);

    const loggingOut = logoutFromSession();
    await vi.waitFor(() => expect(state.fetchJson).toHaveBeenCalledOnce());

    state.generation = 2;
    state.session = { accessToken: 'access-new', refreshToken: 'refresh-new' };
    response.resolve({ ok: true });
    await loggingOut;

    expect(state.session).toEqual({ accessToken: 'access-new', refreshToken: 'refresh-new' });
  });

  it('logs out the restored store identity once when refresh is rejected', async () => {
    state.generation = 4;
    state.storeGeneration = 7;
    state.session = { accessToken: 'access-old', refreshToken: 'refresh-old' };
    state.fetchJson.mockRejectedValue(new ApiRequestError('expired', 401));

    await expect(restoreAuthSession()).resolves.toBeNull();
    expect(state.session).toBeNull();
    expect(state.logout).toHaveBeenCalledOnce();
  });
});
