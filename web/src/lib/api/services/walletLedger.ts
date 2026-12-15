/**
 * Wallet ledger service — the canonical money-movement ledger.
 * Mirrors native services/walletApi.ts getWalletLedger:
 * GET /wallet/1ze/:userId/ledger reads wallet_ledger — every 1ZE and fiat
 * leg (FX conversions, transfers, mint/burn, Co-Own settlements, sale and
 * purchase legs) — rather than the GBP accounting ledger behind
 * /users/:id/transactions, which never sees those movements.
 *
 * Wire contract (backend api route /wallet/1ze/:userId/ledger):
 *  - Query: asset=ALL|1ZE|FIAT, limit (clamped to ≤300), cursor — a
 *    keyset bound carrying the wallet_ledger.id of the previous page's
 *    last row (server validates /^\d+$/, applies `id < cursor`). Absent
 *    on the first page.
 *  - Response: items newest-first plus server-authoritative `hasMore`
 *    and `nextCursor` (the last row's id, null when exhausted). Clients
 *    must not reconstruct continuation from rows.length — a full page
 *    is not proof of more rows, and a missing cursor is not proof of
 *    exhaustion either way; the wire flags are the only truth.
 *  - Each item carries a signed integer `amount` (minor units for FIAT,
 *    1ZE units for 1ZE) and a display-ready signed major-unit
 *    `amountDisplay`, plus `balanceAfterDisplay` — a real running balance
 *    per pocket, not a client reconstruction.
 *  - `currency` is the leg's own code: '1ZE' for token legs, the per-leg
 *    ISO code for FIAT legs (an EUR FX credit carries EUR, never GBP).
 */

import { fetchJson } from '../http';

export type WalletLedgerAssetFilter = 'ALL' | '1ZE' | 'FIAT';

/** Server-side cap on the ledger read — the route clamps limit to 300. */
export const WALLET_LEDGER_MAX_LIMIT = 300;

export interface WalletLedgerItem {
  id: number | string;
  walletId: string;
  /** Shared transaction id across the legs of one movement — a real
   *  server reference (e.g. both legs of an FX conversion share it). */
  txId: string | null;
  asset: '1ZE' | 'FIAT' | string;
  /** Signed integer units — minor units for FIAT, 1ZE units for 1ZE. */
  amount: number;
  /** Signed major units, display-ready — never feed `amount` to a
   *  major-unit formatter (100× inflation on FIAT legs). */
  amountDisplay: number;
  balanceAfter: number;
  balanceAfterDisplay: number;
  /** '1ZE' for token legs, the leg's own ISO code for FIAT legs. */
  currency?: string;
  kind: string;
  refType: string | null;
  refId: string | null;
  /**
   * Settlement state of the withdrawal this row belongs to — stated by
   * the backend from the live withdrawals row it joins (mirrors native
   * services/walletApi.ts WalletLedgerItem). Present only on the
   * withdrawal-reservation row; null/absent for every other kind and for
   * older backends. Fail-closed: no value, no status (native
   * resolveLedgerSettlement is the single gate).
   */
  settlementStatus?: 'pending' | 'complete' | 'failed' | 'canceled' | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

interface WalletLedgerResponse {
  ok: true;
  wallet: unknown;
  items: WalletLedgerItem[];
  /** Server keyset flags — present on the cursor contract; treated as
   *  absent (no continuation) when an older deployment omits them. */
  hasMore?: boolean;
  nextCursor?: string | null;
}

/** One keyset page of the canonical wallet ledger. */
export interface WalletLedgerPage {
  items: WalletLedgerItem[];
  /** True only when the server says another page exists AND issued a
   *  cursor for it — both halves are required to continue honestly. */
  hasMore: boolean;
  /** Opaque keyset cursor (a wallet_ledger.id) for the next page,
   *  newest-first continuation via `id < cursor`. Null = exhausted. */
  nextCursor: string | null;
}

/**
 * One page of the canonical wallet ledger — newest-first up to `limit`,
 * continuing strictly older than `cursor` when one is supplied. The page
 * flags come straight off the wire; nothing is inferred client-side.
 */
export async function fetchWalletLedger(
  userId: string,
  options: { asset?: WalletLedgerAssetFilter; limit?: number; cursor?: string | null } = {},
  signal?: AbortSignal,
): Promise<WalletLedgerPage> {
  const params = new URLSearchParams();
  params.set('asset', options.asset ?? 'ALL');
  const limit = options.limit ?? 100;
  params.set('limit', String(Math.min(Math.max(1, limit), WALLET_LEDGER_MAX_LIMIT)));
  // Keyset cursor — sent only when the server actually issued one. The
  // route rejects non-numeric cursors, so an empty/garbage value is never
  // put on the wire.
  if (options.cursor) params.set('cursor', options.cursor);
  const payload = await fetchJson<WalletLedgerResponse>(
    `/wallet/1ze/${encodeURIComponent(userId)}/ledger?${params.toString()}`,
    undefined,
    { signal },
  );
  const nextCursor =
    typeof payload.nextCursor === 'string' && payload.nextCursor.length > 0
      ? payload.nextCursor
      : null;
  return {
    items: payload.items ?? [],
    // hasMore without a cursor cannot be continued — report no more
    // rather than fabricate a page the server never keyed.
    hasMore: payload.hasMore === true && nextCursor !== null,
    nextCursor,
  };
}
