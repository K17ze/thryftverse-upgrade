/**
 * Purchase history is read backwards through time. The screen used to build that
 * structure itself — its own parse, its own band key, its own `sameMonth` /
 * `sameYear` label branches — and three things followed from that:
 *
 * - An order whose timestamp could not be parsed was dropped. `if
 *   (!Number.isFinite(date.getTime())) continue;` removed a paid order from
 *   someone's purchase history over a storage spelling.
 * - Band keys were unpadded (`2026-9`, `2026-10`), so they were not
 *   chronological, and the parse the key came from does not survive the backend's
 *   own `::text` spelling on Hermes.
 * - A band from a previous year was titled with only the year, so every month of
 *   2025 rendered its own heading reading "2025".
 *
 * These tests pin the shared band model instead: bands from the reader's calendar,
 * rows never dropped, one distinct name per band.
 */

import { describe, expect, it } from 'vitest';
import {
  buildOrderLedgerEntries,
  groupOrdersIntoMonthBands,
  orderMonthBandKey,
  orderYearsPresent,
  UNDATED_ORDER_BAND,
} from '../components/orders/orderTimeBands';
import { readerLocale } from '../utils/readerLocale';
import type { OrderViewModel } from '../components/orders/OrderLedgerRow';

const THIS_MONTH = 'This month';

/** Local wall-clock instants, so "the same month" means the reader's month in any zone. */
function localInstant(year: number, month: number, day: number, hour = 12, minute = 0): string {
  return new Date(year, month - 1, day, hour, minute, 0, 0).toISOString();
}

function order(id: string, createdAt: string): OrderViewModel {
  return {
    id,
    listingId: `l-${id}`,
    title: `Order ${id}`,
    image: '',
    totalGbp: 42,
    status: 'completed',
    createdAt,
    trackingNumber: null,
    shippingProvider: null,
    role: 'buyer',
    counterpartyUsername: null,
  };
}

describe('an order is never dropped because its clock could not be read', () => {
  it('keeps an unreadable timestamp in one final band that claims no month', () => {
    const bands = groupOrdersIntoMonthBands(
      [order('unreadable', '2026-03-14T25:99:99Z'), order('readable', localInstant(2026, 3, 14))],
      THIS_MONTH,
    );

    expect(bands.map((band) => band.key)).toEqual(['2026-03', UNDATED_ORDER_BAND]);
    expect(bands[1].title).toBe('');
    expect(bands[1].items.map((item) => item.id)).toEqual(['unreadable']);
  });

  it('bands the backend’s own Postgres timestamp spelling like any other', () => {
    // `2026-03-14 09:04:11.123456+00` is what the ledger endpoints emit for a
    // `::text` column. Hermes reads it as NaN, which is where the order vanished.
    const bands = groupOrdersIntoMonthBands([order('pg', '2026-03-14 09:04:11.123456+00')], THIS_MONTH);
    expect(bands.map((band) => band.key)).toEqual(['2026-03']);
  });
});

describe('each band is the reader’s month, and is named once', () => {
  it('groups a whole local month into one band', () => {
    const bands = groupOrdersIntoMonthBands(
      [order('first', localInstant(2026, 3, 1, 0, 1)), order('last', localInstant(2026, 3, 31, 23, 50))],
      THIS_MONTH,
    );
    expect(bands).toHaveLength(1);
    expect(bands[0].key).toBe('2026-03');
    expect(bands[0].items.map((item) => item.id)).toEqual(['first', 'last']);
  });

  it('does not repeat one heading across a year of orders', () => {
    const bands = groupOrdersIntoMonthBands(
      [
        order('jan', localInstant(2025, 1, 10)),
        order('may', localInstant(2025, 5, 10)),
        order('nov', localInstant(2025, 11, 10)),
      ],
      THIS_MONTH,
    );
    const titles = bands.map((band) => band.title);
    expect(titles).toHaveLength(3);
    expect(new Set(titles).size).toBe(3);
    expect(titles).not.toContain('2025');
  });

  it('names a band the way the reader’s own formatting would name that month', () => {
    const [band] = groupOrdersIntoMonthBands([order('x', localInstant(2025, 5, 10))], THIS_MONTH);
    const expected = new Intl.DateTimeFormat(readerLocale(), { month: 'long', year: 'numeric' })
      .format(new Date(2025, 4, 10));
    expect(band.title).toBe(expected);
  });

  it('names the band the reader is standing in with the catalogue’s own wording', () => {
    const sentAt = new Date().toISOString();
    const [band] = groupOrdersIntoMonthBands([order('today', sentAt)], THIS_MONTH);
    expect(band.key).toBe(orderMonthBandKey(sentAt));
    expect(band.title).toBe(THIS_MONTH);
  });
});

describe('bands read backwards from the present', () => {
  it('orders months newest first whatever order the page arrived in', () => {
    const bands = groupOrdersIntoMonthBands(
      [
        order('old', localInstant(2025, 11, 1)),
        order('newest', localInstant(2026, 4, 1)),
        order('middle', localInstant(2026, 2, 1)),
      ],
      THIS_MONTH,
    );
    expect(bands.map((band) => band.key)).toEqual(['2026-04', '2026-02', '2025-11']);
  });

  it('offers only the years it can actually show', () => {
    const years = orderYearsPresent([
      order('a', localInstant(2026, 3, 1)),
      order('b', localInstant(2025, 3, 1)),
      order('c', 'nonsense'),
    ]);
    expect(years).toEqual([2026, 2025]);
  });
});

describe('the list renders one sequence of rows and headings, not a list per month', () => {
  it('keeps every order exactly once, under its own heading, in reading order', () => {
    const bands = groupOrdersIntoMonthBands(
      [
        order('apr-1', localInstant(2026, 4, 2)),
        order('feb-1', localInstant(2026, 2, 4)),
        order('apr-2', localInstant(2026, 4, 9)),
      ],
      'April 2026',
    );
    const entries = buildOrderLedgerEntries(bands);

    expect(entries.map((entry) => entry.kind)).toEqual([
      'band', 'order', 'order',
      'band', 'order',
    ]);
    expect(entries.filter((entry) => entry.kind === 'order').map((entry) => entry.key))
      .toEqual(['apr-1', 'apr-2', 'feb-1']);
    // A heading is never separated from the rows it names, and it carries the
    // title the band authority chose for them.
    expect(entries[0]).toMatchObject({ kind: 'band', title: bands[0].title });
    expect(entries[3]).toMatchObject({ kind: 'band', title: bands[1].title });
  });

  it('gives the band it cannot name no heading cell, but not one fewer order', () => {
    const bands = groupOrdersIntoMonthBands(
      [order('unreadable', '2026-03-14T25:99:99Z'), order('readable', localInstant(2026, 3, 14))],
      'March 2026',
    );
    const entries = buildOrderLedgerEntries(bands);

    expect(entries.map((entry) => entry.kind)).toEqual(['band', 'order', 'order']);
    expect(entries[entries.length - 1]).toMatchObject({ kind: 'order', key: 'unreadable' });
  });

  it('names a heading so it cannot collide with an order id', () => {
    // `2026-03` is a band key. An order whose id is that same string would put a
    // heading and a row under one list key; the heading's key is namespaced.
    const bands = groupOrdersIntoMonthBands(
      [order('2026-03', localInstant(2026, 3, 2))],
      'March 2026',
    );
    const keys = buildOrderLedgerEntries(bands).map((entry) => entry.key);
    expect(keys).toEqual(['band:2026-03', '2026-03']);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
