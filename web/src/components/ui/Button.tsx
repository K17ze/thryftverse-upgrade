'use client';

import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { Icon, type AppIconName } from './Icon';

type Variant = 'primary' | 'quiet' | 'subtle' | 'danger' | 'outline';
type Size = 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: AppIconName;
  iconFilled?: boolean;
  fullWidth?: boolean;
}

const SIZES: Record<Size, string> = {
  /* A corner that does not grow with the control is why a button reads drawn to
   * a default rather than designed: one 8px radius on a 36px chip and a 48px buy
   * button makes the large one look square, because a corner is judged against
   * the edge it belongs to, not in pixels. The radius therefore travels with the
   * height — 8 on 36, 12 on 44, 16 on 48, using the theme's own radius tokens —
   * which is the proportion rule the reference marketplaces apply to their
   * transaction controls, and why a small quiet action and the Buy Now button
   * can share one grammar and still look intentional at their own sizes.
   *
   * The heights are the same named ladder the native app publishes
   * (Control.chrome 36 / Control.hit 44 / Control.row 48): every reference
   * marketplace names its action height — eBay draws `ui_ebaybutton_height`,
   * `m3expressive_btn_min_height` and the pay-button floor all at 48dp, and
   * Vinted's published default control sits at 44. The lg rung was 52 for as
   * long as native's undecided 52s existed; when those closed onto 48 the
   * web ladder followed the same evidence. */
  sm: 'h-9 rounded-md px-3.5 text-caption gap-1.5',
  md: 'h-11 rounded-lg px-5 text-body gap-2',
  lg: 'h-12 rounded-xl px-6 text-body gap-2',
};

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-brand text-text-inverse hover:bg-brand-pressed font-semibold',
  quiet: 'bg-transparent text-text-primary hover:bg-brand-subtle font-medium',
  /* Subtle is the control that lives *inside* something already bordered — an
   * action row in an offer card, a composer in a panel. A bordered card already
   * states where it ends; a control inside it drawn with the same 1px hairline
   * repeats that edge one pixel inside the card, and two lines a few pixels
   * apart read as one box with a second outline around it. Inside a container the
   * action therefore carries a fill instead of a stroke, on the same surface
   * ladder IconButton's secondary tone already uses. */
  subtle: 'bg-surface-alt text-text-primary hover:bg-surface-raised font-medium',
  // Outline is the stroke grammar, not a grey fill — the same 1px
  // hairline the Chip wears, so a secondary action reads as "button at
  // lower emphasis" rather than a filled slab beside the primary CTA.
  outline:
    'bg-transparent text-text-primary border border-border hover:border-text-muted font-semibold',
  danger: 'bg-danger text-scrim-text-primary hover:opacity-90 font-semibold',
};

/** One button grammar — primary CTA uses brand ink, everything else recedes
 *  to a hairline stroke or bare text. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', icon, iconFilled, fullWidth, className = '', children, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      className={[
        'pressable inline-flex items-center justify-center select-none',
        'disabled:opacity-50 disabled:pointer-events-none',
        SIZES[size],
        VARIANTS[variant],
        fullWidth ? 'w-full' : '',
        className,
      ].join(' ')}
      {...rest}
    >
      {icon ? <Icon name={icon} filled={iconFilled} size={size === 'sm' ? 16 : 18} /> : null}
      {children}
    </button>
  );
});
