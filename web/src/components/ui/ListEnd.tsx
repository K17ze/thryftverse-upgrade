import Link from 'next/link';
import { Icon } from './Icon';

/**
 * ListEnd — the quiet closing affordance for a finite board or feed.
 * A centred hairline + meta line (the feeds' "You've reached the end"
 * grammar) signs the list off so a short result set reads as complete
 * rather than abandoned mid-page.
 *
 * An optional `action` carries a genuine forward step where one exists
 * (my-bids → live auctions, offers → explore). It renders only for a
 * real destination — the marker never fabricates filler.
 */
export function ListEnd({
  label = "You've reached the end",
  action,
  className = '',
}: {
  label?: string;
  /** A real next step — rendered as a quiet text link under the marker. */
  action?: { href: string; label: string };
  className?: string;
}) {
  return (
    <div
      className={`flex flex-col items-center gap-2.5 px-4 py-10 sm:px-6 ${className}`}
    >
      <span className="h-px w-10 bg-border-subtle" aria-hidden />
      <p className="text-meta text-text-muted">{label}</p>
      {action ? (
        <Link
          href={action.href}
          className="pressable inline-flex items-center gap-1 text-meta font-semibold text-text-primary"
        >
          {action.label}
          <Icon name="forward" size={14} />
        </Link>
      ) : null}
    </div>
  );
}
