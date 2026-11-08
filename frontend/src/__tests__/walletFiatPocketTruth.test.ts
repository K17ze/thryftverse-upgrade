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

const source = (relative: string) =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

const hook = source('../hooks/wallet/useWalletData.ts');
const sheet = source('../components/wallet/AddMoneySheet.tsx');
const screen = source('../screens/WalletScreen.tsx');
const pockets = source('../components/wallet/WalletCurrencyBalances.tsx');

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
  it('the default pocket is upserted from top-level fiat fields', () => {
    expect(pockets).toContain('payload.fiatBalanceMinor');
    expect(pockets).toContain('payload.fiatCurrency');
  });

  it('pocket codes are case-normalized before the default/non-default split', () => {
    expect(pockets).toContain('toUpperCase()');
  });
});
