import { beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ values: new Map<string, string>() }));
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('expo-file-system/legacy', () => ({}));
// Exercise the installed SDK's real JS key validator. Only the native
// persistence binding is replaced; the wrapper/SDK round-trip is real.
vi.mock('../../node_modules/expo-secure-store/src/ExpoSecureStore', () => ({
  default: {
    WHEN_UNLOCKED: 0,
    getValueWithKeyAsync: async (key: string) => native.values.get(key) ?? null,
    setValueWithKeyAsync: async (value: string, key: string) => { native.values.set(key, value); },
    deleteValueWithKeyAsync: async (key: string) => { native.values.delete(key); },
  },
}));
vi.mock('expo-secure-store', async () => import('../../node_modules/expo-secure-store/src/SecureStore'));

import { secureStorage } from '../utils/security';

describe('secure-storage SDK key boundary', () => {
  beforeEach(() => native.values.clear());

  it.each(['age_verification_confirmed', 'auth-snapshot', '@thryftverse_ai_provider/openai/key'])(
    'round-trips and deletes the logical key %s through the SDK validator', async (key) => {
      await secureStorage.setItem(key, 'test value');
      expect(await secureStorage.getItem(key)).toBe('test value');
      await secureStorage.deleteItem(key);
      expect(await secureStorage.getItem(key)).toBeNull();
    },
  );

  it('keeps path, punctuation and supplementary Unicode namespaces distinct', async () => {
    const keys = ['provider/a', 'provider_a', 'provider.a', 'provider/😀', 'provider/😁'];
    for (const [index, key] of keys.entries()) await secureStorage.setItem(key, `value ${index}`);
    for (const [index, key] of keys.entries()) expect(await secureStorage.getItem(key)).toBe(`value ${index}`);
    expect(native.values.size).toBe(keys.length);
  });

  it('rejects an empty logical key without touching persistence', async () => {
    await expect(secureStorage.setItem('', 'test value')).rejects.toThrow();
    expect(native.values.size).toBe(0);
  });
});
