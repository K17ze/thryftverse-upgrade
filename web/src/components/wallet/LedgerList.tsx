'use client';

/**
 * LedgerList — flat transaction ledger grouped by calendar month with
 * sticky month rails, hairline separators. Signed tabular amounts with
 * the running balance beneath; pending rows show a quiet text status and
 * an em-dash balance until they settle.
 * Clicking any row triggers onSelect to inspect the full Polymarket/eBay-standard
 * TransactionDetailDrawer.
 */

import { EmptyState } from '@/components/ui/EmptyState';
import { Icon, type AppIconName } from '@/components/ui/Icon';
import {
  formatLedgerMoney,
  formatMonthLabel,
  groupByMonth,
  netsByCurrency,
  resolveEntrySettlement,
  resolveLedgerAmountTone,
  signedLedgerMoney,
  type WalletLedgerEntry,
} from './ledgerViewModel';

const KIND_META: Record<
  WalletLedgerEntry['kind'],
  { icon: AppIconName; iconClass: string; label: string }
> = {
  topup: { icon: 'card', iconClass: 'text-text-secondary', label: 'Top-up' },
  withdrawal: { icon: 'payout', iconClass: 'text-text-secondary', label: 'Payout' },
  sale: { icon: 'arrowUp', iconClass: 'text-coown-up', label: 'Sale' },
  purchase: { icon: 'bag', iconClass: 'text-text-secondary', label: 'Purchase' },
  fee: { icon: 'receipt', iconClass: 'text-text-muted', label: 'Fee' },
  conversion: { icon: 'sort', iconClass: 'text-text-secondary', label: 'Conversion' },
  refund: { icon: 'repeat', iconClass: 'text-text-secondary', label: 'Refund' },
  transfer: { icon: 'send', iconClass: 'text-text-secondary', label: 'Transfer' },
  other: { icon: 'receipt', iconClass: 'text-text-muted', label: 'Movement' },
};

/** The lg table grid — date | type | description | amount | status |
 *  chevron. Header and rows share this template so columns align. */
const LEDGER_GRID =
  'lg:grid-cols-[2.5rem_minmax(0,8.5rem)_minmax(0,1fr)_minmax(0,9rem)_minmax(0,6.5rem)_1.25rem]';

/** Day-of-month for the desktop date column — the month group header
 *  already carries month + year, so the cell stays a bare day number. */
function dayOfMonth(iso: string): string {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? String(d.getDate()) : '—';
}

/** One ledger row — type icon, day column (lg+), description, signed
 *  amount + running balance, with click inspection. With `table` the row
 *  becomes a real grid at lg (date | type | description | amount |
 *  status) — the history surface's column grammar; the wallet-home
 *  preview keeps the compact row. */
export function LedgerRow({
  entry,
  desktopOnly = false,
  table = false,
  onSelect,
}: {
  entry: WalletLedgerEntry;
  /** Renders at lg+ only — the wallet home preview keeps three rows on
   *  mobile and deepens the ledger column on desktop. */
  desktopOnly?: boolean;
  table?: boolean;
  onSelect?: (entry: WalletLedgerEntry) => void;
}) {
  const meta = KIND_META[entry.kind] ?? {
    icon: 'receipt',
    iconClass: 'text-text-secondary',
    label: 'Movement',
  };
  const positive = entry.amount > 0;
  // The reconciling-ledger gate (native LedgerRow parity): the status
  // word and the amount column take their tone from the SAME fail-closed
  // settlement resolver — pending money recedes and says so, failed
  // alarms, canceled goes quiet, and only a settled row wears the
  // direction tone. A null settlement is the settled default, never an
  // inferred state.
  const settlement = resolveEntrySettlement(entry);
  const amountClass = resolveLedgerAmountTone(
    settlement,
    positive ? 'text-coown-up' : 'text-text-primary',
  );
  // lg:grid never doubles up with lg:flex — the two display utilities
  // would be order-dependent, so the class resolves once here. Desktop-only
  // rows are hidden on the <li>, not on the row box, so a hidden row is a
  // hidden list item instead of a list item holding an orphaned control.
  const display = table ? 'flex lg:grid' : 'flex';

  // Two nodes, two jobs. The <li> is the ledger row as a list item — the
  // thing a screen reader counts ("7 items in this month"). The element
  // inside it is the control that opens the transaction sheet. Carrying
  // role="button" on the <li> itself removed the row from its list (axe
  // `list`: a <ul> may not have a [role=button] child) and its aria-label
  // replaced the row's own words (axe label-content-name-mismatch / WCAG
  // 2.4.4). The row already prints the description, the signed amount and
  // the running balance, so its name comes from that text.
  return (
    <li className={desktopOnly ? 'hidden lg:block' : undefined}>
      <div
        role={onSelect ? 'button' : undefined}
        tabIndex={onSelect ? 0 : undefined}
        onClick={onSelect ? () => onSelect(entry) : undefined}
        onKeyDown={
          onSelect
            ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelect(entry);
                }
              }
            : undefined
        }
        className={`group ${display} items-center gap-3.5 px-4 py-3.5 sm:px-6 transition-colors ${
          table ? `lg:grid ${LEDGER_GRID} lg:items-center lg:gap-x-5` : ''
        } ${
          onSelect
            ? 'cursor-pointer hover:bg-row active:bg-row-pressed focus:bg-surface-raised/50'
            : ''
        }`}
      >
      {/* Date — the month group carries month + year, so the cell stays
          a bare day number. Table mode only: `lg:w-full` would seize the
          whole flex row in the compact preview and push siblings
          off-canvas. */}
      {table ? (
        <span className="hidden w-8 shrink-0 text-right text-meta text-text-muted tnum lg:block lg:w-full lg:justify-self-end">
          {dayOfMonth(entry.date)}
        </span>
      ) : null}
      {/* Type — bare icon at every size (no chrome well on flat canvas);
          the label is the lg column text. */}
      <span className="flex min-w-0 shrink-0 items-center gap-2.5">
        <Icon name={meta.icon} size={18} className={`shrink-0 ${meta.iconClass}`} />
        {table ? (
          <span className="clamp-1 hidden text-meta text-text-secondary lg:inline">
            {meta.label}
          </span>
        ) : null}
      </span>
      <div className="min-w-0 flex-1">
        <p className="clamp-1 text-body text-text-primary">{entry.description}</p>
        {settlement ? (
          // Flat tinted state word — the state IS the signal; no pulsing
          // dot, no pill (native settlement-chip grammar). In table rows
          // it files under Status at lg instead.
          <p className={`mt-0.5 text-meta ${settlement.className} ${table ? 'lg:hidden' : ''}`}>
            {settlement.label}
          </p>
        ) : null}
      </div>
      <div className="shrink-0 text-right">
        <p className={`tnum text-body font-semibold ${amountClass}`}>
          {signedLedgerMoney(entry.amount, entry.currency, entry.asset)}
        </p>
        {/* Running balance in the row's own asset — "—" when the payload
            carries no settled balance, never an invented figure. */}
        <p className="tnum text-caption text-text-muted">
          {entry.balance == null
            ? '—'
            : formatLedgerMoney(entry.balance, entry.currency, entry.asset)}
        </p>
      </div>
      {table ? (
        <span className="hidden min-w-0 lg:block">
          {settlement ? (
            <span className={`text-meta ${settlement.className}`}>{settlement.label}</span>
          ) : (
            <span className="text-meta text-text-muted">—</span>
          )}
        </span>
      ) : null}
      {onSelect ? (
        <span className="hidden text-text-muted opacity-0 group-hover:opacity-100 sm:block lg:justify-self-end">
          <Icon name="forward" size={14} />
        </span>
      ) : null}
      </div>
    </li>
  );
}

