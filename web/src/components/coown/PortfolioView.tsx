'use client';

/**
 * Co-Own portfolio — orchestrator. Summary over positions, resting orders,
 * distribution history. Every number derives from the shared fixtures via
 * the coown query hooks; order cancellation goes through the shared
 * cancel mutation (fixture cache write / live POST).
 */

import { useMemo } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { EmptyState } from '@/components/ui/EmptyState';
import { useToast } from '@/components/ui/Toast';
import { useSession } from '@/lib/session/SessionProvider';
import { DATA_MODE } from '@/lib/api/client';
import { useOnlineStatus } from '@/lib/offline';
import {
  useCoOwnAssets,
  useCoOwnOrders,
  useCoOwnPortfolioHistory,
  useCoOwnPortfolioMeta,
  useCoOwnPositions,
  useDistributionReceipts,
  useMyIssuances,
} from '@/lib/hooks/coown-queries';
import { useCancelCoOwnOrder } from '@/components/trading/useCoOwnTrading';
import { PortfolioSummary } from './PortfolioSummary';
import { DistributionsTable } from './DistributionsTable';
import { PortfolioSkeleton } from './PortfolioSkeleton';
import { useEvaluateCoOwnAlerts } from './alertStore';
import { PortfolioPositionsSection } from './portfolio/PortfolioPositionsSection';
import { PortfolioOrdersSection } from './portfolio/PortfolioOrdersSection';
import { PortfolioIssuancesSection } from './portfolio/PortfolioIssuancesSection';
import { PortfolioSettlementsSection } from './portfolio/PortfolioSettlementsSection';
import { PortfolioActivitySection } from './portfolio/PortfolioActivitySection';
import { PortfolioHistorySection } from './portfolio/PortfolioHistorySection';
import { PortfolioInsights } from './portfolio/PortfolioInsights';
import { PortfolioSectionState } from './portfolio/PortfolioSectionState';
import { portfolioIncome, portfolioRows, portfolioTotals, sortPortfolioRows } from './portfolio/portfolioViewModel';

