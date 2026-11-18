import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ Platform: { OS: 'android' }, I18nManager: { isRTL: false, forceRTL: () => {} } }));
vi.mock('expo-file-system/legacy', () => ({}));

describe('recovery queue initialization', () => {
  it('shares one queue when startup flushes overlap', async () => {
    vi.resetModules();
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => { release = resolve; });
    const storeCreated = vi.fn();
    const journalCreated = vi.fn();
    vi.doMock('./ProjectStore', async () => {
      await blocked;
      return { ProjectStore: class {
        constructor() { storeCreated(); }
        getBaseDir() { return 'file:///drafts/'; }
      } };
    });
    vi.doMock('./CrashJournal', () => ({ CrashJournal: class {
      constructor() { journalCreated(); }
      async begin() {}
      async commit() {}
    } }));

    try {
      const { CreatorDraftService } = await import('./drafts');
      const first = CreatorDraftService.flushPendingRecoveryWrites();
      const second = CreatorDraftService.flushPendingRecoveryWrites();
      release();
      await Promise.all([first, second]);
      expect(storeCreated).toHaveBeenCalledTimes(1);
      expect(journalCreated).toHaveBeenCalledTimes(1);
    } finally {
      vi.doUnmock('./ProjectStore');
      vi.doUnmock('./CrashJournal');
      vi.resetModules();
    }
  });
});
