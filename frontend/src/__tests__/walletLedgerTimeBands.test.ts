/**
 * The wallet ledger is read backwards through time. What makes that readable is
 * two things being decided once: which rows belong to the same band, and what the
 * band is called.
 *
 * The defect these tests pin is the one that was in `WalletTransactionHistory`:
 * `formatDayLabel(createdAt)` served as the grouping key, so band membership
 * depended on a display string — and `formatMonthHeading`'s predecessor printed
 * `'en-GB'` month names at every reader, or, when a timestamp could not be
 * parsed, printed the raw stored value as the heading of someone's money.
 *
 * Membership is now `localDayKey` / the month derived from it. Names come from
 * the date authority, in the reader's language. A row whose clock cannot be read
 * is kept, in one final band, with nothing claimed about when it happened.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { setI18nLocale } from '../i18n/i18n';
import {
  groupLedgerByDay,
  groupLedgerByMonth,
  UNDATED_LEDGER_GROUP,
} from '../components/wallet/ledgerViewModels';
import { localDayKey } from '../utils/dateFormat';
import { readerLocale } from '../utils/readerLocale';
import type { WalletLedgerItem } from '../services/walletApi';

afterEach(async () => {
  await setI18nLocale('en');
});

/**
 * Wall-clock instants, built through the local `Date` constructor so "the same
 * local day" means the same local day in whatever zone the runner is in. Dates
 * are in the past relative to any plausible run so the day authority names them
 * as civil dates rather than "Today"/"Yesterday".
 */
function localInstant(year: number, month: number, day: number, hour: number, minute: number): string {
  return new Date(year, month - 1, day, hour, minute, 0, 0).toISOString();
}

function row(id: number, createdAt: string): WalletLedgerItem {
  return {
    id,
    walletId: 'w-1',
    txId: `tx-${id}`,
    asset: 'FIAT',
    amount: id,
    amountDisplay: id,
    balanceAfter: id * 10,
    balanceAfterDisplay: id * 10,
    currency: 'GBP',
    kind: 'top_up',
    refType: null,
    refId: null,
    anchorValueInInr: null,
    goldRateInrPerG: null,
    metadata: null,
    createdAt,
  };
}

describe('a ledger day is the reader’s day, not UTC’s', () => {
  it('keeps rows written at either end of one local day in one band', () => {
    const early = row(1, localInstant(2026, 3, 14, 0, 5));
    const late = row(2, localInstant(2026, 3, 14, 23, 55));
    const bands = groupLedgerByDay([early, late]);

    const dayKey = localDayKey(early.createdAt);
    expect(bands).toHaveLength(1);
    expect(bands[0].key).toBe(dayKey);
    expect(bands[0].items.map((item) => item.id)).toEqual([1, 2]);
  });

  it('does not move a row into the next month when only UTC disagrees', () => {
    // The last minutes of March 31st, local. In a UTC+offset zone the instant is
    // already April 1st in UTC; the reader was still in March.
    const lastMinutes = row(1, localInstant(2026, 3, 31, 23, 50));
    const monthBands = groupLedgerByMonth([lastMinutes]);
    const dayBands = groupLedgerByDay([lastMinutes]);

    expect(monthBands[0].key).toBe('2026-03');
    expect(dayBands[0].key.slice(0, 7)).toBe('2026-03');
  });

  it('splits the same rows at the same boundary whether the reader is browsing days or months', () => {
    const rows = [
      row(1, localInstant(2026, 3, 14, 9, 0)),
      row(2, localInstant(2026, 3, 31, 23, 59)),
      row(3, localInstant(2026, 4, 1, 0, 1)),
      row(4, localInstant(2025, 12, 20, 12, 0)),
    ];
    const dayOf = new Map<number, string>();
    for (const band of groupLedgerByDay(rows)) {
      for (const item of band.items) dayOf.set(item.id, band.key);
    }
    for (const band of groupLedgerByMonth(rows)) {
      for (const item of band.items) {
        expect(dayOf.get(item.id)?.slice(0, 7)).toBe(band.key);
      }
    }
  });
});

