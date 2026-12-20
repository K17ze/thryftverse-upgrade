/**
 * The TOTP backup codes' client vocabulary — the two pieces the UI now owns
 * beyond the one-time display that already existed:
 *
 *   shareTwoFactorRecoveryCodes — the established file grammar
 *   (cache directory → UTF-8 write → share sheet with failOnCancel: false,
 *   the Co-Own statements / wallet ledger pattern). The file content states
 *   the one-use truth, so an artifact re-opened later still knows what it is.
 *
 *   regenerateTwoFactorRecoveryCodes — the wire to the new backend endpoint
 *   (POST /auth/2fa/recovery-codes/regenerate). Same proof grammar as
 *   disable; refuses locally when no proof is offered; a failure-shaped
 *   payload throws instead of resolving with fabricated codes.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fileSystem = vi.hoisted(() => ({
  cacheDirectory: 'file:///cache/' as string | null,
  writeAsStringAsync: vi.fn(
    async (_path: string, _content: string, _options: { encoding?: string }) => undefined,
  ),
  EncodingType: { UTF8: 'utf8' },
}));
vi.mock('expo-file-system/legacy', () => fileSystem);

const share = vi.hoisted(() => ({
  open: vi.fn(async (_props: Record<string, unknown>) => undefined),
}));
vi.mock('react-native-share', () => ({ default: share, __esModule: true }));

const apiClient = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock('../lib/apiClient', () => apiClient);

import { shareTwoFactorRecoveryCodes, twoFactorRecoveryFilename } from '../services/twoFactorRecoveryExport';
import { regenerateTwoFactorRecoveryCodes } from '../services/authApi';

const CODES = ['ABCD-EFGH-IJKL-MNOP', 'QRST-UVWX-YZ01-2345'];

describe('shareTwoFactorRecoveryCodes — the established file grammar', () => {
  beforeEach(() => {
    fileSystem.cacheDirectory = 'file:///cache/';
    fileSystem.writeAsStringAsync.mockClear();
    share.open.mockClear();
  });

  it('writes the codes as UTF-8 into the cache directory and opens the share sheet', async () => {
    await shareTwoFactorRecoveryCodes(CODES);

    expect(fileSystem.writeAsStringAsync).toHaveBeenCalledOnce();
    const [path, content, options] = fileSystem.writeAsStringAsync.mock.calls[0];
    expect(path).toBe(`file:///cache/${twoFactorRecoveryFilename()}`);
    expect(options.encoding).toBe('utf8');
    for (const code of CODES) expect(content).toContain(code);
    // The one-use truth travels with the file.
    expect(content.toLowerCase()).toContain('once');

    expect(share.open).toHaveBeenCalledOnce();
    const shareProps = share.open.mock.calls[0][0];
    expect(shareProps.url).toBe(path);
    expect(shareProps.failOnCancel).toBe(false);
    expect(shareProps.filename).toBe(twoFactorRecoveryFilename());
  });

  it('refuses an empty set — nothing to export is an error, not a silent no-op', async () => {
    await expect(shareTwoFactorRecoveryCodes([])).rejects.toThrow();
    expect(fileSystem.writeAsStringAsync).not.toHaveBeenCalled();
  });

  it('refuses honestly when device file storage is unavailable', async () => {
    fileSystem.cacheDirectory = null;
    await expect(shareTwoFactorRecoveryCodes(CODES)).rejects.toThrow(/storage is unavailable/i);
    expect(share.open).not.toHaveBeenCalled();
  });
});

describe('regenerateTwoFactorRecoveryCodes — the wire to the new endpoint', () => {
  beforeEach(() => {
    apiClient.fetchJson.mockReset();
  });

  it('posts the proof to /auth/2fa/recovery-codes/regenerate and returns the one-time codes', async () => {
    apiClient.fetchJson.mockResolvedValue({ ok: true, message: 'Recovery codes regenerated', recoveryCodes: CODES });

    const result = await regenerateTwoFactorRecoveryCodes({ recoveryCode: 'old-old-old-old' });

    expect(result.recoveryCodes).toEqual(CODES);
    expect(apiClient.fetchJson).toHaveBeenCalledOnce();
    const [url, init] = apiClient.fetchJson.mock.calls[0] as unknown as [string, { method: string; body: string }];
    expect(url).toBe('/auth/2fa/recovery-codes/regenerate');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ recoveryCode: 'old-old-old-old' });
  });

  it('accepts an authenticator code proof with the same grammar', async () => {
    apiClient.fetchJson.mockResolvedValue({ ok: true, message: 'ok', recoveryCodes: CODES });
    await regenerateTwoFactorRecoveryCodes({ code: '123456' });
    const [, init] = apiClient.fetchJson.mock.calls[0] as unknown as [string, { body: string }];
    expect(JSON.parse(init.body)).toEqual({ code: '123456' });
  });

  it('refuses locally when no proof is offered — session possession is not proof', async () => {
    await expect(regenerateTwoFactorRecoveryCodes({})).rejects.toThrow();
    expect(apiClient.fetchJson).not.toHaveBeenCalled();
  });

  it('throws on a failure-shaped payload — no fabricated codes', async () => {
    apiClient.fetchJson.mockResolvedValue({ ok: false, error: 'Recovery code is invalid or already used' });
    await expect(regenerateTwoFactorRecoveryCodes({ recoveryCode: 'nope' })).rejects.toThrow();
  });
});