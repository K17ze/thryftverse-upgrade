'use client';

/**
 * Wallet surface — flagship desktop/mobile orchestrator.
 * Follows FAANG / Polymarket / Depop quality standards:
 *  - Left rail: Balance Hero with Privacy Eye toggle & USD context,
 *    quick actions, sub-balance hold breakdown (withdrawable vs reserved),
 *    seller liquidity strip, multi-currency accounts, Co-Own portfolio,
 *    and FCA safeguarding disclosures.
 *  - Right rail: Interactive recent activity center with instant search,
 *    category filter chips, month-grouped ledger, and click-to-inspect
 *    receipt drawer.
 * Pure composition, strict flat canvas + hairline borders, Anti-AI design.
 */

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { WalletBalanceHero } from './WalletBalanceHero';
import { AddMoneySheet } from './AddMoneySheet';
import { TransactionDetailDrawer } from './TransactionDetailDrawer';
import { WalletSubBalanceSection } from './WalletSubBalanceSection';
import { WalletCurrencyPockets } from './WalletCurrencyPockets';
import { walletKeys } from './walletKeys';
import { WalletSellerEarningsStrip } from './WalletSellerEarningsStrip';
import { WalletCoOwnPortfolio } from './WalletCoOwnPortfolio';
import { WalletDisclosureSection } from './WalletDisclosureSection';
import { useWalletData } from './useWalletData';
import { buildLedger, type WalletLedgerEntry, type LedgerFilter } from './ledgerViewModel';
import { EmptyState } from '@/components/ui/EmptyState';
import { Notice } from '@/components/ui/Notice';
import { StateGate } from '@/components/flagship/StateGate';
import { useSession } from '@/lib/session/SessionProvider';
import { useOnlineStatus } from '@/lib/offline';
import { WalletSkeleton } from './hub/WalletSkeleton';
import { WalletLiquidityAccounts } from './hub/WalletLiquidityAccounts';
import { WalletActivityHub, WALLET_ACTIVITY_DESKTOP_ROWS } from './hub/WalletActivityHub';

