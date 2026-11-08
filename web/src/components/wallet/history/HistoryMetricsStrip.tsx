import { formatLedgerMoney, signedLedgerMoney } from '../ledgerViewModel';

export interface CurrencyBucket {
  currency: string;
  asset?: '1ZE' | 'FIAT';
  total: number;
}

export interface NetBucket {
  currency: string;
  asset?: '1ZE' | 'FIAT';
  net: number;
}

interface HistoryMetricsStripProps {
  moneyInByCurrency: CurrencyBucket[];
  moneyOutByCurrency: CurrencyBucket[];
  nets: NetBucket[];
  /** Rows matching the current filters — the strip's fourth stat. */
  transactionCount: number;
}

/** One stat cell — flat at every breakpoint; the gap-px grid below
 *  draws the hairlines, so the cell just needs canvas fill + padding. */
function StatCell({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-background px-4 py-3.5 sm:px-6 lg:py-4">
      <p className="text-label text-text-muted">
        {label}
      </p>
      {children}
    </div>
  );
}

export function HistoryMetricsStrip({
  moneyInByCurrency,
  moneyOutByCurrency,
  nets,
  transactionCount,
}: HistoryMetricsStripProps) {
  return (
    // One flat stat strip at every breakpoint — 1px gaps over a
    // hairline-coloured track draw the dividers (the settings/hub
    // grammar); cells sit on the page canvas, no card chrome.
    <div className="mt-6 grid grid-cols-1 gap-px border-y border-border-subtle bg-border-subtle sm:grid-cols-2 lg:grid-cols-4">
      <StatCell label="Money in (Credits)">
        {moneyInByCurrency.length > 0 ? (
          moneyInByCurrency.map((b) => (
            <p key={b.currency} className="tnum mt-1 text-section-title font-bold text-coown-up">
              +{formatLedgerMoney(b.total, b.currency, b.asset)}
            </p>
          ))
        ) : (
          <p className="mt-1 text-section-title font-bold text-text-muted">—</p>
        )}
      </StatCell>

      <StatCell label="Money out (Debits)">
        {moneyOutByCurrency.length > 0 ? (
          moneyOutByCurrency.map((b) => (
            <p key={b.currency} className="tnum mt-1 text-section-title font-bold text-text-primary">
              −{formatLedgerMoney(b.total, b.currency, b.asset)}
            </p>
          ))
        ) : (
          <p className="mt-1 text-section-title font-bold text-text-muted">—</p>
        )}
      </StatCell>

      <StatCell label="Net movement">
        {nets.length > 0 ? (
          nets.map((b) => (
            <p
              key={b.currency}
              className={`tnum mt-1 text-section-title font-bold ${
                b.net >= 0 ? 'text-coown-up' : 'text-text-primary'
              }`}
            >
              {signedLedgerMoney(b.net, b.currency, b.asset)}
            </p>
          ))
        ) : (
          <p className="mt-1 text-section-title font-bold text-text-muted">—</p>
        )}
      </StatCell>

      <StatCell label="Transactions">
        <p className="tnum mt-1 text-section-title font-bold text-text-primary">
          {transactionCount.toLocaleString('en-GB')}
        </p>
      </StatCell>
    </div>
  );
}
