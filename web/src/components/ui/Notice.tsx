import { forwardRef, type HTMLAttributes, type ReactNode } from 'react';
import { Icon, type AppIconName } from './Icon';

type NoticeTone = 'info' | 'success' | 'warning' | 'danger' | 'neutral';
type NoticeEdge = 'card' | 'band';

interface NoticeProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  tone?: NoticeTone;
  /** 'card' (default) — rounded-md + 1px tone border + subtle fill, sits in
   *  the flow. 'band' — edge-to-edge border-y hairline strip for full-bleed
   *  status rails (offline, reconciliation, market states). */
  edge?: NoticeEdge;
  /** Meta-grade leading glyph, 16px, tinted by the tone. */
  icon?: AppIconName;
  /** Optional lead line — body-weight primary-ink title above the caption
   *  body (the icon + title + caption banner grammar). */
  title?: ReactNode;
  /** Trailing slot for a text-weight action (quiet button or link) — never
   *  a filled button; a primary recovery path lives in the flow below. */
  action?: ReactNode;
}

const TONES: Record<NoticeTone, string> = {
  info: 'border-commerce-trust-border bg-commerce-trust-subtle text-commerce-trust',
  success: 'border-success-border bg-success-subtle text-success-text',
  warning: 'border-warning-border bg-warning-subtle text-warning-text',
  danger: 'border-danger-border bg-danger-subtle text-danger-text',
  neutral: 'border-border bg-surface-alt text-text-secondary',
};

/** Notice — the one inline status grammar. Replaces hand-rolled
 *  `border-*-border bg-*-subtle` bands: same tone tokens everywhere, ink and
 *  icon inherit the tone, caption body. Pass `role="alert"` for failures,
 *  `role="status"` for ambient state; decorative otherwise. */
export const Notice = forwardRef<HTMLDivElement, NoticeProps>(function Notice(
  { tone = 'neutral', edge = 'card', icon, title, action, className = '', children, ...rest },
  ref,
) {
  return (
    <div
      ref={ref}
      className={[
        'flex items-start gap-2.5 text-caption',
        edge === 'band'
          ? 'border-y px-4 py-2.5'
          : 'rounded-md border px-4 py-3',
        TONES[tone],
        className,
      ].join(' ')}
      {...rest}
    >
      {icon ? <Icon name={icon} size={16} className="mt-0.5 shrink-0" /> : null}
      <div className="min-w-0 flex-1">
        {title ? (
          <p className="text-body font-medium text-text-primary">{title}</p>
        ) : null}
        {children}
      </div>
      {action ? <div className="shrink-0 self-center">{action}</div> : null}
    </div>
  );
});
