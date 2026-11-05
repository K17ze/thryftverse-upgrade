import { beforeEach, describe, expect, it, vi } from 'vitest';
const { fetchJson } = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock('../lib/apiClient', () => ({ fetchJson }));
import { fetchSuggestions } from '../services/conversationalSearchApi';
beforeEach(() => fetchJson.mockReset());
describe('native authoritative conversational search starters', () => {
  it('preserves the backend label and submitted query in server order', async () => {
    const suggestion = { id: 's', label: 'Winter bags', query: 'Designer bags for winter', category: 'designer' };
    fetchJson.mockResolvedValueOnce({ ok: true, items: [suggestion, suggestion] });
    expect(await fetchSuggestions()).toEqual([suggestion]);
    expect(fetchJson).toHaveBeenCalledWith('/search/conversational/suggestions');
  });
  it('uses curated fallback when the server returns malformed suggestions', async () => {
    fetchJson.mockResolvedValueOnce({ ok: true, items: [{ query: 'Incomplete' }] });
    expect((await fetchSuggestions()).length).toBeGreaterThan(0);
  });
});
