'use client';

/**
 * TransactionDetailDrawer — transaction inspection drawer.
 * Flat canvas, hairline dividers, strict tabular figures.
 *
 * Money truthfulness: wallet_ledger rows are committed double-entry
 * facts — id, tx_id, asset, signed amount, the leg's own currency, kind,
 * ref_type/ref_id, balance_after, created_at. This drawer renders only
 * what the row actually carries: the honest kind label, date, signed
 * amount in the leg's currency, the real references (kind/refType/refId/
 * txId — omitted when empty, never faked), the wire's running balance,
 * and a link to the underlying record when the ref type maps to a known
 * route. No minted references, no invented rails, no lifecycle theatre.
 */

import Link from 'next/link';
import { Sheet } from '@/components/ui/Sheet';
import { Icon, type AppIconName } from '@/components/ui/Icon';
import {
  formatLedgerMoney,
  ledgerMovementLabel,
  resolveEntrySettlement,
  resolveLedgerAmountTone,
  signedLedgerMoney,
  type WalletLedgerEntry,
} from './ledgerViewModel';

interface TransactionDetailDrawerProps {
  entry: WalletLedgerEntry | null;
  open: boolean;
  onClose: () => void;
}

const KIND_DISPLAY: Record<
  WalletLedgerEntry['kind'],
  { label: string; icon: AppIconName }
> = {
  sale: { label: 'Sale proceeds', icon: 'arrowUp' },
  purchase: { label: 'Order purchase', icon: 'bag' },
  topup: { label: 'Wallet deposit', icon: 'card' },
  withdrawal: { label: 'Bank withdrawal', icon: 'payout' },
  fee: { label: 'Protection fee', icon: 'receipt' },
  conversion: { label: 'Currency conversion', icon: 'sort' },
  refund: { label: 'Order refund', icon: 'repeat' },
  transfer: { label: 'Transfer', icon: 'send' },
  other: { label: 'Wallet movement', icon: 'receipt' },
};

/** Link the ledger leg's ref_id to a real route — only for ref types
 *  whose id resolves to a page that exists. Everything else renders the
 *  reference as text in the detail table. */
function sourceLink(entry: WalletLedgerEntry): { href: string; label: string } | null {
  const st = (entry.sourceType ?? '').toLowerCase();
  const id = entry.sourceId?.trim();
  if (!id) return null;
  // Order-bound legs carry the order id in ref_id.
  if (
    st === 'order_payment' ||
    st === 'order_delivery' ||
    st === 'refund' ||
    st === 'commerce_order' ||
    st === 'commerce_order_refund'
  ) {
    return { href: `/orders/${id}`, label: 'View order' };
  }
  if (st === 'payout' || st === 'withdrawal') {
    return { href: '/wallet/payouts', label: 'View payouts' };
  }
  return null;
}

