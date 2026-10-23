'use client';

/**
 * VerificationSection — item verification add-on, the web port of
 * mobile's CheckoutVerificationSection.
 *
 * Truthful copy rules (mobile, verbatim): the backend exposes no
 * verification fee, so the row is "Free" and promises only the check
 * itself — never invented prices or business-day claims. The request is
 * persisted on the order (orders.verification_requested) and produces a
 * VerificationRecord: a remote check of the listing photos and details
 * that gates dispatch until a verdict lands.
 *
 * Auto-inclusion is a server verdict (the verification block on checkout
 * payloads / the persisted flag on a bound order) — the client never
 * re-derives it from the fixture threshold. The threshold figure only
 * renders when the server actually published it.
 */

import { Switch } from '@/components/settings/Switch';
import { Icon } from '@/components/ui/Icon';
import { useDisplayCurrency } from '@/lib/currency';
import type { VerificationPath } from '@/lib/contracts/verification';

export function VerificationSection({
  enabled,
  onToggle,
  /** Verification is already part of this order — the server auto-included
   *  it (threshold verdict) or the bound order carries the flag. */
  autoIncluded,
  /** Server-published auto-inclusion floor — rendered only when reported. */
  thresholdGbp,
  /** The produced record's path, when one exists: 'pre_verified' means the
   *  item already carries a check result — no new inspection gates this
   *  order's dispatch. */
  path,
}: {
  enabled: boolean;
  onToggle: () => void;
  autoIncluded: boolean;
  thresholdGbp?: number;
  path?: VerificationPath | null;
}) {
  // Display-currency pref — the server-published threshold renders in the
  // reader's currency post-hydration; GBP until a real rate exists.
  const { formatPrice } = useDisplayCurrency();
  const on = enabled || autoIncluded;
  const preVerified = on && path === 'pre_verified';
  return (
    <section aria-label="Item verification">
      <div className="flex items-start gap-3 py-2">
        <Switch
          checked={on}
          onChange={onToggle}
          disabled={autoIncluded}
          aria-label={
            autoIncluded
              ? 'Item verification included — the item is checked before dispatch'
              : 'Item verification — ask Thryft to check the item photos and details for signs of inauthenticity'
          }
        />
        <div className="min-w-0 flex-1 pt-1">
          <p className="flex items-center gap-2 text-meta font-semibold text-text-primary">
            Item verification
            <span className="text-label text-success-text">
              {autoIncluded ? 'Included' : 'Free'}
            </span>
          </p>
          <p className="mt-0.5 text-body text-text-muted">
            {autoIncluded
              ? thresholdGbp != null
                ? `Orders over ${formatPrice(thresholdGbp)} are checked before dispatch`
                : 'Verification is part of this order — the item is checked before it can be sent'
              : 'Thryft checks the item photos and details for signs of inauthenticity'}
          </p>
        </div>
      </div>

      {/* The switch already says on — the confirmation rides as a quiet
          success line, not a tinted strip. */}
      {preVerified ? (
        <p className="flex items-center gap-1.5 pt-1 text-meta text-success-text">
          <Icon name="shieldCheck" size={14} className="shrink-0" />
          Already verified — this item carries a check result that stays on the order
        </p>
      ) : on && !autoIncluded ? (
        <p className="flex items-center gap-1.5 pt-1 text-meta text-success-text">
          <Icon name="shieldCheck" size={14} className="shrink-0" />
          Verification requested — checked against the listing before the seller can send it
        </p>
      ) : null}
    </section>
  );
}
