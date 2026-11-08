'use client';

import {
  forwardRef,
  type AnchorHTMLAttributes,
  type ButtonHTMLAttributes,
  type Ref,
} from 'react';
import Link from 'next/link';
import { Icon, type AppIconName } from './Icon';
import { blockDisabledLinkActivation } from './disabledLinkActivation';

interface IconButtonBaseProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  name: AppIconName;
  filled?: boolean;
  /** Visible glyph size. Hit area stays 44px — chrome is separate. */
  size?: number;
  /** Destination — renders a real link on the identical chrome contract. */
  href?: string;
  /** Classes forwarded to the glyph svg itself — the reliable path for
   *  state tints (`text-brand`, `text-rating-star`). A `text-*` on
   *  `className` loses the stylesheet cascade to the chrome's own colour;
   *  on the svg it is the element's own declaration, so nothing can
   *  re-tint it (including the chrome's hover colour). */
  iconClassName?: string;
}

/**
 * Surface chrome is one axis — exactly one state per control, enforced as
 * mutually exclusive props rather than independent flags:
 * - default: transparent canvas target, `surface-alt` hover
 * - `onMedia`: transparent on media — scrim text + drop-shadow + scrim hover
 * - `onMediaFilled`: filled `bg-overlay` circle on bare media (media contrast)
 * - `contained`: `surface-alt` chrome for inputs/selected surfaces
 * - `quiet`: muted canvas glyph that lifts to primary on hover, no fill —
 *   secondary affordances (dismiss, overflow) that must not compete
 * - `onMediaQuiet`: scrim-secondary glyph lifting to scrim-primary on hover —
 *   for controls nested INSIDE a scrim surface (the surface carries the
 *   scrim already, so no drop-shadow, no wash)
 * - `danger`: destructive glyph — danger text, `danger-subtle` hover fill
 * - `elevated`: floating chrome — bordered `surface-elevated` circle with
 *   `shadow-floating`, for controls floating over scrolling canvas
 */
type IconButtonChromeFlag =
  | 'onMedia'
  | 'onMediaFilled'
  | 'contained'
  | 'quiet'
  | 'onMediaQuiet'
  | 'danger'
  | 'elevated';

type IconButtonChromeProps = {
  [F in IconButtonChromeFlag]: { [K in F]?: boolean } & {
    [K in Exclude<IconButtonChromeFlag, F>]?: never;
  };
}[IconButtonChromeFlag];

export type IconButtonProps = IconButtonBaseProps & IconButtonChromeProps;

/**
 * IconButton — 44px hit area, 20–24px visible glyph, no decorative chrome.
 * Mirrors the mobile grammar: transparent targets, glyph legibility via
 * text-shadow on media, containment only where it has meaning.
 */
export const IconButton = forwardRef<HTMLButtonElement | HTMLAnchorElement, IconButtonProps>(
  function IconButton(
    {
      name,
      filled,
      size = 22,
      onMedia,
      onMediaFilled,
      contained,
      quiet,
      onMediaQuiet,
      danger,
      elevated,
      href,
      className = '',
      iconClassName,
      type,
      disabled,
      ...rest
    },
    ref,
  ) {
    const classNames = [
      'pressable inline-flex h-11 w-11 items-center justify-center rounded-full',
      'disabled:opacity-40 disabled:pointer-events-none',
      onMediaFilled
        ? 'bg-overlay text-scrim-text-primary hover:opacity-80'
        : contained
          ? 'bg-surface-alt text-text-primary hover:bg-surface-raised'
          : onMedia
            ? 'text-scrim-text-primary drop-scrim hover:bg-scrim-text-primary/10'
            : quiet
              ? 'text-text-muted hover:text-text-primary'
              : onMediaQuiet
                ? 'text-scrim-text-secondary hover:text-scrim-text-primary'
                : danger
                  ? 'text-danger-text hover:bg-danger-subtle'
                  : elevated
                    ? 'border border-border bg-surface-elevated text-text-primary shadow-floating'
                    : 'text-text-primary hover:bg-surface-alt',
      className,
    ].join(' ');

    /* The glyph is decoration — the accessible label lives on the
       control itself (aria-label on the SVG would duplicate it). */
    const glyph = (
      <Icon name={name} filled={filled} size={size} className={iconClassName} />
    );

    if (href) {
      /* The shared prop surface is button-typed; on the anchor branch the
         DOM-facing attrs are identical (aria-*, onClick, …) while the
         button-only ones (type, disabled) are already lifted out. */
      const anchorRest = rest as AnchorHTMLAttributes<HTMLAnchorElement>;
      if (disabled) {
        /* Anchors can't be disabled — render the same chrome inert: no
           href so nothing navigates, out of tab order, and AT hears the
           link role in its disabled state. */
        return (
          <a
            ref={ref as Ref<HTMLAnchorElement>}
            className={`${classNames} opacity-40`}
            {...anchorRest}
            role="link"
            aria-disabled="true"
            tabIndex={-1}
            onClickCapture={blockDisabledLinkActivation}
            onClick={blockDisabledLinkActivation}
            onAuxClickCapture={blockDisabledLinkActivation}
            onAuxClick={blockDisabledLinkActivation}
            onKeyDownCapture={blockDisabledLinkActivation}
            onKeyDown={blockDisabledLinkActivation}
            onKeyUpCapture={blockDisabledLinkActivation}
            onKeyUp={blockDisabledLinkActivation}
          >
            {glyph}
          </a>
        );
      }
      return (
        <Link
          ref={ref as Ref<HTMLAnchorElement>}
          href={href}
          className={classNames}
          {...anchorRest}
        >
          {glyph}
        </Link>
      );
    }

    return (
      <button
        ref={ref as Ref<HTMLButtonElement>}
        type={type ?? 'button'}
        disabled={disabled}
        className={classNames}
        {...rest}
      >
        {glyph}
      </button>
    );
  },
);
