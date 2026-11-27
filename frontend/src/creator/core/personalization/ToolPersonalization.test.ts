import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ToolPersonalization } from './ToolPersonalization';

const mockStorage = vi.hoisted(() => {
  const store = new Map<string, string>();
  return {
    getItem: vi.fn(async (key: string) => store.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
    clear: () => store.clear(),
  };
});

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: mockStorage,
}));

describe('ToolPersonalization', () => {
  const TEST_KEY = 'test.shortcuts';

  beforeEach(() => {
    mockStorage.clear();
    mockStorage.getItem.mockClear();
    mockStorage.setItem.mockClear();
  });

  it('should load empty data initially', async () => {
    const store = new ToolPersonalization(TEST_KEY);
    const initialData = await store.loadData();
    expect(initialData.pinned).toEqual([]);
    expect(initialData.recent).toEqual([]);
    expect(initialData.maxPinned).toBeGreaterThan(0);
    expect(initialData.maxRecent).toBeGreaterThan(0);
  });

  it('should handle concurrent pinning and recent tracking across instances', async () => {
    const storeA = new ToolPersonalization(TEST_KEY);
    const storeB = new ToolPersonalization(TEST_KEY);

    await Promise.all([
      storeA.setToolPinned('tool-alpha', true),
      storeA.setToolPinned('tool-beta', true),
      storeB.setToolPinned('tool-gamma', true),
      storeB.recordToolUse('tool-delta'),
    ]);

    const finalData = await storeA.loadData();
    const pinnedIds = finalData.pinned.map((item) => item.toolId);
    expect(pinnedIds).toContain('tool-alpha');
    expect(pinnedIds).toContain('tool-beta');
    expect(pinnedIds).toContain('tool-gamma');

    const recentHasDelta = finalData.recent.some((item) => item.toolId === 'tool-delta');
    expect(recentHasDelta).toBe(true);
  });

  it('should reject when exceeding max pinned limit and allow replacement', async () => {
    const store = new ToolPersonalization(TEST_KEY);
    await store.setToolPinned('first', true);
    await store.setToolPinned('second', true);
    await store.setToolPinned('third', true);
    await store.setToolPinned('fourth', true);

    await expect(store.setToolPinned('fifth', true)).rejects.toThrow();

    const dataBeforeUnpin = await store.loadData();
    expect(dataBeforeUnpin.pinned.map((item) => item.toolId)).not.toContain('fifth');

    await store.setToolPinned('first', false);
    await store.setToolPinned('fifth', true);

    const finalData = await store.loadData();
    const pinnedIds = finalData.pinned.map((item) => item.toolId);
    expect(pinnedIds).not.toContain('first');
    expect(pinnedIds).toContain('fifth');
  });

  it('should handle storage write failure gracefully and recover on next write', async () => {
    const store = new ToolPersonalization(TEST_KEY);
    await store.setToolPinned('initial-pin', true);

    vi.mocked(mockStorage.setItem).mockRejectedValueOnce(new Error('Write failed'));

    await expect(store.setToolPinned('failed-pin', true)).rejects.toThrow();

    const dataAfterFailure = await store.loadData();
    const pinnedIdsAfterFailure = dataAfterFailure.pinned.map((item) => item.toolId);
    expect(pinnedIdsAfterFailure).not.toContain('failed-pin');
    expect(pinnedIdsAfterFailure).toContain('initial-pin');

    await store.setToolPinned('recovery-pin', true);
    const finalData = await store.loadData();
    const finalPinnedIds = finalData.pinned.map((item) => item.toolId);
    expect(finalPinnedIds).toContain('recovery-pin');
  });

  it('should handle storage read failure during pin operation without corrupting existing data', async () => {
    const store = new ToolPersonalization(TEST_KEY);
    await store.setToolPinned('existing-record', true);

    vi.mocked(mockStorage.getItem).mockRejectedValueOnce(new Error('Read failed'));

    await expect(store.setToolPinned('new-pin', true)).rejects.toThrow();

    const pinnedCallCount = vi.mocked(mockStorage.setItem).mock.calls.length;
    const initialSetItemCalls = 1;
    expect(pinnedCallCount).toBe(initialSetItemCalls);

    const dataAfterReadFailure = await store.loadData();
    const pinnedIds = dataAfterReadFailure.pinned.map((item) => item.toolId);
    expect(pinnedIds).toContain('existing-record');
    expect(pinnedIds).not.toContain('new-pin');
  });
});
