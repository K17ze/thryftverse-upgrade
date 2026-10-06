'use client';

/**
 * DataTable — the MIND-pattern table primitive (eBay mindpatterns §Table,
 * docs/research/uiux-parity-2026-10/02-competitor-ebay.md §2.8).
 *
 * Semantics:
 *  - real `<table>` + thead/tbody; every header cell is `scope="col"`,
 *    a column may mark its cells `scope="row"` for row-header
 *    association — never `<ul>` dressed as a board.
 *  - Numeric columns right-align and take `tnum` (string columns stay
 *    left — house convention is physical alignment; mirror in RTL).
 *  - Sortable headers are tri-state buttons cycling
 *    rest → descending → ascending → rest, reported through
 *    `onSortChange`; the owning surface sorts the data, the table only
 *    reports intent and exposes `aria-sort` on the active column.
 *  - The scroll region is `role="group"` + `aria-label` + `tabindex="0"`
 *    so keyboard users can scroll it — applied only once the table
 *    actually overflows (a permanent tab stop on a non-scrolling table
 *    is a dead end). While loading, the region is `inert` +
 *    `tabindex={-1}` per the MIND loading contract.
 *  - Loading renders skeleton rows matching column geometry; columns
 *    fold away below breakpoints (`hideBelow`) — their values live on in
 *    a visible cell's meta line, the same mobile grammar the sibling
 *    seller rows already use (not stacked data-title cards).
 *
 * Visual grammar stays flat: hairline separators, no per-row card chrome.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon, type AppIconName } from './Icon';
import { Skeleton } from './Skeleton';

/** Tri-state direction vocabulary; aria-sort takes the long forms. */
export type DataTableSortDirection = 'asc' | 'desc';

export interface DataTableSort {
  key: string;
  direction: DataTableSortDirection;
}

export interface DataTableColumn<Row> {
  /** Stable column id — also the sort key when `sortable`. */
  id: string;
  /** Visible header content — the column label, or the column's own
   *  control (e.g. the select-all checkbox). */
  header?: ReactNode;
  /** Accessible column name when `header` carries no readable text —
   *  rendered sr-only inside the th. */
  headerLabel?: string;
  /** Numeric/comparable columns right-align and take tabular figures. */
  numeric?: boolean;
  /** Tri-state sort button on the header — needs `sort` +
   *  `onSortChange` on the table. */
  sortable?: boolean;
  /** Folds the column away below this breakpoint; its values must stay
   *  reachable inside a visible cell (the meta-line grammar). */
  hideBelow?: 'sm' | 'md' | 'lg';
  /** Cells render `<th scope="row">` — the row's identity column; at
   *  most one per table. */
  rowHeader?: boolean;
  /** Width/alignment classes shared by the th and every td of the
   *  column (e.g. `w-24`, `lg:w-70`, `max-w-0` for the flexible
   *  title column so line-clamp can truncate). */
  className?: string;
  /** Header-cell extras. */
  headerClassName?: string;
  /** Column-shaped loading block — rendered once per skeleton row. */
  skeleton?: ReactNode;
  /** Body cell content for a row. */
  cell: (row: Row, index: number) => ReactNode;
}

interface DataTableProps<Row> {
  /** Names the table — the sr-only caption plus the scrollable group
   *  region's label when it overflows. */
  ariaLabel: string;
  columns: readonly DataTableColumn<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row, index: number) => string;
  rowClassName?: (row: Row, index: number) => string | undefined;
  /** Active sort; `null` is the cycle's rest state. */
  sort?: DataTableSort | null;
  onSortChange?: (next: DataTableSort | null) => void;
  /** Renders `skeletonRowCount` skeleton rows and inerts the region. */
  isLoading?: boolean;
  skeletonRowCount?: number;
  className?: string;
}

const HIDE_BELOW = {
  sm: 'hidden sm:table-cell',
  md: 'hidden md:table-cell',
  lg: 'hidden lg:table-cell',
} as const;

const SORT_ICON: Record<DataTableSortDirection, AppIconName> = {
  asc: 'chevronUp',
  desc: 'chevronDown',
};