export function TransactionDetailDrawer({
  entry,
  open,
  onClose,
}: TransactionDetailDrawerProps) {
  if (!entry) return null;

  // wallet_ledger legs title off their raw kind — the honest movement
  // label ('Exchanged →', 'Sent'); fixture/session legs use the category.
  const category = KIND_DISPLAY[entry.kind] ?? {
    label: 'Wallet movement',
    icon: 'receipt' as AppIconName,
  };
  const meta = entry.movementKind
    ? { label: ledgerMovementLabel(entry.movementKind), icon: category.icon }
    : category;

  const positive = entry.amount > 0;
  // Same fail-closed settlement gate as both list paths — the detail
  // sheet must never state a settlement the row cannot evidence, and
  // the amount never wears a settled tone while unsettled.
  const settlement = resolveEntrySettlement(entry);
  const amountClass = resolveLedgerAmountTone(
    settlement,
    positive ? 'text-coown-up' : 'text-text-primary',
  );
  const link = sourceLink(entry);

  return (
    <Sheet open={open} onClose={onClose} title="Transaction details" maxWidth={480}>
      <div className="px-5 py-6">
        {/* Amount display header */}
        <div className="border-b border-border-subtle pb-6 text-center">
          <Icon
            name={meta.icon}
            size={32}
            className={positive ? 'text-coown-up' : 'text-text-secondary'}
          />
          <p className={`tnum mt-3 text-screen-title font-bold tracking-tight ${amountClass}`}>
            {signedLedgerMoney(entry.amount, entry.currency, entry.asset)}
          </p>
          <div className="mt-2 flex items-center justify-center gap-2">
            <span
              className={`flex items-center gap-1 text-caption font-medium ${
                settlement ? settlement.className : 'text-text-secondary'
              }`}
            >
              <Icon
                name={settlement == null || settlement.status === 'complete' ? 'check' : 'clock'}
                size={12}
                className="shrink-0"
              />
              {settlement ? settlement.label : 'Posted'}
            </span>
            <span className="text-caption text-text-muted">·</span>
            <span className="text-caption text-text-muted">{meta.label}</span>
          </div>
        </div>

        {/* Wire-field detail table — the sheet title already names it. */}
        <div className="mt-6">
          <dl className="divide-y divide-border-subtle border-y border-border-subtle">
            <div className="flex items-baseline justify-between gap-4 py-3">
              <dt className="text-body text-text-secondary">Description</dt>
              <dd className="max-w-[65%] text-right text-body font-medium text-text-primary">
                {entry.description}
              </dd>
            </div>
            <div className="flex items-baseline justify-between py-3">
              <dt className="text-body text-text-secondary">Date</dt>
              <dd className="tnum text-body text-text-primary">
                {new Date(entry.date).toLocaleString('en-GB', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </dd>
            </div>
            <div className="flex items-baseline justify-between py-3">
              <dt className="text-body text-text-secondary">Currency</dt>
              <dd className="text-body text-text-primary">
                {(entry.currency ?? 'GBP').toUpperCase()}
              </dd>
            </div>
            {entry.movementKind ? (
              <div className="flex items-baseline justify-between py-3">
                <dt className="text-body text-text-secondary">Type</dt>
                <dd className="text-body text-text-primary">{entry.movementKind}</dd>
              </div>
            ) : null}
            {link ? (
              <div className="flex items-baseline justify-between py-3">
                <dt className="text-body text-text-secondary">Source</dt>
                <dd>
                  <Link
                    href={link.href}
                    onClick={onClose}
                    className="pressable inline-flex items-center gap-1.5 text-body font-medium text-text-primary underline-offset-4 hover:underline"
                  >
                    {link.label}
                    <Icon name="forward" size={14} />
                  </Link>
                </dd>
              </div>
            ) : null}
            {entry.sourceType?.trim() ? (
              <div className="flex items-baseline justify-between py-3">
                <dt className="text-body text-text-secondary">Reference type</dt>
                <dd className="text-body text-text-primary">{entry.sourceType}</dd>
              </div>
            ) : null}
            {entry.sourceId?.trim() ? (
              <div className="flex items-baseline justify-between gap-4 py-3">
                <dt className="text-body text-text-secondary">Reference</dt>
                <dd className="tnum max-w-[65%] break-all text-right text-body text-text-primary">
                  {entry.sourceId}
                </dd>
              </div>
            ) : null}
            {entry.txId?.trim() ? (
              <div className="flex items-baseline justify-between gap-4 py-3">
                <dt className="text-body text-text-secondary">Transaction ID</dt>
                <dd className="tnum max-w-[65%] break-all text-right text-body text-text-primary">
                  {entry.txId}
                </dd>
              </div>
            ) : null}
            {/* Running balance — the wire's own balanceAfterDisplay on
                live legs, the reconstructed statement walk on fixture
                rows; rendered in the leg's currency. */}
            {entry.balance != null ? (
              <div className="flex items-baseline justify-between py-3">
                <dt className="text-body text-text-secondary">Running balance</dt>
                <dd className="tnum text-body font-semibold text-text-primary">
                  {formatLedgerMoney(entry.balance, entry.currency, entry.asset)}
                </dd>
              </div>
            ) : null}
          </dl>
        </div>

        <div className="mt-8 px-1 pt-1">
          <Link
            href="/support"
            className="pressable text-caption text-text-muted hover:text-text-primary"
          >
            Need help with this transaction?
          </Link>
        </div>
      </div>
    </Sheet>
  );
}
