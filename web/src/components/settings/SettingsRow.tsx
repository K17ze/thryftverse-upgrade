'use client';

/**
 * SettingsRow — the one row grammar for the settings surface.
 * Optional 18px secondary icon, label, optional muted secondary line,
 * chevron for destinations, or a custom trailing control (e.g. Switch)
 * for toggles. A row with no href/onClick/trailing renders static —
 * status rows never carry a chevron they can't honour.
 */

import Link from 'next/link';
import type { ReactNode } from 'react';
import { Icon, type AppIconName } from '@/components/ui/Icon';

interface SettingsRowProps {
  /** Leading 18px icon — omit for text-first control rows. */
  icon?: AppIconName;
  label: string;
  /** Secondary line under the label — wraps rather than truncates, so a
      description is never cut mid-sentence. */
  subtitle?: ReactNode;
  /** Muted right-side value (e.g. "English", "On"). */
  value?: string;
  href?: string;
  onClick?: () => void;
  /** Danger styling for destructive rows (sign out, delete). */
  danger?: boolean;
  /** Dims the icon + text block — the row is inert (e.g. a master
      control is off). The trailing control keeps its own disabled look. */
  disabled?: boolean;
  /** Custom trailing control — suppresses the chevron. */
  trailing?: ReactNode;
}

export function SettingsRow({ icon, label, subtitle, value, href, onClick, danger, disabled, trailing }: SettingsRowProps) {
  const dim = disabled ? 'opacity-50' : '';
  const body = (
    <>
      {icon ? (
        <span className={`flex h-11 w-9 shrink-0 items-center ${dim} ${danger ? 'text-danger-text' : 'text-text-secondary'}`}>
          <Icon name={icon} size={18} />
        </span>
      ) : null}
      <span className={`min-w-0 flex-1 ${dim}`}>
        <span
          className={`clamp-1 block text-body ${
            danger ? 'font-medium text-danger-text' : 'text-text-primary'
          }`}
        >
          {label}
        </span>
        {subtitle ? (
          <span className="mt-0.5 block text-caption text-text-muted">{subtitle}</span>
        ) : null}
      </span>
      {value ? (
        <span className="tnum clamp-1 max-w-2/5 text-body text-text-muted">{value}</span>
      ) : null}
      {trailing ?? (
        // The chevron marks a destination — a static row gets none.
        href || onClick ? (
          <Icon name="forward" size={16} className="shrink-0 text-text-muted" />
        ) : null
      )}
    </>
  );

  // The settings row is the 48dp row class every reference names (eBay's
  // `abc_action_button_min_height_material` and Vinted's settings rows draw
  // 48); min-h, never h — the row grows with long titles and large text.
  // This mirrors the native SettingsRow, which adopts Control.row (48).
  const className = `flex min-h-12 w-full items-center ${
    icon ? 'gap-1' : 'gap-3'
  } px-4 py-2 text-left sm:px-5`;

  if (href) {
    return (
      <Link href={href} className={`pressable ${className}`}>
        {body}
      </Link>
    );
  }

  if (trailing || !onClick) {
    // Control and status rows aren't pressable themselves — the trailing
    // control carries the interaction, or the row is read-only.
    return <div className={className}>{body}</div>;
  }

  return (
    <button type="button" onClick={onClick} className={`pressable ${className}`}>
      {body}
    </button>
  );
}
