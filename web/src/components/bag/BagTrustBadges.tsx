'use client';

import { useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { Sheet } from '@/components/ui/Sheet';
import { BUYER_PROTECTION_HOLD_LABEL } from '@/lib/commerce/marketplaceWindows';

export function BagTrustBadges() {
  const [showProtectionModal, setShowProtectionModal] = useState(false);

  return (
    <div className="mt-5 border-t border-border-subtle pt-4">
      <button
        type="button"
        onClick={() => setShowProtectionModal(true)}
        className="pressable flex items-center gap-1.5 text-caption font-medium text-text-secondary hover:text-text-primary"
      >
        <Icon name="shieldCheck" size={16} className="text-commerce-trust" />
        Buyer Protection — how it works
      </button>
      <p className="mt-2.5 text-meta text-text-muted">
        Secure checkout · Visa, Mastercard, Apple Pay, 1ZE
      </p>

      <Sheet
        open={showProtectionModal}
        onClose={() => setShowProtectionModal(false)}
        title="Buyer Protection"
        maxWidth={480}
      >
        {/* Plain ordered list — the filled roundels were decorative
            chrome; the numerals themselves carry the sequence. */}
        <ol className="list-decimal space-y-3.5 px-5 py-4 pl-9 text-caption leading-relaxed text-text-secondary marker:tnum marker:font-semibold marker:text-text-muted">
          <li>
            <strong className="text-text-primary">Escrow Settlement:</strong> Sellers do not receive payment until {BUYER_PROTECTION_HOLD_LABEL} after delivery tracking confirms package arrival.
          </li>
          <li>
            <strong className="text-text-primary">Significant Misdescription:</strong> If condition, measurements or authenticity differ significantly from listing photographs, you are entitled to a full return.
          </li>
          <li>
            <strong className="text-text-primary">Physical Authentication:</strong> Luxury items over £150 undergo mandatory multi-point physical verification before dispatch to you.
          </li>
        </ol>
      </Sheet>
    </div>
  );
}