interface LedgerListProps {
  entries: WalletLedgerEntry[];
  emptyTitle: string;
  emptySubtitle: string;
  /** Labelled next-step for the empty state (e.g. 'Clear filters'). */
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
  onSelectEntry?: (entry: WalletLedgerEntry) => void;
}

export function LedgerList({
  entries,
  emptyTitle,
  emptySubtitle,
  emptyActionLabel,
  onEmptyAction,
  onSelectEntry,
}: LedgerListProps) {
  if (entries.length === 0) {
    return (
      <EmptyState
        compact
        icon="receipt"
        title={emptyTitle}
        subtitle={emptySubtitle}
        actionLabel={emptyActionLabel}
        onAction={onEmptyAction}
      />
    );
  }

  const groups = groupByMonth(entries);

  return (
    <div className="border-t border-border-subtle">
      {/* Column header — desktop table grammar; mirrors the row grid.
          Visual signpost only (month rails carry the grouping). */}
      <div
        aria-hidden="true"
        className={`hidden border-b border-border-subtle px-4 pb-2 pt-3 sm:px-6 lg:grid ${LEDGER_GRID} lg:gap-x-5`}
      >
        <span className="text-right text-label text-text-muted">Date</span>
        <span className="text-label text-text-muted">Type</span>
        <span className="text-label text-text-muted">Description</span>
        <span className="text-right text-label text-text-muted">Amount</span>
        <span className="text-label text-text-muted">Status</span>
        <span />
      </div>
      {groups.map(([month, items]) => {
        // Per-currency month nets — one segment per currency present,
        // never a blended figure across currencies (mirrors native's
        // formatLedgerNets " · "-joined segments).
        const nets = netsByCurrency(items);
        return (
          <section key={month} aria-label={formatMonthLabel(month)}>
            {/* Sticky month rail — rides under the global header */}
            <h3 className="sticky top-16 z-sticky flex items-baseline justify-between gap-3 border-b border-border-subtle bg-background px-4 pb-2 pt-4 sm:px-6 md:top-18">
              <span className="text-label text-text-muted">
                {formatMonthLabel(month)}
              </span>
              <span className="tnum text-caption font-semibold text-text-muted">
                {nets.map((seg, i) => (
                  <span
                    key={seg.currency}
                    className={
                      seg.net > 0
                        ? 'text-coown-up'
                        : seg.net < 0
                          ? 'text-text-secondary'
                          : 'text-text-muted'
                    }
                  >
                    {i > 0 ? <span className="text-text-muted"> · </span> : null}
                    {signedLedgerMoney(seg.net, seg.currency, seg.asset)}
                  </span>
                ))}
              </span>
            </h3>
            <ul className="divide-y divide-border-subtle">
              {items.map((entry) => (
                <LedgerRow
                  key={entry.id}
                  entry={entry}
                  table
                  onSelect={onSelectEntry}
                />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
