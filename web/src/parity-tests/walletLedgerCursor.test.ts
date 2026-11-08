/**
 * walletLedgerCursor.test.ts — P0-4 regression: the web wallet ledger feed
 * must page through the server's keyset cursor, never a widened limit
 * window and never a fabricated continuation.
 *
 * The backend route GET /wallet/1ze/:userId/ledger emits
 * { items, hasMore, nextCursor } where nextCursor is the last row's
 * wallet_ledger.id (a /^\d+$/ keyset bound applied as `id < cursor`).
 * These tests pin the service contract the useInfiniteQuery feed relies on:
 *
 *   1. `cursor` is sent only when the server issued one — first page clean.
 *   2. Page flags come straight off the wire; hasMore without a cursor
 *      reports NO continuation (the feed must not fabricate a page the
 *      server never keyed).
 *   3. An older deployment omitting the flags yields hasMore=false —
 *      exhaustion by absence, not by guessing rows.length vs limit.
 *   4. useWalletTransactions consumes pages via useInfiniteQuery and its
 *      getNextPageParam requires BOTH hasMore and a real cursor.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const transport = vi.hoisted(() => ({ fetchJson: vi.fn() }));

vi.mock('@/lib/api/http', () => ({
  fetchJson: transport.fetchJson,
}));

import { fetchWalletLedger } from '@/lib/api/services/walletLedger';

const item = (id: number) => ({
  id,
  walletId: 'w1',
  txId: null,
  asset: '1ZE',
  amount: 100,
  amountDisplay: 1,
  balanceAfter: 100,
  balanceAfterDisplay: 1,
  currency: '1ZE',
  kind: 'MINT',
  refType: null,
  refId: null,
  metadata: null,
  createdAt: '2026-01-01T00:00:00.000Z',
});

const page = (rows: ReturnType<typeof item>[], hasMore: boolean, nextCursor: string | null) => ({
  ok: true as const,
  wallet: {},
  items: rows,
  hasMore,
  nextCursor,
});

describe('fetchWalletLedger — keyset cursor contract', () => {
  beforeEach(() => transport.fetchJson.mockReset());

  it('sends no cursor param on the first page', async () => {
    transport.fetchJson.mockResolvedValue(page([item(9)], false, null));
    const result = await fetchWalletLedger('u1', { asset: 'ALL', limit: 50 });
    const url = transport.fetchJson.mock.calls[0][0] as string;
    expect(url).toContain('/wallet/1ze/u1/ledger?');
    expect(url).toContain('asset=ALL');
    expect(url).toContain('limit=50');
    expect(url).not.toContain('cursor=');
    expect(result.items).toHaveLength(1);
    expect(result.hasMore).toBe(false);
    expect(result.nextCursor).toBeNull();
  });

  it('forwards the server-issued cursor on continuation pages', async () => {
    transport.fetchJson.mockResolvedValue(page([item(4)], false, null));
    await fetchWalletLedger('u1', { asset: 'FIAT', limit: 50, cursor: '42' });
    const url = transport.fetchJson.mock.calls[0][0] as string;
    expect(url).toContain('asset=FIAT');
    expect(url).toContain('cursor=42');
  });

  it('reports hasMore only when the wire says more AND issued a cursor', async () => {
    // Pathological wire: hasMore=true but nextCursor=null — the feed must
    // stop rather than invent a continuation.
    transport.fetchJson.mockResolvedValue(page([item(9)], true, null));
    const result = await fetchWalletLedger('u1', {});
    expect(result.hasMore).toBe(false);
    expect(result.nextCursor).toBeNull();
  });

  it('treats missing page flags (older backend) as exhausted, never guessed', async () => {
    transport.fetchJson.mockResolvedValue({ ok: true, wallet: {}, items: [item(9), item(8)] });
    const result = await fetchWalletLedger('u1', { limit: 2 });
    // Two rows for a limit of two would have looked "maybe more" under the
    // old rows.length heuristic — the cursor contract says nothing.
    expect(result.hasMore).toBe(false);
    expect(result.nextCursor).toBeNull();
  });

  it('passes through a real cursor + hasMore pair verbatim', async () => {
    transport.fetchJson.mockResolvedValue(page([item(9), item(8)], true, '8'));
    const result = await fetchWalletLedger('u1', { cursor: '20' });
    expect(result.hasMore).toBe(true);
    expect(result.nextCursor).toBe('8');
  });
});

describe('useWalletTransactions — infinite-query wiring', () => {
  const source = readFileSync(
    fileURLToPath(new URL('../components/wallet/useWalletData.ts', import.meta.url)),
    'utf8',
  );

  it('pages via useInfiniteQuery with a null first page param', () => {
    expect(source).toContain('useInfiniteQuery');
    expect(source).toContain('initialPageParam');
    // The first page carries no cursor — continuation is server-issued only.
    expect(source).toMatch(/initialPageParam:\s*null/);
  });

  it('requires BOTH hasMore and a cursor before continuing', () => {
    // Guards the exact expression: a page claiming more but issuing no
    // cursor must end the feed.
    expect(source).toMatch(/last\.hasMore\s*&&\s*last\.nextCursor/);
    expect(source).toContain('getNextPageParam');
  });

  it('flattens keyset pages without offset/limit widening', () => {
    expect(source).toContain('flatMap');
    // The old widen-the-window approach must be gone.
    expect(source).not.toContain('pages * WALLET_TX_PAGE_SIZE');
    expect(source).not.toContain('exhausted: rows.length < limit');
  });
});
