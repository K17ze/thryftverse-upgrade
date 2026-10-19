import { beforeEach, expect, it, vi } from 'vitest';

const http = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock('../lib/apiClient', () => http);
import { fetchSavedList, setSavedListItem } from '../services/savedListsApi';

beforeEach(() => vi.clearAllMocks());

it.each([
  { ok: true },
  { ok: false, itemIds: [] },
  { ok: true, itemIds: ['one', 42] },
  { ok: true, itemIds: [''] },
])('rejects malformed acknowledgements instead of confirming an unsave: %j', async (response) => {
  http.fetchJson.mockResolvedValueOnce(response);
  await expect(setSavedListItem('saved', 'one', 'remove')).rejects.toThrow('could not be confirmed');
});

it('accepts an explicitly acknowledged empty list after removal', async () => {
  http.fetchJson.mockResolvedValueOnce({ ok: true, itemIds: [] });
  await expect(setSavedListItem('saved', 'one', 'remove')).resolves.toEqual([]);
});

it('does not turn a malformed load into an empty saved page', async () => {
  http.fetchJson.mockResolvedValueOnce({ ok: true });
  await expect(fetchSavedList('saved')).rejects.toThrow('could not be confirmed');
});