describe('bands read backwards from the present', () => {
  it('orders days newest first whatever order the pages arrived in', () => {
    const rows = [
      row(1, localInstant(2025, 12, 20, 8, 0)),
      row(2, localInstant(2026, 4, 2, 8, 0)),
      row(3, localInstant(2026, 3, 14, 8, 0)),
      row(4, localInstant(2026, 4, 1, 8, 0)),
    ];
    const keys = groupLedgerByDay(rows).map((band) => band.key);
    expect(keys).toEqual([...keys].sort((a, b) => (a < b ? 1 : -1)));
    expect(keys[0]).toBe('2026-04-02');
    expect(keys).toHaveLength(4);
  });

  it('orders months newest first', () => {
    const rows = [
      row(1, localInstant(2025, 11, 1, 0, 0)),
      row(2, localInstant(2026, 4, 1, 0, 0)),
      row(3, localInstant(2026, 1, 1, 0, 0)),
    ];
    expect(groupLedgerByMonth(rows).map((band) => band.key)).toEqual(['2026-04', '2026-01', '2025-11']);
  });
});

describe('a row whose clock cannot be read is still money', () => {
  it('keeps it, in one final band, with no day claimed for it', () => {
    const readable = row(1, localInstant(2026, 3, 14, 12, 0));
    const unreadable = row(2, '2026-03-14T25:99:99Z');
    const bands = groupLedgerByDay([unreadable, readable]);

    expect(bands).toHaveLength(2);
    expect(bands[0].key).toBe('2026-03-14');
    expect(bands[1].key).toBe(UNDATED_LEDGER_GROUP);
    expect(bands[1].title).toBe('');
    expect(bands[1].items.map((item) => item.id)).toEqual([2]);
  });

  it('never puts a stored timestamp where a heading belongs', () => {
    const rawStored = '2026-03-14 09:04:11.123456+00';
    const bands = groupLedgerByMonth([row(1, 'unreadable-value'), row(2, rawStored)]);

    // The Postgres `::text` spelling is readable through the date authority, so
    // it lands in a real month band. The value nothing can read is the only band
    // with no name — and no band is ever named after the text it could not parse.
    expect(bands.map((band) => band.key)).toEqual(['2026-03', UNDATED_LEDGER_GROUP]);
    for (const band of bands) {
      if (band.key === UNDATED_LEDGER_GROUP) {
        expect(band.title).toBe('');
        continue;
      }
      for (const item of band.items) {
        expect(band.title).not.toBe(item.createdAt);
        expect(band.title.length).toBeGreaterThan(0);
      }
    }
  });
});

describe('a band is named in the reader’s language', () => {
  const monthFixture = () => row(1, localInstant(2026, 3, 15, 12, 0));

  function monthTitle(): string {
    return groupLedgerByMonth([monthFixture()])[0].title;
  }

  it('names the month the way the reader’s own formatting would', async () => {
    await setI18nLocale('ru');
    const expected = new Intl.DateTimeFormat('ru', { month: 'long', year: 'numeric' })
      .format(new Date(2026, 2, 15));
    expect(monthTitle()).toBe(expected);
  });

  it('does not keep one language for everyone', async () => {
    const english = monthTitle();
    await setI18nLocale('de');
    const german = monthTitle();
    expect(german).not.toBe(english);
    const expected = new Intl.DateTimeFormat('de', { month: 'long', year: 'numeric' })
      .format(new Date(2026, 2, 15));
    expect(german).toBe(expected);
  });

  it('names a ledger day as a civil date the reader can quote back', async () => {
    const [band] = groupLedgerByDay([monthFixture()]);
    // Through the app's own locale resolution, not an assumed 'en': the reader's
    // region is part of how a date reads, and the authority resolves it.
    const expected = new Intl.DateTimeFormat(readerLocale(), { day: 'numeric', month: 'long', year: 'numeric' })
      .format(new Date(2026, 2, 15));
    expect(band.title).toBe(expected);
  });
});
