import { formatMonthHeading, localDayKey } from '../../utils/dateFormat';
import type { OrderViewModel } from './OrderLedgerRow';

/**
 * Purchase history is read backwards through time, so its headings are the
 * reader's bearings: which band of orders am I looking at?
 *
 * The screen used to derive that itself — `new Date(order.createdAt)` for the
 * band key, and a label built from `sameMonth`/`sameYear` branches. Three things
 * went wrong, and they were invisible until an account was older than a year:
 *
 * 1. An order whose timestamp could not be parsed was dropped from the list
 *    entirely. A paid order that disappears from someone's purchase history
 *    because of how the store spelled a column is not a formatting problem.
 * 2. Band keys were `${year}-${month}`, unpadded, so `2026-9` sorts after
 *    `2026-10`, and the key was derived from a parse the backend's own
 *    `::text` spelling does not survive on Hermes.
 * 3. A band from a previous year was labelled with only the year — so every
 *    month of 2025 rendered its own heading reading "2025". The reader could not
 *    tell the bands apart, and a list that repeats one heading is unreadable
 *    whatever the language it repeats it in.
 *
 * The model here is the one the wallet ledger already uses: bands come from
 * `localDayKey` (the reader's calendar, not UTC's), the rows are never dropped,
 * and a band is named through the date authority. The copy for "the band you are
 * currently in" is passed in by the screen, because it belongs to the catalogue
 * and not to this file.
 */

/** The one band that claims no month: orders whose clock the app cannot read. */
export const UNDATED_ORDER_BAND = 'undated';

export type OrderTimeBand = { key: string; title: string; items: OrderViewModel[] };

/** The reader's own month for an order, as `YYYY-MM`, or null when there is no readable instant. */
export function orderMonthBandKey(createdAt: string | null | undefined): string | null {
  const dayKey = localDayKey(createdAt);
  return dayKey ? dayKey.slice(0, 7) : null;
}

/**
 * Group an order page into month bands, newest first.
 *
 * `currentMonthTitle` is the resolved copy for the band the reader is standing
 * in ("This month"). Every other band takes `formatMonthHeading`: a heading in a
 * list someone is scrolling back through their spending has to be quotable, and
 * "March 2025" is what they would say about it.
 */
export function groupOrdersIntoMonthBands(
  items: OrderViewModel[],
  currentMonthTitle: string,
): OrderTimeBand[] {
  const currentBandKey = localDayKey(Date.now())?.slice(0, 7) ?? null;
  const groups = new Map<string, OrderViewModel[]>();
  const undated: OrderViewModel[] = [];

  for (const order of items) {
    const key = orderMonthBandKey(order.createdAt);
    if (!key) {
      undated.push(order);
      continue;
    }
    const list = groups.get(key);
    if (list) list.push(order);
    else groups.set(key, [order]);
  }

  const ordered = Array.from(groups.entries())
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([key, orders]) => ({
      key,
      title: key === currentBandKey ? currentMonthTitle : formatMonthHeading(orders[0].createdAt),
      items: orders }));

  // An order whose clock cannot be read is still an order the reader bought. It
  // is not dropped and no month is invented for it.
  return undated.length > 0 ? [...ordered, { key: UNDATED_ORDER_BAND, title: '', items: undated }] : ordered;
}

/**
 * The years a set of orders can actually show, newest first.
 *
 * The parameter is the reading capability rather than the view model on purpose:
 * the years a filter may offer have to be accumulated from every page the ledger
 * has read — including pages a later, narrower filter replaced — and those arrive
 * as raw API rows.
 */
export function orderYearsPresent(
  items: readonly { createdAt: string | null | undefined }[],
): number[] {
  const years = new Set<number>();
  for (const order of items) {
    const monthKey = orderMonthBandKey(order.createdAt);
    if (monthKey) years.add(Number(monthKey.slice(0, 4)));
  }
  return [...years].sort((a, b) => b - a);
}

/**
 * The sequence the list renders: one entry per order, with a band heading at the
 * start of every band. Same shape as `buildMediaGridEntries` in
 * utils/conversationMedia.ts, which is how this app already renders a dated list
 * in one virtualized surface.
 *
 * A band used to be one cell of the outer list, holding its own
 * `FlashList scrollEnabled={false}`. That is not virtualization: a list that is
 * not the scroller has no viewport bounding its cells, so every order in every
 * band on the page mounts at once — and the outer list can only recycle at band
 * granularity, which for an account with 200 orders in one month means 200 rows
 * in one un-recyclable cell. The headings were never sticky either (FlashList v2
 * has no `stickyHeaderIndices`), so the nested lists bought nothing.
 *
 * `key` is the list key. A band takes a namespaced one, because `undated` is a
 * band key and a listing id could otherwise be the same string.
 */
export type OrderLedgerEntry =
  | { kind: 'band'; key: string; title: string }
  | { kind: 'order'; key: string; order: OrderViewModel };

export function buildOrderLedgerEntries(bands: OrderTimeBand[]): OrderLedgerEntry[] {
  const entries: OrderLedgerEntry[] = [];
  for (const band of bands) {
    // A band the app cannot honestly name contributes no heading cell, exactly as
    // the screen's own renderer refused to draw a blank one.
    if (band.title) {
      entries.push({ kind: 'band', key: `band:${band.key}`, title: band.title });
    }
    for (const order of band.items) {
      entries.push({ kind: 'order', key: order.id, order });
    }
  }
  return entries;
}
