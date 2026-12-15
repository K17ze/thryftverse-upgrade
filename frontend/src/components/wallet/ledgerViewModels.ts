import type { WalletLedgerItem } from '../../services/walletApi';
import { CURRENCIES, type SupportedCurrencyCode } from '../../constants/currencies';
import { formatCoOwnIze, groupedNumber, type CurrencyDisplayMode } from '../../utils/currency';
import { formatDayLabel, formatMonthHeading, localDayKey } from '../../utils/dateFormat';

// Ledger view models — month rails, signed nets and the CSV export,
// mirroring web/src/components/wallet/ledgerViewModel.ts. The wallet
// ledger is a committed double-entry record, so every row carries a
// real running balance. The one row with a lifecycle is the withdrawal
// reservation: the backend states its live settlement state as
// `settlementStatus` (resolveLedgerSettlement below gates it fail-closed).

/** Direction-aware row grammar shared by the full list and the preview.
 *  Covers every kind the wallet_ledger CHECK constraint admits (migration
 *  363 list) plus the legacy serialized names older payloads may carry —
 *  a real kind must never reach the generic fallback. */
export const LEDGER_KIND_META: Record<
  string,
  { label: string; icon: string; direction: 'in' | 'out' | 'neutral' }
> = {
  // Funding/exchange kinds carry the house nouns (tray + chase arrows);
  // generic direction arrows remain for kinds with no product metaphor.
  MINT: { label: 'Top-up', icon: 'deposit', direction: 'in' },
  BURN: { label: 'Redemption', icon: 'withdraw', direction: 'out' },
  BUY_1ZE: { label: 'Bought 1ZE', icon: 'trade', direction: 'in' },
  CONVERT_TO_FIAT: { label: 'Converted to cash', icon: 'trade', direction: 'out' },
  CONVERT_FROM_1ZE: { label: 'Converted from 1ZE', icon: 'trade', direction: 'in' },
  FEE: { label: 'Fee', icon: 'remove-circle-outline', direction: 'out' },
  FX_FEE: { label: 'Exchange fee', icon: 'remove-circle-outline', direction: 'out' },
  FX_CONVERT_DEBIT: { label: 'Currency exchange', icon: 'trade', direction: 'out' },
  FX_CONVERT_CREDIT: { label: 'Currency exchange', icon: 'trade', direction: 'in' },
  PURCHASE: { label: 'Purchase', icon: 'bag-outline', direction: 'out' },
  SALE: { label: 'Sale', icon: 'bag-outline', direction: 'in' },
  CREDIT: { label: 'Credit', icon: 'deposit', direction: 'in' },
  DEBIT: { label: 'Debit', icon: 'arrow-up-circle-outline', direction: 'out' },
  REDEMPTION: { label: 'Redemption', icon: 'withdraw', direction: 'out' },
  ONEZE_REFUND: { label: '1ZE refund', icon: 'return-up-back', direction: 'in' },
  CO_OWN_TRADE: { label: 'Co-Own trade', icon: 'trade', direction: 'neutral' },
  CO_OWN_DRIP: { label: 'Co-Own payout', icon: 'arrow-down-circle', direction: 'in' },
  CREATOR_EARNING_PAYOUT: { label: 'Creator earnings', icon: 'arrow-down-circle', direction: 'in' },
  WITHDRAWAL_RESERVED: { label: 'Withdrawal reserved', icon: 'lock-closed-outline', direction: 'out' },
  WITHDRAWAL_SETTLED: { label: 'Withdrawal', icon: 'withdraw', direction: 'out' },
  WITHDRAWAL_REVERSED: { label: 'Withdrawal reversed', icon: 'return-down-back', direction: 'in' },
  WITHDRAWAL_FEE: { label: 'Withdrawal fee', icon: 'remove-circle-outline', direction: 'out' },
  COMMERCE_ORDER: { label: 'Purchase', icon: 'bag-outline', direction: 'out' },
  COMMERCE_REFUND: { label: 'Refund', icon: 'return-up-back', direction: 'in' },
  AUCTION_SETTLEMENT: { label: 'Auction win', icon: 'trophy', direction: 'in' },
  PAYOUT: { label: 'Payout', icon: 'cash-outline', direction: 'out' },
  // Backend kinds are TRANSFER_SEND / TRANSFER_RECEIVE; the *_SENT /
  // *_RECEIVED spellings stay mapped for legacy serialized payloads.
  TRANSFER_SEND: { label: 'Transfer sent', icon: 'arrow-forward-outline', direction: 'out' },
  TRANSFER_RECEIVE: { label: 'Transfer received', icon: 'arrow-back', direction: 'in' },
  TRANSFER_SENT: { label: 'Transfer sent', icon: 'arrow-forward-outline', direction: 'out' },
  TRANSFER_RECEIVED: { label: 'Transfer received', icon: 'arrow-back', direction: 'in' } };

