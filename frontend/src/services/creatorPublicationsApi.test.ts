import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fetchJson } = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock('../lib/apiClient', () => ({
  fetchJson,
  ApiRequestError: class ApiRequestError extends Error {},
}));

import { publishCreatorDocumentAsync, PublishAsyncUnknownError } from './creatorPublicationsApi';

describe('async publication receipt', () => {
  beforeEach(() => fetchJson.mockReset());

  it('retains the original immediate request and treats a malformed receipt as unknown', async () => {
    fetchJson.mockResolvedValueOnce({ ok: true, documentId: 'other-document', scheduleId: 'schedule-a' });
    const command = { revision: 1, destination: 'look' as const, expectedMedia: [] };
    await expect(publishCreatorDocumentAsync('document-a', command, 'attempt-a', {
      immediateDueAt: '2026-01-02T03:04:05.000Z',
    })).rejects.toBeInstanceOf(PublishAsyncUnknownError);
    expect(fetchJson).toHaveBeenCalledWith('/creator/documents/document-a/schedule', expect.objectContaining({
      headers: expect.objectContaining({ 'Idempotency-Key': 'attempt-a' }),
      body: JSON.stringify({ dueAt: '2026-01-02T03:04:05.000Z', timezone: 'UTC', publishCommand: command, immediate: true }),
    }));
    expect(fetchJson).toHaveBeenCalledTimes(1);
  });
});
