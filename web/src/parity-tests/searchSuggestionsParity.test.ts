import { describe, expect, it, vi } from 'vitest';
const { fetchJson } = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock('@/lib/api/http', () => ({ fetchJson }));
import { fetchSearchSuggestions } from '@/lib/api/services/searchSuggestions';
describe('browser authoritative conversational search starters', () => {
  it('uses the same label/query projection and server order as native', async () => {
    const suggestion = { id: 's', label: 'Winter bags', query: 'Designer bags for winter', category: 'designer' };
    fetchJson.mockResolvedValueOnce({ ok: true, items: [suggestion, suggestion] });
    expect(await fetchSearchSuggestions()).toEqual([suggestion]);
    expect(fetchJson.mock.calls[0][0]).toBe('/search/conversational/suggestions');
  });
  it('rejects failed or malformed responses instead of trusting an arbitrary prompt', async () => {
    fetchJson.mockResolvedValueOnce({ ok: false, items: [] });
    await expect(fetchSearchSuggestions()).rejects.toThrow('response');
    fetchJson.mockResolvedValueOnce({ ok: true, items: [{ label: 'Bad', query: '<invalid>' }] });
    await expect(fetchSearchSuggestions()).rejects.toThrow('suggestion');
  });
});
