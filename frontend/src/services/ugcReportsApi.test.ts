import { describe, expect, it, vi, beforeEach } from 'vitest';
import { ApiRequestError } from '../lib/apiClient';
import {
  rejectedEvidenceFromError,
  reportUgcContent,
} from './ugcReportsApi';
import { fetchJson } from '../lib/apiClient';

vi.mock('../lib/apiClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/apiClient')>();
  return { ...actual, fetchJson: vi.fn() };
});

// R10 — evidence URIs travel as structured attachments; the typed rejection
// contract (422 + rejectedEvidence) is what the screen branches on.

describe('reportUgcContent', () => {
  beforeEach(() => {
    vi.mocked(fetchJson).mockReset();
  });

  it('posts evidence_uris and returns the persisted evidence refs', async () => {
    vi.mocked(fetchJson).mockResolvedValueOnce({
      ok: true,
      reportId: 'ugcrpt_1',
      duplicated: false,
      evidence: [
        { uri: 'https://cdn.example.com/ev1.jpg', mediaAssetId: 'masset_1' },
      ],
    });

    const result = await reportUgcContent(
      'look_comment',
      'lc-1',
      'harassment',
      'details',
      ['https://cdn.example.com/ev1.jpg'],
      'rpt_key_1',
    );

    const [, init] = vi.mocked(fetchJson).mock.calls[0];
    const body = JSON.parse(String((init as RequestInit).body));
    expect(body.evidence_uris).toEqual(['https://cdn.example.com/ev1.jpg']);
    expect(body.idempotencyKey).toBe('rpt_key_1');
    expect(result.reportId).toBe('ugcrpt_1');
    expect(result.duplicated).toBe(false);
    expect(result.evidence).toEqual([
      { uri: 'https://cdn.example.com/ev1.jpg', mediaAssetId: 'masset_1' },
    ]);
  });

  it('omits evidence_uris entirely when no attachments are attached', async () => {
    vi.mocked(fetchJson).mockResolvedValueOnce({
      ok: true,
      reportId: 'ugcrpt_2',
      duplicated: false,
    });
    await reportUgcContent('poster', 'p-1', 'spam', undefined, []);
    const [, init] = vi.mocked(fetchJson).mock.calls[0];
    const body = JSON.parse(String((init as RequestInit).body));
    expect('evidence_uris' in body).toBe(false);
  });
});

describe('rejectedEvidenceFromError', () => {
  it('extracts the per-attachment rejection list from the 422 contract', () => {
    const error = new ApiRequestError('Request failed (422)', 422, {
      ok: false,
      code: 'UGC_REPORT_EVIDENCE_REJECTED',
      rejectedEvidence: [
        { uri: 'https://cdn.example.com/ev1.jpg', code: 'not_ready' },
        { uri: 'https://cdn.example.com/ev2.jpg', code: 'unknown' },
      ],
    });
    expect(rejectedEvidenceFromError(error)).toEqual([
      { uri: 'https://cdn.example.com/ev1.jpg', code: 'not_ready' },
      { uri: 'https://cdn.example.com/ev2.jpg', code: 'unknown' },
    ]);
  });

  it('returns null for non-evidence errors', () => {
    expect(rejectedEvidenceFromError(new Error('network'))).toBeNull();
    expect(
      rejectedEvidenceFromError(
        new ApiRequestError('x', 409, { code: 'UGC_REPORT_SELF' }),
      ),
    ).toBeNull();
  });
});
