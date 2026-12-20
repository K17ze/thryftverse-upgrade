/**
 * commerceLedgerSurfaceRepair.test.ts
 *
 * Wave 102 — the unified commerce ledger (BalanceHistoryScreen) moved onto
 * the wallet ledger family's grammar. What the surface used to author
 * privately, these locks keep sourced from the family:
 *
 *  1. The row grammar: StatusIconChip discs, the compact density posture
 *     (theme/density.ts), formatDelta signed amounts, day bands through the
 *     family's groupLedgerByDay, FlashList virtualization — and NO private
 *     Ionicons table (the screen's old iconForType map is gone).
 *  2. The copy: no hardcoded English row labels or headers — the kind labels
 *     resolve through the i18n runtime in the reader's language, with the
 *     stateCopy wallet family for states (locked separately in
 *     walletStateFamilyWired.test.ts) and the shared wallet.history keys.
 *  3. The classifier: one function decides category, label and icon, and
 *     unknown line types fail closed to a humanized raw name — the same
 *     fail-closed posture ledgerViewModels gives unknown wallet kinds. The
 *     server's category predicates mirror these rules (locked on the backend
 *     side by commerceLedgerRangeExport.test.ts).
 *  4. The filters are server-side: the screen passes the category and the
 *     year's from/to bounds to the ledger read — a filtered view reads the
 *     filtered ledger, never a client-side slice of loaded pages.
 */
import { describe, expect, it, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  getCommerceLedgerKindMeta,
  resolveCommerceLedgerCategory,
} from '../components/wallet/commerceLedgerViewModels';
import { setI18nLocale } from '../i18n/i18n';

const source = (relative: string) =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

const screen = source('../screens/BalanceHistoryScreen.tsx');

describe('the commerce ledger row reads the family grammar', () => {
  it('the row sources its geometry from the compact density posture', () => {
    expect(screen).toContain("from '../theme/density'");
    expect(screen).toContain('DENSITY_CONFIGS.compact');
    expect(screen).toContain('compact.rowHeight');
    expect(screen).toContain('compact.rowVerticalPadding');
    expect(screen).toContain('compact.sectionGap');
  });

  it('the row draws its status disc and signed amount through the family primitives', () => {
    // The shared status-disc chip (the one the wallet lists and notification
    // rows draw) — not a private icon slot.
    expect(screen).toContain('StatusIconChip');
    expect(screen).toContain('getCommerceLedgerKindMeta');
    // The shared signed-delta grammar — sign outside the digits, true minus.
    expect(screen).toContain('formatDelta');
    // Day bands through the family's grouping authority.
    expect(screen).toContain('groupLedgerByDay');
    // Virtualized: the old plain View map over the whole list is gone.
    expect(screen).toContain('FlashList');
  });

  it('the private Ionicons table is gone — one icon family answers', () => {
    expect(screen).not.toContain("@expo/vector-icons");
    expect(screen).not.toContain('iconForType');
    expect(screen).not.toContain('colorForType');
  });

  it('no hardcoded English label or header remains on the surface', () => {
    const authored = [
      "'Sale proceeds'",
      "'Withdrawal'",
      "'Refund'",
      "'Payout'",
      "'Purchase'",
      'ORDER LEDGER',
      'Payout history',
      'Net — loaded activity',
      'labelForType',
    ];
    for (const literal of authored) {
      expect(screen, `the screen still authors ${literal}`).not.toContain(literal);
    }
  });

  it('states ride the stateCopy wallet family and the shared wallet.history keys', () => {
    expect(screen).toContain("t('wallet.error')");
    expect(screen).toContain("t('wallet.empty')");
    // Filtered-empty is its own honest state, not the unfiltered one.
    expect(screen).toContain("t('wallet.emptyFiltered')");
    expect(screen).toContain('buttons.retry');
    expect(screen).toContain('wallet.history.rowA11y');
    expect(screen).toContain('wallet.direction.credit');
  });
});

