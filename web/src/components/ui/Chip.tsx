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

/** Attrs meaningful only on a real <button> — stripped when the chip
 *  renders its inert removable-token span shell. */
const BUTTON_ONLY_ATTRS = [
  'type',
  'name',
  'value',
  'autoFocus',
  'form',
  'formAction',
  'formEncType',
  'formMethod',
  'formNoValidate',
  'formTarget',
  'aria-pressed',
] as const;

/** Shared chip styling — exported for neighbouring controls that must
 *  match the chip grammar exactly (the sort-dropdown triggers in
 *  profile/BoardSortControl and closet/ClosetSortControl). */
export const chipClass = (selected: boolean | undefined, className = '') =>
  [
    'pressable relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-4 text-body font-medium after:absolute after:-inset-y-1 after:content-[""]',
    'disabled:opacity-40 disabled:pointer-events-none',
    selected
      ? 'border-text-primary text-text-primary'
      : 'border-border text-text-primary hover:border-text-muted',
    className,
  ].join(' ');

/** Category/filter pill — one chip grammar across the app: the thin-stroke
 *  outline grammar (Vinted/Depop parity — a 1px hairline border on the
 *  canvas, no fill). Selection is a stronger stroke, never a fill — the
 *  chip keeps its silhouette so an applied scope reads as the same control
 *  at higher emphasis, not a different object.
 *
 *  This is THE chip primitive — new code imports from here.
 *
 *  The visible pill stays compact (h-9); the ::after pad-out stretches the
 *  hit area to 44px tall so taps land on the control, not the gap beside
 *  it.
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
  const resolvedClass = chipClass(selected, className);
  const iconNode = icon ? <Icon name={icon} size={16} /> : null;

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
        className={resolvedClass}
        {...anchorRest}
      >
        {iconNode}
        {children}
      </Link>
    );
  }

  if (onRemove) {
    // The shell is inert chrome — the nested remove button is the only
    // control, so `pressable` and the button-only attrs don't apply to
    // the span.
    const spanRest = { ...rest };
    for (const attr of BUTTON_ONLY_ATTRS) delete spanRest[attr];
    return (
      <span
        ref={ref as Ref<HTMLSpanElement>}
        className={resolvedClass.replace(/^pressable /, '')}
        {...spanRest}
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
      className={resolvedClass}
      {...rest}
    >
      {iconNode}
      {children}
    </button>
  );
});
