import Link from 'next/link';
import { Button } from './Button';
import { Icon, type AppIconName } from './Icon';

/**
 * NoResults — the shared zero-result pattern (wave37 T6 / F15). A
 * dead-end "nothing found" is a conversion killer, so the state always
 * carries its three parts, not just a title:
 *
 *   1. query echo — the attempted query repeated verbatim, so the miss is
 *      attributable ("No results for “denim jacke”" tells the user where
 *      to fix it; a bare "No results" does not)
 *   2. reset affordance — one control that undoes the narrowing (clear
 *      filters / clear the query); the recovery lever, not a decoration
 *   3. forward path — at least one route out (browse all, a category, a
 *      popular search) so zero results is a junction, not a wall
 *
 * SearchRecovery is the rich instance of this pattern on /search (it adds
 * did-you-mean, popular searches and category tiles). This is the generic
 * surface the other results views adopt — RefinedResults' filtered-empty
 * and catalogue-empty branches render it. Visual grammar is EmptyState's:
 * flat canvas, resting glyph, one title, quiet actions — no icon theatre.
 */
export interface NoResultsProps {
  icon?: AppIconName;
  /** The attempted query — echoed verbatim in the title when present. */
  query?: string;
  /** Title when there is no query to echo (filtered/empty surfaces). */
  title?: string;
  /** One line of "what to try next" — kept terse, marketplace grammar. */
  hint?: string;
  /** Reset affordance — label + handler. Omit only when there is nothing
   *  to reset (a never-filtered surface); the forward paths still apply. */
  resetLabel?: string;
  onReset?: () => void;
  /** Forward paths out of the dead end — categories, browse, popular
   *  searches. At least one is expected on a zero-result surface. */
  alternatives?: ReadonlyArray<{ label: string; href: string }>;
  /** Reduced padding for panes narrower than a full screen. */
  compact?: boolean;
  /** Opt the root into role="status" — for zero-result states that mount
   *  as a live update (a settled query/filter). A first-paint static
   *  empty isn't an update, so it stays off by default. */
  announce?: boolean;
}

export function NoResults({
  icon = 'search',
  query,
  title = 'No results',
  hint,
  resetLabel,
  onReset,
  alternatives = [],
  compact,
  announce = false,
}: NoResultsProps) {
  return (
    <div
      role={announce ? 'status' : undefined}
      className={`flex flex-col items-center px-6 text-center ${compact ? 'py-12' : 'py-24'}`}
    >
      <Icon name={icon} size={32} className="mb-4 text-text-muted" />
      <h2 className="text-section-title font-semibold text-text-primary">
        {query ? `No results for “${query}”` : title}
      </h2>
      {hint ? (
        <p className="mt-1.5 max-w-copy text-body text-text-secondary">{hint}</p>
      ) : null}
      {resetLabel && onReset ? (
        <Button variant="outline" size="md" className="mt-5" onClick={onReset}>
          {resetLabel}
        </Button>
      ) : null}
      {alternatives.length > 0 ? (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
          {alternatives.map((a) => (
            <Link
              key={`${a.href}|${a.label}`}
              href={a.href}
              className="pressable rounded-md text-caption font-semibold text-text-secondary underline underline-offset-4 hover:text-text-primary"
            >
              {a.label}
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}
