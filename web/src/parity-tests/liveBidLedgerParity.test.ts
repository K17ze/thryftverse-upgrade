/**
 * liveBidLedgerParity.test.ts — item 6 (sub-wave 2): the in-stream bid
 * ledger over the masked endpoint (commit fff2b2f1a). The web dock showed
 * an inert "N bids" count while GET
 * /streaming/sessions/:id/lots/:lotId/bids had zero consumers; this wave
 * ports the native LiveBidHistorySheet: the count is tappable, the sheet
 * reuses the web auction ledger's row grammar, and the privacy contract
 * holds at the surface.
 *
 * Pinned here:
 *   1. The service read is fail-closed — an absent bids array or ok:false
 *      throws (the caller shows an honest error, never an empty ledger
 *      pretending the read succeeded), matching the native
 *      fetchLotBidHistory contract.
 *   2. The sheet renders the wire's masked handle verbatim — no client
 *      masking pass (the auction ledger masks; this endpoint masks at the
 *      source), no "You" badge (the endpoint projects no row ownership —
 *      fail-closed), isAuto rows labelled "Automatic", the standing
 *      leader marked "Top bid" by the engine's own ordering.
 *   3. Honest states — loading, error with retry, empty — and the
 *      refetch-on-every-open contract (the sheet mounts per open, so the
 *      ledger-only proxy defence rows arrive with the next read).
 *   4. The broadcast prepend dedupes by id and never fabricates a row
 *      the broadcast didn't state completely.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const transport = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock('@/lib/api/http', () => ({
  fetchJson: transport.fetchJson,
  parseApiError: (_error: unknown, fallback = 'Request failed') => ({ message: fallback }),
  ApiRequestError: class ApiRequestError extends Error {},
}));

import { fetchLotBidHistory } from '@/lib/api/services/live';

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf-8');

const NATIVE_SERVICE = read('../../../frontend/src/services/liveShoppingApi.ts');
const NATIVE_SHEET = read('../../../frontend/src/components/livestream/LiveBidHistorySheet.tsx');
const WEB_SERVICE = read('../lib/api/services/live.ts');
const WEB_SHEET = read('../components/live/LiveBidHistorySheet.tsx');
const WEB_DOCK = read('../components/live/LiveLotDock.tsx');
const WEB_ITEM_SHEET = read('../components/live/LiveItemSheet.tsx');

const row = (id: string, amount: number) => ({
  id,
  amount,
  bidderHandleMasked: 'm***e',
  isAuto: false,
  isProxy: false,
  createdAt: '2026-12-17T12:00:00.000Z',
});

describe('fetchLotBidHistory — the fail-closed read', () => {
  beforeEach(() => transport.fetchJson.mockReset());

  it('requests the masked ledger for the lot and returns the rows', async () => {
    const rows = [row('b1', 120), row('b2', 110)];
    transport.fetchJson.mockResolvedValueOnce({ ok: true, bids: rows });
    expect(await fetchLotBidHistory('sess 1', 'lot/2')).toEqual(rows);
    const url = (transport.fetchJson.mock.calls[0] as [string])[0];
    expect(url).toBe('/streaming/sessions/sess%201/lots/lot%2F2/bids');
  });

  it('throws when the contract was not answered — never an empty ledger', async () => {
    transport.fetchJson.mockResolvedValueOnce({ ok: false });
    await expect(fetchLotBidHistory('sess 1', 'lot-1')).rejects.toThrow(
      'Bid history could not be loaded.',
    );
    transport.fetchJson.mockResolvedValueOnce({ ok: true });
    await expect(fetchLotBidHistory('sess 1', 'lot-1')).rejects.toThrow(
      'Bid history could not be loaded.',
    );
    transport.fetchJson.mockResolvedValueOnce({ ok: true, bids: 'nope' });
    await expect(fetchLotBidHistory('sess 1', 'lot-1')).rejects.toThrow(
      'Bid history could not be loaded.',
    );
  });

  it('the native contract states the same fail-closed rule', () => {
    expect(NATIVE_SERVICE).toMatch(/!Array\.isArray\(response\.bids\)/);
    expect(NATIVE_SERVICE).toMatch(/throw new ApiRequestError\('Bid history could not be loaded\.'\)/);
    expect(WEB_SERVICE).toMatch(/!res\.ok \|\| !Array\.isArray\(res\.bids\)/);
    expect(WEB_SERVICE).toMatch(/throw new ApiRequestError\('Bid history could not be loaded\.'\)/);
  });
});

describe('the sheet — the web auction ledger grammar, privacy-locked', () => {
  it('renders the wire masked handle verbatim — no client masking pass', () => {
    // The auction BidHistory masks client-side (maskBidder); the live
    // ledger's wire value is already server-masked and must not be
    // re-masked or resolved.
    expect(WEB_SHEET).toMatch(/\{row\.bidderHandleMasked\}/);
    expect(WEB_SHEET).not.toMatch(/maskBidder/);
    expect(NATIVE_SHEET).toMatch(/bidderHandleMasked/);
  });

  it('states no owner badge — the endpoint projects no row ownership', () => {
    // Fail-closed: no badge rather than a guess. The auction ledger's
    // `mine ? 'You'` grammar and its ownership rule must not leak in.
    expect(WEB_SHEET).not.toMatch(/isBidRowOwnedBy/);
    expect(WEB_SHEET).not.toMatch(/mine \? 'You'/);
    expect(WEB_SHEET).not.toMatch(/'You'/);
    // The native sheet states the same rule — the port did not invent it.
    expect(NATIVE_SHEET).toMatch(/states no "you" badge/);
  });

  it('labels server-generated proxy rows and marks the standing leader', () => {
    expect(WEB_SHEET).toMatch(/row\.isAuto \? \(/);
    expect(WEB_SHEET).toMatch(/Automatic/);
    // The engine's own ordering: highest amount, earliest created among
    // ties — the same rule the native sheet computes.
    expect(WEB_SHEET).toMatch(/row\.amount > top\.amount/);
    expect(WEB_SHEET).toMatch(/row\.createdAt < top\.createdAt/);
    expect(WEB_SHEET).toMatch(/Top bid/);
    // No retraction rows — no live routes exist (the native sheet's rule).
    expect(WEB_SHEET).not.toMatch(/Retract/);
  });

  it('keeps the honest state matrix', () => {
    expect(WEB_SHEET).toMatch(/Couldn&apos;t load bids\./);
    expect(WEB_SHEET).toMatch(/Try again/);
    expect(WEB_SHEET).toMatch(/No bids yet — the opening bid sets the pace\./);
    expect(WEB_SHEET).toMatch(/aria-busy/);
  });

  it('re-reads on every open — the sheet mounts per open', () => {
    // The dock conditionally mounts the sheet, so every open is a fresh
    // read and the ledger-only defence/advance rows arrive with the next
    // open (the native refetch-on-reopen contract).
    expect(WEB_DOCK).toMatch(
      /ledgerOpen && currentLot != null && ledgerLotId != null \? \(\s*<LiveBidHistorySheet/,
    );
    expect(WEB_SHEET).toMatch(/Mounted only while the sheet is open/);
  });
});

describe('the broadcast prepend — honest rows only', () => {
  it('dedupes by id and refuses a row the broadcast stated incompletely', () => {
    expect(WEB_SHEET).toMatch(/existing\.id === row\.id/);
    expect(WEB_SHEET).toMatch(/typeof bid\.amount !== 'number'\) return/);
    // The broadcast carries the incoming row only — a prepended row is
    // never labelled a server-generated defence row.
    expect(WEB_SHEET).toMatch(/isAuto: false/);
  });

  it('keys the ledger identity on the live_lots aggregate id', () => {
    // The dock resolves it the way the settle path does: the queue row
    // for the same listing is authoritative, the merged frame's id the
    // fallback.
    expect(WEB_DOCK).toMatch(
      /lots\.find\(\(l\) => l\.listingId === currentLot\.listingId\)\?\.id \?\? currentLot\.id/,
    );
  });
});

describe('the entry points — the count is no longer inert', () => {
  it('the dock count opens the ledger from the money row', () => {
    // The count button rides the money-state footer (web cannot nest a
    // button inside the identity anchor), with a state-aware label.
    expect(WEB_DOCK).toMatch(/setLedgerOpen\(true\)/);
    expect(WEB_DOCK).toMatch(/view bid history/);
    expect(WEB_DOCK).toMatch(/<LiveBidHistorySheet/);
  });

  it('the item sheet count opens it too — one sheet at a time', () => {
    expect(WEB_ITEM_SHEET).toMatch(/onOpenBidHistory/);
    expect(WEB_DOCK).toMatch(/setDetailsOpen\(false\);\s*\n\s*setLedgerOpen\(true\);/);
  });
});