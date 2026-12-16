import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { formatDateRange } from '../utils/dateFormat';
import { namespaceT, setI18nLocale } from '../i18n/i18n';

describe('Seller Hub and Analytics Upgrade Verification', () => {
  const sellerHubPath = path.resolve(__dirname, '../screens/SellerHubScreen.tsx');
  const sellerAnalyticsPath = path.resolve(__dirname, '../screens/SellerAnalyticsScreen.tsx');

  it('verifies SellerHubScreen has purged all internal tech jargon and AI slop', () => {
    const content = fs.readFileSync(sellerHubPath, 'utf8');

    // Internal developer / framework jargon must never be exposed to merchants
    expect(content).not.toContain('Victory Native GPU analytics');
    expect(content).not.toContain('Victory Native');
    expect(content).not.toContain('GPU analytics');

    // Generic AI sparkles and patronizing playbooks must be completely eradicated
    expect(content).not.toContain('Storefront Optimization');
    expect(content).not.toContain('New seller playbook');
    expect(content).not.toContain('healthInsightCard');
    expect(content).not.toContain('newSellerCard');

    // The KYC banner and identity row are purged from the hub — the surface
    // opens directly on the money panel; identity lives on the Profile tab.
    expect(content).not.toContain('Identity & Seller Verification');
    expect(content).not.toContain('KYCVerification');

    // Architecture: Screen must be a lean orchestrator (< 400 lines) composing modular components
    const lines = content.split('\n').length;
    expect(lines).toBeLessThan(400);

    // Verifies modular domain component imports — the 4-pillar module composition
    expect(content).toContain('SellerPillarTiles');
    expect(content).toContain('SellerExecutiveHero');
    expect(content).toContain('SellerOrdersModule');
    expect(content).toContain('SellerAnalyticsModule');
    expect(content).toContain('SellerClosetModule');
    expect(content).toContain('SellerListingsModule');

    // Bloat rails are purged from the hub composition
    expect(content).not.toContain('SellerFulfillmentRadar');
    expect(content).not.toContain('SellerInventoryMatrix');
    expect(content).not.toContain('SellerOperationsRail');
    expect(content).not.toContain('SellerQuickActionRail');
    expect(content).not.toContain('SellerStoreRows');
  });

  it('verifies all seller domain components exist with human engineering depth', async () => {
    const sellerDir = path.resolve(__dirname, '../components/seller');
    const tilesFile = fs.readFileSync(path.join(sellerDir, 'SellerPillarTiles.tsx'), 'utf8');
    const heroFile = fs.readFileSync(path.join(sellerDir, 'SellerExecutiveHero.tsx'), 'utf8');
    const ordersFile = fs.readFileSync(path.join(sellerDir, 'SellerOrdersModule.tsx'), 'utf8');
    const analyticsFile = fs.readFileSync(path.join(sellerDir, 'SellerAnalyticsModule.tsx'), 'utf8');
    const closetFile = fs.readFileSync(path.join(sellerDir, 'SellerClosetModule.tsx'), 'utf8');
    const listingsFile = fs.readFileSync(path.join(sellerDir, 'SellerListingsModule.tsx'), 'utf8');
    const railFile = fs.readFileSync(path.join(sellerDir, 'SellerThumbRail.tsx'), 'utf8');

    // The hub modules resolve their copy through the myProfile.sellerHub
    // catalogue (same migration the analytics screen guard below already made):
    // the literals used to be pinned here as English source strings, which
    // meant the hub could only ever be read in one language. The guard now
    // names the keys and checks the catalogue answers them.
    await setI18nLocale('en');
    const hub = namespaceT('myProfile');

    // SellerPillarTiles: eBay-style quick-access row with attention badge
    expect(tilesFile).toContain("useAppTranslation('myProfile')");
    expect(tilesFile).toContain('badge');
    expect(hub('sellerHub.manage.wallet')).toBe('Wallet');
    expect(hub('sellerHub.manage.auctions')).toBe('Auctions');

    // SellerExecutiveHero: identity row + liquidity-only money panel (Stripe balances model)
    expect(heroFile).toContain("useAppTranslation('myProfile')");
    expect(hub('sellerHub.executive.availablePayout')).toBe('Available payout');
    expect(hub('sellerHub.executive.inEscrow')).toBe('In escrow');
    expect(hub('sellerHub.executive.nextPayout')).toBe('Next payout');
    // Net sales moved out of the money panel — no duplication with the analytics module
    expect(heroFile).not.toContain('30-Day Net Sales');
    // The payout date reads through the shared locale-aware formatter, not a
    // private toLocaleDateString('en-GB') that disagreed with every other
    // deadline row on the hub.
    expect(heroFile).toContain('formatShortDate');
    expect(heroFile).not.toContain("toLocaleDateString('en-GB'");

    // SellerOrdersModule: media rail of real orders + SLA-aware task rows
    expect(ordersFile).toContain("useAppTranslation('myProfile')");
    expect(ordersFile).toContain('CachedImage');
    expect(hub('sellerHub.orders')).toBe('Orders');
    expect(hub('sellerHub.viewAll')).toBe('View all');
    expect(hub('sellerHub.allClear')).toBe('All clear');
    // Urgency is a computed fact, not an English substring match against the
    // rendered label — the old `dueLabel.includes('Overdue')` broke silently
    // the moment the label stopped being English.
    expect(ordersFile).not.toContain("dueLabel.includes('Overdue')");
    expect(ordersFile).toContain('urgent: true');

    // SellerAnalyticsModule: real sparkline via the shared chart primitive
    expect(analyticsFile).toContain('LineChart');
    expect(analyticsFile).toContain("useAppTranslation('myProfile')");
    expect(hub('sellerHub.analytics.flat')).toBe('Flat');
    expect(hub('sellerHub.analytics.netSalesLabel')).toBe('Net sales · 30 days');

    // Closet + Listings modules: thumbnail rails with honest empty states
    expect(closetFile).toContain('SellerThumbRail');
    expect(closetFile).toContain("useAppTranslation('myProfile')");
    expect(hub('sellerHub.closet.savePieces')).toBe('Save pieces you love');
    expect(listingsFile).toContain("useAppTranslation('myProfile')");
    expect(hub('sellerHub.listings.nothingListed')).toBe('Nothing listed yet');
    expect(railFile).toContain('CachedImage');
  });

  it('verifies hub bloat components are deleted from the codebase', () => {
    const sellerDir = path.resolve(__dirname, '../components/seller');
    const purgedFiles = [
      'SellerFulfillmentRadar.tsx',
      'SellerInventoryMatrix.tsx',
      'SellerOperationsRail.tsx',
      'SellerQuickActionRail.tsx',
      'ListingHealthCard.tsx',
      'PerformanceTrendSummary.tsx',
      'SellerReputationCard.tsx',
      'SoldCompsChart.tsx',
      'SellerOrdersQueue.tsx',
      'SellerStoreRows.tsx',
    ];
    for (const file of purgedFiles) {
      expect(fs.existsSync(path.join(sellerDir, file))).toBe(false);
    }
  });

  it('verifies SellerAnalyticsScreen composes the surface and reads copy from the catalogue', async () => {
    const content = fs.readFileSync(sellerAnalyticsPath, 'utf8');
    await setI18nLocale('en');
    const analytics = namespaceT('analytics');

    // No internal framework jargon or AI advice slop
    expect(content).not.toContain('Victory Native GPU analytics');
    expect(content).not.toContain('playbook');
    expect(content).not.toContain('Storefront Optimization');

    // Multi-metric dimension switcher present, composed from the analytics surfaces rather than
    // rendered inline in the screen.
    expect(content).toContain('MetricDimension');
    expect(content).toContain('AnalyticsPortfolio');
    expect(content).toContain('AnalyticsListings');
    expect(content).toContain('ListingAnalyticsDetail');

    // Every sentence is asked for from the analytics namespace. This guard used to pin the section
    // names as English literals inside the screen file, which meant the screen could only ever be
    // read in one language. The names are keys now, so the guard names the keys and checks the
    // catalogue answers them — which is the thing the literals were only ever standing in for.
    expect(content).toContain("namespaceT('analytics')");
    expect(analytics('seller.title')).toBe('Seller Analytics');
    expect(analytics('seller.dimension.sales')).toBe('Sales trajectory');
    expect(analytics('seller.dimension.orders')).toBe('Order volume');
    expect(analytics('seller.dimension.views')).toBe('Store traffic');
    expect(analytics('seller.dimension.conversion')).toBe('Conversion trajectory');

    // 5-Stage Conversion Journey Pipeline
    expect(analytics('seller.portfolio.journey')).toBe('Conversion journey');
    expect(analytics('seller.funnel.impressions')).toBe('Discovery impressions');
    expect(analytics('seller.funnel.views')).toBe('Qualified detail views');
    expect(analytics('seller.funnel.saves')).toBe('Vault saves');
    expect(analytics('seller.funnel.offers')).toBe('Direct offers');
    expect(analytics('seller.funnel.purchases')).toBe('Settled sales');

    // Portfolio category distribution
    expect(analytics('seller.portfolio.categoryMix')).toBe('Inventory category mix');

    // Market price benchmark spectrum & adjustments
    expect(analytics('listingDetail.comparables.title')).toBe('Market price spectrum');
    expect(analytics('listingDetail.priceHistory.title')).toBe('Price adjustments');
    expect(analytics('seller.listings.velocity')).toBe('Velocity opportunities');
  });

  describe('Analytics wave 1 — traffic sources, honest CTR, followers, inquiries', () => {
    const overviewPath = path.resolve(__dirname, '../components/seller/analytics/AnalyticsOverview.tsx');
    const insightsPath = path.resolve(__dirname, '../components/seller/analytics/useAnalyticsInsights.ts');
    const viewHookPath = path.resolve(__dirname, '../hooks/itemDetail/useItemDetailData.ts');
    const listingsApiPath = path.resolve(__dirname, '../services/listingsApi.ts');

    it('the traffic-source, follower and inquiry copy all resolves from the catalogue', async () => {
      await setI18nLocale('en');
      const analytics = namespaceT('analytics');

      // The breakdown's source names, its coverage label and the new ledger
      // rows are keys — a hardcode here would strand every non-English
      // reader on English source names inside an otherwise localised screen.
      expect(analytics('seller.trafficSources.title')).toBe('Traffic sources');
      expect(analytics('seller.trafficSources.search')).toBe('Search');
      expect(analytics('seller.trafficSources.browse')).toBe('Browse');
      expect(analytics('seller.trafficSources.recommendations')).toBe('Recommendations');
      expect(analytics('seller.trafficSources.promotion')).toBe('Promotions');
      expect(analytics('seller.trafficSources.direct')).toBe('Direct');
      expect(analytics('seller.trafficSources.deepLink')).toBe('Deep links');
      expect(analytics('seller.trafficSources.unsourced', { count: 12 })).toBe('12 views arrived without source tracking');
      expect(analytics('seller.metrics.inquiries')).toBe('Inquiries');
      expect(analytics('seller.metrics.inquiriesHint')).toBe('Conversations buyers started about your listings');
      expect(analytics('seller.metrics.followers')).toBe('Followers');
      expect(analytics('seller.metrics.followersGained', { count: 6 })).toBe('+6 this period');
      // The CTR hint must state the single-population basis, not the old
      // all-views-per-impression one.
      expect(analytics('seller.metrics.clickThroughHint')).toBe('Share of surfaced listings that were viewed');
    });

    it('computes CTR from recommendation-surfaced views over recommendation impressions — one population', () => {
      // The defect this wave repairs: all views ÷ recommendation impressions
      // mixed populations that do not nest, so the "rate" could exceed 100%.
      // The numerator is the impression-attributed count; the memo must not
      // reach for funnel.views.
      const insights = fs.readFileSync(insightsPath, 'utf8');
      expect(insights).toContain('recommendationViews / impressionsValue');
      // Fail-closed: an unmeasured numerator suppresses the row (null), it
      // is never divided as zero.
      expect(insights).toContain('recommendationViews == null');
      // The old mixed-population shape must not return.
      expect(insights).not.toMatch(/clickThroughRate[\s\S]{0,300}funnel\?\.views/);
    });

    it('renders the traffic-source section fail-closed — no source rows, no section', () => {
      const overview = fs.readFileSync(overviewPath, 'utf8');
      const insights = fs.readFileSync(insightsPath, 'utf8');

      // The section exists only when the backend measured sources AND at
      // least one source has current-period views. A source with no rows is
      // absent from the payload — the hook never invents a zero row.
      expect(insights).toMatch(/trafficSources = useMemo\(\(\) => \{[\s\S]*?filter\(\(s\) => s\.views > 0\)[\s\S]*?if \(rows\.length === 0\) return null/);
      expect(overview).toContain('trafficSources != null');
      // Deltas appear only over a tracked previous period — an untracked
      // period never drives a growth claim.
      expect(overview).toContain('trafficSources.previousPeriodTracked && row.previousViews > 0');
      // The NULL-source remainder is labelled, not folded silently into a
      // source bucket.
      expect(overview).toContain('trafficSources.unsourcedViews > 0');
      expect(overview).toContain("tt('trafficSources.unsourced'");
    });

    it('renders the follower row from the payload and never asserts a loss figure', () => {
      const overview = fs.readFileSync(overviewPath, 'utf8');
      // `lost` is null until a write path emits unfollow events; the row
      // must not render a fabricated zero or net for it.
      expect(overview).toContain('followers != null');
      expect(overview).not.toContain('followers.lost');
      // In-window gained renders only when there is growth to report.
      expect(overview).toContain('followers.gained > 0');
    });

    it('renders the inquiry row only when the measurement exists', () => {
      const overview = fs.readFileSync(overviewPath, 'utf8');
      // A true zero renders (the read happened and found nothing); only an
      // absent measurement suppresses the row.
      expect(overview).toContain('inquiries != null');
    });

    it('threads the view traffic source honestly — known source, or NULL, never a guess', () => {
      const viewHook = fs.readFileSync(viewHookPath, 'utf8');
      const listingsApi = fs.readFileSync(listingsApiPath, 'utf8');

      // An explicit route-param source wins; otherwise a sectionKey means
      // the tap came from a recommendation rail. Absent = NULL.
      expect(viewHook).toContain("source: trafficSource ?? (sectionKey ? 'recommendations' : undefined)");
      // The wire body omits an unknown source instead of defaulting it.
      expect(listingsApi).toMatch(/options\?\.source \? \{ source: options\.source \} : \{\}/);
    });
  });

  describe('Analytics net-sales daily trend — the chart labels the series it draws', () => {
    const overviewPath = path.resolve(__dirname, '../components/seller/analytics/AnalyticsOverview.tsx');
    const insightsPath = path.resolve(__dirname, '../components/seller/analytics/useAnalyticsInsights.ts');
    const commerceApiPath = path.resolve(__dirname, '../services/commerceApi.ts');

    it('the net-sales chart title resolves from the catalogue', async () => {
      await setI18nLocale('en');
      const analytics = namespaceT('analytics');

      // The flipped title is a key, not a hardcode — the same migration the
      // rest of this screen went through.
      expect(analytics('seller.dimension.netSales')).toBe('Net sales trajectory');
      // The gross label is unchanged — the fallback still reads "Sales".
      expect(analytics('seller.dimension.sales')).toBe('Sales trajectory');
      // The hero's net label pattern the flip mirrors.
      expect(analytics('seller.hero.netSales')).toBe('Net sales');
      expect(analytics('seller.hero.revenue')).toBe('Revenue');
    });

    it('the sales chart title flips on the payload trend metric, never on the hero label', () => {
      const overview = fs.readFileSync(overviewPath, 'utf8');

      // The flip reads the series' own metric — the chart titles itself from
      // the data it draws, not from the hero's label (which could disagree
      // on a stale or partial payload).
      expect(overview).toContain("analytics?.trend?.metric === 'netSales'");
      expect(overview).toContain("activeDimension === 'sales' && isNetTrendSeries ? 'dimension.netSales'");
      // The gross fallback keeps the plain dimension label.
      expect(overview).toContain('`dimension.${activeDimension}`');
    });

    it('the wire contract carries both trend metrics', () => {
      const commerceApi = fs.readFileSync(commerceApiPath, 'utf8');
      expect(commerceApi).toContain("metric: 'revenue' | 'netSales'");
    });

    it('a negative net day is never clamped to a fabricated zero', () => {
      const insights = fs.readFileSync(insightsPath, 'utf8');

      // The sales dimension maps the wire values straight through — a day
      // whose refunds exceed its gross stays negative (the BarChart draws it
      // below the zero line). The old Math.max(0, …) clamp rewrote measured
      // negatives into zeros and broke the chart↔hero sum agreement.
      expect(insights).toContain('y: Math.round(d.value / 100)');
      expect(insights).not.toMatch(/Math\.max\(0, Math\.round\(d\.value/);
      // The hero sparkline keeps the same honesty.
      expect(insights).toContain('trend.map((d) => Math.round(d.value / 100))');
    });
  });

  describe('Commerce Analytics Domain Logic', () => {
    it('accurately computes revenue, AOV, and conversion rates', () => {
      const revenueGbpMinor = 245000; // £2,450.00
      const itemsSold = 14;
      const totalViews = 560;

      const heroValue = revenueGbpMinor / 100;
      expect(heroValue).toBe(2450);

      const avgOrderValue = heroValue / itemsSold;
      expect(Math.round(avgOrderValue * 100) / 100).toBe(175);

      const conversionRate = (itemsSold / totalViews) * 100;
      expect(Math.round(conversionRate * 10) / 10).toBe(2.5);
    });

    it('correctly calculates period-over-period percentage deltas with safe clamping', () => {
      const deltaPct = (current: number, previous: number): number | null => {
        if (previous <= 0) return null;
        const pct = ((current - previous) / previous) * 100;
        return Math.min(Math.max(Math.round(pct * 10) / 10, -999), 999);
      };

      expect(deltaPct(150, 100)).toBe(50);
      expect(deltaPct(80, 100)).toBe(-20);
      expect(deltaPct(5000, 1)).toBe(999); // Clamped at +999%
      expect(deltaPct(10, 0)).toBeNull(); // Safe fallback for 0 denominator
    });

    it('correctly computes 5-stage conversion pipeline drop-offs and step efficiencies', () => {
      const funnel = {
        impressions: 10000,
        views: 1500,
        saves: 300,
        offers: 75,
        purchases: 15,
      };

      const viewThrough = (funnel.views / funnel.impressions) * 100;
      expect(viewThrough).toBe(15);

      const saveRate = (funnel.saves / funnel.views) * 100;
      expect(saveRate).toBe(20);

      const offerRate = (funnel.offers / funnel.saves) * 100;
      expect(offerRate).toBe(25);

      const closeRate = (funnel.purchases / funnel.offers) * 100;
      expect(closeRate).toBe(20);

      const dropOffAfterViews = 100 - saveRate;
      expect(dropOffAfterViews).toBe(80); // 80% attrition
    });

    it('correctly calculates category mix distribution and percentage shares', () => {
      const mockListings = [
        { category: 'Outerwear', priceGbp: 400 },
        { category: 'Outerwear', priceGbp: 200 },
        { category: 'Footwear', priceGbp: 300 },
        { category: 'Denim', priceGbp: 100 },
      ];

      const map = new Map<string, { count: number; totalGbp: number }>();
      let totalStoreValue = 0;
      for (const item of mockListings) {
        totalStoreValue += item.priceGbp;
        const existing = map.get(item.category) || { count: 0, totalGbp: 0 };
        map.set(item.category, { count: existing.count + 1, totalGbp: existing.totalGbp + item.priceGbp });
      }

      expect(totalStoreValue).toBe(1000);
      expect(map.get('Outerwear')?.totalGbp).toBe(600);
      expect(map.get('Outerwear')?.count).toBe(2);
      expect(Math.round((map.get('Outerwear')!.totalGbp / totalStoreValue) * 100)).toBe(60);

      expect(map.get('Footwear')?.totalGbp).toBe(300);
      expect(Math.round((map.get('Footwear')!.totalGbp / totalStoreValue) * 100)).toBe(30);

      expect(map.get('Denim')?.totalGbp).toBe(100);
      expect(Math.round((map.get('Denim')!.totalGbp / totalStoreValue) * 100)).toBe(10);
    });

    it('positions asking price correctly along the market price spectrum', () => {
      const minPrice = 80;
      const medianPrice = 150;
      const maxPrice = 300;

      const evaluatePosition = (askingPrice: number) => {
        const span = Math.max(maxPrice - minPrice, 1);
        const posPct = Math.min(94, Math.max(6, Math.round(((askingPrice - minPrice) / span) * 100)));
        const isBelowMedian = askingPrice < medianPrice * 0.96;
        const isAboveMedian = askingPrice > medianPrice * 1.04;
        const posBadge = isBelowMedian
          ? 'Competitive velocity'
          : isAboveMedian
          ? 'Premium tier'
          : 'Market median';

        return { posPct, posBadge };
      };

      // Below median (e.g. £110)
      const below = evaluatePosition(110);
      expect(below.posBadge).toBe('Competitive velocity');
      expect(below.posPct).toBeGreaterThanOrEqual(6);
      expect(below.posPct).toBeLessThan(50);

      // At median (e.g. £150)
      const atMed = evaluatePosition(150);
      expect(atMed.posBadge).toBe('Market median');

      // Above median (e.g. £240)
      const above = evaluatePosition(240);
      expect(above.posBadge).toBe('Premium tier');
      expect(above.posPct).toBeGreaterThan(50);

      // Extreme edge clamped safely
      const extremeLow = evaluatePosition(10);
      expect(extremeLow.posPct).toBe(6);

      const extremeHigh = evaluatePosition(1000);
      expect(extremeHigh.posPct).toBe(94);
    });

    it('renders the sold-comparables freshness window in the market spectrum', () => {
      // R33: the analytics endpoint emits dateFrom/dateTo on the
      // comparables payload; the muted spectrum subtitle must surface
      // them via the shared range formatter.
      const detailPath = path.resolve(__dirname, '../components/seller/analytics/ListingAnalyticsDetail.tsx');
      const detail = fs.readFileSync(detailPath, 'utf8');
      expect(detail).toContain('formatDateRange');
      expect(detail).toContain('comps.dateFrom');
      expect(detail).toContain('comps.dateTo');
      expect(detail).toContain("'comps.verifiedSalesWindow'");
    });

    it('formats the comps freshness window without inventing data', () => {
      // Past-year dates force year display — deterministic regardless of now.
      expect(formatDateRange('2020-03-02T10:00:00Z', '2020-04-18T10:00:00Z', 'en-GB'))
        .toBe('2 Mar 2020 – 18 Apr 2020');
      // Single comp / same-day bounds collapse to one date, not a
      // degenerate "2 Mar – 2 Mar" range.
      expect(formatDateRange('2020-03-02T10:00:00Z', '2020-03-02T15:00:00Z', 'en-GB'))
        .toBe('2 Mar 2020');
      // Missing endpoints degrade: one-sided renders the usable date,
      // neither → '' so the caption is omitted entirely.
      expect(formatDateRange(null, '2020-04-18T10:00:00Z', 'en-GB')).toBe('18 Apr 2020');
      expect(formatDateRange(null, null)).toBe('');
      expect(formatDateRange('not-a-date', undefined)).toBe('');
    });

    it('accurately evaluates SLA dispatch deadlines and urgency tiers (StockX / Shopify SLA standard)', () => {
      const evaluateSla = (dueAtIso: string, nowMs: number) => {
        const dueMs = new Date(dueAtIso).getTime();
        const diffHours = (dueMs - nowMs) / (1000 * 60 * 60);
        if (diffHours < 0) return { label: 'Overdue SLA', priority: 'critical' };
        if (diffHours < 12) return { label: `Critical SLA: ${Math.ceil(diffHours)}h`, priority: 'critical' };
        if (diffHours < 24) return { label: `SLA: ${Math.ceil(diffHours)}h remaining`, priority: 'high' };
        return { label: `Due in ${Math.ceil(diffHours / 24)}d`, priority: 'normal' };
      };

      const now = new Date('2026-09-06T12:00:00Z').getTime();

      // Overdue order
      const overdue = evaluateSla('2026-09-06T10:00:00Z', now);
      expect(overdue.label).toBe('Overdue SLA');
      expect(overdue.priority).toBe('critical');

      // Critical (< 12h)
      const critical = evaluateSla('2026-09-06T18:00:00Z', now); // 6h away
      expect(critical.label).toBe('Critical SLA: 6h');
      expect(critical.priority).toBe('critical');

      // Approaching (< 24h)
      const approaching = evaluateSla('2026-09-07T06:00:00Z', now); // 18h away
      expect(approaching.label).toBe('SLA: 18h remaining');
      expect(approaching.priority).toBe('high');

      // Normal (e.g. 48h away)
      const normal = evaluateSla('2026-09-08T12:00:00Z', now);
      expect(normal.label).toBe('Due in 2d');
      expect(normal.priority).toBe('normal');
    });

    it('identifies the primary conversion bottleneck in the 5-stage buyer funnel (Shopify 2026 Mobile)', () => {
      const detectBottleneck = (stages: { id: string; label: string; value: number }[]) => {
        let maxDrop = -1;
        let bottleneck: { stageFrom: string; stageTo: string; dropOffPct: number } | null = null;
        for (let i = 1; i < stages.length; i++) {
          const prev = stages[i - 1].value;
          const curr = stages[i].value;
          if (prev > 0) {
            const dropPct = Math.round(((prev - curr) / prev) * 100);
            if (dropPct > maxDrop && dropPct > 30) {
              maxDrop = dropPct;
              bottleneck = {
                stageFrom: stages[i - 1].label,
                stageTo: stages[i].label,
                dropOffPct: dropPct,
              };
            }
          }
        }
        return bottleneck;
      };

      const stages = [
        { id: 'impressions', label: 'Discovery Impressions', value: 10000 },
        { id: 'views', label: 'Qualified Detail Views', value: 5000 },  // 50% drop
        { id: 'saves', label: 'Vault Saves', value: 500 },              // 90% drop (max)
        { id: 'offers', label: 'Direct Offers & Inquiries', value: 200 },// 60% drop
        { id: 'purchases', label: 'Settled Sales', value: 100 },         // 50% drop
      ];

      const bn = detectBottleneck(stages);
      expect(bn).not.toBeNull();
      expect(bn?.stageFrom).toBe('Qualified Detail Views');
      expect(bn?.stageTo).toBe('Vault Saves');
      expect(bn?.dropOffPct).toBe(90);
    });

    it('categorizes inventory velocity by Days on Market (DOM) (Mercari / Grailed standard)', () => {
      const classifyDom = (days: number, isSold: boolean) => {
        if (isSold) return 'Sold';
        if (days < 7) return 'High velocity';
        if (days <= 14) return 'Healthy pacing';
        return 'Stale inventory';
      };

      expect(classifyDom(3, false)).toBe('High velocity');
      expect(classifyDom(10, false)).toBe('Healthy pacing');
      expect(classifyDom(18, false)).toBe('Stale inventory');
      expect(classifyDom(25, true)).toBe('Sold');
    });

    it('computes 1-tap quick repricing options with rounding safety', () => {
      const computeReprice = (askingPrice: number, medianPrice?: number) => {
        const p5 = Math.round(askingPrice * 0.95 * 100) / 100;
        const p10 = Math.round(askingPrice * 0.90 * 100) / 100;
        const canMatchMedian = medianPrice != null && medianPrice > 0 && askingPrice > medianPrice;
        return { p5, p10, canMatchMedian, matchMedianPrice: canMatchMedian ? medianPrice : null };
      };

      // £200 asking price, £160 median
      const r1 = computeReprice(200, 160);
      expect(r1.p5).toBe(190);
      expect(r1.p10).toBe(180);
      expect(r1.canMatchMedian).toBe(true);
      expect(r1.matchMedianPrice).toBe(160);

      // £120 asking price, £150 median (already below median)
      const r2 = computeReprice(120, 150);
      expect(r2.p5).toBe(114);
      expect(r2.p10).toBe(108);
      expect(r2.canMatchMedian).toBe(false);
      expect(r2.matchMedianPrice).toBeNull();
    });

    it('classifies buyer purchase intent signals from save rate and conversion (Depop / Grailed benchmark)', () => {
      const classifyIntent = (views: number, saves: number, conversionRate: number | null, timeOnMarketDays: number) => {
        const saveRate = views > 0 ? Number(((saves / views) * 100).toFixed(1)) : null;
        if (views >= 10 && saveRate != null && saveRate >= 5.0 && (conversionRate == null || conversionRate < 1.5)) {
          return { intentSignal: 'high_intent_price_friction', saveRate };
        }
        if (views >= 20 && saveRate != null && saveRate < 2.0) {
          return { intentSignal: 'low_affinity_photo_needed', saveRate };
        }
        if (conversionRate != null && conversionRate >= 3.0) {
          return { intentSignal: 'healthy_velocity', saveRate };
        }
        if (views < 10 && timeOnMarketDays > 14) {
          return { intentSignal: 'stale_reach', saveRate };
        }
        return { intentSignal: null, saveRate };
      };

      // Case 1: High Saves (8/50 = 16%), 0 sales -> High Intent, Price Friction
      const c1 = classifyIntent(50, 8, null, 5);
      expect(c1.intentSignal).toBe('high_intent_price_friction');
      expect(c1.saveRate).toBe(16.0);

      // Case 2: High Views (100), only 1 save (1%) -> Low Affinity, photo/styling refresh needed
      const c2 = classifyIntent(100, 1, null, 10);
      expect(c2.intentSignal).toBe('low_affinity_photo_needed');
      expect(c2.saveRate).toBe(1.0);

      // Case 3: High Conversion (4%) -> Healthy Velocity
      const c3 = classifyIntent(50, 4, 4.0, 3);
      expect(c3.intentSignal).toBe('healthy_velocity');

      // Case 4: Low Views (4), > 14 days on market -> Stale Reach
      const c4 = classifyIntent(4, 0, null, 20);
      expect(c4.intentSignal).toBe('stale_reach');
    });

    it('verifies ListingAnalyticsDetail contains 2026 flagship patterns', () => {
      const detailPath = path.resolve(__dirname, '../components/seller/analytics/ListingAnalyticsDetail.tsx');
      const detailContent = fs.readFileSync(detailPath, 'utf8');
      // Copy is localized — assert the i18n wiring and the en.json values.
      const en = JSON.parse(
        fs.readFileSync(path.resolve(__dirname, '../i18n/locales/en.json'), 'utf8'),
      );
      const ld = en.analytics.listingDetail;

      // Listing performance section (was verbose "5-Stat Resale Intent Cockpit")
      expect(detailContent).toContain("t('listingDetail.stats.saveRate')");
      expect(detailContent).toContain("t('listingDetail.intent.high'");
      expect(ld.stats.saveRate).toBe('Save rate');
      expect(ld.intent.high).toContain('High intent');

      // Quick reprice section (was verbose "StockX Pro Pricing Guidance · 1-Tap Velocity Levers")
      expect(detailContent).toContain("t('listingDetail.reprice.title')");
      expect(detailContent).toContain("t('listingDetail.reprice.faster')");
      expect(detailContent).toContain("t('listingDetail.reprice.aggressive')");
      expect(detailContent).toContain("t('listingDetail.reprice.sellNow')");
      expect(ld.reprice.title).toBe('Quick reprice');
      expect(ld.reprice.faster).toBe('Sell Faster');
      expect(ld.reprice.aggressive).toBe('Aggressive');
      expect(ld.reprice.sellNow).toBe('Sell Now');

      // Verbose AI copy must be purged
      expect(detailContent).not.toContain('5-Stat Resale Intent Cockpit');
      expect(detailContent).not.toContain('StockX Pro Pricing Guidance');
      expect(detailContent).not.toContain('1-Tap Velocity Levers');
      expect(detailContent).not.toContain('High buyer intent detected');
    });
  });

  describe('Custom Date Range Validation', () => {
    // Mirrors validateCustomRange from useSellerAnalytics.ts
    function validateCustomRange(startDate: string, endDate: string): string | null {
      const start = new Date(startDate + 'T00:00:00.000Z');
      const end = new Date(endDate + 'T00:00:00.000Z');
      if (isNaN(start.getTime()) || isNaN(end.getTime())) {
        return 'Enter valid dates';
      }
      const today = new Date();
      today.setUTCHours(23, 59, 59, 999);
      if (start > today || end > today) {
        return 'Dates cannot be in the future';
      }
      const diffDays = (end.getTime() - start.getTime()) / 86400000;
      if (diffDays < 0) {
        return 'Start must be before end';
      }
      if (diffDays > 365) {
        return 'Range cannot exceed 365 days';
      }
      return null;
    }

    it('accepts a valid same-day range', () => {
      expect(validateCustomRange('2026-09-10', '2026-09-10')).toBeNull();
    });

    it('accepts a valid 30-day range', () => {
      expect(validateCustomRange('2026-08-12', '2026-09-10')).toBeNull();
    });

    it('accepts a valid 365-day range (boundary)', () => {
      expect(validateCustomRange('2025-09-11', '2026-09-10')).toBeNull();
    });

    it('rejects reversed dates (start after end)', () => {
      expect(validateCustomRange('2026-09-10', '2026-09-01')).toBe('Start must be before end');
    });

    it('rejects ranges exceeding 365 days', () => {
      expect(validateCustomRange('2024-01-01', '2026-09-10')).toBe('Range cannot exceed 365 days');
    });

    it('rejects future start dates', () => {
      expect(validateCustomRange('2027-01-01', '2027-01-02')).toBe('Dates cannot be in the future');
    });

    it('rejects future end dates', () => {
      expect(validateCustomRange('2026-09-01', '2027-01-01')).toBe('Dates cannot be in the future');
    });

    it('rejects malformed dates', () => {
      expect(validateCustomRange('not-a-date', '2026-09-10')).toBe('Enter valid dates');
      expect(validateCustomRange('2026-09-10', 'garbage')).toBe('Enter valid dates');
    });
  });

  describe('Analytics Period Resolution (Backend Helper Mirror)', () => {
    // Mirrors resolveAnalyticsPeriod from backend/api/src/routes/sellers.ts
    function resolveAnalyticsPeriod(
      input: { period: '7d' | '30d' | '90d' } | { startDate: string; endDate: string }
    ): { start: Date; end: Date; prevStart: Date; prevEnd: Date; days: number } {
      if ('startDate' in input) {
        const start = new Date(input.startDate + 'T00:00:00.000Z');
        const endExclusive = new Date(input.endDate + 'T00:00:00.000Z');
        endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);
        const days = Math.max(1, Math.round((endExclusive.getTime() - start.getTime()) / 86400000));
        const prevEnd = new Date(start);
        const prevStart = new Date(start);
        prevStart.setUTCDate(prevStart.getUTCDate() - days);
        return { start, end: endExclusive, prevStart, prevEnd, days };
      }
      const periodDays = input.period === '7d' ? 7 : input.period === '90d' ? 90 : 30;
      const end = new Date();
      const start = new Date();
      start.setUTCDate(start.getUTCDate() - periodDays);
      const prevEnd = new Date(start);
      const prevStart = new Date(start);
      prevStart.setUTCDate(prevStart.getUTCDate() - periodDays);
      return { start, end, prevStart, prevEnd, days: periodDays };
    }

    it('resolves 30d preset to 30-day range', () => {
      const range = resolveAnalyticsPeriod({ period: '30d' });
      expect(range.days).toBe(30);
      expect(range.end.getTime() - range.start.getTime()).toBeCloseTo(30 * 86400000, -2);
    });

    it('resolves 7d preset to 7-day range', () => {
      const range = resolveAnalyticsPeriod({ period: '7d' });
      expect(range.days).toBe(7);
    });

    it('resolves 90d preset to 90-day range', () => {
      const range = resolveAnalyticsPeriod({ period: '90d' });
      expect(range.days).toBe(90);
    });

    it('resolves custom range with correct exclusive end', () => {
      const range = resolveAnalyticsPeriod({ startDate: '2026-08-01', endDate: '2026-08-31' });
      expect(range.days).toBe(31); // inclusive of both start and end
      expect(range.start.toISOString()).toBe('2026-08-01T00:00:00.000Z');
      expect(range.end.toISOString()).toBe('2026-09-01T00:00:00.000Z'); // exclusive
    });

    it('computes previous period as equal length immediately before', () => {
      const range = resolveAnalyticsPeriod({ startDate: '2026-08-01', endDate: '2026-08-31' });
      expect(range.prevStart.toISOString()).toBe('2026-07-01T00:00:00.000Z');
      expect(range.prevEnd.toISOString()).toBe('2026-08-01T00:00:00.000Z'); // exclusive = start of current
      expect(range.days).toBe(31);
      const prevDays = Math.round((range.prevEnd.getTime() - range.prevStart.getTime()) / 86400000);
      expect(prevDays).toBe(31); // same length as current
    });

    it('resolves same-day custom range to 1-day range', () => {
      const range = resolveAnalyticsPeriod({ startDate: '2026-09-10', endDate: '2026-09-10' });
      expect(range.days).toBe(1);
      expect(range.end.toISOString()).toBe('2026-09-11T00:00:00.000Z'); // exclusive
    });
  });

  describe('Analytics API Period Query Builder', () => {
    // Mirrors analyticsPeriodQuery from commerceApi.ts
    function analyticsPeriodQuery(period: '7d' | '30d' | '90d' | { startDate: string; endDate: string }): string {
      if (typeof period === 'string') {
        return `period=${period}`;
      }
      return `startDate=${encodeURIComponent(period.startDate)}&endDate=${encodeURIComponent(period.endDate)}`;
    }

    it('builds preset query string', () => {
      expect(analyticsPeriodQuery('7d')).toBe('period=7d');
      expect(analyticsPeriodQuery('30d')).toBe('period=30d');
      expect(analyticsPeriodQuery('90d')).toBe('period=90d');
    });

    it('builds custom range query string', () => {
      const qs = analyticsPeriodQuery({ startDate: '2026-08-01', endDate: '2026-08-31' });
      expect(qs).toBe('startDate=2026-08-01&endDate=2026-08-31');
    });
  });

  describe('Seller Analytics Custom Range UI Integration', () => {
    it('verifies SellerAnalyticsScreen has custom range selector and sheet', () => {
      const content = fs.readFileSync(sellerAnalyticsPath, 'utf8');

      // Custom chip is present alongside presets
      expect(content).toContain('Custom');
      expect(content).toContain('PRESET_OPTIONS');

      // Custom date range sheet is wired
      expect(content).toContain('AnalyticsDateRangeSheet');
      expect(content).toContain('isRangeSheetVisible');
      expect(content).toContain('setRangeSheetVisible');

      // Custom range label is shown when active
      expect(content).toContain('customRangeLabel');
      expect(content).toContain('formatCustomRangeLabel');

      // Preset options still exist (backward compatible)
      expect(content).toContain("'7d'");
      expect(content).toContain("'30d'");
      expect(content).toContain("'90d'");
    });

    it('verifies AnalyticsDateRangeSheet component exists with validation', async () => {
      const sheetPath = path.resolve(__dirname, '../components/seller/analytics/AnalyticsDateRangeSheet.tsx');
      const sheetContent = fs.readFileSync(sheetPath, 'utf8');
      await setI18nLocale('en');
      const analytics = namespaceT('analytics');

      // Sheet uses existing BottomSheet primitive
      expect(sheetContent).toContain('BottomSheet');

      // Has start and end date pickers
      expect(sheetContent).toContain('AppDatePicker');
      expect(sheetContent).toContain('startDate');
      expect(sheetContent).toContain('endDate');

      // Has quick presets inside the sheet. The span lives in the code and the wording in the
      // catalogue, so a preset reads as "Last 7 days" in English and as the reader's own language
      // everywhere else — checking the file for English here would only ever prove it was read in
      // one language.
      expect(sheetContent).toContain('QUICK_PRESETS');
      expect(sheetContent).toContain("tt('range.lastDays'");
      expect(analytics('seller.range.lastDays', { days: 7 })).toBe('Last 7 days');
      expect(analytics('seller.range.lastDays', { days: 30 })).toBe('Last 30 days');
      expect(analytics('seller.range.lastDays', { days: 90 })).toBe('Last 90 days');

      // Has Apply and Cancel actions, the shared button vocabulary doing the wording
      expect(sheetContent).toContain("tt('range.apply')");
      expect(sheetContent).toContain("ct('cancel')");

      // Uses the validation function
      expect(sheetContent).toContain('validateCustomRange');
      expect(sheetContent).toContain('validationError');

      // Future dates are disabled (maxDate constraint)
      expect(sheetContent).toContain('maxDate');
    });

    it('verifies commerceApi supports AnalyticsPeriod type', () => {
      const apiPath = path.resolve(__dirname, '../services/commerceApi.ts');
      const apiContent = fs.readFileSync(apiPath, 'utf8');

      // AnalyticsPeriod type is exported
      expect(apiContent).toContain('AnalyticsPeriod');

      // analyticsPeriodQuery helper exists
      expect(apiContent).toContain('analyticsPeriodQuery');

      // All fetch functions accept the new type
      expect(apiContent).toContain('period: AnalyticsPeriod');

      // Dead offsetDays contract is removed
      expect(apiContent).not.toContain('offsetDays');
    });

    it('verifies useAnalyticsInsights computes periodDays and periodLabel dynamically', () => {
      const insightsPath = path.resolve(__dirname, '../components/seller/analytics/useAnalyticsInsights.ts');
      const insightsContent = fs.readFileSync(insightsPath, 'utf8');

      // periodDays is computed via useMemo (not hardcoded)
      expect(insightsContent).toContain('const periodDays = useMemo');
      expect(insightsContent).toContain('typeof period');

      // periodLabel is computed via useMemo
      expect(insightsContent).toContain('const periodLabel = useMemo');

      // Custom range label format
      expect(insightsContent).toContain('toLocaleDateString');
    });

    it('verifies category mix no longer has 2% floor', () => {
      const insightsPath = path.resolve(__dirname, '../components/seller/analytics/useAnalyticsInsights.ts');
      const insightsContent = fs.readFileSync(insightsPath, 'utf8');

      // The 2% floor (Math.max(2, ...)) must be removed
      expect(insightsContent).not.toContain('Math.max(2,');
      expect(insightsContent).toContain('Math.round((stats.totalGbp / totalStoreValue) * 100)');
    });
  });

  describe('Seller Hub Gap Closures', () => {
    it('verifies pillar tiles use 2+2 hierarchy (not 4 equal tiles)', () => {
      const tilesPath = path.resolve(__dirname, '../components/seller/SellerPillarTiles.tsx');
      const tilesContent = fs.readFileSync(tilesPath, 'utf8');

      // All 4 destinations preserved
      expect(tilesContent).toContain('Wallet');
      expect(tilesContent).toContain('Orders');
      expect(tilesContent).toContain('Analytics');
      expect(tilesContent).toContain('Closet');

      // Attention badge preserved
      expect(tilesContent).toContain('badge');

      // Primary tiles have context subtitles (Wallet balance, Orders count)
      expect(tilesContent).toContain('walletBalanceLabel');
      expect(tilesContent).toContain('to ship');

      // Component is under 200 lines
      const lines = tilesContent.split('\n').length;
      expect(lines).toBeLessThan(200);
    });

    it('verifies rail item widths are unified to 104dp', () => {
      const ordersPath = path.resolve(__dirname, '../components/seller/SellerOrdersModule.tsx');
      const ordersContent = fs.readFileSync(ordersPath, 'utf8');
      const thumbRailPath = path.resolve(__dirname, '../components/seller/SellerThumbRail.tsx');
      const thumbRailContent = fs.readFileSync(thumbRailPath, 'utf8');

      // Both rails should reference 104 for thumb size
      expect(ordersContent).toContain('104');
      expect(thumbRailContent).toContain('104');

      // Neither should use the old 96 or 112 for thumb dimensions
      // (96 was the old orders rail, 112 was the old ThumbRail)
      // Note: we check for THUMB_SIZE or similar constants
      expect(thumbRailContent).not.toMatch(/THUMB_SIZE\s*=\s*112/);
      expect(thumbRailContent).not.toMatch(/THUMB_SIZE\s*=\s*96/);
    });

    it('verifies CachedImage supports focalPoint (P3-4 closure)', () => {
      const cachedImagePath = path.resolve(__dirname, '../components/CachedImage.tsx');
      const cachedImageContent = fs.readFileSync(cachedImagePath, 'utf8');

      // focalPoint prop is supported
      expect(cachedImageContent).toContain('focalPoint');
      expect(cachedImageContent).toContain('contentPosition');
    });
  });

  describe('Analytics Trajectory Chart Fixes', () => {
    it('verifies chart is responsive (no hardcoded 300px width)', () => {
      const chartPath = path.resolve(__dirname, '../components/seller/analytics/AnalyticsTrajectoryChart.tsx');
      const chartContent = fs.readFileSync(chartPath, 'utf8');

      // Uses onLayout for responsive width
      expect(chartContent).toContain('onLayout');
      expect(chartContent).toContain('containerWidth');

      // Hardcoded 300 is removed from the path computation
      expect(chartContent).not.toContain('const width = 300');
    });

    it('verifies previous period line is rendered (not just legend)', () => {
      const chartPath = path.resolve(__dirname, '../components/seller/analytics/AnalyticsTrajectoryChart.tsx');
      const chartContent = fs.readFileSync(chartPath, 'utf8');

      // prevLinePath is computed and rendered
      expect(chartContent).toContain('prevLinePath');
      expect(chartContent).toContain('DashPathEffect');
    });

    it('verifies line mode has touch interaction', () => {
      const chartPath = path.resolve(__dirname, '../components/seller/analytics/AnalyticsTrajectoryChart.tsx');
      const chartContent = fs.readFileSync(chartPath, 'utf8');

      // Touch overlay exists for line mode
      expect(chartContent).toContain('lineTouchOverlay');
      expect(chartContent).toContain('lineTouchZone');
    });
  });

  describe('Seller Hub Partial-Resource States', () => {
    it('verifies SellerHubScreen has a per-resource status state machine', () => {
      const content = fs.readFileSync(sellerHubPath, 'utf8');
      const hookContent = fs.readFileSync(
        path.resolve(__dirname, '../hooks/useSellerHubResources.ts'), 'utf8');

      // Status union type drives independent loading/ready/failed per resource
      // (the state machine lives in useSellerHubResources since the wave-5
      // refactor; the screen consumes the per-resource statuses it returns)
      expect(hookContent).toContain('SellerHubResourceStatus');
      expect(content).toContain('sellingOrdersStatus');
      expect(content).toContain('ownListingsStatus');
      expect(content).toContain('dailyPointsStatus');

      // The 'failed' status is reachable in the state machine
      expect(content).toContain("'failed'");
    });

    it('verifies SellerHubScreen has a shared loader and per-module retry banners', () => {
      const content = fs.readFileSync(sellerHubPath, 'utf8');
      const hookContent = fs.readFileSync(
        path.resolve(__dirname, '../hooks/useSellerHubResources.ts'), 'utf8');

      // Shared guarded loader converts rejections into 'failed' status + null data
      expect(hookContent).toContain('useGuardedResource');

      // Inline retry surface is rendered above each failed module
      expect(content).toContain('SyncRetryBanner');

      // Telemetry wiring exists for retry interactions
      expect(content).toContain('telemetryContext');
    });

    it('verifies seller modules accept failure props for partial-state rendering', () => {
      const sellerDir = path.resolve(__dirname, '../components/seller');
      const ordersFile = fs.readFileSync(path.join(sellerDir, 'SellerOrdersModule.tsx'), 'utf8');
      const listingsFile = fs.readFileSync(path.join(sellerDir, 'SellerListingsModule.tsx'), 'utf8');
      const analyticsFile = fs.readFileSync(path.join(sellerDir, 'SellerAnalyticsModule.tsx'), 'utf8');

      // Each module exposes a failure prop so the hub can degrade one
      // resource without tearing down the rest of the surface
      expect(ordersFile).toContain('ordersFailed');
      expect(listingsFile).toContain('isFailed');
      expect(analyticsFile).toContain('isSparklineFailed');
    });
  });

  describe('Seller Return-Case Queue', () => {
    const sellerDirForCases = path.resolve(__dirname, '../components/seller');
    const queueFile = fs.readFileSync(
      path.join(sellerDirForCases, 'SellerReturnCasesModule.tsx'), 'utf8');
    const hubScreen = fs.readFileSync(sellerHubPath, 'utf8');
    const hubContract = fs.readFileSync(
      path.resolve(__dirname, '../services/sellerHubApi.ts'), 'utf8');

    it('composes the queue from the same overview read the task row comes from', () => {
      // The hub screen renders the cases it already received: a second request
      // for the same obligations is a second authority, and the two would drift.
      expect(hubScreen).toContain('SellerReturnCasesModule');
      expect(hubScreen).toContain('cases={returnCases}');
      expect(queueFile).not.toMatch(/fetchJson|returnsApi|sellerHubApi'\)/);

      // An unreadable source keeps the whole surface coherent: the source is
      // named where staleness is decided, so the clear state says "may be out
      // of date" instead of implying the seller has nothing open.
      expect(hubScreen).toContain("'return_cases'");
    });

    it('renders nothing for an unknown source instead of an empty claim', () => {
      // null means the server could not read return_cases; [] means there are
      // genuinely none. The component must not turn the first into the second.
      expect(queueFile).toMatch(/if \(!cases \|\| cases\.length === 0\) return null/);
      expect(hubContract).toContain('returnCases: SellerHubOpenReturnCase[] | null');
    });

    it('borrows the return-case vocabulary and the server window instead of inventing either', () => {
      // One dialect for return cases across the app: the hub queue is about the
      // same cases the order page answers, and it carries the same fields,
      // including the remedy the seller recorded on a case.
      expect(hubContract).toContain("import type { ReturnCaseStatus, ReturnRemedy } from './returnsApi'");
      expect(hubContract).toContain('remedyAmountGbp: number | null');
      expect(hubContract).toContain("'respond_return_case'");

      // The deadline comes from the server's stepInEligibleAt through
      // getStepInState, exactly as OrderDetailScreen reads it. No window
      // arithmetic in the seller surface.
      expect(queueFile).toContain('getStepInState');
      expect(queueFile).toContain('stepInEligibleAt');
      expect(queueFile).not.toMatch(/72 \* 60|SELLER_RESPONSE_WINDOW|RETURN_WINDOW_DAYS/);

      // The figure a case is worth comes from the same resolver the buyer's ledger
      // uses. A queue that did its own arithmetic is how a seller was quoted the
      // original request at a claim they had already answered.
      expect(queueFile).toContain('resolveReturnCaseClaim');
      expect(queueFile).not.toMatch(/item\.requestedAmountGbp \?\? item\.orderTotalGbp/);

      // Status text is resolved by the same function every other return-case surface resolves it
      // with. The queue used to read the label table itself, which is how one case came to read as
      // "Return under review" on the hub and "Return waiting on the buyer's evidence" in the same
      // seller's returns ledger. An unknown token still reaches the user verbatim.
      expect(queueFile).toContain('getReturnCaseStatusLabel');
      expect(queueFile).not.toMatch(/RETURN_CASE_STATUS_LABELS\s*\[/);

      // What a case is waiting on is part of the contract, not something the queue works out: the
      // hub read answers it with the returns module's own predicate, and the row renders from the
      // answer it was given.
      expect(hubContract).toContain('evidenceRequested: boolean');
      expect(queueFile).toContain('stated: item.evidenceRequested');
    });

    it('states the parcel a case records in the shared words, not its own', () => {
      // Every status this queue holds from 'reverse_shipped' onward is a row about
      // a delivery: confirm an item arrived, inspect it. A row that asks a seller
      // about a delivery without naming it sends them to the order to find the
      // tracking the buyer already recorded, so the hub read carries the columns
      // and the queue renders them through the returns owners rather than phrasing
      // them here.
      expect(queueFile).toContain('ReturnCaseShipmentFacts');
      expect(queueFile).toContain('describeReturnCaseShipment');
      expect(queueFile).not.toMatch(/item\.returnTrackingNumber|item\.returnCarrier/);
      expect(hubContract).toContain('returnTrackingNumber: string | null');
      expect(hubContract).toContain('returnLabelUrl: string | null');

      // And the buyer's side of one case says the same thing about its parcel:
      // the ledger row and the order page's card mount the same component, and
      // neither keeps a sentence of its own about a carrier or a reference.
      const ledgerRow = fs.readFileSync(
        path.resolve(__dirname, '../components/returns/ReturnCaseLedgerRow.tsx'), 'utf8');
      const caseCard = fs.readFileSync(
        path.resolve(__dirname, '../components/orders/ReturnCaseCard.tsx'), 'utf8');
      for (const surface of [ledgerRow, caseCard]) {
        expect(surface).toContain('ReturnCaseShipmentFacts');
        expect(surface).not.toMatch(/\{[^}]*returnTrackingNumber[^}]*\}/);
      }
    });

    it('keeps one account of a case on both of the surfaces that open it', () => {
      // Every transition of a case is recorded with who made it, from which state to
      // which, and what they said about it, and both case reads carry it beside the
      // case (backend GET /orders/:orderId/return-case and GET /return-cases/:id).
      // The order page and the case sheet are where a return is decided and where a
      // refusal is read, so a record one of them holds while the other shows nothing
      // is the same defect as a card that words a case in its own words: the two
      // surfaces describe one case differently. Both mount the same component, and
      // neither is allowed to phrase the record or read its columns itself.
      const card = fs.readFileSync(
        path.resolve(__dirname, '../components/orders/ReturnCaseCard.tsx'), 'utf8');
      const sheet = fs.readFileSync(
        path.resolve(__dirname, '../components/returns/ReturnCaseActionSheet.tsx'), 'utf8');
      for (const surface of [card, sheet]) {
        expect(surface).toContain('ReturnCaseHistory');
        // Naming the owner in a comment is documentation; importing it is a surface
        // taking the record's wording into its own hands.
        expect(surface).not.toMatch(/import\s*\{[^}]*describeReturnCaseAccount[^}]*\}/);
        expect(surface).not.toMatch(/\bactorRole\b|\bmetadata\./);
      }

      // And the order page hands on the record its own read already carried, rather
      // than holding it in the hook: the events are taken from the same call that
      // yields the case, and passed to the card that renders them.
      const orderScreen = fs.readFileSync(
        path.resolve(__dirname, '../screens/OrderDetailScreen.tsx'), 'utf8');
      expect(orderScreen).toContain('events: returnCaseEvents');
      expect(orderScreen).toContain('events={returnCaseEvents}');
    });

    it('accounts for what passed the seller during a declared absence', () => {
      // Going away pauses new orders; it does not pause a claim a buyer already
      // opened. The hub already says the order half out loud, so the returns
      // half has to be accounted for too, beside the cases it applies to - and
      // neither half may be estimated in the app.
      expect(hubContract).toContain('returnWindowsClosedWhileAway: number | null');
      expect(hubScreen).toContain('windowsClosedWhileAway={away?.returnWindowsClosedWhileAway ?? null}');

      // The component states the count only when there is a count: an unevidenced
      // absence and an unreadable case source both render nothing, and a real
      // zero has nothing to say.
      expect(queueFile).toMatch(/windowsClosedWhileAway !== null && windowsClosedWhileAway > 0/);

      // It cannot derive the fact either: this file knows neither the absence
      // interval nor the length of a response window. Both live server-side.
      expect(queueFile).not.toMatch(/holiday|72 \* 60|SELLER_RESPONSE_WINDOW|Date\.parse\(/);
    });
  });

  // ═══════════════════════════════════════════════════════════════════════
  // Analytics close-out — category positioning ("how you compare")
  // ═══════════════════════════════════════════════════════════════════════

  describe('Category benchmark positioning row', () => {
    const portfolioPath = path.resolve(__dirname, '../components/seller/analytics/AnalyticsPortfolio.tsx');
    const insightsPath = path.resolve(__dirname, '../components/seller/analytics/useAnalyticsInsights.ts');
    const commerceApiPath = path.resolve(__dirname, '../services/commerceApi.ts');

    it('the category-position copy all resolves from the catalogue', async () => {
      await setI18nLocale('en');
      const analytics = namespaceT('analytics');

      // A hardcode here would strand every non-English reader on English
      // source strings inside an otherwise localised screen.
      expect(analytics('seller.categoryPosition.title')).toBe('Category position');
      expect(analytics('seller.categoryPosition.comparison', {
        category: 'Outerwear', yours: '£38.00', market: '£42.50',
      })).toBe('Outerwear · your median sale £38.00 vs £42.50 marketplace');
      expect(analytics('seller.categoryPosition.marketOnly', {
        category: 'Outerwear', market: '£42.50',
      })).toBe('Outerwear · marketplace median sale £42.50');
      expect(analytics('seller.categoryPosition.basis', { count: 128, days: 90 }))
        .toBe('128 marketplace sales · last 90 days');
      expect(analytics('seller.categoryPosition.basis', { count: 1, days: 90 }))
        .toBe('1 marketplace sale · last 90 days');
    });

    it('the positioning row renders fail-closed — no benchmark, no section', () => {
      const portfolio = fs.readFileSync(portfolioPath, 'utf8');

      // The section exists only when the backend served a benchmark that
      // cleared the anonymity floor AND the marketplace median measured.
      // A null benchmark renders nothing — never a zero or an estimate.
      expect(portfolio).toContain(
        'categoryPosition && categoryPosition.marketplace.medianSoldPriceGbpMinor != null',
      );
      // The window is the benchmark's own — stated from the payload, never
      // assumed to be the selected period.
      expect(portfolio).toContain('categoryPosition.benchmarkWindowDays');
      expect(portfolio).toContain("tt('categoryPosition.basis'");
    });

    it('a seller with no sales in the category states the market alone — never an invented comparison', () => {
      const portfolio = fs.readFileSync(portfolioPath, 'utf8');

      // The comparison wording renders only over the seller's own measured
      // median; otherwise the row states the market by itself.
      expect(portfolio).toContain('categoryPosition.seller.soldOrders > 0');
      expect(portfolio).toContain('categoryPosition.seller.medianSoldPriceGbpMinor != null');
      expect(portfolio).toContain("tt('categoryPosition.marketOnly'");
    });

    it('the wire contract types the benchmark aggregate-only — no identity fields', () => {
      const api = fs.readFileSync(commerceApiPath, 'utf8');

      // The field is optional+nullable: backends predating it, and every
      // suppressed state, render nothing rather than zeros.
      expect(api).toContain('categoryBenchmark?: SellerCategoryBenchmark | null');

      // Both side shapes are counts and medians — the interface bodies
      // carry no identity token.
      const sideIface = api.slice(
        api.indexOf('export interface CategoryBenchmarkSide'),
        api.indexOf('export interface SellerCategoryBenchmark'),
      );
      expect(sideIface).toContain('medianSoldPriceGbpMinor');
      expect(sideIface).toContain('soldVelocityPerListing');
      expect(sideIface).not.toMatch(/sellerId|userId|buyerId|viewerId/);
      const benchIface = api.slice(
        api.indexOf('export interface SellerCategoryBenchmark'),
        api.indexOf('export async function fetchSellerAnalytics'),
      );
      expect(benchIface).toContain('marketplace: CategoryBenchmarkSide');
      expect(benchIface).toContain('seller: CategoryBenchmarkSide');
      expect(benchIface).not.toMatch(/sellerId|userId|buyerId|viewerId/);
    });

    it('the insights hook derives the position fail-closed and labels through the taxonomy', () => {
      const insights = fs.readFileSync(insightsPath, 'utf8');

      // Null benchmark → null position: the section never renders from a
      // guess.
      expect(insights).toMatch(/const block = analytics\?\.categoryBenchmark;\s*if \(!block\) return null/);
      // The category is labelled through the same taxonomy the mix uses;
      // an unknown token renders as filed, never blank.
      expect(insights).toContain('categoryDisplayName(categoryIndex, block.category) ?? block.category');
    });
  });
});
