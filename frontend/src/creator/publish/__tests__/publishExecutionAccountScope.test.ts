import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '../../../lib/apiClient';
import type { CreatorDocument } from '../../core/projectStore/composition';

// publishExecution also owns the legacy media pipeline import, but these
// save-boundary tests never touch device file or media-library APIs.
vi.mock('expo-file-system/legacy', () => ({}));
vi.mock('expo-media-library/legacy', () => ({}));

const documentApi = vi.hoisted(() => ({
  createCreatorDocument: vi.fn(),
  updateCreatorDocument: vi.fn(),
  fetchCreatorDocument: vi.fn(),
  computeDocumentHash: vi.fn(),
}));

vi.mock('../../../services/creatorDocumentsApi', () => ({
  ...documentApi,
}));

import { saveWorkingDocumentToServer } from '../publishExecution';
import type { CreatorDocumentSaveResult } from '../../../services/creatorDocumentsApi';

const doc = { id: 'doc-a', type: 'look' } as CreatorDocument;
const saved: CreatorDocumentSaveResult = {
  documentId: 'doc-a', lockVersion: 1, documentHash: 'hash', headRevision: 1,
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('publish document save account boundary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    documentApi.computeDocumentHash.mockResolvedValue('hash');
    documentApi.createCreatorDocument.mockResolvedValue(saved);
    documentApi.updateCreatorDocument.mockResolvedValue(saved);
    documentApi.fetchCreatorDocument.mockResolvedValue({ lockVersion: 1 });
  });

  it('does not start the 428 recovery fetch after the account changes', async () => {
    let current = true;
    documentApi.createCreatorDocument.mockImplementation(async () => {
      current = false;
      throw new ApiRequestError('precondition required', 428);
    });

    await expect(saveWorkingDocumentToServer(doc, { current: null }, () => current))
      .rejects.toThrow('Creator publish account changed');
    expect(documentApi.fetchCreatorDocument).not.toHaveBeenCalled();
    expect(documentApi.updateCreatorDocument).not.toHaveBeenCalled();
  });

  it('does not continue from a fetch result to update after the account changes', async () => {
    let current = true;
    documentApi.createCreatorDocument.mockRejectedValue(new ApiRequestError('precondition required', 428));
    documentApi.fetchCreatorDocument.mockImplementation(async () => {
      current = false;
      return { lockVersion: 1 };
    });

    await expect(saveWorkingDocumentToServer(doc, { current: null }, () => current))
      .rejects.toThrow('Creator publish account changed');
    expect(documentApi.updateCreatorDocument).not.toHaveBeenCalled();
  });

  it('does not run 404 recreation after the account changes', async () => {
    let current = true;
    const existingMeta: { current: CreatorDocumentSaveResult | null } = {
      current: { ...saved, documentHash: 'older-hash' },
    };
    documentApi.updateCreatorDocument.mockImplementation(async () => {
      current = false;
      throw new ApiRequestError('not found', 404);
    });

    await expect(saveWorkingDocumentToServer(doc, existingMeta, () => current))
      .rejects.toThrow('Creator publish account changed');
    expect(documentApi.createCreatorDocument).not.toHaveBeenCalled();
    expect(existingMeta.current?.documentHash).toBe('older-hash');
  });
});
