import { describe, expect, it } from 'vitest';

import {
  createCutoutOnboardingGate,
  CUTOUT_ONBOARDING_STORAGE_KEY,
  type CutoutOnboardingStorage,
} from './cutoutOnboarding';

function memoryStorage(
  initial: Record<string, string> = {},
  opts: { failReads?: boolean; failWrites?: boolean } = {},
): CutoutOnboardingStorage & { map: Map<string, string> } {
  const map = new Map(Object.entries(initial));
  return {
    map,
    async getItem(key: string) {
      if (opts.failReads) throw new Error('storage down');
      return map.get(key) ?? null;
    },
    async setItem(key: string, value: string) {
      if (opts.failWrites) throw new Error('storage down');
      map.set(key, value);
    },
  };
}

describe('cutoutOnboarding gate', () => {
  it('reports unseen before the first visit', async () => {
    const gate = createCutoutOnboardingGate(memoryStorage());
    await expect(gate.hasSeen()).resolves.toBe(false);
  });

  it('persists seen across a fresh gate instance', async () => {
    const storage = memoryStorage();
    const gate = createCutoutOnboardingGate(storage);
    await gate.markSeen();
    const reopened = createCutoutOnboardingGate(storage);
    await expect(reopened.hasSeen()).resolves.toBe(true);
  });

  it('uses the dedicated storage key', async () => {
    const storage = memoryStorage();
    await createCutoutOnboardingGate(storage).markSeen();
    expect(storage.map.has(CUTOUT_ONBOARDING_STORAGE_KEY)).toBe(true);
  });

  it('fails open on read errors so the tool is never gated by a broken store', async () => {
    const gate = createCutoutOnboardingGate(memoryStorage({}, { failReads: true }));
    await expect(gate.hasSeen()).resolves.toBe(true);
  });

  it('swallows write failures without throwing', async () => {
    const gate = createCutoutOnboardingGate(memoryStorage({}, { failWrites: true }));
    await expect(gate.markSeen()).resolves.toBeUndefined();
  });
});
