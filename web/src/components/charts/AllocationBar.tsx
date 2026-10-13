'use client';

/**
 * AllocationBar — where the money actually is.
 *
 * The first version was a stacked strip with a legend of coloured dots beside it.
 * That is the shape a charting library produces when it is asked to show a
 * part-to-whole, and it asks the reader to do a lookup: match a dot's colour to
 * a slice's colour, then read the number attached to neither. A strip of
 * unlabelled colour says "there is a distribution" without saying what it is,
 * which is why a portfolio's own summary was the part of the page that read most
 * mechanically.
 *
 * A share is a comparison against the whole, so the bar is measured against a
 * 100% track and every holding sits on that same track: bar length is the
 * share, and the eye compares lengths directly instead of matching colours. This
 * is the house bar-row grammar BarChart already uses, with the one change a
 * part-to-whole needs — the denominator is 100, not the largest bar — and it
 * states the denominator in words too, because a percentage without its base is
 * half a fact. Money is printed next to the percentage: "27%" tells a member
 * nothing they can act on without knowing what 27% of.
 *
 * Labels are never truncated to fit a legend any more; the row *is* the label.
 */

export interface AllocationSegment {
  label: string;
  pct: number;
  color: string;
  /** Stable key for the row; the label is not always unique. */
  id?: string;
  /** What the share is worth. Without it the row is a statistic, not a holding. */
  valueGbp?: number | null;
  /** A short qualifier shown beside the holding: a lot code, "3 shares", a status. */
  note?: string;
}

interface AllocationBarProps {
  segments: AllocationSegment[];
  /** Printed above the rows so the base of every percentage is on the page. */
  basisLabel?: string;
  formatValue?: (gbp: number) => string;
  ariaLabel?: string;
}

const formatGbp = (gbp: number) =>
  gbp.toLocaleString('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 });

export function AllocationBar({
  segments,
  basisLabel,
  formatValue = formatGbp,
  ariaLabel,
}: AllocationBarProps) {
  const rows = segments.filter((s) => s.pct > 0);
  if (rows.length === 0) return null;

  const label = ariaLabel ?? `Allocation across ${rows.length} holdings`;

  return (
    <div>
      {basisLabel ? (
        <p className="mb-2 text-caption text-text-muted">{basisLabel}</p>
      ) : null}
      <ul className="space-y-2.5" role="list" aria-label={label}>
        {rows.map((segment) => {
          // A share is read against the whole, so the track is the whole. The
          // 2% floor keeps a holding that exists visible at all.
          const width = Math.max(2, Math.min(100, segment.pct));
          const share = `${Math.round(segment.pct)}%`;
          return (
            <li
              key={segment.id ?? segment.label}
              aria-label={`${segment.label}: ${share}${segment.valueGbp != null ? `, ${formatValue(segment.valueGbp)}` : ''}${segment.note ? `, ${segment.note}` : ''}`}
            >
              <div className="flex items-baseline justify-between gap-4">
                <span className="min-w-0 truncate text-body text-text-primary">
                  {segment.label}
                  {segment.note ? <span className="ml-2 text-meta text-text-muted">{segment.note}</span> : null}
                </span>
                <span className="shrink-0 text-meta tnum">
                  <span className="text-text-secondary">{share}</span>
                  {segment.valueGbp != null ? <span className="ml-2 text-text-muted">{formatValue(segment.valueGbp)}</span> : null}
                </span>
              </div>
              <div
                className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-alt"
                aria-hidden="true"
              >
                <div className="h-full rounded-full" style={{ width: `${width}%`, background: segment.color }} />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
