'use client';

/**
 * PartialDataBanner — quiet inline prompt when saved address/payment data
 * is incomplete versus what checkout needs. Web port of the mobile
 * CheckoutPartialDataBanner: warning-subtle tone, one message, one action.
 * The checkout stays usable — this names what's missing, not blocks.
 */

import type { AppIconName } from '@/components/ui/Icon';
import { Notice } from '@/components/ui/Notice';

export function PartialDataBanner({
  icon,
  message,
  actionLabel,
  onAction,
}: {
  icon: AppIconName;
  message: string;
  actionLabel: string;
  onAction: () => void;
}) {
  return (
    <Notice
      tone="warning"
      icon={icon}
      role="status"
      action={
        <button
          type="button"
          onClick={onAction}
          className="pressable rounded-md border border-border px-2.5 py-1 text-meta font-semibold text-warning-text hover:border-text-muted hover:text-text-primary"
        >
          {actionLabel}
        </button>
      }
    >
      <span className="tnum text-meta">{message}</span>
    </Notice>
  );
}
