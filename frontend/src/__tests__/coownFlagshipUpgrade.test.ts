import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

function readSrc(filePath: string): string {
  return readFileSync(resolve(__dirname, '..', filePath), 'utf-8');
}

describe('COOWN-FLAGSHIP: Co-Own department flagship upgrade', () => {
  // ── 1. SyndicateScreen retired ──
  describe('SyndicateScreen retirement', () => {
    it('SyndicateScreen.tsx no longer exists', () => {
      expect(() => readSrc('screens/SyndicateScreen.tsx')).toThrow();
    });
  });

  // ── 2. No sliced UUID fallbacks ──
  describe('no sliced UUID fallbacks', () => {
    it('TradeConfirmScreen does not slice assetId for title', () => {
      const src = readSrc('screens/TradeConfirmScreen.tsx');
      expect(src).not.toMatch(/assetId\.slice\(-6\)/);
    });

    it('SyndicateOrderHistoryScreen does not slice referenceId for title', () => {
      const src = readSrc('screens/SyndicateOrderHistoryScreen.tsx');
      expect(src).not.toMatch(/referenceId\.slice\(-6\)/);
    });

    it('SyndicateHubScreen does not slice issuerId for handle', () => {
      const src = readSrc('screens/SyndicateHubScreen.tsx');
      expect(src).not.toMatch(/issuerId\.slice\(0,\s*12\)/);
    });
  });

  // ── 3. No fabricated "other holders" by subtraction ──
  describe('no fabricated holder rows', () => {
    it('AssetDetailScreen does not fabricate other holders by subtraction', () => {
      const src = readSrc('screens/AssetDetailScreen.tsx');
      expect(src).not.toContain("id: 'other_holders'");
      expect(src).not.toMatch(/other holders.*\$\{/);
    });

    it('AssetDetailScreen shows aggregate holder count truthfully', () => {
      const src = readSrc('screens/AssetDetailScreen.tsx');
      expect(src).toContain('asset.holders');
    });
  });

  // ── 4. BuyoutScreen honest unavailable state ──
  describe('buyout truth', () => {
    it('BuyoutScreen does not hardcode 8% premium', () => {
      const src = readSrc('screens/BuyoutScreen.tsx');
      expect(src).not.toContain('1.08');
      expect(src).not.toContain('8%');
    });

    it('BuyoutScreen does not hardcode 24h expiry', () => {
      const src = readSrc('screens/BuyoutScreen.tsx');
      expect(src).not.toContain('expiresInHours: 24');
      expect(src).not.toContain('24h');
    });

    it('BuyoutScreen supports buyout offer creation', () => {
      const src = readSrc('screens/BuyoutScreen.tsx');
      const en = JSON.parse(readSrc('i18n/locales/en.json'));
      // The screen now provides a self-service buyout offer creation flow
      // using the backend POST /co-own/assets/:assetId/buyout-offers endpoint.
      expect(src).toContain('createCoOwnBuyoutOffer');
      expect(src).toContain("t('buyout.dock.submitOffer')");
      expect(src).toContain("t('buyout.form.price')");
      expect(en.coOwn.buyout.dock.submitOffer).toBe('Submit offer');
      expect(en.coOwn.buyout.form.price).toBe('Offer price');
    });
  });

  // ── 5. New Co-Own components exist ──
  describe('purpose-built Co-Own components', () => {
    it('CoOwnFeaturedHero component exists', () => {
      const src = readSrc('components/coown/CoOwnFeaturedHero.tsx');
      expect(src).toContain('export function CoOwnFeaturedHero');
      expect(src).toContain('CachedImage');
    });

    it('CoOwnDiscoveryCard component exists', () => {
      const src = readSrc('components/coown/CoOwnDiscoveryCard.tsx');
      expect(src).toContain('export function CoOwnDiscoveryCard');
      expect(src).toContain('CachedImage');
    });

    it('coown index exports both components', () => {
      const src = readSrc('components/coown/index.ts');
      expect(src).toContain('CoOwnFeaturedHero');
      expect(src).toContain('CoOwnDiscoveryCard');
    });
  });

  // ── 6. Hub uses media-first discovery ──
  describe('hub media-first discovery', () => {
    it('SyndicateHubScreen uses CoOwn component system', () => {
      const src = readSrc('screens/SyndicateHubScreen.tsx');
      expect(src).toContain("from '../components/coown'");
    });

    it('SyndicateHubScreen does not use MetricGrid', () => {
      const src = readSrc('screens/SyndicateHubScreen.tsx');
      expect(src).not.toContain('MetricGrid');
    });

    it('SyndicateHubScreen uses FlagshipHeader', () => {
      const src = readSrc('screens/SyndicateHubScreen.tsx');
      expect(src).toContain('FlagshipHeader');
    });

    it('SyndicateHubScreen has search', () => {
      const src = readSrc('screens/SyndicateHubScreen.tsx');
      expect(src).toContain('Search');
    });

    it('SyndicateHubScreen has education module', () => {
      const src = readSrc('screens/SyndicateHubScreen.tsx');
      const en = JSON.parse(readSrc('i18n/locales/en.json'));
      // Education is reachable from the empty-catalogue state — the inline
      // CoOwnEducationCard block was removed in favour of infinite scroll.
      // Copy is localized: assert the t() wiring AND the en.json value.
      expect(src).toContain("t('hub.empty.learnAction')");
      expect(en.coOwn.hub.empty.learnAction).toBe('Learn how it works');
      expect(src).toContain('CoOwnOnboarding');
      // The education card component itself remains part of the system.
      expect(readSrc('components/coown/index.ts')).toContain('CoOwnEducationCard');
    });

    it('SyndicateHubScreen uses a looping market highlights carousel', () => {
      const src = readSrc('screens/SyndicateHubScreen.tsx');
      const carousel = readSrc('components/coown/CoOwnMarketHighlightsCarousel.tsx');
      expect(src).toContain('CoOwnMarketHighlightsCarousel');
      expect(carousel).toContain('snapToInterval');
      expect(carousel).toContain('scrollToIndex');
      expect(carousel).toContain('onMomentumScrollEnd');
    });

    it('SyndicateHubScreen restores compact positions inline', () => {
      const src = readSrc('screens/SyndicateHubScreen.tsx');
      expect(src).toContain('CoOwnCompactPositionCard');
      expect(src).toContain('Positions');
      expect(src).toContain("navigation.navigate('Portfolio')");
    });

    it('SyndicateHubScreen pins market tabs under the header and keeps listing controls inline', () => {
      const src = readSrc('screens/SyndicateHubScreen.tsx');
      // Segment tabs are a fixed element under the FlagshipHeader, not a
      // sticky list row — no stickyHeaderIndices anywhere.
      expect(src).toContain('CoOwnSegmentTabs');
      expect(src).not.toContain('stickyHeaderIndices');
      expect(src).toContain('CoOwnMarketControls');
      expect(src).not.toContain('CoOwnFeaturedAsset');
    });
  });

  // ── 7. TradeScreen has product identity and review flow ──
  describe('trade screen upgrade', () => {
    it('TradeScreen uses CoOwnTradeComposer', () => {
      const src = readSrc('screens/TradeScreen.tsx');
      expect(src).toContain('CoOwnTradeComposer');
    });

    it('TradeScreen uses FlagshipHeader', () => {
      const src = readSrc('screens/TradeScreen.tsx');
      expect(src).toContain('FlagshipHeader');
    });

    it('TradeScreen names the side on the order review button', () => {
      const src = readSrc('screens/TradeScreen.tsx');
      const en = JSON.parse(readSrc('i18n/locales/en.json'));
      // The side is named through catalogue copy for each direction, never by
      // interpolating the 'buy' / 'sell' enum value into a sentence.
      expect(src).toContain("t(side === 'buy' ? 'trade.review.buy' : 'trade.review.sell')");
      expect(src).toContain('title={reviewTitle}');
      expect(src).toContain('accessibilityLabel={reviewA11y}');
      expect(en.coOwn.trade.review.buy).toBe('Review buy order');
      expect(en.coOwn.trade.review.sell).toBe('Review sell order');
      expect(src).not.toContain('`Review ${side} order`');
      expect(src).not.toContain('Buy Units');
    });

    it('TradeConfirmScreen uses CoOwnTradeReceipt', () => {
      const src = readSrc('screens/TradeConfirmScreen.tsx');
      expect(src).toContain('CoOwnTradeReceipt');
    });
  });

  // ── 8. CreateSyndicateScreen staged flow ──
  describe('issuer creation studio', () => {
    it('CreateSyndicateScreen has three stages', () => {
      const src = readSrc('screens/CreateSyndicateScreen.tsx');
      expect(src).toContain("'select'");
      expect(src).toContain("'configure'");
      expect(src).toContain("'review'");
    });

    it('CreateSyndicateScreen uses CoOwnIssueStudioStep', () => {
      const src = readSrc('screens/CreateSyndicateScreen.tsx');
      expect(src).toContain('CoOwnIssueStudioStep');
    });

    it('CreateSyndicateScreen has unit presets', () => {
      const src = readSrc('screens/CreateSyndicateScreen.tsx');
      expect(src).toContain('unitPreset');
      expect(src).toContain('[5, 10, 20]');
    });

    it('CreateSyndicateScreen MAX_UNITS is documented as backend constraint', () => {
      const src = readSrc('screens/CreateSyndicateScreen.tsx');
      expect(src).toContain('MAX_UNITS');
      expect(src).toContain('backend');
    });

    it('CreateSyndicateScreen has review summary', () => {
      const src = readSrc('screens/CreateSyndicateScreen.tsx');
      const en = JSON.parse(readSrc('i18n/locales/en.json'));
      expect(src).toContain("t('create.review.summary')");
      expect(src).toContain("t('create.review.totalValue')");
      expect(en.coOwn.create.review.summary).toBe('Issuance summary');
      expect(en.coOwn.create.review.totalValue).toBe('Total value');
    });
  });

  // ── 9. Portfolio and activity surfaces ──
  describe('portfolio and activity upgrade', () => {
    it('PortfolioScreen uses CoOwn component system', () => {
      const src = readSrc('screens/PortfolioScreen.tsx');
      expect(src).toContain("from '../components/coown'");
    });

    it('PortfolioScreen does not use MetricGrid', () => {
      const src = readSrc('screens/PortfolioScreen.tsx');
      expect(src).not.toContain('MetricGrid');
    });

    it('PortfolioScreen has pull-to-refresh', () => {
      const src = readSrc('screens/PortfolioScreen.tsx');
      expect(src).toContain('RefreshControl');
    });

    it('SyndicateOrderHistoryScreen uses FlagshipHeader', () => {
      const src = readSrc('screens/SyndicateOrderHistoryScreen.tsx');
      expect(src).toContain('FlagshipHeader');
      expect(src).toContain('Activity');
    });
  });

  // ── 10. Ledger and leaderboard ──
  describe('ledger and leaderboard upgrade', () => {
    it('the retired market ledger screen is gone rather than unreachable', () => {
      expect(() => readSrc('screens/MarketLedgerScreen.tsx')).toThrow();
    });

    it('AssetLeaderboardScreen uses FlagshipHeader', () => {
      const src = readSrc('screens/AssetLeaderboardScreen.tsx');
      expect(src).toContain('FlagshipHeader');
      expect(src).toContain('Market overview');
      expect(src).not.toContain('Most co-owners');
    });

    it('AssetLeaderboardScreen uses CoOwnLeaderboardSkeleton', () => {
      const src = readSrc('screens/AssetLeaderboardScreen.tsx');
      expect(src).toContain('CoOwnLeaderboardSkeleton');
    });

    it('AssetLeaderboardScreen has pull-to-refresh', () => {
      const src = readSrc('screens/AssetLeaderboardScreen.tsx');
      expect(src).toContain('RefreshControl');
    });

    it('AssetLeaderboardScreen derives period moves from batched window candles', () => {
      const src = readSrc('screens/AssetLeaderboardScreen.tsx');
      expect(src).toContain('collectCoOwnScreenerPages');
      expect(src).toContain('candles[candles.length - 1]!.closeGbpMinor');
      expect(src).toContain('marketMovePct24h: item.marketMovePct24h');
    });
  });
});
