import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const source = readFileSync(resolve(__dirname, '../screens/TradeScreen.tsx'), 'utf8');
const en = JSON.parse(readFileSync(resolve(__dirname, '../i18n/locales/en.json'), 'utf8'));

describe('Co-Own trade asset loading recovery', () => {
  it('uses cause-neutral copy when either the item or holdings request fails', () => {
    expect(source).toContain("title={hasAssetRoute ? undefined : t('trade.screen.linkUnavailableTitle')}");
    expect(source).toContain("subtitle={hasAssetRoute ? undefined : t('trade.screen.linkMissingReference')}");
    expect(en.coOwn.trade.screen.linkUnavailableTitle).toBe('Trade link unavailable');
    // A failed request is the product-wide error treatment: the screen names no
    // cause it cannot evidence and does not restate the shared recovery sentence.
    expect(en.stateCopy.variants.error.body).toBe('Check your connection and try again.');
    expect(source).not.toContain('This Co-Own item may have been delisted.');
    expect(source).not.toContain('We could not load this item.');
  });

  it('offers a retry for a routed asset and returns incomplete links to Co-Own', () => {
    expect(source).toContain('const [assetLoadAttempt, setAssetLoadAttempt] = React.useState(0)');
    expect(source).toContain('[tradeAssetId, currentUser?.id, assetLoadAttempt, tradeScopeKey]');
    expect(source).toContain("actionLabel={hasAssetRoute ? t('common:buttons.retry') : t('detail.canvas.back')}");
    expect(en.common.buttons.retry).toBe('Retry');
    expect(source).toContain('setAssetLoadAttempt((attempt) => attempt + 1)');
  });

  it('keeps sell availability recovery visible beside the thin-market concierge action', () => {
    expect(source).toMatch(/const sellAvailabilityRetryControl = side === 'sell' && sellableUnits === null/);
    expect(source).toMatch(/\{isThinMarket \? \([\s\S]*?\{sellAvailabilityRetryControl\}[\s\S]*?\) : \(/);
    expect(source).toMatch(/\{isThinMarket \? \([\s\S]*?t\('trade\.blocked\.checkingSell'\)[\s\S]*?t\('trade\.blocked\.sellAvailabilityUnavailable'\)[\s\S]*?\) : \(/);
    expect(source).toContain("accessibilityLabel={t('trade.retry.sellA11y')}");
    expect(en.coOwn.trade.retry.sellA11y).toBe('Retry loading sell availability');
  });

  it('keeps a previous route asset out of the new trade screen until matching data loads', () => {
    expect(source).toContain('asset?.id === tradeAssetId');
    expect(source).toContain('const isRouteAssetLoading = Boolean(tradeAssetId && !hasCurrentAsset && !hasCurrentLoadError)');
    expect(source).toContain('const isMarketLoading = Boolean(tradeAssetId && !hasCurrentLoadError && !orderBook && !orderBookError)');
    expect(source).toContain('if (!tradeAssetId || hasCurrentLoadError || !asset || asset.id !== tradeAssetId)');
    expect(source).toContain('previewCoOwnOrder(asset.id, command)');
  });

  it('validates all preview amounts before creating a reservation and exposes retry guidance', () => {
    const parseIndex = source.indexOf('const previewMoney = parseCoOwnPreviewMoney(');
    const invalidGuardIndex = source.indexOf('if (!previewMoney)', parseIndex);
    const reserveIndex = source.indexOf('const reservationResponse = await reserveCoOwnOrder', parseIndex);
    expect(parseIndex).toBeGreaterThanOrEqual(0);
    expect(invalidGuardIndex).toBeGreaterThan(parseIndex);
    expect(reserveIndex).toBeGreaterThan(invalidGuardIndex);
    expect(source).toContain("show(t('trade.error.previewUnverified'), 'error')");
    expect(en.coOwn.trade.error.previewUnverified).toBe('We could not verify the order amounts. Review the order again to refresh the preview.');
  });

  it('fails closed on asset or account data retained across scope changes', () => {
    expect(source).toContain('JSON.stringify([tradeAssetId ?? null, currentUser?.id ?? null, assetLoadAttempt])');
    expect(source).toContain('tradeScope.identity === tradeScopeIdentity');
    expect(source).toContain('setTradeScope(currentTradeScope)');
    expect(source).not.toContain('tradeScopeRef.current');
    expect(source).toContain('assetLoadScopeKey === tradeScopeKey');
    expect(source).toContain('eligibilityScopeKey,\n      tradeScopeKey');
    expect(source).toContain('setEligibilityScopeKey(tradeScopeKey)');
    expect(source).toContain('[tradeAssetId, currentUser?.id, assetLoadAttempt, tradeScopeKey]');
    expect(source).toContain('expiryTimer = setTimeout');
    expect(source).toContain('if (expiryTimer) clearTimeout(expiryTimer)');
    expect(source).toContain('if (refreshTimer) clearTimeout(refreshTimer)');
  });
});
