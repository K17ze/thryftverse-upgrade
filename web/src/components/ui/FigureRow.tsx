/**
 * FigureRow — a row of labelled figures, separated by space.
 *
 * Why this exists (2026-10-12). The analytics and seller surfaces the owner
 * named render their headline numbers the same way: a grid of tiles separated
 * by 1px lines — `divide-x divide-border-subtle` with a `border-y` cap, or a
 * `gap-px bg-border-subtle` grid that draws the same line out of the gap.
 * Both produce the look of a generic dashboard widget: five boxes in a row,
 * each containing a caption and a number, the boxes rather than the figures
 * being the thing you are looking at.
 *
 * What a row of figures actually needs:
 *   - the caption bound to its own number (a `<dl>` does that semantically, so
 *     a screen reader pairs them and no proximity guessing is needed);
 *   - gutters wide enough that separation is obvious without a line — 32px,
 *     against the 12px padding plus 1px line it replaces;
 *   - the first figure flush with the heading and body above it, instead of the
 *     `first:pl-0` correction hack that bordered grids need;
 *   - no line claiming a relationship the data doesn't have. A rule between
 *     "Views" and "Watchers" implies a shared table; these are independent
 *     measurements that happen to be shown together.
 *
 * Interaction targets keep their hit area: a clickable figure gets a hover band
 * that extends outside the text (`-mx-2 px-2`) so the figures stay aligned
 * while the pressed area stays comfortable. A figure that is a link says what
 * pressing it opens.
 *
 * The count variants are static class strings so Tailwind can see them, and
 * narrow viewports collapse to two columns rather than shrinking the figures.
 */

import Link from 'next/link';
import type { ReactNode } from 'react';

export interface Figure {
  label: string;
  /** The measured value, already formatted for display. A placeholder while the
   *  figure is still loading belongs here, not under the number: an empty slot
   *  next to a caption reads as a measurement of nothing. */
  value: ReactNode;
  /** A qualifier that belongs to this figure's meaning, not to the section:
   *  "· est.", "· of listing views". Rendered inside the caption so the
   *  reader gets it before the number. */
  note?: ReactNode;
  /** A line under the figure: a delta, a comparison, a source. */
  detail?: ReactNode;
  /** Makes the whole figure a target. */
  href?: string;
  /** What the target opens. Defaults to "Open <label>". */
  hrefLabel?: string;
}

const COLUMNS = {
  2: 'grid-cols-2',
  3: 'grid-cols-2 sm:grid-cols-3',
  4: 'grid-cols-2 sm:grid-cols-4',
  5: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5',
} as const;

interface FigureRowProps {
  figures: Figure[];
  /** Names the group for assistive tech: "Performance metrics", not "grid". */
  ariaLabel: string;
  columns?: keyof typeof COLUMNS;
  className?: string;
}

export function FigureRow({ figures, ariaLabel, columns = 3, className = '' }: FigureRowProps) {
  const tracks = COLUMNS[columns] ?? COLUMNS[3];
  return (
    <dl aria-label={ariaLabel} className={`grid ${tracks} gap-x-8 gap-y-5 ${className}`.trim()}>
      {figures.map((figure) => (
        <div
          key={figure.label}
          className={`relative -mx-2 min-w-0 px-2 py-1 ${
            figure.href ? 'transition-colors hover:bg-surface-alt' : ''
          }`}
        >
          <dt className="text-meta text-text-muted">
            {figure.label}
            {figure.note ? <span className="ml-1 normal-case tracking-normal">{figure.note}</span> : null}
          </dt>
          <dd className="tnum mt-1.5 text-price-list font-semibold text-text-primary">{figure.value}</dd>
          {figure.detail ? <div className="mt-1">{figure.detail}</div> : null}
          {figure.href ? (
            <Link
              href={figure.href}
              aria-label={figure.hrefLabel ?? `Open ${figure.label.toLowerCase()}`}
              className="absolute inset-0"
            />
          ) : null}
        </div>
      ))}
    </dl>
  );
}
