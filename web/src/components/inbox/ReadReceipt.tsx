'use client';

/**
 * ReadReceipt — the one delivery-receipt grammar every chat surface shares
 * (the WhatsApp tick idiom): clock while sending, single check sent,
 * double check delivered, tinted double check read. The second tick
 * advances a quarter glyph — the optical overlap is derived from the
 * rung, never a per-site magic margin.
 *
 * The privacy cap lives here too (chatPrefs is the one flag): with read
 * receipts off, the viewer's own ticks stop at "delivered" on every
 * surface — bubble meta, offer cards, the inbox row — so no renderer
 * can overclaim a read.
 */

import type { Message } from '@/lib/contracts/domain';
import {
  capReceiptForPrivacy,
  useReadReceiptsEnabled,
} from '@/lib/store/chatPrefs';
import { Icon } from '@/components/ui/Icon';

const LABELS = {
  sending: 'Sending',
  sent: 'Sent',
  delivered: 'Delivered',
  read: 'Read',
} as const;

export function ReadReceipt({
  status,
  size = 12,
  readClassName = 'text-text-inverse',
  className,
}: {
  status?: Message['readStatus'];
  /** Tick rung — 12 in the bubble meta row, 14 in the inbox list row. */
  size?: number;
  /** Read-tick tint — full inverse on the brand bubble, brand on light surfaces. */
  readClassName?: string;
  /** Tone for the sending / sent / delivered states — omit to inherit the
   *  parent's meta tone (the bubble grammar). */
  className?: string;
}) {
  const receiptsEnabled = useReadReceiptsEnabled();
  const effective = capReceiptForPrivacy(status, receiptsEnabled);
  if (!effective) return null;
  const read = effective === 'read';
  const double = effective === 'delivered' || read;
  return (
    <span
      role="img"
      aria-label={LABELS[effective]}
      className={['inline-flex shrink-0', read ? readClassName : className]
        .filter(Boolean)
        .join(' ')}
    >
      <Icon
        name={effective === 'sending' ? 'clock' : 'check'}
        // The pending clock never outruns the 12px meta rung — a pending
        // state reads quieter than the ticks it precedes.
        size={effective === 'sending' ? Math.min(size, 12) : size}
      />
      {double ? (
        <span
          aria-hidden="true"
          className="inline-flex"
          // Second tick advances a quarter glyph: 9px of overlap at the
          // 12px rung, 10px at 14.
          style={{ marginLeft: -(size - Math.ceil(size / 4)) }}
        >
          <Icon name="check" size={size} />
        </span>
      ) : null}
    </span>
  );
}