/**
 * Fail-closed label for a kind with no copy: humanize the raw enum
 * ('SOME_NEW_KIND' → 'Some new kind') so the row stays truthful — it is
 * never dropped and never dressed up as a known transaction type.
 */
export function humanizeLedgerKind(kind: string): string {
  const humanized = kind
    .toLowerCase()
    .split('_')
    .filter(Boolean)
    .join(' ');
  if (!humanized) return 'Wallet entry';
  return humanized.charAt(0).toUpperCase() + humanized.slice(1);
}

export function getLedgerKindMeta(kind: string): { label: string; icon: string; direction: 'in' | 'out' | 'neutral' } {
  return LEDGER_KIND_META[kind] ?? {
    label: humanizeLedgerKind(kind),
    icon: 'ellipse-outline',
    direction: 'neutral' };
}

export function isSupportedLedgerCurrency(code: string | undefined): code is SupportedCurrencyCode {
  return code != null && code in CURRENCIES;
}

// ── Settlement status chip (G1) ─────────────────────────────────────────
//
// The backend states the settlement state of a withdrawal-linked ledger row
// from the live withdrawals row it joins (backend GET /wallet/1ze/:userId/ledger
// → settlementStatus). This resolver is the single gate both ledger list
// surfaces and the detail sheet read through: a value outside the closed set —
// null, absent on older backends, or a state this build does not know —
// resolves to null and the chip does not render (AGENTS.md §37.5, fail-closed).
// The tone grammar mirrors the payout status family (withdrawViewModels):
// awaiting outcome is amber, settled is green, failed is red, canceled is quiet.

export type LedgerSettlementStatus = 'pending' | 'complete' | 'failed' | 'canceled';

export type LedgerSettlementTone = 'warningText' | 'successText' | 'dangerText' | 'textMuted';

const LEDGER_SETTLEMENT_TONES: Record<LedgerSettlementStatus, LedgerSettlementTone> = {
  pending: 'warningText',
  complete: 'successText',
  failed: 'dangerText',
  canceled: 'textMuted' };

export function resolveLedgerSettlement(
  settlementStatus: string | null | undefined,
): { status: LedgerSettlementStatus; tone: LedgerSettlementTone } | null {
  if (
    settlementStatus !== 'pending'
    && settlementStatus !== 'complete'
    && settlementStatus !== 'failed'
    && settlementStatus !== 'canceled'
  ) {
    return null;
  }
  return { status: settlementStatus, tone: LEDGER_SETTLEMENT_TONES[settlementStatus] };
}

// ── Amount tone (reconciling-ledger grammar) ─────────────────────────────
//
// REA grounding (Coinbase_14.42.24.apk / Robinhood_2026.45.1.apk, sha256
// f7a2c4e3… / 310735c0…, rea 6.3.0 JADX 0.7.1): both references state the
// settlement state per ledger row and never colour an unsettled amount as a
// settled one — Robinhood ships the transfer lifecycle as its own module
// (com.robinhood.android.transfers.lib.threedsecure.ThreeDSecureActivity,
// gateway.removewallet.RemoveWalletActivity in the decoded manifest) and
// labels in-flight money distinctly until the bank leg confirms. So the
// amount column takes its tone from the SAME fail-closed settlement gate as
// the chip: pending money recedes (textSecondary — not yet the reader's to
// spend), failed money alarms, canceled money goes quiet, and only a
// settled row wears the direction tone. One resolver, both list paths —
// a chip saying "Pending" beside a green settled-tone amount is the ledger
// contradicting itself on one row.
export type LedgerAmountTone =
  | 'successText'
  | 'textPrimary'
  | 'textSecondary'
  | 'dangerText'
  | 'textMuted';

