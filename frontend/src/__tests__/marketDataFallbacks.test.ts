import { afterEach, describe, expect, it, vi } from 'vitest';

async function importListingsService(enableMocks: boolean, fetchJsonMock: ReturnType<typeof vi.fn>) {
  vi.resetModules();
  vi.doMock('../constants/runtimeFlags', () => ({ ENABLE_RUNTIME_MOCKS: enableMocks }));
  vi.doMock('../lib/apiClient', () => ({ fetchJson: fetchJsonMock }));
  return import('../services/listingsApi');
}

afterEach(() => {
  vi.clearAllMocks();
  vi.doUnmock('../constants/runtimeFlags');
  vi.doUnmock('../lib/apiClient');
  vi.resetModules();
});

describe('listings api behavior', () => {
  it('maps API listings with source api', async () => {
    const fetchJsonMock = vi.fn().mockResolvedValue({
      items: [
        {
          id: 'l_1',
          sellerId: 'u_api',
          title: 'API Listing Title',
          description: 'API description',
          priceGbp: 21,
          imageUrl: 'https://img.example/one.jpg',
          images: ['https://img.example/one.jpg'],
          status: 'active',
          category: 'women',
          brand: 'API Brand',
          size: 'M',
          condition: 'Very good',
          createdAt: '2026-02-01T00:00:00.000Z',
        },
      ],
    });

    const { fetchListingsFromApi } = await importListingsService(false, fetchJsonMock);
    const result = await fetchListingsFromApi();

    expect(result.source).toBe('api');
    expect(result.listings.map((item: any) => item.id)).toEqual(['l_1']);
    expect(result.listings[0].price).toBe(21);
  });

  it('returns empty api result when listings API is empty', async () => {
    const fetchJsonMock = vi.fn().mockResolvedValue({ items: [] });

    const { fetchListingsFromApi } = await importListingsService(false, fetchJsonMock);
    const result = await fetchListingsFromApi();

    expect(result).toEqual({
      listings: [],
      source: 'api',
      error: 'API returned zero listings.',
    });
  });

  it('returns empty listings when API throws', async () => {
    const fetchJsonMock = vi.fn().mockRejectedValue(new Error('request timeout'));

    const { fetchListingsFromApi } = await importListingsService(false, fetchJsonMock);
    const result = await fetchListingsFromApi();

    expect(result.source).toBe('api');
    // Error copy is now friendly (never raw fetch URLs/stacks) — see
    // services/listingMapper.ts friendlyBackendError. The friendly translator
    // maps timeout messages to premium-toned cached-listings copy.
    expect(result.error).toBe('The feed took too long to respond. Showing cached listings.');
    expect(result.listings).toEqual([]);
  });
});