export function WalletView() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { isGuest, sessionLoading, user } = useSession();
  const { data, isLoading, isError, refetch } = useWalletData();
  const { isOffline } = useOnlineStatus();

  // Wallet-level refresh — re-reads the balance snapshot and the currency
  // pockets in one gesture.
  const handleWalletRefresh = () => {
    void refetch();
    void queryClient.invalidateQueries({
      queryKey: walletKeys.currencyBalances(user?.id),
    });
  };

  // ── Privacy eye state with localStorage persistence ──
  const [balanceHidden, setBalanceHidden] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem('thryftverse.wallet.privacy') === 'true';
    } catch {
      return false;
    }
  });

  const handleTogglePrivacy = () => {
    setBalanceHidden((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('thryftverse.wallet.privacy', String(next));
      } catch {}
      return next;
    });
  };

  const [addMoneyOpen, setAddMoneyOpen] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState<WalletLedgerEntry | null>(null);
  const [detailDrawerOpen, setDetailDrawerOpen] = useState(false);

  // ── Quick activity filter & search ──
  const [activityFilter, setActivityFilter] = useState<LedgerFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const rawLedger = useMemo(() => {
    if (!data) return [];
    return buildLedger(data.session, data.available, data.transactions);
  }, [data]);

  const filteredLedger = useMemo(() => {
    let result = rawLedger;
    if (activityFilter !== 'all') {
      result = result.filter((e) => e.kind === activityFilter);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(
        (e) =>
          e.description.toLowerCase().includes(q) ||
          e.amount.toString().includes(q) ||
          e.kind.toLowerCase().includes(q),
      );
    }
    return result;
  }, [rawLedger, activityFilter, searchQuery]);

  const previewEntries = useMemo(() => {
    return filteredLedger.slice(0, WALLET_ACTIVITY_DESKTOP_ROWS);
  }, [filteredLedger]);

  const handleSelectEntry = (entry: WalletLedgerEntry) => {
    setSelectedEntry(entry);
    setDetailDrawerOpen(true);
  };

  if (sessionLoading || isLoading) return <WalletSkeleton />;

  if (isGuest) {
    return (
      <EmptyState
        icon="wallet"
        title="Sign in to see your wallet"
        subtitle="Your balance, payouts and activity live behind your account."
        actionLabel="Sign in"
        onAction={() => router.push('/auth')}
      />
    );
  }

  // The LOAD channel — nothing ever loaded for this session (a failed first
  // read, an offline device before first data): the full-screen error is
  // the honest surface. The REFRESH channel — a failed background refetch
  // with last-good balances on screen — must never swap a populated money
  // surface for "your money is gone" over one network blip (native
  // 4cb4ad5b): react-query retains the data, the balances below stay, and
  // the failure rides the inline notice.
  if (!data) {
    return (
      <StateGate
        domain="wallet"
        isLoading={false}
        isError
        onRetry={handleWalletRefresh}
      >
        {null}
      </StateGate>
    );
  }

  // "Empty" means no money anywhere: reserve-held and delivery-exception
  // seller funds are real balances too — a wallet holding only those must
  // not collapse into the add-money empty state (mirrors native P0-3).
  const isEmpty =
    data.available === 0 &&
    data.pending === 0 &&
    data.heldInReserve === 0 &&
    data.exceptionHeld === 0 &&
    rawLedger.length === 0;

  if (isEmpty) {
    return (
      <>
        <EmptyState
          icon="wallet"
          title="No balance yet"
          subtitle="Money from your sales lands here. Add money to check out faster."
          actionLabel="Add money"
          onAction={() => setAddMoneyOpen(true)}
        />
        <AddMoneySheet
          open={addMoneyOpen}
          onClose={() => setAddMoneyOpen(false)}
          currency={data.currency}
        />
      </>
    );
  }

  // Derive sub-balances
  const subBalances = {
    withdrawableGbp: data.available,
    pendingProceedsGbp: data.pending,
    pendingOrders: data.pendingBreakdown,
    heldInReserveGbp: data.heldInReserve,
    exceptionHeldGbp: data.exceptionHeld,
    exceptionHeldCount: data.exceptionHeldCount,
    payoutInFlightGbp: data.pendingWithdrawalGbp,
    ize: data.ize
      ? {
          available: data.ize.available,
          reservedForOrders: data.ize.reserved,
          redemptionInProgress: data.ize.redemptionInProgress,
          pendingDeposit: data.ize.pendingDeposit,
          unsettledSaleProceeds: data.ize.unsettledSaleProceeds,
          otherHolds: data.ize.otherHolds,
        }
      : null,
  };

  return (
    <>
      {/* The REFRESH channel's notice — a failed refetch over last-good
          balances. Polite by design: the money is still readable, and an
          assertive alert for a background failure would be noise. The
          retry re-runs the same wallet-level refresh the hero uses. */}
      {isError ? (
        <Notice
          role="status"
          tone="warning"
          icon="warning"
          className="mb-4"
          action={
            <button
              type="button"
              onClick={handleWalletRefresh}
              className="pressable min-h-11 text-meta font-semibold text-text-primary"
            >
              Try again
            </button>
          }
        >
          {isOffline
            ? 'You’re offline — showing your last confirmed balances.'
            : 'Couldn’t refresh your balances — showing your last confirmed figures.'}
        </Notice>
      ) : null}

      <div className="lg:grid lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)] lg:gap-x-12 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] xl:gap-x-16">
        {/* LEFT COLUMN: Financial Command Center */}
        <div className="min-w-0">
          <WalletBalanceHero
            available={data.available}
            pending={data.pending}
            currency={data.currency}
            balanceHidden={balanceHidden}
            onTogglePrivacy={handleTogglePrivacy}
            onWithdraw={() => router.push('/wallet/withdraw')}
            onTopUp={() => setAddMoneyOpen(true)}
            onConvert={() => router.push('/wallet/convert')}
          />

          <WalletSubBalanceSection
            balances={subBalances}
            currency={data.currency}
            balanceHidden={balanceHidden}
          />

          <WalletSellerEarningsStrip
            available={data.available}
            pending={data.pending}
            exceptionHeld={data.exceptionHeld}
            currency={data.currency}
            balanceHidden={balanceHidden}
          />

          <WalletLiquidityAccounts
            available={data.available}
            currency={data.currency}
            ize={data.ize}
            balanceHidden={balanceHidden}
            convertAvailable
            onRefresh={handleWalletRefresh}
          />

          <WalletCurrencyPockets balanceHidden={balanceHidden} />
          <WalletCoOwnPortfolio balanceHidden={balanceHidden} />

          <WalletDisclosureSection
            currencyCode={data.currency}
            safeguarded={data.ize ? data.ize.safeguarded : undefined}
            safeguardingPartner={data.ize?.safeguardingPartner ?? null}
            safeguardingEvidenceUrl={data.ize?.safeguardingEvidenceUrl ?? null}
            safeguardingTermsUrl={data.ize?.safeguardingTermsUrl ?? null}
            reconciliationState={data.ize?.reconciliationState ?? null}
          />
        </div>

        {/* RIGHT COLUMN: Interactive Activity Hub */}
        <WalletActivityHub
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          activityFilter={activityFilter}
          onFilterChange={setActivityFilter}
          previewEntries={previewEntries}
          onSelectEntry={handleSelectEntry}
        />
      </div>

      <AddMoneySheet
        open={addMoneyOpen}
        onClose={() => setAddMoneyOpen(false)}
        currency={data.currency}
      />

      <TransactionDetailDrawer
        entry={selectedEntry}
        open={detailDrawerOpen}
        onClose={() => setDetailDrawerOpen(false)}
      />
    </>
  );
}
