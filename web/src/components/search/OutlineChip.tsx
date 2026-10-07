'use client';

/**
 * OutlineChip — the thin-stroke chip grammar for browse/search chrome
 * (Vinted/Depop parity): a 1px hairline border on the canvas, no fill,
 * rounded-full. Selection is a stronger stroke, never a fill — the chip
 * keeps its silhouette so an applied scope reads as the same control at
 * higher emphasis, not a different object.
 *
 * Modes mirror the shared Chip so call sites swap 1:1:
 *   toggle    — <button aria-pressed>, default
 *   token     — `onRemove` renders the chips-combobox shape: inert label
 *               + a nested named remove button (span shell — a nested
 *               <button> inside a <button> is invalid markup)
 *   link      — `href` renders next/link with identical styling
 *
 * The ::after pad-out stretches the hit area to 44px tall so taps land
 * on the control, not the gap beside it (same rule as Chip). Interior
 * icons stay rare — a glyph must carry meaning (history, dropdown
 * direction), never decorate.
 */

import {
  forwardRef,
  useId,
  type AnchorHTMLAttributes,
  type ButtonHTMLAttributes,
  type Ref,
} from 'react';
import Link from 'next/link';
import { Icon, type AppIconName } from '@/components/ui/Icon';

interface OutlineChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  selected?: boolean;
  icon?: AppIconName;
  /** Removable token mode — see header. */
  onRemove?: () => void;
  /** Accessible name for the remove affordance — e.g. "Remove size M".
   *  Defaults to "Remove"; the chip text still describes which token. */
  removeLabel?: string;
  /** Render as a next/link chip — identical styling, real address. */
  href?: string;
}

/** Shared trigger styling — exported for neighbouring controls that must
 *  match the chip grammar exactly (the sort dropdown trigger). */
export const outlineChipClass = (
  selected: boolean | undefined,
  className = '',
) =>
  [
    'pressable relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-4 text-body font-medium after:absolute after:-inset-y-1 after:content-[""]',
    'disabled:opacity-40 disabled:pointer-events-none',
    selected
      ? 'border-text-primary text-text-primary'
      : 'border-border text-text-primary hover:border-text-muted',
    className,
  ].join(' ');

export const OutlineChip = forwardRef<
  HTMLButtonElement | HTMLAnchorElement | HTMLSpanElement,
  OutlineChipProps
>(function OutlineChip(
  {
    selected,
    icon,
    onRemove,
    removeLabel = 'Remove',
    href,
    className = '',
    disabled,
    children,
    ...rest
  },
  ref,
) {
  const labelId = useId();
  const chipClass = outlineChipClass(selected, className);
  const iconNode = icon ? <Icon name={icon} size={16} /> : null;

  if (href) {
    // `rest` is typed for the button mode; shared handler types are
    // parameterised per element and don't satisfy the anchor JSX —
    // intersect so the spread typechecks for this branch (same ruling
    // as the shared Chip).
    const anchorRest = rest as ButtonHTMLAttributes<HTMLButtonElement> &
      AnchorHTMLAttributes<HTMLAnchorElement>;
    return (
      <Link
        href={href}
        ref={ref as Ref<HTMLAnchorElement>}
        className={chipClass}
        {...anchorRest}
      >
        {iconNode}
        {children}
      </Link>
    );
  }

  if (onRemove) {
    return (
      <span ref={ref as Ref<HTMLSpanElement>} className={chipClass} {...rest}>
        {iconNode}
        {/* The remove button's aria-describedby reads this node, so AT
            hears e.g. "Remove — M, size filter". 296px text cap mirrors
            the eBay chip container. */}
        <span id={labelId} className="max-w-72 truncate">
          {children}
        </span>
        <button
          type="button"
          disabled={disabled}
          aria-label={removeLabel}
          aria-describedby={labelId}
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className="pressable -mr-2 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-text-muted hover:text-text-primary disabled:opacity-40"
        >
          <Icon name="close" size={14} className="shrink-0" />
        </button>
      </span>
    );
  }

  return (
    <button
      ref={ref as Ref<HTMLButtonElement>}
      type="button"
      disabled={disabled}
      aria-pressed={selected}
      className={chipClass}
      {...rest}
    >
      {iconNode}
      {children}
    </button>
  );
});
