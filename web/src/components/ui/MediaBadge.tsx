import type { HTMLAttributes, ReactNode } from 'react';
import { Icon, type AppIconName } from './Icon';

interface MediaBadgeProps extends HTMLAttributes<HTMLSpanElement> {
  children?: ReactNode;
  icon?: AppIconName;
  tone?: 'neutral' | 'live';
}

/** On-media status pill — Sold/Paused/Video/Live and similar. One shape
 *  for every badge that sits on imagery; never used on canvas. */
export function MediaBadge({ children, icon, tone = 'neutral', className = '', ...rest }: MediaBadgeProps) {
  return (
    <span
      className={`inline-flex h-6 items-center gap-1 rounded-full px-2 text-meta font-semibold text-scrim-text-primary ${
        tone === 'live' ? 'bg-danger' : 'bg-overlay'
      } ${className}`}
      {...rest}
    >
      {icon ? <Icon name={icon} size={12} filled /> : null}
      {children}
    </span>
  );
}