describe('the filters travel to the server', () => {
  it('the ledger read carries the category and the year bounds', () => {
    // Server-side filtering: the screen hands the read the filters, and the
    // type chip's value IS the category the classifier resolves rows to.
    expect(screen).toContain('listUserTransactions(currentUser.id, PAGE_SIZE, 0, filters)');
    expect(screen).toContain('next.category = typeFilter');
    expect(screen).toContain('next.from = `${yearFilter}-01-01`');
    expect(screen).toContain('next.to = `${Number(yearFilter) + 1}-01-01`');
    // The year options come from the ledger's own span, never a guess.
    expect(screen).toContain('span.oldest');
    expect(screen).toContain('span.newest');
  });

  it('the year row appears only when the ledger spans more than one year', () => {
    // A filter that can only ever mean one thing is chrome.
    expect(screen).toContain('yearOptions.length > 0');
    expect(screen).toContain('newestYear === oldestYear');
  });
});

describe('the classifier is one function, fail-closed', () => {
  it('maps each named category by the same rules the server predicates use', () => {
    expect(resolveCommerceLedgerCategory('refund', 'buyer_refund')).toBe('refund');
    expect(resolveCommerceLedgerCategory('order_delivery', 'seller_payable_release')).toBe('sale');
    expect(resolveCommerceLedgerCategory('order_payment', 'seller_payable_credit')).toBe('sale');
    expect(resolveCommerceLedgerCategory('order_payment', 'buyer_spend_charge')).toBe('purchase');
    expect(resolveCommerceLedgerCategory('co_own', 'buyer_spend')).toBe('purchase');
    expect(resolveCommerceLedgerCategory('payout', 'payout_paid')).toBe('payout');
    expect(resolveCommerceLedgerCategory('withdrawal', 'withdrawal_settled')).toBe('withdrawal');
  });

  it('an unmapped line type fails closed to a humanized name, never dropped', () => {
    const meta = getCommerceLedgerKindMeta('promotion', 'promotion_daily_fee');
    expect(meta.category).toBe('other');
    expect(meta.label).toBe('Promotion daily fee');
    expect(meta.icon).toBe('ellipse-outline');
    // A line type the UI has never seen is still money — it renders.
    const unknown = getCommerceLedgerKindMeta('some_source', 'some_new_line');
    expect(unknown.category).toBe('other');
    expect(unknown.label).toBe('Some new line');
  });

  it('named categories draw the family glyphs and resolve labels in the reader\'s language', async () => {
    // The icon names are the ledger family's own (LEDGER_KIND_META carries
    // the same set) — one icon grammar across the money lists.
    const sale = getCommerceLedgerKindMeta('order_delivery', 'seller_payable_release');
    expect(sale.category).toBe('sale');
    expect(sale.icon).toBe('bag-outline');
    expect(sale.direction).toBe('in');

    const payout = getCommerceLedgerKindMeta('payout', 'payout_paid');
    expect(payout.icon).toBe('cash-outline');
    expect(payout.direction).toBe('out');

    try {
      // The label is the catalogue's, at call time, in the reader's language.
      await setI18nLocale('de');
      const deSale = getCommerceLedgerKindMeta('order_delivery', 'seller_payable_release');
      expect(deSale.label).toBe('Verkaufserlöse');
      expect(deSale.label).not.toBe('Sale proceeds');

      await setI18nLocale('ja');
      const jaRefund = getCommerceLedgerKindMeta('refund', 'buyer_refund');
      expect(jaRefund.label).toBe('返金');

      await setI18nLocale('ar');
      const arPurchase = getCommerceLedgerKindMeta('order_payment', 'buyer_spend_charge');
      expect(arPurchase.label).toBe('عملية شراء');
    } finally {
      await setI18nLocale('en');
    }

    const en = getCommerceLedgerKindMeta('order_delivery', 'seller_payable_release');
    expect(en.label).toBe('Sale proceeds');
  });
});

// The locale switch above must not leak into other files in the run.
afterAll(async () => {
  await setI18nLocale('en');
});