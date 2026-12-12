import { describe, expect, it } from 'vitest';
import type { WalletLedgerItem } from '../services/walletApi';
import { formatLedgerNets, ledgerAssetNets } from '../components/wallet/ledgerViewModels';

function row(id: number, asset: 'FIAT' | '1ZE', currency: string, amountDisplay: number): WalletLedgerItem {
  return {
    id,
    walletId: 'wallet-1',
    txId: `tx-${id}`,
    asset,
    amount: amountDisplay,
    amountDisplay,
    balanceAfter: amountDisplay,
    balanceAfterDisplay: amountDisplay,
    currency,
    kind: 'FX_CONVERT_CREDIT',
    refType: null,
    refId: null,
    anchorValueInInr: null,
    goldRateInrPerG: null,
    metadata: null,
    createdAt: '2026-11-01T12:00:00.000Z',
  };
}

describe('wallet ledger nets preserve each recorded unit', () => {
  it('never adds unlike fiat currencies or folds fiat into 1ZE', () => {
    const items = [
      row(1, 'FIAT', 'GBP', -120),
      row(2, 'FIAT', 'EUR', 110),
      row(3, 'FIAT', 'GBP', 130),
      row(4, '1ZE', '1ZE', -2.25),
    ];

    const { ize, fiatByCurrency } = ledgerAssetNets(items);
    expect(ize).toBe(-2.25);
    expect([...fiatByCurrency.entries()]).toEqual([
      ['GBP', 10],
      ['EUR', 110],
    ]);
  });

  it('labels each currency net separately in the month summary', () => {
    const items = [
      row(1, 'FIAT', 'GBP', -120),
      row(2, 'FIAT', 'EUR', 110),
      row(3, 'FIAT', 'GBP', 130),
      row(4, '1ZE', '1ZE', -2.25),
    ];

    const summary = formatLedgerNets(items, (amount, currency) => `${currency} ${amount.toFixed(2)}`);

    expect(summary).toBe('−2.250 1ZE · +EUR 110.00 · +GBP 10.00');
  });

  it('retains the recorded code when a newer fiat pocket has no local currency preset', () => {
    const formatFiat = () => 'wrong currency';
    const summary = formatLedgerNets([row(1, 'FIAT', 'CHF', 10)], formatFiat);
    expect(summary).toBe('+10.00 CHF');
  });
});
