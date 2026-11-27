import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fetchCoOwnAssetById, fetchCoOwnHoldings, type MarketCoOwnAsset, type MarketCoOwnHolding } from '../services/marketApi';
import { getCoOwnSellOrderCap, getCoOwnSellableUnits, loadCoOwnSellAvailability, loadCoOwnTradeInitialData } from '../utils/coOwnSellAvailability';

vi.mock('../services/marketApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/marketApi')>();
  return {
    ...actual,
    fetchCoOwnAssetById: vi.fn(),
    fetchCoOwnHoldings: vi.fn(),
  };
});

function holding(overrides: Partial<MarketCoOwnHolding> = {}): MarketCoOwnHolding {
  return {
    userId: 'user-a', assetId: 'asset-a', unitsOwned: 10, reservedUnits: 0,
    avgEntryPriceGbp: 2, realizedPnlGbp: 0, updatedAt: '2026-11-17T00:00:00.000Z',
    ...overrides,
  };
}

describe('Co-Own sell availability', () => {
  it('keeps all owned units sellable when no units are reserved', () => {
    expect(getCoOwnSellableUnits(holding())).toBe(10);
  });

  it('subtracts units already reserved by active sell orders', () => {
    expect(getCoOwnSellableUnits(holding({ reservedUnits: 4 }))).toBe(6);
  });

  it('clamps excess reservations to zero available units', () => {
    expect(getCoOwnSellableUnits(holding({ unitsOwned: 3, reservedUnits: 8 }))).toBe(0);
  });

  it('treats no holding as zero but malformed or missing wire values as unavailable', () => {
    expect(getCoOwnSellableUnits(undefined)).toBe(0);
    expect(getCoOwnSellableUnits(holding({ reservedUnits: undefined }))).toBeNull();
    expect(getCoOwnSellableUnits(holding({ reservedUnits: -1 }))).toBeNull();
    expect(getCoOwnSellableUnits(holding({ unitsOwned: Number.NaN }))).toBeNull();
  });

  it('validates owned units without coupling them to reservation completeness', async () => {
    vi.mocked(fetchCoOwnHoldings).mockResolvedValueOnce([holding({ reservedUnits: undefined })]);
    await expect(loadCoOwnSellAvailability('user-a', 'asset-a')).resolves.toEqual({
      ownedUnits: 10,
      sellableUnits: null,
    });

    vi.mocked(fetchCoOwnHoldings).mockResolvedValueOnce([holding({ unitsOwned: -2 })]);
    await expect(loadCoOwnSellAvailability('user-a', 'asset-a')).resolves.toEqual({
      ownedUnits: null,
      sellableUnits: null,
    });

    vi.mocked(fetchCoOwnHoldings).mockResolvedValueOnce([holding({ unitsOwned: Number.POSITIVE_INFINITY })]);
    await expect(loadCoOwnSellAvailability('user-a', 'asset-a')).resolves.toEqual({
      ownedUnits: null,
      sellableUnits: null,
    });
  });

  it('caps protected instant sells by executable depth and limit sells by owned availability', () => {
    expect(getCoOwnSellOrderCap(6, 3, false)).toBe(3);
    expect(getCoOwnSellOrderCap(6, 0, false)).toBe(0);
    expect(getCoOwnSellOrderCap(6, 20, false)).toBe(6);
    expect(getCoOwnSellOrderCap(6, 0, true)).toBe(6);
    expect(getCoOwnSellOrderCap(null, 20, true)).toBe(0);
  });

  it('wires the sell balance through ticket cap and submit validation while retaining total ownership separately', () => {
    const src = readFileSync(resolve(__dirname, '../screens/TradeScreen.tsx'), 'utf8');
    expect(src).toContain('loadCoOwnTradeInitialData(tradeAssetId, currentUser?.id)');
    expect(src).toContain('setSellableUnits(availability.sellableUnits)');
    expect(src).toContain('maxSellUnits: sellableUnits ?? 0');
    expect(src).toContain("ticketOrderType === 'limit'");
    expect(src).toContain('getCoOwnSellOrderCap(');
    expect(src).toContain('sellableUnits={sellableUnits}');
    expect(src).toContain('formatFullCount(currentOwnedUnits)');
    expect(src).toContain("currentOwnedUnits == null ? t('money.composer.unavailable')");
    expect(src).toContain('useFocusEffect(React.useCallback');
    expect(src).toContain('setSellableUnits(null)');
    expect(src).toContain('onPress={() => { void refreshSellAvailability(); }}');
    expect(src).toContain("accessibilityLabel={t('trade.retry.sellA11y')}");
    expect(src).toContain('void refreshSellAvailability();');
  });

  it('loads the asset when holdings fail, preserves unknown ownership, and recovers on retry', async () => {
    const asset = { id: 'asset-a' } as MarketCoOwnAsset;
    vi.mocked(fetchCoOwnAssetById).mockResolvedValue(asset);
    vi.mocked(fetchCoOwnHoldings).mockRejectedValueOnce(new Error('holdings unavailable'));

    const degraded = await loadCoOwnTradeInitialData('asset-a', 'user-a');
    expect(degraded).toEqual({ asset, holdings: null });

    vi.mocked(fetchCoOwnHoldings).mockResolvedValueOnce([holding()]);
    const recovered = await loadCoOwnTradeInitialData('asset-a', 'user-a');
    expect(recovered).toEqual({ asset, holdings: { ownedUnits: 10, sellableUnits: 10 } });
  });

  it('keeps unknown availability distinct from zero in the sell composer', () => {
    const src = readFileSync(resolve(__dirname, '../components/coown/CoOwnTradeComposer.tsx'), 'utf8');
    const en = JSON.parse(readFileSync(resolve(__dirname, '../i18n/locales/en.json'), 'utf8'));
    expect(src).toContain("isBuy ? t('money.composer.availableNow') : t('money.composer.availableToSell')");
    expect(src).toContain("sellableUnits == null ? t('money.composer.unavailable') : formatFullCount(sellableUnits)");
    expect(en.coOwn.money.composer.unavailable).toBe('Unavailable');
  });
});