/** The tone the amount column renders in. `directionTone` is the settled
 *  row's own tone (credit → success, debit → primary); settlement states
 *  override it exactly as they override the chip. Fail-closed: a null
 *  settlement is the settled default, never an inferred state. */
export function resolveLedgerAmountTone(
  settlement: { status: LedgerSettlementStatus } | null,
  directionTone: 'successText' | 'textPrimary',
): LedgerAmountTone {
  if (!settlement) return directionTone;
  switch (settlement.status) {
    case 'pending':
      return 'textSecondary';
    case 'failed':
      return 'dangerText';
    case 'canceled':
      return 'textMuted';
    case 'complete':
    default:
      return directionTone;
  }
}

/** The running-balance line under a ledger amount, in the row's own asset.
 *  One formatter for both list paths (the month list and the Activity
 *  FlashList) so one ledger reads with one grammar — a row whose payload
 *  carries no settled balance shows "—", never an invented figure. */
export function formatLedgerBalanceText(
  item: { asset: string; currency: string | null | undefined; balanceAfterDisplay: number },
  formatFiat: (amount: number, currency: SupportedCurrencyCode, options?: { displayMode?: CurrencyDisplayMode }) => string,
): string {
  if (!Number.isFinite(item.balanceAfterDisplay)) return '—';
  if (item.asset === '1ZE') return formatCoOwnIze(item.balanceAfterDisplay, 3);
  return formatFiat(
    item.balanceAfterDisplay,
    isSupportedLedgerCurrency(item.currency) ? item.currency : 'GBP',
    { displayMode: 'fiat' });
}

/** "September 2026" from a ledger timestamp, in the reader's language. */
export function formatLedgerMonthLabel(createdAt: string): string {
  // `formatMonthHeading` is the same authority the day grouping below reads
  // through: one rule for "the band these rows belong to", and a value that
  // cannot be parsed yields nothing rather than its own raw text as a heading.
  return formatMonthHeading(createdAt);
}

/** The reader's own month for a ledger row, as `YYYY-MM`, or null when there is no readable instant. */
function localMonthKey(createdAt: string): string | null {
  const dayKey = localDayKey(createdAt);
  return dayKey ? dayKey.slice(0, 7) : null;
}

/**
 * A band of ledger rows that belong to one point in time, and what it is called.
 *
 * `key` is the time itself — a `YYYY-MM-DD` day or `YYYY-MM` month on the
 * reader's clock — never the words the heading renders. List keys, ordering and
 * grouping all read the key, so a row cannot move between bands because a
 * heading happened to read differently. `UNDATED_LEDGER_GROUP` is the one key
 * that names no time: rows whose clock the app could not read.
 */
export type LedgerTimeGroup = { key: string; title: string; items: WalletLedgerItem[] };

export const UNDATED_LEDGER_GROUP = 'undated';

/** Group by calendar month, newest first. */
export function groupLedgerByMonth(items: WalletLedgerItem[]): LedgerTimeGroup[] {
  const groups = new Map<string, WalletLedgerItem[]>();
  const undated: WalletLedgerItem[] = [];
  for (const item of items) {
    // The key is the reader's calendar month through the same day authority the
    // day grouping uses, not a `new Date(...)` of whatever string the backend
    // sent: two surfaces of one wallet splitting the same row into different
    // bands is the row being in two places.
    const key = localMonthKey(item.createdAt);
    if (!key) {
      undated.push(item);
      continue;
    }
    const list = groups.get(key);
    if (list) list.push(item);
    else groups.set(key, [item]);
  }
  const ordered = Array.from(groups.entries())
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([key, groupItems]) => ({ key, title: formatLedgerMonthLabel(groupItems[0].createdAt), items: groupItems }));
  // Rows whose clock cannot be read are still money. They render, in a final
  // band with no month named for them.
  return undated.length > 0 ? [...ordered, { key: 'undated', title: '', items: undated }] : ordered;
}