export function DataTable<Row>({
  ariaLabel,
  columns,
  rows,
  rowKey,
  rowClassName,
  sort,
  onSortChange,
  isLoading = false,
  skeletonRowCount = 3,
  className = '',
}: DataTableProps<Row>) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollable, setScrollable] = useState(false);

  // The group/tab stop exists only while the table truly overflows —
  // measured, not assumed, so a fitting table never traps keyboard focus.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => setScrollable(el.scrollWidth - el.clientWidth > 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    const table = el.firstElementChild;
    if (table) observer.observe(table);
    return () => observer.disconnect();
  }, []);

  const cycleSort = (col: DataTableColumn<Row>) => {
    if (!onSortChange) return;
    if (sort?.key !== col.id) {
      onSortChange({ key: col.id, direction: 'desc' });
    } else if (sort.direction === 'desc') {
      onSortChange({ key: col.id, direction: 'asc' });
    } else {
      onSortChange(null);
    }
  };

  const cellClass = (col: DataTableColumn<Row>, last: boolean) =>
    [
      'py-3 align-middle',
      last ? 'pr-0' : 'pr-3.5',
      col.numeric ? 'text-right tnum' : '',
      col.hideBelow ? HIDE_BELOW[col.hideBelow] : '',
      col.className ?? '',
    ]
      .filter(Boolean)
      .join(' ');

  return (
    <div
      ref={scrollRef}
      role={scrollable ? 'group' : undefined}
      aria-label={scrollable ? ariaLabel : undefined}
      aria-busy={isLoading || undefined}
      tabIndex={isLoading ? -1 : scrollable ? 0 : undefined}
      inert={isLoading || undefined}
      className={`overflow-x-auto ${className}`}
    >
      <table className="w-full border-collapse border-y border-border-subtle">
        <caption className="sr-only">{ariaLabel}</caption>
        <thead>
          <tr className="border-b border-border-subtle">
            {columns.map((col, i) => {
              const last = i === columns.length - 1;
              const sorted = sort?.key === col.id ? sort.direction : null;
              const label = col.header ??
                (col.headerLabel ? <span className="sr-only">{col.headerLabel}</span> : null);
              return (
                <th
                  key={col.id}
                  scope="col"
                  aria-sort={sorted ? (sorted === 'asc' ? 'ascending' : 'descending') : undefined}
                  className={[
                    'py-2 align-middle text-left text-label text-text-muted',
                    last ? 'pr-0' : 'pr-3.5',
                    col.numeric ? 'text-right' : '',
                    col.hideBelow ? HIDE_BELOW[col.hideBelow] : '',
                    col.className ?? '',
                    col.headerClassName ?? '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  {col.sortable && onSortChange ? (
                    <button
                      type="button"
                      onClick={() => cycleSort(col)}
                      className={[
                        'pressable relative -m-2 inline-flex items-center gap-1 rounded-sm p-2 text-label',
                        sorted ? 'text-text-primary' : 'text-text-muted hover:text-text-primary',
                      ].join(' ')}
                    >
                      {label}
                      <Icon
                        name={sorted ? SORT_ICON[sorted] : 'sort'}
                        size={12}
                        className={sorted ? '' : 'opacity-60'}
                      />
                    </button>
                  ) : (
                    label
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-border-subtle">
          {isLoading
            ? Array.from({ length: Math.max(1, skeletonRowCount) }, (_, r) => (
                <tr key={r}>
                  {columns.map((col, i) => (
                    <td key={col.id} className={cellClass(col, i === columns.length - 1)}>
                      {col.skeleton ?? <Skeleton className="h-4 w-2/3" />}
                    </td>
                  ))}
                </tr>
              ))
            : rows.map((row, i) => (
                <tr key={rowKey(row, i)} className={rowClassName?.(row, i)}>
                  {columns.map((col, ci) =>
                    col.rowHeader ? (
                      <th
                        key={col.id}
                        scope="row"
                        className={`text-left font-normal ${cellClass(col, ci === columns.length - 1)}`}
                      >
                        {col.cell(row, i)}
                      </th>
                    ) : (
                      <td key={col.id} className={cellClass(col, ci === columns.length - 1)}>
                        {col.cell(row, i)}
                      </td>
                    ),
                  )}
                </tr>
              ))}
        </tbody>
      </table>
    </div>
  );
}
