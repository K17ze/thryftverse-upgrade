/**
 * CheckMark — the one checkable-control mark grammar.
 *
 * Three marks, one geometry (18px box), one state model:
 *   • CheckMark  — multi-select: rounded-sm box, brand fill + inverse
 *                  check when on; `indeterminate` renders the dash for
 *                  mixed selection (aria-checked="mixed" lives on the
 *                  owning control).
 *   • RadioMark  — single-select: rounded-full ring, brand border +
 *                  brand dot when on.
 *   • SwitchMark — boolean toggle: brand track + elevated knob; the
 *                  knob keeps its lifted paper surface in both states
 *                  so it always reads as the control's handle.
 *
 * These are VISUAL marks only (aria-hidden) — the owning control keeps
 * the role, the aria-checked and the 44px hit area (hit area ≠ visible
 * shape). Hidden native inputs stay the interaction owner wherever the
 * label+input pattern is already wired.
 */

import { Icon } from './Icon';

interface MarkProps {
  checked: boolean;
  /** Extra layout classes (e.g. `mt-0.5` alignment, peer-focus rings). */
  className?: string;
}

interface CheckMarkProps extends MarkProps {
  /** Mixed-selection dash — pair with aria-checked="mixed" upstream. */
  indeterminate?: boolean;
}

export function CheckMark({ checked, indeterminate, className = '' }: CheckMarkProps) {
  const on = checked || Boolean(indeterminate);
  return (
    <span
      aria-hidden
      className={[
        'flex size-4.5 shrink-0 items-center justify-center rounded-sm border transition-colors',
        on
          ? 'border-brand bg-brand text-text-inverse'
          : 'border-border bg-surface text-transparent',
        className,
      ].join(' ')}
    >
      {indeterminate ? (
        <span className="block h-0.5 w-2 rounded-full bg-current" />
      ) : (
        <Icon name="check" size={12} />
      )}
    </span>
  );
}

export function RadioMark({ checked, className = '' }: MarkProps) {
  return (
    <span
      aria-hidden
      className={[
        'flex size-4.5 shrink-0 items-center justify-center rounded-full border transition-colors',
        checked ? 'border-brand' : 'border-border bg-surface',
        className,
      ].join(' ')}
    >
      <span
        className={`size-2 rounded-full transition-colors ${
          checked ? 'bg-brand' : 'bg-transparent'
        }`}
      />
    </span>
  );
}

export function SwitchMark({ checked, className = '' }: MarkProps) {
  // The track is a fill with a knob on it. The 1px stroke this used to carry in
  // the same colour family read as an outline drawn around the filled box, and
  // made the off state look like an empty container rather than an inactive
  // control; the knob's own shadow already carries the depth.
  return (
    <span
      aria-hidden
      className={[
        'relative h-7 w-12 shrink-0 rounded-full transition-colors duration-short-3',
        checked ? 'bg-brand' : 'bg-surface-alt',
        className,
      ].join(' ')}
    >
      <span
        className={`absolute top-1/2 h-5 w-5 -translate-y-1/2 rounded-full bg-surface-elevated shadow-subtle transition-[left] duration-short-3 ${
          checked ? 'left-[calc(100%-1.25rem-0.1875rem)]' : 'left-0.75'
        }`}
      />
    </span>
  );
}
