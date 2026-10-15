import { beforeEach, describe, expect, it, vi } from 'vitest';
const platform = vi.hoisted(() => ({ os: 'android', supported: true }));
const request = vi.hoisted(() => vi.fn());
const persistSession = vi.hoisted(() => vi.fn());
const authenticate = vi.hoisted(() => vi.fn());
vi.mock('react-native', () => ({ Platform: { get OS() { return platform.os; } } }));
vi.mock('../lib/apiClient', () => ({ fetchJson: request, setAuthSession: persistSession }));
vi.mock('@simplewebauthn/browser', () => ({
  browserSupportsWebAuthn: () => platform.supported,
  startRegistration: vi.fn(), startAuthentication: authenticate,
}));
import { isPasskeySupported, registerPasskey, loginWithPasskey, stepUpWithPasskey } from '../services/passkeyApi';

describe('passkey credential adapter availability', () => {
  beforeEach(() => {
    platform.os = 'android'; platform.supported = true;
    request.mockReset(); persistSession.mockReset(); authenticate.mockReset();
  });
  it.each([registerPasskey, loginWithPasskey, stepUpWithPasskey])('rejects an unsupported native flow before requesting server challenges', async (operation) => {
    expect(isPasskeySupported()).toBe(false);
    await expect(operation()).rejects.toThrow('unavailable');
    expect(request).not.toHaveBeenCalled();
  });
  it('reports browser capability and fails closed when the browser lacks WebAuthn', () => {
    platform.os = 'web';
    expect(isPasskeySupported()).toBe(true);
    platform.supported = false;
    expect(isPasskeySupported()).toBe(false);
  });

  it('waits for API session persistence before reporting verified browser sign-in', async () => {
    platform.os = 'web';
    const user = { id: 'passkey-user', username: 'test', email: null, role: 'user', emailVerified: true, twoFactorEnabled: true };
    request.mockResolvedValueOnce({ ok: true, options: { challenge: 'challenge' } });
    authenticate.mockResolvedValue({ id: 'credential' });
    request.mockResolvedValueOnce({ ok: true, user, accessToken: 'test-access', refreshToken: 'test-refresh', accessTokenExpiresInSeconds: 900, refreshTokenExpiresAt: '2026-11-01T00:00:00.000Z' });
    let release!: () => void;
    persistSession.mockImplementation(() => new Promise<void>((resolve) => { release = resolve; }));
    let finished = false;
    const result = loginWithPasskey().then((value) => { finished = true; return value; });
    await vi.waitFor(() => expect(persistSession).toHaveBeenCalledOnce());
    expect(persistSession).toHaveBeenCalledWith({ accessToken: 'test-access', refreshToken: 'test-refresh', accessTokenExpiresInSeconds: 900, refreshTokenExpiresAt: '2026-11-01T00:00:00.000Z' });
    expect(finished).toBe(false);
    release();
    expect((await result).user.twoFactorEnabled).toBe(true);
  });

  it('does not report sign-in success when session persistence fails', async () => {
    platform.os = 'web';
    request.mockResolvedValueOnce({ ok: true, options: {} });
    authenticate.mockResolvedValue({ id: 'credential' });
    request.mockResolvedValueOnce({ ok: true, user: { id: 'user' }, accessToken: 'test-access', refreshToken: 'test-refresh' });
    persistSession.mockRejectedValue(new Error('Secure session unavailable'));
    await expect(loginWithPasskey()).rejects.toThrow('Secure session unavailable');
  });
});
