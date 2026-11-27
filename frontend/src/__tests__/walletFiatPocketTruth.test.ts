/**
 * walletFiatPocketTruth.test.ts — P0-1 / P0-3 regression guards.
 *
 * P0-1 (wrong-ledger fiat funding): the "Fiat balance → 1ZE" rail must read
 * the wallet's OWN fiat pocket — GET /wallets/:id/currency-balances →
 * wallets.fiat_currency + fiat_balance_minor, the same figures web's
 * AddMoneyLiveFlow gates on — because POST /wallet/buy-1ze debits
 * wallet_currency_balances[fiatCurrency] via applyWalletLedgerDelta. The
 * seller_payable ledger (GET /users/:id/wallet/balances → availableGbp)
 * is a different account: using it as the funding source compared and
 * debited the wrong ledger entirely.
 *
 * P0-3 (false empty wallet): exceptionHeldGbp — money held by a failed
 * delivery — is neither available nor on the pending release schedule.
 * The wallet empty-state gate and the seller-earnings row must treat it
 * as money, and the row subtitle must name every non-zero bucket instead
 * of silently dropping reserve/exception state.
 *
 * These are wiring guards in the established source-audit style: they pin
 * the contract so a future refactor cannot silently reintroduce the
 * wrong-ledger read or the collapsed empty gate.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getNonZeroWalletPockets, hasWallet1zePosition } from '../components/wallet/walletViewModels';
import type { CurrencyBalancesResponse } from '../services/fxApi';

const source = (relative: string) =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

const hook = source('../hooks/wallet/useWalletData.ts');
const sheet = source('../components/wallet/AddMoneySheet.tsx');
const screen = source('../screens/WalletScreen.tsx');
const pocketView = source('../components/wallet/WalletCurrencyBalances.tsx');
const states = source('../components/wallet/WalletStates.tsx');

describe('P0-1 — fiat funding reads the wallet fiat pocket, not seller_payable', () => {
  it('useWalletData fetches getCurrencyBalances alongside position + seller balances', () => {
    expect(hook).toContain('getCurrencyBalances');
    expect(hook).toContain('minorUnitsToMajor');
    expect(hook).toContain("from '../../services/fxApi'");
  });

  it('the fiat balance is derived from fiatBalanceMinor in the pocket currency', () => {
    expect(hook).toMatch(/minorUnitsToMajor\(\s*currencyBalances\.fiatBalanceMinor,\s*currencyBalances\.fiatCurrency\s*\)/);
    expect(hook).toContain('setFiatPocketCurrency');
  });

  it('seller availableGbp is NEVER assigned to the fiat funding balance', () => {
    // The defect: setAvailableFiatBalance(sellerWallet.balances.availableGbp).
    // sellerWallet may still feed sellerBalances — just never the fiat rail.
    expect(hook).not.toMatch(/setAvailableFiatBalance\([^)]*sellerWallet/);
    expect(hook).not.toMatch(/availableFiatBalance[^;]*availableGbp/);
  });

  it('a failed pocket read stays null — never coerced to zero', () => {
    // `currencyBalances ? minorUnitsToMajor(...) : null` — the ternary must
    // produce null on failure, and nothing downstream may ?? 0 it.
    expect(hook).toMatch(/setAvailableFiatBalance\(\s*currencyBalances\s*\?/);
    expect(hook).not.toMatch(/availableFiatBalance[\s\S]{0,200}\?\?\s*0/);
  });

  it('AddMoneySheet takes the pocket currency as a prop — no hardcoded GBP rail', () => {
    expect(sheet).toContain('fiatPocketCurrency');
    expect(sheet).not.toContain('FIAT_BALANCE_CURRENCY');
    // buyIze must debit the pocket's own currency.
    expect(sheet).toMatch(/fiatCurrency:\s*fiatPocketCurrencyCode/);
  });

  it('WalletScreen wires the pocket currency into the sheet', () => {
    expect(screen).toContain('fiatPocketCurrency={fiatPocketCurrency}');
  });
});

describe('P0-3 — exceptionHeldGbp prevents a false empty wallet', () => {
  it('the empty-state gate counts exception-held money as funds', () => {
    const gate = screen.slice(screen.indexOf('const hasSellerFunds'));
    expect(gate.slice(0, 600)).toContain('exceptionHeldGbp > 0');
  });

  it('the seller-earnings row renders when only exception-held funds exist', () => {
    expect(screen).toMatch(/sellerBalances\.exceptionHeldGbp > 0/);
  });

  it('the seller subtitle names reserve and exception as their own segments', () => {
    expect(screen).toContain('wallet.sellerSegments.inReserve');
    expect(screen).toContain('wallet.sellerSegments.exceptionHeld');
    // The old two-bucket template must not be the row's only copy path.
    expect(screen).not.toContain("legacyT('commerce.wallet.sellerEarningsSubtitle'");
  });
});

describe('P1 — currency pocket merge stays authoritative', () => {
  const payload: CurrencyBalancesResponse = {
    ok: true,
    walletId: 'wallet',
    onezeBalanceUnits: 0,
    fiatCurrency: 'gbp',
    fiatBalanceMinor: 2100,
    balances: [
      { currency: 'GBP', balanceMinor: 7100, version: 1 },
      { currency: 'eur', balanceMinor: 1200, version: 2 },
      { currency: 'USD', balanceMinor: 0, version: 3 },
    ],
  };

  it('uses the canonical top-level fiat balance and keeps cash-only wallets visible', () => {
    expect(getNonZeroWalletPockets(payload)).toEqual([
      { currency: 'GBP', balanceMinor: 2100, version: 1 },
      { currency: 'EUR', balanceMinor: 1200, version: 2 },
    ]);
    expect(getNonZeroWalletPockets({ ...payload, balances: [] })).toEqual([
      { currency: 'GBP', balanceMinor: 2100, version: 0 },
    ]);
  });

  it('lets an authoritative zero override an older duplicate without discarding foreign funds', () => {
    expect(getNonZeroWalletPockets({ ...payload, fiatBalanceMinor: 0 })).toEqual([
      { currency: 'EUR', balanceMinor: 1200, version: 2 },
    ]);
  });

  it('keeps one fetch owner and uses the same pockets for rendering and the empty gate', () => {
    expect(pocketView).not.toContain('getCurrencyBalances');
    expect(screen).toContain('const pockets = getNonZeroWalletPockets(currencyBalances)');
    expect(screen).toContain('pockets={pockets}');
    expect(screen).toContain('pockets.length === 0');
  });
});

describe('wallet statuses and activity at a zero spendable balance', () => {
  const zero = {
    available: 0,
    pendingDeposit: 0,
    unsettledSaleProceeds: 0,
    reservedForOrders: 0,
    redemptionInProgress: 0,
    otherHolds: 0,
  } as Parameters<typeof hasWallet1zePosition>[0];

  it.each([
    'available', 'pendingDeposit', 'unsettledSaleProceeds',
    'reservedForOrders', 'redemptionInProgress', 'otherHolds',
  ] as const)('keeps Wallet populated when only %s contains funds', (position) => {
    expect(hasWallet1zePosition({ ...zero, [position]: 1 })).toBe(true);
  });

  it('shows the empty canvas only after reads are known and keeps Activity in its header', () => {
    expect(hasWallet1zePosition(zero)).toBe(false);
    expect(screen).toContain('isWalletOperational && balancesKnown && !hasWallet1zePosition(balance)');
    expect(screen).toContain('activityAction={activityAction}');
    expect(states).toContain('rightAction={activityAction}');
  });
});