/**
 * One group per calendar day, newest first.
 *
 * A ledger day is a record — the reader quotes it back — so its heading is
 * `formatDayLabel`, the record form of a day name, not the relative wording a
 * browsed thread uses. Grouping, ordering and list keys go through `localDayKey`
 * so the same row cannot land in two days depending on how a heading happened to
 * read. Rows whose clock cannot be read are kept, in one final group with no
 * heading: no day can be honestly claimed for them.
 */
export function groupLedgerByDay(
  items: WalletLedgerItem[],
): Array<{ key: string; title: string; items: WalletLedgerItem[] }> {
  const groups = new Map<string, WalletLedgerItem[]>();
  const undated: WalletLedgerItem[] = [];
  for (const item of items) {
    const key = localDayKey(item.createdAt);
    if (!key) {
      undated.push(item);
      continue;
    }
    const list = groups.get(key);
    if (list) list.push(item);
    else groups.set(key, [item]);
  }
  const ordered = Array.from(groups.entries())
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([key, groupItems]) => ({ key, title: formatDayLabel(groupItems[0].createdAt), items: groupItems }));
  return undated.length > 0 ? [...ordered, { key: 'undated', title: '', items: undated }] : ordered;
}

/** Signed display net per asset for a set of rows — 1ZE units and fiat
 *  major units never mix into one number. */
export function ledgerAssetNets(items: WalletLedgerItem[]): { ize: number; fiatByCurrency: Map<string, number> } {
  let ize = 0;
  const fiatByCurrency = new Map<string, number>();
  for (const item of items) {
    if (item.asset === '1ZE') ize += item.amountDisplay;
    else {
      // A FIAT ledger row is denominated in its own pocket currency. FX
      // commands write source and target legs in different currencies; adding
      // their bare amounts would publish a fictitious net in whichever symbol
      // happened to occur first.
      const currency = item.currency?.trim().toUpperCase() || 'GBP';
      fiatByCurrency.set(currency, (fiatByCurrency.get(currency) ?? 0) + item.amountDisplay);
    }
  }
  return { ize, fiatByCurrency };
}

/** "+2.500 1ZE · −£3.20" — the signed nets a month rail (or summary)
 *  shows. Only non-zero segments render; an all-zero month shows nothing. */
export function formatLedgerNets(
  items: WalletLedgerItem[],
  formatFiat: (amount: number, currency: SupportedCurrencyCode, options?: { displayMode?: CurrencyDisplayMode }) => string
): string {
  const { ize, fiatByCurrency } = ledgerAssetNets(items);
  const parts: string[] = [];
  // 1ZE digits go through the shared currency formatter — reader-locale
  // grouping at the ledger's 3-decimal precision — not a bare toFixed, which
  // writes dot-decimal ungrouped for every reader.
  if (ize !== 0) parts.push(`${ize > 0 ? '+' : '\u2212'}${formatCoOwnIze(Math.abs(ize), 3)}`);
  for (const [currency, fiat] of [...fiatByCurrency.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (fiat === 0) continue;
    const currencyLabel = isSupportedLedgerCurrency(currency)
      ? formatFiat(Math.abs(fiat), currency, { displayMode: 'fiat' })
      : `${groupedNumber(Math.abs(fiat))} ${currency}`;
    parts.push(`${fiat > 0 ? '+' : '\u2212'}${currencyLabel}`);
  }
  return parts.join(' \u00b7 ');
}

// ── CSV export ────────────────────────────────────────────────────────

/** RFC-4180-style escaping — quotes, commas and newlines. */
function csvEscape(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** Real client-side export — the loaded rows, oldest first. Mirrors the
 *  web HistoryView export shape (Date, Description, Type, Amount, Balance). */
export function ledgerToCsv(items: WalletLedgerItem[]): string {
  const header = 'Date,Description,Type,Asset,Amount,Balance';
  const rows = [...items]
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() || a.id - b.id)
    .map((item) => {
      const precision = item.asset === '1ZE' ? 3 : 2;
      return [
        item.createdAt.slice(0, 10),
        getLedgerKindMeta(item.kind).label,
        item.kind,
        item.asset,
        item.amountDisplay.toFixed(precision),
        item.balanceAfterDisplay.toFixed(precision) ]
        .map((cell) => csvEscape(String(cell)))
        .join(',');
    });
  return [header, ...rows].join('\n');
}