export function PortfolioView() {
  const router = useRouter();
  const { isGuest, sessionLoading } = useSession();
  const { isOffline } = useOnlineStatus();
  const assetsQ = useCoOwnAssets();
  const positionsQ = useCoOwnPositions();
  const ordersQ = useCoOwnOrders();
  const receiptsQ = useDistributionReceipts();
  const portfolioMetaQ = useCoOwnPortfolioMeta();
  // The daily valuation series — an augmentation of this surface, never
  // a dependency: a failed read degrades the history section only.
  const historyQ = useCoOwnPortfolioHistory();
  // Subscribed here only so the rail's section index knows whether the
  // issuances block mounts — the section itself reads the same cached
  // query, so this is a shared subscription, not a second fetch.
  const issuancesQ = useMyIssuances();
  const { cancelOrder: cancel } = useCancelCoOwnOrder();
  const { show } = useToast();

  // Session fills flow through the same assets snapshot — alerts evaluate
  // on this surface too, not only on the alerts page.
  useEvaluateCoOwnAlerts();

  const titleFor = useMemo(() => {
    const map = new Map((assetsQ.data ?? []).map((a) => [a.id, a.title] as const));
    for (const position of positionsQ.data ?? []) {
      if (position.title) map.set(position.assetId, position.title);
    }
    return (assetId: string) => map.get(assetId) ?? 'Unknown asset';
  }, [assetsQ.data, positionsQ.data]);

  const rows = useMemo(() => sortPortfolioRows(
    portfolioRows(positionsQ.data ?? [], assetsQ.data ?? [], DATA_MODE === 'live'), 'value', 'desc',
  ), [assetsQ.data, positionsQ.data]);
  const partial = portfolioMetaQ.data?.partial === true;
  const positionsLoading = positionsQ.isPending && positionsQ.data === undefined;
  const positionsComplete = positionsQ.data !== undefined && !positionsQ.isError && !partial;
  const income = useMemo(() => portfolioIncome(
    receiptsQ.data ?? [], receiptsQ.data !== undefined && !receiptsQ.isError,
    new Date().getFullYear(), DATA_MODE === 'live',
  ), [receiptsQ.data, receiptsQ.isError]);
  const summary = useMemo(() => ({
    ...portfolioTotals(rows, positionsQ.data ?? [], positionsComplete),
    incomeYtd: income.ytd, incomeYear: income.year,
  }), [rows, positionsQ.data, positionsComplete, income]);

  // Resting orders vs terminal ones — the cache marks 'filled' /
  // 'cancelled'; those surface below in the order history so a cancelled
  // order never just vanishes.
  const openOrders = useMemo(
    () => (ordersQ.data ?? []).filter((o) => o.status === 'open' || o.status === 'partially_filled'),
    [ordersQ.data],
  );
  const terminalOrders = useMemo(
    () => (ordersQ.data ?? []).filter((o) => o.status === 'filled' || o.status === 'cancelled'),
    [ordersQ.data],
  );

  const cancelOrder = async (id: string) => {
    try {
      const ok = await cancel(id);
      show(
        ok ? 'Order cancelled — unfilled units released' : "Couldn't cancel this order",
        ok ? 'success' : 'error',
      );
    } catch (err) {
      // Live mode throws — surface the backend's refusal verbatim.
      show(err instanceof Error ? err.message : "Couldn't cancel this order", 'error');
    }
  };

  if (sessionLoading) return <PortfolioSkeleton />;

  // Positions and orders are account-bound — guests sign in rather than
  // read the demo identity's holdings.
  if (isGuest) {
    return (
      <div className="mx-auto w-full max-w-board px-4 pb-20 pt-8 sm:px-6 md:pt-10 lg:max-w-shell">
        <EmptyState
          icon="layers"
          title="Sign in to see your portfolio"
          subtitle="Co-Own positions, orders and income live behind your account."
          actionLabel="Sign in"
          onAction={() => router.push('/auth')}
        />
      </div>
    );
  }

  const hasPositions = rows.length > 0;

  // The rail's section index — every link points at a block that is
  // actually mounted below, so the conditional sections mirror their
  // own render conditions (issuances hide entirely for non-issuers,
  // income only exists once receipts land or the read fails).
  const showOrders = openOrders.length + terminalOrders.length > 0 || ordersQ.isError || ordersQ.isPending;
  const showIssuances =
    issuancesQ.isLoading || issuancesQ.isError || (issuancesQ.data ?? []).length > 0;
  const showIncome = receiptsQ.isPending || receiptsQ.isError || (receiptsQ.data ?? []).length > 0;
  const sectionLinks: { id: string; label: string }[] = [
    { id: 'portfolio-positions', label: 'Positions' },
    ...(hasPositions ? [{ id: 'portfolio-insights', label: 'Insights' }] : []),
    ...(showOrders ? [{ id: 'portfolio-orders', label: 'Orders' }] : []),
    ...(showIssuances ? [{ id: 'portfolio-issuances', label: 'Issued markets' }] : []),
    ...(showIncome ? [{ id: 'portfolio-income', label: 'Income' }] : []),
    { id: 'portfolio-settlements', label: 'Settlements' },
    { id: 'portfolio-activity', label: 'Activity' },
  ];

  return (
    <div className="mx-auto w-full max-w-board px-4 pb-20 pt-8 sm:px-6 md:pt-10 lg:max-w-shell">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <h1 className="text-editorial-display text-text-primary">Portfolio</h1>
          <p className="mt-2 text-meta text-text-secondary">
            {hasPositions && positionsComplete ? (
              <>
                <span className="tnum">{rows.length}</span>{' '}
                {rows.length === 1 ? 'position' : 'positions'} across the Co-Own market
              </>
            ) : (
              'Your fractional holdings, income and resting orders'
            )}
          </p>
        </div>
        <nav aria-label="Portfolio" className="flex items-center gap-5">
          <Link
            href="/co-own/distributions"
            className="text-body font-medium text-text-secondary underline-offset-4 hover:text-text-primary hover:underline"
          >
            Income history
          </Link>
          <Link
            href="/co-own/alerts"
            className="text-body font-medium text-text-secondary underline-offset-4 hover:text-text-primary hover:underline"
          >
            Alerts
          </Link>
          <Link
            href="/co-own"
            className="text-body font-medium text-text-secondary underline-offset-4 hover:text-text-primary hover:underline"
          >
            Markets
          </Link>
        </nav>
      </header>

      {/* lg composition — the summary plus a section index pin to a
          sticky 360px rail; the sections form the main column. The rail
          is DOM-first so mobile keeps its summary → sections flow. */}
      <div className="xl:grid xl:grid-cols-[360px_minmax(0,1fr)] xl:gap-x-12">
        <aside aria-label="Portfolio summary" className="mt-8 xl:sticky xl:top-24 xl:mt-10 xl:self-start">
          {hasPositions || !positionsComplete ? <PortfolioSummary {...summary}
            loading={positionsLoading} incomplete={!positionsComplete}
            incomeLoading={receiptsQ.isPending} incomeError={receiptsQ.isError}
            onRetryIncome={() => void receiptsQ.refetch()}
          /> : null}
          <nav
            aria-label="Portfolio sections"
            className={`hidden lg:block ${
              hasPositions ? 'mt-8 border-t border-border-subtle pt-5' : ''
            }`}
          >
            <ul className="flex flex-wrap gap-x-6 gap-y-2.5 xl:block xl:space-y-2.5">
              {sectionLinks.map((l) => (
                <li key={l.id}>
                  <a
                    href={`#${l.id}`}
                    className="pressable text-caption text-text-secondary underline-offset-4 transition-colors hover:text-text-primary hover:underline"
                  >
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </aside>

        <div className="min-w-0">
          {/* The holder surface's time-series answer — renders first, the
              anchor of the money story. Gated on holdings: the snapshot
              worker only sweeps holders, so a position-less reader has no
              series to anchor and would only ever read the empty state. */}
          {hasPositions ? (
            <PortfolioHistorySection
              history={historyQ.data}
              isLoading={historyQ.isPending && historyQ.data === undefined}
              isError={historyQ.isError}
            />
          ) : null}
          <PortfolioInsights rows={rows} positions={positionsQ.data ?? []} complete={positionsComplete} />
          <div id="portfolio-positions" className="scroll-mt-24">
            <PortfolioPositionsSection
              rows={rows}
              hasPositions={hasPositions}
              isError={positionsQ.isError}
              isLoading={positionsLoading}
              isRefreshing={positionsQ.isFetching && !positionsLoading}
              partial={partial}
              isOffline={isOffline || positionsQ.fetchStatus === 'paused'}
              onRetry={() => void positionsQ.refetch()}
            />
          </div>

          <div id="portfolio-orders" className="scroll-mt-24">
            {ordersQ.isPending ? <section className="mt-10" aria-label="Orders">
              <PortfolioSectionState loading error={false} onRetry={() => void ordersQ.refetch()} hasRows={false} />
            </section> : null}
            <PortfolioOrdersSection
              openOrders={openOrders}
              terminalOrders={terminalOrders}
              titleFor={titleFor}
              onCancelOrder={cancelOrder}
              isError={ordersQ.isError}
              isLoading={ordersQ.isLoading}
              onRetry={() => void ordersQ.refetch()}
            />
          </div>

          {/* The issuer's own markets */}
          <div id="portfolio-issuances" className="scroll-mt-24">
            <PortfolioIssuancesSection />
          </div>

          <div id="portfolio-income" className="scroll-mt-24">
            {receiptsQ.isPending || receiptsQ.isError ? (
              <section className="mt-10" aria-label="Distributions">
                <PortfolioSectionState
                  loading={receiptsQ.isPending}
                  error={receiptsQ.isError}
                  onRetry={() => void receiptsQ.refetch()}
                  hasRows={(receiptsQ.data ?? []).length > 0}
                />
              </section>
            ) : null}

            {(receiptsQ.data ?? []).length > 0 ? (
              <section className="mt-10">
                <DistributionsTable receipts={receiptsQ.data ?? []} assetTitle={titleFor} />
              </section>
            ) : null}
          </div>

          {/* Account-scoped ledgers */}
          <div id="portfolio-settlements" className="scroll-mt-24">
            <PortfolioSettlementsSection assetTitle={titleFor} />
          </div>
          <div id="portfolio-activity" className="scroll-mt-24">
            <PortfolioActivitySection />
          </div>
        </div>
      </div>
    </div>
  );
}
