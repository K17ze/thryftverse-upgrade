import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  invalidateQueries: vi.fn().mockResolvedValue(undefined),
  deleteDraft: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../../platform/server', () => ({
  queryClient: { invalidateQueries: mocks.invalidateQueries },
  queryKeys: {
    user: {
      looks: (id: string) => ['user', id, 'looks'],
      profile: (id: string) => ['user', id, 'profile'],
    },
    discover: { feed: ['discover', 'feed'] },
  },
}));

vi.mock('../../core/projectStore/drafts', () => ({
  CreatorDraftService: { deleteDraft: mocks.deleteDraft },
}));

import { invalidateCachesAfterPublish } from '../publishWorkflowShared';

describe('invalidateCachesAfterPublish', () => {
  beforeEach(() => vi.clearAllMocks());

  it('invalidates published-content caches without deleting the local draft', () => {
    invalidateCachesAfterPublish('creator-a');

    expect(mocks.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['user', 'creator-a', 'looks'] });
    expect(mocks.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['user', 'creator-a', 'profile'] });
    expect(mocks.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['discover', 'feed'] });
    expect(mocks.deleteDraft).not.toHaveBeenCalled();
  });

  it('keeps draft data on reconciliation when no send snapshot is available', () => {
    invalidateCachesAfterPublish(null);

    expect(mocks.invalidateQueries).toHaveBeenCalledTimes(1);
    expect(mocks.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['discover', 'feed'] });
    expect(mocks.deleteDraft).not.toHaveBeenCalled();
  });
});
