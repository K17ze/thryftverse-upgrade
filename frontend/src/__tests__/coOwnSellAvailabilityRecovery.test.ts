import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchHoldings = vi.hoisted(() => vi.fn());
vi.mock('../services/marketApi', () => ({ fetchCoOwnHoldings: fetchHoldings }));

import { loadCoOwnSellAvailability } from '../utils/coOwnSellAvailability';

describe('Co-Own sell availability retry data path', () => {
  beforeEach(() => fetchHoldings.mockReset());

  it('recovers from a failed read when the same account and asset are retried', async () => {
    fetchHoldings
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([
        { userId: 'user-a', assetId: 'asset-a', unitsOwned: 12, reservedUnits: 5 },
        { userId: 'user-a', assetId: 'asset-b', unitsOwned: 20, reservedUnits: 2 },
      ]);

    await expect(loadCoOwnSellAvailability('user-a', 'asset-a')).rejects.toThrow('offline');
    await expect(loadCoOwnSellAvailability('user-a', 'asset-a')).resolves.toEqual({
      ownedUnits: 12,
      sellableUnits: 7,
    });
    expect(fetchHoldings).toHaveBeenNthCalledWith(2, 'user-a');
  });

  it('keeps unknown reserve data unavailable after a successful response', async () => {
    fetchHoldings.mockResolvedValue([
      { userId: 'user-a', assetId: 'asset-a', unitsOwned: 12 },
    ]);

    await expect(loadCoOwnSellAvailability('user-a', 'asset-a')).resolves.toEqual({
      ownedUnits: 12,
      sellableUnits: null,
    });
  });
});
