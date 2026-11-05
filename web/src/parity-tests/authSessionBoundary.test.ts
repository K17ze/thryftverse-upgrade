import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearAuthSession, fetchJson, getAuthSession, SESSION_EXPIRED_EVENT, setAuthSession } from '@/lib/api/http';
import { fetchMe, logout } from '@/lib/api/services/auth';

const session = (owner: string) => ({ accessToken: `access-${owner}`, refreshToken: `refresh-${owner}`, userId: owner });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
afterEach(async () => { await clearAuthSession(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('browser session boundary across delayed network results', () => {
  it('does not deduplicate a new account GET into the old account response', async () => {
    vi.stubEnv('NEXT_PUBLIC_API_BASE_URL', 'http://127.0.0.1:4400');
    const old = deferred<Response>();
    const fetch = vi.fn().mockReturnValueOnce(old.promise).mockResolvedValueOnce(json({ owner: 'b' }));
    vi.stubGlobal('fetch', fetch);
    await setAuthSession(session('a'));
    const stale = fetchJson('/boundary/shared-url', undefined, { maxRetries: 0 });
    const rejected = expect(stale).rejects.toMatchObject({ details: { code: 'SESSION_SUPERSEDED' } });
    await setAuthSession(session('b'));
    await expect(fetchJson('/boundary/shared-url', undefined, { maxRetries: 0 })).resolves.toEqual({ owner: 'b' });
    old.resolve(json({ owner: 'a' }));
    await rejected;
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('cannot resurrect a logged-out session when token refresh completes late', async () => {
    vi.stubEnv('NEXT_PUBLIC_API_BASE_URL', 'http://127.0.0.1:4400');
    const refresh = deferred<Response>(), started = deferred<void>();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({}, 401)).mockImplementationOnce(() => { started.resolve(); return refresh.promise; }));
    await setAuthSession(session('a'));
    const stale = fetchJson('/boundary/refresh', undefined, { maxRetries: 0 });
    const rejected = expect(stale).rejects.toMatchObject({ details: { code: 'SESSION_SUPERSEDED' } });
    await started.promise;
    await clearAuthSession();
    refresh.resolve(json({ ok: true, accessToken: 'old-rotated', refreshToken: 'old-successor' }));
    await rejected;
    expect(await getAuthSession()).toBeNull();
  });

  it('drops a delayed profile rather than restoring its captured credentials', async () => {
    vi.stubEnv('NEXT_PUBLIC_API_BASE_URL', 'http://127.0.0.1:4400');
    const response = deferred<Response>(), started = deferred<void>();
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => { started.resolve(); return response.promise; }));
    await setAuthSession({ accessToken: 'legacy-a', refreshToken: 'legacy-a' });
    const stale = fetchMe();
    const rejected = expect(stale).rejects.toMatchObject({ details: { code: 'SESSION_SUPERSEDED' } });
    await started.promise;
    await setAuthSession(session('b'));
    response.resolve(json({ ok: true, user: { id: 'a', username: 'account-a' } }));
    await rejected;
    expect(await getAuthSession()).toEqual(session('b'));
  });

  it('does not clear a new login when an earlier logout request finishes', async () => {
    vi.stubEnv('NEXT_PUBLIC_API_BASE_URL', 'http://127.0.0.1:4400');
    const response = deferred<Response>(), started = deferred<void>();
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => { started.resolve(); return response.promise; }));
    await setAuthSession(session('a'));
    const pending = logout();
    await started.promise;
    await setAuthSession(session('b'));
    response.resolve(json({ ok: true }));
    await pending;
    expect(await getAuthSession()).toEqual(session('b'));
  });

  it('preserves the account id while rotating tokens within the same session', async () => {
    vi.stubEnv('NEXT_PUBLIC_API_BASE_URL', 'http://127.0.0.1:4400');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({}, 401)).mockResolvedValueOnce(json({ ok: true, accessToken: 'new-access', refreshToken: 'new-refresh' })).mockResolvedValueOnce(json({ ok: true })));
    await setAuthSession(session('a'));
    await expect(fetchJson('/boundary/normal-refresh', undefined, { maxRetries: 0 })).resolves.toEqual({ ok: true });
    expect(await getAuthSession()).toMatchObject({ userId: 'a', accessToken: 'new-access', refreshToken: 'new-refresh' });
  });

  it('notifies the identity provider when preflight detects an expired refresh token', async () => {
    vi.stubEnv('NEXT_PUBLIC_API_BASE_URL', 'http://127.0.0.1:4400');
    const target = new EventTarget();
    vi.stubGlobal('window', Object.assign(target, { localStorage: { removeItem() {}, setItem() {}, getItem() { return null; } } }));
    const expired = vi.fn();
    target.addEventListener(SESSION_EXPIRED_EVENT, expired);
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await setAuthSession({ ...session('a'), refreshTokenExpiresAt: '2000-01-01T00:00:00Z' });
    await expect(fetchJson('/boundary/expired')).rejects.toMatchObject({ details: { code: 'SESSION_SUPERSEDED' } });
    expect(expired).toHaveBeenCalledTimes(1);
    expect(await getAuthSession()).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});
