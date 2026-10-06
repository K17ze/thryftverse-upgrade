'use client';

import { forwardRef, useId, type AnchorHTMLAttributes, type ButtonHTMLAttributes, type Ref } from 'react';
import Link from 'next/link';
import { Icon, type AppIconName } from './Icon';

interface ChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  selected?: boolean;
  icon?: AppIconName;
  /** Removable token — renders a dedicated remove button inside the chip
   *  (chips-combobox pattern: the label is inert text, removal is a
   *  nested button named by `removeLabel` and described by the label).
   *  The chip renders a span shell in this mode — a nested <button>
   *  inside a <button> is invalid markup. */
  onRemove?: () => void;
  /** Accessible name for the remove affordance — e.g. "Remove size M".
   *  Defaults to "Remove"; the chip text still describes which token. */
  removeLabel?: string;
  /** Render as a next/link chip — identical chip styling, real address
   *  (related searches, compact category links). */
  href?: string;
}

/** Category/filter pill — one chip grammar across the app. The visible
 *  pill stays compact (h-9); the ::after pad-out stretches the hit area to
 *  44px tall so taps land on the control, not the gap beside it.
 *  Modes: toggle (default button with aria-pressed), removable token
 *  (`onRemove`), navigation (`href`). */
export const Chip = forwardRef<
  HTMLButtonElement | HTMLAnchorElement | HTMLSpanElement,
  ChipProps
>(function Chip(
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
  const chipClass = [
    'pressable relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-body font-medium after:absolute after:-inset-y-1 after:content-[""]',
    'disabled:opacity-40 disabled:pointer-events-none',
    selected
      ? 'bg-brand text-text-inverse'
      : 'bg-surface-alt text-text-primary hover:bg-surface-raised',
    className,
  ].join(' ');
  const iconNode = icon ? (
    <Icon name={icon} filled={selected} size={16} />
  ) : null;

  if (href) {
    // `rest` is typed for the button mode; shared handler types
    // (onCopy et al.) are parameterised per element and don't satisfy the
    // anchor JSX — intersect so the spread typechecks for this branch.
    // Link chips only ever receive standard DOM props at call sites.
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
      <span
        ref={ref as Ref<HTMLSpanElement>}
        className={chipClass}
        {...rest}
      >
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
          className={`pressable -mr-2 flex h-6 w-6 shrink-0 items-center justify-center rounded-full disabled:opacity-40 ${
            selected
              ? 'text-text-inverse/80 hover:text-text-inverse'
              : 'text-text-muted hover:text-text-primary'
          }`}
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
